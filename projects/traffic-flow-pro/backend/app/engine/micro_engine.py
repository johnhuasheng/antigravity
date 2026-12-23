"""TrafficFlow Pro 高精度原生微观交通流仿真内核 (MicroTrafficEngine)。

完整实现：
- Krauss 与 IDM 双跟驰动力学模型实时切换或对比
- MOBIL 安全激励换道超车与交叉口转向车道预对齐
- 交叉口二次贝塞尔转向弧线、停止线红绿灯排队、路口防冲突互锁与下游回溢保护 (Spillback Protection)
- Dijkstra / A* 动态重路由与 24 小时城市功能区 OD 需求矩阵生成
- 11 种独立车型动力学、车轮转速、前轮转向角、前后灯/刹车灯/转向灯状态计算
- 行人沿人行道行走、路口红灯驻足等待与斑马线过街信号仿真
- 固定随机种子确定性步进（保证算法对比与竞技场 100% 公平可复现）
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
import math
import time
from typing import Any, Literal

import numpy as np

from ..controllers.algorithms import (
    IntersectionObservation,
    MultiAlgorithmSignalDispatcher,
)
from ..controllers.signal_fsm import SafeSignalUnit
from ..models.schemas import (
    VEHICLE_SPECS,
    CityMap,
    SignalPlanConfig,
    VehicleTypeSpec,
    WeatherKind,
    build_default_signal_plan,
)
from .events import EVENT_CATALOG, ActiveTrafficEvent, EventKind
from .network import LANE_WIDTH, CityRoadGraph, classify_turn

STOP_LINE_MARGIN = 11.5  # 路口中心到各进口停止线的退让距离 (m)

WEATHER_MODIFIERS: dict[str, dict[str, float]] = {
    "sunny": {"speed": 1.00, "headway": 1.00, "decel": 1.00},
    "cloudy": {"speed": 0.96, "headway": 1.06, "decel": 0.96},
    "rainy": {"speed": 0.80, "headway": 1.35, "decel": 0.76},
    "foggy": {"speed": 0.72, "headway": 1.50, "decel": 0.82},
}


@dataclass
class VehicleAgent:
    id: str
    spec: VehicleTypeSpec
    color: str
    origin_node: str
    dest_node: str
    route: list[str]
    route_idx: int = 0
    edge_id: str = ""
    lane: int = 0
    lane_float: float = 0.0
    s: float = 0.0
    speed: float = 6.0
    accel: float = 0.0
    aggressiveness: float = 1.0
    # 交叉口内部弧线过渡状态
    in_junction: bool = False
    junction_node_id: str = ""
    junc_p0: tuple[float, float, float] = (0.0, 0.0, 0.0)
    junc_ctrl: tuple[float, float, float] = (0.0, 0.0, 0.0)
    junc_p2: tuple[float, float, float] = (0.0, 0.0, 0.0)
    junc_h0: float = 0.0
    junc_h1: float = 0.0
    junc_len: float = 12.0
    junc_s: float = 0.0
    next_turn: Literal["S", "L", "R", "U"] = "S"
    # 世界姿态与车灯/车轮状态
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0
    heading: float = 0.0
    steer_angle: float = 0.0
    wheel_angle: float = 0.0
    turn_signal: Literal["", "L", "R", "H"] = ""
    is_broken_down: bool = False
    # 交通工程统计指标
    spawn_time: float = 0.0
    wait_time: float = 0.0
    travel_time: float = 0.0
    distance_traveled: float = 0.0
    stop_count: int = 0
    currently_stopped: bool = False
    reroute_count: int = 0
    lane_change_cooldown: float = 0.0


@dataclass
class PedestrianAgent:
    id: str
    node_id: str
    axis: Literal["NS", "EW"]  # 过街方向轴
    side: int  # -1 或 +1 表示位于路口哪一侧斑马线
    progress: float  # [-18, +18] 米，[-9, +9] 为斑马线机动车道区间
    direction: int  # +1 或 -1
    speed: float
    color: str
    waiting: bool = False
    x: float = 0.0
    z: float = 0.0
    heading: float = 0.0
    walk_phase: float = 0.0


@dataclass
class PendingTrip:
    origin: str
    dest: str
    kind: str
    queued_at: float


class MicroTrafficEngine:
    """TrafficFlow Pro 主力微观交通仿真引擎（同时与 SumoSimulationEngine 保持完全一致的方法与快照契约）。"""

    engine_name: str = "micro"

    def __init__(
        self,
        city_map: CityMap,
        seed: int = 42,
        car_following: Literal["IDM", "Krauss"] = "IDM",
        routing_algo: Literal["astar", "dijkstra"] = "astar",
        algorithm_id: str = "fixed_time",
        time_of_day_hours: float = 8.2,
        weather: WeatherKind = "sunny",
        demand_scale: float = 1.0,
    ) -> None:
        self.city_map = city_map.model_copy(deep=True)
        self.seed = seed
        self.rng = np.random.default_rng(seed)
        self.car_following: Literal["IDM", "Krauss"] = car_following
        self.routing_algo: Literal["astar", "dijkstra"] = routing_algo
        self.time_of_day = time_of_day_hours  # 0.0 ~ 24.0 小时
        self.weather: WeatherKind = weather
        self.demand_scale = demand_scale

        self.dt = 0.25  # 固定物理仿真时间步长 (4Hz 内部精确动力学，支持多倍速无损步进)
        self.sim_time = 0.0
        self.step_count = 0
        self.last_step_ms = 0.0

        self.road_graph = CityRoadGraph(self.city_map)
        self.signals: dict[str, SafeSignalUnit] = {}
        self._init_signals()

        self.dispatcher = MultiAlgorithmSignalDispatcher(algorithm_id=algorithm_id)

        self.vehicles: dict[str, VehicleAgent] = {}
        self.pedestrians: list[PedestrianAgent] = []
        self.backlog_queue: deque[PendingTrip] = deque()
        self.active_events: list[ActiveTrafficEvent] = []
        self.event_logs: deque[dict[str, Any]] = deque(maxlen=120)

        self._veh_seq = 0
        self._event_seq = 0
        self._spawn_accum = 0.0
        self._reroute_timer = 0.0
        self._history_timer = 0.0

        # 累计实验统计量（全部由真实单车轨迹积分得到）
        self.completed_trips = 0
        self.completed_wait_sum = 0.0
        self.completed_travel_sum = 0.0
        self.completed_stops_sum = 0
        self.total_distance_km = 0.0
        self.total_fuel_liters = 0.0
        self.total_co2_kg = 0.0
        self.emergency_completed = 0
        self.emergency_travel_sum = 0.0

        self.arrival_ema: dict[str, dict[str, float]] = {}
        self.metrics_history: deque[dict[str, Any]] = deque(maxlen=240)
        self.replay_frames: deque[dict[str, Any]] = deque(maxlen=300)

        self._init_pedestrians()
        self._seed_initial_traffic()

    def _init_signals(self) -> None:
        self.signals.clear()
        for node in self.city_map.nodes:
            if node.has_signal:
                plan = node.signal_plan.model_copy(deep=True) if node.signal_plan else build_default_signal_plan(node.id)
                self.signals[node.id] = SafeSignalUnit(node_id=node.id, plan=plan)

    def _init_pedestrians(self) -> None:
        self.pedestrians.clear()
        ped_colors = ["#38bdf8", "#f472b6", "#fbbf24", "#34d399", "#a3e635", "#e2e8f0", "#fb923c"]
        signal_nodes = [n for n in self.city_map.nodes if n.has_signal]
        max_peds = min(90, max(24, len(signal_nodes) * 5))
        for i in range(max_peds):
            nd = signal_nodes[i % max(1, len(signal_nodes))]
            axis: Literal["NS", "EW"] = "NS" if i % 2 == 0 else "EW"
            side = 1 if (i // 2) % 2 == 0 else -1
            direction = 1 if self.rng.random() > 0.5 else -1
            prog = float(self.rng.uniform(-17.0, -10.5)) * direction
            spd = float(self.rng.uniform(1.15, 1.62))
            ped = PedestrianAgent(
                id=f"PED_{i + 1:03d}",
                node_id=nd.id,
                axis=axis,
                side=side,
                progress=prog,
                direction=direction,
                speed=spd,
                color=ped_colors[i % len(ped_colors)],
                walk_phase=float(self.rng.uniform(0.0, 6.28)),
            )
            self._update_ped_world_pos(ped)
            self.pedestrians.append(ped)

    def _update_ped_world_pos(self, ped: PedestrianAgent) -> None:
        nd = self.road_graph.nodes.get(ped.node_id)
        if not nd:
            return
        crosswalk_offset = 10.6 * ped.side
        if ped.axis == "NS":
            ped.x = nd.x + crosswalk_offset
            ped.z = nd.z + ped.progress
            ped.heading = (0.5 * math.pi) if ped.direction > 0 else (-0.5 * math.pi)
        else:
            ped.x = nd.x + ped.progress
            ped.z = nd.z + crosswalk_offset
            ped.heading = 0.0 if ped.direction > 0 else math.pi

    def _seed_initial_traffic(self) -> None:
        """在启动时刻按确定性随机种子向路网预注入合理初始在途车流，使启动画面即刻生动可观测。"""
        n_core = sum(1 for n in self.city_map.nodes if n.has_signal)
        init_count = min(95, max(22, n_core * 3))
        for _ in range(init_count):
            self._try_spawn_vehicle(initial_spread=True)

    def reset(self, seed: int | None = None, city_map: CityMap | None = None) -> None:
        if seed is not None:
            self.seed = seed
        if city_map is not None:
            self.city_map = city_map.model_copy(deep=True)
        self.__init__(
            city_map=self.city_map,
            seed=self.seed,
            car_following=self.car_following,
            routing_algo=self.routing_algo,
            algorithm_id=self.dispatcher.algorithm_id,
            time_of_day_hours=self.time_of_day,
            weather=self.weather,
            demand_scale=self.demand_scale,
        )

    def log_event(self, level: str, message: str) -> None:
        self.event_logs.appendleft(
            {
                "sim_time": round(self.sim_time, 1),
                "clock": self.formatted_clock(),
                "level": level,
                "message": message,
            }
        )

    def formatted_clock(self) -> str:
        total_min = int((self.time_of_day * 60.0) % 1440)
        hh = total_min // 60
        mm = total_min % 60
        return f"{hh:02d}:{mm:02d}"

    def _time_of_day_demand_factor(self) -> tuple[float, str]:
        """24 小时城市潮汐交通需求曲线。"""
        h = self.time_of_day % 24.0
        if 7.0 <= h < 9.5:
            return (1.65, "早高峰通勤")
        if 9.5 <= h < 16.5:
            return (1.05, "日间平峰")
        if 16.5 <= h < 19.5:
            return (1.80, "晚高峰返程")
        if 19.5 <= h < 22.0:
            return (0.85, "夜间休闲期")
        return (0.38, "深夜低峰")

    def _sample_vehicle_kind(self) -> str:
        h = self.time_of_day % 24.0
        # 早晚高峰轿车/新能源/公交占比高，夜间货车占比上升
        if 22.0 <= h or h < 6.0:
            kinds = ["sedan", "ev", "taxi", "heavy_truck", "light_truck", "suv", "motorcycle"]
            probs = [0.24, 0.16, 0.18, 0.18, 0.12, 0.08, 0.04]
        else:
            kinds = ["sedan", "suv", "ev", "taxi", "bus", "light_truck", "heavy_truck", "motorcycle", "bicycle"]
            probs = [0.27, 0.16, 0.18, 0.10, 0.07, 0.07, 0.04, 0.06, 0.05]
        return str(self.rng.choice(kinds, p=probs))

    def _pick_od_pair(self) -> tuple[str, str] | None:
        """结合 24h 时间段与 18 类城市功能区位置生成真实起终点对 (OD Pair)。"""
        spawn_nodes = [n.id for n in self.city_map.nodes if n.node_type == "spawn"]
        all_valid = spawn_nodes if len(spawn_nodes) >= 4 else [n.id for n in self.city_map.nodes]
        if len(all_valid) < 2:
            return None

        # 结合功能区潮汐吸引权重挑选目标方位
        h = self.time_of_day % 24.0
        zones = [z for z in self.city_map.zones if z.nearest_node_id in self.road_graph.nodes]
        origin = str(self.rng.choice(all_valid))

        # 35% 概率指向特定潮汐热点功能区附近门户，65% 穿城门户对流
        if zones and self.rng.random() < 0.45:
            if 7.0 <= h < 9.5:
                hot = [z for z in zones if z.zone_type in ("cbd", "office_tower", "industrial", "school", "university")]
            elif 16.5 <= h < 19.5:
                hot = [z for z in zones if z.zone_type in ("residential", "mall", "park", "train_station")]
            else:
                hot = zones
            chosen_z = hot[int(self.rng.integers(0, len(hot)))] if hot else zones[0]
            # 寻找距热点功能区最近的可达出口节点
            zn = self.road_graph.nodes[chosen_z.nearest_node_id]  # type: ignore[index]
            candidates = sorted(
                [nid for nid in all_valid if nid != origin],
                key=lambda nid: abs(math.hypot(self.road_graph.nodes[nid].x - zn.x, self.road_graph.nodes[nid].z - zn.z) - 120.0),
            )
            if candidates:
                return (origin, candidates[0])

        others = [nid for nid in all_valid if nid != origin]
        # 优先挑选跨城较远目的地，使车辆完整穿越多个信号交叉口
        o_node = self.road_graph.nodes[origin]
        far_others = [
            nid
            for nid in others
            if math.hypot(self.road_graph.nodes[nid].x - o_node.x, self.road_graph.nodes[nid].z - o_node.z) > 130.0
        ]
        pool = far_others if far_others else others
        dest = str(self.rng.choice(pool))
        return (origin, dest)

    def _try_spawn_vehicle(
        self,
        initial_spread: bool = False,
        forced_kind: str | None = None,
        forced_od: tuple[str, str] | None = None,
    ) -> VehicleAgent | None:
        od = forced_od or self._pick_od_pair()
        if not od:
            return None
        origin, dest = od
        route = self.road_graph.find_route(origin, dest, algorithm=self.routing_algo)
        if not route:
            return None

        first_eid = route[0]
        if first_eid in self.road_graph.closed_edges:
            return None
        geom = self.road_graph.geoms[first_eid]
        kind = forced_kind or self._sample_vehicle_kind()
        spec = VEHICLE_SPECS[kind]

        # 检查起始路段各车道的头部空闲距离，避免重叠出生
        lane_order = list(range(geom.edge.lanes))
        if kind in ("bicycle", "bus", "heavy_truck"):
            lane_order.reverse()  # 慢车/大型车优先靠外侧车道行驶
        else:
            self.rng.shuffle(lane_order)

        chosen_lane: int | None = None
        spawn_s = 2.0
        if initial_spread:
            # 初始化铺车时可沿路线随机挑一段空闲位置放置
            pick_idx = int(self.rng.integers(0, max(1, len(route) - 1)))
            first_eid = route[pick_idx]
            geom = self.road_graph.geoms[first_eid]
            route_idx = pick_idx
            cand_s = float(self.rng.uniform(4.0, max(8.0, geom.length - STOP_LINE_MARGIN - 10.0)))
        else:
            route_idx = 0
            cand_s = 2.0

        # 根据下一路口转向意图优先分配对应功能车道（左转靠内侧0道、右转靠外侧道、直行优先中间/外侧直行道）
        first_turn = "S"
        if route_idx + 1 < len(route):
            g_nxt_first = self.road_graph.geoms[route[route_idx + 1]]
            first_turn = classify_turn(geom.heading, g_nxt_first.heading)

        n_lanes = geom.edge.lanes
        if first_turn in ("L", "U"):
            lane_order = list(range(n_lanes))
        elif first_turn == "R":
            lane_order = list(reversed(range(n_lanes)))
        else:
            through_lanes = [ln for ln in range(1, n_lanes)]
            if kind not in ("bicycle", "bus", "heavy_truck"):
                self.rng.shuffle(through_lanes)
            else:
                through_lanes.reverse()
            lane_order = through_lanes + ([0] if n_lanes > 0 else [])

        for ln in lane_order:
            conflict = False
            for v in self.vehicles.values():
                if not v.in_junction and v.edge_id == first_eid and v.lane == ln:
                    if abs(v.s - cand_s) < (spec.length + v.spec.length) * 0.55 + spec.min_gap + 2.5:
                        conflict = True
                        break
            if not conflict:
                chosen_lane = ln
                spawn_s = cand_s
                break

        if chosen_lane is None:
            if not initial_spread and len(self.backlog_queue) < 250:
                self.backlog_queue.append(PendingTrip(origin=origin, dest=dest, kind=kind, queued_at=self.sim_time))
            return None

        self._veh_seq += 1
        color = str(self.rng.choice(spec.colors))
        aggr = float(self.rng.uniform(0.88, 1.15))
        init_spd = min(spec.max_speed, geom.edge.speed_limit) * (0.65 if initial_spread else 0.55)

        veh = VehicleAgent(
            id=f"V{self._veh_seq:04d}",
            spec=spec,
            color=color,
            origin_node=origin,
            dest_node=dest,
            route=route,
            route_idx=route_idx,
            edge_id=first_eid,
            lane=chosen_lane,
            lane_float=float(chosen_lane),
            s=spawn_s,
            speed=init_spd,
            aggressiveness=aggr,
            spawn_time=self.sim_time,
        )
        self._refresh_next_turn(veh)
        veh.x, veh.y, veh.z, veh.heading = self.road_graph.sample_lane_pose(veh.edge_id, veh.s, veh.lane)
        self.vehicles[veh.id] = veh
        return veh

    def _refresh_next_turn(self, veh: VehicleAgent) -> None:
        if veh.route_idx + 1 >= len(veh.route):
            veh.next_turn = "S"
            return
        g_cur = self.road_graph.geoms[veh.edge_id]
        g_nxt = self.road_graph.geoms[veh.route[veh.route_idx + 1]]
        veh.next_turn = classify_turn(g_cur.heading, g_nxt.heading)

    def trigger_event(self, kind: EventKind) -> dict[str, Any]:
        """手动或随机触发一项真实影响交通流与路网阻抗的突发事件。"""
        meta = EVENT_CATALOG[kind]
        self._event_seq += 1
        ev_id = f"EV_{self._event_seq:03d}"
        dur = float(meta["default_duration"])

        core_edges = [
            e for e in self.city_map.edges
            if e.from_node.startswith("N_") and e.to_node.startswith("N_") and e.id not in self.road_graph.closed_edges
        ]
        if not core_edges:
            core_edges = list(self.city_map.edges)
        chosen_edge = core_edges[int(self.rng.integers(0, len(core_edges)))]
        e_geom = self.road_graph.geoms[chosen_edge.id]
        mid_x, _, mid_z, _ = self.road_graph.sample_lane_pose(chosen_edge.id, e_geom.length * 0.5, 0)

        target_eid: str | None = None
        target_nid: str | None = None
        target_vid: str | None = None

        if kind == "breakdown":
            # 挑一辆在途非特种车原地抛锚双闪，若无则降低路段速度
            candidates = [v for v in self.vehicles.values() if not v.in_junction and not v.spec.is_emergency and not v.is_broken_down]
            if candidates:
                victim = candidates[int(self.rng.integers(0, len(candidates)))]
                victim.is_broken_down = True
                victim.speed = 0.0
                victim.turn_signal = "H"
                target_vid = victim.id
                target_eid = victim.edge_id
                mid_x, mid_z = victim.x, victim.z
            else:
                target_eid = chosen_edge.id
                self.road_graph.edge_speed_factors[chosen_edge.id] = 0.5

        elif kind == "construction":
            target_eid = chosen_edge.id
            self.road_graph.edge_speed_factors[chosen_edge.id] = 0.45

        elif kind == "road_closure":
            target_eid = chosen_edge.id
            self.road_graph.closed_edges.add(chosen_edge.id)

        elif kind == "accident":
            target_eid = chosen_edge.id
            self.road_graph.edge_speed_factors[chosen_edge.id] = 0.28
            self._try_spawn_vehicle(forced_kind="ambulance")

        elif kind == "heavy_rain":
            self.weather = "rainy"

        elif kind in ("school_dismissal", "stadium_exit", "mall_closing"):
            for _ in range(10):
                k = "bus" if kind == "stadium_exit" and self.rng.random() < 0.35 else None
                self._try_spawn_vehicle(forced_kind=k)

        elif kind == "signal_fault":
            sig_ids = list(self.signals.keys())
            if sig_ids:
                target_nid = sig_ids[int(self.rng.integers(0, len(sig_ids)))]
                nd = self.road_graph.nodes[target_nid]
                mid_x, mid_z = nd.x, nd.z
                # 故障期间延长全红保护时间模拟闪黄降级低效通行
                for ph in self.signals[target_nid].plan.phases:
                    ph.all_red = 4.5

        elif kind == "ambulance_mission":
            amb = self._try_spawn_vehicle(forced_kind="ambulance")
            if amb:
                target_vid = amb.id
                mid_x, mid_z = amb.x, amb.z

        elif kind == "firetruck_mission":
            ft = self._try_spawn_vehicle(forced_kind="fire_truck")
            if ft:
                target_vid = ft.id
                mid_x, mid_z = ft.x, ft.z

        ev = ActiveTrafficEvent(
            event_id=ev_id,
            kind=kind,
            name_zh=meta["name_zh"],
            start_sim_time=self.sim_time,
            duration=dur,
            target_edge_id=target_eid,
            target_node_id=target_nid,
            target_vehicle_id=target_vid,
            x=mid_x,
            z=mid_z,
            description=meta["description"],
        )
        self.active_events.append(ev)
        self.log_event("WARN", f"突发事件：{meta['name_zh']} — {meta['description']}")
        return ev.serialize(self.sim_time)

    def _cleanup_expired_events(self) -> None:
        keep: list[ActiveTrafficEvent] = []
        for ev in self.active_events:
            if not ev.is_expired(self.sim_time):
                keep.append(ev)
                continue
            if ev.target_edge_id:
                self.road_graph.closed_edges.discard(ev.target_edge_id)
                self.road_graph.edge_speed_factors.pop(ev.target_edge_id, None)
            if ev.target_vehicle_id and ev.target_vehicle_id in self.vehicles:
                v = self.vehicles[ev.target_vehicle_id]
                v.is_broken_down = False
                v.turn_signal = ""
            if ev.kind == "signal_fault" and ev.target_node_id in self.signals:
                for ph in self.signals[ev.target_node_id].plan.phases:
                    ph.all_red = 1.5
            if ev.kind == "heavy_rain" and self.weather == "rainy":
                self.weather = "cloudy"
            self.log_event("INFO", f"事件解除：{ev.name_zh} 已恢复正常通行。")
        self.active_events = keep

    def _car_following_accel(
        self,
        v: float,
        v_max: float,
        gap: float,
        v_lead: float,
        spec: VehicleTypeSpec,
        aggr: float,
        w_mod: dict[str, float],
    ) -> float:
        """执行 IDM 或 Krauss 跟驰加速度计算。"""
        v0 = max(1.5, v_max * w_mod["speed"] * aggr)
        T = (spec.time_headway * w_mod["headway"]) / aggr
        a = spec.max_accel * aggr
        b = max(1.0, spec.comfort_decel * w_mod["decel"])
        s0 = spec.min_gap

        if self.car_following == "Krauss":
            # SUMO 经典 Krauss 安全速度模型
            tau = T
            denom = ((v + v_lead) / (2.0 * b)) + tau
            v_safe = v_lead + (gap - s0 - v_lead * tau) / max(denom, 0.25)
            v_des = min(v0, v + a * self.dt, max(0.0, v_safe))
            # 确定性微小驾驶员不完美扰动（绑定车辆瞬时速度哈希，不破坏跨种子可复现性）
            imperfection = 0.08 * a * (0.5 - ((int(v * 100) % 10) / 10.0))
            v_next = max(0.0, v_des - max(0.0, imperfection * self.dt))
            raw_acc = (v_next - v) / self.dt
            return max(-spec.max_decel, min(a, raw_acc))

        # 默认：IDM (Intelligent Driver Model)
        eff_gap = max(0.15, gap)
        dv = v - v_lead
        s_star = s0 + max(0.0, v * T + (v * dv) / (2.0 * math.sqrt(a * b)))
        free_term = (v / v0) ** 4
        int_term = (s_star / eff_gap) ** 2
        acc = a * (1.0 - free_term - int_term)
        return max(-spec.max_decel, min(a, acc))

    def step(self, num_substeps: int = 1) -> None:
        """推进固定步长微观交通仿真。"""
        t_start = time.perf_counter()
        for _ in range(max(1, num_substeps)):
            self._single_step(self.dt)
        self.last_step_ms = round((time.perf_counter() - t_start) * 1000.0, 2)

    def _single_step(self, dt: float) -> None:
        self.sim_time += dt
        self.step_count += 1
        # 仿真时间每 60 秒推进城市 24 小时时钟约 6 分钟（使昼夜与早晚高峰自然演进，同时允许用户随时手动拨动时钟）
        self.time_of_day = (self.time_of_day + (dt / 600.0)) % 24.0

        self._cleanup_expired_events()

        # 1. 按时段 OD 需求发车 + 消化待入网积压队列（匹配交叉口物理饱和流率，避免超容量死锁）
        tod_factor, _ = self._time_of_day_demand_factor()
        n_signals = max(1, len(self.signals))
        total_lane_km = sum(g.length * g.edge.lanes for g in self.road_graph.geoms.values()) / 1000.0
        base_rate = min(2.6, 0.22 + 0.036 * n_signals) * tod_factor * self.demand_scale
        max_active_cap = min(450, max(48, int(total_lane_km * 12.0)))

        if len(self.vehicles) < max_active_cap:
            # 优先放行积压队列
            if self.backlog_queue:
                pending = self.backlog_queue.popleft()
                spawned = self._try_spawn_vehicle(forced_kind=pending.kind, forced_od=(pending.origin, pending.dest))
                if spawned is None:
                    self.backlog_queue.appendleft(pending)

            self._spawn_accum += base_rate * dt
            while self._spawn_accum >= 1.0 and len(self.vehicles) < max_active_cap:
                self._spawn_accum -= 1.0
                self._try_spawn_vehicle()

        # 2. 构建每条路段、每条车道的有序车辆索引 + 空间占有率
        lane_lists: dict[tuple[str, int], list[VehicleAgent]] = {}
        edge_veh_len_sum: dict[str, float] = {}
        junction_occupants: dict[str, list[VehicleAgent]] = {}

        for v in self.vehicles.values():
            if v.in_junction:
                junction_occupants.setdefault(v.junction_node_id, []).append(v)
            else:
                lane_lists.setdefault((v.edge_id, v.lane), []).append(v)
                edge_veh_len_sum[v.edge_id] = edge_veh_len_sum.get(v.edge_id, 0.0) + v.spec.length + v.spec.min_gap

        for lst in lane_lists.values():
            lst.sort(key=lambda item: item.s)

        edge_occupancy: dict[str, float] = {}
        for eid, geom in self.road_graph.geoms.items():
            cap_len = max(20.0, geom.length * geom.edge.lanes)
            edge_occupancy[eid] = min(1.0, edge_veh_len_sum.get(eid, 0.0) / cap_len)

        # 定期更新路网动态阻抗并允许严重受阻车辆重规划路线
        self._reroute_timer += dt
        if self._reroute_timer >= 4.0:
            self._reroute_timer = 0.0
            self.road_graph.update_dynamic_weights(edge_occupancy)
            for v in self.vehicles.values():
                if v.in_junction or v.route_idx + 1 >= len(v.route):
                    continue
                next_eid = v.route[v.route_idx + 1]
                if next_eid in self.road_graph.closed_edges or (v.wait_time > 36.0 and v.reroute_count < 3):
                    cur_to = self.road_graph.edges[v.edge_id].to_node
                    new_tail = self.road_graph.find_route(cur_to, v.dest_node, algorithm=self.routing_algo)
                    if new_tail:
                        v.route = v.route[: v.route_idx + 1] + new_tail
                        v.reroute_count += 1
                        self._refresh_next_turn(v)

        # 3. 采集每个信号控制路口的微观观测并推进 8 大智能调度算法
        for nid, sig_unit in self.signals.items():
            obs = self._collect_intersection_obs(nid, lane_lists, edge_occupancy, dt)
            self.dispatcher.step_unit(sig_unit, obs, dt)

        # 4. MOBIL 换道与交叉口转向车道预对齐
        w_mod = WEATHER_MODIFIERS[self.weather]
        self._perform_lane_changes(lane_lists, w_mod, dt)

        # 重新排序换道后的车道列表
        lane_lists.clear()
        for v in self.vehicles.values():
            if not v.in_junction:
                lane_lists.setdefault((v.edge_id, v.lane), []).append(v)
        for lst in lane_lists.values():
            lst.sort(key=lambda item: item.s)

        # 5. 更新所有车辆纵向跟驰、停止线排队、交叉口冲突检测与弧线转向运动
        finished_ids: list[str] = []
        for (eid, ln), lst in lane_lists.items():
            geom = self.road_graph.geoms[eid]
            stop_s = max(5.0, geom.length - STOP_LINE_MARGIN)
            speed_factor = self.road_graph.edge_speed_factors.get(eid, 1.0)
            eff_edge_vmax = geom.edge.speed_limit * speed_factor
            to_node = self.road_graph.nodes[geom.edge.to_node]
            sig = self.signals.get(to_node.id)

            for idx, v in enumerate(lst):
                v.travel_time += dt
                v.lane_change_cooldown = max(0.0, v.lane_change_cooldown - dt)
                # 横向换道视觉平滑收敛
                if abs(v.lane_float - float(v.lane)) > 0.005:
                    diff = float(v.lane) - v.lane_float
                    step_lat = math.copysign(min(abs(diff), dt * 2.2), diff)
                    v.lane_float += step_lat
                else:
                    v.lane_float = float(v.lane)

                if v.is_broken_down:
                    v.speed = 0.0
                    v.accel = 0.0
                    v.wait_time += dt
                    v.turn_signal = "H"
                    continue

                # 寻找前车约束
                gap = 1e5
                v_lead = eff_edge_vmax
                if idx + 1 < len(lst):
                    leader = lst[idx + 1]
                    gap = max(0.1, (leader.s - leader.spec.length * 0.5) - (v.s + v.spec.length * 0.5))
                    v_lead = leader.speed

                # 检查路口红绿灯、下游回溢保护与交叉口内部冲突保护
                dist_to_stop = stop_s - (v.s + v.spec.length * 0.5)
                must_hold_at_stopline = False

                if -1.5 <= dist_to_stop <= 45.0:
                    if dist_to_stop <= 36.0 and v.next_turn in ("L", "U"):
                        v.turn_signal = "L"
                    elif dist_to_stop <= 36.0 and v.next_turn == "R":
                        v.turn_signal = "R"
                    elif abs(v.lane_float - float(v.lane)) < 0.08:
                        v.turn_signal = ""

                    if sig is not None:
                        light = sig.can_vehicle_enter(geom.approach_dir, v.next_turn, is_emergency=v.spec.is_emergency)
                        if light == "R":
                            must_hold_at_stopline = True
                        elif light == "Y" and dist_to_stop > (v.speed**2) / (2.0 * max(1.5, v.spec.comfort_decel * 1.15)):
                            must_hold_at_stopline = True

                    # 下游路段回溢保护 (Spillback Protection) & 交叉口盒区冲突检测
                    if not must_hold_at_stopline and dist_to_stop <= 8.0 and v.route_idx + 1 < len(v.route):
                        nxt_eid = v.route[v.route_idx + 1]
                        if nxt_eid in self.road_graph.closed_edges:
                            must_hold_at_stopline = True
                        else:
                            nxt_geom = self.road_graph.geoms[nxt_eid]
                            nxt_to_node = self.road_graph.nodes[nxt_geom.edge.to_node]
                            is_exit_leg = nxt_to_node.node_type in ("spawn", "ramp")
                            target_ln = min(v.lane, nxt_geom.edge.lanes - 1)
                            nxt_lane_vehs = lane_lists.get((nxt_eid, target_ln), [])
                            req_clear = (v.spec.length + 1.8) if (is_exit_leg or v.wait_time > 18.0) else (v.spec.length + 5.2)
                            if nxt_lane_vehs and nxt_lane_vehs[0].s < req_clear:
                                must_hold_at_stopline = True
                            # 检查路口盒区内是否有冲突方向车辆正在转向穿行
                            for occ_v in junction_occupants.get(to_node.id, []):
                                if abs(math.sin(occ_v.heading - geom.heading)) > 0.45 and occ_v.junc_s < occ_v.junc_len * 0.72:
                                    must_hold_at_stopline = True
                                    break

                if must_hold_at_stopline and dist_to_stop >= -1.2:
                    stop_gap = max(0.05, dist_to_stop)
                    if stop_gap < gap:
                        gap = stop_gap
                        v_lead = 0.0

                vmax = min(v.spec.max_speed, eff_edge_vmax)
                # 临近转弯时合理降低入弯目标速度
                if v.next_turn in ("L", "R", "U") and dist_to_stop < 22.0:
                    vmax = min(vmax, 7.2 if v.next_turn == "R" else 8.5)

                acc = self._car_following_accel(v.speed, vmax, gap, v_lead, v.spec, v.aggressiveness, w_mod)
                new_speed = max(0.0, v.speed + acc * dt)
                ds = 0.5 * (v.speed + new_speed) * dt
                if must_hold_at_stopline and dist_to_stop >= 0.0 and ds > dist_to_stop:
                    ds = max(0.0, dist_to_stop * 0.5)
                    new_speed = 0.0
                    acc = -v.speed / dt

                v.accel = acc
                v.speed = new_speed
                v.s += ds
                v.distance_traveled += ds
                v.wheel_angle = (v.wheel_angle + ds / max(0.2, v.spec.wheel_radius)) % (2.0 * math.pi)
                self._accumulate_emissions(v, ds, dt)

                if v.speed < 0.35:
                    v.wait_time += dt
                    if not v.currently_stopped:
                        v.currently_stopped = True
                        v.stop_count += 1
                elif v.speed > 1.2:
                    v.currently_stopped = False

                # 判断是否越过停止线进入交叉口转向弧线，或到达终点门户
                if v.s + v.spec.length * 0.5 >= stop_s and not must_hold_at_stopline:
                    if v.route_idx + 1 >= len(v.route):
                        if v.s >= geom.length - 3.0:
                            finished_ids.append(v.id)
                            continue
                    else:
                        self._enter_junction_arc(v, to_node.id)
                        junction_occupants.setdefault(to_node.id, []).append(v)
                        continue

                prev_h = v.heading
                v.x, v.y, v.z, v.heading = self._sample_pose_float_lane(v.edge_id, v.s, v.lane_float)
                dh = (v.heading - prev_h + math.pi) % (2.0 * math.pi) - math.pi
                lat_steer = 0.24 * (float(v.lane) - v.lane_float)
                v.steer_angle = max(-0.55, min(0.55, dh * 2.8 + lat_steer))

        # 6. 推进正在交叉口内部沿二次贝塞尔转向弧线行驶的车辆
        for nid, j_list in list(junction_occupants.items()):
            for v in j_list:
                if not v.in_junction or v.id in finished_ids:
                    continue
                v.travel_time += dt
                turn_vmax = 7.5 if v.next_turn in ("R", "U") else (8.8 if v.next_turn == "L" else 12.5)
                target_v = min(v.spec.max_speed, turn_vmax * w_mod["speed"])
                v.accel = max(-v.spec.comfort_decel, min(v.spec.max_accel, (target_v - v.speed) * 1.6))
                v.speed = max(2.2, v.speed + v.accel * dt)
                ds = v.speed * dt
                v.junc_s += ds
                v.distance_traveled += ds
                v.wheel_angle = (v.wheel_angle + ds / max(0.2, v.spec.wheel_radius)) % (2.0 * math.pi)
                self._accumulate_emissions(v, ds, dt)

                t = min(1.0, v.junc_s / max(1.0, v.junc_len))
                mt = 1.0 - t
                nx_pos = mt * mt * v.junc_p0[0] + 2 * mt * t * v.junc_ctrl[0] + t * t * v.junc_p2[0]
                ny_pos = mt * mt * v.junc_p0[1] + 2 * mt * t * v.junc_ctrl[1] + t * t * v.junc_p2[1]
                nz_pos = mt * mt * v.junc_p0[2] + 2 * mt * t * v.junc_ctrl[2] + t * t * v.junc_p2[2]

                # 贝塞尔切线向量计算精确车头朝向与前轮转向偏角
                tx = 2 * mt * (v.junc_ctrl[0] - v.junc_p0[0]) + 2 * t * (v.junc_p2[0] - v.junc_ctrl[0])
                tz = 2 * mt * (v.junc_ctrl[2] - v.junc_p0[2]) + 2 * t * (v.junc_p2[2] - v.junc_ctrl[2])
                new_h = math.atan2(tz, tx) if math.hypot(tx, tz) > 1e-4 else v.junc_h1
                dh = (new_h - v.heading + math.pi) % (2.0 * math.pi) - math.pi
                curvature = dh / max(ds, 0.25)
                v.steer_angle = max(-0.58, min(0.58, math.atan(v.spec.wheelbase * curvature)))
                v.x, v.y, v.z, v.heading = nx_pos, ny_pos, nz_pos, new_h

                if t >= 1.0:
                    # 驶出路口弧线，正式进入下一条有向路段
                    v.in_junction = False
                    v.junction_node_id = ""
                    v.route_idx += 1
                    v.edge_id = v.route[v.route_idx]
                    nxt_lanes = self.road_graph.geoms[v.edge_id].edge.lanes
                    v.lane = min(v.lane, nxt_lanes - 1)
                    v.lane_float = float(v.lane)
                    v.s = min(STOP_LINE_MARGIN + 1.0, self.road_graph.geoms[v.edge_id].length * 0.35)
                    v.turn_signal = ""
                    v.steer_angle = 0.0
                    self._refresh_next_turn(v)

        # 7. 结算已完成行程的车辆
        for vid in finished_ids:
            done_v = self.vehicles.pop(vid, None)
            if done_v:
                self.completed_trips += 1
                self.completed_wait_sum += done_v.wait_time
                self.completed_travel_sum += done_v.travel_time
                self.completed_stops_sum += done_v.stop_count
                if done_v.spec.is_emergency:
                    self.emergency_completed += 1
                    self.emergency_travel_sum += done_v.travel_time

        # 8. 更新行人沿人行道行走及斑马线信号灯等待过街
        self._step_pedestrians(dt)

        # 9. 每 2.0 仿真秒记录一次真实统计序列与回放关键帧
        self._history_timer += dt
        if self._history_timer >= 2.0:
            self._history_timer = 0.0
            snap_metrics = self.compute_metrics()
            self.metrics_history.append(snap_metrics)
            if len(self.replay_frames) == 0 or (self.sim_time - self.replay_frames[-1]["sim_time"]) >= 4.0:
                self.replay_frames.append(
                    {
                        "sim_time": round(self.sim_time, 1),
                        "clock": self.formatted_clock(),
                        "vehicle_count": len(self.vehicles),
                        "metrics": snap_metrics,
                    }
                )

    def _accumulate_emissions(self, v: VehicleAgent, ds_m: float, dt: float) -> None:
        dkm = ds_m / 1000.0
        self.total_distance_km += dkm
        # 行驶油耗 + 怠速等待油耗
        idle_l = (0.00028 * dt) if (v.speed < 0.5 and v.spec.fuel_l_per_100km > 0) else 0.0
        accel_factor = 1.0 + 0.18 * max(0.0, v.accel)
        fuel = (dkm * (v.spec.fuel_l_per_100km / 100.0) * accel_factor) + idle_l
        co2_kg = (dkm * v.spec.co2_g_per_km * accel_factor + idle_l * 2310.0) / 1000.0
        self.total_fuel_liters += fuel
        self.total_co2_kg += co2_kg

    def _sample_pose_float_lane(self, edge_id: str, s: float, lane_float: float) -> tuple[float, float, float, float]:
        l0 = int(math.floor(lane_float))
        l1 = int(math.ceil(lane_float))
        if l0 == l1:
            return self.road_graph.sample_lane_pose(edge_id, s, l0)
        p0 = self.road_graph.sample_lane_pose(edge_id, s, l0)
        p1 = self.road_graph.sample_lane_pose(edge_id, s, l1)
        alpha = lane_float - l0
        return (
            p0[0] + (p1[0] - p0[0]) * alpha,
            p0[1] + (p1[1] - p0[1]) * alpha,
            p0[2] + (p1[2] - p0[2]) * alpha,
            p0[3],
        )

    def _enter_junction_arc(self, v: VehicleAgent, node_id: str) -> None:
        nxt_eid = v.route[v.route_idx + 1]
        g_cur = self.road_graph.geoms[v.edge_id]
        g_nxt = self.road_graph.geoms[nxt_eid]
        target_lane = min(v.lane, g_nxt.edge.lanes - 1)
        if v.next_turn in ("L", "U"):
            target_lane = 0
        elif v.next_turn == "R":
            target_lane = g_nxt.edge.lanes - 1
        elif g_nxt.edge.lanes >= 2 and target_lane == 0:
            # 直行驶入多车道路段时优先进入直行道 (lane>=1)，避免占满下一路口的左转专用道
            target_lane = 1

        p0_x, p0_y, p0_z, h0 = self.road_graph.sample_lane_pose(
            v.edge_id, max(2.0, g_cur.length - STOP_LINE_MARGIN), v.lane
        )
        entry_s = min(STOP_LINE_MARGIN + 1.0, g_nxt.length * 0.35)
        p2_x, p2_y, p2_z, h1 = self.road_graph.sample_lane_pose(nxt_eid, entry_s, target_lane)

        nd = self.road_graph.nodes[node_id]
        # 控制点向入弯切线延伸方向与节点中心平滑融合，使左转大弯、右转小弯完全贴合真实路口轨迹
        tangent_reach = 6.5 if v.next_turn == "L" else (4.2 if v.next_turn == "R" else 5.0)
        ctrl_x = 0.5 * (p0_x + math.cos(h0) * tangent_reach + nd.x)
        ctrl_z = 0.5 * (p0_z + math.sin(h0) * tangent_reach + nd.z)
        ctrl_y = 0.5 * (p0_y + p2_y)

        chord = math.hypot(p2_x - p0_x, p2_z - p0_z)
        arc_len = max(6.0, 0.55 * (math.hypot(ctrl_x - p0_x, ctrl_z - p0_z) + math.hypot(p2_x - ctrl_x, p2_z - ctrl_z)) + 0.45 * chord)

        v.in_junction = True
        v.junction_node_id = node_id
        v.junc_p0 = (p0_x, p0_y, p0_z)
        v.junc_ctrl = (ctrl_x, ctrl_y, ctrl_z)
        v.junc_p2 = (p2_x, p2_y, p2_z)
        v.junc_h0 = h0
        v.junc_h1 = h1
        v.junc_len = arc_len
        v.junc_s = 0.0
        v.lane = target_lane
        v.lane_float = float(target_lane)

    def _perform_lane_changes(
        self,
        lane_lists: dict[tuple[str, int], list[VehicleAgent]],
        w_mod: dict[str, float],
        dt: float,
    ) -> None:
        """执行转向车道预对齐与 MOBIL 安全超车换道。"""
        for (eid, ln), lst in list(lane_lists.items()):
            geom = self.road_graph.geoms[eid]
            num_lanes = geom.edge.lanes
            if num_lanes <= 1:
                continue

            for idx, v in enumerate(list(lst)):
                if v.is_broken_down or v.lane_change_cooldown > 0.0 or v.s < 4.5 or v.s > geom.length - STOP_LINE_MARGIN - 2.5:
                    continue

                desired_dir = 0
                mandatory_align = False
                # 1) 转向预对齐需求：左转靠内侧车道 (0)，右转靠外侧车道 (num_lanes-1)，直行让出内侧左转道
                if v.next_turn in ("L", "U") and ln > 0:
                    desired_dir = -1
                    mandatory_align = True
                elif v.next_turn == "R" and ln < num_lanes - 1:
                    desired_dir = 1
                    mandatory_align = True
                elif v.next_turn == "S" and ln == 0 and num_lanes >= 2:
                    desired_dir = 1
                    mandatory_align = True
                else:
                    # 2) 超车换道需求：前方 24m 内有慢车或抛锚车阻挡
                    if idx + 1 < len(lst):
                        lead = lst[idx + 1]
                        gap = lead.s - v.s - 0.5 * (lead.spec.length + v.spec.length)
                        if gap < 24.0 and (lead.is_broken_down or lead.speed < min(v.spec.max_speed, geom.edge.speed_limit) * 0.68):
                            if ln > 1:
                                desired_dir = -1
                            elif ln + 1 < num_lanes:
                                desired_dir = 1

                if desired_dir == 0:
                    continue

                target_ln = ln + desired_dir
                if not (0 <= target_ln < num_lanes):
                    continue

                # 安全间距校验 (MOBIL Safety Criterion)
                neighbors = lane_lists.get((eid, target_ln), [])
                safe = True
                for nb in neighbors:
                    dist = nb.s - v.s
                    min_clear = 0.5 * (nb.spec.length + v.spec.length) + v.spec.min_gap + (1.4 if mandatory_align else 2.2)
                    if dist >= 0 and dist < min_clear + max(0.0, v.speed - nb.speed) * 0.85:
                        safe = False
                        break
                    if dist < 0 and (-dist) < min_clear + max(0.0, nb.speed - v.speed) * 0.95:
                        safe = False
                        break

                if safe:
                    v.lane = target_ln
                    v.lane_change_cooldown = 1.8 if mandatory_align else 3.2
                    v.turn_signal = "L" if desired_dir < 0 else "R"

    def _collect_intersection_obs(
        self,
        node_id: str,
        lane_lists: dict[tuple[str, int], list[VehicleAgent]],
        edge_occupancy: dict[str, float],
        dt: float,
    ) -> IntersectionObservation:
        nd = self.road_graph.nodes[node_id]
        queues: dict[str, int] = {}
        near: dict[str, int] = {}
        waits: dict[str, float] = {}
        down_occ: dict[str, float] = {}
        arr_ema = self.arrival_ema.setdefault(node_id, {})
        emergency_mov: str | None = None

        # 遍历驶入该节点的所有有向进口路段
        for u_id, _, edata in self.road_graph.graph.in_edges(node_id, data=True):
            eid = edata["edge_id"]
            geom = self.road_graph.geoms[eid]
            stop_s = max(5.0, geom.length - STOP_LINE_MARGIN)
            app = geom.approach_dir

            for ln in range(geom.edge.lanes):
                for v in lane_lists.get((eid, ln), []):
                    trn = "L" if v.next_turn == "U" else v.next_turn
                    mov = f"{app}_{trn}"
                    dist_stop = stop_s - v.s
                    if v.spec.is_emergency and dist_stop <= 75.0:
                        emergency_mov = mov
                    if v.speed < 1.6 and dist_stop <= 68.0:
                        queues[mov] = queues.get(mov, 0) + 1
                        waits[mov] = max(waits.get(mov, 0.0), v.wait_time)
                    elif dist_stop <= 38.0:
                        near[mov] = near.get(mov, 0) + 1

                    # 关联该转向对应的下游出口道路占有率
                    if v.route_idx + 1 < len(v.route):
                        down_eid = v.route[v.route_idx + 1]
                        down_occ[mov] = max(down_occ.get(mov, 0.0), edge_occupancy.get(down_eid, 0.0))

        # 更新各流向指数平滑到达流率 (veh/s)
        alpha = min(1.0, dt / 15.0)
        for mov in ("E_S", "W_S", "E_L", "W_L", "N_S", "S_S", "N_L", "S_L"):
            inst_rate = (queues.get(mov, 0) * 0.12 + near.get(mov, 0) * 0.25)
            arr_ema[mov] = (1.0 - alpha) * arr_ema.get(mov, 0.08) + alpha * inst_rate

        return IntersectionObservation(
            node_id=node_id,
            x=nd.x,
            z=nd.z,
            sim_time=self.sim_time,
            queue_by_movement=queues,
            approaching_near_by_movement=near,
            wait_time_by_movement=waits,
            arrival_rate_by_movement=dict(arr_ema),
            downstream_occupancy_by_movement=down_occ,
            emergency_movement=emergency_mov,
        )

    def _step_pedestrians(self, dt: float) -> None:
        for ped in self.pedestrians:
            sig = self.signals.get(ped.node_id)
            next_p = ped.progress + ped.direction * ped.speed * dt
            # 即将踏入斑马线机动车道区间 [-9.5, +9.5] 时检查行人信号灯
            entering_curb = (
                (ped.direction > 0 and -10.8 <= ped.progress < -9.2)
                or (ped.direction < 0 and 9.2 < ped.progress <= 10.8)
            )
            if entering_curb and sig is not None and not sig.can_pedestrian_cross(ped.axis):
                ped.waiting = True
                continue

            ped.waiting = False
            ped.progress = next_p
            ped.walk_phase = (ped.walk_phase + ped.speed * dt * 4.2) % (2.0 * math.pi)
            if abs(ped.progress) > 18.5:
                ped.direction *= -1
                ped.progress = math.copysign(18.0, ped.progress)
            self._update_ped_world_pos(ped)

    def compute_metrics(self) -> dict[str, Any]:
        """计算全部 13+ 项真实交通工程指标与区域/路口排行数据（严禁使用任何随机数填充）。"""
        vehs = list(self.vehicles.values())
        n_active = len(vehs)
        n_backlog = len(self.backlog_queue)

        avg_speed_ms = (sum(v.speed for v in vehs) / n_active) if n_active > 0 else 0.0
        avg_speed_kmh = avg_speed_ms * 3.6
        queued_vehs = [v for v in vehs if v.speed < 1.4]
        queue_count = len(queued_vehs)

        active_wait_avg = (sum(v.wait_time for v in vehs) / n_active) if n_active > 0 else 0.0
        hist_wait_avg = (self.completed_wait_sum / self.completed_trips) if self.completed_trips > 0 else active_wait_avg
        blended_wait = 0.55 * active_wait_avg + 0.45 * hist_wait_avg

        avg_travel = (
            self.completed_travel_sum / self.completed_trips
            if self.completed_trips > 0
            else ((sum(v.travel_time for v in vehs) / n_active) if n_active > 0 else 0.0)
        )
        total_stops = self.completed_stops_sum + sum(v.stop_count for v in vehs)
        # 累计延误 = 所有已完成与在途车辆等待延误 + 未能进入路网积压车辆的门户等待延误
        backlog_delay = sum(max(0.0, self.sim_time - item.queued_at) for item in self.backlog_queue)
        cumulative_delay = self.completed_wait_sum + sum(v.wait_time for v in vehs) + backlog_delay

        # 全网道路空间密度与通行饱和度
        total_lane_km = sum(g.length * g.edge.lanes for g in self.road_graph.geoms.values()) / 1000.0
        density_veh_per_km = n_active / max(0.2, total_lane_km)
        # 宏观交通流率 Q = K * V (veh/h/lane)
        flow_vph = density_veh_per_km * avg_speed_kmh
        free_speed_kmh = 52.0
        speed_drop = max(0.0, 1.0 - (avg_speed_kmh / free_speed_kmh)) if n_active > 0 else 0.0
        queue_ratio = (queue_count / max(1, n_active)) if n_active > 0 else 0.0
        # 拥堵指数 TCI ∈ [1.0, 10.0]（对标城市交通运行指数定义：1~2 畅通，2~4 基本畅通，4~6 轻度拥堵，6~8 中度拥堵，8~10 严重拥堵）
        congestion_index = round(min(10.0, 1.0 + 5.2 * speed_drop + 3.8 * queue_ratio), 2)

        # 每个路口的排队与饱和度排行
        intersection_ranking: list[dict[str, Any]] = []
        edge_heat: dict[str, dict[str, Any]] = {}

        edge_counts: dict[str, int] = {}
        edge_queues: dict[str, int] = {}
        edge_speed_sums: dict[str, float] = {}
        for v in vehs:
            if not v.in_junction:
                edge_counts[v.edge_id] = edge_counts.get(v.edge_id, 0) + 1
                edge_speed_sums[v.edge_id] = edge_speed_sums.get(v.edge_id, 0.0) + v.speed
                if v.speed < 1.4:
                    edge_queues[v.edge_id] = edge_queues.get(v.edge_id, 0) + 1

        for eid, geom in self.road_graph.geoms.items():
            cnt = edge_counts.get(eid, 0)
            q_cnt = edge_queues.get(eid, 0)
            cap = max(2.0, (geom.length * geom.edge.lanes) / 8.0)
            sat = min(1.2, cnt / cap)
            e_avg_v = (edge_speed_sums.get(eid, 0.0) / cnt) if cnt > 0 else geom.edge.speed_limit
            # 5 级热力颜色分级：0=绿色畅通, 1=黄色轻度, 2=橙色中度, 3=红色严重, 4=深红锁死
            if eid in self.road_graph.closed_edges or sat >= 0.88:
                level = 4
            elif sat >= 0.65 or (cnt > 1 and e_avg_v < geom.edge.speed_limit * 0.30):
                level = 3
            elif sat >= 0.42 or (cnt > 1 and e_avg_v < geom.edge.speed_limit * 0.52):
                level = 2
            elif sat >= 0.22:
                level = 1
            else:
                level = 0
            edge_heat[eid] = {
                "count": cnt,
                "queue": q_cnt,
                "saturation": round(sat, 2),
                "avg_speed_kmh": round(e_avg_v * 3.6, 1),
                "level": level,
            }

        for nid, sig in self.signals.items():
            nd = self.road_graph.nodes[nid]
            in_q = 0
            in_cnt = 0
            in_cap = 1.0
            for _, _, edata in self.road_graph.graph.in_edges(nid, data=True):
                ieid = edata["edge_id"]
                in_q += edge_queues.get(ieid, 0)
                in_cnt += edge_counts.get(ieid, 0)
                g = self.road_graph.geoms[ieid]
                in_cap += (g.length * g.edge.lanes) / 8.5
            sat_pct = round(min(100.0, (in_cnt / max(1.0, in_cap)) * 100.0), 1)
            intersection_ranking.append(
                {
                    "node_id": nid,
                    "name": nd.name,
                    "queue": in_q,
                    "vehicles": in_cnt,
                    "saturation_pct": sat_pct,
                    "phase_name": sig.get_phase().name_zh,
                }
            )
        intersection_ranking.sort(key=lambda item: (item["queue"], item["saturation_pct"]), reverse=True)

        # 等待时间分布直方图（5 个真实区间桶）
        wait_bins = [0, 0, 0, 0, 0]  # 0-10s, 10-25s, 25-45s, 45-70s, >70s
        for v in vehs:
            wt = v.wait_time
            if wt < 10:
                wait_bins[0] += 1
            elif wt < 25:
                wait_bins[1] += 1
            elif wt < 45:
                wait_bins[2] += 1
            elif wt < 70:
                wait_bins[3] += 1
            else:
                wait_bins[4] += 1

        # 各城市功能区实时周边活跃交通需求统计
        zone_demand: dict[str, int] = {}
        for z in self.city_map.zones:
            if z.zone_type in ("river", "bridge", "expressway", "elevated", "tunnel"):
                continue
            z_cnt = sum(1 for v in vehs if abs(v.x - z.x) <= z.width * 0.85 + 35.0 and abs(v.z - z.z) <= z.depth * 0.85 + 35.0)
            zone_demand[z.zone_type] = zone_demand.get(z.zone_type, 0) + z_cnt

        throughput_vph = round((self.completed_trips / max(10.0, self.sim_time)) * 3600.0, 1)

        return {
            "sim_time": round(self.sim_time, 1),
            "clock": self.formatted_clock(),
            "active_vehicles": n_active,
            "backlog_vehicles": n_backlog,
            "pedestrian_count": len(self.pedestrians),
            "completed_trips": self.completed_trips,
            "throughput_vph": throughput_vph,
            "avg_speed_kmh": round(avg_speed_kmh, 2),
            "avg_wait_sec": round(blended_wait, 2),
            "avg_travel_sec": round(avg_travel, 2),
            "queue_length": queue_count,
            "congestion_index": congestion_index,
            "saturation_pct": round(
                sum(x["saturation_pct"] for x in intersection_ranking) / max(1, len(intersection_ranking)), 1
            ),
            "total_stops": total_stops,
            "cumulative_delay_sec": round(cumulative_delay, 1),
            "fuel_liters": round(self.total_fuel_liters, 3),
            "co2_kg": round(self.total_co2_kg, 3),
            "density_veh_km": round(density_veh_per_km, 2),
            "mfd_flow_vph": round(flow_vph, 1),
            "wait_histogram": wait_bins,
            "intersection_ranking": intersection_ranking[:8],
            "zone_demand": zone_demand,
            "edge_heat": edge_heat,
            "physics_step_ms": self.last_step_ms,
        }

    def get_vehicle_detail(self, vehicle_id: str) -> dict[str, Any] | None:
        v = self.vehicles.get(vehicle_id)
        if not v:
            return None
        rem_dist = 0.0
        if not v.in_junction and v.edge_id in self.road_graph.geoms:
            rem_dist += max(0.0, self.road_graph.geoms[v.edge_id].length - v.s)
        for eid in v.route[v.route_idx + 1 :]:
            if eid in self.road_graph.geoms:
                rem_dist += self.road_graph.geoms[eid].length
        return {
            "id": v.id,
            "kind": v.spec.kind,
            "label_zh": v.spec.label_zh,
            "color": v.color,
            "speed_kmh": round(v.speed * 3.6, 1),
            "max_speed_kmh": round(v.spec.max_speed * 3.6, 1),
            "accel": round(v.accel, 2),
            "origin_node": v.origin_node,
            "dest_node": v.dest_node,
            "current_edge": v.edge_id,
            "lane": v.lane,
            "route": v.route,
            "route_idx": v.route_idx,
            "distance_traveled_m": round(v.distance_traveled, 1),
            "remaining_distance_m": round(rem_dist, 1),
            "wait_time_sec": round(v.wait_time, 1),
            "travel_time_sec": round(v.travel_time, 1),
            "stop_count": v.stop_count,
            "reroute_count": v.reroute_count,
            "next_turn": v.next_turn,
            "turn_signal": v.turn_signal,
            "is_broken_down": v.is_broken_down,
            "aggressiveness": round(v.aggressiveness, 2),
        }

    def update_signal_plan(self, node_id: str, plan: SignalPlanConfig) -> tuple[bool, str]:
        if node_id not in self.signals:
            return False, f"未找到信号控制路口: {node_id}"
        ok, msg = self.signals[node_id].update_plan(plan)
        if ok:
            for nd in self.city_map.nodes:
                if nd.id == node_id:
                    nd.signal_plan = plan
                    break
        return ok, msg

    def snapshot(self, include_entities: bool = True) -> dict[str, Any]:
        """生成通过 WebSocket 推送给前端渲染层与监控面板的完整实时帧。"""
        metrics = self.compute_metrics()
        veh_list = []
        ped_list = []
        if include_entities:
            for v in self.vehicles.values():
                veh_list.append(
                    {
                        "id": v.id,
                        "k": v.spec.kind,
                        "c": v.color,
                        "x": round(v.x, 2),
                        "y": round(v.y, 2),
                        "z": round(v.z, 2),
                        "h": round(v.heading, 4),
                        "v": round(v.speed, 2),
                        "a": round(v.accel, 2),
                        "st": round(v.steer_angle, 3),
                        "wa": round(v.wheel_angle, 3),
                        "br": 1 if (v.accel < -0.55 or v.speed < 0.25) else 0,
                        "ts": v.turn_signal,
                        "em": 1 if v.spec.is_emergency else 0,
                    }
                )
            for p in self.pedestrians:
                ped_list.append(
                    {
                        "id": p.id,
                        "x": round(p.x, 2),
                        "z": round(p.z, 2),
                        "h": round(p.heading, 3),
                        "w": 1 if p.waiting else 0,
                        "ph": round(p.walk_phase, 2),
                        "c": p.color,
                    }
                )

        return {
            "engine": self.engine_name,
            "car_following": self.car_following,
            "routing_algo": self.routing_algo,
            "algorithm": self.dispatcher.algorithm_id,
            "sim_time": round(self.sim_time, 2),
            "time_of_day": round(self.time_of_day, 3),
            "clock": self.formatted_clock(),
            "weather": self.weather,
            "seed": self.seed,
            "vehicles": veh_list,
            "pedestrians": ped_list,
            "signals": {nid: unit.serialize() for nid, unit in self.signals.items()},
            "events": [ev.serialize(self.sim_time) for ev in self.active_events],
            "logs": list(self.event_logs)[:25],
            "metrics": metrics,
        }
