import { Pause, Play, ShieldCheck, Swords, Trophy, X, Zap } from 'lucide-react';
import { useSimStore } from '../store/useSimStore';
import type { WorldSnapshot } from '../types/simulation';
import { apiPost } from '../utils/api';

/**
 * 人机对战与多算法同步双场景竞技场全屏对比视图。
 * 左右双城使用完全一致的地图、初始车辆、OD需求、天气与突发事件，支持玩家直接在左侧城市点击信号路口实时切相。
 */
export function ArenaSplitView() {
  const arena = useSimStore((s) => s.arenaSnapshot);
  const activeMap = useSimStore((s) => s.activeMap);
  const setArenaSnapshot = useSimStore((s) => s.setArenaSnapshot);

  if (!arena || !activeMap) return null;

  const handleControl = async (action: 'play' | 'pause' | 'step' | 'stop') => {
    const res = await apiPost<Record<string, unknown>>('/api/arena/control', { action });
    if (action === 'stop') {
      setArenaSnapshot(null);
    } else {
      setArenaSnapshot(res as unknown as typeof arena);
    }
  };

  const handleManualPhaseClick = async (nodeId: string, nextPhaseId: number) => {
    if (arena.left.controller !== 'manual') return;
    const res = await apiPost('/api/arena/control', {
      action: 'play',
      node_id: nodeId,
      phase_id: nextPhaseId,
    });
    setArenaSnapshot(res as unknown as typeof arena);
  };

  const handleSyncEvent = async (eventKind: string) => {
    const res = await apiPost('/api/arena/control', {
      action: 'play',
      event_kind: eventKind,
    });
    setArenaSnapshot(res as unknown as typeof arena);
  };

  return (
    <div id="arena-split-overlay" className="fixed inset-0 z-40 bg-graphite-950/95 backdrop-blur-md flex flex-col">
      {/* 顶部对战计分牌 */}
      <div className="tf-panel h-14 px-4 border-b flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Swords className="w-5 h-5 text-orange-400" />
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              双场景同步公平竞技场 — 种子 #{arena.seed}
            </h2>
            <p className="text-[11px] text-slate-400">
              计时: <b className="font-mono text-cyan-400">{arena.sim_time}s / {arena.duration_sec}s</b> · 当前态势:{' '}
              <b className="text-amber-400">{arena.leader}</b>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => void handleSyncEvent('accident')}
            className="px-2.5 py-1 rounded tf-card hover:border-orange-500 text-orange-300 flex items-center gap-1"
          >
            <Zap className="w-3.5 h-3.5" />
            同步注入事故冲击
          </button>
          <button
            type="button"
            onClick={() => void handleControl('play')}
            className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1"
          >
            <Play className="w-3.5 h-3.5" />
            继续
          </button>
          <button
            type="button"
            onClick={() => void handleControl('pause')}
            className="px-2.5 py-1 rounded tf-card flex items-center gap-1"
          >
            <Pause className="w-3.5 h-3.5" />
            暂停
          </button>
          <button
            type="button"
            onClick={() => void handleControl('stop')}
            className="px-3 py-1 rounded bg-red-600/90 hover:bg-red-500 text-white flex items-center gap-1"
          >
            <X className="w-3.5 h-3.5" />
            退出竞技场
          </button>
        </div>
      </div>

      {/* 左右双城同步实时态势对比 */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 divide-x divide-slate-800 min-h-0">
        {[
          { side: 'LEFT', data: arena.left, accent: 'text-blue-400', interactive: arena.left.controller === 'manual' },
          { side: 'RIGHT', data: arena.right, accent: 'text-emerald-400', interactive: false },
        ].map(({ side, data, accent, interactive }) => (
          <div key={side} className="flex flex-col min-h-0 p-3 space-y-2.5">
            <div className="tf-card rounded-md p-2.5 flex items-center justify-between">
              <div>
                <div className={`text-sm font-bold ${accent}`}>{data.label_zh}</div>
                <div className="text-[11px] text-slate-400">
                  {interactive ? '点击下方任意路口圆盘可手动循环切换绿灯相位' : '由算法自动实时感知决策'}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-slate-400">公平综合得分</div>
                <div className="text-xl font-mono font-bold text-slate-100">
                  {data.eval.fair_score}
                </div>
              </div>
            </div>

            {/* 核心公平对比指标（含门户未入网积压车辆与惩罚后单车延误） */}
            <div className="grid grid-cols-4 gap-2 text-xs font-mono">
              <div className="tf-card p-2 rounded">
                <div className="text-[10px] text-slate-400">已完成行程</div>
                <div className="font-bold text-emerald-400">{data.eval.completed_trips} 辆</div>
              </div>
              <div className="tf-card p-2 rounded">
                <div className="text-[10px] text-slate-400">平均等待</div>
                <div className="font-bold text-amber-400">{data.eval.avg_wait_sec} s</div>
              </div>
              <div className="tf-card p-2 rounded">
                <div className="text-[10px] text-slate-400">平均车速</div>
                <div className="font-bold text-blue-400">{data.eval.avg_speed_kmh} km/h</div>
              </div>
              <div className="tf-card p-2 rounded">
                <div className="text-[10px] text-slate-400">未入网积压</div>
                <div className="font-bold text-red-400">{data.eval.backlog_vehicles} 辆</div>
              </div>
            </div>

            {/* 实时同步微观车流态势画布 */}
            <div className="flex-1 tf-card rounded-md relative overflow-hidden bg-[#0b0f15]">
              <MiniWorldRadar
                nodes={activeMap.nodes}
                edges={activeMap.edges}
                bounds={activeMap.bounds}
                world={data.world}
                interactive={interactive}
                onClickNode={(nid, curPhase) =>
                  void handleManualPhaseClick(nid, (curPhase + 1) % 4)
                }
              />
            </div>
          </div>
        ))}
      </div>

      {/* 比赛完成自动结算详细报告浮层 */}
      {arena.finished && (
        <div className="tf-panel border-t px-6 py-3 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <Trophy className="w-6 h-6 text-amber-400" />
            <div>
              <div className="text-sm font-bold text-slate-100">
                比赛结束！最终优胜结论：{arena.leader}
              </div>
              <div className="text-slate-400 flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                公平性核验通过：已计入在途未完成车辆与门户未入网积压惩罚（左侧惩罚延误 {arena.left.eval.penalized_delay_per_veh_sec}s/车 vs 右侧 {arena.right.eval.penalized_delay_per_veh_sec}s/车）。
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleControl('stop')}
            className="px-4 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold"
          >
            确认并返回主城市视口
          </button>
        </div>
      )}
    </div>
  );
}

function MiniWorldRadar({
  nodes,
  edges,
  bounds,
  world,
  interactive,
  onClickNode,
}: {
  nodes: Array<{ id: string; x: number; z: number; has_signal: boolean }>;
  edges: Array<{ id: string; from_node: string; to_node: string }>;
  bounds: [number, number, number, number];
  world: WorldSnapshot;
  interactive: boolean;
  onClickNode: (nodeId: string, currentPhaseId: number) => void;
}) {
  const [minX, maxX, minZ, maxZ] = bounds;
  const w = maxX - minX;
  const h = maxZ - minZ;
  const nmap = new Map(nodes.map((n) => [n.id, n]));

  return (
    <svg viewBox={`${minX} ${minZ} ${w} ${h}`} className="w-full h-full">
      {edges.map((e) => {
        const u = nmap.get(e.from_node);
        const v = nmap.get(e.to_node);
        if (!u || !v) return null;
        return (
          <line
            key={e.id}
            x1={u.x}
            y1={u.z}
            x2={v.x}
            y2={v.z}
            stroke="#334155"
            strokeWidth={5}
          />
        );
      })}

      {world.vehicles.map((veh) => (
        <circle
          key={veh.id}
          cx={veh.x}
          cy={veh.z}
          r={3.2}
          fill={veh.br === 1 ? '#ef4444' : '#38bdf8'}
        />
      ))}

      {nodes
        .filter((n) => n.has_signal)
        .map((nd) => {
          const sig = world.signals[nd.id];
          const ewGreen = sig?.lights?.['E_S'] === 'G';
          return (
            <g
              key={nd.id}
              transform={`translate(${nd.x}, ${nd.z})`}
              className={interactive ? 'cursor-pointer' : ''}
              onClick={() => interactive && onClickNode(nd.id, sig?.current_phase_id ?? 0)}
            >
              <circle
                r={11}
                fill="#0f172a"
                stroke={ewGreen ? '#22c55e' : '#f59e0b'}
                strokeWidth={3}
              />
              <text textAnchor="middle" dy={3.5} fill="#e2e8f0" fontSize={8} fontWeight="bold">
                P{sig?.current_phase_id ?? 0}
              </text>
            </g>
          );
        })}
    </svg>
  );
}
