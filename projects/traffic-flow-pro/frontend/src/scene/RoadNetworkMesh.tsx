import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  CityMap,
  IntersectionNode,
  RoadEdge,
  WeatherKind,
} from '../types/simulation';
import { motionBuffer, useSimStore } from '../store/useSimStore';
import {
  getAsphaltTexture,
  getLaneArrowTexture,
  getRoadSignTexture,
} from '../utils/proceduralTextures';

const LANE_W = 3.5;
const STOP_MARGIN = 11.5;

const HEAT_COLORS = [
  '#10b981', // 0: 绿色畅通
  '#eab308', // 1: 黄色轻微拥堵
  '#f97316', // 2: 橙色中度拥堵
  '#ef4444', // 3: 红色严重拥堵
  '#7f1d1d', // 4: 深红色接近完全堵塞
];

interface Props {
  cityMap: CityMap;
  weather: WeatherKind;
  showHeatmap: boolean;
  highlightedEdges: Set<string>;
}

interface PairCorridor {
  key: string;
  u: IntersectionNode;
  v: IntersectionNode;
  forward?: RoadEdge;
  backward?: RoadEdge;
  cx: number;
  cy: number;
  cz: number;
  length: number;
  angleY: number;
  totalWidth: number;
  roadType: RoadEdge['road_type'];
}

/**
 * 城市精细道路几何、双黄线、车道虚线、停止线、地面导向箭头、斑马线、人行道、绿化带、
 * 行道树、双臂路灯、蓝底交通标志龙门架、跨河斜拉大桥索塔、高架桥墩、隧道门洞与四向悬臂红绿灯。
 */
export function RoadNetworkMesh({ cityMap, weather, showHeatmap, highlightedEdges }: Props) {
  const selectNode = useSimStore((s) => s.selectNode);
  const openTimingModal = useSimStore((s) => s.openTimingModal);
  const selectedNodeId = useSimStore((s) => s.selectedNodeId);
  const edgeHeat = useSimStore((s) => s.worldMeta?.metrics?.edge_heat);
  const activeEvents = useSimStore((s) => s.worldMeta?.events ?? []);

  const asphaltTex = useMemo(() => getAsphaltTexture(), []);
  const arrowStraight = useMemo(() => getLaneArrowTexture('S'), []);
  const arrowLeft = useMemo(() => getLaneArrowTexture('L'), []);
  const arrowRight = useMemo(() => getLaneArrowTexture('R'), []);

  const streetLampMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const nodeMap = useMemo(() => {
    const m = new Map<string, IntersectionNode>();
    for (const n of cityMap.nodes) m.set(n.id, n);
    return m;
  }, [cityMap.nodes]);

  // 将配对的双向有向边合并为完整物理道路断面走廊，彻底避免双向道路重叠闪烁 (Z-fighting)
  const corridors = useMemo<PairCorridor[]>(() => {
    const map = new Map<string, { u: IntersectionNode; v: IntersectionNode; fwd?: RoadEdge; bwd?: RoadEdge }>();
    for (const e of cityMap.edges) {
      const u = nodeMap.get(e.from_node);
      const v = nodeMap.get(e.to_node);
      if (!u || !v) continue;
      const [a, b] = e.from_node < e.to_node ? [e.from_node, e.to_node] : [e.to_node, e.from_node];
      const key = `${a}__${b}`;
      const item = map.get(key) ?? { u: nodeMap.get(a)!, v: nodeMap.get(b)! };
      if (e.from_node === a) item.fwd = e;
      else item.bwd = e;
      map.set(key, item);
    }

    const out: PairCorridor[] = [];
    for (const [key, item] of map.entries()) {
      const sampleEdge = item.fwd ?? item.bwd!;
      const dx = item.v.x - item.u.x;
      const dz = item.v.z - item.u.z;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const fwdLanes = item.fwd?.lanes ?? 0;
      const bwdLanes = item.bwd?.lanes ?? 0;
      const totalWidth = Math.max(1, fwdLanes + bwdLanes) * LANE_W;
      const elev = sampleEdge.elevation !== 0 ? sampleEdge.elevation : 0.5 * (item.u.y + item.v.y);

      out.push({
        key,
        u: item.u,
        v: item.v,
        forward: item.fwd,
        backward: item.bwd,
        cx: 0.5 * (item.u.x + item.v.x),
        cy: elev,
        cz: 0.5 * (item.u.z + item.v.z),
        length: len,
        angleY: -Math.atan2(dz, dx),
        totalWidth,
        roadType: sampleEdge.road_type,
      });
    }
    return out;
  }, [cityMap.edges, nodeMap]);

  useFrame(() => {
    const h = motionBuffer.timeOfDay % 24;
    const lampOn = h >= 17.8 || h <= 6.5 || motionBuffer.weather === 'rainy' || motionBuffer.weather === 'foggy';
    if (streetLampMatRef.current) {
      streetLampMatRef.current.emissiveIntensity = lampOn ? 2.2 : 0.08;
    }
  });

  const isWet = weather === 'rainy';

  return (
    <group name="RoadNetworkSystem">
      {/* 共享路灯发光材质持有器 */}
      <mesh visible={false}>
        <boxGeometry args={[0.1, 0.1, 0.1]} />
        <meshStandardMaterial
          ref={streetLampMatRef}
          color="#fef3c7"
          emissive="#fbbf24"
          emissiveIntensity={0.2}
        />
      </mesh>

      {/* 1. 道路走廊断面（沥青路面、双黄线、车道虚线、人行道、绿化带、行道树、路灯、高架桥墩、跨河斜拉索塔、隧道洞口） */}
      {corridors.map((c) => {
        const usableLen = Math.max(10, c.length - 18);
        const fwdLanes = c.forward?.lanes ?? 0;
        const bwdLanes = c.backward?.lanes ?? 0;
        const isBidir = fwdLanes > 0 && bwdLanes > 0;
        const sampleEdge = c.forward ?? c.backward!;

        return (
          <group
            key={c.key}
            position={[c.cx, c.cy, c.cz]}
            rotation={[0, c.angleY, 0]}
          >
            {/* 沥青机动车道主面 */}
            <mesh position={[0, 0.02, 0]} receiveShadow>
              <boxGeometry args={[c.length, 0.14, c.totalWidth + 0.6]} />
              <meshStandardMaterial
                map={asphaltTex}
                color={c.roadType === 'tunnel' ? '#181c24' : '#2a303c'}
                roughness={isWet ? 0.22 : 0.84}
                metalness={isWet ? 0.38 : 0.08}
              />
            </mesh>

            {/* 双向道路中央双黄实线 & 中央窄幅隔离绿化带（≥6车道主干道） */}
            {isBidir && (
              <group position={[0, 0.1, 0]}>
                <mesh position={[0, 0, -0.18]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[usableLen, 0.14]} />
                  <meshBasicMaterial color="#facc15" />
                </mesh>
                <mesh position={[0, 0, 0.18]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[usableLen, 0.14]} />
                  <meshBasicMaterial color="#facc15" />
                </mesh>
                {fwdLanes >= 3 && (
                  <mesh position={[0, 0.16, 0]}>
                    <boxGeometry args={[usableLen - 8, 0.32, 0.55]} />
                    <meshStandardMaterial color="#15803d" roughness={0.85} />
                  </mesh>
                )}
              </group>
            )}

            {/* 白色虚线同向车道分隔线 */}
            {[
              ...Array.from({ length: Math.max(0, fwdLanes - 1) }).map((_, i) => (i + 1) * LANE_W),
              ...Array.from({ length: Math.max(0, bwdLanes - 1) }).map((_, i) => -(i + 1) * LANE_W),
            ].map((latZ, lIdx) => {
              const dashCount = Math.max(2, Math.floor(usableLen / 9));
              return (
                <group key={lIdx} position={[0, 0.1, isBidir ? latZ : latZ - c.totalWidth * 0.5]}>
                  {Array.from({ length: dashCount }).map((__, dIdx) => {
                    const dx = -usableLen * 0.5 + 4.5 + dIdx * (usableLen / dashCount);
                    return (
                      <mesh key={dIdx} position={[dx, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                        <planeGeometry args={[3.6, 0.13]} />
                        <meshBasicMaterial color="#e2e8f0" />
                      </mesh>
                    );
                  })}
                </group>
              );
            })}

            {/* 进出口停止线 + 地面转向导向箭头 */}
            {c.forward && c.v.has_signal && (
              <group position={[c.length * 0.5 - STOP_MARGIN, 0.105, 0]}>
                <mesh position={[0, 0, fwdLanes * LANE_W * 0.5]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[0.48, fwdLanes * LANE_W - 0.3]} />
                  <meshBasicMaterial color="#f8fafc" />
                </mesh>
                {Array.from({ length: fwdLanes }).map((_, ln) => {
                  const arrowTex =
                    ln === 0 && fwdLanes > 1
                      ? arrowLeft
                      : ln === fwdLanes - 1 && fwdLanes >= 3
                        ? arrowRight
                        : arrowStraight;
                  return (
                    <mesh
                      key={ln}
                      position={[-4.5, 0.005, (0.5 + ln) * LANE_W]}
                      rotation={[-Math.PI / 2, 0, -Math.PI / 2]}
                    >
                      <planeGeometry args={[2.1, 4.4]} />
                      <meshBasicMaterial map={arrowTex} transparent depthWrite={false} />
                    </mesh>
                  );
                })}
              </group>
            )}

            {c.backward && c.u.has_signal && (
              <group position={[-c.length * 0.5 + STOP_MARGIN, 0.105, 0]}>
                <mesh position={[0, 0, -bwdLanes * LANE_W * 0.5]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[0.48, bwdLanes * LANE_W - 0.3]} />
                  <meshBasicMaterial color="#f8fafc" />
                </mesh>
                {Array.from({ length: bwdLanes }).map((_, ln) => {
                  const arrowTex =
                    ln === 0 && bwdLanes > 1
                      ? arrowLeft
                      : ln === bwdLanes - 1 && bwdLanes >= 3
                        ? arrowRight
                        : arrowStraight;
                  return (
                    <mesh
                      key={ln}
                      position={[4.5, 0.005, -(0.5 + ln) * LANE_W]}
                      rotation={[-Math.PI / 2, 0, Math.PI / 2]}
                    >
                      <planeGeometry args={[2.1, 4.4]} />
                      <meshBasicMaterial map={arrowTex} transparent depthWrite={false} />
                    </mesh>
                  );
                })}
              </group>
            )}

            {/* 两侧抬高人行道、路缘护栏、行道树、路灯与公交港湾站台 */}
            {sampleEdge.has_sidewalk &&
              [-1, 1].map((side) => {
                const swZ = side * (c.totalWidth * 0.5 + 1.85);
                const treeCount = Math.max(2, Math.floor(usableLen / 26));
                return (
                  <group key={side}>
                    <mesh position={[0, 0.16, swZ]} receiveShadow>
                      <boxGeometry args={[usableLen, 0.24, 3.1]} />
                      <meshStandardMaterial color="#475569" roughness={0.82} />
                    </mesh>
                    {/* 机非隔离护栏 */}
                    <mesh position={[0, 0.45, side * (c.totalWidth * 0.5 + 0.35)]}>
                      <boxGeometry args={[usableLen - 6, 0.45, 0.12]} />
                      <meshStandardMaterial color="#94a3b8" metalness={0.6} roughness={0.35} />
                    </mesh>

                    {Array.from({ length: treeCount }).map((_, ti) => {
                      const tx = -usableLen * 0.5 + 12 + ti * (usableLen / treeCount);
                      return (
                        <group key={ti} position={[tx, 0.25, swZ + side * 0.4]}>
                          {/* 行道树 */}
                          <mesh position={[0, 1.0, 0]}>
                            <cylinderGeometry args={[0.16, 0.22, 2.0, 6]} />
                            <meshStandardMaterial color="#5c4033" />
                          </mesh>
                          <mesh position={[0, 2.5, 0]} castShadow>
                            <sphereGeometry args={[1.15, 8, 8]} />
                            <meshStandardMaterial color="#16a34a" roughness={0.85} />
                          </mesh>
                          {/* 间隔布置现代路灯 */}
                          {ti % 2 === 0 && (
                            <group position={[5.5, 0, -side * 0.7]}>
                              <mesh position={[0, 2.9, 0]}>
                                <cylinderGeometry args={[0.09, 0.13, 5.8, 6]} />
                                <meshStandardMaterial color="#64748b" metalness={0.7} />
                              </mesh>
                              <mesh position={[0, 5.75, -side * 0.8]}>
                                <boxGeometry args={[0.25, 0.14, 1.7]} />
                                <meshStandardMaterial color="#64748b" metalness={0.7} />
                              </mesh>
                              <mesh
                                position={[0, 5.65, -side * 1.45]}
                                material={streetLampMatRef.current ?? undefined}
                              >
                                <boxGeometry args={[0.38, 0.12, 0.52]} />
                              </mesh>
                            </group>
                          )}
                        </group>
                      );
                    })}

                    {/* 公交站台候车亭 */}
                    {sampleEdge.has_bus_stop && side === 1 && (
                      <group position={[0, 0.28, swZ + 0.3]}>
                        <mesh position={[0, 1.35, 0.5]}>
                          <boxGeometry args={[6.8, 2.5, 0.14]} />
                          <meshStandardMaterial color="#38bdf8" transparent opacity={0.45} />
                        </mesh>
                        <mesh position={[0, 2.65, 0]}>
                          <boxGeometry args={[7.4, 0.18, 1.8]} />
                          <meshStandardMaterial color="#1e293b" metalness={0.6} />
                        </mesh>
                      </group>
                    )}
                  </group>
                );
              })}

            {/* 蓝底门架交通指路与限速标志牌（主干道代表性设置） */}
            {fwdLanes >= 3 && usableLen > 60 && (
              <group position={[-8, 0, 0]}>
                <mesh position={[0, 3.4, c.totalWidth * 0.5 + 0.9]}>
                  <cylinderGeometry args={[0.18, 0.22, 6.8, 8]} />
                  <meshStandardMaterial color="#94a3b8" metalness={0.7} />
                </mesh>
                <mesh position={[0, 6.2, c.totalWidth * 0.22]}>
                  <boxGeometry args={[0.2, 0.2, c.totalWidth * 0.6]} />
                  <meshStandardMaterial color="#94a3b8" metalness={0.7} />
                </mesh>
                <mesh position={[-0.14, 6.1, c.totalWidth * 0.22]} rotation={[0, -Math.PI / 2, 0]}>
                  <planeGeometry args={[5.4, 1.7]} />
                  <meshStandardMaterial
                    map={getRoadSignTexture(sampleEdge.name || '世纪大道', sampleEdge.speed_limit * 3.6)}
                    roughness={0.35}
                  />
                </mesh>
              </group>
            )}

            {/* 跨河斜拉大桥专属 H 型桥塔与扇形钢索 */}
            {c.roadType === 'bridge' && (
              <group>
                {[-c.totalWidth * 0.5 - 1.1, c.totalWidth * 0.5 + 1.1].map((bz, bi) => (
                  <group key={bi}>
                    <mesh position={[0, 11, bz]} castShadow>
                      <boxGeometry args={[2.2, 24, 1.8]} />
                      <meshStandardMaterial color="#e2e8f0" roughness={0.4} />
                    </mesh>
                    {[-22, -12, 12, 22].map((anchorX, ci) => {
                      const cableLen = Math.hypot(anchorX, 18);
                      const tilt = Math.atan2(anchorX, 18);
                      return (
                        <mesh
                          key={ci}
                          position={[anchorX * 0.5, 9.5, bz]}
                          rotation={[0, 0, -tilt]}
                        >
                          <cylinderGeometry args={[0.07, 0.07, cableLen, 6]} />
                          <meshStandardMaterial color="#cbd5e1" metalness={0.8} />
                        </mesh>
                      );
                    })}
                  </group>
                ))}
              </group>
            )}

            {/* 高架快速路混凝土 T 型桥墩与防撞声屏障 */}
            {c.roadType === 'elevated' && (
              <group>
                {[-1, 1].map((sd) => (
                  <mesh key={sd} position={[0, 0.65, sd * (c.totalWidth * 0.5 + 0.35)]}>
                    <boxGeometry args={[c.length, 1.1, 0.25]} />
                    <meshStandardMaterial color="#64748b" metalness={0.4} />
                  </mesh>
                ))}
                {Array.from({ length: Math.max(2, Math.floor(c.length / 45)) }).map((_, pi) => {
                  const px = -c.length * 0.4 + pi * (c.length * 0.8 / Math.max(1, Math.floor(c.length / 45) - 1));
                  return (
                    <mesh key={pi} position={[px, -c.cy * 0.5 - 0.2, 0]} castShadow>
                      <boxGeometry args={[2.6, Math.max(2, c.cy), c.totalWidth * 0.55]} />
                      <meshStandardMaterial color="#475569" roughness={0.75} />
                    </mesh>
                  );
                })}
              </group>
            )}

            {/* 下穿城市隧道混凝土挡墙与照明顶棚 */}
            {c.roadType === 'tunnel' && (
              <group>
                <mesh position={[0, 2.4, -c.totalWidth * 0.5 - 0.4]}>
                  <boxGeometry args={[c.length * 0.72, 4.8, 0.6]} />
                  <meshStandardMaterial color="#334155" roughness={0.8} />
                </mesh>
                <mesh position={[0, 2.4, c.totalWidth * 0.5 + 0.4]}>
                  <boxGeometry args={[c.length * 0.72, 4.8, 0.6]} />
                  <meshStandardMaterial color="#334155" roughness={0.8} />
                </mesh>
                <mesh position={[0, 4.7, 0]}>
                  <boxGeometry args={[c.length * 0.72, 0.55, c.totalWidth + 1.4]} />
                  <meshStandardMaterial color="#475569" roughness={0.7} />
                </mesh>
              </group>
            )}

            {/* 5 级交通热力图高亮叠加带 & 选中车辆规划路线青色流光带 */}
            {[c.forward, c.backward].map((ed, dirIdx) => {
              if (!ed) return null;
              const isRoute = highlightedEdges.has(ed.id);
              const heatInfo = edgeHeat?.[ed.id];
              if (!showHeatmap && !isRoute) return null;

              const zOffset = isBidir
                ? (dirIdx === 0 ? 1 : -1) * (ed.lanes * LANE_W * 0.5)
                : 0;
              const col = isRoute
                ? '#06b6d4'
                : HEAT_COLORS[Math.min(4, Math.max(0, heatInfo?.level ?? 0))];

              return (
                <mesh
                  key={ed.id}
                  position={[0, 0.14, zOffset]}
                  rotation={[-Math.PI / 2, 0, 0]}
                >
                  <planeGeometry args={[usableLen, ed.lanes * LANE_W - 0.4]} />
                  <meshBasicMaterial
                    color={col}
                    transparent
                    opacity={isRoute ? 0.58 : 0.48}
                    depthWrite={false}
                  />
                </mesh>
              );
            })}
          </group>
        );
      })}

      {/* 2. 交叉口铺装广场、四向斑马线与可交互悬臂红绿灯 */}
      {cityMap.nodes.map((node) => (
        <IntersectionJunction3D
          key={node.id}
          node={node}
          isSelected={selectedNodeId === node.id}
          isWet={isWet}
          onSelect={() => selectNode(node.id)}
          onDoubleClickSignal={() => {
            selectNode(node.id);
            openTimingModal(node.id);
          }}
        />
      ))}

      {/* 3. 突发事件现场立体警示锥与脉冲光环 */}
      {activeEvents.map((ev) => (
        <group key={ev.event_id} position={[ev.x, 0.3, ev.z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[3.5, 4.6, 24]} />
            <meshBasicMaterial color="#f97316" transparent opacity={0.85} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 1.4, 0]}>
            <coneGeometry args={[0.95, 2.4, 12]} />
            <meshStandardMaterial color="#ef4444" emissive="#f97316" emissiveIntensity={1.2} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function IntersectionJunction3D({
  node,
  isSelected,
  isWet,
  onSelect,
  onDoubleClickSignal,
}: {
  node: IntersectionNode;
  isSelected: boolean;
  isWet: boolean;
  onSelect: () => void;
  onDoubleClickSignal: () => void;
}) {
  // 四个方向悬臂信号灯灯珠材质引用：[东, 西, 南, 北] × [红, 黄, 绿]
  const lampRefs = useRef<Record<string, THREE.MeshStandardMaterial | null>>({});

  useFrame(() => {
    if (!node.has_signal) return;
    const sig = motionBuffer.signals[node.id];
    const lights = sig?.lights;

    for (const dir of ['E', 'W', 'N', 'S']) {
      const state = lights ? lights[`${dir}_S`] : 'R';
      const rMat = lampRefs.current[`${dir}_R`];
      const yMat = lampRefs.current[`${dir}_Y`];
      const gMat = lampRefs.current[`${dir}_G`];
      if (rMat) rMat.emissiveIntensity = state === 'R' ? 2.6 : 0.08;
      if (yMat) yMat.emissiveIntensity = state === 'Y' ? 2.6 : 0.08;
      if (gMat) gMat.emissiveIntensity = state === 'G' ? 2.6 : 0.08;
    }
  });

  if (node.node_type === 'spawn') return null;

  const boxSize = node.has_signal ? 23.5 : 16.0;

  return (
    <group position={[node.x, node.y, node.z]}>
      {/* 交叉口中心沥青广场 */}
      <mesh
        position={[0, 0.03, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (node.has_signal) onDoubleClickSignal();
        }}
      >
        <boxGeometry args={[boxSize, 0.15, boxSize]} />
        <meshStandardMaterial
          color="#262c38"
          roughness={isWet ? 0.24 : 0.85}
          metalness={isWet ? 0.35 : 0.08}
        />
      </mesh>

      {/* 环形交叉口中央绿化岛 */}
      {node.node_type === 'roundabout' && (
        <mesh position={[0, 0.35, 0]}>
          <cylinderGeometry args={[5.5, 6.0, 0.55, 24]} />
          <meshStandardMaterial color="#15803d" roughness={0.85} />
        </mesh>
      )}

      {/* 选中路口青蓝色指示光圈 */}
      {isSelected && (
        <mesh position={[0, 0.16, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[12.2, 13.4, 36]} />
          <meshBasicMaterial color="#06b6d4" side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* 四向白色斑马线 + 四向悬臂式交通信号灯 */}
      {node.has_signal && (
        <>
          {/* 斑马线白条纹 */}
          {[-10.6, 10.6].map((offset, oi) => (
            <group key={`cw_${oi}`}>
              {Array.from({ length: 7 }).map((_, si) => {
                const pos = -7.2 + si * 2.4;
                return (
                  <group key={si}>
                    <mesh position={[offset, 0.115, pos]} rotation={[-Math.PI / 2, 0, 0]}>
                      <planeGeometry args={[2.6, 0.72]} />
                      <meshBasicMaterial color="#e2e8f0" />
                    </mesh>
                    <mesh position={[pos, 0.115, offset]} rotation={[-Math.PI / 2, 0, 0]}>
                      <planeGeometry args={[0.72, 2.6]} />
                      <meshBasicMaterial color="#e2e8f0" />
                    </mesh>
                  </group>
                );
              })}
            </group>
          ))}

          {/* 四角L型悬臂红绿灯立杆（点击立杆或灯箱立即打开专业信号配时控制面板） */}
          {(
            [
              { dir: 'W', px: -11.5, pz: 11.5, rotY: Math.PI / 2 },
              { dir: 'E', px: 11.5, pz: -11.5, rotY: -Math.PI / 2 },
              { dir: 'N', px: -11.5, pz: -11.5, rotY: 0 },
              { dir: 'S', px: 11.5, pz: 11.5, rotY: Math.PI },
            ] as const
          ).map((cfg) => (
            <group
              key={cfg.dir}
              position={[cfg.px, 0, cfg.pz]}
              rotation={[0, cfg.rotY, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
                onDoubleClickSignal();
              }}
            >
              {/* 竖向镀锌钢立柱 */}
              <mesh position={[0, 3.1, 0]}>
                <cylinderGeometry args={[0.16, 0.2, 6.2, 8]} />
                <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.3} />
              </mesh>
              {/* 横向悬臂横梁 */}
              <mesh position={[3.2, 5.85, 0]}>
                <boxGeometry args={[6.5, 0.18, 0.18]} />
                <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.3} />
              </mesh>
              {/* 黑色遮光信号灯箱 */}
              <mesh position={[4.6, 5.65, 0]}>
                <boxGeometry args={[2.3, 0.78, 0.45]} />
                <meshStandardMaterial color="#0f172a" roughness={0.5} />
              </mesh>
              {/* 红 / 黄 / 绿 三色高亮度自发光灯头 */}
              <mesh position={[3.9, 5.65, 0.24]}>
                <sphereGeometry args={[0.24, 10, 10]} />
                <meshStandardMaterial
                  ref={(el) => {
                    lampRefs.current[`${cfg.dir}_R`] = el;
                  }}
                  color="#ef4444"
                  emissive="#ef4444"
                  emissiveIntensity={0.2}
                />
              </mesh>
              <mesh position={[4.6, 5.65, 0.24]}>
                <sphereGeometry args={[0.24, 10, 10]} />
                <meshStandardMaterial
                  ref={(el) => {
                    lampRefs.current[`${cfg.dir}_Y`] = el;
                  }}
                  color="#facc15"
                  emissive="#facc15"
                  emissiveIntensity={0.2}
                />
              </mesh>
              <mesh position={[5.3, 5.65, 0.24]}>
                <sphereGeometry args={[0.24, 10, 10]} />
                <meshStandardMaterial
                  ref={(el) => {
                    lampRefs.current[`${cfg.dir}_G`] = el;
                  }}
                  color="#22c55e"
                  emissive="#22c55e"
                  emissiveIntensity={0.2}
                />
              </mesh>
            </group>
          ))}
        </>
      )}
    </group>
  );
}
