import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { motionBuffer, shortestAngleLerp, useSimStore } from '../store/useSimStore';
import type { VehicleDetail, VehicleKind } from '../types/simulation';
import { apiGet } from '../utils/api';
import { getHeadlightBeamTexture } from '../utils/proceduralTextures';

const MAX_VEH = 600;

interface KindProfile {
  len: number;
  wid: number;
  chassisH: number;
  cabinLen: number;
  cabinWid: number;
  cabinH: number;
  cabinOffsetX: number;
  wheelR: number;
  wheelW: number;
  twoWheeler?: boolean;
  topAccessory?: 'taxi' | 'strobe_amb' | 'fire_ladder' | 'truck_box' | 'ev_trim' | 'rider';
}

const PROFILES: Record<VehicleKind, KindProfile> = {
  sedan: { len: 4.55, wid: 1.84, chassisH: 0.58, cabinLen: 2.35, cabinWid: 1.56, cabinH: 0.56, cabinOffsetX: -0.15, wheelR: 0.33, wheelW: 0.24 },
  suv: { len: 4.88, wid: 1.96, chassisH: 0.68, cabinLen: 3.15, cabinWid: 1.72, cabinH: 0.68, cabinOffsetX: -0.22, wheelR: 0.38, wheelW: 0.26 },
  ev: { len: 4.72, wid: 1.9, chassisH: 0.56, cabinLen: 2.65, cabinWid: 1.62, cabinH: 0.54, cabinOffsetX: -0.05, wheelR: 0.34, wheelW: 0.24, topAccessory: 'ev_trim' },
  taxi: { len: 4.6, wid: 1.84, chassisH: 0.58, cabinLen: 2.38, cabinWid: 1.56, cabinH: 0.56, cabinOffsetX: -0.14, wheelR: 0.33, wheelW: 0.24, topAccessory: 'taxi' },
  bus: { len: 11.2, wid: 2.52, chassisH: 1.25, cabinLen: 10.9, cabinWid: 2.46, cabinH: 1.45, cabinOffsetX: 0, wheelR: 0.48, wheelW: 0.32 },
  heavy_truck: { len: 11.8, wid: 2.54, chassisH: 0.95, cabinLen: 2.5, cabinWid: 2.42, cabinH: 1.75, cabinOffsetX: 4.2, wheelR: 0.5, wheelW: 0.34, topAccessory: 'truck_box' },
  light_truck: { len: 6.1, wid: 2.14, chassisH: 0.75, cabinLen: 1.85, cabinWid: 2.02, cabinH: 1.25, cabinOffsetX: 1.85, wheelR: 0.38, wheelW: 0.28, topAccessory: 'truck_box' },
  ambulance: { len: 5.75, wid: 2.1, chassisH: 0.85, cabinLen: 5.4, cabinWid: 2.02, cabinH: 1.32, cabinOffsetX: -0.1, wheelR: 0.37, wheelW: 0.26, topAccessory: 'strobe_amb' },
  fire_truck: { len: 9.6, wid: 2.48, chassisH: 1.05, cabinLen: 8.9, cabinWid: 2.38, cabinH: 1.48, cabinOffsetX: 0.1, wheelR: 0.47, wheelW: 0.32, topAccessory: 'fire_ladder' },
  motorcycle: { len: 2.1, wid: 0.62, chassisH: 0.48, cabinLen: 0.85, cabinWid: 0.48, cabinH: 0.35, cabinOffsetX: 0.1, wheelR: 0.29, wheelW: 0.16, twoWheeler: true, topAccessory: 'rider' },
  bicycle: { len: 1.75, wid: 0.38, chassisH: 0.38, cabinLen: 0.55, cabinWid: 0.32, cabinH: 0.28, cabinOffsetX: 0.05, wheelR: 0.31, wheelW: 0.09, twoWheeler: true, topAccessory: 'rider' },
};

/**
 * 供相机跟随与第一人称视角实时读取选中车辆最新插值坐标
 */
export const interpolatedSelectedVehiclePose = {
  active: false,
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  height: 1.6,
};

/**
 * GPU Instanced 多部件 11 车型高帧率车队渲染器（总计仅 8 次 Draw Call 即可渲染数百辆带独立旋转/转向车轮、
 * 透明车窗、车顶出租车牌/云梯/集装箱/救护爆闪灯、前大灯、动态刹车灯与闪烁转向灯的精细汽车）。
 */
export function VehicleFleet({ castShadow }: { castShadow: boolean }) {
  const selectedVehicleId = useSimStore((s) => s.selectedVehicleId);
  const selectVehicle = useSimStore((s) => s.selectVehicle);

  const chassisRef = useRef<THREE.InstancedMesh>(null);
  const cabinRef = useRef<THREE.InstancedMesh>(null);
  const glassRef = useRef<THREE.InstancedMesh>(null);
  const topAccRef = useRef<THREE.InstancedMesh>(null);
  const wheelRef = useRef<THREE.InstancedMesh>(null);
  const headlightRef = useRef<THREE.InstancedMesh>(null);
  const taillightRef = useRef<THREE.InstancedMesh>(null);
  const blinkerRef = useRef<THREE.InstancedMesh>(null);
  const selRingRef = useRef<THREE.Mesh>(null);

  const indexToVehId = useRef<string[]>([]);

  // 预分配零 GC 复用数学对象
  const scratch = useMemo(
    () => ({
      mat: new THREE.Matrix4(),
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      quatSteer: new THREE.Quaternion(),
      quatSpin: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
      euler: new THREE.Euler(),
      color: new THREE.Color(),
      upAxis: new THREE.Vector3(0, 1, 0),
      axleAxis: new THREE.Vector3(0, 0, 1),
      zeroScale: new THREE.Vector3(0, 0, 0),
    }),
    []
  );

  // 轮胎圆柱几何体：默认沿 Z 轴作为旋转车轴（本地 +X 为车头前进方向，+Z 为车身右侧）
  const wheelGeom = useMemo(() => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 14);
    g.rotateX(Math.PI / 2);
    return g;
  }, []);

  const handlePick = async (instanceId: number | undefined) => {
    if (instanceId == null) return;
    const vid = indexToVehId.current[instanceId];
    if (!vid) return;
    selectVehicle(vid, null);
    try {
      const detail = await apiGet<VehicleDetail>(`/api/vehicles/${vid}`);
      selectVehicle(vid, detail);
    } catch {
      // 车辆刚驶出终点时忽略
    }
  };

  useFrame(({ clock }) => {
    const chassis = chassisRef.current;
    const cabin = cabinRef.current;
    const glass = glassRef.current;
    const topAcc = topAccRef.current;
    const wheels = wheelRef.current;
    const headlights = headlightRef.current;
    const taillights = taillightRef.current;
    const blinkers = blinkerRef.current;

    if (!chassis || !cabin || !glass || !topAcc || !wheels || !headlights || !taillights || !blinkers) {
      return;
    }

    const now = performance.now();
    const alpha = Math.min(
      1.15,
      Math.max(0, (now - motionBuffer.lastFramePerfMs) / Math.max(25, motionBuffer.frameIntervalMs))
    );
    const blinkOn = Math.floor(clock.getElapsedTime() * 4.2) % 2 === 0;
    const strobeFlip = Math.floor(clock.getElapsedTime() * 9.0) % 2 === 0;
    const h = motionBuffer.timeOfDay % 24;
    const nightLights = h >= 17.6 || h <= 6.6 || motionBuffer.weather === 'rainy' || motionBuffer.weather === 'foggy';

    let vIdx = 0;
    let wIdx = 0;
    let hlIdx = 0;
    let tlIdx = 0;
    let blIdx = 0;
    let foundSelected = false;

    const idMap: string[] = [];

    for (const [id, cur] of motionBuffer.currVehicles.entries()) {
      if (vIdx >= MAX_VEH) break;
      const prev = motionBuffer.prevVehicles.get(id);

      let ix = cur.x;
      let iy = cur.y;
      let iz = cur.z;
      let ih = cur.h;
      let ist = cur.st;
      let iwa = cur.wa;

      if (prev && Math.hypot(cur.x - prev.x, cur.z - prev.z) < 28) {
        ix = prev.x + (cur.x - prev.x) * alpha;
        iy = prev.y + (cur.y - prev.y) * alpha;
        iz = prev.z + (cur.z - prev.z) * alpha;
        ih = shortestAngleLerp(prev.h, cur.h, alpha);
        ist = prev.st + (cur.st - prev.st) * alpha;
        iwa = shortestAngleLerp(prev.wa, cur.wa, alpha);
      }

      const prof = PROFILES[cur.k] || PROFILES.sedan;
      // Three.js Y 轴旋转角与地面 (x, z) 航向角 atan2(dz, dx) 关系：rotY = -heading
      const rotY = -ih;
      const cosH = Math.cos(ih);
      const sinH = Math.sin(ih);
      const rightX = -sinH;
      const rightZ = cosH;

      const worldLocal = (lx: number, ly: number, lz: number) => {
        scratch.pos.set(ix + cosH * lx + rightX * lz, iy + ly, iz + sinH * lx + rightZ * lz);
      };

      scratch.quat.setFromAxisAngle(scratch.upAxis, rotY);
      idMap[vIdx] = id;

      if (selectedVehicleId === id || (!selectedVehicleId && vIdx === 0)) {
        if (selectedVehicleId === id) {
          foundSelected = true;
          if (selRingRef.current) {
            selRingRef.current.visible = true;
            selRingRef.current.position.set(ix, iy + 0.16, iz);
          }
        }
        interpolatedSelectedVehiclePose.active = true;
        interpolatedSelectedVehiclePose.x = ix;
        interpolatedSelectedVehiclePose.y = iy;
        interpolatedSelectedVehiclePose.z = iz;
        interpolatedSelectedVehiclePose.heading = ih;
        interpolatedSelectedVehiclePose.height = prof.chassisH + prof.cabinH + prof.wheelR;
      }

      // 1) 下层底盘车身
      const chassisY = prof.wheelR + prof.chassisH * 0.48;
      worldLocal(0, chassisY, 0);
      scratch.scale.set(prof.len, prof.chassisH, prof.wid);
      scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
      chassis.setMatrixAt(vIdx, scratch.mat);
      scratch.color.set(cur.c);
      chassis.setColorAt(vIdx, scratch.color);

      // 2) 上层座舱车顶轮廓
      const cabinY = chassisY + prof.chassisH * 0.5 + prof.cabinH * 0.46;
      worldLocal(prof.cabinOffsetX, cabinY, 0);
      scratch.scale.set(prof.cabinLen, prof.cabinH, prof.cabinWid);
      scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
      cabin.setMatrixAt(vIdx, scratch.mat);
      cabin.setColorAt(vIdx, scratch.color);

      // 3) 透明深色玻璃车窗环带（包裹座舱四周略宽 2cm 形成清晰前后风挡与侧窗）
      if (!prof.twoWheeler) {
        worldLocal(prof.cabinOffsetX, cabinY - 0.02, 0);
        scratch.scale.set(prof.cabinLen * 1.015, prof.cabinH * 0.72, prof.cabinWid * 1.02);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        glass.setMatrixAt(vIdx, scratch.mat);
      } else {
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.zeroScale);
        glass.setMatrixAt(vIdx, scratch.mat);
      }

      // 4) 车型专属顶部/尾部特征部件（出租车顶灯、货车后货厢、救护车爆闪灯、消防车白色旋转云梯、骑士）
      if (prof.topAccessory === 'taxi') {
        worldLocal(-0.1, cabinY + prof.cabinH * 0.58, 0);
        scratch.scale.set(0.55, 0.24, 0.82);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        topAcc.setMatrixAt(vIdx, scratch.mat);
        scratch.color.set('#fef08a');
        topAcc.setColorAt(vIdx, scratch.color);
      } else if (prof.topAccessory === 'truck_box') {
        const boxLen = cur.k === 'heavy_truck' ? 8.4 : 3.85;
        const boxOff = cur.k === 'heavy_truck' ? -1.45 : -0.95;
        const boxH = cur.k === 'heavy_truck' ? 2.45 : 1.78;
        worldLocal(boxOff, prof.wheelR + boxH * 0.55, 0);
        scratch.scale.set(boxLen, boxH, prof.wid * 0.98);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        topAcc.setMatrixAt(vIdx, scratch.mat);
        scratch.color.set(cur.k === 'heavy_truck' ? '#e2e8f0' : '#cbd5e1');
        topAcc.setColorAt(vIdx, scratch.color);
      } else if (prof.topAccessory === 'strobe_amb') {
        worldLocal(1.2, cabinY + prof.cabinH * 0.56, 0);
        scratch.scale.set(0.45, 0.22, 1.35);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        topAcc.setMatrixAt(vIdx, scratch.mat);
        scratch.color.set(strobeFlip ? '#ef4444' : '#3b82f6');
        topAcc.setColorAt(vIdx, scratch.color);
      } else if (prof.topAccessory === 'fire_ladder') {
        worldLocal(-0.4, cabinY + prof.cabinH * 0.62, 0);
        scratch.scale.set(7.4, 0.36, 0.92);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        topAcc.setMatrixAt(vIdx, scratch.mat);
        scratch.color.set(strobeFlip ? '#f8fafc' : '#ef4444');
        topAcc.setColorAt(vIdx, scratch.color);
      } else if (prof.topAccessory === 'ev_trim') {
        worldLocal(prof.len * 0.48, chassisY + 0.12, 0);
        scratch.scale.set(0.14, 0.1, prof.wid * 0.86);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        topAcc.setMatrixAt(vIdx, scratch.mat);
        scratch.color.set('#22d3ee');
        topAcc.setColorAt(vIdx, scratch.color);
      } else if (prof.topAccessory === 'rider') {
        worldLocal(-0.05, cabinY + 0.42, 0);
        scratch.scale.set(0.45, 0.72, 0.42);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        topAcc.setMatrixAt(vIdx, scratch.mat);
        scratch.color.set('#38bdf8');
        topAcc.setColorAt(vIdx, scratch.color);
      } else {
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.zeroScale);
        topAcc.setMatrixAt(vIdx, scratch.mat);
      }

      // 5) 独立四轮（或两轮）速度同步滚动 + 前轮转向偏角
      const axleX = prof.len * 0.31;
      const trackZ = prof.twoWheeler ? 0 : prof.wid * 0.48;
      const wheelPositions: Array<[number, number, boolean]> = prof.twoWheeler
        ? [
            [axleX, 0, true],
            [-axleX, 0, false],
          ]
        : [
            [axleX, trackZ, true],
            [axleX, -trackZ, true],
            [-axleX, trackZ, false],
            [-axleX, -trackZ, false],
          ];

      for (const [wx, wz, isFront] of wheelPositions) {
        worldLocal(wx, prof.wheelR, wz);
        const yaw = rotY - (isFront ? ist : 0);
        scratch.quatSteer.setFromAxisAngle(scratch.upAxis, yaw);
        scratch.quatSpin.setFromAxisAngle(scratch.axleAxis, -iwa);
        scratch.quatSteer.multiply(scratch.quatSpin);
        scratch.scale.set(prof.wheelR, prof.wheelR, prof.wheelW);
        scratch.mat.compose(scratch.pos, scratch.quatSteer, scratch.scale);
        wheels.setMatrixAt(wIdx++, scratch.mat);
      }

      // 6) 前大灯 & 尾灯/高亮刹车灯 & 左右闪烁转向灯
      const lampZ = prof.twoWheeler ? 0 : prof.wid * 0.36;
      const lampPairs = prof.twoWheeler ? [0] : [-lampZ, lampZ];
      const hlScale = nightLights ? 0.24 : 0.16;

      for (const lz of lampPairs) {
        // 前大灯
        worldLocal(prof.len * 0.5 + 0.02, chassisY + 0.05, lz);
        scratch.scale.set(0.1, hlScale * 0.7, hlScale * 1.3);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        headlights.setMatrixAt(hlIdx++, scratch.mat);

        // 尾灯 + 刹车灯高亮放大
        worldLocal(-prof.len * 0.5 - 0.02, chassisY + 0.06, lz);
        const braking = cur.br === 1;
        scratch.scale.set(0.1, braking ? 0.22 : 0.13, braking ? 0.36 : 0.24);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        taillights.setMatrixAt(tlIdx, scratch.mat);
        scratch.color.set(braking ? '#ff2424' : '#7f1d1d');
        taillights.setColorAt(tlIdx, scratch.color);
        tlIdx++;
      }

      // 左右转向灯 / 故障双闪警示灯
      if (blinkOn && cur.ts && !prof.twoWheeler) {
        const sides: number[] =
          cur.ts === 'H'
            ? [-prof.wid * 0.44, prof.wid * 0.44]
            : cur.ts === 'L'
              ? [-prof.wid * 0.44]
              : [prof.wid * 0.44];
        for (const sz of sides) {
          for (const fx of [prof.len * 0.49, -prof.len * 0.49]) {
            worldLocal(fx, chassisY - 0.04, sz);
            scratch.scale.set(0.14, 0.14, 0.18);
            scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
            blinkers.setMatrixAt(blIdx++, scratch.mat);
          }
        }
      }

      vIdx++;
    }

    if (!foundSelected && selRingRef.current) {
      selRingRef.current.visible = false;
    }

    indexToVehId.current = idMap;

    chassis.count = vIdx;
    cabin.count = vIdx;
    glass.count = vIdx;
    topAcc.count = vIdx;
    wheels.count = wIdx;
    headlights.count = hlIdx;
    taillights.count = tlIdx;
    blinkers.count = blIdx;

    chassis.instanceMatrix.needsUpdate = true;
    if (chassis.instanceColor) chassis.instanceColor.needsUpdate = true;
    cabin.instanceMatrix.needsUpdate = true;
    if (cabin.instanceColor) cabin.instanceColor.needsUpdate = true;
    glass.instanceMatrix.needsUpdate = true;
    topAcc.instanceMatrix.needsUpdate = true;
    if (topAcc.instanceColor) topAcc.instanceColor.needsUpdate = true;
    wheels.instanceMatrix.needsUpdate = true;
    headlights.instanceMatrix.needsUpdate = true;
    taillights.instanceMatrix.needsUpdate = true;
    if (taillights.instanceColor) taillights.instanceColor.needsUpdate = true;
    blinkers.instanceMatrix.needsUpdate = true;
  });

  return (
    <group name="VehicleFleetInstanced">
      {/* 1. 下层汽车金属漆车身 */}
      <instancedMesh
        ref={chassisRef}
        args={[undefined, undefined, MAX_VEH]}
        castShadow={castShadow}
        receiveShadow
        frustumCulled={false}
        onClick={(e) => {
          e.stopPropagation();
          void handlePick(e.instanceId);
        }}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.26} metalness={0.52} />
      </instancedMesh>

      {/* 2. 上层座舱顶盖 */}
      <instancedMesh
        ref={cabinRef}
        args={[undefined, undefined, MAX_VEH]}
        castShadow={castShadow}
        frustumCulled={false}
        onClick={(e) => {
          e.stopPropagation();
          void handlePick(e.instanceId);
        }}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.28} metalness={0.48} />
      </instancedMesh>

      {/* 3. 半透明深色挡风玻璃与侧车窗 */}
      <instancedMesh ref={glassRef} args={[undefined, undefined, MAX_VEH]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#0f172a"
          transparent
          opacity={0.62}
          roughness={0.08}
          metalness={0.85}
        />
      </instancedMesh>

      {/* 4. 车型专属顶置结构（出租车顶牌、货厢、救护爆闪灯、消防车云梯、新能源灯带） */}
      <instancedMesh ref={topAccRef} args={[undefined, undefined, MAX_VEH]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.32} metalness={0.35} />
      </instancedMesh>

      {/* 5. 独立滚动与前轮转向轮胎 */}
      <instancedMesh
        ref={wheelRef}
        args={[wheelGeom, undefined, MAX_VEH * 4]}
        frustumCulled={false}
      >
        <meshStandardMaterial color="#17191e" roughness={0.78} metalness={0.2} />
      </instancedMesh>

      {/* 6. 氙气/LED 前大灯 */}
      <instancedMesh ref={headlightRef} args={[undefined, undefined, MAX_VEH * 2]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#fef9c3" />
      </instancedMesh>

      {/* 7. 尾灯与高亮刹车灯 */}
      <instancedMesh ref={taillightRef} args={[undefined, undefined, MAX_VEH * 2]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial />
      </instancedMesh>

      {/* 8. 琥珀色闪烁转向灯与故障双闪灯 */}
      <instancedMesh ref={blinkerRef} args={[undefined, undefined, MAX_VEH * 4]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#f59e0b" />
      </instancedMesh>

      {/* 9. 夜间/雨雾天气车辆前照灯地面投射光锥 */}
      <NightHeadlightBeams />

      {/* 选中车辆底部追踪光环 */}
      <mesh ref={selRingRef} visible={false} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.9, 3.6, 28]} />
        <meshBasicMaterial color="#22d3ee" side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function NightHeadlightBeams() {
  const beamRef = useRef<THREE.InstancedMesh>(null);
  const beamTex = useMemo(() => getHeadlightBeamTexture(), []);
  const scratch = useMemo(
    () => ({
      mat: new THREE.Matrix4(),
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      euler: new THREE.Euler(),
      scale: new THREE.Vector3(7.2, 3.2, 1),
    }),
    []
  );

  useFrame(() => {
    const mesh = beamRef.current;
    if (!mesh) return;
    const h = motionBuffer.timeOfDay % 24;
    const active = h >= 17.6 || h <= 6.6 || motionBuffer.weather === 'rainy' || motionBuffer.weather === 'foggy';
    mesh.visible = active;
    if (!active) return;

    const now = performance.now();
    const alpha = Math.min(1.1, Math.max(0, (now - motionBuffer.lastFramePerfMs) / Math.max(25, motionBuffer.frameIntervalMs)));
    let idx = 0;
    for (const [id, cur] of motionBuffer.currVehicles.entries()) {
      if (idx >= MAX_VEH || cur.k === 'bicycle') continue;
      const prev = motionBuffer.prevVehicles.get(id);
      let ix = cur.x;
      let iy = cur.y;
      let iz = cur.z;
      let ih = cur.h;
      if (prev && Math.hypot(cur.x - prev.x, cur.z - prev.z) < 28) {
        ix = prev.x + (cur.x - prev.x) * alpha;
        iy = prev.y + (cur.y - prev.y) * alpha;
        iz = prev.z + (cur.z - prev.z) * alpha;
        ih = shortestAngleLerp(prev.h, cur.h, alpha);
      }
      const prof = PROFILES[cur.k] || PROFILES.sedan;
      const fwdDist = prof.len * 0.5 + 3.4;
      scratch.pos.set(ix + Math.cos(ih) * fwdDist, iy + 0.14, iz + Math.sin(ih) * fwdDist);
      scratch.euler.set(-Math.PI / 2, -ih, 0, 'YXZ');
      scratch.quat.setFromEuler(scratch.euler);
      scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
      mesh.setMatrixAt(idx++, scratch.mat);
    }
    mesh.count = idx;
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={beamRef} args={[undefined, undefined, MAX_VEH]} visible={false} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        map={beamTex}
        transparent
        opacity={0.45}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </instancedMesh>
  );
}
