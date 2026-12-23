import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { motionBuffer, shortestAngleLerp } from '../store/useSimStore';

const MAX_PEDS = 150;

/**
 * GPU 实例化城市行人流（人行道漫步、路口红灯驻足等待、绿灯沿斑马线摆臂迈步过街）。
 */
export function PedestrianCrowd() {
  const torsoRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const legRef = useRef<THREE.InstancedMesh>(null);

  const scratch = useMemo(
    () => ({
      mat: new THREE.Matrix4(),
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
      color: new THREE.Color(),
      up: new THREE.Vector3(0, 1, 0),
    }),
    []
  );

  useFrame(() => {
    const torso = torsoRef.current;
    const head = headRef.current;
    const legs = legRef.current;
    if (!torso || !head || !legs) return;

    const now = performance.now();
    const alpha = Math.min(
      1.1,
      Math.max(0, (now - motionBuffer.lastFramePerfMs) / Math.max(25, motionBuffer.frameIntervalMs))
    );

    let pIdx = 0;
    let lIdx = 0;

    for (const [id, cur] of motionBuffer.currPeds.entries()) {
      if (pIdx >= MAX_PEDS) break;
      const prev = motionBuffer.prevPeds.get(id);
      let ix = cur.x;
      let iz = cur.z;
      let ih = cur.h;
      if (prev && Math.hypot(cur.x - prev.x, cur.z - prev.z) < 8) {
        ix = prev.x + (cur.x - prev.x) * alpha;
        iz = prev.z + (cur.z - prev.z) * alpha;
        ih = shortestAngleLerp(prev.h, cur.h, alpha);
      }

      const rotY = -ih;
      const cosH = Math.cos(ih);
      const sinH = Math.sin(ih);
      const rx = -sinH;
      const rz = cosH;

      scratch.quat.setFromAxisAngle(scratch.up, rotY);

      // 躯干
      scratch.pos.set(ix, 1.05, iz);
      scratch.scale.set(0.32, 0.62, 0.46);
      scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
      torso.setMatrixAt(pIdx, scratch.mat);
      scratch.color.set(cur.c);
      torso.setColorAt(pIdx, scratch.color);

      // 头部
      scratch.pos.set(ix, 1.54, iz);
      scratch.scale.set(0.24, 0.24, 0.24);
      scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
      head.setMatrixAt(pIdx, scratch.mat);

      // 双腿交替摆动动画（等待红灯时静止站立）
      const stride = cur.w === 1 ? 0 : Math.sin(cur.ph) * 0.22;
      for (const side of [-0.12, 0.12]) {
        const fwd = side < 0 ? stride : -stride;
        scratch.pos.set(ix + cosH * fwd + rx * side, 0.42, iz + sinH * fwd + rz * side);
        scratch.scale.set(0.16, 0.72, 0.16);
        scratch.mat.compose(scratch.pos, scratch.quat, scratch.scale);
        legs.setMatrixAt(lIdx++, scratch.mat);
      }

      pIdx++;
    }

    torso.count = pIdx;
    head.count = pIdx;
    legs.count = lIdx;
    torso.instanceMatrix.needsUpdate = true;
    if (torso.instanceColor) torso.instanceColor.needsUpdate = true;
    head.instanceMatrix.needsUpdate = true;
    legs.instanceMatrix.needsUpdate = true;
  });

  return (
    <group name="PedestrianCrowd">
      <instancedMesh ref={torsoRef} args={[undefined, undefined, MAX_PEDS]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.65} />
      </instancedMesh>
      <instancedMesh ref={headRef} args={[undefined, undefined, MAX_PEDS]} frustumCulled={false}>
        <sphereGeometry args={[0.5, 8, 8]} />
        <meshStandardMaterial color="#fed7aa" roughness={0.6} />
      </instancedMesh>
      <instancedMesh ref={legRef} args={[undefined, undefined, MAX_PEDS * 2]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#1e293b" roughness={0.75} />
      </instancedMesh>
    </group>
  );
}
