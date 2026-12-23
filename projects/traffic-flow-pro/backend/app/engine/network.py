"""城市道路拓扑图 (NetworkX)、几何车道采样、Dijkstra/A* 寻路与三档默认现代化城市生成器。"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import networkx as nx

from ..config import MAPS_DIR
from ..models.schemas import (
    CityMap,
    CityZone,
    IntersectionNode,
    RoadEdge,
    ZoneKind,
    build_default_signal_plan,
)

LANE_WIDTH = 3.5  # 标准城市车道宽度 (m)


@dataclass
class EdgeGeometry:
    edge: RoadEdge
    length: float
    heading: float  # radians, atan2(dz, dx)
    dir_x: float
    dir_z: float
    right_x: float  # 右侧法向量 (靠右行驶偏移方向)
    right_z: float
    polyline: list[tuple[float, float, float]] = field(default_factory=list)
    cum_lengths: list[float] = field(default_factory=list)
    approach_dir: Literal["N", "S", "E", "W"] = "E"


def _sample_quadratic_bezier(
    p0: tuple[float, float, float],
    ctrl: list[tuple[float, float]],
    p2: tuple[float, float, float],
    steps: int = 16,
) -> list[tuple[float, float, float]]:
    if not ctrl:
        return [p0, p2]
    cx, cz = ctrl[0]
    cy = 0.5 * (p0[1] + p2[1])
    pts: list[tuple[float, float, float]] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = mt * mt * p0[0] + 2 * mt * t * cx + t * t * p2[0]
        y = mt * mt * p0[1] + 2 * mt * t * cy + t * t * p2[1]
        z = mt * mt * p0[2] + 2 * mt * t * cz + t * t * p2[2]
        pts.append((x, y, z))
    return pts


def classify_approach(dx: float, dz: float) -> Literal["N", "S", "E", "W"]:
    """根据路段前进方向判断驶入交叉口的进口方向编码。

    坐标系：+X 为东 (East)，-X 为西 (West)，+Z 为南 (South)，-Z 为北 (North)。
    例如车辆向东 (+X) 行驶，则是从西进口驶入路口，记为 'W'（与信号相位 E_S / W_S 对应）。
    """
    if abs(dx) >= abs(dz):
        return "W" if dx > 0 else "E"
    return "N" if dz > 0 else "S"


def classify_turn(
    in_heading: float, out_heading: float
) -> Literal["S", "L", "R", "U"]:
    """根据进入与驶出航向角差判定转向类型：S 直行、L 左转、R 右转、U 掉头。

    俯视坐标系 (+X 向右, +Z 向下)：
    顺时针角度增加 (delta > 0) 为右转 'R'；逆时针角度减小 (delta < 0) 为左转 'L'。
    """
    delta = (out_heading - in_heading + math.pi) % (2.0 * math.pi) - math.pi
    ad = abs(delta)
    if ad < 0.42:
        return "S"
    if ad > 2.55:
        return "U"
    return "R" if delta > 0 else "L"


class CityRoadGraph:
    """封装 NetworkX 有向路网图、车道几何插值以及 Dijkstra / A* 动态寻路。"""

    def __init__(self, city_map: CityMap) -> None:
        self.city_map = city_map
        self.nodes: dict[str, IntersectionNode] = {n.id: n for n in city_map.nodes}
        self.edges: dict[str, RoadEdge] = {e.id: e for e in city_map.edges}
        self.geoms: dict[str, EdgeGeometry] = {}
        self.graph = nx.DiGraph()
        self.closed_edges: set[str] = set()
        self.edge_speed_factors: dict[str, float] = {}
        self.edge_congestion_cost: dict[str, float] = {}
        self._build()

    def _build(self) -> None:
        for n in self.city_map.nodes:
            self.graph.add_node(n.id, x=n.x, y=n.y, z=n.z)

        for e in self.city_map.edges:
            u = self.nodes.get(e.from_node)
            v = self.nodes.get(e.to_node)
            if not u or not v:
                continue
            y0 = e.elevation if e.elevation != 0.0 else u.y
            y1 = e.elevation if e.elevation != 0.0 else v.y
            poly = _sample_quadratic_bezier((u.x, y0, u.z), e.control_points, (v.x, y1, v.z))
            cum = [0.0]
            total = 0.0
            for i in range(1, len(poly)):
                seg = math.sqrt(
                    (poly[i][0] - poly[i - 1][0]) ** 2
                    + (poly[i][1] - poly[i - 1][1]) ** 2
                    + (poly[i][2] - poly[i - 1][2]) ** 2
                )
                total += max(seg, 1e-3)
                cum.append(total)

            dx = v.x - u.x
            dz = v.z - u.z
            norm = math.hypot(dx, dz) or 1.0
            dir_x = dx / norm
            dir_z = dz / norm
            heading = math.atan2(dz, dx)
            # 在 (+X 东, +Z 南) 俯视右手系下，前进向量 (dir_x, dir_z) 的右侧法向量为 (-dir_z, dir_x)
            right_x = -dir_z
            right_z = dir_x

            # 扣除交叉口内部退让半径后的有效停车线距离
            effective_len = max(12.0, total)
            geom = EdgeGeometry(
                edge=e,
                length=effective_len,
                heading=heading,
                dir_x=dir_x,
                dir_z=dir_z,
                right_x=right_x,
                right_z=right_z,
                polyline=poly,
                cum_lengths=cum,
                approach_dir=classify_approach(dx, dz),
            )
            self.geoms[e.id] = geom
            base_tt = effective_len / max(e.speed_limit, 1.0)
            self.graph.add_edge(
                e.from_node,
                e.to_node,
                edge_id=e.id,
                length=effective_len,
                base_tt=base_tt,
                weight=base_tt,
            )

    def update_dynamic_weights(self, edge_occupancies: dict[str, float]) -> None:
        """根据实时道路占有率、施工降速与封路事件更新路径规划权重（支撑动态绕行）。"""
        for u, v, data in self.graph.edges(data=True):
            eid = data["edge_id"]
            if eid in self.closed_edges:
                data["weight"] = 1e7
                continue
            occ = min(1.0, max(0.0, edge_occupancies.get(eid, 0.0)))
            speed_factor = max(0.15, self.edge_speed_factors.get(eid, 1.0))
            # BPR 阻抗函数：t = t0 / speed_factor * (1 + 2.2 * occ^3)
            bpr_factor = 1.0 + 2.2 * (occ**3)
            data["weight"] = (data["base_tt"] / speed_factor) * bpr_factor

    def find_route(
        self,
        origin_node: str,
        dest_node: str,
        algorithm: Literal["dijkstra", "astar"] = "astar",
    ) -> list[str]:
        """返回从 origin_node 到 dest_node 的有向边 ID 序列，支持 Dijkstra 与 A*。"""
        if origin_node == dest_node or origin_node not in self.graph or dest_node not in self.graph:
            return []
        try:
            if algorithm == "dijkstra":
                node_path = nx.dijkstra_path(self.graph, origin_node, dest_node, weight="weight")
            else:
                target = self.nodes[dest_node]

                def heuristic(n1: str, _n2: str) -> float:
                    nd = self.nodes[n1]
                    dist = math.hypot(nd.x - target.x, nd.z - target.z)
                    return dist / 22.0  # 最大期望自由流车速下界，保证 A* 可采纳性

                node_path = nx.astar_path(
                    self.graph, origin_node, dest_node, heuristic=heuristic, weight="weight"
                )
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            return []

        edge_ids: list[str] = []
        for i in range(len(node_path) - 1):
            edata = self.graph.get_edge_data(node_path[i], node_path[i + 1])
            if edata and edata.get("weight", 0.0) < 5e6:
                edge_ids.append(edata["edge_id"])
            else:
                return []
        return edge_ids

    def sample_lane_pose(
        self, edge_id: str, s: float, lane_index: int
    ) -> tuple[float, float, float, float]:
        """给定路段距离 s 和车道索引 (0 为最内侧车道, lanes-1 为最外侧车道)，返回世界坐标 (x, y, z, heading)。"""
        geom = self.geoms[edge_id]
        clamped_s = max(0.0, min(geom.length, s))
        poly = geom.polyline
        cum = geom.cum_lengths

        # 在折线上线性查找段
        seg_idx = 0
        for i in range(len(cum) - 1):
            if cum[i + 1] >= clamped_s:
                seg_idx = i
                break
        else:
            seg_idx = max(0, len(cum) - 2)

        s0 = cum[seg_idx]
        s1 = cum[seg_idx + 1] if seg_idx + 1 < len(cum) else s0 + 1.0
        ratio = (clamped_s - s0) / max(s1 - s0, 1e-4)
        ratio = max(0.0, min(1.0, ratio))

        p0 = poly[seg_idx]
        p1 = poly[min(len(poly) - 1, seg_idx + 1)]
        cx = p0[0] + (p1[0] - p0[0]) * ratio
        cy = p0[1] + (p1[1] - p0[1]) * ratio
        cz = p0[2] + (p1[2] - p0[2]) * ratio

        dx = p1[0] - p0[0]
        dz = p1[2] - p0[2]
        norm = math.hypot(dx, dz)
        if norm > 1e-4:
            heading = math.atan2(dz, dx)
            rx = -dz / norm
            rz = dx / norm
        else:
            heading = geom.heading
            rx = geom.right_x
            rz = geom.right_z

        # 双向道路靠右行驶：车道中心横向偏移 = (0.5 + lane_index) * LANE_WIDTH
        lateral = (0.5 + float(lane_index)) * LANE_WIDTH
        if geom.edge.one_way and not self._has_reverse_edge(edge_id):
            # 纯单向道路围绕道路中心线对称排布车道
            lateral = (float(lane_index) - 0.5 * (geom.edge.lanes - 1)) * LANE_WIDTH

        return (cx + rx * lateral, cy, cz + rz * lateral, heading)

    def _has_reverse_edge(self, edge_id: str) -> bool:
        e = self.edges[edge_id]
        return self.graph.has_edge(e.to_node, e.from_node)


def generate_grid_city_map(
    rows: int = 3,
    cols: int = 3,
    map_id: str = "city_3x3_cbd",
    name: str = "星海湾 3×3 核心智慧新城",
    spacing: float = 110.0,
) -> CityMap:
    """生成包含完整 18 类城市功能区、穿城河流与跨河斜拉桥、北环高架快速路及南环下穿隧道的现代化城市地图。"""
    nodes: list[IntersectionNode] = []
    edges: list[RoadEdge] = []
    zones: list[CityZone] = []

    half_w = 0.5 * (cols - 1) * spacing
    half_h = 0.5 * (rows - 1) * spacing
    portal_dist = 95.0

    # 穿城景观河位于第 0 行与第 1 行之间
    river_z = (-half_h + 0.5 * spacing) if rows >= 2 else None

    road_names_ew = ["世纪大道", "金融中路", "科创新街", "学院大道", "滨河路", "迎宾大道", "自贸大道", "星光路", "云谷路", "远航大道"]
    road_names_ns = ["中央大道", "星海北路", "锦绣路", "博学路", "枢纽大道", "长虹路", "智慧路", "工业大道", "翠湖路", "东海路"]

    # 1. 核心信号灯十字交叉口
    for r in range(rows):
        for c in range(cols):
            nid = f"N_{r}_{c}"
            x = -half_w + c * spacing
            z = -half_h + r * spacing
            # 干线默认赋予轻微绿波初始相位差
            offset = round(((r + c) * 8.0) % 64.0, 1)
            nodes.append(
                IntersectionNode(
                    id=nid,
                    name=f"{road_names_ew[r % len(road_names_ew)]}×{road_names_ns[c % len(road_names_ns)]}路口",
                    x=x,
                    y=0.0,
                    z=z,
                    node_type="cross",
                    has_signal=True,
                    signal_plan=build_default_signal_plan(nid, offset=offset, include_ped_phase=(r == rows // 2 and c == cols // 2)),
                )
            )

    # 2. 外围出入口发车/消散门户节点 (Portals)
    for c in range(cols):
        x = -half_w + c * spacing
        nodes.append(
            IntersectionNode(
                id=f"P_N_{c}",
                name=f"北门户-{c + 1}",
                x=x,
                y=0.0,
                z=-half_h - portal_dist,
                node_type="spawn",
                has_signal=False,
            )
        )
        nodes.append(
            IntersectionNode(
                id=f"P_S_{c}",
                name=f"南门户-{c + 1}",
                x=x,
                y=0.0,
                z=half_h + portal_dist,
                node_type="spawn",
                has_signal=False,
            )
        )

    for r in range(rows):
        z = -half_h + r * spacing
        nodes.append(
            IntersectionNode(
                id=f"P_W_{r}",
                name=f"西门户-{r + 1}",
                x=-half_w - portal_dist,
                y=0.0,
                z=z,
                node_type="spawn",
                has_signal=False,
            )
        )
        nodes.append(
            IntersectionNode(
                id=f"P_E_{r}",
                name=f"东门户-{r + 1}",
                x=half_w + portal_dist,
                y=0.0,
                z=z,
                node_type="spawn",
                has_signal=False,
            )
        )

    def add_bidir(
        u: str,
        v: str,
        rname: str,
        lanes: int = 2,
        speed: float = 13.9,
        rtype: str = "arterial",
        elev: float = 0.0,
        bus_stop: bool = False,
    ) -> None:
        edges.append(
            RoadEdge(
                id=f"E_{u}__{v}",
                name=rname,
                from_node=u,
                to_node=v,
                lanes=lanes,
                speed_limit=speed,
                road_type=rtype,  # type: ignore[arg-type]
                one_way=True,
                elevation=elev,
                has_sidewalk=(rtype not in ("expressway", "elevated", "tunnel")),
                has_median=(lanes >= 2),
                has_bus_stop=bus_stop,
            )
        )
        edges.append(
            RoadEdge(
                id=f"E_{v}__{u}",
                name=rname,
                from_node=v,
                to_node=u,
                lanes=lanes,
                speed_limit=speed,
                road_type=rtype,  # type: ignore[arg-type]
                one_way=True,
                elevation=elev,
                has_sidewalk=(rtype not in ("expressway", "elevated", "tunnel")),
                has_median=(lanes >= 2),
                has_bus_stop=bus_stop,
            )
        )

    # 3. 东西向与南北向城市主次干道（跨河段自动设为跨河大桥 bridge）
    center_r = rows // 2
    center_c = cols // 2
    for r in range(rows):
        rname = road_names_ew[r % len(road_names_ew)]
        lanes = 3 if r == center_r else 2
        speed = 16.7 if r == center_r else 13.9
        add_bidir(f"P_W_{r}", f"N_{r}_0", rname, lanes=lanes, speed=speed, bus_stop=(r == center_r))
        add_bidir(f"N_{r}_{cols - 1}", f"P_E_{r}", rname, lanes=lanes, speed=speed)
        for c in range(cols - 1):
            add_bidir(
                f"N_{r}_{c}",
                f"N_{r}_{c + 1}",
                rname,
                lanes=lanes,
                speed=speed,
                bus_stop=((r + c) % 2 == 0),
            )

    for c in range(cols):
        rname = road_names_ns[c % len(road_names_ns)]
        lanes = 3 if c == center_c else 2
        speed = 16.7 if c == center_c else 13.9
        add_bidir(f"P_N_{c}", f"N_0_{c}", rname, lanes=lanes, speed=speed)
        add_bidir(f"N_{rows - 1}_{c}", f"P_S_{c}", rname, lanes=lanes, speed=speed)
        for r in range(rows - 1):
            # 第 0 行与第 1 行之间跨越穿城河流，采用跨河大桥结构
            is_river_crossing = r == 0 and river_z is not None
            add_bidir(
                f"N_{r}_{c}",
                f"N_{r + 1}_{c}",
                f"{rname}跨河大桥" if is_river_crossing else rname,
                lanes=lanes,
                speed=15.3 if is_river_crossing else speed,
                rtype="bridge" if is_river_crossing else "arterial",
                elev=1.8 if is_river_crossing else 0.0,
                bus_stop=(not is_river_crossing and c == center_c),
            )

    # 4. 北侧高架城市快速路走廊 (Elevated Expressway, y = +7.5m) 与南侧下穿快速隧道 (Tunnel, y = -5.5m)
    elev_w = IntersectionNode(
        id="EXP_NW",
        name="北环高架西立交匝道",
        x=-half_w - portal_dist,
        y=7.5,
        z=-half_h - 46.0,
        node_type="ramp",
        has_signal=False,
    )
    elev_e = IntersectionNode(
        id="EXP_NE",
        name="北环高架东立交匝道",
        x=half_w + portal_dist,
        y=7.5,
        z=-half_h - 46.0,
        node_type="ramp",
        has_signal=False,
    )
    tun_w = IntersectionNode(
        id="TUN_SW",
        name="南环快速隧道西口",
        x=-half_w - portal_dist,
        y=-4.8,
        z=half_h + 46.0,
        node_type="ramp",
        has_signal=False,
    )
    tun_e = IntersectionNode(
        id="TUN_SE",
        name="南环快速隧道东口",
        x=half_w + portal_dist,
        y=-4.8,
        z=half_h + 46.0,
        node_type="ramp",
        has_signal=False,
    )
    nodes.extend([elev_w, elev_e, tun_w, tun_e])

    # 高架主线 + 上下匝道
    add_bidir("EXP_NW", "EXP_NE", "北环高架快速路", lanes=2, speed=22.2, rtype="elevated", elev=7.5)
    add_bidir("P_W_0", "EXP_NW", "高架西引桥匝道", lanes=1, speed=15.0, rtype="expressway", elev=3.8)
    add_bidir("EXP_NE", f"P_E_0", "高架东引桥匝道", lanes=1, speed=15.0, rtype="expressway", elev=3.8)

    # 下穿隧道主线 + 引道
    add_bidir("TUN_SW", "TUN_SE", "南环下穿快速隧道", lanes=2, speed=19.4, rtype="tunnel", elev=-4.8)
    add_bidir(f"P_W_{rows - 1}", "TUN_SW", "隧道西引道", lanes=1, speed=14.0, rtype="expressway", elev=-2.2)
    add_bidir("TUN_SE", f"P_E_{rows - 1}", "隧道东引道", lanes=1, speed=14.0, rtype="expressway", elev=-2.2)

    # 5. 生成完整 18 类现代化城市功能区与地标建筑群（精准落位在道路网格街区内，绝不压占车道）
    zone_catalog: list[tuple[ZoneKind, str]] = [
        ("cbd", "星海国际金融中心 CBD"),
        ("office_tower", "云谷科创总部大厦"),
        ("mall", "万象天街购物中心"),
        ("park", "翡翠滨河中央公园"),
        ("residential", "锦绣花园高尚社区"),
        ("hospital", "市立第一三甲医院"),
        ("university", "星海理工大学校区"),
        ("school", "实验附属中小学"),
        ("industrial", "智能制造工业园区"),
        ("train_station", "星海综合高铁枢纽站"),
        ("bus_hub", "中心城际公交总站"),
        ("fire_station", "特勤消防救援站"),
        ("parking", "智慧立体生态停车场"),
        ("residential", "翠湖湾宜居住宅区"),
        ("office_tower", "数字媒体产业园"),
        ("mall", "星光天地商业广场"),
    ]

    block_slots: list[tuple[float, float, float, float, str]] = []
    # 内部街区 + 外围紧邻街区
    for r in range(-1, rows):
        for c in range(-1, cols):
            z_top = -half_h + r * spacing
            z_bot = -half_h + (r + 1) * spacing
            x_left = -half_w + c * spacing
            x_right = -half_w + (c + 1) * spacing
            cx = 0.5 * (x_left + x_right)
            cz = 0.5 * (z_top + z_bot)
            # 避开穿城河流河道中心带
            if river_z is not None and abs(cz - river_z) < 24.0:
                # 在河岸南侧留出窄幅滨水绿带或错位街区
                cz += 24.0 if cz >= river_z else -24.0
                bw = spacing - 34.0
                bd = max(28.0, spacing * 0.42)
            else:
                bw = spacing - 34.0
                bd = spacing - 34.0

            nr = max(0, min(rows - 1, r if r >= 0 else 0))
            nc = max(0, min(cols - 1, c if c >= 0 else 0))
            nearest_nid = f"N_{nr}_{nc}"
            block_slots.append((cx, cz, bw, bd, nearest_nid))

    # 按到市中心距离排序，使 CBD、写字楼、商场优先落在市中心核心区，火车站/工业园落在外环
    block_slots.sort(key=lambda item: math.hypot(item[0], item[1]))

    for idx, (cx, cz, bw, bd, nearest_nid) in enumerate(block_slots):
        ztype, zname = zone_catalog[idx % len(zone_catalog)]
        # 将高铁火车站与工业园放到靠外围街区，更符合真实城市空间规划
        if idx == len(block_slots) - 1:
            ztype, zname = "train_station", "星海综合高铁枢纽站"
        elif idx == len(block_slots) - 2:
            ztype, zname = "industrial", "高端智造工业园区"

        zones.append(
            CityZone(
                id=f"Z_{idx + 1:02d}",
                zone_type=ztype,
                name=zname if idx < len(zone_catalog) else f"{zname}-{idx // len(zone_catalog) + 1}区",
                x=round(cx, 1),
                z=round(cz, 1),
                width=round(max(26.0, bw), 1),
                depth=round(max(26.0, bd), 1),
                rotation=0.0,
                height_scale=1.25 if ztype in ("cbd", "office_tower") else 1.0,
                seed=101 + idx * 17,
                nearest_node_id=nearest_nid,
            )
        )

    # 显式登记河流、跨河桥梁、高架快速路与隧道空间标识区，确保 18 类城市要素在元数据与 3D 场景 100% 齐备
    total_span_x = (cols - 1) * spacing + 2 * portal_dist + 120.0
    total_span_z = (rows - 1) * spacing + 2 * portal_dist + 140.0
    if river_z is not None:
        zones.append(
            CityZone(
                id="Z_RIVER",
                zone_type="river",
                name="星海生态景观河",
                x=0.0,
                z=river_z,
                width=total_span_x,
                depth=24.0,
                nearest_node_id="N_0_0",
            )
        )
        zones.append(
            CityZone(
                id="Z_BRIDGE",
                zone_type="bridge",
                name="中央大道跨河斜拉大桥",
                x=-half_w + center_c * spacing,
                z=river_z,
                width=24.0,
                depth=36.0,
                nearest_node_id=f"N_0_{center_c}",
            )
        )

    zones.extend(
        [
            CityZone(
                id="Z_EXPRESSWAY",
                zone_type="expressway",
                name="城市外环快速走廊",
                x=0.0,
                z=-half_h - 46.0,
                width=total_span_x * 0.85,
                depth=16.0,
                nearest_node_id="N_0_0",
            ),
            CityZone(
                id="Z_ELEVATED",
                zone_type="elevated",
                name="北环高架景观大道",
                x=0.0,
                z=-half_h - 46.0,
                width=total_span_x * 0.75,
                depth=16.0,
                nearest_node_id="N_0_0",
            ),
            CityZone(
                id="Z_TUNNEL",
                zone_type="tunnel",
                name="南环下穿城市隧道",
                x=0.0,
                z=half_h + 46.0,
                width=total_span_x * 0.75,
                depth=16.0,
                nearest_node_id=f"N_{rows - 1}_0",
            ),
        ]
    )

    b_half_x = 0.5 * total_span_x
    b_half_z = 0.5 * total_span_z
    return CityMap(
        id=map_id,
        name=name,
        description=f"{rows}×{cols} 信号控制干线路网，含穿城河流斜拉桥、高架快速路、下穿隧道与 18 类城市功能区。",
        grid_label=f"{rows}x{cols}",
        bounds=(-b_half_x, b_half_x, -b_half_z, b_half_z),
        river_z=river_z,
        nodes=nodes,
        edges=edges,
        zones=zones,
    )


def ensure_default_maps() -> dict[str, CityMap]:
    """确保 data/maps/ 下生成并持久化 3×3、5×5、10×10 三套标准城市测试地图。"""
    presets = [
        (3, 3, "city_3x3_cbd", "星海湾 3×3 核心金融示范区", 110.0),
        (5, 5, "city_5x5_metropolis", "云谷 5×5 现代综合都会区", 105.0),
        (10, 10, "city_10x10_megacity", "京华 10×10 特大城市路网", 95.0),
    ]
    loaded: dict[str, CityMap] = {}
    for rows, cols, mid, mname, sp in presets:
        fpath: Path = MAPS_DIR / f"{mid}.json"
        if fpath.exists():
            try:
                cmap = CityMap.model_validate_json(fpath.read_text(encoding="utf-8"))
                loaded[mid] = cmap
                continue
            except Exception:
                pass
        cmap = generate_grid_city_map(rows=rows, cols=cols, map_id=mid, name=mname, spacing=sp)
        fpath.write_text(
            json.dumps(cmap.model_dump(), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        loaded[mid] = cmap
    return loaded
