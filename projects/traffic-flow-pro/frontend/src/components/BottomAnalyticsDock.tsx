import { useEffect, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { BarChart3, ChevronDown, ChevronUp, Download, Info, Terminal } from 'lucide-react';
import { useSimStore } from '../store/useSimStore';

type ChartTab =
  | 'flow'
  | 'speed'
  | 'congestion'
  | 'wait_dist'
  | 'junction_rank'
  | 'zone_demand'
  | 'mfd'
  | 'algo_compare';

const CHART_TABS: Array<{ id: ChartTab; label: string; formula: string }> = [
  { id: 'flow', label: '流量曲线', formula: '通行率 Q = (累计完成行程 / 仿真时长) × 3600 [单位: veh/h]；同时展示实时在途车辆数 [辆]' },
  { id: 'speed', label: '平均车速', formula: '空间平均车速 V = (1/N) Σ v_i × 3.6 [单位: km/h]' },
  { id: 'congestion', label: '拥堵与排队', formula: '拥堵指数 TCI = 1 + 5.2×(1 - V/V_free) + 3.8×(N_queue/N) ∈ [1, 10]；排队判据 v < 5 km/h' },
  { id: 'wait_dist', label: '等待分布', formula: '在途全部单车累计红灯/拥堵等待时长分布直方图 [单位: 辆 / 秒区间]' },
  { id: 'junction_rank', label: '路口拥堵榜', formula: '按各信号交叉口进口道实时排队车辆数与空间饱和度 (%) 降序排列' },
  { id: 'zone_demand', label: '区域交通需求', formula: '按城市功能区统计周边路网实时活跃与吸引/发生车流规模 [单位: 辆]' },
  { id: 'mfd', label: '交通流基本图', formula: '宏观基本图 (MFD)：路网平均密度 K [veh/km] 与宏观流率 Q = K × V [veh/h] 散点相图' },
  { id: 'algo_compare', label: '算法性能对比', formula: '固定随机种子同场景下各信号控制算法的平均等待延误 (s) 与完成行程数 (辆) 实测对比' },
];

const ZONE_NAME_MAP: Record<string, string> = {
  cbd: '金融CBD',
  office_tower: '写字楼',
  mall: '购物中心',
  residential: '居民小区',
  industrial: '工业园区',
  university: '大学城',
  school: '中小学',
  hospital: '三甲医院',
  fire_station: '消防站',
  train_station: '火车站',
  bus_hub: '公交枢纽',
  parking: '停车场',
  park: '中央公园',
};

export function BottomAnalyticsDock() {
  const bottomCollapsed = useSimStore((s) => s.bottomCollapsed);
  const bottomHeight = useSimStore((s) => s.bottomHeight);
  const setBottomCollapsed = useSimStore((s) => s.setBottomCollapsed);
  const metricsHistory = useSimStore((s) => s.metricsHistory);
  const worldMeta = useSimStore((s) => s.worldMeta);
  const benchmarkComparisons = useSimStore((s) => s.benchmarkComparisons);
  const theme = useSimStore((s) => s.theme);

  const [activeTab, setActiveTab] = useState<ChartTab>('flow');
  const chartDivRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (bottomCollapsed || !chartDivRef.current) return;
    const inst = echarts.init(chartDivRef.current);
    chartRef.current = inst;
    const ro = new ResizeObserver(() => inst.resize());
    ro.observe(chartDivRef.current);
    return () => {
      ro.disconnect();
      inst.dispose();
      chartRef.current = null;
    };
  }, [bottomCollapsed]);

  useEffect(() => {
    const inst = chartRef.current;
    if (!inst || bottomCollapsed) return;

    const textColor = theme === 'dark' ? '#94a3b8' : '#475569';
    const gridBorder = theme === 'dark' ? 'rgba(71,85,105,0.25)' : 'rgba(148,163,184,0.35)';
    const times = metricsHistory.map((m) => `${m.sim_time.toFixed(0)}s`);
    const latest = worldMeta?.metrics;

    const baseGrid = { left: 48, right: 26, top: 28, bottom: 26 };

    let option: echarts.EChartsOption = {};

    if (activeTab === 'flow') {
      option = {
        grid: { ...baseGrid, right: 48 },
        tooltip: { trigger: 'axis' },
        legend: { textStyle: { color: textColor, fontSize: 11 }, top: 2 },
        xAxis: { type: 'category', data: times, axisLabel: { color: textColor, fontSize: 10 } },
        yAxis: [
          { type: 'value', name: 'veh/h', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: gridBorder } } },
          { type: 'value', name: '在途(辆)', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { show: false } },
        ],
        series: [
          {
            name: '等效通行量 (veh/h)',
            type: 'line',
            smooth: true,
            showSymbol: false,
            data: metricsHistory.map((m) => m.throughput_vph),
            lineStyle: { color: '#3b82f6', width: 2 },
            areaStyle: { color: 'rgba(59,130,246,0.14)' },
          },
          {
            name: '在途活跃车辆',
            type: 'line',
            yAxisIndex: 1,
            smooth: true,
            showSymbol: false,
            data: metricsHistory.map((m) => m.active_vehicles),
            lineStyle: { color: '#06b6d4', width: 2 },
          },
        ],
      };
    } else if (activeTab === 'speed') {
      option = {
        grid: baseGrid,
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: times, axisLabel: { color: textColor, fontSize: 10 } },
        yAxis: { type: 'value', name: 'km/h', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: gridBorder } } },
        series: [
          {
            name: '平均车速 (km/h)',
            type: 'line',
            smooth: true,
            showSymbol: false,
            data: metricsHistory.map((m) => m.avg_speed_kmh),
            lineStyle: { color: '#10b981', width: 2.2 },
            areaStyle: { color: 'rgba(16,185,129,0.15)' },
          },
        ],
      };
    } else if (activeTab === 'congestion') {
      option = {
        grid: { ...baseGrid, right: 46 },
        tooltip: { trigger: 'axis' },
        legend: { textStyle: { color: textColor, fontSize: 11 }, top: 2 },
        xAxis: { type: 'category', data: times, axisLabel: { color: textColor, fontSize: 10 } },
        yAxis: [
          { type: 'value', name: 'TCI(1-10)', min: 1, max: 10, axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: gridBorder } } },
          { type: 'value', name: '排队(辆)', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { show: false } },
        ],
        series: [
          {
            name: '拥堵指数 TCI',
            type: 'line',
            smooth: true,
            showSymbol: false,
            data: metricsHistory.map((m) => m.congestion_index),
            lineStyle: { color: '#f97316', width: 2.2 },
          },
          {
            name: '排队车辆数',
            type: 'bar',
            yAxisIndex: 1,
            data: metricsHistory.map((m) => m.queue_length),
            itemStyle: { color: 'rgba(239,68,68,0.55)' },
          },
        ],
      };
    } else if (activeTab === 'wait_dist') {
      const bins = latest?.wait_histogram ?? [0, 0, 0, 0, 0];
      option = {
        grid: baseGrid,
        tooltip: { trigger: 'axis' },
        xAxis: {
          type: 'category',
          data: ['0~10s (畅通)', '10~25s (正常)', '25~45s (轻滞)', '45~70s (较长)', '>70s (积压)'],
          axisLabel: { color: textColor, fontSize: 10 },
        },
        yAxis: { type: 'value', name: '车辆数', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: gridBorder } } },
        series: [
          {
            type: 'bar',
            barWidth: '46%',
            data: bins.map((val, idx) => ({
              value: val,
              itemStyle: {
                color: ['#10b981', '#06b6d4', '#eab308', '#f97316', '#ef4444'][idx],
              },
            })),
          },
        ],
      };
    } else if (activeTab === 'junction_rank') {
      const rank = (latest?.intersection_ranking ?? []).slice(0, 6);
      option = {
        grid: { left: 125, right: 32, top: 18, bottom: 24 },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'value', name: '饱和度(%) / 排队', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: gridBorder } } },
        yAxis: {
          type: 'category',
          inverse: true,
          data: rank.map((r) => r.name.replace('路口', '')),
          axisLabel: { color: textColor, fontSize: 10 },
        },
        series: [
          {
            name: '饱和度 (%)',
            type: 'bar',
            data: rank.map((r) => r.saturation_pct),
            itemStyle: { color: '#f59e0b' },
          },
          {
            name: '排队数 (辆)',
            type: 'bar',
            data: rank.map((r) => r.queue),
            itemStyle: { color: '#ef4444' },
          },
        ],
      };
    } else if (activeTab === 'zone_demand') {
      const zd = latest?.zone_demand ?? {};
      const entries = Object.entries(zd);
      option = {
        grid: baseGrid,
        tooltip: { trigger: 'axis' },
        xAxis: {
          type: 'category',
          data: entries.map(([k]) => ZONE_NAME_MAP[k] || k),
          axisLabel: { color: textColor, fontSize: 10, interval: 0 },
        },
        yAxis: { type: 'value', name: '活跃车辆', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: gridBorder } } },
        series: [
          {
            type: 'bar',
            barWidth: '48%',
            data: entries.map(([, v]) => v),
            itemStyle: { color: '#06b6d4' },
          },
        ],
      };
    } else if (activeTab === 'mfd') {
      option = {
        grid: { ...baseGrid, bottom: 32 },
        tooltip: {
          formatter: (params: unknown) => {
            const p = params as { value: [number, number] };
            return `密度 K: ${p.value[0]} veh/km<br/>流率 Q: ${p.value[1]} veh/h`;
          },
        },
        xAxis: {
          type: 'value',
          name: '密度 K (veh/km)',
          nameLocation: 'middle',
          nameGap: 20,
          nameTextStyle: { color: textColor, fontSize: 10 },
          axisLabel: { color: textColor, fontSize: 10 },
          splitLine: { lineStyle: { color: gridBorder } },
        },
        yAxis: { type: 'value', name: '流率 Q (veh/h)', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: gridBorder } } },
        series: [
          {
            name: '宏观基本图轨迹',
            type: 'scatter',
            symbolSize: 8,
            data: metricsHistory.map((m) => [m.density_veh_km, m.mfd_flow_vph]),
            itemStyle: { color: '#38bdf8' },
          },
        ],
      };
    } else if (activeTab === 'algo_compare') {
      const rows =
        benchmarkComparisons.length > 0
          ? benchmarkComparisons
          : [
              {
                algorithm_zh: `当前运行 (${worldMeta?.algorithm ?? 'adaptive'})`,
                avg_wait_sec: latest?.avg_wait_sec ?? 0,
                completed_trips: latest?.completed_trips ?? 0,
              },
            ];
      option = {
        grid: { ...baseGrid, right: 48 },
        tooltip: { trigger: 'axis' },
        legend: { textStyle: { color: textColor, fontSize: 11 }, top: 2 },
        xAxis: {
          type: 'category',
          data: rows.map((r) => String(r.algorithm_zh).split(' ')[0]),
          axisLabel: { color: textColor, fontSize: 10, interval: 0 },
        },
        yAxis: [
          { type: 'value', name: '平均等待(s)', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: gridBorder } } },
          { type: 'value', name: '完成车辆', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { show: false } },
        ],
        series: [
          {
            name: '平均等待时间 (s, 越低越优)',
            type: 'bar',
            data: rows.map((r) => Number(r.avg_wait_sec ?? 0)),
            itemStyle: { color: '#f97316' },
          },
          {
            name: '完成行程数 (辆, 越高越优)',
            type: 'bar',
            yAxisIndex: 1,
            data: rows.map((r) => Number(r.completed_trips ?? 0)),
            itemStyle: { color: '#10b981' },
          },
        ],
      };
    }

    inst.setOption(option, true);
  }, [activeTab, metricsHistory, worldMeta, benchmarkComparisons, theme, bottomCollapsed]);

  const handleExportChartPng = () => {
    if (!chartRef.current) return;
    const url = chartRef.current.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: theme === 'dark' ? '#13161b' : '#ffffff',
    });
    const a = document.createElement('a');
    a.href = url;
    a.download = `TrafficFlowPro_Chart_${activeTab}_${Date.now()}.png`;
    a.click();
  };

  if (bottomCollapsed) {
    return (
      <div className="tf-panel h-8 px-3 border-t flex items-center justify-between text-xs z-20 shrink-0">
        <div className="flex items-center gap-4 font-mono text-[11px]">
          <span className="text-cyan-400 font-semibold">
            仿真时钟: {worldMeta?.clock ?? '08:15'} ({worldMeta?.sim_time ?? 0}s)
          </span>
          <span>在途: {worldMeta?.metrics?.active_vehicles ?? 0} 辆</span>
          <span>均速: {worldMeta?.metrics?.avg_speed_kmh ?? 0} km/h</span>
          <span>等待: {worldMeta?.metrics?.avg_wait_sec ?? 0} s</span>
          <span>拥堵指数: {worldMeta?.metrics?.congestion_index ?? 1.0}</span>
        </div>
        <button
          id="btn-expand-bottom-dock"
          type="button"
          onClick={() => setBottomCollapsed(false)}
          className="flex items-center gap-1 text-slate-300 hover:text-blue-400"
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>展开数据图表与日志</span>
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const activeTabMeta = CHART_TABS.find((t) => t.id === activeTab)!;

  return (
    <footer
      id="bottom-analytics-dock"
      style={{ height: `${bottomHeight}px` }}
      className="tf-panel border-t flex flex-col z-20 shrink-0 overflow-hidden"
    >
      {/* 顶部图表标签栏 */}
      <div className="h-8 px-3 border-b border-slate-700/50 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          {CHART_TABS.map((t) => (
            <button
              key={t.id}
              id={`tab-chart-${t.id}`}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap transition ${
                activeTab === t.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className="hidden xl:flex items-center gap-1 text-[11px] text-slate-400 max-w-[380px] truncate"
            title={activeTabMeta.formula}
          >
            <Info className="w-3 h-3 text-cyan-400 shrink-0" />
            {activeTabMeta.formula}
          </span>
          <button
            type="button"
            onClick={handleExportChartPng}
            className="px-2 py-0.5 rounded tf-card hover:border-cyan-500 text-[11px] flex items-center gap-1"
            title="导出当前 ECharts 高清 PNG 图表"
          >
            <Download className="w-3 h-3" />
            <span>导出PNG</span>
          </button>
          <button
            id="btn-collapse-bottom-dock"
            type="button"
            onClick={() => setBottomCollapsed(true)}
            className="p-1 rounded hover:bg-slate-700/40 text-slate-400"
            title="折叠底部监控台"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 主体：左侧 ECharts 实时可视化区 + 右侧实时仿真日志与状态栏 */}
      <div className="flex-1 flex min-h-0">
        <div ref={chartDivRef} className="flex-1 h-full min-w-0" />

        <div className="w-80 border-l border-slate-700/50 flex flex-col hidden lg:flex">
          <div className="px-2.5 py-1.5 border-b border-slate-800/70 text-[11px] font-semibold text-slate-300 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Terminal className="w-3 h-3 text-emerald-400" />
              仿真事件与调度日志
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              Seed: {worldMeta?.seed ?? 42} · {worldMeta?.routing_algo?.toUpperCase()}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono text-[11px]">
            {(worldMeta?.logs ?? []).length === 0 ? (
              <div className="text-slate-500">系统运行平稳，等待调度或突发事件记录...</div>
            ) : (
              worldMeta?.logs.map((lg, i) => (
                <div key={i} className="leading-snug">
                  <span className="text-slate-500">[{lg.clock}]</span>{' '}
                  <span
                    className={
                      lg.level === 'WARN'
                        ? 'text-amber-400'
                        : lg.level === 'ERROR'
                          ? 'text-red-400'
                          : 'text-cyan-400'
                    }
                  >
                    {lg.message}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
