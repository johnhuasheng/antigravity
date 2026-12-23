"""OpenStreetMap (.osm XML) 真实道路网络投影、拓扑化简与仿真路网转换器。"""

from __future__ import annotations

import math
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

from ..config import MAPS_DIR
from ..models.schemas import (
    CityMap,
    CityZone,
    IntersectionNode,
    RoadEdge,
    build_default_signal_plan,
)

HIGHWAY_CONFIG: dict[str, tuple[str, int, float]] = {
    "motorway": ("expressway", 3, 25.0),
    "trunk": ("expressway", 3, 22.2),
    "primary": ("arterial", 3, 16.7),
    "secondary": ("arterial", 2, 13.9),
    "tertiary": ("secondary", 2, 11.1),
    "residential": ("local", 1, 8.3),
    "unclassified": ("local", 1, 8.3),
    "service": ("local", 1, 6.9),
}


def parse_osm_xml_to_city_map(osm_xml_content: str, map_name: str = "OSM 导入真实街区路网") -> CityMap:
    """将本地 OpenStreetMap XML 内容投影为平面米制坐标、自动识别交叉口并配置交通信号灯。"""
    root = ET.fromstring(osm_xml_content)

    raw_nodes: dict[str, tuple[float, float]] = {}
    for nd in root.findall("node"):
        nid = nd.attrib.get("id")
        lat = nd.attrib.get("lat")
        lon = nd.attrib.get("lon")
        if nid and lat and lon:
            raw_nodes[nid] = (float(lat), float(lon))

    if not raw_nodes:
        raise ValueError("OSM 文件中未找到有效的 <node> 坐标节点。")

    # 计算中心经纬度并执行局部等距墨卡托平面投影 (单位：米)
    lats = [p[0] for p in raw_nodes.values()]
    lons = [p[1] for p in raw_nodes.values()]
    lat0 = sum(lats) / len(lats)
    lon0 = sum(lons) / len(lons)
    cos_lat = math.cos(math.radians(lat0))
    meters_per_deg_lat = 111132.0
    meters_per_deg_lon = 111320.0 * max(0.2, cos_lat)

    proj_xy: dict[str, tuple[float, float]] = {}
    for nid, (lat, lon) in raw_nodes.items():
        x = (lon - lon0) * meters_per_deg_lon
        z = -(lat - lat0) * meters_per_deg_lat  # 北向为 -Z，东向为 +X
        proj_xy[nid] = (round(x, 2), round(z, 2))

    # 提取机动车道 <way>
    parsed_ways: list[dict] = []
    node_usage_count: dict[str, int] = defaultdict(int)

    for way in root.findall("way"):
        tags = {t.attrib.get("k", ""): t.attrib.get("v", "") for t in way.findall("tag")}
        hw = tags.get("highway", "")
        if hw not in HIGHWAY_CONFIG:
            continue
        nd_refs = [nd.attrib["ref"] for nd in way.findall("nd") if nd.attrib.get("ref") in proj_xy]
        if len(nd_refs) < 2:
            continue
        for idx, ref in enumerate(nd_refs):
            if idx == 0 or idx == len(nd_refs) - 1:
                node_usage_count[ref] += 2
            else:
                node_usage_count[ref] += 1
        parsed_ways.append({"id": way.attrib.get("id", "w"), "refs": nd_refs, "tags": tags, "highway": hw})

    if not parsed_ways:
        raise ValueError("OSM 文件中未识别到可通行的机动车道 (<tag k='highway' .../>)。")

    # 识别关键拓扑节点（端点或被多条道路共享的真实交叉口）
    junction_ids = {nid for nid, cnt in node_usage_count.items() if cnt >= 2}

    edges: list[RoadEdge] = []
    used_junctions: set[str] = set()
    adj_degree: dict[str, int] = defaultdict(int)

    for w in parsed_ways:
        hw = w["highway"]
        default_rtype, default_lanes, default_speed = HIGHWAY_CONFIG[hw]
        tags = w["tags"]
        rname = tags.get("name", f"OSM-{hw}")
        oneway = tags.get("oneway", "no") in ("yes", "1", "true") or tags.get("junction") == "roundabout"
        is_bridge = tags.get("bridge", "no") not in ("no", "")
        is_tunnel = tags.get("tunnel", "no") not in ("no", "")
        rtype = "bridge" if is_bridge else ("tunnel" if is_tunnel else default_rtype)
        elev = 2.0 if is_bridge else (-4.5 if is_tunnel else 0.0)

        try:
            lanes = max(1, min(4, int(tags.get("lanes", default_lanes))))
        except ValueError:
            lanes = default_lanes

        speed = default_speed
        if "maxspeed" in tags:
            digits = "".join(ch for ch in tags["maxspeed"] if ch.isdigit())
            if digits:
                speed = max(5.0, min(33.3, float(digits) / 3.6))

        refs: list[str] = w["refs"]
        seg_start = refs[0]
        ctrl_pts: list[tuple[float, float]] = []

        for idx in range(1, len(refs)):
            curr = refs[idx]
            is_split = (curr in junction_ids) or (idx == len(refs) - 1)
            if not is_split:
                ctrl_pts.append(proj_xy[curr])
                continue

            if seg_start != curr:
                u = f"OSM_{seg_start}"
                v = f"OSM_{curr}"
                used_junctions.update([seg_start, curr])
                adj_degree[seg_start] += 1
                adj_degree[curr] += 1
                mid_ctrl = [ctrl_pts[len(ctrl_pts) // 2]] if ctrl_pts else []
                eid = f"E_{w['id']}_{seg_start}_{curr}"
                edges.append(
                    RoadEdge(
                        id=eid,
                        name=rname,
                        from_node=u,
                        to_node=v,
                        lanes=lanes if oneway else max(1, lanes // 2 or 1),
                        speed_limit=round(speed, 2),
                        road_type=rtype,  # type: ignore[arg-type]
                        one_way=True,
                        elevation=elev,
                        control_points=mid_ctrl,
                    )
                )
                if not oneway:
                    edges.append(
                        RoadEdge(
                            id=f"{eid}_rev",
                            name=rname,
                            from_node=v,
                            to_node=u,
                            lanes=max(1, lanes // 2 or 1),
                            speed_limit=round(speed, 2),
                            road_type=rtype,  # type: ignore[arg-type]
                            one_way=True,
                            elevation=elev,
                            control_points=mid_ctrl,
                        )
                    )
            seg_start = curr
            ctrl_pts = []

    nodes: list[IntersectionNode] = []
    xs: list[float] = []
    zs: list[float] = []

    for raw_id in sorted(used_junctions):
        x, z = proj_xy[raw_id]
        xs.append(x)
        zs.append(z)
        deg = adj_degree[raw_id]
        nid = f"OSM_{raw_id}"
        if deg <= 1:
            ntype = "spawn"
            has_sig = False
        elif deg == 3:
            ntype = "t_junction"
            has_sig = True
        else:
            ntype = "cross"
            has_sig = True

        nodes.append(
            IntersectionNode(
                id=nid,
                name=f"节点-{raw_id[-4:]}",
                x=x,
                y=0.0,
                z=z,
                node_type=ntype,  # type: ignore[arg-type]
                has_signal=has_sig,
                signal_plan=build_default_signal_plan(nid) if has_sig else None,
            )
        )

    # 提取 OSM <way> 建筑/公园标签生成周边城市区域，保证导入地图视觉同样饱满
    zones: list[CityZone] = []
    z_idx = 1
    for way in root.findall("way"):
        tags = {t.attrib.get("k", ""): t.attrib.get("v", "") for t in way.findall("tag")}
        ztype = None
        if "building" in tags:
            bval = tags["building"]
            if bval in ("commercial", "retail"):
                ztype = "mall"
            elif bval in ("office",):
                ztype = "office_tower"
            elif bval in ("hospital",):
                ztype = "hospital"
            elif bval in ("school", "university"):
                ztype = "university"
            elif bval in ("industrial",):
                ztype = "industrial"
            else:
                ztype = "residential"
        elif tags.get("leisure") == "park":
            ztype = "park"

        if ztype:
            pts = [proj_xy[nd.attrib["ref"]] for nd in way.findall("nd") if nd.attrib.get("ref") in proj_xy]
            if len(pts) >= 3:
                minx = min(p[0] for p in pts)
                maxx = max(p[0] for p in pts)
                minz = min(p[1] for p in pts)
                maxz = max(p[1] for p in pts)
                nearest = min(nodes, key=lambda n: math.hypot(n.x - 0.5 * (minx + maxx), n.z - 0.5 * (minz + maxz)))
                zones.append(
                    CityZone(
                        id=f"OSMZ_{z_idx}",
                        zone_type=ztype,  # type: ignore[arg-type]
                        name=tags.get("name", f"OSM街区-{z_idx}"),
                        x=round(0.5 * (minx + maxx), 1),
                        z=round(0.5 * (minz + maxz), 1),
                        width=round(max(20.0, maxx - minx), 1),
                        depth=round(max(20.0, maxz - minz), 1),
                        seed=200 + z_idx * 13,
                        nearest_node_id=nearest.id,
                    )
                )
                z_idx += 1

    pad = 80.0
    bounds = (
        min(xs) - pad,
        max(xs) + pad,
        min(zs) - pad,
        max(zs) + pad,
    )
    return CityMap(
        id="osm_imported_city",
        name=map_name,
        description="由本地 OpenStreetMap (.osm) 矢量路网经局部墨卡托投影自动生成的真实交通仿真地图。",
        grid_label="OSM",
        bounds=bounds,
        nodes=nodes,
        edges=edges,
        zones=zones,
    )


def ensure_sample_osm_file() -> Path:
    """在 data/maps/sample_district.osm 生成一份符合真实 OSM XML 标准的示范街区文件，便于用户一键测试导入。"""
    sample_path = MAPS_DIR / "sample_district.osm"
    if sample_path.exists():
        return sample_path

    # 以北纬 31.2300, 东经 121.4900 为中心的 3x2 真实感城市路网 + 环形大道 + 地标建筑区
    osm_content = """<?xml version="1.0" encoding="UTF-8"?>
<osm version="0.6" generator="TrafficFlowPro-Sample">
  <bounds minlat="31.2275" minlon="121.4870" maxlat="31.2325" maxlon="121.4935"/>
  <node id="101" lat="31.2315" lon="121.4880"/>
  <node id="102" lat="31.2315" lon="121.4900"/>
  <node id="103" lat="31.2315" lon="121.4920"/>
  <node id="201" lat="31.2298" lon="121.4880"/>
  <node id="202" lat="31.2298" lon="121.4900"/>
  <node id="203" lat="31.2298" lon="121.4920"/>
  <node id="301" lat="31.2282" lon="121.4880"/>
  <node id="302" lat="31.2282" lon="121.4900"/>
  <node id="303" lat="31.2282" lon="121.4920"/>
  <node id="901" lat="31.2324" lon="121.4900"/>
  <node id="902" lat="31.2273" lon="121.4900"/>
  <node id="903" lat="31.2298" lon="121.4868"/>
  <node id="904" lat="31.2298" lon="121.4932"/>
  <node id="501" lat="31.2312" lon="121.4884"/>
  <node id="502" lat="31.2312" lon="121.4896"/>
  <node id="503" lat="31.2302" lon="121.4896"/>
  <node id="504" lat="31.2302" lon="121.4884"/>
  <node id="601" lat="31.2312" lon="121.4904"/>
  <node id="602" lat="31.2312" lon="121.4916"/>
  <node id="603" lat="31.2302" lon="121.4916"/>
  <node id="604" lat="31.2302" lon="121.4904"/>
  <way id="1001">
    <nd ref="101"/><nd ref="102"/><nd ref="103"/>
    <tag k="highway" v="primary"/><tag k="name" v="滨江北路"/><tag k="lanes" v="4"/><tag k="maxspeed" v="60"/>
  </way>
  <way id="1002">
    <nd ref="903"/><nd ref="201"/><nd ref="202"/><nd ref="203"/><nd ref="904"/>
    <tag k="highway" v="primary"/><tag k="name" v="陆家嘴中路"/><tag k="lanes" v="6"/><tag k="maxspeed" v="60"/>
  </way>
  <way id="1003">
    <nd ref="301"/><nd ref="302"/><nd ref="303"/>
    <tag k="highway" v="secondary"/><tag k="name" v="世纪南街"/><tag k="lanes" v="4"/><tag k="maxspeed" v="50"/>
  </way>
  <way id="1004">
    <nd ref="101"/><nd ref="201"/><nd ref="301"/>
    <tag k="highway" v="secondary"/><tag k="name" v="西环路"/><tag k="lanes" v="4"/>
  </way>
  <way id="1005">
    <nd ref="901"/><nd ref="102"/><nd ref="202"/><nd ref="302"/><nd ref="902"/>
    <tag k="highway" v="primary"/><tag k="name" v="东方大道"/><tag k="lanes" v="6"/><tag k="maxspeed" v="60"/>
  </way>
  <way id="1006">
    <nd ref="103"/><nd ref="203"/><nd ref="303"/>
    <tag k="highway" v="secondary"/><tag k="name" v="东环路"/><tag k="lanes" v="4"/>
  </way>
  <way id="2001">
    <nd ref="501"/><nd ref="502"/><nd ref="503"/><nd ref="504"/><nd ref="501"/>
    <tag k="building" v="office"/><tag k="name" v="环球金融写字楼"/>
  </way>
  <way id="2002">
    <nd ref="601"/><nd ref="602"/><nd ref="603"/><nd ref="604"/><nd ref="601"/>
    <tag k="leisure" v="park"/><tag k="name" v="中心绿地公园"/>
  </way>
</osm>
"""
    sample_path.write_text(osm_content.strip(), encoding="utf-8")
    return sample_path
