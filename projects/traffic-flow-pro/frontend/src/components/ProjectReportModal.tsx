import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, FolderOpen, Save, X } from 'lucide-react';
import { useSimStore } from '../store/useSimStore';
import type { CityMap } from '../types/simulation';
import { apiPost } from '../utils/api';

/**
 * 项目管理、历史存档与多格式实验报告导出弹窗（支持 PDF / Word / Excel / CSV / JSON 真实仿真数据导出）。
 */
export function ProjectReportModal() {
  const open = useSimStore((s) => s.reportModalOpen);
  const setReportModalOpen = useSimStore((s) => s.setReportModalOpen);
  const projectsList = useSimStore((s) => s.projectsList);
  const worldMeta = useSimStore((s) => s.worldMeta);
  const activeMap = useSimStore((s) => s.activeMap);
  const benchmarkComparisons = useSimStore((s) => s.benchmarkComparisons);
  const setActiveMap = useSimStore((s) => s.setActiveMap);

  const [projName, setProjName] = useState('星海湾智慧信控优化实验项目');
  const [projDesc, setProjDesc] = useState('包含路网拓扑、信号配时与实时交通运行序列');
  const [msg, setMsg] = useState('');

  if (!open) return null;

  const handleSaveProject = async () => {
    const res = await apiPost<{ id: number; name: string }>('/api/projects/save', {
      name: projName,
      description: projDesc,
    });
    setMsg(`✓ 项目「${res.name}」已保存至 SQLite 本地工程库 (#${res.id})`);
  };

  const handleLoadProject = async (id: number) => {
    const res = await apiPost<{ loaded: string; active_map: CityMap }>(`/api/projects/load/${id}`);
    setActiveMap(res.active_map);
    setMsg(`✓ 已成功恢复项目「${res.loaded}」`);
  };

  const triggerDownload = (fmt: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'json') => {
    window.open(`/api/reports/export/${fmt}`, '_blank');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="tf-panel w-full max-w-3xl rounded-lg shadow-2xl flex flex-col overflow-hidden max-h-[88vh]">
        <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              项目存档管理与多格式专业实验报告中心
            </h2>
            <p className="text-xs text-slate-400">
              所有导出报告均取自当前真实仿真运行序列与同随机种子多算法对比数据
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReportModalOpen(false)}
            className="p-1.5 rounded hover:bg-slate-700/50 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          {/* 1. 一键导出多格式真实实验报告 */}
          <section className="tf-card rounded-md p-3 space-y-2.5">
            <div className="font-semibold text-slate-200">
              导出当前仿真实验报告（当前累计仿真: {worldMeta?.sim_time ?? 0}s · 已完成行程: {worldMeta?.metrics?.completed_trips ?? 0} 辆 · 对比实验组: {benchmarkComparisons.length} 组）
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(
                [
                  { fmt: 'pdf', label: 'PDF 实验报告', sub: '中文排版表格' },
                  { fmt: 'docx', label: 'Word 实验报告', sub: '可编辑 .docx' },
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

          {/* 2. 保存当前项目到 SQLite */}
          <section className="tf-card rounded-md p-3 space-y-2">
            <div className="font-semibold text-slate-200">保存当前工程状态（地图: {activeMap?.name}）</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="项目名称"
                className="tf-input px-2.5 py-1.5 rounded"
              />
              <input
                type="text"
                value={projDesc}
                onChange={(e) => setProjDesc(e.target.value)}
                placeholder="备注说明"
                className="tf-input px-2.5 py-1.5 rounded"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSaveProject()}
              className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              保存项目存档（系统每分钟亦自动后台 Autosave）
            </button>
          </section>

          {/* 3. 最近保存与自动保存项目列表 */}
          <section className="tf-card rounded-md p-3 space-y-2">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              最近使用与自动保存项目
            </div>
            {projectsList.length === 0 ? (
              <div className="text-slate-400">暂无手动存档记录，点击上方保存即可创建。</div>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {projectsList.map((pr, idx) => (
                  <div
                    key={idx}
                    className="px-2.5 py-1.5 rounded bg-slate-900/50 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-medium text-slate-200">{String(pr.name)}</div>
                      <div className="text-[10px] text-slate-400">
                        地图: {String(pr.map_id)} · 算法: {String(pr.algorithm)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleLoadProject(Number(pr.id))}
                      className="px-2.5 py-1 rounded bg-slate-700 hover:bg-blue-600 text-white"
                    >
                      加载恢复
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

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
