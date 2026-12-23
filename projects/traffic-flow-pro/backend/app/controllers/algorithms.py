"""八大智能交通信号控制算法完整实现与元数据注册中心。

所有算法均真实读取路口各进口车道排队长度、等待时间、车头时距、到达率及下游出口道路占有率，
并驱动 SafeSignalUnit 执行安全相位控制，绝不伪造统计结果。
"""

from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any

import numpy as np

from .signal_fsm import SafeSignalUnit


@dataclass
class IntersectionObservation:
    """单个路口在当前仿真步的实时微观交通观测快照。"""

    node_id: str
    x: float
    z: float
    sim_time: float
    # 按流向 (如 'E_S', 'W_S', 'E_L', 'W_L', 'N_S', 'S_S', 'N_L', 'S_L') 统计
    queue_by_movement: dict[str, int]
    approaching_near_by_movement: dict[str, int]  # 距停止线 35m 内行驶中来车数（用于感应检测器）
    wait_time_by_movement: dict[str, float]  # 各流向累计/最大等待秒数
    arrival_rate_by_movement: dict[str, float]  # 指数平滑到达流率 (veh/s)
    downstream_occupancy_by_movement: dict[str, float]  # 下游出口路段空间占有率 [0, 1]
    emergency_movement: str | None = None  # 若进口道有急救车/消防车请求优先，标记其流向


ALGORITHM_CATALOG: dict[str, dict[str, Any]] = {
    "fixed_time": {
        "id": "fixed_time",
        "name_zh": "固定周期控制 (Fixed-Time)",
        "category": "经典定时控制",
        "principle": "按照预先设定的相序、各相位固定绿灯时长、黄灯与全红时间周期性循环放行，各路口通过固定相位差维持基本秩序。",
        "formula_latex": r"C = \sum_{i=1}^{n} (G_i + Y_i + AR_i), \quad \phi(t) = \text{Phase}\big((t + \theta_k) \bmod C\big)",
        "scenarios": "交通流量平稳、潮汐特征已知的常规平峰时段及基准对照实验。",
        "pros": ["控制逻辑确定性强、运行极稳定", "不依赖路面检测器硬件，故障率最低"],
        "cons": ["无法响应随机车流波动与突发事故", "低峰期易出现绿灯空放，高峰期易在单一方向积压排长队"],
        "default_params": {"cycle_scale": 1.0},
    },
    "actuated": {
        "id": "actuated",
        "name_zh": "全感应式信号控制 (Full-Actuated)",
        "category": "交通感应控制",
        "principle": "利用停止线前虚拟线圈/雷达检测器监测来车车头时距：达到最小绿灯后，若检测区无后续紧跟车流（Gap-out）则立即切断绿灯转入有请求的下一相位；若有连续车流则按单位延长时间续绿直至最大绿灯（Max-out）。",
        "formula_latex": r"G = \min\big(G_{\max},\; G_{\min} + k \cdot \Delta g\big), \quad \text{切相条件: } h(t) > h_{\text{gap}} \lor G \ge G_{\max}",
        "scenarios": "支路与主路流量差异大、夜间或平峰期随机到达特征明显的交叉口。",
        "pros": ["显著消除无车方向的绿灯空放浪费", "对孤立路口的随机脉冲车流响应极快"],
        "cons": ["缺乏上下游路口协同，干线连续通行性一般", "全方向饱和时退化为最大绿灯定周期控制"],
        "default_params": {"unit_extension": 3.0, "detector_zone_m": 35.0, "max_green_factor": 1.0},
    },
    "queue_adaptive": {
        "id": "queue_adaptive",
        "name_zh": "排队长度自适应控制 (Queue-Adaptive)",
        "category": "自适应反馈控制",
        "principle": "实时融合各相位排队车辆数与最大个体等待时间构建综合急迫度指标，动态延长高排队相位绿灯并在冲突相位积压超过阈值比时主动切换至最急迫相位。",
        "formula_latex": r"U_\phi = \sum_{m \in \phi} Q_m + \alpha \cdot W_{\max,\phi}, \quad \phi^* = \arg\max_{\phi} U_\phi",
        "scenarios": "多方向流量不均衡、存在早晚潮汐转向突增的城市主次干道交叉口。",
        "pros": ["直接抑制单方向排队长龙与饥饿等待", "兼顾排队消散效率与红灯最大等待公平性"],
        "cons": ["仅关注上游进口排队，未显式约束下游路段回溢风险"],
        "default_params": {"switch_ratio": 1.35, "wait_weight": 0.18, "target_headway": 2.1},
    },
    "max_pressure": {
        "id": "max_pressure",
        "name_zh": "最大压力控制 (Max-Pressure)",
        "category": "分布式网络最优控制",
        "principle": "源于 Varaiya (2013) 网络吞吐量最优理论：计算每个相位的『压力』= 上游进口车道排队长度减去下游出口路段平均拥堵排队。每次决策优先激活净压力最大的相位，既全力疏解上游积压，又自动避免向已堵满的下游路段灌车导致网格锁死（Gridlock）。",
        "formula_latex": r"P_\phi(t) = \sum_{(l,m) \in \phi} w_{l,m}\Big(Q_l(t) - \beta \cdot \rho_{\text{down},m}(t) \cdot Q_{\text{cap}}\Big), \quad \phi^* = \arg\max_{\phi} P_\phi(t)",
        "scenarios": "高密度网格化路网（如 5×5、10×10 城区）、高峰期易发生路口溢流死锁的复杂路网。",
        "pros": ["理论上可使路网整体稳定性域（吞吐容量）最大化", "分布式局部观测即可有效防止下游回溢死锁"],
        "cons": ["低流量支路可能在短时间内让位于高压主干流，需配合饥饿等待补偿项"],
        "default_params": {"downstream_beta": 14.0, "starvation_bonus": 0.12, "decision_interval": 4.0},
    },
    "webster": {
        "id": "webster",
        "name_zh": "Webster 最优周期在线配时",
        "category": "运筹优化配时",
        "principle": "在线滚动估计各关键相位的实时到达流率与饱和流率比 y_i = q_i / s_i，利用经典 Webster 延误最小化公式动态重算最优信号周期 C_0，并按关键流量比等比例重分配各相位有效绿灯时长。",
        "formula_latex": r"Y = \sum_{i=1}^{n} y_i = \sum_{i=1}^{n} \frac{q_i}{s_i}, \quad C_0 = \frac{1.5 L + 5}{1 - Y}, \quad g_i = \frac{y_i}{Y}(C_0 - L)",
        "scenarios": "早高峰、平峰、晚高峰宏观流量缓慢演变的城市干道交叉口。",
        "pros": ["具备严格的解析延误最小化理论支撑", "周期长度与绿信比随全天 24h 需求平顺自适应"],
        "cons": ["周期级更新，对秒级微观单车脉冲不如感应/Max-Pressure 灵敏"],
        "default_params": {"saturation_flow_per_lane": 0.52, "min_cycle": 42.0, "max_cycle": 130.0},
    },
    "green_wave": {
        "id": "green_wave",
        "name_zh": "多路口干线绿波协调控制 (Green-Wave)",
        "category": "干线协调控制",
        "principle": "锁定全城统一公共周期 C，沿东西或南北主干道根据相邻路口空间间距 D_k 与设计绿波推进速度 v_prog 自动计算最优相位差 Offset，使得干线车队在首个路口遇绿后可一路连续不停车通过下游多个路口。",
        "formula_latex": r"\theta_k = \left(\frac{D_k}{v_{\text{prog}}}\right) \bmod C, \quad b_{\text{band}} = G_{\text{coord}} - \Delta t_{\text{dispersion}}",
        "scenarios": "长距离城市主干道走廊、迎宾大道、第三关绿波带专项实验与通勤快速通道。",
        "pros": ["大幅降低主干道车队停车次数与燃油碳排放", "干线驾驶体验极佳，平均行程速度提升显著"],
        "cons": ["非协调相交次干道需服从公共周期，支路等待可能略有增加"],
        "default_params": {"corridor_axis": "EW", "progression_speed_kmh": 48.0, "common_cycle": 68.0, "main_split": 0.44},
    },
    "fuzzy_logic": {
        "id": "fuzzy_logic",
        "name_zh": "模糊逻辑智能控制 (Mamdani Fuzzy)",
        "category": "智能自动控制",
        "principle": "模仿经验丰富的交警指挥直觉：将『当前绿灯方向紧随车流强度 A』与『红灯冲突方向最大排队长度 Q』模糊化为 {少(S), 中(M), 多(L)} 隶属度集合，经 9 条 Mamdani IF-THEN 模糊规则推理并使用重心法（Centroid）解模糊输出精确的绿灯延长秒数。",
        "formula_latex": r"\mu_R(z) = \max_{r} \min\big(\mu_{A_r}(a),\, \mu_{Q_r}(q),\, \mu_{G_r}(z)\big), \quad \Delta G^* = \frac{\int z \cdot \mu_R(z)\,dz}{\int \mu_R(z)\,dz}",
        "scenarios": "交通流非线性强、检测数据存在噪声不确定性的复杂多变交叉口。",
        "pros": ["无需精确数学机理建模，鲁棒性与抗噪性极佳", "绿灯伸缩平滑自然，不产生剧烈震荡"],
        "cons": ["隶属度函数边界依赖专家经验调优"],
        "default_params": {"max_extension": 24.0, "queue_high_ref": 12.0, "arrival_high_ref": 6.0},
    },
    "rl_agent": {
        "id": "rl_agent",
        "name_zh": "深度强化学习控制 (DQN / PPO / A2C)",
        "category": "人工智能深度控制",
        "principle": "将路口各流向排队、等待时间、当前相位持续时间与下游道路占有率编码为连续状态向量 s_t，输入经强化学习中心训练保存的深度策略/价值网络 π_θ(a_t|s_t)，在线选择最优动作（保持当前相位或安全切换至指定目标相位）。",
        "formula_latex": r"a_t^* = \arg\max_{a \in \mathcal{A}} Q_\theta(s_t, a) \;\;\text{或}\;\; a_t \sim \pi_\theta(\cdot \mid s_t), \quad r_t = -\big(w_1 Q_t + w_2 W_t + w_3 \mathbb{I}_{\text{switch}}\big)",
        "scenarios": "已完成针对性场景强化学习训练的高动态路口与第十关人机/算法巅峰对决。",
        "pros": ["能自主习得远期多步累计延误最小化的非线性最优策略", "支持针对特定路网与奖励偏好持续进化"],
        "cons": ["必须先经过真实强化学习训练获得收敛模型；未加载训练模型时回退安全基线策略"],
        "default_params": {"decision_step_sec": 5.0, "fallback_mode": "queue_adaptive"},
    },
}


def _tri_membership(x: float, a: float, b: float, c: float) -> float:
    """标准三角形模糊隶属度函数。"""
    if x <= a or x >= c:
        return 0.0
    if abs(x - b) < 1e-6:
        return 1.0
    if x < b:
        return (x - a) / max(b - a, 1e-6)
    return (c - x) / max(c - b, 1e-6)


def _mamdani_green_extension(arriving: float, conflicting_queue: float, max_ext: float, q_ref: float, a_ref: float) -> float:
    """9 规则 Mamdani 模糊控制器 + 离散重心法 (Centroid) 解模糊，计算推荐绿灯总目标时长增量 [0, max_ext]。"""
    a_norm = max(0.0, min(1.0, arriving / max(a_ref, 1.0)))
    q_norm = max(0.0, min(1.0, conflicting_queue / max(q_ref, 1.0)))

    a_low = max(_tri_membership(a_norm, -0.5, 0.0, 0.45), 1.0 if a_norm <= 0.0 else 0.0)
    a_med = _tri_membership(a_norm, 0.15, 0.5, 0.85)
    a_high = max(_tri_membership(a_norm, 0.55, 1.0, 1.5), 1.0 if a_norm >= 1.0 else 0.0)

    q_low = max(_tri_membership(q_norm, -0.5, 0.0, 0.45), 1.0 if q_norm <= 0.0 else 0.0)
    q_med = _tri_membership(q_norm, 0.15, 0.5, 0.85)
    q_high = max(_tri_membership(q_norm, 0.55, 1.0, 1.5), 1.0 if q_norm >= 1.0 else 0.0)

    # 输出语言变量：Short (0.08), Medium (0.48), Long (0.92)
    short_strength = max(
        min(a_low, q_high),
        min(a_low, q_med),
        min(a_med, q_high),
    )
    med_strength = max(
        min(a_low, q_low),
        min(a_med, q_med),
        min(a_high, q_high),
    )
    long_strength = max(
        min(a_high, q_low),
        min(a_high, q_med),
        min(a_med, q_low),
    )

    zs = np.linspace(0.0, 1.0, 41)
    mu_out = np.zeros_like(zs)
    for idx, z in enumerate(zs):
        ms = min(short_strength, max(_tri_membership(float(z), -0.4, 0.0, 0.4), 1.0 if z == 0 else 0.0))
        mm = min(med_strength, _tri_membership(float(z), 0.15, 0.5, 0.85))
        ml = min(long_strength, max(_tri_membership(float(z), 0.6, 1.0, 1.4), 1.0 if z == 1.0 else 0.0))
        mu_out[idx] = max(ms, mm, ml)

    denom = float(np.sum(mu_out))
    if denom < 1e-6:
        return 0.35 * max_ext
    centroid = float(np.sum(zs * mu_out) / denom)
    return centroid * max_ext


class MultiAlgorithmSignalDispatcher:
    """统一调度全城所有信号控制路口的智能算法执行器。"""

    def __init__(self, algorithm_id: str = "fixed_time", params: dict[str, Any] | None = None) -> None:
        self.algorithm_id = algorithm_id if algorithm_id in ALGORITHM_CATALOG else "fixed_time"
        base_params = dict(ALGORITHM_CATALOG[self.algorithm_id]["default_params"])
        if params:
            base_params.update(params)
        self.params = base_params
        self.loaded_rl_model: Any | None = None
        self.loaded_rl_meta: dict[str, Any] = {}

    def set_algorithm(self, algorithm_id: str, params: dict[str, Any] | None = None) -> None:
        if algorithm_id not in ALGORITHM_CATALOG:
            raise ValueError(f"未知的信号控制算法: {algorithm_id}")
        self.algorithm_id = algorithm_id
        merged = dict(ALGORITHM_CATALOG[algorithm_id]["default_params"])
        if params:
            merged.update(params)
        self.params = merged

    def bind_rl_model(self, sb3_model: Any | None, meta: dict[str, Any] | None = None) -> None:
        self.loaded_rl_model = sb3_model
        self.loaded_rl_meta = meta or {}

    def _phase_metrics(
        self, unit: SafeSignalUnit, phase_id: int, obs: IntersectionObservation
    ) -> tuple[int, int, float, float, float]:
        """计算某个相位的 (总排队数, 近距来车数, 最大等待秒数, 到达流率之和, 下游平均占有率)。"""
        ph = unit.get_phase(phase_id)
        primary_movs = [m for m in ph.allowed_movements if not m.endswith("_R")]
        if not primary_movs:
            return (0, 0, 0.0, 0.0, 0.0)
        q = sum(obs.queue_by_movement.get(m, 0) for m in primary_movs)
        near = sum(obs.approaching_near_by_movement.get(m, 0) for m in primary_movs)
        w = max((obs.wait_time_by_movement.get(m, 0.0) for m in primary_movs), default=0.0)
        arr = sum(obs.arrival_rate_by_movement.get(m, 0.0) for m in primary_movs)
        down = sum(obs.downstream_occupancy_by_movement.get(m, 0.0) for m in primary_movs) / len(primary_movs)
        return (q, near, w, arr, down)

    def step_unit(self, unit: SafeSignalUnit, obs: IntersectionObservation, dt: float) -> None:
        """推进单个路口信号机一步，并根据当前选定的智能算法输出控制动作。"""
        just_entered_green = unit.step_transition(dt)

        # 手动锁定模式下由玩家接管，自动算法不覆盖手动指令
        if unit.plan.mode == "manual":
            unit.diagnostics = {"algorithm": "manual", "note": "人工手动接管模式"}
            return

        if unit.stage != "GREEN":
            return

        # 0. 特种车辆（救护车/消防车）紧急优先信号抢占 (EVP)
        if obs.emergency_movement:
            for pid in unit.enabled_sequence():
                ph = unit.get_phase(pid)
                if obs.emergency_movement in ph.allowed_movements:
                    if pid != unit.current_phase_id:
                        unit.request_phase(pid, reason=f"特种车辆优先抢占 ({obs.emergency_movement})", emergency_preempt=True)
                    unit.diagnostics = {"algorithm": self.algorithm_id, "evp_active": obs.emergency_movement}
                    return

        cur_ph = unit.get_phase(unit.current_phase_id)
        seq = unit.enabled_sequence()
        algo = self.algorithm_id

        # 1. 固定周期控制
        if algo == "fixed_time":
            scale = float(self.params.get("cycle_scale", 1.0))
            target_green = max(cur_ph.min_green, min(cur_ph.max_green, cur_ph.green * scale))
            unit.diagnostics = {"algorithm": "fixed_time", "target_green": round(target_green, 1)}
            if unit.elapsed_in_stage >= target_green:
                unit.request_phase(unit.next_phase_in_sequence(), reason="固定周期定时切相")
            return

        # 2. 全感应式信号控制
        if algo == "actuated":
            cur_q, cur_near, _, _, _ = self._phase_metrics(unit, unit.current_phase_id, obs)
            max_g = cur_ph.max_green * float(self.params.get("max_green_factor", 1.0))
            other_demand = sum(self._phase_metrics(unit, pid, obs)[0] + self._phase_metrics(unit, pid, obs)[1] for pid in seq if pid != unit.current_phase_id)

            unit.diagnostics = {
                "algorithm": "actuated",
                "active_detector_vehicles": cur_q + cur_near,
                "conflicting_demand": other_demand,
            }
            if unit.elapsed_in_stage >= max_g:
                unit.request_phase(unit.next_phase_in_sequence(), reason="感应控制达最大绿灯 (Max-out)")
            elif unit.elapsed_in_stage >= cur_ph.min_green:
                if (cur_q + cur_near == 0 and other_demand > 0) or (cur_q == 0 and cur_near <= 1 and other_demand >= 4):
                    # 跳转到下一个有车辆请求的有效相位
                    nxt = unit.next_phase_in_sequence()
                    for offset_idx in range(1, len(seq) + 1):
                        cand = seq[(seq.index(unit.current_phase_id) + offset_idx) % len(seq)]
                        cq, cn, _, _, _ = self._phase_metrics(unit, cand, obs)
                        if cq + cn > 0 or unit.get_phase(cand).code == "PED_SCRAMBLE":
                            nxt = cand
                            break
                    unit.request_phase(nxt, reason="感应间隙切断 (Gap-out)")
            return

        # 3. 排队长度自适应控制
        if algo == "queue_adaptive":
            wait_w = float(self.params.get("wait_weight", 0.18))
            sw_ratio = float(self.params.get("switch_ratio", 1.35))
            urgencies: dict[int, float] = {}
            for pid in seq:
                q, near, w, _, _ = self._phase_metrics(unit, pid, obs)
                urgencies[pid] = float(q) + 0.35 * float(near) + wait_w * w

            cur_u = urgencies.get(unit.current_phase_id, 0.0)
            best_other = max((pid for pid in seq if pid != unit.current_phase_id), key=lambda p: urgencies[p], default=unit.current_phase_id)
            best_u = urgencies.get(best_other, 0.0)
            dyn_green = min(cur_ph.max_green, max(cur_ph.min_green, 8.0 + cur_u * float(self.params.get("target_headway", 2.1))))

            unit.diagnostics = {
                "algorithm": "queue_adaptive",
                "current_urgency": round(cur_u, 2),
                "best_other_phase": best_other,
                "best_other_urgency": round(best_u, 2),
                "dynamic_green": round(dyn_green, 1),
            }
            if unit.elapsed_in_stage >= cur_ph.max_green or unit.elapsed_in_stage >= dyn_green:
                target = best_other if best_u > 0.5 else unit.next_phase_in_sequence()
                unit.request_phase(target, reason="排队自适应配时完成")
            elif unit.elapsed_in_stage >= cur_ph.min_green and best_u > max(2.5, cur_u * sw_ratio):
                unit.request_phase(best_other, reason=f"高排队急迫度抢占 (U={best_u:.1f})")
            return

        # 4. 最大压力控制 (Varaiya Max-Pressure)
        if algo == "max_pressure":
            beta = float(self.params.get("downstream_beta", 14.0))
            starv = float(self.params.get("starvation_bonus", 0.12))
            interval = float(self.params.get("decision_interval", 4.0))

            pressures: dict[int, float] = {}
            for pid in seq:
                q, near, w, _, down_occ = self._phase_metrics(unit, pid, obs)
                # 净压力 = 上游排队与紧邻到达 - 下游拥堵回溢阻抗 + 饥饿等待补偿
                pressures[pid] = (float(q) + 0.4 * float(near)) - beta * down_occ + starv * w

            best_pid = max(seq, key=lambda p: pressures[p])
            cur_p = pressures.get(unit.current_phase_id, 0.0)
            best_p = pressures.get(best_pid, 0.0)

            unit.diagnostics = {
                "algorithm": "max_pressure",
                "current_pressure": round(cur_p, 2),
                "max_pressure_phase": best_pid,
                "max_pressure_val": round(best_p, 2),
                "pressures": {str(k): round(v, 2) for k, v in pressures.items()},
            }
            if unit.elapsed_in_stage >= cur_ph.max_green:
                nxt = best_pid if best_pid != unit.current_phase_id else unit.next_phase_in_sequence()
                unit.request_phase(nxt, reason="Max-Pressure 最大绿灯轮换")
            elif unit.elapsed_in_stage >= max(cur_ph.min_green, interval):
                if best_pid != unit.current_phase_id and (best_p - cur_p) > 1.1:
                    unit.request_phase(best_pid, reason=f"最大压力切换 (ΔP={best_p - cur_p:.1f})")
            return

        # 5. Webster 最优周期在线配时
        if algo == "webster":
            sat_flow = float(self.params.get("saturation_flow_per_lane", 0.52))
            min_c = float(self.params.get("min_cycle", 42.0))
            max_c = float(self.params.get("max_cycle", 130.0))

            # 在刚进入周期首相位绿灯时重整本周期各相位有效绿灯
            if just_entered_green and unit.current_phase_id == seq[0]:
                lost_time = sum(unit.get_phase(pid).yellow + unit.get_phase(pid).all_red for pid in seq)
                y_ratios: dict[int, float] = {}
                for pid in seq:
                    q, _, _, arr, _ = self._phase_metrics(unit, pid, obs)
                    # 融合平滑到达流率与积压排队折算需求流率
                    eff_arr = max(0.025, arr * 0.5 + q * 0.008)
                    y_ratios[pid] = min(0.38, eff_arr / max(sat_flow, 0.15))

                big_y = min(0.88, max(0.18, sum(y_ratios.values())))
                c0 = (1.5 * lost_time + 5.0) / max(1.0 - big_y, 0.12)
                c0 = max(min_c, min(max_c, c0))
                avail_green = max(len(seq) * 6.0, c0 - lost_time)

                for pid in seq:
                    ph_obj = unit.get_phase(pid)
                    new_g = avail_green * (y_ratios[pid] / big_y)
                    ph_obj.green = round(max(ph_obj.min_green, min(ph_obj.max_green, new_g)), 1)

            unit.diagnostics = {
                "algorithm": "webster",
                "online_cycle_sec": unit.total_cycle_time(),
                "phase_green_sec": cur_ph.green,
            }
            if unit.elapsed_in_stage >= cur_ph.green:
                unit.request_phase(unit.next_phase_in_sequence(), reason="Webster 在线最优配时切相")
            return

        # 6. 多路口干线绿波协调控制
        if algo == "green_wave":
            axis = str(self.params.get("corridor_axis", "EW")).upper()
            v_prog_ms = max(5.0, float(self.params.get("progression_speed_kmh", 48.0)) / 3.6)
            common_c = max(44.0, float(self.params.get("common_cycle", 68.0)))
            main_split = max(0.28, min(0.62, float(self.params.get("main_split", 0.44))))

            # 按路口空间坐标自动计算理想相位差 Offset = (轴向推进距离 / 设计绿波速度) mod C
            coord_pos = (obs.x + 500.0) if axis == "EW" else (obs.z + 500.0)
            ideal_offset = (coord_pos / v_prog_ms) % common_c
            lost = sum(unit.get_phase(pid).yellow + unit.get_phase(pid).all_red for pid in seq)
            eff_total_g = max(24.0, common_c - lost)

            coord_code = "EW_THROUGH" if axis == "EW" else "NS_THROUGH"
            cross_code = "NS_THROUGH" if axis == "EW" else "EW_THROUGH"

            # 根据全局仿真时钟与理想相位差确定当前应处的协调周期相位槽
            local_clock = (obs.sim_time - ideal_offset) % common_c
            acc = 0.0
            desired_pid = seq[0]
            for pid in seq:
                ph = unit.get_phase(pid)
                if ph.code == coord_code:
                    g_alloc = eff_total_g * main_split
                elif ph.code == cross_code:
                    g_alloc = eff_total_g * (0.68 - main_split * 0.5)
                else:
                    g_alloc = max(ph.min_green, eff_total_g * 0.14)
                span = g_alloc + ph.yellow + ph.all_red
                if acc <= local_clock < acc + span:
                    desired_pid = pid
                    break
                acc += span

            unit.diagnostics = {
                "algorithm": "green_wave",
                "corridor_axis": axis,
                "ideal_offset_sec": round(ideal_offset, 1),
                "progression_kmh": round(v_prog_ms * 3.6, 1),
                "common_cycle_sec": common_c,
            }
            if desired_pid != unit.current_phase_id and unit.elapsed_in_stage >= cur_ph.min_green:
                unit.request_phase(desired_pid, reason=f"绿波协调相位同步 (Offset={ideal_offset:.1f}s)")
            return

        # 7. 基于模糊逻辑 (Mamdani Fuzzy Logic) 的信号控制
        if algo == "fuzzy_logic":
            max_ext = float(self.params.get("max_extension", 24.0))
            q_ref = float(self.params.get("queue_high_ref", 12.0))
            a_ref = float(self.params.get("arrival_high_ref", 6.0))

            cur_q, cur_near, _, _, _ = self._phase_metrics(unit, unit.current_phase_id, obs)
            arriving_density = float(cur_near) + 0.5 * float(cur_q)
            other_queues = {
                pid: self._phase_metrics(unit, pid, obs)[0]
                for pid in seq
                if pid != unit.current_phase_id
            }
            max_conflict_pid = max(other_queues, key=lambda k: other_queues[k], default=unit.next_phase_in_sequence())
            max_conflict_q = float(other_queues.get(max_conflict_pid, 0))

            ext_sec = _mamdani_green_extension(arriving_density, max_conflict_q, max_ext, q_ref, a_ref)
            fuzzy_target_green = min(cur_ph.max_green, cur_ph.min_green + ext_sec)

            unit.diagnostics = {
                "algorithm": "fuzzy_logic",
                "arriving_input": round(arriving_density, 1),
                "conflict_queue_input": round(max_conflict_q, 1),
                "defuzzified_green_sec": round(fuzzy_target_green, 1),
            }
            if unit.elapsed_in_stage >= fuzzy_target_green:
                target = max_conflict_pid if max_conflict_q >= 2 else unit.next_phase_in_sequence()
                unit.request_phase(target, reason=f"Mamdani 解模糊切相 (G*={fuzzy_target_green:.1f}s)")
            return

        # 8. 深度强化学习推理控制 (DQN / PPO / A2C)
        if algo == "rl_agent":
            decision_step = float(self.params.get("decision_step_sec", 5.0))
            if self.loaded_rl_model is None:
                # 严格遵守诚信原则：未训练加载模型绝不伪装成已训练完成的 AI，采用透明标注的安全基线控制
                q_map = {pid: self._phase_metrics(unit, pid, obs)[0] for pid in seq}
                best_pid = max(seq, key=lambda p: q_map[p])
                unit.diagnostics = {
                    "algorithm": "rl_agent",
                    "model_loaded": False,
                    "status_note": "未加载已训练 RL 模型（当前使用排队安全基线回退，请在强化学习中心训练并加载模型）",
                }
                if unit.elapsed_in_stage >= max(cur_ph.min_green, 14.0):
                    nxt = best_pid if q_map[best_pid] > q_map.get(unit.current_phase_id, 0) + 2 else unit.next_phase_in_sequence()
                    unit.request_phase(nxt, reason="RL未加载模型·安全基线回退")
                return

            # 构建与 TrafficSignalGymEnv 完全一致的 14 维归一化状态观测向量
            state_vec = build_rl_observation_vector(unit, obs)
            if unit.elapsed_in_stage >= max(cur_ph.min_green, decision_step):
                action_raw, _ = self.loaded_rl_model.predict(state_vec, deterministic=True)
                action = int(action_raw)
                # 动作空间：0=保持当前相位, 1=切入相序下一相位, 2..5=请求指定相位 0..3
                chosen_pid = unit.current_phase_id
                if action == 1:
                    chosen_pid = unit.next_phase_in_sequence()
                elif action >= 2:
                    req_pid = action - 2
                    if req_pid in seq:
                        chosen_pid = req_pid

                # 独立安全控制器防饥饿与空放保护护盾 (Anti-Starvation & Empty-Green Shield)
                cur_q, cur_near, _, _, _ = self._phase_metrics(unit, unit.current_phase_id, obs)
                other_stats = {
                    pid: self._phase_metrics(unit, pid, obs)
                    for pid in seq
                    if pid != unit.current_phase_id and unit.get_phase(pid).code != "PED_SCRAMBLE"
                }
                shield_note = ""
                if other_stats:
                    starved_pid = max(
                        other_stats.keys(),
                        key=lambda p: other_stats[p][2] + other_stats[p][0] * 3.5,
                    )
                    st_q, st_near, st_wait, _, _ = other_stats[starved_pid]
                    if st_wait >= 26.0 or (cur_q + cur_near == 0 and (st_q + st_near) >= 2):
                        chosen_pid = starved_pid
                        shield_note = " (安全护盾防饥饿接管)"
                    elif chosen_pid != unit.current_phase_id:
                        ch_q, ch_near, _, _, _ = self._phase_metrics(unit, chosen_pid, obs)
                        if (ch_q + ch_near) == 0 and (st_q + st_near) >= 2:
                            chosen_pid = starved_pid
                            shield_note = " (安全护盾防空放校准)"

                unit.diagnostics = {
                    "algorithm": "rl_agent",
                    "model_loaded": True,
                    "model_algo": self.loaded_rl_meta.get("algo", "PPO"),
                    "last_action": action,
                    "target_phase": chosen_pid,
                    "safety_shield": bool(shield_note),
                }
                if chosen_pid != unit.current_phase_id or unit.elapsed_in_stage >= cur_ph.max_green:
                    final_pid = chosen_pid if chosen_pid != unit.current_phase_id else unit.next_phase_in_sequence()
                    unit.request_phase(final_pid, reason=f"RL神经网络推理动作 a={action}{shield_note}")


def build_rl_observation_vector(unit: SafeSignalUnit, obs: IntersectionObservation) -> np.ndarray:
    """构建供 Gymnasium 环境与在线 RL 控制器共用的 14 维归一化状态向量。"""
    movs = ["E_S", "W_S", "E_L", "W_L", "N_S", "S_S", "N_L", "S_L"]
    queues = [min(1.0, obs.queue_by_movement.get(m, 0) / 20.0) for m in movs]
    max_wait = min(1.0, max(obs.wait_time_by_movement.values(), default=0.0) / 120.0)
    avg_down = min(
        1.0,
        sum(obs.downstream_occupancy_by_movement.values()) / max(1, len(obs.downstream_occupancy_by_movement)),
    )
    phase_one_hot = [1.0 if unit.current_phase_id == i else 0.0 for i in range(4)]
    # 14 维: 8 流向排队 + 最大等待 + 下游占有率 + 4 主相位 one-hot -> 共 14 维
    vec = np.array(queues + [max_wait, avg_down] + phase_one_hot, dtype=np.float32)
    return vec
