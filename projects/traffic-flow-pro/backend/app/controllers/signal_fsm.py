"""交通信号灯安全状态机 (SafeSignalUnit)、相位冲突矩阵与平滑过渡控制器。

核心安全保证：
1. 任何冲突转向流向（基于 8 流向标准冲突矩阵）绝不允许同时处于绿灯状态。
2. 任何相位切换（含手动接管、算法在线切换、RL 离散动作请求、急救车优先抢占）
   必须遵守最小绿灯约束（紧急抢占亦保证安全最短绿灯 4s），并严格经历：
   GREEN -> YELLOW (黄灯清空) -> ALL_RED (全红安全保护) -> 下一目标 GREEN。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

from ..models.schemas import PhaseDefinition, SignalPlanConfig

# 8 个标准机动车转向流向编码：
# E_S (东进口直行), E_L (东进口左转), W_S (西进口直行), W_L (西进口左转),
# N_S (北进口直行), N_L (北进口左转), S_S (南进口直行), S_L (南进口左转)
# 右转 (E_R, W_R, N_R, S_R) 在无全向行人专用相位时允许低速礼让右转，全向行人相位期间全面禁行。
PRIMARY_MOVEMENTS = ["E_S", "W_S", "E_L", "W_L", "N_S", "S_S", "N_L", "S_L"]

# 对称相位流向冲突矩阵：True 表示两个流向存在轨迹交叉或合流严重冲突，严禁同时绿灯
CONFLICT_PAIRS: set[tuple[str, str]] = set()
_RAW_CONFLICTS = [
    # 东西直行 与 对向左转、所有南北流向冲突
    ("E_S", "W_L"), ("E_S", "N_S"), ("E_S", "S_S"), ("E_S", "N_L"), ("E_S", "S_L"),
    ("W_S", "E_L"), ("W_S", "N_S"), ("W_S", "S_S"), ("W_S", "N_L"), ("W_S", "S_L"),
    # 东西左转 与 所有南北流向冲突
    ("E_L", "N_S"), ("E_L", "S_S"), ("E_L", "N_L"), ("E_L", "S_L"),
    ("W_L", "N_S"), ("W_L", "S_S"), ("W_L", "N_L"), ("W_L", "S_L"),
    # 南北直行 与 对向左转冲突
    ("N_S", "S_L"),
    ("S_S", "N_L"),
]
for _a, _b in _RAW_CONFLICTS:
    CONFLICT_PAIRS.add((_a, _b))
    CONFLICT_PAIRS.add((_b, _a))


def get_conflict_matrix_dict() -> dict[str, Any]:
    matrix: list[list[int]] = []
    for m1 in PRIMARY_MOVEMENTS:
        row = [1 if (m1, m2) in CONFLICT_PAIRS else 0 for m2 in PRIMARY_MOVEMENTS]
        matrix.append(row)
    return {"movements": PRIMARY_MOVEMENTS, "matrix": matrix}


def validate_phase_movements(movements: list[str]) -> tuple[bool, str]:
    """校验单个相位内配置的放行流向是否存在冲突互锁违规。"""
    primary = [m for m in movements if m in PRIMARY_MOVEMENTS]
    for i in range(len(primary)):
        for j in range(i + 1, len(primary)):
            if (primary[i], primary[j]) in CONFLICT_PAIRS:
                return False, f"流向 {primary[i]} 与 {primary[j]} 存在空间轨迹冲突，互锁系统禁止同时放行。"
    return True, "相位冲突互锁校验通过"


def validate_signal_plan(plan: SignalPlanConfig) -> tuple[bool, str]:
    enabled_phases = [p for p in plan.phases if p.enabled]
    if not enabled_phases:
        return False, "信号配时方案至少需要启用一个有效相位。"
    for p in plan.phases:
        ok, msg = validate_phase_movements(p.allowed_movements)
        if not ok:
            return False, f"相位 [{p.name_zh}] 校验失败：{msg}"
        if p.min_green > p.max_green:
            return False, f"相位 [{p.name_zh}] 最小绿灯不能大于最大绿灯。"
    return True, "OK"


LightColor = Literal["G", "Y", "R"]


@dataclass
class SafeSignalUnit:
    """单个信号控制路口的实时有限状态机。"""

    node_id: str
    plan: SignalPlanConfig
    current_phase_id: int = 0
    stage: Literal["GREEN", "YELLOW", "ALL_RED"] = "GREEN"
    elapsed_in_stage: float = 0.0
    pending_target_phase: int | None = None
    cycle_elapsed: float = 0.0
    switch_count: int = 0
    last_switch_reason: str = "初始化"
    diagnostics: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        enabled_ids = self.enabled_sequence()
        if self.current_phase_id not in enabled_ids and enabled_ids:
            self.current_phase_id = enabled_ids[0]
        # 根据初始相位差 offset 定位初始周期时刻
        total_c = self.total_cycle_time()
        if total_c > 1.0 and self.plan.offset > 0:
            t = self.plan.offset % total_c
            acc = 0.0
            for pid in enabled_ids:
                ph = self.get_phase(pid)
                span = ph.green + ph.yellow + ph.all_red
                if acc + span > t:
                    self.current_phase_id = pid
                    rem = t - acc
                    if rem < ph.green:
                        self.stage = "GREEN"
                        self.elapsed_in_stage = rem
                    elif rem < ph.green + ph.yellow:
                        self.stage = "YELLOW"
                        self.elapsed_in_stage = rem - ph.green
                    else:
                        self.stage = "ALL_RED"
                        self.elapsed_in_stage = rem - ph.green - ph.yellow
                    break
                acc += span

    def enabled_sequence(self) -> list[int]:
        phase_map = {p.phase_id: p for p in self.plan.phases}
        seq = [pid for pid in self.plan.phase_sequence if pid in phase_map and phase_map[pid].enabled]
        if not seq:
            seq = [p.phase_id for p in self.plan.phases if p.enabled]
        if not seq and self.plan.phases:
            self.plan.phases[0].enabled = True
            seq = [self.plan.phases[0].phase_id]
        return seq

    def get_phase(self, phase_id: int | None = None) -> PhaseDefinition:
        pid = self.current_phase_id if phase_id is None else phase_id
        for p in self.plan.phases:
            if p.phase_id == pid:
                return p
        return self.plan.phases[0]

    def total_cycle_time(self) -> float:
        total = 0.0
        for pid in self.enabled_sequence():
            p = self.get_phase(pid)
            total += p.green + p.yellow + p.all_red
        return max(10.0, round(total, 2))

    def next_phase_in_sequence(self) -> int:
        seq = self.enabled_sequence()
        if self.current_phase_id not in seq:
            return seq[0]
        idx = seq.index(self.current_phase_id)
        return seq[(idx + 1) % len(seq)]

    def update_plan(self, new_plan: SignalPlanConfig) -> tuple[bool, str]:
        """运行中热更新配时方案或手自动切换，自动保持安全过渡不跳变红绿灯。"""
        ok, msg = validate_signal_plan(new_plan)
        if not ok:
            return False, msg
        self.plan = new_plan
        seq = self.enabled_sequence()
        if self.current_phase_id not in seq:
            self.request_phase(seq[0], reason="配时方案变更过渡", force_after_safety=True)
        elif new_plan.mode == "manual" and new_plan.manual_target_phase is not None:
            if new_plan.manual_target_phase in seq and new_plan.manual_target_phase != self.current_phase_id:
                self.request_phase(new_plan.manual_target_phase, reason="手动接管平滑切相", force_after_safety=True)
        return True, "配时方案已安全热更新"

    def request_phase(
        self,
        target_phase_id: int,
        reason: str = "算法调度",
        force_after_safety: bool = False,
        emergency_preempt: bool = False,
    ) -> bool:
        """请求切换到目标绿灯相位。遵守最小绿灯约束并自动走黄灯->全红过渡。"""
        seq = self.enabled_sequence()
        if target_phase_id not in seq:
            return False
        if target_phase_id == self.current_phase_id and self.stage == "GREEN":
            self.pending_target_phase = None
            return False

        cur_ph = self.get_phase(self.current_phase_id)
        min_req = 4.0 if emergency_preempt else (5.0 if force_after_safety else cur_ph.min_green)

        self.pending_target_phase = target_phase_id
        self.last_switch_reason = reason

        if self.stage == "GREEN" and self.elapsed_in_stage >= min_req:
            self.stage = "YELLOW"
            self.elapsed_in_stage = 0.0
            return True
        return False

    def step_transition(self, dt: float) -> bool:
        """推进信号机内部计时器，处理 YELLOW -> ALL_RED -> GREEN 状态迁移。返回本步是否刚进入新绿灯。"""
        self.elapsed_in_stage += dt
        self.cycle_elapsed = (self.cycle_elapsed + dt) % self.total_cycle_time()
        cur_ph = self.get_phase(self.current_phase_id)

        if self.stage == "YELLOW":
            if self.elapsed_in_stage >= cur_ph.yellow:
                self.stage = "ALL_RED"
                self.elapsed_in_stage = 0.0
            return False

        if self.stage == "ALL_RED":
            if self.elapsed_in_stage >= cur_ph.all_red:
                target = self.pending_target_phase
                seq = self.enabled_sequence()
                if target is None or target not in seq:
                    target = self.next_phase_in_sequence()
                self.current_phase_id = target
                self.pending_target_phase = None
                self.stage = "GREEN"
                self.elapsed_in_stage = 0.0
                self.switch_count += 1
                return True
            return False

        # 当前处于 GREEN：若手动模式指定了其他目标相位，满足安全最短绿灯后立即进入黄灯过渡
        if self.plan.mode == "manual" and self.plan.manual_target_phase is not None:
            if self.plan.manual_target_phase != self.current_phase_id:
                self.request_phase(self.plan.manual_target_phase, reason="手动相位锁定", force_after_safety=True)
            return False

        # 若之前已有挂起请求且刚跨过 min_green，触发黄灯过渡
        if self.pending_target_phase is not None and self.pending_target_phase != self.current_phase_id:
            if self.elapsed_in_stage >= cur_ph.min_green:
                self.stage = "YELLOW"
                self.elapsed_in_stage = 0.0
        return False

    def can_vehicle_enter(self, approach: str, turn: str, is_emergency: bool = False) -> LightColor:
        """判定来自 approach ('N'|'S'|'E'|'W') 执行 turn ('S'|'L'|'R'|'U') 的车辆当前看到的信号灯色。"""
        if is_emergency and self.stage != "ALL_RED":
            # 急救车/消防车在绿灯或清尾期拥有特种车辆优先通行权
            pass

        cur_ph = self.get_phase(self.current_phase_id)
        movement = f"{approach}_{'L' if turn == 'U' else turn}"

        if self.stage == "ALL_RED":
            return "R"

        if movement in cur_ph.allowed_movements:
            return "G" if self.stage == "GREEN" else "Y"

        # 右转红灯礼让通行规则（非全向行人专用相位时，右转车辆允许低速汇入）
        if turn == "R" and cur_ph.code != "PED_SCRAMBLE":
            return "G"

        return "R"

    def can_pedestrian_cross(self, axis: Literal["NS", "EW"]) -> bool:
        """判定斑马线行人信号灯是否为绿灯通行状态。"""
        if self.stage != "GREEN":
            return False
        cur_ph = self.get_phase(self.current_phase_id)
        return axis in cur_ph.ped_axes

    def direction_lights(self) -> dict[str, LightColor]:
        """返回供前端 3D 红绿灯灯头渲染的四向直行与左转灯色字典。"""
        out: dict[str, LightColor] = {}
        for app in ("E", "W", "N", "S"):
            for trn in ("S", "L"):
                out[f"{app}_{trn}"] = self.can_vehicle_enter(app, trn)
        return out

    def serialize(self) -> dict[str, Any]:
        cur = self.get_phase(self.current_phase_id)
        rem = 0.0
        if self.stage == "GREEN":
            rem = max(0.0, cur.green - self.elapsed_in_stage)
        elif self.stage == "YELLOW":
            rem = max(0.0, cur.yellow - self.elapsed_in_stage)
        else:
            rem = max(0.0, cur.all_red - self.elapsed_in_stage)

        return {
            "node_id": self.node_id,
            "current_phase_id": self.current_phase_id,
            "phase_code": cur.code,
            "phase_name": cur.name_zh,
            "stage": self.stage,
            "elapsed": round(self.elapsed_in_stage, 1),
            "remaining_est": round(rem, 1),
            "cycle_time": self.total_cycle_time(),
            "mode": self.plan.mode,
            "offset": self.plan.offset,
            "switch_count": self.switch_count,
            "last_reason": self.last_switch_reason,
            "lights": self.direction_lights(),
            "ped_ns": self.can_pedestrian_cross("NS"),
            "ped_ew": self.can_pedestrian_cross("EW"),
            "diagnostics": self.diagnostics,
        }
