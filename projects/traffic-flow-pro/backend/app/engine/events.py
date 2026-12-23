"""11 类城市交通突发事件引擎。

所有事件真实改变道路通行能力（限速/封闭车道/整段封闭）、信号机状态（黄闪故障）、
特种车辆紧急生成（救护车/消防车）或局部区域脉冲交通需求（学校放学/体育散场/商场散场/暴雨）。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

EventKind = Literal[
    "breakdown",
    "construction",
    "road_closure",
    "accident",
    "heavy_rain",
    "school_dismissal",
    "stadium_exit",
    "mall_closing",
    "signal_fault",
    "ambulance_mission",
    "firetruck_mission",
]

EVENT_CATALOG: dict[str, dict[str, Any]] = {
    "breakdown": {
        "kind": "breakdown",
        "name_zh": "车辆抛锚占道",
        "icon": "AlertTriangle",
        "default_duration": 75.0,
        "description": "路段内车辆突发机械故障开启双闪停驶，占用一条车道并迫使后方车流换道超车，通行效率下降 45%。",
    },
    "construction": {
        "kind": "construction",
        "name_zh": "临时道路施工",
        "icon": "Construction",
        "default_duration": 120.0,
        "description": "市政围挡占用外侧车道，路段限速下调至原限速的 45%，诱发上游排队与动态绕行。",
    },
    "road_closure": {
        "kind": "road_closure",
        "name_zh": "道路临时封闭",
        "icon": "Ban",
        "default_duration": 110.0,
        "description": "管制封闭指定有向路段，禁止新车辆驶入并触发全网在途车辆 A*/Dijkstra 动态重新规划路线。",
    },
    "accident": {
        "kind": "accident",
        "name_zh": "追尾交通事故",
        "icon": "Siren",
        "default_duration": 95.0,
        "description": "多车擦碰事故导致有效通行能力骤降 70%，并自动派遣急救车辆前往现场。",
    },
    "heavy_rain": {
        "kind": "heavy_rain",
        "name_zh": "强对流暴雨预警",
        "icon": "CloudRain",
        "default_duration": 150.0,
        "description": "切换全城天气为强降雨，路面湿滑反光增强，所有车辆安全时距增大 35%、最高车速下降 20%。",
    },
    "school_dismissal": {
        "kind": "school_dismissal",
        "name_zh": "学校集中放学潮",
        "icon": "GraduationCap",
        "default_duration": 90.0,
        "description": "中小学与大学校区周边接送私家车、公交车与行人过街需求瞬间激增 2.4 倍。",
    },
    "stadium_exit": {
        "kind": "stadium_exit",
        "name_zh": "大型体育赛事散场",
        "icon": "Trophy",
        "default_duration": 100.0,
        "description": "公园/场馆区域集中涌出高密度大巴、出租车与私家车流，考验周边干道疏散能力。",
    },
    "mall_closing": {
        "kind": "mall_closing",
        "name_zh": "商业中心集中散场",
        "icon": "ShoppingBag",
        "default_duration": 95.0,
        "description": "购物中心与 CBD 停车场出口连续涌出返程车流，交叉口左转与直行负荷陡增。",
    },
    "signal_fault": {
        "kind": "signal_fault",
        "name_zh": "路口信号灯故障",
        "icon": "ZapOff",
        "default_duration": 70.0,
        "description": "指定路口信号机进入降级保护状态，通行饱和流率下降，需人工接管或抢修恢复。",
    },
    "ambulance_mission": {
        "kind": "ambulance_mission",
        "name_zh": "救护车生命通道任务",
        "icon": "HeartPulse",
        "default_duration": 80.0,
        "description": "从事故点或社区紧急发出一辆鸣笛救护车直奔三甲医院，沿途路口可触发 EVP 特种信号优先。",
    },
    "firetruck_mission": {
        "kind": "firetruck_mission",
        "name_zh": "消防车紧急出警任务",
        "icon": "Flame",
        "default_duration": 85.0,
        "description": "从特勤消防站紧急发出一辆重型消防车赶往工业园/商业区火情点，检验特种车辆响应耗时。",
    },
}


@dataclass
class ActiveTrafficEvent:
    event_id: str
    kind: EventKind
    name_zh: str
    start_sim_time: float
    duration: float
    target_edge_id: str | None = None
    target_node_id: str | None = None
    target_vehicle_id: str | None = None
    x: float = 0.0
    z: float = 0.0
    description: str = ""

    def remaining(self, sim_time: float) -> float:
        return max(0.0, (self.start_sim_time + self.duration) - sim_time)

    def is_expired(self, sim_time: float) -> bool:
        return sim_time >= (self.start_sim_time + self.duration)

    def serialize(self, sim_time: float) -> dict[str, Any]:
        return {
            "event_id": self.event_id,
            "kind": self.kind,
            "name_zh": self.name_zh,
            "start_sim_time": round(self.start_sim_time, 1),
            "duration": round(self.duration, 1),
            "remaining": round(self.remaining(sim_time), 1),
            "target_edge_id": self.target_edge_id,
            "target_node_id": self.target_node_id,
            "target_vehicle_id": self.target_vehicle_id,
            "x": round(self.x, 1),
            "z": round(self.z, 1),
            "description": self.description,
        }
