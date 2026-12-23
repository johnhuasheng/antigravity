"""TrafficFlow Pro 核心领域数据契约 (Pydantic v2)。"""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field

VehicleKind = Literal[
    "sedan",
    "suv",
    "ev",
    "taxi",
    "bus",
    "heavy_truck",
    "light_truck",
    "ambulance",
    "fire_truck",
    "motorcycle",
    "bicycle",
]

ZoneKind = Literal[
    "cbd",
    "office_tower",
    "mall",
    "residential",
    "industrial",
    "university",
    "school",
    "hospital",
    "fire_station",
    "bus_hub",
    "train_station",
    "parking",
    "park",
    "river",
    "bridge",
    "expressway",
    "elevated",
    "tunnel",
]

WeatherKind = Literal["sunny", "cloudy", "rainy", "foggy"]
RoadKind = Literal["arterial", "secondary", "expressway", "elevated", "tunnel", "bridge", "local"]
NodeKind = Literal["cross", "t_junction", "roundabout", "spawn", "ramp"]


class VehicleTypeSpec(BaseModel):
    kind: VehicleKind
    label_zh: str
    length: float
    width: float
    height: float
    wheelbase: float
    wheel_radius: float
    max_speed: float  # m/s
    max_accel: float  # m/s^2
    comfort_decel: float  # m/s^2
    max_decel: float  # m/s^2
    min_gap: float  # m
    time_headway: float  # s
    fuel_l_per_100km: float
    co2_g_per_km: float
    is_emergency: bool = False
    colors: list[str]


VEHICLE_SPECS: dict[str, VehicleTypeSpec] = {
    "sedan": VehicleTypeSpec(
        kind="sedan",
        label_zh="普通轿车",
        length=4.6,
        width=1.85,
        height=1.45,
        wheelbase=2.75,
        wheel_radius=0.33,
        max_speed=16.7,
        max_accel=2.6,
        comfort_decel=3.2,
        max_decel=7.5,
        min_gap=2.2,
        time_headway=1.3,
        fuel_l_per_100km=7.2,
        co2_g_per_km=168.0,
        colors=["#d8dee9", "#4c566a", "#2e3440", "#8fa3b8", "#b91c1c", "#1d4ed8", "#e5e7eb"],
    ),
    "suv": VehicleTypeSpec(
        kind="suv",
        label_zh="城市 SUV",
        length=4.9,
        width=1.96,
        height=1.72,
        wheelbase=2.88,
        wheel_radius=0.38,
        max_speed=16.2,
        max_accel=2.4,
        comfort_decel=3.0,
        max_decel=7.2,
        min_gap=2.4,
        time_headway=1.4,
        fuel_l_per_100km=8.9,
        co2_g_per_km=206.0,
        colors=["#f8fafc", "#334155", "#1e293b", "#78350f", "#0f766e", "#475569"],
    ),
    "ev": VehicleTypeSpec(
        kind="ev",
        label_zh="新能源汽车",
        length=4.75,
        width=1.90,
        height=1.46,
        wheelbase=2.85,
        wheel_radius=0.34,
        max_speed=17.8,
        max_accel=3.4,
        comfort_decel=3.5,
        max_decel=8.0,
        min_gap=2.0,
        time_headway=1.15,
        fuel_l_per_100km=0.0,
        co2_g_per_km=42.0,
        colors=["#06b6d4", "#10b981", "#e2e8f0", "#38bdf8", "#0ea5e9"],
    ),
    "taxi": VehicleTypeSpec(
        kind="taxi",
        label_zh="城市出租车",
        length=4.65,
        width=1.84,
        height=1.48,
        wheelbase=2.75,
        wheel_radius=0.33,
        max_speed=16.8,
        max_accel=2.8,
        comfort_decel=3.4,
        max_decel=7.6,
        min_gap=1.9,
        time_headway=1.15,
        fuel_l_per_100km=6.8,
        co2_g_per_km=155.0,
        colors=["#eab308", "#f59e0b"],
    ),
    "bus": VehicleTypeSpec(
        kind="bus",
        label_zh="城市公交车",
        length=11.4,
        width=2.52,
        height=3.15,
        wheelbase=5.8,
        wheel_radius=0.50,
        max_speed=12.5,
        max_accel=1.4,
        comfort_decel=2.2,
        max_decel=5.5,
        min_gap=3.5,
        time_headway=1.9,
        fuel_l_per_100km=26.0,
        co2_g_per_km=620.0,
        colors=["#0284c7", "#059669", "#2563eb"],
    ),
    "heavy_truck": VehicleTypeSpec(
        kind="heavy_truck",
        label_zh="大型集卡货车",
        length=12.2,
        width=2.55,
        height=3.55,
        wheelbase=6.4,
        wheel_radius=0.52,
        max_speed=11.8,
        max_accel=1.15,
        comfort_decel=2.0,
        max_decel=5.0,
        min_gap=4.0,
        time_headway=2.2,
        fuel_l_per_100km=33.5,
        co2_g_per_km=880.0,
        colors=["#c2410c", "#1d4ed8", "#475569", "#b45309"],
    ),
    "light_truck": VehicleTypeSpec(
        kind="light_truck",
        label_zh="小型厢式货车",
        length=6.2,
        width=2.15,
        height=2.55,
        wheelbase=3.45,
        wheel_radius=0.39,
        max_speed=14.2,
        max_accel=1.85,
        comfort_decel=2.6,
        max_decel=6.2,
        min_gap=2.8,
        time_headway=1.65,
        fuel_l_per_100km=13.5,
        co2_g_per_km=340.0,
        colors=["#f1f5f9", "#3b82f6", "#cbd5e1"],
    ),
    "ambulance": VehicleTypeSpec(
        kind="ambulance",
        label_zh="急救救护车",
        length=5.8,
        width=2.10,
        height=2.48,
        wheelbase=3.35,
        wheel_radius=0.37,
        max_speed=20.5,
        max_accel=3.2,
        comfort_decel=3.6,
        max_decel=8.2,
        min_gap=1.8,
        time_headway=1.0,
        fuel_l_per_100km=11.8,
        co2_g_per_km=280.0,
        is_emergency=True,
        colors=["#ffffff"],
    ),
    "fire_truck": VehicleTypeSpec(
        kind="fire_truck",
        label_zh="重型消防车",
        length=9.8,
        width=2.50,
        height=3.25,
        wheelbase=5.1,
        wheel_radius=0.48,
        max_speed=18.5,
        max_accel=2.4,
        comfort_decel=3.0,
        max_decel=7.0,
        min_gap=2.5,
        time_headway=1.2,
        fuel_l_per_100km=28.0,
        co2_g_per_km=720.0,
        is_emergency=True,
        colors=["#dc2626"],
    ),
    "motorcycle": VehicleTypeSpec(
        kind="motorcycle",
        label_zh="摩托车",
        length=2.15,
        width=0.82,
        height=1.25,
        wheelbase=1.42,
        wheel_radius=0.29,
        max_speed=16.5,
        max_accel=3.5,
        comfort_decel=3.8,
        max_decel=8.0,
        min_gap=1.5,
        time_headway=1.0,
        fuel_l_per_100km=3.1,
        co2_g_per_km=72.0,
        colors=["#f97316", "#ef4444", "#06b6d4", "#eab308"],
    ),
    "bicycle": VehicleTypeSpec(
        kind="bicycle",
        label_zh="非机动自行车",
        length=1.78,
        width=0.62,
        height=1.18,
        wheelbase=1.08,
        wheel_radius=0.32,
        max_speed=5.8,
        max_accel=1.5,
        comfort_decel=2.5,
        max_decel=5.0,
        min_gap=1.1,
        time_headway=0.9,
        fuel_l_per_100km=0.0,
        co2_g_per_km=0.0,
        colors=["#22c55e", "#38bdf8", "#facc15"],
    ),
}


class PhaseDefinition(BaseModel):
    phase_id: int
    code: str  # EW_THROUGH, EW_LEFT, NS_THROUGH, NS_LEFT, PED_SCRAMBLE
    name_zh: str
    green: float = Field(default=22.0, ge=5.0, le=120.0)
    yellow: float = Field(default=3.0, ge=2.0, le=8.0)
    all_red: float = Field(default=1.5, ge=0.5, le=6.0)
    min_green: float = Field(default=8.0, ge=4.0, le=60.0)
    max_green: float = Field(default=65.0, ge=12.0, le=150.0)
    enabled: bool = True
    allowed_movements: list[str] = Field(default_factory=list)
    ped_axes: list[str] = Field(default_factory=list)  # ["NS"] or ["EW"] or ["NS", "EW"]


class SignalPlanConfig(BaseModel):
    node_id: str
    offset: float = 0.0
    mode: Literal["auto", "manual"] = "auto"
    manual_target_phase: int | None = None
    phase_sequence: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])
    phases: list[PhaseDefinition] = Field(default_factory=list)


class IntersectionNode(BaseModel):
    id: str
    name: str
    x: float
    y: float = 0.0
    z: float
    node_type: NodeKind = "cross"
    has_signal: bool = True
    signal_plan: SignalPlanConfig | None = None


class RoadEdge(BaseModel):
    id: str
    name: str = ""
    from_node: str
    to_node: str
    lanes: int = Field(default=2, ge=1, le=5)
    speed_limit: float = Field(default=13.9, ge=3.0, le=33.3)  # m/s (50 km/h = 13.9)
    road_type: RoadKind = "arterial"
    one_way: bool = True
    elevation: float = 0.0
    control_points: list[tuple[float, float]] = Field(default_factory=list)
    has_sidewalk: bool = True
    has_median: bool = True
    has_bus_stop: bool = False


class CityZone(BaseModel):
    id: str
    zone_type: ZoneKind
    name: str
    x: float
    z: float
    width: float
    depth: float
    rotation: float = 0.0
    height_scale: float = 1.0
    seed: int = 1
    nearest_node_id: str | None = None


class CityMap(BaseModel):
    id: str
    name: str
    description: str = ""
    grid_label: str = "3x3"
    bounds: tuple[float, float, float, float] = (-280.0, 280.0, -280.0, 280.0)
    river_z: float | None = None
    nodes: list[IntersectionNode]
    edges: list[RoadEdge]
    zones: list[CityZone] = Field(default_factory=list)


def build_default_signal_plan(node_id: str, offset: float = 0.0, include_ped_phase: bool = False) -> SignalPlanConfig:
    """生成标准五相位信号配时方案（东西直行、东西左转、南北直行、南北左转、全向行人）。"""
    return SignalPlanConfig(
        node_id=node_id,
        offset=offset,
        mode="auto",
        phase_sequence=[0, 1, 2, 3, 4],
        phases=[
            PhaseDefinition(
                phase_id=0,
                code="EW_THROUGH",
                name_zh="东西直行 + 南北过街",
                green=20.0,
                yellow=3.0,
                all_red=1.5,
                min_green=8.0,
                max_green=60.0,
                enabled=True,
                allowed_movements=["E_S", "E_R", "W_S", "W_R"],
                ped_axes=["NS"],
            ),
            PhaseDefinition(
                phase_id=1,
                code="EW_LEFT",
                name_zh="东西左转保护",
                green=10.0,
                yellow=3.0,
                all_red=1.5,
                min_green=6.0,
                max_green=35.0,
                enabled=True,
                allowed_movements=["E_L", "W_L", "E_R", "W_R"],
                ped_axes=[],
            ),
            PhaseDefinition(
                phase_id=2,
                code="NS_THROUGH",
                name_zh="南北直行 + 东西过街",
                green=20.0,
                yellow=3.0,
                all_red=1.5,
                min_green=8.0,
                max_green=60.0,
                enabled=True,
                allowed_movements=["N_S", "N_R", "S_S", "S_R"],
                ped_axes=["EW"],
            ),
            PhaseDefinition(
                phase_id=3,
                code="NS_LEFT",
                name_zh="南北左转保护",
                green=10.0,
                yellow=3.0,
                all_red=1.5,
                min_green=6.0,
                max_green=35.0,
                enabled=True,
                allowed_movements=["N_L", "S_L", "N_R", "S_R"],
                ped_axes=[],
            ),
            PhaseDefinition(
                phase_id=4,
                code="PED_SCRAMBLE",
                name_zh="行人全向专用通行",
                green=10.0,
                yellow=2.5,
                all_red=1.5,
                min_green=6.0,
                max_green=25.0,
                enabled=include_ped_phase,
                allowed_movements=[],
                ped_axes=["NS", "EW"],
            ),
        ],
    )
