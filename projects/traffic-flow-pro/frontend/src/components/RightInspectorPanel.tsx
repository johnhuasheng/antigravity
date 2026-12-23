import { useEffect, useMemo } from 'react';
import {
  Activity,
  Car,
  ChevronRight,
  Cpu,
  Crosshair,
  Eye,
  Navigation,
  Sliders,
  TrafficCone,
  X,
} from 'lucide-react';
import { motionBuffer, useSimStore } from '../store/useSimStore';
import type { VehicleDetail } from '../types/simulation';
import { apiGet, apiPost } from '../utils/api';

const KIND_LABELS_ZH: Record<string, string> = {
  ambulance: '急救车',
  fire_truck: '消防车',
  bus: '公交车',
  heavy_truck: '集卡货车',
  light_truck: '厢式货车',
  taxi: '出租车',
  ev: '新能源',
  suv: 'SUV',
  sedan: '轿车',
  motorcycle: '摩托车',
  bicycle: '自行车',
};

/**
 * 右侧可折叠/可调宽专业属性检视器 + 真实硬件与渲染性能监控面板 + 快速锁车追踪。
 */
export function RightInspectorPanel() {
  const rightCollapsed = useSimStore((s) => s.rightCollapsed);
  const rightWidth = useSimStore((s) => s.rightWidth);
  const setRightCollapsed = useSimStore((s) => s.setRightCollapsed);
  const renderPerf = useSimStore((s) => s.renderPerf);
  const hardware = useSimStore((s) => s.hardware);
  const worldMeta = useSimStore((s) => s.worldMeta);
  const activeMap = useSimStore((s) => s.activeMap);
  const selectedNodeId = useSimStore((s) => s.selectedNodeId);
  const selectedVehicleId = useSimStore((s) => s.selectedVehicleId);
  const selectedVehicleDetail = useSimStore((s) => s.selectedVehicleDetail);
  const selectVehicle = useSimStore((s) => s.selectVehicle);
  const openTimingModal = useSimStore((s) => s.openTimingModal);
  const setCameraMode = useSimStore((s) => s.setCameraMode);

  // 选中车辆时每 1.2s 自动刷新一次单车精确行程属性，若车辆已完成行程驶出则优雅复位
  useEffect(() => {
    if (!selectedVehicleId) return;
    let cancelled = false;
    const syncDetail = async () => {
      try {
        const detail = await apiGet<VehicleDetail>(`/api/vehicles/${selectedVehicleId}`);
        if (!cancelled) {
          selectVehicle(selectedVehicleId, detail);
        }
      } catch {
        if (!cancelled && !motionBuffer.currVehicles.has(selectedVehicleId)) {
          selectVehicle(null, null);
        }
      }
    };
    void syncDetail();
    const timer = window.setInterval(() => void syncDetail(), 1200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedVehicleId, selectVehicle]);

  // 从实时运动双缓冲池提取最多 6 辆代表性在途车辆（急救车/消防车/公交/货车优先）供一键锁定
  const quickVehicles = useMemo(() => {
    const arr = Array.from(motionBuffer.currVehicles.values());
    arr.sort((a, b) => {
      const pa = a.em === 1 ? 0 : a.k === 'bus' || a.k === 'heavy_truck' ? 1 : 2;
      const pb = b.em === 1 ? 0 : b.k === 'bus' || b.k === 'heavy_truck' ? 1 : 2;
      if (pa !== pb) return pa - pb;
      return a.id.localeCompare(b.id);
    });
    return arr.slice(0, 6);
  }, [worldMeta?.sim_time]);

  if (rightCollapsed) {
    return (
      <button
        id="btn-expand-right-panel"
        type="button"
        onClick={() => setRightCollapsed(false)}
        className="tf-panel absolute right-2 top-16 z-20 px-2 py-2 rounded-md text-xs flex items-center gap-1 hover:border-blue-500 shadow-lg"
        title="展开右侧属性与性能监控栏"
      >
        <Activity className="w-4 h-4 text-cyan-400" />
        <span>监控</span>
      </button>
    );
  }

  const metrics = worldMeta?.metrics;
  const selectedNode = activeMap?.nodes.find((n) => n.id === selectedNodeId);
  const nodeSignal = selectedNodeId ? worldMeta?.signals?.[selectedNodeId] : undefined;

  const handleQuickManualPhase = async (phaseId: number) => {
    if (!selectedNode || !selectedNode.signal_plan) return;
    const updatedPlan = {
      ...selectedNode.signal_plan,
      mode: 'manual',
      manual_target_phase: phaseId,
    };
    await apiPost(`/api/signals/plan/${selectedNode.id}`, updatedPlan);
  };

  const handleRestoreAuto = async () => {
    if (!selectedNode || !selectedNode.signal_plan) return;
    const updatedPlan = {
      ...selectedNode.signal_plan,
      mode: 'auto',
      manual_target_phase: null,
    };
    await apiPost(`/api/signals/plan/${selectedNode.id}`, updatedPlan);
  };

  return (
    <aside
      id="right-inspector-panel"
      style={{ width: `${rightWidth}px` }}
      className="tf-panel h-full border-l flex flex-col z-20 shrink-0 overflow-hidden"
    >
      {/* 面板标题头 */}
      <div className="h-9 px-3 border-b border-slate-700/50 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <Activity className="w-3.5 h-3.5 text-cyan-400" />
          <span>实时遥测与对象属性</span>
        </div>
        <button
          id="btn-collapse-right-panel"
          type="button"
          onClick={() => setRightCollapsed(true)}
          className="p-1 rounded hover:bg-slate-700/40 text-slate-400"
          title="折叠右侧栏"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {/* 1. 实时渲染与系统性能监控面板（所有指标真实采样，不可获取硬件指标如实显示 N/A） */}
        <section className="tf-card rounded-md p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-300 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-blue-400" />
              实时性能监控 (Performance)
            </span>
            <span
              className={`font-mono font-bold px-1.5 py-0.5 rounded text-[11px] ${
                renderPerf.fps >= 45
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : renderPerf.fps >= 25
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-red-500/20 text-red-400'
              }`}
            >
              {renderPerf.fps} FPS
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
            <div className="px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">帧时间</span>
              <span>{renderPerf.frameTimeMs} ms</span>
            </div>
            <div className="px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">Draw Calls</span>
              <span id="perf-draw-calls">{renderPerf.drawCalls}</span>
            </div>
            <div className="px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">三角形数</span>
              <span>{renderPerf.triangles.toLocaleString()}</span>
            </div>
            <div className="px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">物理步耗时</span>
              <span>{metrics?.physics_step_ms ?? 0} ms</span>
            </div>
            <div className="px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">在途车辆</span>
              <span className="text-cyan-400 font-semibold">{metrics?.active_vehicles ?? 0}</span>
            </div>
            <div className="px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">活动行人</span>
              <span>{metrics?.pedestrian_count ?? 0}</span>
            </div>
            <div className="px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">传输延迟</span>
              <span>{renderPerf.wsLatencyMs} ms</span>
            </div>
            <div className="px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">CPU 占用</span>
              <span>{hardware ? `${hardware.cpu_percent}%` : 'N/A'}</span>
            </div>
            <div className="col-span-2 px-2 py-1 rounded bg-slate-900/40 flex justify-between">
              <span className="text-slate-400">GPU / CUDA</span>
              <span className="truncate max-w-[185px]" title={hardware?.gpu_name ?? '当前环境无独立物理 GPU'}>
                {hardware?.gpu_name
                  ? `${hardware.gpu_name} (${hardware.gpu_util_percent != null ? `${hardware.gpu_util_percent}%` : 'CUDA'})`
                  : 'N/A (无物理独显/浏览器沙盒)'}
              </span>
            </div>
          </div>
        </section>

        {/* 2. 全城核心运行状态快览 */}
        {metrics && (
          <section className="tf-card rounded-md p-2.5 space-y-2">
            <div className="font-semibold text-slate-300">全城宏观交通态势</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2 rounded bg-slate-900/40">
                <div className="text-[10px] text-slate-400">平均车速</div>
                <div className="text-sm font-mono font-bold text-blue-400">
                  {metrics.avg_speed_kmh} <span className="text-[10px] font-normal">km/h</span>
                </div>
              </div>
              <div className="p-2 rounded bg-slate-900/40">
                <div className="text-[10px] text-slate-400">平均等待延误</div>
                <div className="text-sm font-mono font-bold text-amber-400">
                  {metrics.avg_wait_sec} <span className="text-[10px] font-normal">s</span>
                </div>
              </div>
              <div className="p-2 rounded bg-slate-900/40">
                <div className="text-[10px] text-slate-400">拥堵指数 (TCI)</div>
                <div className="text-sm font-mono font-bold text-orange-400">
                  {metrics.congestion_index} <span className="text-[10px] font-normal">/ 10</span>
                </div>
              </div>
              <div className="p-2 rounded bg-slate-900/40">
                <div className="text-[10px] text-slate-400">已完成行程</div>
                <div className="text-sm font-mono font-bold text-emerald-400">
                  {metrics.completed_trips} <span className="text-[10px] font-normal">辆</span>
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-400 flex justify-between pt-1 border-t border-slate-700/40 font-mono">
              <span>油耗: {metrics.fuel_liters} L</span>
              <span>碳排: {metrics.co2_kg} kg</span>
            </div>
          </section>
        )}

        {/* 2.5 快速锁定在途/特种车辆（支持 3D 场景点击或此处一键锁定跟拍） */}
        {quickVehicles.length > 0 && (
          <section className="tf-card rounded-md p-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-300 flex items-center gap-1.5">
                <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
                快速锁定在途/特种车辆
              </span>
              <span className="text-[10px] text-slate-400">特种/公交优先</span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {quickVehicles.map((qv, idx) => {
                const isSel = selectedVehicleId === qv.id;
                return (
                  <button
                    key={qv.id}
                    id={`btn-quick-pick-vehicle-${idx}`}
                    type="button"
                    onClick={() => selectVehicle(qv.id, null)}
                    className={`px-2 py-1 rounded text-[11px] flex items-center justify-between border transition ${
                      isSel
                        ? 'bg-cyan-600/30 border-cyan-400 text-cyan-200'
                        : qv.em === 1
                          ? 'bg-rose-950/40 border-rose-600/50 text-rose-200 hover:border-rose-400'
                          : 'bg-slate-900/50 border-slate-700/70 text-slate-300 hover:border-cyan-500'
                    }`}
                  >
                    <span className="truncate font-mono">{qv.id}</span>
                    <span className="text-[10px] opacity-85 shrink-0 ml-1">
                      {KIND_LABELS_ZH[qv.k] ?? qv.k}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 3. 选中车辆实时遥测卡片（点击 3D 场景或上方快捷列表触发） */}
        {selectedVehicleId && (
          <section id="selected-vehicle-telemetry-card" className="tf-card rounded-md p-2.5 space-y-2 border-cyan-500/60">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-cyan-400 flex items-center gap-1.5">
                <Car className="w-3.5 h-3.5" />
                选中车辆遥测 · {selectedVehicleId}
              </span>
              <div className="flex items-center gap-1">
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px]">
                  {selectedVehicleDetail?.label_zh ?? '追踪中'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    selectVehicle(null, null);
                    setCameraMode('isometric_45');
                  }}
                  className="p-0.5 rounded hover:bg-slate-700/60 text-slate-400"
                  title="取消锁定"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>

            {selectedVehicleDetail ? (
              <>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono">
                  <div>实时车速: <b className="text-slate-100">{selectedVehicleDetail.speed_kmh} km/h</b></div>
                  <div>加速度: <b>{selectedVehicleDetail.accel} m/s²</b></div>
                  <div>起点门户: <b>{selectedVehicleDetail.origin_node}</b></div>
                  <div>目的地: <b className="text-cyan-300">{selectedVehicleDetail.dest_node}</b></div>
                  <div>已行驶: <b>{selectedVehicleDetail.distance_traveled_m} m</b></div>
                  <div>剩余里程: <b>{selectedVehicleDetail.remaining_distance_m} m</b></div>
                  <div>当前等待: <b className="text-amber-400">{selectedVehicleDetail.wait_time_sec} s</b></div>
                  <div>停车/重路由: <b>{selectedVehicleDetail.stop_count} / {selectedVehicleDetail.reroute_count}</b></div>
                </div>
                <div className="text-[11px] text-slate-400">
                  预计路线 ({selectedVehicleDetail.route.length} 段，已在 3D 路面高亮显示)：
                  <div className="mt-1 p-1.5 rounded bg-slate-950/60 font-mono text-[10px] max-h-14 overflow-y-auto break-all">
                    {selectedVehicleDetail.route.join(' → ')}
                  </div>
                </div>
              </>
            ) : (
              <div className="text-[11px] text-slate-400">正在同步单车轨迹属性...</div>
            )}

            <div className="flex gap-1.5 pt-1">
              <button
                id="btn-follow-selected-vehicle"
                type="button"
                onClick={() => setCameraMode('follow_vehicle')}
                className="flex-1 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium flex items-center justify-center gap-1"
              >
                <Navigation className="w-3 h-3" />
                追尾跟随 (F)
              </button>
              <button
                id="btn-fpv-selected-vehicle"
                type="button"
                onClick={() => setCameraMode('driver_fpv')}
                className="flex-1 py-1.5 rounded bg-cyan-700 hover:bg-cyan-600 text-white font-medium flex items-center justify-center gap-1"
              >
                <Eye className="w-3 h-3" />
                第一人称驾驶
              </button>
            </div>
          </section>
        )}

        {/* 4. 选中信号交叉口实时配时与快捷相位接管 */}
        {selectedNode && nodeSignal && (
          <section className="tf-card rounded-md p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5 truncate">
                <TrafficCone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">{selectedNode.name}</span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  nodeSignal.stage === 'GREEN'
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : nodeSignal.stage === 'YELLOW'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-red-500/20 text-red-400'
                }`}
              >
                {nodeSignal.stage} · {nodeSignal.elapsed}s
              </span>
            </div>

            <div className="text-[11px] text-slate-400 space-y-1">
              <div>当前放行：<b className="text-slate-200">{nodeSignal.phase_name}</b></div>
              <div className="flex justify-between font-mono">
                <span>周期: {nodeSignal.cycle_time}s</span>
                <span>相位差: {nodeSignal.offset}s</span>
                <span>模式: {nodeSignal.mode === 'manual' ? '人工锁定' : '智能自动'}</span>
              </div>
              <div className="text-[10px] text-cyan-400 truncate">
                切换原因：{nodeSignal.last_reason}
              </div>
            </div>

            {/* 快捷手动切相按钮组（自动经过最小绿灯+黄灯+全红过渡） */}
            <div className="grid grid-cols-2 gap-1 pt-1">
              {selectedNode.signal_plan?.phases
                .filter((p) => p.enabled)
                .map((ph) => (
                  <button
                    key={ph.phase_id}
                    type="button"
                    onClick={() => void handleQuickManualPhase(ph.phase_id)}
                    className={`px-2 py-1 rounded text-[11px] text-left truncate border transition ${
                      nodeSignal.current_phase_id === ph.phase_id
                        ? 'bg-emerald-600/30 border-emerald-500 text-emerald-200'
                        : 'bg-slate-900/50 border-slate-700 hover:border-blue-500'
                    }`}
                  >
                    P{ph.phase_id}: {ph.name_zh}
                  </button>
                ))}
            </div>

            <div className="flex gap-1.5 pt-1">
              <button
                id="btn-open-signal-editor"
                type="button"
                onClick={() => openTimingModal(selectedNode.id)}
                className="flex-1 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium flex items-center justify-center gap-1"
              >
                <Sliders className="w-3.5 h-3.5" />
                可视化配时编辑器
              </button>
              {nodeSignal.mode === 'manual' && (
                <button
                  type="button"
                  onClick={() => void handleRestoreAuto()}
                  className="px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium"
                >
                  恢复自动
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
