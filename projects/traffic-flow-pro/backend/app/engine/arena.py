"""人机对战与多算法同步双场景竞技场 (SynchronizedArena)。

核心公平性原则：
1. 左右两个参赛世界使用 100% 相同的地图、初始随机种子、车辆出发序列、OD 起终点、天气与突发事件触发时刻。
2. 综合评价函数不仅统计已完成车辆，还显式计入在途未完成车辆的积压延误与门户未能进入路网 (backlog) 车辆的重度惩罚，
   彻底杜绝『靠红灯堵死入口减少入网车辆来刷低场内等待时间』的不公平假象。
"""

from __future__ import annotations

from typing import Any

from ..controllers.algorithms import ALGORITHM_CATALOG
from ..models.schemas import CityMap, SignalPlanConfig, WeatherKind
from .events import EventKind
from .micro_engine import MicroTrafficEngine


class SynchronizedArena:
    """管理左侧（手动或算法 A）与右侧（智能算法 B）双世界同步步进与公平对比报告。"""

    def __init__(
        self,
        city_map: CityMap,
        left_controller: str = "manual",
        right_controller: str = "max_pressure",
        seed: int = 2026,
        duration_sec: float = 120.0,
        weather: WeatherKind = "sunny",
        demand_scale: float = 1.25,
        rl_model: Any | None = None,
        rl_meta: dict[str, Any] | None = None,
    ) -> None:
        self.seed = seed
        self.duration_sec = duration_sec
        self.left_controller = left_controller
        self.right_controller = right_controller
        self.finished = False

        left_algo = "fixed_time" if left_controller == "manual" else left_controller
        right_algo = "fixed_time" if right_controller == "manual" else right_controller

        self.left_engine = MicroTrafficEngine(
            city_map=city_map,
            seed=seed,
            algorithm_id=left_algo,
            weather=weather,
            demand_scale=demand_scale,
        )
        self.right_engine = MicroTrafficEngine(
            city_map=city_map,
            seed=seed,
            algorithm_id=right_algo,
            weather=weather,
            demand_scale=demand_scale,
        )

        if rl_model is not None:
            self.left_engine.dispatcher.bind_rl_model(rl_model, rl_meta)
            self.right_engine.dispatcher.bind_rl_model(rl_model, rl_meta)

        if left_controller == "manual":
            for sig in self.left_engine.signals.values():
                sig.plan.mode = "manual"

    def trigger_synced_event(self, kind: EventKind) -> None:
        """在左右两个平行世界中于同一仿真时刻触发完全相同的突发事件。"""
        self.left_engine.trigger_event(kind)
        self.right_engine.trigger_event(kind)

    def update_left_manual_phase(self, node_id: str, target_phase_id: int) -> tuple[bool, str]:
        if node_id not in self.left_engine.signals:
            return False, "未找到路口"
        sig = self.left_engine.signals[node_id]
        sig.plan.mode = "manual"
        sig.plan.manual_target_phase = target_phase_id
        sig.request_phase(target_phase_id, reason="玩家竞技手动切相", force_after_safety=True)
        return True, f"路口 {node_id} 已请求切换至相位 {target_phase_id}"

    def update_left_plan(self, node_id: str, plan: SignalPlanConfig) -> tuple[bool, str]:
        return self.left_engine.update_signal_plan(node_id, plan)

    def step(self, substeps: int = 2) -> dict[str, Any]:
        if not self.finished:
            self.left_engine.step(substeps)
            self.right_engine.step(substeps)
            if self.left_engine.sim_time >= self.duration_sec:
                self.finished = True
        return self.snapshot()

    @staticmethod
    def compute_fair_arena_score(engine: MicroTrafficEngine) -> dict[str, Any]:
        """计算考虑未完成行程与未入网积压车辆的公平竞技总分 (0~100+)。"""
        m = engine.compute_metrics()
        completed = m["completed_trips"]
        active = m["active_vehicles"]
        backlog = m["backlog_vehicles"]
        # 未能进入路网的门户积压车辆每辆施加高额惩罚，在途长等待车辆计入累计延误
        unfinished_wait = sum(v.wait_time for v in engine.vehicles.values())
        backlog_wait = sum(max(0.0, engine.sim_time - p.queued_at) for p in engine.backlog_queue)
        effective_total_vehicles = max(1, completed + active + backlog)
        penalized_delay_per_veh = (engine.completed_wait_sum + unfinished_wait + 2.2 * backlog_wait) / effective_total_vehicles
        completion_rate = (completed / effective_total_vehicles) * 100.0

        score = (
            48.0 * min(1.4, completion_rate / 45.0)
            + 32.0 * min(1.25, m["avg_speed_kmh"] / 36.0)
            + 30.0
            - 0.65 * penalized_delay_per_veh
            - 1.8 * backlog
        )
        return {
            "fair_score": round(max(0.0, score), 2),
            "completion_rate_pct": round(completion_rate, 1),
            "penalized_delay_per_veh_sec": round(penalized_delay_per_veh, 2),
            "backlog_vehicles": backlog,
            "active_unfinished": active,
            "completed_trips": completed,
            "avg_speed_kmh": m["avg_speed_kmh"],
            "avg_wait_sec": m["avg_wait_sec"],
            "congestion_index": m["congestion_index"],
            "fuel_liters": m["fuel_liters"],
            "co2_kg": m["co2_kg"],
        }

    def snapshot(self) -> dict[str, Any]:
        left_eval = self.compute_fair_arena_score(self.left_engine)
        right_eval = self.compute_fair_arena_score(self.right_engine)

        left_label = "玩家手动控制" if self.left_controller == "manual" else ALGORITHM_CATALOG.get(self.left_controller, {}).get("name_zh", self.left_controller)
        right_label = "玩家手动控制" if self.right_controller == "manual" else ALGORITHM_CATALOG.get(self.right_controller, {}).get("name_zh", self.right_controller)

        if abs(left_eval["fair_score"] - right_eval["fair_score"]) < 0.35:
            leader = "双方势均力敌"
        elif left_eval["fair_score"] > right_eval["fair_score"]:
            leader = f"左侧领先 ({left_label})"
        else:
            leader = f"右侧领先 ({right_label})"

        return {
            "seed": self.seed,
            "sim_time": round(self.left_engine.sim_time, 1),
            "duration_sec": self.duration_sec,
            "finished": self.finished,
            "leader": leader,
            "left": {
                "controller": self.left_controller,
                "label_zh": left_label,
                "eval": left_eval,
                "world": self.left_engine.snapshot(include_entities=True),
            },
            "right": {
                "controller": self.right_controller,
                "label_zh": right_label,
                "eval": right_eval,
                "world": self.right_engine.snapshot(include_entities=True),
            },
        }
