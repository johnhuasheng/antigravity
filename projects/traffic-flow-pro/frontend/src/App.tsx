import { useEffect, useRef } from 'react';
import { useSimStore } from './store/useSimStore';
import {
  apiGet,
  apiPost,
  bindActiveWebSocket,
  getWsUrl,
  resolveWsRpcResponse,
  sendWsAck,
} from './utils/api';
import { CityCanvas } from './scene/CityCanvas';
import { TopToolbar } from './components/TopToolbar';
import { LeftActivitySidebar } from './components/LeftActivitySidebar';
import { RightInspectorPanel } from './components/RightInspectorPanel';
import { BottomAnalyticsDock } from './components/BottomAnalyticsDock';
import { SignalTimingModal } from './components/SignalTimingModal';
import { MapEditorCanvas2D } from './components/MapEditorCanvas2D';
import { ArenaSplitView } from './components/ArenaSplitView';
import { ProjectReportModal } from './components/ProjectReportModal';

export function App() {
  const initialized = useSimStore((s) => s.initialized);
  const immersiveHideUI = useSimStore((s) => s.immersiveHideUI);
  const editor2DMode = useSimStore((s) => s.editor2DMode);
  const leftCollapsed = useSimStore((s) => s.leftCollapsed);
  const rightCollapsed = useSimStore((s) => s.rightCollapsed);
  const bottomCollapsed = useSimStore((s) => s.bottomCollapsed);

  const hydrateBootstrap = useSimStore((s) => s.hydrateBootstrap);
  const ingestWsFrame = useSimStore((s) => s.ingestWsFrame);
  const toggleImmersiveUI = useSimStore((s) => s.toggleImmersiveUI);
  const setCameraMode = useSimStore((s) => s.setCameraMode);
  const openTimingModal = useSimStore((s) => s.openTimingModal);
  const setReportModalOpen = useSimStore((s) => s.setReportModalOpen);
  const selectVehicle = useSimStore((s) => s.selectVehicle);
  const setLeftWidth = useSimStore((s) => s.setLeftWidth);
  const setRightWidth = useSimStore((s) => s.setRightWidth);
  const setBottomHeight = useSimStore((s) => s.setBottomHeight);

  const wsLatencyRef = useRef<number>(2);
  const dragModeRef = useRef<'left' | 'right' | 'bottom' | null>(null);

  // 1. 初始化加载 Bootstrap 数据并连接后台 Web Worker + WebSocket 实时仿真流
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let pingTimer: number | undefined;
    let unmounted = false;

    const worker = new Worker(new URL('./workers/telemetryWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (ev: MessageEvent<Record<string, unknown>>) => {
      const msg = ev.data;
      if (msg.type === 'pong' && typeof msg.client_ts === 'number') {
        wsLatencyRef.current = Math.max(1, Math.round(performance.now() - msg.client_ts));
      } else if (msg.type === 'rpc_res') {
        resolveWsRpcResponse(
          msg as { req_id?: string; ok?: boolean; data?: unknown; error?: string }
        );
      } else if (msg.type === 'sim_frame') {
        ingestWsFrame(msg, wsLatencyRef.current);
        sendWsAck();
      }
    };

    const connectWs = () => {
      if (unmounted) return;
      ws = new WebSocket(getWsUrl());
      ws.onopen = () => {
        bindActiveWebSocket(ws);
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', client_ts: performance.now() }));
          }
        }, 4000);
      };
      ws.onmessage = (ev) => {
        worker.postMessage(ev.data);
      };
      ws.onclose = () => {
        bindActiveWebSocket(null);
        if (pingTimer) window.clearInterval(pingTimer);
        if (!unmounted) {
          reconnectTimer = window.setTimeout(connectWs, 1500);
        }
      };
    };

    const init = async () => {
      try {
        const boot = await apiGet<Record<string, unknown>>('/api/bootstrap');
        hydrateBootstrap(boot);
        connectWs();
      } catch {
        reconnectTimer = window.setTimeout(init, 1500);
      }
    };
    void init();

    return () => {
      unmounted = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      ws?.close();
      worker.terminate();
    };
  }, [hydrateBootstrap, ingestWsFrame]);

  // 2. 全局快捷键支持：Space 暂停/继续, F 跟随车辆, H 隐藏界面沉浸模式, R 重置镜头, Esc 退出当前弹窗/选择
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        const isRunning = useSimStore.getState().running;
        void apiPost('/api/sim/control', { action: isRunning ? 'pause' : 'play' });
      } else if (e.code === 'KeyH') {
        toggleImmersiveUI();
      } else if (e.code === 'KeyF') {
        setCameraMode('follow_vehicle');
      } else if (e.code === 'KeyR') {
        setCameraMode('isometric_45');
        window.dispatchEvent(new Event('tfpro:reset-camera'));
      } else if (e.code === 'Escape') {
        openTimingModal(null);
        setReportModalOpen(false);
        selectVehicle(null, null);
        useSimStore.getState().setArenaSnapshot(null);
        if (useSimStore.getState().immersiveHideUI) {
          toggleImmersiveUI();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleImmersiveUI, setCameraMode, openTimingModal, setReportModalOpen, selectVehicle]);

  // 3. 左右侧栏与底部监控抽屉拖拽调整尺寸支持
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragModeRef.current) return;
      if (dragModeRef.current === 'left') {
        setLeftWidth(e.clientX - 56);
      } else if (dragModeRef.current === 'right') {
        setRightWidth(window.innerWidth - e.clientX);
      } else if (dragModeRef.current === 'bottom') {
        setBottomHeight(window.innerHeight - e.clientY);
      }
    };
    const onUp = () => {
      dragModeRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [setLeftWidth, setRightWidth, setBottomHeight]);

  if (!initialized) {
    return (
      <div className="w-screen h-screen bg-graphite-950 text-slate-200 flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-base animate-pulse">
          TF
        </div>
        <div className="text-sm font-semibold">正在初始化 TrafficFlow Pro 智慧城市仿真引擎...</div>
        <div className="text-xs text-slate-400">构建路网拓扑 · 加载八大信号控制器 · 连接 WebSocket 实时通道</div>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen flex flex-col overflow-hidden relative">
      {!immersiveHideUI && <TopToolbar />}

      <div className="flex-1 flex min-h-0 relative">
        {!immersiveHideUI && <LeftActivitySidebar />}

        {!immersiveHideUI && !leftCollapsed && (
          <div
            onMouseDown={() => {
              dragModeRef.current = 'left';
            }}
            className="w-1 cursor-col-resize hover:bg-blue-500/60 transition z-20"
            title="左右拖动调整左侧面板宽度"
          />
        )}

        {/* 中央核心区域：高质量 3D 智慧城市仿真主画面（或 2D 蓝图道路规划器） */}
        <main className="flex-1 h-full relative min-w-0">
          <CityCanvas />
          {editor2DMode && <MapEditorCanvas2D />}

          {/* 沉浸全屏模式提示条 */}
          {immersiveHideUI && (
            <button
              type="button"
              onClick={toggleImmersiveUI}
              className="tf-panel absolute top-3 right-3 z-30 px-3 py-1.5 rounded text-xs text-slate-200 hover:border-blue-500"
            >
              退出沉浸全屏 (H / Esc)
            </button>
          )}
        </main>

        {!immersiveHideUI && !rightCollapsed && (
          <div
            onMouseDown={() => {
              dragModeRef.current = 'right';
            }}
            className="w-1 cursor-col-resize hover:bg-blue-500/60 transition z-20"
            title="左右拖动调整右侧面板宽度"
          />
        )}

        {!immersiveHideUI && <RightInspectorPanel />}
      </div>

      {!immersiveHideUI && !bottomCollapsed && (
        <div
          onMouseDown={() => {
            dragModeRef.current = 'bottom';
          }}
          className="h-1 cursor-row-resize hover:bg-blue-500/60 transition z-20"
          title="上下拖动调整底部图表高度"
        />
      )}

      {!immersiveHideUI && <BottomAnalyticsDock />}

      {/* 弹窗与双城竞技场覆盖层 */}
      <SignalTimingModal />
      <ProjectReportModal />
      <ArenaSplitView />
    </div>
  );
}
