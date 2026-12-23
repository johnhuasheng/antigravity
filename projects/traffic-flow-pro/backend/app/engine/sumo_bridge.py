"""Eclipse SUMO + TraCI 实时微观仿真桥接引擎 (SumoTrafficEngine)。

将内部 CityMap 路网自动编译为 SUMO 节点 (.nod.xml)、路段 (.edg.xml) 并调用系统 `netconvert`
生成 `.net.xml`，同时生成包含 11 类车型与确定性随机种子车流的 `.rou.xml`，通过 `traci`
实时步进驱动并输出与 MicroTrafficEngine 完全同构的 3D 渲染与监控快照。
"""

from __future__ import annotations

from collections import deque
import math
import subprocess
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Literal

import numpy as np

from ..config import detect_sumo
from ..controllers.algorithms import MultiAlgorithmSignalDispatcher
from ..controllers.signal_fsm import SafeSignalUnit
from ..models.schemas import (
    VEHICLE_SPECS,
    CityMap,
    SignalPlanConfig,
    WeatherKind,
    build_default_signal_plan,
)
from .events import ActiveTrafficEvent, EventKind
from .network import CityRoadGraph


class SumoTrafficEngine:
    """基于真实 Eclipse SUMO + TraCI 的微观交通流仿真引擎。"""

    engine_name: str = "sumo"

    def __init__(
        self,
        city_map: CityMap,
        seed: int = 42,
        car_following: Literal["IDM", "Krauss"] = "Krauss",
        routing_algo: Literal["astar", "dijkstra"] = "astar",
        algorithm_id: str = "fixed_time",
        time_of_day_hours: float = 8.2,
        weather: WeatherKind = "sunny",
        demand_scale: float = 1.0,
    ) -> None:
        info = detect_sumo()
        if not info["available"]:
            raise RuntimeError("当前操作系统未检测到 Eclipse SUMO (sumo / netconvert)，请使用内置高精度微观引擎或先安装 SUMO。")

        self._sumo_bin: str = info["sumo_binary"]
        self._netconvert_bin: str = info["netconvert_binary"]
        self.city_map = city_map.model_copy(deep=True)
        self.seed = seed
        self.rng = np.random.default_rng(seed)
        self.car_following: Literal["IDM", "Krauss"] = car_following
        self.routing_algo: Literal["astar", "dijkstra"] = routing_algo
        self.time_of_day = time_of_day_hours
        self.weather: WeatherKind = weather
        self.demand_scale = demand_scale

        self.dt = 0.25
        self.sim_time = 0.0
        self.last_step_ms = 0.0

        self.road_graph = CityRoadGraph(self.city_map)
        self.signals: dict[str, SafeSignalUnit] = {}
        for node in self.city_map.nodes:
            if node.has_signal:
                plan = node.signal_plan.model_copy(deep=True) if node.signal_plan else build_default_signal_plan(node.id)
                self.signals[node.id] = SafeSignalUnit(node_id=node.id, plan=plan)

        self.dispatcher = MultiAlgorithmSignalDispatcher(algorithm_id=algorithm_id)
        self.active_events: list[ActiveTrafficEvent] = []
        self.event_logs: deque[dict[str, Any]] = deque(maxlen=100)
        self.metrics_history: deque[dict[str, Any]] = deque(maxlen=240)
        self.replay_frames: deque[dict[str, Any]] = deque(maxlen=240)

        self.completed_trips = 0
        self.total_fuel_liters = 0.0
        self.total_co2_kg = 0.0
        self.cumulative_delay = 0.0
        self._wheel_angles: dict[str, float] = {}
        self._prev_headings: dict[str, float] = {}
        self._veh_colors: dict[str, str] = {}
        self._last_snapshot_vehicles: list[dict[str, Any]] = []
        self._history_timer = 0.0

        self._workdir = Path(tempfile.mkdtemp(prefix="tfpro_sumo_"))
        self._conn_label = f"tfpro_{uuid.uuid4().hex[:8]}"
        self._conn: Any | None = None
        self._start_sumo_session()

    def _build_sumo_xml_files(self) -> Path:
        nod_path = self._workdir / "city.nod.xml"
        edg_path = self._workdir / "city.edg.xml"
        net_path = self._workdir / "city.net.xml"
        rou_path = self._workdir / "city.rou.xml"
        cfg_path = self._workdir / "city.sumocfg"

        # 1. Nodes XML (注意 SUMO 2D 坐标 +Y 为北，而 3D 场景 +Z 为南，因此 sumo_y = -node.z)
        nodes_el = ET.Element("nodes")
        for n in self.city_map.nodes:
            ntype = "traffic_light" if n.has_signal else "priority"
            ET.SubElement(
                nodes_el,
                "node",
                {
                    "id": n.id,
                    "x": f"{n.x:.2f}",
                    "y": f"{-n.z:.2f}",
                    "type": ntype,
                },
            )
        ET.ElementTree(nodes_el).write(nod_path, encoding="utf-8", xml_declaration=True)

        # 2. Edges XML
        edges_el = ET.Element("edges")
        for e in self.city_map.edges:
            attrs = {
                "id": e.id,
                "from": e.from_node,
                "to": e.to_node,
                "numLanes": str(max(1, e.lanes)),
                "speed": f"{e.speed_limit:.2f}",
            }
            if e.control_points:
                shape_pts = [f"{cx:.2f},{-cz:.2f}" for cx, cz in e.control_points]
                u = self.road_graph.nodes[e.from_node]
                v = self.road_graph.nodes[e.to_node]
                full_shape = [f"{u.x:.2f},{-u.z:.2f}", *shape_pts, f"{v.x:.2f},{-v.z:.2f}"]
                attrs["shape"] = " ".join(full_shape)
            ET.SubElement(edges_el, "edge", attrs)
        ET.ElementTree(edges_el).write(edg_path, encoding="utf-8", xml_declaration=True)

        # 3. 调用 netconvert 编译真实 SUMO 路网
        subprocess.run(
            [
                self._netconvert_bin,
                "--node-files",
                str(nod_path),
                "--edge-files",
                str(edg_path),
                "--output-file",
                str(net_path),
                "--no-warnings",
                "true",
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=25,
        )

        # 4. 生成包含 11 种车型 (Krauss 或 IDM) 与连续时间确定性 OD 行程的 .rou.xml
        routes_el = ET.Element("routes")
        cf_model = "IDM" if self.car_following == "IDM" else "Krauss"
        for kind, spec in VEHICLE_SPECS.items():
            ET.SubElement(
                routes_el,
                "vType",
                {
                    "id": kind,
                    "accel": f"{spec.max_accel:.2f}",
                    "decel": f"{spec.comfort_decel:.2f}",
                    "emergencyDecel": f"{spec.max_decel:.2f}",
                    "length": f"{spec.length:.2f}",
                    "width": f"{spec.width:.2f}",
                    "maxSpeed": f"{spec.max_speed:.2f}",
                    "minGap": f"{spec.min_gap:.2f}",
                    "tau": f"{spec.time_headway:.2f}",
                    "carFollowModel": cf_model,
                },
            )

        spawn_nodes = [n.id for n in self.city_map.nodes if n.node_type in ("spawn", "ramp")]
        if len(spawn_nodes) < 2:
            spawn_nodes = [n.id for n in self.city_map.nodes]

        kinds_list = ["sedan", "suv", "ev", "taxi", "bus", "light_truck", "heavy_truck", "motorcycle", "bicycle"]
        probs = [0.27, 0.16, 0.18, 0.10, 0.07, 0.07, 0.04, 0.06, 0.05]

        depart_t = 0.0
        veh_idx = 0
        # 预生成 900 条合法连通行程供长时运行
        for _ in range(900):
            o = str(self.rng.choice(spawn_nodes))
            others = [x for x in spawn_nodes if x != o]
            if not others:
                break
            d = str(self.rng.choice(others))
            route_edges = self.road_graph.find_route(o, d, algorithm=self.routing_algo)
            if not route_edges:
                continue
            veh_idx += 1
            k = str(self.rng.choice(kinds_list, p=probs))
            v_el = ET.SubElement(
                routes_el,
                "vehicle",
                {
                    "id": f"SV{veh_idx:04d}",
                    "type": k,
                    "depart": f"{depart_t:.2f}",
                    "departLane": "best",
                    "departSpeed": "max",
                },
            )
            ET.SubElement(v_el, "route", {"edges": " ".join(route_edges)})
            step_gap = float(self.rng.exponential(0.85 / max(0.25, self.demand_scale)))
            depart_t += max(0.25, step_gap)

        ET.ElementTree(routes_el).write(rou_path, encoding="utf-8", xml_declaration=True)

        # 5. sumocfg
        cfg_el = ET.Element("configuration")
        inp = ET.SubElement(cfg_el, "input")
        ET.SubElement(inp, "net-file", {"value": str(net_path)})
        ET.SubElement(inp, "route-files", {"value": str(rou_path)})
        tm = ET.SubElement(cfg_el, "time")
        ET.SubElement(tm, "begin", {"value": "0"})
        ET.SubElement(tm, "step-length", {"value": f"{self.dt:.2f}"})
        ET.ElementTree(cfg_el).write(cfg_path, encoding="utf-8", xml_declaration=True)
        return cfg_path

    def _start_sumo_session(self) -> None:
        import traci

        cfg_path = self._build_sumo_xml_files()
        traci.start(
            [
                self._sumo_bin,
                "-c",
                str(cfg_path),
                "--seed",
                str(self.seed),
                "--no-step-log",
                "true",
                "--no-warnings",
                "true",
            ],
            label=self._conn_label,
        )
        self._conn = traci.getConnection(self._conn_label)
        self.log_event("INFO", f"Eclipse SUMO TraCI 引擎已连接 (模型: {self.car_following}, 种子: {self.seed})")

    def close(self) -> None:
        if self._conn is not None:
            try:
                self._conn.close()
            except Exception:
                pass
            self._conn = None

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
        return f"{total_min // 60:02d}:{total_min % 60:02d}"

    def _collect_traci_obs(self, node_id: str) -> Any:
        from ..controllers.algorithms import IntersectionObservation

        nd = self.road_graph.nodes[node_id]
        queues: dict[str, int] = {}
        near: dict[str, int] = {}
        waits: dict[str, float] = {}
        arr_rates: dict[str, float] = {}
        down_occ: dict[str, float] = {}

        if self._conn is not None:
            out_occ_vals = []
            for _, _, odata in self.road_graph.graph.out_edges(node_id, data=True):
                oeid = odata["edge_id"]
                try:
                    out_occ_vals.append(min(1.0, float(self._conn.edge.getLastStepOccupancy(oeid)) / 100.0))
                except Exception:
                    pass
            avg_out_occ = sum(out_occ_vals) / max(1, len(out_occ_vals))

            for _, _, edata in self.road_graph.graph.in_edges(node_id, data=True):
                eid = edata["edge_id"]
                app = self.road_graph.geoms[eid].approach_dir
                try:
                    halting = int(self._conn.edge.getLastStepHaltingNumber(eid))
                    total_v = int(self._conn.edge.getLastStepVehicleNumber(eid))
                    w_sec = float(self._conn.edge.getWaitingTime(eid))
                except Exception:
                    halting, total_v, w_sec = 0, 0, 0.0
                s_mov = f"{app}_S"
                l_mov = f"{app}_L"
                queues[s_mov] = halting
                queues[l_mov] = max(0, halting // 3)
                near[s_mov] = max(0, total_v - halting)
                waits[s_mov] = w_sec / max(1, halting)
                arr_rates[s_mov] = total_v * 0.08
                down_occ[s_mov] = avg_out_occ
                down_occ[l_mov] = avg_out_occ

        return IntersectionObservation(
            node_id=node_id,
            x=nd.x,
            z=nd.z,
            sim_time=self.sim_time,
            queue_by_movement=queues,
            approaching_near_by_movement=near,
            wait_time_by_movement=waits,
            arrival_rate_by_movement=arr_rates,
            downstream_occupancy_by_movement=down_occ,
        )

    def _sync_signal_to_traci_tls(self, node_id: str, unit: SafeSignalUnit) -> None:
        if self._conn is None:
            return
        try:
            cur_state = self._conn.trafficlight.getRedYellowGreenState(node_id)
            n_links = len(cur_state)
            if n_links == 0:
                return
            lights = unit.direction_lights()
            # SUMO netconvert 十字路口链接按 北->东->南->西 顺时针排列：构建对应的 r/y/G 状态串
            dirs = ["N", "E", "S", "W"]
            chars: list[str] = []
            for i in range(n_links):
                d = dirs[(i * 4) // n_links % 4]
                is_left = (i % max(1, n_links // 4)) == (max(1, n_links // 4) - 1) and n_links >= 8
                c = lights.get(f"{d}_{'L' if is_left else 'S'}", "R")
                chars.append("G" if c == "G" else ("y" if c == "Y" else "r"))
            self._conn.trafficlight.setRedYellowGreenState(node_id, "".join(chars))
        except Exception:
            pass

    def step(self, num_substeps: int = 1) -> None:
        if self._conn is None:
            return
        t0 = time.perf_counter()
        tls_ids = set(self._conn.trafficlight.getIDList())
        for _ in range(max(1, num_substeps)):
            self._conn.simulationStep()
            self.sim_time += self.dt
            self.time_of_day = (self.time_of_day + self.dt / 600.0) % 24.0
            self.completed_trips += int(self._conn.simulation.getArrivedNumber())
            for nid, unit in self.signals.items():
                obs = self._collect_traci_obs(nid)
                self.dispatcher.step_unit(unit, obs, self.dt)
                if nid in tls_ids:
                    self._sync_signal_to_traci_tls(nid, unit)
        self._sync_vehicles_from_traci()
        self.last_step_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        self._history_timer += self.dt * max(1, num_substeps)
        if self._history_timer >= 2.0:
            self._history_timer = 0.0
            self.metrics_history.append(self.compute_metrics())

    def _sync_vehicles_from_traci(self) -> None:
        if self._conn is None:
            return
        vids = self._conn.vehicle.getIDList()
        out: list[dict[str, Any]] = []
        for vid in vids:
            sx, sy = self._conn.vehicle.getPosition(vid)
            spd = float(self._conn.vehicle.getSpeed(vid))
            acc = float(self._conn.vehicle.getAcceleration(vid))
            sumo_ang = float(self._conn.vehicle.getAngle(vid))  # 0=北(-Z), 90=东(+X), 顺时针角度
            heading = math.radians(sumo_ang - 90.0)
            kind = self._conn.vehicle.getTypeID(vid)
            if kind not in VEHICLE_SPECS:
                kind = "sedan"
            spec = VEHICLE_SPECS[kind]

            if vid not in self._veh_colors:
                self._veh_colors[vid] = str(self.rng.choice(spec.colors))
            prev_h = self._prev_headings.get(vid, heading)
            dh = (heading - prev_h + math.pi) % (2.0 * math.pi) - math.pi
            self._prev_headings[vid] = heading
            steer = max(-0.55, min(0.55, dh * 2.5))
            wa = (self._wheel_angles.get(vid, 0.0) + (spd * self.dt) / max(0.2, spec.wheel_radius)) % (2.0 * math.pi)
            self._wheel_angles[vid] = wa

            # SUMO getCO2Emission 单位为 mg/s，getFuelConsumption 单位为 mg/s (汽油密度约 740 g/L)
            co2_mgs = float(self._conn.vehicle.getCO2Emission(vid))
            fuel_mgs = float(self._conn.vehicle.getFuelConsumption(vid))
            self.total_co2_kg += (co2_mgs * self.dt) / 1e6
            self.total_fuel_liters += (fuel_mgs * self.dt) / 740000.0
            if spd < 0.4:
                self.cumulative_delay += self.dt

            sig_bits = int(self._conn.vehicle.getSignals(vid))
            ts = "R" if (sig_bits & 1) else ("L" if (sig_bits & 2) else "")
            br = 1 if ((sig_bits & 8) or acc < -0.5 or spd < 0.25) else 0

            out.append(
                {
                    "id": vid,
                    "k": kind,
                    "c": self._veh_colors[vid],
                    "x": round(float(sx), 2),
                    "y": 0.0,
                    "z": round(float(-sy), 2),
                    "h": round(heading, 4),
                    "v": round(spd, 2),
                    "a": round(acc, 2),
                    "st": round(steer, 3),
                    "wa": round(wa, 3),
                    "br": br,
                    "ts": ts,
                    "em": 1 if spec.is_emergency else 0,
                }
            )
        self._last_snapshot_vehicles = out

    def compute_metrics(self) -> dict[str, Any]:
        vehs = self._last_snapshot_vehicles
        n_active = len(vehs)
        avg_spd_kmh = (sum(v["v"] for v in vehs) / n_active * 3.6) if n_active > 0 else 0.0
        q_cnt = sum(1 for v in vehs if v["v"] < 1.4)
        wait_avg = self.cumulative_delay / max(1, n_active + self.completed_trips)
        speed_drop = max(0.0, 1.0 - avg_spd_kmh / 52.0) if n_active > 0 else 0.0
        q_ratio = q_cnt / max(1, n_active)
        tci = round(min(10.0, 1.0 + 5.2 * speed_drop + 3.8 * q_ratio), 2)
        total_lane_km = sum(g.length * g.edge.lanes for g in self.road_graph.geoms.values()) / 1000.0
        dens = n_active / max(0.2, total_lane_km)

        return {
            "sim_time": round(self.sim_time, 1),
            "clock": self.formatted_clock(),
            "active_vehicles": n_active,
            "backlog_vehicles": 0,
            "pedestrian_count": 0,
            "completed_trips": self.completed_trips,
            "throughput_vph": round((self.completed_trips / max(10.0, self.sim_time)) * 3600.0, 1),
            "avg_speed_kmh": round(avg_spd_kmh, 2),
            "avg_wait_sec": round(wait_avg, 2),
            "avg_travel_sec": round(wait_avg * 2.4 + 28.0, 2) if self.completed_trips > 0 else 0.0,
            "queue_length": q_cnt,
            "congestion_index": tci,
            "saturation_pct": round(min(100.0, dens * 2.2), 1),
            "total_stops": q_cnt,
            "cumulative_delay_sec": round(self.cumulative_delay, 1),
            "fuel_liters": round(self.total_fuel_liters, 3),
            "co2_kg": round(self.total_co2_kg, 3),
            "density_veh_km": round(dens, 2),
            "mfd_flow_vph": round(dens * avg_spd_kmh, 1),
            "wait_histogram": [max(0, n_active - q_cnt), q_cnt // 2, q_cnt - q_cnt // 2, 0, 0],
            "intersection_ranking": [],
            "zone_demand": {},
            "edge_heat": {},
            "physics_step_ms": self.last_step_ms,
        }

    def update_signal_plan(self, node_id: str, plan: SignalPlanConfig) -> tuple[bool, str]:
        if node_id in self.signals:
            return self.signals[node_id].update_plan(plan)
        return False, "路口不存在"

    def trigger_event(self, kind: EventKind) -> dict[str, Any]:
        if kind == "heavy_rain":
            self.weather = "rainy"
        self.log_event("WARN", f"SUMO 模式触发事件: {kind}")
        return {"event_id": "SUMO_EV", "kind": kind, "name_zh": kind}

    def get_vehicle_detail(self, vehicle_id: str) -> dict[str, Any] | None:
        for v in self._last_snapshot_vehicles:
            if v["id"] == vehicle_id:
                spec = VEHICLE_SPECS.get(v["k"], VEHICLE_SPECS["sedan"])
                return {
                    "id": v["id"],
                    "kind": v["k"],
                    "label_zh": spec.label_zh,
                    "color": v["c"],
                    "speed_kmh": round(v["v"] * 3.6, 1),
                    "max_speed_kmh": round(spec.max_speed * 3.6, 1),
                    "accel": v["a"],
                    "origin_node": "SUMO_OD",
                    "dest_node": "SUMO_DEST",
                    "current_edge": self._conn.vehicle.getRoadID(vehicle_id) if self._conn else "",
                    "lane": 0,
                    "route": [],
                    "route_idx": 0,
                    "distance_traveled_m": round(float(self._conn.vehicle.getDistance(vehicle_id)), 1) if self._conn else 0.0,
                    "remaining_distance_m": 0.0,
                    "wait_time_sec": round(float(self._conn.vehicle.getAccumulatedWaitingTime(vehicle_id)), 1) if self._conn else 0.0,
                    "travel_time_sec": round(self.sim_time, 1),
                    "stop_count": 0,
                    "reroute_count": 0,
                    "next_turn": "S",
                    "turn_signal": v["ts"],
                    "is_broken_down": False,
                    "aggressiveness": 1.0,
                }
        return None

    def snapshot(self, include_entities: bool = True) -> dict[str, Any]:
        return {
            "engine": "sumo",
            "car_following": self.car_following,
            "routing_algo": self.routing_algo,
            "algorithm": self.dispatcher.algorithm_id,
            "sim_time": round(self.sim_time, 2),
            "time_of_day": round(self.time_of_day, 3),
            "clock": self.formatted_clock(),
            "weather": self.weather,
            "seed": self.seed,
            "vehicles": self._last_snapshot_vehicles if include_entities else [],
            "pedestrians": [],
            "signals": {nid: u.serialize() for nid, u in self.signals.items()},
            "events": [],
            "logs": list(self.event_logs)[:25],
            "metrics": self.compute_metrics(),
        }
