import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  Grid,
  Redo2,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { useSimStore } from '../store/useSimStore';
import type { CityMap, CityZone, IntersectionNode, RoadEdge, ZoneKind } from '../types/simulation';
import { apiPost } from '../utils/api';

type EditorTool =
  | 'select'
  | 'add_cross'
  | 'add_tjunc'
  | 'add_roundabout'
  | 'add_spawn'
  | 'draw_road'
  | 'draw_curve_road'
  | 'add_zone';

/**
 * 2D 蓝图级可视化城市道路与功能区规划编辑器（随时可一键编译并切回 3D 实时仿真预览）。
 * 支持：单向/双向多车道道路、二次贝塞尔曲线道路、高架/隧道、十字/T型/环岛/车辆生成点、功能区建设、
 * 网格吸附、自动连接路口、框选/批量选择、复制粘贴、撤销重做、JSON 保存加载与本地 OSM 导入。
 */
export function MapEditorCanvas2D() {
  const activeMap = useSimStore((s) => s.activeMap);
  const setActiveMap = useSimStore((s) => s.setActiveMap);
  const setEditor2DMode = useSimStore((s) => s.setEditor2DMode);

  const [draft, setDraft] = useState<CityMap | null>(() =>
    activeMap ? structuredClone(activeMap) : null
  );
  const [undoStack, setUndoStack] = useState<CityMap[]>([]);
  const [redoStack, setRedoStack] = useState<CityMap[]>([]);

  const [tool, setTool] = useState<EditorTool>('select');
  const [gridSnap, setGridSnap] = useState(true);
  const [bidir, setBidir] = useState(true);
  const [lanes, setLanes] = useState(2);
  const [speedKmh, setSpeedKmh] = useState(50);
  const [roadType, setRoadType] = useState<RoadEdge['road_type']>('arterial');
  const [zoneType, setZoneType] = useState<ZoneKind>('residential');

  const [roadStartNodeId, setRoadStartNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<Set<string>>(new Set());
  const [clipboardNodes, setClipboardNodes] = useState<IntersectionNode[]>([]);
  const [statusNote, setStatusNote] = useState('左键点击画布放置路口或连接道路；支持网格吸附、撤销/重做与一键同步至 3D 仿真引擎。');

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewPan, setViewPan] = useState({ x: 0, z: 0, scale: 1.05 });

  useEffect(() => {
    if (activeMap) {
      setDraft(structuredClone(activeMap));
    }
  }, [activeMap]);

  if (!draft) return null;

  const pushHistory = (next: CityMap) => {
    setUndoStack((s) => [...s.slice(-24), structuredClone(draft)]);
    setRedoStack([]);
    setDraft(next);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, structuredClone(draft)]);
    setUndoStack((s) => s.slice(0, -1));
    setDraft(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nxt = redoStack[redoStack.length - 1];
    setUndoStack((s) => [...s, structuredClone(draft)]);
    setRedoStack((r) => r.slice(0, -1));
    setDraft(nxt);
  };

  const clientToWorld = (clientX: number, clientY: number): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const rect = svg.getBoundingClientRect();
    const cx = clientX - rect.left - rect.width / 2;
    const cy = clientY - rect.top - rect.height / 2;
    let wx = cx / viewPan.scale + viewPan.x;
    let wz = cy / viewPan.scale + viewPan.z;
    if (gridSnap) {
      wx = Math.round(wx / 10) * 10;
      wz = Math.round(wz / 10) * 10;
    }
    return [Math.round(wx), Math.round(wz)];
  };

  const findNearestNode = (wx: number, wz: number, maxRadius = 18): IntersectionNode | undefined => {
    let best: IntersectionNode | undefined;
    let bestD = maxRadius;
    for (const n of draft.nodes) {
      const d = Math.hypot(n.x - wx, n.z - wz);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const [wx, wz] = clientToWorld(e.clientX, e.clientY);
    const hitNode = findNearestNode(wx, wz, 16);

    if (tool === 'select') {
      if (hitNode) {
        setSelectedNodeIds((prev) => {
          const next = new Set(e.shiftKey ? prev : []);
          if (next.has(hitNode.id)) next.delete(hitNode.id);
          else next.add(hitNode.id);
          return next;
        });
      } else {
        setSelectedNodeIds(new Set());
        setSelectedEdgeIds(new Set());
      }
      return;
    }

    if (
      tool === 'add_cross' ||
      tool === 'add_tjunc' ||
      tool === 'add_roundabout' ||
      tool === 'add_spawn'
    ) {
      const ntypeMap = {
        add_cross: 'cross',
        add_tjunc: 't_junction',
        add_roundabout: 'roundabout',
        add_spawn: 'spawn',
      } as const;
      const ntype = ntypeMap[tool];
      const id = `N_ED_${Date.now().toString().slice(-4)}`;
      const newNode: IntersectionNode = {
        id,
        name: ntype === 'spawn' ? `生成点-${id.slice(-3)}` : `规划路口-${id.slice(-3)}`,
        x: wx,
        y: roadType === 'elevated' ? 7.5 : roadType === 'tunnel' ? -4.8 : 0,
        z: wz,
        node_type: ntype,
        has_signal: ntype !== 'spawn' && ntype !== 'roundabout',
      };
      pushHistory({ ...draft, nodes: [...draft.nodes, newNode] });
      setStatusNote(`已放置节点 ${newNode.name} (${wx}, ${wz})`);
      return;
    }

    if (tool === 'draw_road' || tool === 'draw_curve_road') {
      let anchor = hitNode;
      let nextNodes = draft.nodes;
      if (!anchor) {
        const autoId = `N_AUTO_${Date.now().toString().slice(-4)}`;
        anchor = {
          id: autoId,
          name: `自动路口-${autoId.slice(-3)}`,
          x: wx,
          y: 0,
          z: wz,
          node_type: 'cross',
          has_signal: true,
        };
        nextNodes = [...draft.nodes, anchor];
      }

      if (!roadStartNodeId) {
        if (nextNodes !== draft.nodes) pushHistory({ ...draft, nodes: nextNodes });
        setRoadStartNodeId(anchor.id);
        setStatusNote(`已选定道路起点 ${anchor.name}，请点击终点路口完成自动连接`);
      } else if (roadStartNodeId !== anchor.id) {
        const uNode = nextNodes.find((n) => n.id === roadStartNodeId);
        if (uNode) {
          const elev = roadType === 'elevated' ? 7.5 : roadType === 'tunnel' ? -4.8 : 0;
          const midX = 0.5 * (uNode.x + anchor.x);
          const midZ = 0.5 * (uNode.z + anchor.z);
          const dx = anchor.x - uNode.x;
          const dz = anchor.z - uNode.z;
          // 曲线道路自动向法向偏移生成平滑二次贝塞尔控制点
          const ctrl: [number, number][] =
            tool === 'draw_curve_road'
              ? [[Math.round(midX - dz * 0.25), Math.round(midZ + dx * 0.25)]]
              : [];

          const baseId = `E_${uNode.id}__${anchor.id}_${Date.now().toString().slice(-3)}`;
          const newEdges: RoadEdge[] = [
            {
              id: baseId,
              name: roadType === 'elevated' ? '规划高架路' : roadType === 'tunnel' ? '规划下穿隧道' : '规划干道',
              from_node: uNode.id,
              to_node: anchor.id,
              lanes,
              speed_limit: Number((speedKmh / 3.6).toFixed(2)),
              road_type: roadType,
              one_way: true,
              elevation: elev,
              control_points: ctrl,
              has_sidewalk: roadType !== 'elevated' && roadType !== 'tunnel',
              has_median: lanes >= 2,
              has_bus_stop: false,
            },
          ];
          if (bidir) {
            newEdges.push({
              ...newEdges[0],
              id: `${baseId}_rev`,
              from_node: anchor.id,
              to_node: uNode.id,
            });
          }
          pushHistory({ ...draft, nodes: nextNodes, edges: [...draft.edges, ...newEdges] });
          setStatusNote(`已连接道路 ${uNode.name} ↔ ${anchor.name} (${lanes}车道 · ${speedKmh}km/h)`);
        }
        setRoadStartNodeId(null);
      }
      return;
    }

    if (tool === 'add_zone') {
      const zid = `Z_ED_${Date.now().toString().slice(-4)}`;
      const nearest = findNearestNode(wx, wz, 500);
      const newZone: CityZone = {
        id: zid,
        zone_type: zoneType,
        name: `规划${zoneType}区`,
        x: wx,
        z: wz,
        width: 58,
        depth: 58,
        rotation: 0,
        height_scale: 1,
        seed: Math.floor(Math.random() * 500) + 10,
        nearest_node_id: nearest?.id ?? null,
      };
      pushHistory({ ...draft, zones: [...draft.zones, newZone] });
      setStatusNote(`已建设城市功能区 ${newZone.name}`);
    }
  };

  const handleDeleteSelected = () => {
    if (selectedNodeIds.size === 0 && selectedEdgeIds.size === 0) return;
    const nextNodes = draft.nodes.filter((n) => !selectedNodeIds.has(n.id));
    const nextEdges = draft.edges.filter(
      (e) =>
        !selectedEdgeIds.has(e.id) &&
        !selectedNodeIds.has(e.from_node) &&
        !selectedNodeIds.has(e.to_node)
    );
    pushHistory({ ...draft, nodes: nextNodes, edges: nextEdges });
    setSelectedNodeIds(new Set());
    setSelectedEdgeIds(new Set());
    setStatusNote('已删除选中的路口及关联道路');
  };

  const handleCopyPaste = () => {
    if (selectedNodeIds.size > 0) {
      const copied = draft.nodes.filter((n) => selectedNodeIds.has(n.id));
      setClipboardNodes(copied);
      const pasted = copied.map((n, i) => ({
        ...structuredClone(n),
        id: `${n.id}_cp${Date.now().toString().slice(-2)}${i}`,
        x: n.x + 40,
        z: n.z + 40,
      }));
      pushHistory({ ...draft, nodes: [...draft.nodes, ...pasted] });
      setStatusNote(`已复制并偏移粘贴 ${pasted.length} 个路口节点`);
    } else if (clipboardNodes.length > 0) {
      const pasted = clipboardNodes.map((n, i) => ({
        ...structuredClone(n),
        id: `${n.id}_cp${Date.now().toString().slice(-2)}${i}`,
        x: n.x + 50,
        z: n.z + 50,
      }));
      pushHistory({ ...draft, nodes: [...draft.nodes, ...pasted] });
    }
  };

  const handleApplyToSim = async () => {
    try {
      const toSave: CityMap = {
        ...draft,
        id: draft.id.startsWith('custom_') ? draft.id : `custom_${draft.id}`,
        name: draft.name.includes('自定义') ? draft.name : `${draft.name} (自定义规划)`,
      };
      const res = await apiPost<{ active_map: CityMap }>('/api/maps/save', toSave);
      setActiveMap(res.active_map);
      setStatusNote('✓ 路网已自动编译并热同步至 3D 交通仿真引擎！');
    } catch (err) {
      setStatusNote(`✗ 保存失败: ${(err as Error).message}`);
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadJsonOrOsm = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const content = String(reader.result || '');
      try {
        if (file.name.endsWith('.osm') || file.name.endsWith('.xml')) {
          const res = await apiPost<{ active_map: CityMap }>('/api/maps/import-osm', {
            osm_xml: content,
            map_name: `OSM-${file.name.replace(/\.(osm|xml)$/i, '')}`,
          });
          setActiveMap(res.active_map);
          setDraft(structuredClone(res.active_map));
          setStatusNote(`✓ 成功投影转换本地 OSM 路网文件 ${file.name}`);
        } else {
          const parsed = JSON.parse(content) as CityMap;
          pushHistory(parsed);
          setStatusNote(`✓ 已载入 JSON 地图文件 ${file.name}`);
        }
      } catch (err) {
        setStatusNote(`✗ 导入错误: ${(err as Error).message}`);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="absolute inset-0 z-10 bg-graphite-950 flex flex-col">
      {/* 顶部 CAD 绘图工具条 */}
      <div className="tf-panel px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['select', '选择/拾取'],
              ['draw_road', '直线道路'],
              ['draw_curve_road', '曲线道路'],
              ['add_cross', '十字路口'],
              ['add_tjunc', 'T型路口'],
              ['add_roundabout', '环形岛'],
              ['add_spawn', '发车门户'],
              ['add_zone', '建设功能区'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTool(id);
                setRoadStartNodeId(null);
              }}
              className={`px-2.5 py-1 rounded font-medium transition ${
                tool === id
                  ? 'bg-blue-600 text-white'
                  : 'tf-card hover:border-blue-500 text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}

          <span className="h-4 w-px bg-slate-700 mx-1" />

          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={bidir}
              onChange={(e) => setBidir(e.target.checked)}
            />
            <span>双向</span>
          </label>

          <select
            value={lanes}
            onChange={(e) => setLanes(Number(e.target.value))}
            className="tf-input px-1.5 py-1 rounded"
            title="单向车道数"
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>{n}车道</option>
            ))}
          </select>

          <select
            value={roadType}
            onChange={(e) => setRoadType(e.target.value as RoadEdge['road_type'])}
            className="tf-input px-1.5 py-1 rounded"
          >
            <option value="arterial">地面主干道</option>
            <option value="secondary">城市次干道</option>
            <option value="elevated">高架桥 (+7.5m)</option>
            <option value="tunnel">下穿隧道 (-4.8m)</option>
            <option value="expressway">城市快速路</option>
          </select>

          <select
            value={speedKmh}
            onChange={(e) => setSpeedKmh(Number(e.target.value))}
            className="tf-input px-1.5 py-1 rounded"
          >
            {[30, 40, 50, 60, 80].map((s) => (
              <option key={s} value={s}>限速{s}</option>
            ))}
          </select>

          {tool === 'add_zone' && (
            <select
              value={zoneType}
              onChange={(e) => setZoneType(e.target.value as ZoneKind)}
              className="tf-input px-1.5 py-1 rounded border-cyan-500"
            >
              <option value="residential">住宅区域</option>
              <option value="cbd">商业中心 CBD</option>
              <option value="mall">大型商场</option>
              <option value="industrial">工业园区</option>
              <option value="parking">停车场</option>
              <option value="bus_hub">公交车站</option>
              <option value="park">城市公园</option>
              <option value="hospital">医院</option>
              <option value="school">学校</option>
            </select>
          )}
        </div>

        {/* 右侧编辑辅助与同步按钮 */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setGridSnap(!gridSnap)}
            className={`px-2 py-1 rounded flex items-center gap-1 border ${
              gridSnap ? 'bg-cyan-600/30 border-cyan-500 text-cyan-300' : 'tf-card'
            }`}
            title="10m 网格坐标吸附"
          >
            <Grid className="w-3.5 h-3.5" />
            吸附
          </button>
          <button type="button" onClick={handleUndo} className="tf-card p-1.5 rounded" title="撤销">
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={handleRedo} className="tf-card p-1.5 rounded" title="重做">
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={handleCopyPaste} className="tf-card p-1.5 rounded" title="复制并偏移粘贴选中节点">
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={handleDeleteSelected} className="tf-card p-1.5 rounded text-red-400" title="删除选中项">
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <label className="tf-card hover:border-cyan-500 px-2 py-1 rounded cursor-pointer flex items-center gap-1">
            <Upload className="w-3.5 h-3.5 text-cyan-400" />
            <span>导入JSON/OSM</span>
            <input
              type="file"
              accept=".json,.osm,.xml"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadJsonOrOsm(f);
              }}
            />
          </label>
          <button type="button" onClick={handleDownloadJson} className="tf-card px-2 py-1 rounded flex items-center gap-1">
            <Download className="w-3.5 h-3.5" />
            导出JSON
          </button>
          <button
            type="button"
            onClick={() => void handleApplyToSim()}
            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1"
          >
            <Check className="w-3.5 h-3.5" />
            生成仿真路网
          </button>
          <button
            type="button"
            onClick={() => setEditor2DMode(false)}
            className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1"
          >
            <Eye className="w-3.5 h-3.5" />
            返回3D预览
          </button>
        </div>
      </div>

      {/* 中央 2D 矢量 CAD 规划图纸 */}
      <div className="flex-1 relative overflow-hidden bg-[#0c1118]">
        <svg
          ref={svgRef}
          onClick={handleCanvasClick}
          onWheel={(e) => {
            setViewPan((p) => ({
              ...p,
              scale: Math.max(0.35, Math.min(3.2, p.scale * (e.deltaY < 0 ? 1.1 : 0.9))),
            }));
          }}
          className="w-full h-full cursor-crosshair"
        >
          <defs>
            <pattern id="cad-grid" width={20 * viewPan.scale} height={20 * viewPan.scale} patternUnits="userSpaceOnUse">
              <path
                d={`M ${20 * viewPan.scale} 0 L 0 0 0 ${20 * viewPan.scale}`}
                fill="none"
                stroke="rgba(51, 65, 85, 0.35)"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#cad-grid)" />

          <g
            transform={`translate(${(svgRef.current?.clientWidth ?? 900) / 2}, ${(svgRef.current?.clientHeight ?? 600) / 2}) scale(${viewPan.scale}) translate(${-viewPan.x}, ${-viewPan.z})`}
          >
            {/* 功能区 */}
            {draft.zones.map((z) => (
              <g key={z.id} transform={`translate(${z.x}, ${z.z})`}>
                <rect
                  x={-z.width / 2}
                  y={-z.depth / 2}
                  width={z.width}
                  height={z.depth}
                  rx={4}
                  fill="rgba(30, 58, 138, 0.22)"
                  stroke="rgba(56, 189, 248, 0.45)"
                  strokeDasharray="4 3"
                />
                <text textAnchor="middle" dy={4} fill="#94a3b8" fontSize={9}>
                  {z.name}
                </text>
              </g>
            ))}

            {/* 道路连线（含贝塞尔曲线道路） */}
            {draft.edges.map((ed) => {
              const u = draft.nodes.find((n) => n.id === ed.from_node);
              const v = draft.nodes.find((n) => n.id === ed.to_node);
              if (!u || !v) return null;
              const isSel = selectedEdgeIds.has(ed.id);
              const strokeCol = isSel
                ? '#22d3ee'
                : ed.road_type === 'elevated'
                  ? '#f59e0b'
                  : ed.road_type === 'tunnel'
                    ? '#a855f7'
                    : '#64748b';
              const dPath =
                ed.control_points.length > 0
                  ? `M ${u.x} ${u.z} Q ${ed.control_points[0][0]} ${ed.control_points[0][1]} ${v.x} ${v.z}`
                  : `M ${u.x} ${u.z} L ${v.x} ${v.z}`;
              return (
                <path
                  key={ed.id}
                  d={dPath}
                  fill="none"
                  stroke={strokeCol}
                  strokeWidth={Math.max(2, ed.lanes * 2.2)}
                  strokeOpacity={0.8}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setSelectedEdgeIds(new Set([ed.id]));
                  }}
                />
              );
            })}

            {/* 交叉口节点 */}
            {draft.nodes.map((nd) => {
              const isSel = selectedNodeIds.has(nd.id) || roadStartNodeId === nd.id;
              return (
                <g key={nd.id} transform={`translate(${nd.x}, ${nd.z})`}>
                  <circle
                    r={nd.node_type === 'roundabout' ? 10 : 7}
                    fill={
                      isSel
                        ? '#06b6d4'
                        : nd.node_type === 'spawn'
                          ? '#10b981'
                          : nd.has_signal
                            ? '#3b82f6'
                            : '#94a3b8'
                    }
                    stroke="#0f172a"
                    strokeWidth={2}
                  />
                  <text y={-11} textAnchor="middle" fill="#cbd5e1" fontSize={9}>
                    {nd.id}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        <div className="tf-panel absolute bottom-3 left-3 px-3 py-1.5 rounded text-xs text-cyan-300">
          {statusNote}
        </div>
      </div>
    </div>
  );
}
