"""基于 Gymnasium 的城市交通信号离散相位强化学习环境 (TrafficSignalGymEnv)。

特点：
1. 状态空间 (14 维连续归一化向量)：8 流向排队长度、最大等待时间、下游出口道路占有率、当前主相位 One-Hot。
2. 动作空间 (Discrete(6))：0=保持当前相位，1=请求下一相位，2..5=请求切换到相位 0..3。
3. 安全相位转换由独立 SafeSignalUnit 负责（自动保证冲突互锁、最小绿灯与黄灯/全红清空过渡）。
4. 综合多目标奖励函数：融合累计等待时间、排队长度、通行吞吐增量、最大个体等待、门户回溢与频繁切换惩罚。
"""

from __future__ import annotations

from typing import Any

import gymnasium as gym
from gymnasium import spaces
import numpy as np

from ..controllers.algorithms import build_rl_observation_vector
from ..engine.micro_engine import MicroTrafficEngine
from ..engine.network import generate_grid_city_map
from ..models.schemas import CityMap

DEFAULT_REWARD_WEIGHTS: dict[str, float] = {
    "wait_weight": 0.35,
    "queue_weight": 0.45,
    "throughput_weight": 1.20,
    "max_wait_weight": 0.15,
    "spillback_weight": 0.60,
    "switch_penalty": 0.25,
}


class TrafficSignalGymEnv(gym.Env):
    """无渲染高速交通信号控制 Gymnasium 环境。"""

    metadata = {"render_modes": []}

    def __init__(
        self,
        city_map: CityMap | None = None,
        target_node_id: str = "N_1_1",
        decision_interval_sec: float = 5.0,
        episode_duration_sec: float = 150.0,
        demand_scale: float = 1.15,
        seed: int = 42,
        reward_weights: dict[str, float] | None = None,
    ) -> None:
        super().__init__()
        self.base_map = city_map or generate_grid_city_map(3, 3, "city_3x3_cbd", "RL训练路网")
        self.target_node_id = target_node_id
        self.decision_interval_sec = decision_interval_sec
        self.episode_duration_sec = episode_duration_sec
        self.demand_scale = demand_scale
        self.base_seed = seed
        self._ep_counter = 0

        self.weights = dict(DEFAULT_REWARD_WEIGHTS)
        if reward_weights:
            self.weights.update(reward_weights)

        self.observation_space = spaces.Box(low=0.0, high=1.0, shape=(14,), dtype=np.float32)
        self.action_space = spaces.Discrete(6)

        self.engine: MicroTrafficEngine | None = None
        self._prev_completed = 0

    def _pick_target_node(self) -> str:
        assert self.engine is not None
        if self.target_node_id in self.engine.signals:
            return self.target_node_id
        return next(iter(self.engine.signals.keys()))

    def reset(
        self,
        *,
        seed: int | None = None,
        options: dict[str, Any] | None = None,
    ) -> tuple[np.ndarray, dict[str, Any]]:
        super().reset(seed=seed)
        run_seed = seed if seed is not None else (self.base_seed + self._ep_counter * 13)
        self._ep_counter += 1

        self.engine = MicroTrafficEngine(
            city_map=self.base_map,
            seed=run_seed,
            algorithm_id="queue_adaptive",  # 周边背景路口采用自适应协同，目标路口由 RL 智能体直接接管
            demand_scale=self.demand_scale,
        )
        tnode = self._pick_target_node()
        # 将目标路口设为手动/RL外部动作驱动模式，所有相位切换仍由 SafeSignalUnit 安全状态机执行
        self.engine.signals[tnode].plan.mode = "manual"
        self._prev_completed = self.engine.completed_trips

        obs_vec = self._observe(tnode)
        return obs_vec, {"sim_time": 0.0, "seed": run_seed}

    def _observe(self, tnode: str) -> np.ndarray:
        assert self.engine is not None
        lane_lists: dict[tuple[str, int], list[Any]] = {}
        edge_len_sum: dict[str, float] = {}
        for v in self.engine.vehicles.values():
            if not v.in_junction:
                lane_lists.setdefault((v.edge_id, v.lane), []).append(v)
                edge_len_sum[v.edge_id] = edge_len_sum.get(v.edge_id, 0.0) + v.spec.length + v.spec.min_gap
        edge_occ = {
            eid: min(1.0, edge_len_sum.get(eid, 0.0) / max(20.0, g.length * g.edge.lanes))
            for eid, g in self.engine.road_graph.geoms.items()
        }
        inter_obs = self.engine._collect_intersection_obs(tnode, lane_lists, edge_occ, self.engine.dt)
        return build_rl_observation_vector(self.engine.signals[tnode], inter_obs)

    def step(self, action: int) -> tuple[np.ndarray, float, bool, bool, dict[str, Any]]:
        assert self.engine is not None
        tnode = self._pick_target_node()
        unit = self.engine.signals[tnode]
        seq = unit.enabled_sequence()
        prev_switches = unit.switch_count

        act = int(action)
        desired_pid = unit.current_phase_id
        if act == 1:
            desired_pid = unit.next_phase_in_sequence()
        elif act >= 2:
            cand = act - 2
            if cand in seq:
                desired_pid = cand

        unit.plan.manual_target_phase = desired_pid
        if desired_pid != unit.current_phase_id:
            unit.request_phase(desired_pid, reason=f"RL训练动作({act})")

        substeps = max(1, int(round(self.decision_interval_sec / self.engine.dt)))
        self.engine.step(substeps)

        obs_vec = self._observe(tnode)
        m = self.engine.compute_metrics()

        arrived_delta = max(0, self.engine.completed_trips - self._prev_completed)
        self._prev_completed = self.engine.completed_trips
        switched = 1.0 if unit.switch_count > prev_switches else 0.0
        max_ind_wait = max((v.wait_time for v in self.engine.vehicles.values()), default=0.0)

        w = self.weights
        reward = (
            w["throughput_weight"] * float(arrived_delta)
            - w["wait_weight"] * (m["avg_wait_sec"] / 15.0)
            - w["queue_weight"] * (m["queue_length"] / 12.0)
            - w["max_wait_weight"] * (max_ind_wait / 45.0)
            - w["spillback_weight"] * (m["backlog_vehicles"] / 5.0 + max(0.0, m["saturation_pct"] - 75.0) / 25.0)
            - w["switch_penalty"] * switched
        )

        terminated = self.engine.sim_time >= self.episode_duration_sec
        truncated = False
        info = {
            "sim_time": self.engine.sim_time,
            "avg_wait_sec": m["avg_wait_sec"],
            "queue_length": m["queue_length"],
            "completed_trips": m["completed_trips"],
            "avg_speed_kmh": m["avg_speed_kmh"],
        }
        return obs_vec, float(reward), terminated, truncated, info
