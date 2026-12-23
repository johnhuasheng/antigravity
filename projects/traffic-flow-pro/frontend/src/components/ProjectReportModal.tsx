import { useEffect, useState } from 'react';
import {
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  Pause,
  Play,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import { useSimStore } from '../store/useSimStore';
import type { CityMap, SimMetrics } from '../types/simulation';
import { apiDownloadReport, apiGet, apiPost } from '../utils/api';

interface ReplayFrameItem {
  sim_time: number;
  clock: string;
  vehicle_count: number;
  metrics: SimMetrics;
}

interface ExperimentRow {
  id: number;
  title: string;
  map_name: string;
  algorithm: string;
  seed: number;
  duration_sim_sec: number;
  completed_trips: number;
  avg_speed_kmh: number;
  avg_wait_sec: number;
  congestion_index: number;
  total_co2_kg: number;
  created_at: string;
}

/**
 * 项目管理、仿真时间轴回放、历史实验记录对比与多格式实验报告导出弹窗（PDF/Word 内置真实演化曲线图）。
 */
export function ProjectReportModal() {
  const open = useSimStore((s) => s.reportModalOpen);
  const setReportModalOpen = useSimStore((s) => s.setReportModalOpen);
  const storeProjectsList = useSimStore((s) => s.projectsList);
  const worldMeta = useSimStore((s) => s.worldMeta);
  const metricsHistory = useSimStore((s) => s.metricsHistory);
  const activeMap = useSimStore((s) => s.activeMap);
  const benchmarkComparisons = useSimStore((s) => s.benchmarkComparisons);
  const setActiveMap = useSimStore((s) => s.setActiveMap);

  const [projName, setProjName] = useState('星海湾智慧信控优化实验项目');
  const [projDesc, setProjDesc] = useState('包含路网拓扑、信号配时与实时交通运行序列');
  const [msg, setMsg] = useState('');

  const [replayFrames, setReplayFrames] = useState<ReplayFrameItem[]>([]);
  const [experiments, setExperiments] = useState<ExperimentRow[]>([]);
  const [localProjects, setLocalProjects] = useState<Array<Record<string, unknown>>>([]);
  const [scrubIdx, setScrubIdx] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);

  const refreshReplayAndHistory = async () => {
    try {
      const data = await apiGet<{
        replay_frames: ReplayFrameItem[];
        experiments: ExperimentRow[];
        projects: Array<Record<string, unknown>>;
      }>('/api/replay');
      const frames = data.replay_frames ?? [];
      if (frames.length > 0) {
        setReplayFrames(frames);
        setScrubIdx(frames.length - 1);
      }
      setExperiments(data.experiments ?? []);
      setLocalProjects(data.projects ?? []);
    } catch {
      // 保持本地实时录制的 metricsHistory 展示
    }
  };

  useEffect(() => {
    if (open) {
      if (replayFrames.length === 0 && metricsHistory.length > 0) {
        const localFrames: ReplayFrameItem[] = metricsHistory.map((m) => ({
          sim_time: m.sim_time,
          clock: m.clock,
          vehicle_count: m.active_vehicles,
          metrics: m,
        }));
        setReplayFrames(localFrames);
        setScrubIdx(localFrames.length - 1);
      }
      void refreshReplayAndHistory();
    } else {
      setReplayPlaying(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !replayPlaying || replayFrames.length <= 1) return;
    const timer = window.setInterval(() => {
      setScrubIdx((prev) => {
        if (prev + 1 >= replayFrames.length) {
          setReplayPlaying(false);
          return replayFrames.length - 1;
        }
        return prev + 1;
      });
    }, 350);
    return () => window.clearInterval(timer);
  }, [open, replayPlaying, replayFrames.length]);

  if (!open) return null;

  const effectiveFrames: ReplayFrameItem[] =
    replayFrames.length > 0
      ? replayFrames
      : metricsHistory.map((m) => ({
          sim_time: m.sim_time,
          clock: m.clock,
          vehicle_count: m.active_vehicles,
          metrics: m,
        }));

  const projectsToRender = localProjects.length > 0 ? localProjects : storeProjectsList;
  const activeFrame = effectiveFrames[Math.min(scrubIdx, Math.max(0, effectiveFrames.length - 1))];

  const handleSaveProject = async () => {
    const res = await apiPost<{ id: number; name: string }>('/api/projects/save', {
      name: projName,
      description: projDesc,
    });
    setMsg(`✓ 项目「${res.name}」已保存至 SQLite 本地工程库 (#${res.id})`);
    await refreshReplayAndHistory();
  };

  const handleLoadProject = async (id: number) => {
    const res = await apiPost<{ loaded: string; active_map: CityMap }>(`/api/projects/load/${id}`);
    setActiveMap(res.active_map);
    setMsg(`✓ 已成功恢复项目「${res.loaded}」`);
  };

  const triggerDownload = async (fmt: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'json') => {
    try {
      await apiDownloadReport(fmt);
      setMsg(`✓ 已生成并下载最新 ${fmt.toUpperCase()} 实验报告`);
    } catch (err) {
      setMsg(`导出失败：${(err as Error).message}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="tf-panel w-full max-w-4xl rounded-lg shadow-2xl flex flex-col overflow-hidden max-h-[90vh]">
        <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              项目存档、仿真过程回放与多格式实验报告中心
            </h2>
            <p className="text-xs text-slate-400">
              所有回放关键帧、历史实验对比表及导出报告图表均取自真实仿真轨迹与同种子对照实验
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void refreshReplayAndHistory()}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs flex items-center gap-1"
              title="刷新最新录制关键帧与实验库"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              刷新
            </button>
            <button
              id="btn-close-report-modal"
              type="button"
              onClick={() => setReportModalOpen(false)}
              className="p-1.5 rounded hover:bg-slate-700/50 text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          {/* 1. 一键导出多格式真实实验报告 */}
          <section className="tf-card rounded-md p-3 space-y-2.5">
            <div className="font-semibold text-slate-200">
              导出当前仿真实验报告（累计仿真: {worldMeta?.sim_time ?? 0}s · 已完成行程: {worldMeta?.metrics?.completed_trips ?? 0} 辆 · 对比实验组: {benchmarkComparisons.length} 组）
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(
                [
                  { fmt: 'pdf', label: 'PDF 实验报告', sub: '内嵌矢量曲线对比图' },
                  { fmt: 'docx', label: 'Word 实验报告', sub: '内嵌高清曲线 .docx' },
                  { fmt: 'xlsx', label: 'Excel 数据簿', sub: '多工作表 .xlsx' },
                  { fmt: 'csv', label: 'CSV 原始数据', sub: '全量时间序列' },
                  { fmt: 'json', label: 'JSON 项目文件', sub: '完整地图与参数' },
                ] as const
              ).map((item) => (
                <button
                  key={item.fmt}
                  id={`btn-export-${item.fmt}`}
                  type="button"
                  onClick={() => triggerDownload(item.fmt)}
                  className="tf-card hover:border-emerald-500 p-2.5 rounded flex flex-col items-center text-center gap-1 transition"
                >
                  {item.fmt === 'xlsx' || item.fmt === 'csv' ? (
                    <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
                  ) : item.fmt === 'json' ? (
                    <Download className="w-5 h-5 text-cyan-400" />
                  ) : (
                    <FileText className="w-5 h-5 text-blue-400" />
                  )}
                  <span className="font-semibold text-slate-100">{item.label}</span>
                  <span className="text-[10px] text-slate-400">{item.sub}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 2. 仿真过程时间轴回放检视器 (Simulation Replay Scrubber) */}
          <section className="tf-card rounded-md p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                仿真过程时间轴回放（已录制 {effectiveFrames.length} 个关键帧）
              </span>
              {effectiveFrames.length > 1 && (
                <button
                  id="btn-replay-toggle"
                  type="button"
                  onClick={() => {
                    if (!replayPlaying && scrubIdx >= effectiveFrames.length - 1) {
                      setScrubIdx(0);
                    }
                    setReplayPlaying((p) => !p);
                  }}
                  className="px-2.5 py-1 rounded bg-cyan-700 hover:bg-cyan-600 text-white font-medium flex items-center gap-1"
                >
                  {replayPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {replayPlaying ? '暂停回放' : '自动回放'}
                </button>
              )}
            </div>

            {activeFrame ? (
              <>
                <input
                  id="input-replay-scrubber"
                  type="range"
                  min={0}
                  max={Math.max(0, effectiveFrames.length - 1)}
                  value={Math.min(scrubIdx, Math.max(0, effectiveFrames.length - 1))}
                  onChange={(e) => {
                    setReplayPlaying(false);
                    setScrubIdx(Number(e.target.value));
                  }}
                  className="w-full accent-cyan-500 cursor-pointer"
                />
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 font-mono text-[11px]">
                  <div className="p-1.5 rounded bg-slate-900/50">
                    <div className="text-[10px] text-slate-400">回放时刻 / 时钟</div>
                    <div className="font-bold text-cyan-300">
                      {activeFrame.sim_time}s ({activeFrame.clock})
                    </div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-900/50">
                    <div className="text-[10px] text-slate-400">在途车辆</div>
                    <div className="font-bold text-slate-100">{activeFrame.vehicle_count} 辆</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-900/50">
                    <div className="text-[10px] text-slate-400">平均车速</div>
                    <div className="font-bold text-emerald-400">{activeFrame.metrics.avg_speed_kmh} km/h</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-900/50">
                    <div className="text-[10px] text-slate-400">平均等待</div>
                    <div className="font-bold text-amber-400">{activeFrame.metrics.avg_wait_sec} s</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-900/50">
                    <div className="text-[10px] text-slate-400">排队总数</div>
                    <div className="font-bold text-orange-400">{activeFrame.metrics.queue_length} 辆</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-900/50">
                    <div className="text-[10px] text-slate-400">完成行程 / TCI</div>
                    <div className="font-bold text-blue-300">
                      {activeFrame.metrics.completed_trips} / {activeFrame.metrics.congestion_index}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-slate-400">正在录制仿真关键帧（每 4 仿真秒自动采样保存一次）...</div>
            )}
          </section>

          {/* 3. SQLite 历史实验记录对比库 */}
          <section className="tf-card rounded-md p-3 space-y-2">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-blue-400" />
              历史实验记录库与多算法成绩对比（共 {experiments.length} 条持久化记录）
            </div>
            {experiments.length === 0 ? (
              <div className="text-slate-400">
                暂无历史对比实验记录，可在左侧「智能算法」栏点击「同随机种子多算法公平对比实验」自动生成并入库。
              </div>
            ) : (
              <div className="overflow-x-auto max-h-40 overflow-y-auto">
                <table className="w-full text-left border-collapse font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-700/60 text-slate-400">
                      <th className="py-1 pr-2">实验标题</th>
                      <th className="py-1 px-2">种子/时长</th>
                      <th className="py-1 px-2">完成(辆)</th>
                      <th className="py-1 px-2">均速(km/h)</th>
                      <th className="py-1 px-2">等待(s)</th>
                      <th className="py-1 px-2">TCI</th>
                      <th className="py-1 pl-2">CO2(kg)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {experiments.map((ex) => (
                      <tr key={ex.id} className="border-b border-slate-800/60 hover:bg-slate-800/40">
                        <td className="py-1 pr-2 font-sans text-slate-200 truncate max-w-[200px]" title={ex.title}>
                          {ex.title}
                        </td>
                        <td className="py-1 px-2 text-slate-400">
                          #{ex.seed} · {ex.duration_sim_sec}s
                        </td>
                        <td className="py-1 px-2 text-emerald-400">{ex.completed_trips}</td>
                        <td className="py-1 px-2 text-blue-300">{ex.avg_speed_kmh}</td>
                        <td className="py-1 px-2 text-amber-300">{ex.avg_wait_sec}</td>
                        <td className="py-1 px-2 text-orange-300">{ex.congestion_index}</td>
                        <td className="py-1 pl-2 text-slate-300">{ex.total_co2_kg}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 4. 保存当前项目到 SQLite & 最近项目恢复 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <section className="tf-card rounded-md p-3 space-y-2">
              <div className="font-semibold text-slate-200">保存当前工程状态（地图: {activeMap?.name}）</div>
              <input
                type="text"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="项目名称"
                className="tf-input w-full px-2.5 py-1.5 rounded"
              />
              <input
                type="text"
                value={projDesc}
                onChange={(e) => setProjDesc(e.target.value)}
                placeholder="备注说明"
                className="tf-input w-full px-2.5 py-1.5 rounded"
              />
              <button
                id="btn-save-project"
                type="button"
                onClick={() => void handleSaveProject()}
                className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                保存项目存档（支持后台自动 Autosave）
              </button>
            </section>

            <section className="tf-card rounded-md p-3 space-y-2">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                最近使用与自动保存项目 ({projectsToRender.length})
              </div>
              {projectsToRender.length === 0 ? (
                <div className="text-slate-400">暂无存档记录，点击左侧保存即可创建。</div>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {projectsToRender.map((pr, idx) => (
                    <div
                      key={idx}
                      className="px-2.5 py-1.5 rounded bg-slate-900/50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-200 truncate">{String(pr.name)}</div>
                        <div className="text-[10px] text-slate-400 truncate">
                          地图: {String(pr.map_id)} · 算法: {String(pr.algorithm)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleLoadProject(Number(pr.id))}
                        className="px-2.5 py-1 rounded bg-slate-700 hover:bg-blue-600 text-white shrink-0"
                      >
                        加载恢复
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {msg && (
            <div className="px-3 py-2 rounded bg-emerald-950/60 border border-emerald-600/40 text-emerald-300">
              {msg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
