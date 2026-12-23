import { useEffect, useMemo, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { EffectComposer, Bloom, SMAA } from '@react-three/postprocessing';
import * as THREE from 'three';
import { useSimStore } from '../store/useSimStore';
import { SkyAndWeather } from './SkyAndWeather';
import { ProceduralCity } from './ProceduralCity';
import { RoadNetworkMesh } from './RoadNetworkMesh';
import { VehicleFleet } from './VehicleFleet';
import { PedestrianCrowd } from './PedestrianCrowd';
import { CameraRig } from './CameraRig';

/**
 * 核心 3D 智慧城市仿真主视口（支持 4 档画质调节、HDR 泛光后期、高清 PNG 截图、WebM 视频录制与四窗口监控叠加）。
 */
export function CityCanvas() {
  const activeMap = useSimStore((s) => s.activeMap);
  const quality = useSimStore((s) => s.quality);
  const weather = useSimStore((s) => s.worldMeta?.weather ?? 'sunny');
  const showHeatmap = useSimStore((s) => s.showHeatmap);
  const cameraMode = useSimStore((s) => s.cameraMode);
  const selectedVehicleDetail = useSimStore((s) => s.selectedVehicleDetail);
  const setCameraMode = useSimStore((s) => s.setCameraMode);
  const selectNode = useSimStore((s) => s.selectNode);
  const setIsRecordingVideo = useSimStore((s) => s.setIsRecordingVideo);

  const canvasDomRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunks = useRef<Blob[]>([]);

  // 选中车辆的剩余预计路线高亮集合
  const highlightedEdges = useMemo(() => {
    if (!selectedVehicleDetail?.route) return new Set<string>();
    return new Set(selectedVehicleDetail.route.slice(selectedVehicleDetail.route_idx));
  }, [selectedVehicleDetail]);

  // 高清截图与仿真视频录制事件绑定
  useEffect(() => {
    const onScreenshot = () => {
      const cvs = canvasDomRef.current;
      if (!cvs) return;
      const url = cvs.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `TrafficFlowPro_Screenshot_${Date.now()}.png`;
      a.click();
    };

    const onToggleRecord = () => {
      const cvs = canvasDomRef.current;
      if (!cvs) return;
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        recorderRef.current.stop();
        setIsRecordingVideo(false);
        return;
      }
      try {
        const stream = cvs.captureStream(30);
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : 'video/webm';
        const rec = new MediaRecorder(stream, { mimeType: mime });
        recordedChunks.current = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) recordedChunks.current.push(ev.data);
        };
        rec.onstop = () => {
          const blob = new Blob(recordedChunks.current, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `TrafficFlowPro_Video_${Date.now()}.webm`;
          a.click();
          URL.revokeObjectURL(url);
        };
        rec.start();
        recorderRef.current = rec;
        setIsRecordingVideo(true);
      } catch {
        setIsRecordingVideo(false);
      }
    };

    window.addEventListener('tfpro:screenshot', onScreenshot);
    window.addEventListener('tfpro:toggle-record', onToggleRecord);
    return () => {
      window.removeEventListener('tfpro:screenshot', onScreenshot);
      window.removeEventListener('tfpro:toggle-record', onToggleRecord);
    };
  }, [setIsRecordingVideo]);

  if (!activeMap) {
    return (
      <div className="w-full h-full flex items-center justify-center text-sm text-slate-400">
        正在加载 3D 智慧城市道路与建筑几何...
      </div>
    );
  }

  const dpr: [number, number] =
    quality === 'performance'
      ? [1, 1]
      : quality === 'standard'
        ? [1, 1.35]
        : quality === 'high'
          ? [1, 1.75]
          : [1, 2];

  const enableShadows = quality !== 'performance';
  const enablePost = quality === 'high' || quality === 'ultra';

  return (
    <div id="city-3d-viewport" className="relative w-full h-full">
      <Canvas
        shadows={enableShadows}
        dpr={dpr}
        camera={{ position: [175, 140, 185], fov: 45, near: 0.5, far: 1800 }}
        gl={{
          antialias: quality !== 'performance',
          preserveDrawingBuffer: true, // 支持随时截取高清真实 3D 画面
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        onCreated={({ gl }) => {
          canvasDomRef.current = gl.domElement;
          // 自动识别无物理 GPU 的软件光栅化环境（如 SwiftShader / llvmpipe），自动降档至性能模式以获得流畅帧率；
          // 物理独显（如用户 Windows 11 的 NVIDIA RTX 4070 Laptop GPU）保持高画质预设。
          try {
            const ctx = gl.getContext();
            const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
            const rendererStr = dbg
              ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
              : '';
            if (/SwiftShader|llvmpipe|Software/i.test(rendererStr)) {
              useSimStore.getState().setQuality('performance');
            }
          } catch {
            // 忽略浏览器扩展查询异常
          }
        }}
      >
        <SkyAndWeather quality={quality} weather={weather} />
        <ProceduralCity cityMap={activeMap} quality={quality} weather={weather} />
        <RoadNetworkMesh
          cityMap={activeMap}
          weather={weather}
          showHeatmap={showHeatmap}
          highlightedEdges={highlightedEdges}
        />
        <VehicleFleet castShadow={quality === 'high' || quality === 'ultra'} />
        <PedestrianCrowd />
        <CameraRig />

        {enablePost && (
          <EffectComposer multisampling={quality === 'ultra' ? 4 : 0}>
            <SMAA />
            <Bloom
              intensity={quality === 'ultra' ? 0.55 : 0.36}
              luminanceThreshold={0.82}
              luminanceSmoothing={0.25}
              mipmapBlur
            />
          </EffectComposer>
        )}
      </Canvas>

      {/* 热力图图例浮层 */}
      {showHeatmap && (
        <div className="tf-panel absolute top-3 left-3 px-3 py-2 rounded-md text-xs flex items-center gap-3 pointer-events-none shadow-lg">
          <span className="font-semibold text-slate-300">实时道路热力：</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />畅通</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-yellow-500 inline-block" />轻度</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-orange-500 inline-block" />中度</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-red-500 inline-block" />严重</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-red-950 border border-red-500 inline-block" />锁死</span>
        </div>
      )}

      {/* 多窗口四分屏治安监控网格指示层（支持一键跳转核心路口机位） */}
      {cameraMode === 'quad_monitor' && (
        <div className="absolute inset-0 pointer-events-none grid grid-cols-2 grid-rows-2 border border-cyan-500/40">
          {[
            { label: 'CAM-01 全城高空态势主镜', nodeId: 'N_1_1', mode: 'isometric_45' as const },
            { label: 'CAM-02 中心金融大道交叉口', nodeId: 'N_1_1', mode: 'intersection_cctv' as const },
            { label: 'CAM-03 跨河斜拉大桥北口', nodeId: 'N_0_1', mode: 'intersection_cctv' as const },
            { label: 'CAM-04 车队机动巡航镜头', nodeId: 'N_2_1', mode: 'follow_vehicle' as const },
          ].map((cam, idx) => (
            <div
              key={idx}
              className="border border-cyan-500/30 p-2.5 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <span className="px-2 py-0.5 rounded bg-graphite-950/80 border border-cyan-500/40 text-[11px] font-mono text-cyan-300">
                  ● {cam.label}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    selectNode(cam.nodeId);
                    setCameraMode(cam.mode);
                  }}
                  className="pointer-events-auto px-2 py-0.5 rounded bg-graphite-900/90 hover:bg-blue-600 text-[11px] text-slate-200 border border-slate-600 transition"
                >
                  切至单屏主控
                </button>
              </div>
              <div className="text-[10px] font-mono text-slate-400">REC 1080P · LIVE TELEMETRY</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
