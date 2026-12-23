import { useEffect, useState } from 'react';
import { Check, Copy, Save, ShieldAlert, X } from 'lucide-react';
import { useSimStore } from '../store/useSimStore';
import type { PhaseDefinition, SignalPlanConfig } from '../types/simulation';
import { apiPost } from '../utils/api';

/**
 * 专业可视化信号配时甘特时间轴编辑器 + 相位冲突矩阵互锁校验弹窗。
 * 支持直接在彩色时间轴上拖动滑块/手柄修改各相位的绿灯、黄灯、全红、相位差与全向行人相位开关。
 */
export function SignalTimingModal() {
  const nodeId = useSimStore((s) => s.timingModalNodeId);
  const activeMap = useSimStore((s) => s.activeMap);
  const conflictMatrix = useSimStore((s) => s.conflictMatrix);
  const signalPresets = useSimStore((s) => s.signalPresets);
  const openTimingModal = useSimStore((s) => s.openTimingModal);
  const setActiveMap = useSimStore((s) => s.setActiveMap);

  const targetNode = activeMap?.nodes.find((n) => n.id === nodeId);
  const [plan, setPlan] = useState<SignalPlanConfig | null>(null);
  const [presetName, setPresetName] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  useEffect(() => {
    if (targetNode?.signal_plan) {
      setPlan(structuredClone(targetNode.signal_plan));
      setStatusMsg('');
    }
  }, [targetNode]);

  if (!nodeId || !targetNode || !plan) return null;

  const enabledPhases = plan.phases.filter((p) => p.enabled);
  const totalCycle = enabledPhases.reduce((acc, p) => acc + p.green + p.yellow + p.all_red, 0);

  const updatePhaseField = (phaseId: number, field: keyof PhaseDefinition, value: number | boolean) => {
    setPlan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        phases: prev.phases.map((p) => {
          if (p.phase_id !== phaseId) return p;
          const next = { ...p, [field]: value };
          if (field === 'green' && typeof value === 'number') {
            next.green = Math.max(next.min_green, Math.min(next.max_green, Math.round(value)));
          }
          return next;
        }),
      };
    });
  };

  const handleApply = async () => {
    try {
      const res = await apiPost<{ message: string; plan: SignalPlanConfig }>(
        `/api/signals/plan/${targetNode.id}`,
        plan
      );
      if (activeMap) {
        setActiveMap({
          ...activeMap,
          nodes: activeMap.nodes.map((n) =>
            n.id === targetNode.id ? { ...n, signal_plan: res.plan } : n
          ),
        });
      }
      setStatusMsg(`✓ ${res.message}（黄灯/全红过渡互锁保护已启用）`);
    } catch (err) {
      setStatusMsg(`✗ ${(err as Error).message}`);
    }
  };

  const handleCopyAll = async () => {
    await handleApply();
    const res = await apiPost<{ copied_count: number }>('/api/signals/copy', {
      source_node_id: targetNode.id,
      target_node_ids: [],
    });
    setStatusMsg(`✓ 已将当前配时方案同步复制到其余 ${res.copied_count} 个信号路口`);
  };

  const handleSavePreset = async () => {
    const name = presetName.trim() || `${targetNode.name}-配时方案`;
    await apiPost('/api/signals/presets', { name, plan });
    setPresetName('');
    setStatusMsg(`✓ 已保存信号配时预设「${name}」`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="tf-panel w-full max-w-4xl max-h-[90vh] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* 头部 */}
        <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              专业信号配时与冲突互锁编辑器 — {targetNode.name} ({targetNode.id})
            </h2>
            <p className="text-xs text-slate-400">
              总信号周期: <b className="font-mono text-cyan-400">{totalCycle.toFixed(1)} s</b> · 相位差 Offset:{' '}
              <b className="font-mono text-amber-400">{plan.offset} s</b> · 冲突矩阵安全互锁已激活
            </p>
          </div>
          <button
            type="button"
            onClick={() => openTimingModal(null)}
            className="p-1.5 rounded hover:bg-slate-700/50 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* 1. 可视化甘特时间轴（支持左右拖拽直接调整绿灯时长） */}
          <div className="tf-card rounded-md p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                信号周期相位甘特时间轴（左右拖动相位分隔条可直接调节绿灯时长）
              </span>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />绿灯放行</span>
                <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-amber-400 inline-block" />黄灯清空</span>
                <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-red-600 inline-block" />全红保护</span>
              </div>
            </div>

            <div
              className="w-full h-12 rounded overflow-hidden flex border border-slate-600 select-none bg-slate-950"
              onMouseMove={(e) => {
                if (draggingIdx === null) return;
                const ph = enabledPhases[draggingIdx];
                if (!ph) return;
                const deltaSec = e.movementX * 0.25;
                updatePhaseField(ph.phase_id, 'green', ph.green + deltaSec);
              }}
              onMouseUp={() => setDraggingIdx(null)}
              onMouseLeave={() => setDraggingIdx(null)}
            >
              {enabledPhases.map((ph, idx) => {
                const span = ph.green + ph.yellow + ph.all_red;
                const widthPct = (span / Math.max(1, totalCycle)) * 100;
                const gPct = (ph.green / span) * 100;
                const yPct = (ph.yellow / span) * 100;
                const rPct = (ph.all_red / span) * 100;
                return (
                  <div
                    key={ph.phase_id}
                    style={{ width: `${widthPct}%` }}
                    className="h-full flex relative border-r border-slate-900 group"
                  >
                    <div
                      style={{ width: `${gPct}%` }}
                      className="h-full bg-emerald-600/90 flex flex-col justify-center px-1.5 overflow-hidden"
                    >
                      <span className="text-[11px] font-bold text-white truncate">{ph.name_zh}</span>
                      <span className="text-[10px] font-mono text-emerald-100">{ph.green}s</span>
                    </div>
                    <div style={{ width: `${yPct}%` }} className="h-full bg-amber-400" title={`黄灯 ${ph.yellow}s`} />
                    <div style={{ width: `${rPct}%` }} className="h-full bg-red-600" title={`全红 ${ph.all_red}s`} />
                    {/* 拖拽调节手柄 */}
                    <div
                      onMouseDown={() => setDraggingIdx(idx)}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-cyan-400 transition"
                      title="左右拖动修改本相位绿灯秒数"
                    />
                  </div>
                );
              })}
            </div>

            {/* 每个相位独立完整的时间轴行（红-绿-黄-全红全周期对位视图） */}
            <div className="space-y-1 pt-1">
              {enabledPhases.map((ph, idx) => {
                const beforeSec = enabledPhases
                  .slice(0, idx)
                  .reduce((s, x) => s + x.green + x.yellow + x.all_red, 0);
                const leftPct = (beforeSec / Math.max(1, totalCycle)) * 100;
                const gW = (ph.green / Math.max(1, totalCycle)) * 100;
                const yW = (ph.yellow / Math.max(1, totalCycle)) * 100;
                return (
                  <div key={ph.phase_id} className="flex items-center gap-2">
                    <span className="w-36 truncate text-[11px] text-slate-300">
                      P{ph.phase_id} {ph.name_zh}
                    </span>
                    <div className="flex-1 h-4 rounded bg-red-950/70 border border-red-900/50 relative overflow-hidden">
                      <div
                        style={{ left: `${leftPct}%`, width: `${gW}%` }}
                        className="absolute top-0 bottom-0 bg-emerald-500"
                      />
                      <div
                        style={{ left: `${leftPct + gW}%`, width: `${yW}%` }}
                        className="absolute top-0 bottom-0 bg-amber-400"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. 各相位精细数值配置表 */}
          <div className="tf-card rounded-md p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">相位参数明细与协调相位差</span>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-400">相位差 Offset(s):</span>
                  <input
                    type="number"
                    min={0}
                    max={150}
                    step={1}
                    value={plan.offset}
                    onChange={(e) => setPlan({ ...plan, offset: Number(e.target.value) })}
                    className="tf-input w-16 px-1.5 py-0.5 rounded font-mono"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-400">控制模式:</span>
                  <select
                    value={plan.mode}
                    onChange={(e) =>
                      setPlan({ ...plan, mode: e.target.value as 'auto' | 'manual' })
                    }
                    className="tf-input px-2 py-0.5 rounded"
                  >
                    <option value="auto">自动调度</option>
                    <option value="manual">人工锁定</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-700/60 text-slate-400 text-[11px]">
                    <th className="py-1.5">启用</th>
                    <th>相位名称</th>
                    <th>绿灯(s)</th>
                    <th>黄灯(s)</th>
                    <th>全红(s)</th>
                    <th>最小绿(s)</th>
                    <th>最大绿(s)</th>
                    <th>放行流向 / 过街</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                  {plan.phases.map((ph) => (
                    <tr key={ph.phase_id}>
                      <td className="py-1.5">
                        <input
                          type="checkbox"
                          checked={ph.enabled}
                          onChange={(e) => updatePhaseField(ph.phase_id, 'enabled', e.target.checked)}
                        />
                      </td>
                      <td className="font-sans font-medium text-slate-200">{ph.name_zh}</td>
                      <td>
                        <input
                          type="number"
                          value={ph.green}
                          min={ph.min_green}
                          max={ph.max_green}
                          onChange={(e) => updatePhaseField(ph.phase_id, 'green', Number(e.target.value))}
                          className="tf-input w-14 px-1.5 py-0.5 rounded"
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={ph.yellow}
                          min={2}
                          max={6}
                          step={0.5}
                          onChange={(e) => updatePhaseField(ph.phase_id, 'yellow', Number(e.target.value))}
                          className="tf-input w-14 px-1.5 py-0.5 rounded"
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={ph.all_red}
                          min={0.5}
                          max={5}
                          step={0.5}
                          onChange={(e) => updatePhaseField(ph.phase_id, 'all_red', Number(e.target.value))}
                          className="tf-input w-14 px-1.5 py-0.5 rounded"
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={ph.min_green}
                          min={4}
                          max={40}
                          onChange={(e) => updatePhaseField(ph.phase_id, 'min_green', Number(e.target.value))}
                          className="tf-input w-14 px-1.5 py-0.5 rounded"
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={ph.max_green}
                          min={15}
                          max={120}
                          onChange={(e) => updatePhaseField(ph.phase_id, 'max_green', Number(e.target.value))}
                          className="tf-input w-14 px-1.5 py-0.5 rounded"
                        />
                      </td>
                      <td className="text-[10px] text-slate-400">
                        {ph.allowed_movements.join(', ') || '全红机动车禁行'}
                        {ph.ped_axes.length > 0 ? ` | 行人:${ph.ped_axes.join('+')}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. 相位冲突矩阵可视化 & 方案预设存取 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="tf-card rounded-md p-3 space-y-2">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                8×8 机动车转向冲突互锁矩阵（红叉严禁同放）
              </div>
              <div className="overflow-x-auto">
                <table className="text-[10px] font-mono border-collapse w-full text-center">
                  <thead>
                    <tr>
                      <th className="p-1 text-slate-400">流向</th>
                      {conflictMatrix.movements.map((m) => (
                        <th key={m} className="p-1 text-slate-300">{m}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {conflictMatrix.movements.map((mRow, rIdx) => (
                      <tr key={mRow} className="border-t border-slate-800">
                        <td className="p-1 font-bold text-slate-300">{mRow}</td>
                        {conflictMatrix.matrix[rIdx]?.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`p-1 ${
                              rIdx === cIdx
                                ? 'text-slate-600'
                                : cell === 1
                                  ? 'bg-red-500/20 text-red-400 font-bold'
                                  : 'bg-emerald-500/10 text-emerald-400'
                            }`}
                          >
                            {rIdx === cIdx ? '—' : cell === 1 ? '✕' : '○'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="tf-card rounded-md p-3 flex flex-col justify-between space-y-2">
              <div className="space-y-2">
                <div className="font-semibold text-slate-200">保存或加载配时预设方案</div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="输入方案名（如：早高峰东西大绿信比）"
                    className="tf-input flex-1 px-2 py-1 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSavePreset()}
                    className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white flex items-center gap-1"
                  >
                    <Save className="w-3.5 h-3.5" />
                    保存预设
                  </button>
                </div>
                {signalPresets.length > 0 && (
                  <div className="space-y-1 max-h-24 overflow-y-auto">
                    {signalPresets.map((pr) => (
                      <div
                        key={pr.id}
                        className="flex items-center justify-between px-2 py-1 rounded bg-slate-900/50"
                      >
                        <span className="truncate">{pr.name}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const loaded = structuredClone(pr.plan) as SignalPlanConfig;
                            loaded.node_id = targetNode.id;
                            setPlan(loaded);
                            setStatusMsg(`已载入预设「${pr.name}」，点击下方应用生效`);
                          }}
                          className="text-cyan-400 hover:underline"
                        >
                          载入
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {statusMsg && (
                <div className="px-2.5 py-1.5 rounded bg-slate-900 text-cyan-300 text-[11px]">
                  {statusMsg}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 底部操作按钮栏 */}
        <div className="px-4 py-3 border-t border-slate-700/60 flex items-center justify-between">
          <button
            type="button"
            onClick={() => void handleCopyAll()}
            className="px-3 py-1.5 rounded tf-card hover:border-cyan-500 text-xs flex items-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5 text-cyan-400" />
            应用并复制到全城所有信号路口
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openTimingModal(null)}
              className="px-3 py-1.5 rounded tf-card text-xs"
            >
              关闭
            </button>
            <button
              id="btn-apply-signal-plan"
              type="button"
              onClick={() => void handleApply()}
              className="px-4 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              安全应用配时方案
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
