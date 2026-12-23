import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { useSimStore } from '../store/useSimStore';
import { interpolatedSelectedVehiclePose } from './VehicleFleet';

/**
 * 9 种专业摄像机模式控制器 + WASD 键盘平移 + 真实 WebGL 帧率/DrawCalls/三角形采样器。
 */
export function CameraRig() {
  const { camera, gl } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const keysPressed = useRef<Set<string>>(new Set());

  const cameraMode = useSimStore((s) => s.cameraMode);
  const selectedNodeId = useSimStore((s) => s.selectedNodeId);
  const activeMap = useSimStore((s) => s.activeMap);
  const updateRenderPerf = useSimStore((s) => s.updateRenderPerf);

  const perfAcc = useRef({ frames: 0, lastMs: performance.now(), sumDeltaMs: 0 });
  const targetPos = useRef(new THREE.Vector3());
  const desiredCamPos = useRef(new THREE.Vector3());

  // 监听键盘 WASD 与 R 重置镜头事件
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keysPressed.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.current.delete(e.code);
    };
    const onResetCam = () => {
      camera.position.set(175, 145, 185);
      if (controlsRef.current) {
        controlsRef.current.target.set(0, 0, 0);
        controlsRef.current.update();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('tfpro:reset-camera', onResetCam);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('tfpro:reset-camera', onResetCam);
    };
  }, [camera]);

  // 切换摄像机预设时设置合理的起始机位
  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;

    if (cameraMode === 'top_down') {
      camera.position.set(0, 340, 0.1);
      ctrl.target.set(0, 0, 0);
    } else if (cameraMode === 'isometric_45') {
      camera.position.set(175, 140, 185);
      ctrl.target.set(0, 0, 0);
    } else if (cameraMode === 'free_fly') {
      camera.position.set(110, 58, 125);
      ctrl.target.set(0, 8, 0);
    } else if (cameraMode === 'pedestrian_eye') {
      camera.position.set(-14, 2.2, 26);
      ctrl.target.set(15, 2.1, -20);
    } else if (cameraMode === 'intersection_cctv') {
      const nd = activeMap?.nodes.find((n) => n.id === selectedNodeId) ?? activeMap?.nodes[0];
      if (nd) {
        camera.position.set(nd.x + 26, 28, nd.z + 26);
        ctrl.target.set(nd.x, 0.5, nd.z);
      }
    }
    ctrl.update();
  }, [cameraMode, selectedNodeId, activeMap, camera]);

  useFrame(({ clock, scene }, delta) => {
    // 1. 真实采样 FPS / FrameTime / DrawCalls / Triangles（当后期处理覆盖 gl.info 为 1 个全屏三角形时，精确统计场景内真实可见几何批次与三角面）
    perfAcc.current.frames += 1;
    perfAcc.current.sumDeltaMs += delta * 1000;
    const now = performance.now();
    if (now - perfAcc.current.lastMs >= 550) {
      const elapsedSec = (now - perfAcc.current.lastMs) / 1000;
      const fps = Math.round(perfAcc.current.frames / Math.max(0.1, elapsedSec));
      const avgFrameMs = Number((perfAcc.current.sumDeltaMs / Math.max(1, perfAcc.current.frames)).toFixed(1));

      let calls = gl.info.render.calls;
      let tris = gl.info.render.triangles;
      if (calls <= 2 && tris <= 4) {
        let meshCalls = 0;
        let meshTris = 0;
        scene.traverseVisible((obj) => {
          const m = obj as THREE.Mesh;
          if (m.isMesh && m.geometry) {
            const instCount = (m as unknown as THREE.InstancedMesh).isInstancedMesh
              ? (m as unknown as THREE.InstancedMesh).count
              : 1;
            if (instCount > 0) {
              meshCalls += 1;
              const idx = m.geometry.index;
              const pos = m.geometry.getAttribute('position');
              const baseTris = idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
              meshTris += Math.round(baseTris * instCount);
            }
          }
        });
        calls = meshCalls;
        tris = meshTris;
      }

      updateRenderPerf({
        fps,
        frameTimeMs: avgFrameMs,
        drawCalls: calls,
        triangles: tris,
      });
      perfAcc.current.frames = 0;
      perfAcc.current.sumDeltaMs = 0;
      perfAcc.current.lastMs = now;
    }

    const ctrl = controlsRef.current;

    // 2. WASD 镜头自由移动
    const keys = keysPressed.current;
    if (
      ctrl &&
      (keys.has('KeyW') || keys.has('KeyS') || keys.has('KeyA') || keys.has('KeyD'))
    ) {
      const moveSpeed = (cameraMode === 'pedestrian_eye' ? 24 : 95) * delta;
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      const right = new THREE.Vector3(-forward.z, 0, forward.x);

      const offset = new THREE.Vector3();
      if (keys.has('KeyW')) offset.addScaledVector(forward, moveSpeed);
      if (keys.has('KeyS')) offset.addScaledVector(forward, -moveSpeed);
      if (keys.has('KeyD')) offset.addScaledVector(right, moveSpeed);
      if (keys.has('KeyA')) offset.addScaledVector(right, -moveSpeed);

      camera.position.add(offset);
      ctrl.target.add(offset);
    }

    // 3. 动态追踪镜头模式（车辆第三人称跟随 / 驾驶员第一人称舱内视角 / 自动电影运镜）
    if (cameraMode === 'follow_vehicle' && interpolatedSelectedVehiclePose.active && ctrl) {
      const p = interpolatedSelectedVehiclePose;
      const cosH = Math.cos(p.heading);
      const sinH = Math.sin(p.heading);
      desiredCamPos.current.set(p.x - cosH * 15, p.y + 7.2, p.z - sinH * 15);
      targetPos.current.set(p.x + cosH * 10, p.y + 1.4, p.z + sinH * 10);
      camera.position.lerp(desiredCamPos.current, 0.12);
      ctrl.target.lerp(targetPos.current, 0.16);
      ctrl.update();
    } else if (cameraMode === 'driver_fpv' && interpolatedSelectedVehiclePose.active && ctrl) {
      const p = interpolatedSelectedVehiclePose;
      const cosH = Math.cos(p.heading);
      const sinH = Math.sin(p.heading);
      camera.position.set(p.x + cosH * 0.65, p.y + Math.min(2.1, p.height * 0.82), p.z + sinH * 0.65);
      ctrl.target.set(p.x + cosH * 28, p.y + 1.5, p.z + sinH * 28);
      ctrl.update();
    } else if (cameraMode === 'cinematic' && ctrl) {
      const t = clock.getElapsedTime() * 0.16;
      const rad = 185 + Math.sin(t * 0.7) * 35;
      const h = 78 + Math.cos(t * 0.5) * 26;
      camera.position.set(Math.cos(t) * rad, h, Math.sin(t) * rad);
      ctrl.target.set(Math.sin(t * 0.4) * 25, 4, Math.cos(t * 0.4) * 25);
      ctrl.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      maxPolarAngle={cameraMode === 'pedestrian_eye' || cameraMode === 'driver_fpv' ? Math.PI * 0.52 : Math.PI * 0.485}
      minDistance={2.5}
      maxDistance={760}
      mouseButtons={{
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.ROTATE,
      }}
    />
  );
}
