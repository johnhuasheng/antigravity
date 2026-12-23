import { useState } from 'react';
import {
  BrainCircuit,
  ChevronLeft,
  Cpu,
  FolderKanban,
  MapPin,
  Pause,
  Play,
  Sliders,
  Sparkles,
  Square,
  Swords,
  TrafficCone,
  Zap,
} from 'lucide-react';
import { useSimStore } from '../store/useSimStore';
import type { CityMap, LeftSidebarTab, RLStatus } from '../types/simulation';
import { apiGet, apiPost } from '../utils/api';

const NAV_ITEMS: Array<{ id: LeftSidebarTab; label: string; shortLabel: string; Icon: typeof Cpu }> = [
  { id: 'algorithms', label: '智能调度算法实验室', shortLabel: '智能算法', Icon: Cpu },
  { id: 'signals', label: '红绿灯信号配时中心', shortLabel: '信号配时', Icon: TrafficCone },
  { id: 'editor', label: '城市道路与区域建设', shortLabel: '城市建设', Icon: MapPin },
  { id: 'events_campaigns', label: '突发事件与十关挑战', shortLabel: '事件关卡', Icon: Zap },
  { id: 'rl_center', label: 'AI 强化学习训练中心', shortLabel: '强化学习', Icon: BrainCircuit },
  { id: 'arena', label: '双城人机/算法竞技场', shortLabel: '人机竞技', Icon: Swords },
  { id: 'projects', label: '项目管理与实验报告', shortLabel: '实验报告', Icon: FolderKanban },
];

export function LeftActivitySidebar() {
  const activeTab = useSimStore((s) => s.activeLeftTab);
  const leftCollapsed = useSimStore((s) => s.leftCollapsed);
  const leftWidth = useSimStore((s) => s.leftWidth);
  const setActiveTab = useSimStore((s) => s.setActiveLeftTab);
  const setLeftCollapsed = useSimStore((s) => s.setLeftCollapsed);

  const algorithms = useSimStore((s) => s.algorithms);
  const worldMeta = useSimStore((s) => s.worldMeta);
  const activeMap = useSimStore((s) => s.activeMap);
  const eventsCatalog = useSimStore((s) => s.eventsCatalog);
  const campaigns = useSimStore((s) => s.campaigns);
  const activeCampaignProgress = useSimStore((s) => s.activeCampaignProgress);
  const rlStatus = useSimStore((s) => s.rlStatus);
  const editor2DMode = useSimStore((s) => s.editor2DMode);

  const selectNode = useSimStore((s) => s.selectNode);
  const openTimingModal = useSimStore((s) => s.openTimingModal);
  const setEditor2DMode = useSimStore((s) => s.setEditor2DMode);
  const setActiveMap = useSimStore((s) => s.setActiveMap);
  const setRlStatus = useSimStore((s) => s.setRlStatus);
  const setArenaSnapshot = useSimStore((s) => s.setArenaSnapshot);
  const setBenchmarkComparisons = useSimStore((s) => s.setBenchmarkComparisons);
  const setReportModalOpen = useSimStore((s) => s.setReportModalOpen);

  // 算法对比实验加载状态
  const [benchLoading, setBenchLoading] = useState(false);

  // 强化学习面板本地表单状态
  const [rlAlgo, setRlAlgo] = useState<'PPO' | 'DQN' | 'A2C'>('PPO');
  const [rlLr, setRlLr] = useState(0.0003);
  const [rlEpisodes, setRlEpisodes] = useState(4);
  const [rlWaitW, setRlWaitW] = useState(0.35);
  const [rlQueueW, setRlQueueW] = useState(0.45);
  const [rlThroughW, setRlThroughW] = useState(1.2);
  const [modelSaveName, setModelSaveName] = useState('ppo_cbd_v1');

  // 竞技场配对状态
  const [leftCtrl, setLeftCtrl] = useState('manual');
  const [rightCtrl, setRightCtrl] = useState('max_pressure');
  const [arenaSeed, setArenaSeed] = useState(2026);
  const [arenaDur, setArenaDur] = useState(90);

  // 城市建设宏观调节参数
  const [demandScale, setDemandScale] = useState(1.05);

  const currentAlgoId = worldMeta?.algorithm ?? 'queue_adaptive';
  const currentAlgoMeta = algorithms[currentAlgoId];

  const handleSwitchAlgo = async (algoId: string) => {
    await apiPost('/api/signals/algorithm', { algorithm_id: algoId });
  };

  const handleRunBenchmark = async () => {
    setBenchLoading(true);
    try {
      const res = await apiPost<{ results: Array<Record<string, unknown>> }>(
        '/api/experiments/benchmark',
        {
          algorithms: ['fixed_time', 'actuated', 'queue_adaptive', 'max_pressure', 'green_wave', 'fuzzy_logic'],
          duration_sec: 45,
          seed: worldMeta?.seed ?? 42,
        }
      );
      setBenchmarkComparisons(res.results);
    } finally {
      setBenchLoading(false);
    }
  };

  const handleImportSampleOsm = async () => {
    const res = await apiPost<{ active_map: CityMap }>('/api/maps/import-osm', {
      use_sample: true,
    });
    setActiveMap(res.active_map);
  };

  const handleStartRl = async (resume = false) => {
    const st = await apiPost<RLStatus>('/api/rl/start', {
      algo: rlAlgo,
      learning_rate: rlLr,
      episodes: rlEpisodes,
      episode_duration_sec: 80,
      demand_scale: 1.15,
      reward_weights: {
        wait_weight: rlWaitW,
        queue_weight: rlQueueW,
        throughput_weight: rlThroughW,
      },
      resume_existing: resume,
    });
    setRlStatus(st);
  };

  const refreshRl = async () => {
    const st = await apiGet<RLStatus>('/api/rl/status');
    setRlStatus(st);
  };

  return (
    <div className="h-full flex z-20 shrink-0">
      {/* 最左侧窄幅工业图标导航轨 */}
      <nav
        id="left-activity-rail"
        className="tf-panel w-[60px] h-full border-r flex flex-col items-center py-2 gap-1.5 shrink-0"
      >
        {NAV_ITEMS.map(({ id, label, shortLabel, Icon }) => {
          const active = activeTab === id && !leftCollapsed;
          return (
            <button
              key={id}
              id={`nav-tab-${id}`}
              type="button"
              onClick={() => {
                if (activeTab === id && !leftCollapsed) {
                  setLeftCollapsed(true);
                } else {
                  setActiveTab(id);
                }
              }}
              className={`w-12 py-1.5 rounded-md flex flex-col items-center gap-0.5 transition ${
                active
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
              }`}
              title={label}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] leading-tight font-medium whitespace-nowrap">
                {shortLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* 可折叠功能抽屉主体 */}
      {!leftCollapsed && (
        <aside
          id="left-drawer-panel"
          style={{ width: `${leftWidth}px` }}
          className="tf-panel h-full border-r flex flex-col overflow-hidden"
        >
          <div className="h-9 px-3 border-b border-slate-700/50 flex items-center justify-between shrink-0">
            <span className="text-xs font-semibold">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </span>
            <button
              type="button"
              onClick={() => setLeftCollapsed(true)}
              className="p-1 rounded hover:bg-slate-700/40 text-slate-400"
              title="折叠左侧工作台"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            {/* TAB 1: 八大智能交通控制算法实验室 */}
            {activeTab === 'algorithms' && (
              <>
                <div className="tf-card rounded-md p-2.5 space-y-2">
                  <div className="font-semibold text-slate-200">跟驰动力学与路径规划模型</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      aria-label="选择跟驰模型"
                      value={worldMeta?.car_following ?? 'IDM'}
                      onChange={(e) =>
                        void apiPost('/api/sim/config', { car_following: e.target.value })
                      }
                      className="tf-input px-1.5 py-1 rounded text-[11px]"
                    >
                      <option value="IDM">跟驰: IDM 模型</option>
                      <option value="Krauss">跟驰: Krauss</option>
                    </select>
                    <select
                      aria-label="选择寻路算法"
                      value={worldMeta?.routing_algo ?? 'astar'}
                      onChange={(e) =>
                        void apiPost('/api/sim/config', { routing_algo: e.target.value })
                      }
                      className="tf-input px-1.5 py-1 rounded text-[11px]"
                    >
                      <option value="astar">寻路: A* 启发式</option>
                      <option value="dijkstra">寻路: Dijkstra</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-300">切换实时交通信号控制算法 (8种)</div>
                  {Object.values(algorithms).map((alg) => {
                    const active = alg.id === currentAlgoId;
                    return (
                      <button
                        key={alg.id}
                        id={`btn-algo-${alg.id}`}
                        type="button"
                        onClick={() => void handleSwitchAlgo(alg.id)}
                        className={`w-full text-left p-2 rounded-md border transition ${
                          active
                            ? 'bg-blue-600/20 border-blue-500 text-slate-100'
                            : 'tf-card hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate">{alg.name_zh}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-400 whitespace-nowrap shrink-0">
                            {alg.category}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* 当前算法原理、公式、优缺点与同种子基准测试 */}
                {currentAlgoMeta && (
                  <div className="tf-card rounded-md p-2.5 space-y-2">
                    <div className="font-semibold text-cyan-400">{currentAlgoMeta.name_zh} · 算法档案</div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {currentAlgoMeta.principle}
                    </p>
                    <div className="p-2 rounded bg-slate-950/70 font-mono text-[10px] text-amber-300 overflow-x-auto">
                      {currentAlgoMeta.formula_latex}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      <b>适用场景：</b>{currentAlgoMeta.scenarios}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <b className="text-emerald-400">优势：</b>
                        <ul className="list-disc pl-3.5 text-slate-300">
                          {currentAlgoMeta.pros.map((p, i) => <li key={i}>{p}</li>)}
                        </ul>
                      </div>
                      <div>
                        <b className="text-orange-400">局限：</b>
                        <ul className="list-disc pl-3.5 text-slate-400">
                          {currentAlgoMeta.cons.map((c, i) => <li key={i}>{c}</li>)}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  id="btn-run-multi-benchmark"
                  type="button"
                  disabled={benchLoading}
                  onClick={() => void handleRunBenchmark()}
                  className="w-full py-2 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {benchLoading ? '正在同种子并行评估 6 大算法...' : '一键运行多算法同种子公平对比实验'}
                </button>
              </>
            )}

            {/* TAB 2: 全城红绿灯信号控制矩阵 */}
            {activeTab === 'signals' && (
              <div className="space-y-2">
                <div className="text-[11px] text-slate-400">
                  点击任意路口定位查看，或打开可视化甘特时间轴拖动调整配时（支持冲突互锁与黄灯平滑过渡）：
                </div>
                {activeMap?.nodes
                  .filter((n) => n.has_signal)
                  .map((nd) => {
                    const sig = worldMeta?.signals?.[nd.id];
                    return (
                      <div
                        key={nd.id}
                        className="tf-card rounded-md p-2 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => selectNode(nd.id)}
                          className="text-left min-w-0 flex-1"
                        >
                          <div className="font-semibold text-slate-200 truncate">{nd.name}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {sig?.phase_name ?? '初始化'} · {sig?.stage} ({sig?.elapsed ?? 0}s)
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            selectNode(nd.id);
                            openTimingModal(nd.id);
                          }}
                          className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] flex items-center gap-1 shrink-0"
                        >
                          <Sliders className="w-3 h-3" />
                          配时
                        </button>
                      </div>
                    );
                  })}
              </div>
            )}

            {/* TAB 3: 城市道路规划编辑器 & OSM 真实路网导入 */}
            {activeTab === 'editor' && (
              <div className="space-y-3">
                <div className="tf-card rounded-md p-3 space-y-2">
                  <div className="font-semibold text-slate-200">可视化城市与路网规划建设</div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    支持自由绘制单向/双向多车道直线与曲线道路、高架桥、隧道、环形交叉口及住宅/商业/工业功能区，并实时转换生成仿真路网。
                  </p>
                  <button
                    id="btn-toggle-2d-editor"
                    type="button"
                    onClick={() => setEditor2DMode(!editor2DMode)}
                    className={`w-full py-2 rounded font-semibold transition ${
                      editor2DMode
                        ? 'bg-amber-600 text-white'
                        : 'bg-blue-600 hover:bg-blue-500 text-white'
                    }`}
                  >
                    {editor2DMode ? '退出 2D 蓝图（返回 3D 城市实时预览）' : '打开 2D 城市道路规划蓝图编辑器'}
                  </button>
                </div>

                <div className="tf-card rounded-md p-3 space-y-2">
                  <div className="font-semibold text-slate-200">OpenStreetMap (OSM) 真实道路导入</div>
                  <p className="text-[11px] text-slate-400">
                    支持将真实 `.osm` 矢量道路经局部等距墨卡托投影转换为含信号控制的 3D 仿真路网。
                  </p>
                  <button
                    id="btn-import-sample-osm"
                    type="button"
                    onClick={() => void handleImportSampleOsm()}
                    className="w-full py-1.5 rounded tf-card hover:border-cyan-500 text-cyan-300 font-medium"
                  >
                    一键导入内置示范真实街区 (sample_district.osm)
                  </button>
                </div>

                <div className="tf-card rounded-md p-3 space-y-2">
                  <div className="font-semibold text-slate-200">全城 24h 时钟与交通流需求强度</div>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">城市时刻 (00:00 ~ 24:00)</span>
                      <span className="font-mono text-cyan-400">{worldMeta?.clock}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={23.9}
                      step={0.25}
                      value={worldMeta?.time_of_day ?? 8.25}
                      onChange={(e) =>
                        void apiPost('/api/sim/config', { time_of_day: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">OD 交通生成倍率</span>
                      <span className="font-mono text-amber-400">{demandScale.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={2.4}
                      step={0.05}
                      value={demandScale}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setDemandScale(v);
                        void apiPost('/api/sim/config', { demand_scale: v });
                      }}
                      className="w-full"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* TAB 4: 11 类突发事件 & 10 大挑战关卡 */}
            {activeTab === 'events_campaigns' && (
              <div className="space-y-3">
                {/* 进行中的关卡实时考核面板 */}
                {activeCampaignProgress && (
                  <div className="tf-card rounded-md p-2.5 border-amber-500/70 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-amber-400">{activeCampaignProgress.title}</span>
                      <span className="font-mono text-xs text-cyan-300">
                        剩余 {activeCampaignProgress.remaining_sec}s
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300">{activeCampaignProgress.summary_zh}</div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono text-amber-300">
                        实时得分: {activeCampaignProgress.score} ({'★'.repeat(activeCampaignProgress.stars)})
                      </span>
                      <button
                        type="button"
                        onClick={() => void apiPost('/api/campaigns/stop')}
                        className="px-2 py-0.5 rounded bg-slate-700 text-[11px]"
                      >
                        结束关卡
                      </button>
                    </div>
                  </div>
                )}

                {/* 11 类突发事件一键注入 */}
                <div className="tf-card rounded-md p-2.5 space-y-2">
                  <div className="font-semibold text-slate-200">触发动态城市突发事件 (11类)</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.values(eventsCatalog).map((ev) => (
                      <button
                        key={ev.kind}
                        id={`btn-event-${ev.kind}`}
                        type="button"
                        title={ev.description}
                        onClick={() => void apiPost('/api/events/trigger', { kind: ev.kind })}
                        className="px-2 py-1.5 rounded bg-slate-900/60 hover:bg-orange-600/30 border border-slate-700/70 hover:border-orange-500 text-left truncate transition"
                      >
                        {ev.name_zh}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 10 大渐进式挑战关卡 */}
                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-200">10 关城市交通指挥官挑战战役</div>
                  {campaigns.map((lv) => (
                    <div key={lv.level_id} className="tf-card rounded-md p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-100">{lv.title}</span>
                        {lv.best_record && (
                          <span className="text-[11px] font-mono text-amber-400">
                            最佳 {lv.best_record.best_score}分 {'★'.repeat(lv.best_record.stars)}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">{lv.background}</p>
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                        <span>目标送达≥{lv.targets.min_completed_trips}辆 · 等待≤{lv.targets.max_avg_wait_sec}s</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await apiPost<{ active_map: CityMap }>(
                              `/api/campaigns/start/${lv.level_id}`
                            );
                            if (res.active_map) setActiveMap(res.active_map);
                          }}
                          className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-sans font-semibold"
                        >
                          开始挑战
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 5: 强化学习训练工作台 (PyTorch + Gymnasium + Stable-Baselines3) */}
            {activeTab === 'rl_center' && (
              <div className="space-y-3">
                <div className="tf-card rounded-md p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">强化学习训练配置 (SB3 / PyTorch)</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-[10px] text-cyan-400">
                      Device: {rlStatus?.device?.toUpperCase() ?? 'CPU'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">深度强化学习算法</span>
                      <select
                        value={rlAlgo}
                        onChange={(e) => setRlAlgo(e.target.value as 'PPO' | 'DQN' | 'A2C')}
                        className="tf-input w-full px-2 py-1 rounded"
                      >
                        <option value="PPO">PPO (近端策略优化)</option>
                        <option value="DQN">DQN (深度 Q 网络)</option>
                        <option value="A2C">A2C (同步优势演员评论家)</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">训练轮数 (Episodes)</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={rlEpisodes}
                        onChange={(e) => setRlEpisodes(Number(e.target.value))}
                        className="tf-input w-full px-2 py-1 rounded font-mono"
                      />
                    </label>
                  </div>

                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>学习率 (Learning Rate)</span>
                      <span className="font-mono">{rlLr}</span>
                    </div>
                    <input
                      type="range"
                      min={0.0001}
                      max={0.002}
                      step={0.0001}
                      value={rlLr}
                      onChange={(e) => setRlLr(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>

                  {/* 奖励函数权重调节 */}
                  <div className="space-y-1 pt-1 border-t border-slate-800">
                    <div className="text-[11px] font-medium text-slate-300">多目标奖励函数权重</div>
                    {[
                      { label: '等待时间惩罚权重', val: rlWaitW, set: setRlWaitW, max: 1.5 },
                      { label: '排队长度惩罚权重', val: rlQueueW, set: setRlQueueW, max: 1.5 },
                      { label: '通行吞吐激励权重', val: rlThroughW, set: setRlThroughW, max: 2.5 },
                    ].map((rw) => (
                      <label key={rw.label} className="block">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>{rw.label}</span>
                          <span className="font-mono">{rw.val.toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={0.05}
                          max={rw.max}
                          step={0.05}
                          value={rw.val}
                          onChange={(e) => rw.set(Number(e.target.value))}
                          className="w-full"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <button
                      id="btn-rl-start"
                      type="button"
                      onClick={() => void handleStartRl(false)}
                      className="py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-1"
                    >
                      <Play className="w-3 h-3" />
                      开始训练
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const path = rlStatus?.status === 'paused' ? '/api/rl/resume' : '/api/rl/pause';
                        setRlStatus(await apiPost<RLStatus>(path));
                      }}
                      className="py-1.5 rounded tf-card flex items-center justify-center gap-1"
                    >
                      <Pause className="w-3 h-3" />
                      {rlStatus?.status === 'paused' ? '继续' : '暂停'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => setRlStatus(await apiPost<RLStatus>('/api/rl/stop'))}
                      className="py-1.5 rounded bg-red-600/80 hover:bg-red-500 text-white flex items-center justify-center gap-1"
                    >
                      <Square className="w-3 h-3" />
                      停止
                    </button>
                  </div>
                </div>

                {/* 实时训练状态与曲线指标 */}
                <div className="tf-card rounded-md p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">
                      训练进度：{rlStatus?.status ?? 'idle'} ({rlStatus?.progress_pct ?? 0}%)
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshRl()}
                      className="text-[11px] text-cyan-400 hover:underline"
                    >
                      刷新状态
                    </button>
                  </div>
                  <div className="w-full h-2 rounded bg-slate-800 overflow-hidden">
                    <div
                      style={{ width: `${rlStatus?.progress_pct ?? 0}%` }}
                      className="h-full bg-cyan-500 transition-all"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1 font-mono text-[10px] text-slate-400">
                    <div>步数: {rlStatus?.current_timesteps ?? 0}/{rlStatus?.total_target_timesteps ?? 0}</div>
                    <div>速度: {rlStatus?.steps_per_sec ?? 0} steps/s</div>
                    <div>耗时: {rlStatus?.elapsed_sec ?? 0} s</div>
                    <div>最佳Reward: {rlStatus?.best_reward ?? '未产生'}</div>
                  </div>

                  {(rlStatus?.history?.length ?? 0) > 0 && (
                    <div className="max-h-32 overflow-y-auto border-t border-slate-800 pt-1">
                      <table className="w-full text-[10px] font-mono text-left">
                        <thead>
                          <tr className="text-slate-400">
                            <th>轮次</th>
                            <th>Reward</th>
                            <th>均等(s)</th>
                            <th>排队</th>
                            <th>通行</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rlStatus?.history.map((ep) => (
                            <tr key={ep.episode} className="border-t border-slate-800/50">
                              <td>#{ep.episode}</td>
                              <td className="text-cyan-400">{ep.reward}</td>
                              <td>{ep.avg_wait_sec}</td>
                              <td>{ep.avg_queue}</td>
                              <td>{ep.completed_trips}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {rlStatus?.last_evaluation && (
                    <div className="p-2 rounded bg-emerald-950/50 border border-emerald-700/40 text-[11px]">
                      <div className="font-semibold text-emerald-300">
                        独立测试种子 (#{rlStatus.last_evaluation.eval_seed}) 验证结果：
                      </div>
                      <div className="text-slate-300 font-mono text-[10px]">
                        固定周期等待 {rlStatus.last_evaluation.baseline_fixed_time.avg_wait_sec}s vs{' '}
                        {rlStatus.last_evaluation.algo} 等待 {rlStatus.last_evaluation.rl_model_metrics.avg_wait_sec}s
                      </div>
                    </div>
                  )}
                </div>

                {/* 模型保存、加载与断点续训 */}
                <div className="tf-card rounded-md p-2.5 space-y-2">
                  <div className="font-semibold text-slate-200">模型权重管理与在线推理部署</div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={modelSaveName}
                      onChange={(e) => setModelSaveName(e.target.value)}
                      className="tf-input flex-1 px-2 py-1 rounded font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      disabled={!rlStatus?.model_loaded}
                      onClick={async () => {
                        await apiPost('/api/rl/save', { name: modelSaveName });
                        await refreshRl();
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-600 disabled:opacity-40 text-white"
                    >
                      保存
                    </button>
                  </div>
                  {(rlStatus?.saved_models?.length ?? 0) > 0 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {rlStatus?.saved_models.map((m) => (
                        <div
                          key={m.name}
                          className="flex items-center justify-between px-2 py-1 rounded bg-slate-900/60"
                        >
                          <span className="font-mono text-[10px] truncate">{m.name} ({m.algo})</span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await apiPost('/api/rl/load', { name: m.name });
                                await handleSwitchAlgo('rl_agent');
                                await refreshRl();
                              }}
                              className="text-cyan-400 hover:underline text-[10px]"
                            >
                              加载并控灯
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleStartRl(true)}
                              className="text-amber-400 hover:underline text-[10px]"
                            >
                              续训
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 6: 人机对战与多算法同步竞技场 */}
            {activeTab === 'arena' && (
              <div className="tf-card rounded-md p-3 space-y-3">
                <div className="font-semibold text-slate-100">双城同种子同步公平竞技场</div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  左右两个平行城市使用完全一致的路网、随机种子、车辆出发时刻与突发事件，支持「玩家手动控制 VS 智能算法」或任意两种控制算法正面对决。
                </p>

                <label className="block space-y-1">
                  <span className="text-slate-400">左侧参赛方（支持玩家手动控灯）</span>
                  <select
                    value={leftCtrl}
                    onChange={(e) => setLeftCtrl(e.target.value)}
                    className="tf-input w-full px-2 py-1.5 rounded"
                  >
                    <option value="manual">🎮 玩家手动实时信号控制</option>
                    {Object.values(algorithms).map((a) => (
                      <option key={a.id} value={a.id}>{a.name_zh}</option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-400">右侧参赛方（AI / 自动调度对手）</span>
                  <select
                    value={rightCtrl}
                    onChange={(e) => setRightCtrl(e.target.value)}
                    className="tf-input w-full px-2 py-1.5 rounded"
                  >
                    {Object.values(algorithms).map((a) => (
                      <option key={a.id} value={a.id}>{a.name_zh}</option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-slate-400">统一随机种子</span>
                    <input
                      type="number"
                      value={arenaSeed}
                      onChange={(e) => setArenaSeed(Number(e.target.value))}
                      className="tf-input w-full px-2 py-1 rounded font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">赛程时长(s)</span>
                    <input
                      type="number"
                      min={30}
                      max={300}
                      value={arenaDur}
                      onChange={(e) => setArenaDur(Number(e.target.value))}
                      className="tf-input w-full px-2 py-1 rounded font-mono"
                    />
                  </label>
                </div>

                <button
                  id="btn-launch-arena"
                  type="button"
                  onClick={async () => {
                    const snap = await apiPost('/api/arena/start', {
                      left_controller: leftCtrl,
                      right_controller: rightCtrl,
                      seed: arenaSeed,
                      duration_sec: arenaDur,
                      weather: worldMeta?.weather ?? 'sunny',
                      demand_scale: 1.25,
                    });
                    setArenaSnapshot(snap as unknown as ReturnType<typeof useSimStore.getState>['arenaSnapshot']);
                  }}
                  className="w-full py-2 rounded bg-orange-600 hover:bg-orange-500 text-white font-semibold flex items-center justify-center gap-1.5"
                >
                  <Swords className="w-4 h-4" />
                  启动双场景同步比赛
                </button>
              </div>
            )}

            {/* TAB 7: 项目管理与实验报告中心快捷入口 */}
            {activeTab === 'projects' && (
              <div className="space-y-2.5">
                <div className="tf-card rounded-md p-3 space-y-2">
                  <div className="font-semibold text-slate-200">工程存档与实验报告工作台</div>
                  <p className="text-[11px] text-slate-400">
                    支持保存/加载项目存档、查看系统后台自动保存快照，并一键导出含完整中文排版与对比表格的 PDF、Word、Excel、CSV 及 JSON 报告。
                  </p>
                  <button
                    type="button"
                    onClick={() => setReportModalOpen(true)}
                    className="w-full py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                  >
                    打开项目管理与多格式报告中心
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
