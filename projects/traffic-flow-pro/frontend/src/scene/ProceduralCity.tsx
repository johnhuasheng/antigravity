import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CityMap, CityZone, QualityPreset, WeatherKind } from '../types/simulation';
import { motionBuffer } from '../store/useSimStore';
import {
  getBuildingEmissiveTexture,
  getGlassFacadeTexture,
  getResidentialFacadeTexture,
} from '../utils/proceduralTextures';

interface Props {
  cityMap: CityMap;
  quality: QualityPreset;
  weather: WeatherKind;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * 现代化智慧城市 18 类功能区与地标建筑群渲染器。
 * 拒绝千篇一律的长方体：每个功能区拥有独特的多段式体量、玻璃幕墙/阳台纹理、屋顶直升机坪/空调冷却塔、
 * 医院红十字灯箱、火车站站台与高铁动车组、大学体育场跑道、露天停车场停放车辆及动态反光穿城河流。
 */
export function ProceduralCity({ cityMap, quality, weather }: Props) {
  const waterMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const nightMaterialsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  const castShadow = quality === 'high' || quality === 'ultra';

  const sharedMats = useMemo(() => {
    nightMaterialsRef.current = [];
    const regNight = (mat: THREE.MeshStandardMaterial) => {
      nightMaterialsRef.current.push(mat);
      return mat;
    };

    const cbdBlue = regNight(
      new THREE.MeshStandardMaterial({
        map: getGlassFacadeTexture('#173352', 2, 7),
        emissiveMap: getBuildingEmissiveTexture('office', 1),
        emissive: new THREE.Color('#fef08a'),
        emissiveIntensity: 0.12,
        roughness: 0.18,
        metalness: 0.72,
      })
    );

    const officeTeal = regNight(
      new THREE.MeshStandardMaterial({
        map: getGlassFacadeTexture('#164e63', 2, 5),
        emissiveMap: getBuildingEmissiveTexture('office', 3),
        emissive: new THREE.Color('#bae6fd'),
        emissiveIntensity: 0.12,
        roughness: 0.22,
        metalness: 0.65,
      })
    );

    const mallGlass = regNight(
      new THREE.MeshStandardMaterial({
        map: getGlassFacadeTexture('#334155', 3, 2),
        emissiveMap: getBuildingEmissiveTexture('mall', 5),
        emissive: new THREE.Color('#fde68a'),
        emissiveIntensity: 0.25,
        roughness: 0.25,
        metalness: 0.45,
      })
    );

    const resWarm = regNight(
      new THREE.MeshStandardMaterial({
        map: getResidentialFacadeTexture('#d6d3d1'),
        emissiveMap: getBuildingEmissiveTexture('residential', 2),
        emissive: new THREE.Color('#fdba74'),
        emissiveIntensity: 0.1,
        roughness: 0.68,
        metalness: 0.12,
      })
    );

    const resSlate = regNight(
      new THREE.MeshStandardMaterial({
        map: getResidentialFacadeTexture('#cbd5e1'),
        emissiveMap: getBuildingEmissiveTexture('residential', 6),
        emissive: new THREE.Color('#fde047'),
        emissiveIntensity: 0.1,
        roughness: 0.65,
        metalness: 0.15,
      })
    );

    return { cbdBlue, officeTeal, mallGlass, resWarm, resSlate };
  }, []);

  useFrame(({ clock }) => {
    const h = motionBuffer.timeOfDay % 24;
    const isNight = h >= 18.0 || h <= 6.4;
    const duskGlow = h >= 17.0 && h < 18.0 ? h - 17.0 : h > 6.4 && h <= 7.2 ? 7.2 - h : 0;
    const targetEmissive = isNight ? 0.76 : Math.max(0.06, duskGlow * 0.68);

    for (const mat of nightMaterialsRef.current) {
      mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, targetEmissive, 0.08);
    }

    if (waterMatRef.current) {
      const t = clock.getElapsedTime();
      waterMatRef.current.roughness =
        0.12 + 0.05 * Math.sin(t * 1.4) + (motionBuffer.weather === 'rainy' ? 0.08 : 0);
    }
  });

  const [minX, maxX, minZ, maxZ] = cityMap.bounds;
  const groundW = maxX - minX + 360;
  const groundD = maxZ - minZ + 360;

  return (
    <group name="ProceduralModernCity">
      {/* 城市大地基底（雨天增强镜面湿滑反射） */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.18, 0]}
        receiveShadow
      >
        <planeGeometry args={[groundW, groundD]} />
        <meshStandardMaterial
          color={weather === 'rainy' ? '#17202b' : '#1e2631'}
          roughness={weather === 'rainy' ? 0.35 : 0.92}
          metalness={weather === 'rainy' ? 0.25 : 0.05}
        />
      </mesh>

      {/* 穿城生态景观河流 + 护岸石栏 + 动态水面反射 */}
      {cityMap.river_z != null && (
        <group position={[0, -0.05, cityMap.river_z]}>
          {/* 河道水面 */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.22, 0]} receiveShadow>
            <planeGeometry args={[groundW * 0.92, 24]} />
            <meshStandardMaterial
              ref={waterMatRef}
              color="#0e4a67"
              roughness={0.14}
              metalness={0.78}
            />
          </mesh>
          {/* 南北两侧亲水石质驳岸与绿化步道 */}
          {[-12.6, 12.6].map((oz, idx) => (
            <group key={idx} position={[0, 0.2, oz]}>
              <mesh receiveShadow>
                <boxGeometry args={[groundW * 0.9, 0.75, 1.4]} />
                <meshStandardMaterial color="#64748b" roughness={0.75} />
              </mesh>
              <mesh position={[0, 0.45, oz > 0 ? 2.2 : -2.2]} receiveShadow>
                <boxGeometry args={[groundW * 0.9, 0.16, 3.2]} />
                <meshStandardMaterial color="#166534" roughness={0.88} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* 渲染每一个功能区街区建筑群 */}
      {cityMap.zones.map((zone) => (
        <ZoneBlock
          key={zone.id}
          zone={zone}
          mats={sharedMats}
          castShadow={castShadow}
        />
      ))}
    </group>
  );
}

function RooftopEquipment({ w, d, y }: { w: number; d: number; y: number }) {
  return (
    <group position={[0, y, 0]}>
      {/* 屋顶设备机房与空调冷却塔 */}
      <mesh position={[-w * 0.18, 1.1, -d * 0.15]} castShadow>
        <boxGeometry args={[Math.min(4.5, w * 0.28), 2.2, Math.min(4.0, d * 0.25)]} />
        <meshStandardMaterial color="#475569" roughness={0.6} />
      </mesh>
      <mesh position={[w * 0.2, 0.75, d * 0.15]}>
        <cylinderGeometry args={[1.0, 1.0, 1.5, 12]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* 航空红色障碍警示灯 */}
      <mesh position={[0, 2.5, 0]}>
        <sphereGeometry args={[0.28, 8, 8]} />
        <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={1.8} />
      </mesh>
    </group>
  );
}

function TreeCluster({ x, z, scale = 1 }: { x: number; z: number; scale?: number }) {
  return (
    <group position={[x, 0, z]} scale={scale}>
      <mesh position={[0, 1.1, 0]}>
        <cylinderGeometry args={[0.22, 0.32, 2.2, 7]} />
        <meshStandardMaterial color="#5c4033" roughness={0.9} />
      </mesh>
      <mesh position={[0, 3.0, 0]} castShadow>
        <dodecahedronGeometry args={[1.55, 1]} />
        <meshStandardMaterial color="#15803d" roughness={0.82} />
      </mesh>
    </group>
  );
}

function ZoneBlock({
  zone,
  mats,
  castShadow,
}: {
  zone: CityZone;
  mats: Record<string, THREE.MeshStandardMaterial>;
  castShadow: boolean;
}) {
  if (
    zone.zone_type === 'river' ||
    zone.zone_type === 'bridge' ||
    zone.zone_type === 'expressway' ||
    zone.zone_type === 'elevated' ||
    zone.zone_type === 'tunnel'
  ) {
    return null;
  }

  const rand = seededRand(zone.seed);
  const w = zone.width;
  const d = zone.depth;
  const hs = zone.height_scale || 1.0;

  return (
    <group position={[zone.x, 0, zone.z]} rotation={[0, zone.rotation, 0]}>
      {/* 街区广场铺装底座 */}
      <mesh position={[0, 0.06, 0]} receiveShadow>
        <boxGeometry args={[w, 0.14, d]} />
        <meshStandardMaterial
          color={zone.zone_type === 'park' ? '#14532d' : '#334155'}
          roughness={0.86}
        />
      </mesh>

      {/* 1. 城市商业中心 CBD：退台式超高层玻璃幕墙地标塔楼 + 裙楼 + 屋顶直升机停机坪 */}
      {zone.zone_type === 'cbd' && (
        <group>
          <mesh position={[0, 4.5, 0]} material={mats.mallGlass} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.78, 9, d * 0.78]} />
          </mesh>
          <mesh position={[-w * 0.12, 32 * hs, -d * 0.08]} material={mats.cbdBlue} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.42, 56 * hs, d * 0.42]} />
          </mesh>
          <mesh position={[-w * 0.12, 66 * hs, -d * 0.08]} material={mats.cbdBlue} castShadow={castShadow}>
            <boxGeometry args={[w * 0.31, 16 * hs, d * 0.31]} />
          </mesh>
          {/* 塔冠金属尖顶与直升机坪圆环 */}
          <mesh position={[-w * 0.12, 74.3 * hs, -d * 0.08]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.8, 3.5, 24]} />
            <meshStandardMaterial color="#facc15" emissive="#eab308" emissiveIntensity={0.5} />
          </mesh>
          <mesh position={[w * 0.22, 23 * hs, d * 0.18]} material={mats.officeTeal} castShadow={castShadow}>
            <boxGeometry args={[w * 0.32, 38 * hs, d * 0.34]} />
          </mesh>
          <RooftopEquipment w={w * 0.3} d={d * 0.3} y={74.1 * hs} />
        </group>
      )}

      {/* 2. 高层写字楼：双子现代幕墙塔楼 + 空中连廊 */}
      {zone.zone_type === 'office_tower' && (
        <group>
          <mesh position={[-w * 0.2, 24 * hs, 0]} material={mats.officeTeal} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.34, 48 * hs, d * 0.56]} />
          </mesh>
          <mesh position={[w * 0.2, 19 * hs, 0]} material={mats.cbdBlue} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.34, 38 * hs, d * 0.52]} />
          </mesh>
          {/* 空中玻璃连廊 */}
          <mesh position={[0, 26 * hs, 0]} castShadow={castShadow}>
            <boxGeometry args={[w * 0.22, 3.8, d * 0.22]} />
            <meshStandardMaterial color="#38bdf8" metalness={0.8} roughness={0.15} />
          </mesh>
          <RooftopEquipment w={w * 0.3} d={d * 0.4} y={48 * hs} />
          <TreeCluster x={-w * 0.38} z={d * 0.36} scale={0.9} />
          <TreeCluster x={w * 0.38} z={-d * 0.36} scale={0.9} />
        </group>
      )}

      {/* 3. 大型购物中心：多翼商业综合体 + 采光玻璃穹顶 + 霓虹灯带 */}
      {zone.zone_type === 'mall' && (
        <group>
          <mesh position={[0, 7.5, 0]} material={mats.mallGlass} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.84, 15, d * 0.76]} />
          </mesh>
          <mesh position={[0, 15.2, 0]}>
            <sphereGeometry args={[Math.min(w, d) * 0.22, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#7dd3fc" transparent opacity={0.72} metalness={0.6} roughness={0.12} />
          </mesh>
          <mesh position={[0, 14.8, d * 0.385]}>
            <boxGeometry args={[w * 0.65, 0.7, 0.35]} />
            <meshStandardMaterial color="#f97316" emissive="#f97316" emissiveIntensity={1.4} />
          </mesh>
        </group>
      )}

      {/* 4. 居民小区：错落围合式高层住宅楼群 + 中心花园草坪 */}
      {zone.zone_type === 'residential' && (
        <group>
          <mesh position={[0, 0.16, 0]} receiveShadow>
            <boxGeometry args={[w * 0.55, 0.12, d * 0.55]} />
            <meshStandardMaterial color="#166534" roughness={0.9} />
          </mesh>
          {[
            [-w * 0.25, -d * 0.24, 28 + (zone.seed % 9)],
            [w * 0.25, -d * 0.24, 24 + ((zone.seed * 3) % 10)],
            [-w * 0.25, d * 0.24, 26 + ((zone.seed * 7) % 8)],
            [w * 0.25, d * 0.24, 31],
          ].map(([bx, bz, bh], i) => (
            <group key={i} position={[bx, 0, bz]}>
              <mesh
                position={[0, bh / 2, 0]}
                material={i % 2 === 0 ? mats.resWarm : mats.resSlate}
                castShadow={castShadow}
                receiveShadow
              >
                <boxGeometry args={[w * 0.3, bh, d * 0.24]} />
              </mesh>
              <mesh position={[0, bh + 0.7, 0]}>
                <boxGeometry args={[w * 0.31, 1.4, d * 0.25]} />
                <meshStandardMaterial color="#475569" roughness={0.7} />
              </mesh>
            </group>
          ))}
          <TreeCluster x={0} z={0} scale={1.05} />
        </group>
      )}

      {/* 5. 工业园区：锯齿采光顶厂房 + 原料储罐群 + 红白警示高耸烟囱 */}
      {zone.zone_type === 'industrial' && (
        <group>
          <mesh position={[-w * 0.14, 5.5, 0]} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.54, 11, d * 0.72]} />
            <meshStandardMaterial color="#475569" roughness={0.62} metalness={0.35} />
          </mesh>
          <mesh position={[-w * 0.14, 11.4, 0]}>
            <boxGeometry args={[w * 0.56, 0.9, d * 0.74]} />
            <meshStandardMaterial color="#0284c7" roughness={0.5} />
          </mesh>
          {/* 工业储罐 */}
          {[-d * 0.2, d * 0.08].map((sz, idx) => (
            <mesh key={idx} position={[w * 0.26, 5.0, sz]} castShadow={castShadow}>
              <cylinderGeometry args={[4.2, 4.2, 10, 16]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.55} roughness={0.35} />
            </mesh>
          ))}
          {/* 高耸烟囱 */}
          <mesh position={[w * 0.28, 14, d * 0.28]} castShadow={castShadow}>
            <cylinderGeometry args={[1.2, 2.0, 28, 14]} />
            <meshStandardMaterial color="#94a3b8" roughness={0.7} />
          </mesh>
          <mesh position={[w * 0.28, 25.5, d * 0.28]}>
            <cylinderGeometry args={[1.32, 1.42, 3.2, 14]} />
            <meshStandardMaterial color="#dc2626" emissive="#dc2626" emissiveIntensity={0.4} />
          </mesh>
        </group>
      )}

      {/* 6. 大学校园 & 7. 中小学：主教学楼/钟楼 + 塑胶田径运动场 */}
      {(zone.zone_type === 'university' || zone.zone_type === 'school') && (
        <group>
          <mesh position={[-w * 0.18, 9, -d * 0.16]} material={mats.resWarm} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.48, 18, d * 0.42]} />
          </mesh>
          {zone.zone_type === 'university' && (
            <mesh position={[-w * 0.18, 22, -d * 0.16]} castShadow={castShadow}>
              <boxGeometry args={[7.5, 10, 7.5]} />
              <meshStandardMaterial color="#b45309" roughness={0.65} />
            </mesh>
          )}
          {/* 红绿标准运动操场 */}
          <mesh position={[w * 0.18, 0.18, d * 0.18]} receiveShadow>
            <boxGeometry args={[w * 0.46, 0.12, d * 0.46]} />
            <meshStandardMaterial color="#b91c1c" roughness={0.85} />
          </mesh>
          <mesh position={[w * 0.18, 0.26, d * 0.18]} receiveShadow>
            <boxGeometry args={[w * 0.3, 0.1, d * 0.32]} />
            <meshStandardMaterial color="#15803d" roughness={0.85} />
          </mesh>
          <TreeCluster x={-w * 0.35} z={d * 0.3} scale={0.95} />
        </group>
      )}

      {/* 8. 三甲医院：洁白医疗大楼 + 屋顶醒目发光红十字标志 */}
      {zone.zone_type === 'hospital' && (
        <group>
          <mesh position={[0, 15, 0]} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.68, 30, d * 0.56]} />
            <meshStandardMaterial color="#f1f5f9" roughness={0.42} />
          </mesh>
          <mesh position={[0, 4.5, d * 0.32]} castShadow={castShadow}>
            <boxGeometry args={[w * 0.42, 9, d * 0.22]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.5} />
          </mesh>
          {/* 发光红十字 */}
          <group position={[0, 31.8, d * 0.26]}>
            <mesh>
              <boxGeometry args={[5.4, 1.6, 0.8]} />
              <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={1.6} />
            </mesh>
            <mesh>
              <boxGeometry args={[1.6, 5.4, 0.8]} />
              <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={1.6} />
            </mesh>
          </group>
        </group>
      )}

      {/* 9. 消防站：三车位红色卷帘门车库 + 消防训练塔 */}
      {zone.zone_type === 'fire_station' && (
        <group>
          <mesh position={[-w * 0.1, 5.5, 0]} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.62, 11, d * 0.56]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.6} />
          </mesh>
          {[-w * 0.26, -w * 0.1, w * 0.06].map((gx, idx) => (
            <mesh key={idx} position={[gx, 3.2, d * 0.285]}>
              <boxGeometry args={[w * 0.12, 5.8, 0.3]} />
              <meshStandardMaterial color="#dc2626" roughness={0.45} />
            </mesh>
          ))}
          <mesh position={[w * 0.28, 11, -d * 0.14]} castShadow={castShadow}>
            <boxGeometry args={[6.5, 22, 6.5]} />
            <meshStandardMaterial color="#991b1b" roughness={0.65} />
          </mesh>
        </group>
      )}

      {/* 10. 火车站 / 高铁枢纽：流线型大跨度候车穹顶 + 轨道 + 停靠白色复兴/和谐号高铁动车组 */}
      {zone.zone_type === 'train_station' && (
        <group>
          <mesh position={[0, 8.5, -d * 0.1]} material={mats.mallGlass} castShadow={castShadow} receiveShadow>
            <boxGeometry args={[w * 0.84, 17, d * 0.44]} />
          </mesh>
          <mesh position={[0, 17.5, -d * 0.1]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[6.5, 6.5, w * 0.88, 16, 1, false, 0, Math.PI]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.28} />
          </mesh>
          {/* 站台铁轨与停靠动车组列车 */}
          <mesh position={[0, 0.3, d * 0.27]} receiveShadow>
            <boxGeometry args={[w * 0.92, 0.35, 7.5]} />
            <meshStandardMaterial color="#475569" roughness={0.85} />
          </mesh>
          <mesh position={[0, 2.1, d * 0.27]} castShadow={castShadow}>
            <boxGeometry args={[w * 0.76, 3.3, 3.1]} />
            <meshStandardMaterial color="#f8fafc" metalness={0.35} roughness={0.22} />
          </mesh>
          <mesh position={[0, 2.35, d * 0.27]}>
            <boxGeometry args={[w * 0.77, 0.65, 3.16]} />
            <meshStandardMaterial color="#2563eb" emissive="#1d4ed8" emissiveIntensity={0.3} />
          </mesh>
        </group>
      )}

      {/* 11. 公交总站 & 12. 社会停车场：划线车位 + 光伏车棚 + 随机停放的多彩静态车辆 */}
      {(zone.zone_type === 'parking' || zone.zone_type === 'bus_hub') && (
        <group>
          <mesh position={[0, 0.18, 0]} receiveShadow>
            <boxGeometry args={[w * 0.88, 0.1, d * 0.88]} />
            <meshStandardMaterial color="#1e293b" roughness={0.85} />
          </mesh>
          {/* 光伏遮阳顶棚 */}
          <mesh position={[0, 3.6, -d * 0.18]} castShadow={castShadow}>
            <boxGeometry args={[w * 0.74, 0.28, d * 0.34]} />
            <meshStandardMaterial color="#1e3a8a" metalness={0.7} roughness={0.25} />
          </mesh>
          {/* 停放车辆 */}
          {Array.from({ length: 8 }).map((_, idx) => {
            const px = -w * 0.3 + (idx % 4) * (w * 0.2);
            const pz = idx < 4 ? -d * 0.18 : d * 0.2;
            const isBus = zone.zone_type === 'bus_hub' && idx < 4;
            const carColors = ['#e2e8f0', '#3b82f6', '#ef4444', '#10b981', '#eab308', '#64748b'];
            const col = carColors[(idx + zone.seed) % carColors.length];
            return (
              <mesh key={idx} position={[px, isBus ? 1.5 : 0.8, pz]} castShadow={castShadow}>
                <boxGeometry args={[isBus ? 2.5 : 1.9, isBus ? 2.8 : 1.4, isBus ? 9.5 : 4.5]} />
                <meshStandardMaterial color={col} roughness={0.35} metalness={0.4} />
              </mesh>
            );
          })}
        </group>
      )}

      {/* 13. 城市中央生态公园：景观水池喷泉、环园步道与繁茂树林 */}
      {zone.zone_type === 'park' && (
        <group>
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[Math.min(w, d) * 0.18, Math.min(w, d) * 0.2, 0.35, 24]} />
            <meshStandardMaterial color="#0284c7" roughness={0.14} metalness={0.7} />
          </mesh>
          {Array.from({ length: 9 }).map((_, idx) => {
            const angle = (idx / 9) * Math.PI * 2;
            const rad = Math.min(w, d) * (0.28 + 0.12 * rand());
            return (
              <TreeCluster
                key={idx}
                x={Math.cos(angle) * rad}
                z={Math.sin(angle) * rad}
                scale={0.85 + 0.4 * rand()}
              />
            );
          })}
        </group>
      )}
    </group>
  );
}
