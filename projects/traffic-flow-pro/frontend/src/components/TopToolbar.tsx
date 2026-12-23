import {
  Camera,
  Cloud,
  CloudFog,
  CloudRain,
  FastForward,
  FileSpreadsheet,
  Flame,
  Maximize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sun,
  Video,
} from 'lucide-react';
import { useSimStore } from '../store/useSimStore';
import type { CameraMode, QualityPreset, WeatherKind } from '../types/simulation';
import { apiPost } from '../utils/api';

const SPEED_OPTIONS = [0.5, 1, 2, 5, 10];

const CAMERA_LABELS: Record<CameraMode, string> = {
  isometric_45: '45° 城市鸟瞰',
  top_down: '上帝正交俯视',
  free_fly: 'WASD 自由飞行',
  pedestrian_eye: '地面街景视角',
  follow_vehicle: '车辆追尾跟随 (F)',
  driver_fpv: '第一人称驾驶舱',
  intersection_cctv: '路口高空监控',
  cinematic: '自动电影运镜',
  quad_monitor: '四窗口多路监控',
};

const QUALITY_LABELS: Record<QualityPreset, string> = {
  performance: '性能模式',
  standard: '标准画质',
  high: '高画质 (RTX)',
  ultra: '极致画质',
};

export function TopToolbar() {
  const running = useSimStore((s) => s.running);
  const speed = useSimStore((s) => s.speed);
  const theme = useSimStore((s) => s.theme);
  const quality = useSimStore((s) => s.quality);
  const cameraMode = useSimStore((s) => s.cameraMode);
  const showHeatmap = useSimStore((s) => s.showHeatmap);
  const mapsList = useSimStore((s) => s.mapsList);
  const activeMap = useSimStore((s) => s.activeMap);
  const worldMeta = useSimStore((s) => s.worldMeta);
  const sumoInfo = useSimStore((s) => s.sumoInfo);
  const isRecordingVideo = useSimStore((s) => s.isRecordingVideo);

  const setTheme = useSimStore((s) => s.setTheme);
  const setQuality = useSimStore((s) => s.setQuality);
  const setCameraMode = useSimStore((s) => s.setCameraMode);
  const setShowHeatmap = useSimStore((s) => s.setShowHeatmap);
  const toggleImmersiveUI = useSimStore((s) => s.toggleImmersiveUI);
  const setActiveMap = useSimStore((s) => s.setActiveMap);
  const setReportModalOpen = useSimStore((s) => s.setReportModalOpen);

  const handlePlayPause = async () => {
    await apiPost('/api/sim/control', { action: running ? 'pause' : 'play' });
  };

  const handleStep = async () => {
    await apiPost('/api/sim/control', { action: 'step', substeps: 4 });
  };

  const handleReset = async () => {
    await apiPost('/api/sim/control', { action: 'reset' });
  };

  const handleSpeed = async (sp: number) => {
    await apiPost('/api/sim/control', { action: running ? 'play' : 'pause', speed: sp });
  };

  const handleFastForward = async () => {
    await apiPost('/api/sim/fast-forward', { duration_sec: 60 });
  };

  const handleWeather = async (w: WeatherKind) => {
    await apiPost('/api/sim/config', { weather: w });
  };

  const handleTimePreset = async (hour: number) => {
    await apiPost('/api/sim/config', { time_of_day: hour });
  };

  const handleMapChange = async (mapId: string) => {
    const res = await apiPost<{ active_map: typeof activeMap }>('/api/maps/select', { map_id: mapId });
    if (res.active_map) setActiveMap(res.active_map);
  };

  const handleEngineSwitch = async (engineType: 'micro' | 'sumo') => {
    try {
      await apiPost('/api/sim/config', { engine_type: engineType });
    } catch (err) {
      alert(`切换引擎提示：${(err as Error).message}`);
    }
  };

  const weather = worldMeta?.weather ?? 'sunny';
  const clockStr = worldMeta?.clock ?? '08:15';

  return (
    <header
      id="top-control-toolbar"
      className="tf-panel h-11 px-2 flex items-center justify-between gap-1.5 z-30 border-b select-none shrink-0 overflow-x-auto"
    >
      {/* 左侧品牌标识与场景/仿真内核切换 */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 pr-1.5 border-r border-slate-700/60 shrink-0">
          <div className="w-6 h-6 rounded bg-blue-600 flex items-center justify-center text-white font-bold text-[11px] tracking-tight shadow-sm shrink-0">
            TF
          </div>
          <h1 className="text-xs font-bold tracking-wide whitespace-nowrap">TrafficFlow Pro</h1>
        </div>

        <select
          id="select-city-map"
          aria-label="选择城市路网地图"
          value={activeMap?.id ?? 'city_3x3_cbd'}
          onChange={(e) => void handleMapChange(e.target.value)}
          className="tf-input h-7 px-1.5 rounded text-xs font-medium w-36 shrink-0"
        >
          {mapsList.map((m) => (
            <option key={m.id} value={m.id}>
              [{m.grid_label}] {m.name}
            </option>
          ))}
        </select>

        <select
          id="select-sim-engine"
          aria-label="选择仿真物理引擎"
          value={worldMeta?.engine ?? 'micro'}
          onChange={(e) => void handleEngineSwitch(e.target.value as 'micro' | 'sumo')}
          className="tf-input h-7 px-1.5 rounded text-xs w-28 shrink-0 hidden 2xl:block"
          title={sumoInfo?.available ? `已检测到 ${sumoInfo.version}` : '未安装 SUMO 时使用内置微观内核'}
        >
          <option value="micro">原生微观 ({worldMeta?.car_following ?? 'IDM'})</option>
          <option value="sumo" disabled={!sumoInfo?.available}>
            Eclipse SUMO {sumoInfo?.available ? '(TraCI)' : ''}
          </option>
        </select>
      </div>

      {/* 中央仿真时间轴控制 */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          id="btn-sim-play-pause"
          type="button"
          onClick={() => void handlePlayPause()}
          className={`h-7 px-2 rounded text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
            running
              ? 'bg-amber-600/90 hover:bg-amber-500 text-white'
              : 'bg-blue-600 hover:bg-blue-500 text-white'
          }`}
          title="空格键暂停或继续"
        >
          {running ? <Pause className="w-3.5 h-3.5 shrink-0" /> : <Play className="w-3.5 h-3.5 shrink-0" />}
          <span>{running ? '暂停' : '运行'}</span>
        </button>

        <button
          id="btn-sim-step"
          type="button"
          onClick={() => void handleStep()}
          className="tf-card hover:border-blue-500 h-7 px-1.5 rounded text-xs flex items-center shrink-0"
          title="单步推进 1.0 秒"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>

        <button
          id="btn-sim-reset"
          type="button"
          onClick={() => void handleReset()}
          className="tf-card hover:border-blue-500 h-7 px-1.5 rounded text-xs flex items-center shrink-0"
          title="按当前随机种子重置仿真"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center bg-slate-900/60 dark:bg-graphite-900 rounded p-0.5 border border-slate-700/60 shrink-0">
          {SPEED_OPTIONS.map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => void handleSpeed(sp)}
              className={`px-1 py-0.5 rounded text-[11px] font-mono whitespace-nowrap transition ${
                Math.abs(speed - sp) < 0.05
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {sp}x
            </button>
          ))}
        </div>

        <button
          id="btn-headless-ff"
          type="button"
          onClick={() => void handleFastForward()}
          className="tf-card hover:border-cyan-500 h-7 px-1.5 rounded text-[11px] text-cyan-400 flex items-center gap-0.5 whitespace-nowrap shrink-0"
          title="后台高速无渲染推进 60 仿真秒"
        >
          <FastForward className="w-3.5 h-3.5 shrink-0" />
          <span>+60s</span>
        </button>
      </div>

      {/* 右侧：时钟/天气、镜头、热力、画质、截图录屏、实验报告与主题 */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          id="btn-clock-day-night"
          type="button"
          onClick={() => void handleTimePreset((worldMeta?.time_of_day ?? 8) < 17 ? 19.5 : 8.2)}
          className="font-mono text-xs text-cyan-400 font-semibold h-7 px-1.5 rounded tf-card hover:border-cyan-500 whitespace-nowrap shrink-0"
          title="点击快速切换日间早高峰 / 璀璨夜景模式"
        >
          {clockStr}
        </button>

        <div className="flex items-center rounded border border-slate-700/60 p-0.5 bg-slate-900/40 shrink-0">
          {(
            [
              { id: 'sunny', title: '晴天', Icon: Sun },
              { id: 'cloudy', title: '阴天', Icon: Cloud },
              { id: 'rainy', title: '雨天 (湿滑路面反光+降速)', Icon: CloudRain },
              { id: 'foggy', title: '雾天 (大雾低能见度)', Icon: CloudFog },
            ] as const
          ).map(({ id, title, Icon }) => (
            <button
              key={id}
              id={`btn-weather-${id}`}
              type="button"
              title={title}
              onClick={() => void handleWeather(id)}
              className={`p-1 rounded transition ${
                weather === id ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          ))}
        </div>

        <select
          id="select-camera-mode"
          aria-label="选择摄像机视角模式"
          value={cameraMode}
          onChange={(e) => setCameraMode(e.target.value as CameraMode)}
          className="tf-input h-7 px-1 rounded text-xs w-28 shrink-0"
        >
          {Object.entries(CAMERA_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>

        <button
          id="btn-toggle-heatmap"
          type="button"
          onClick={() => setShowHeatmap(!showHeatmap)}
          className={`h-7 px-1.5 rounded text-xs flex items-center gap-1 border whitespace-nowrap shrink-0 transition ${
            showHeatmap
              ? 'bg-orange-600 border-orange-400 text-white'
              : 'tf-card hover:border-orange-500'
          }`}
          title="切换 5 级道路拥堵热力图层"
        >
          <Flame className="w-3.5 h-3.5 shrink-0" />
          <span>热力</span>
        </button>

        <select
          id="select-quality-preset"
          aria-label="选择渲染画质档位"
          value={quality}
          onChange={(e) => setQuality(e.target.value as QualityPreset)}
          className="tf-input h-7 px-1 rounded text-xs w-24 shrink-0 hidden 2xl:block"
        >
          {Object.entries(QUALITY_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>

        <button
          id="btn-screenshot"
          type="button"
          onClick={() => window.dispatchEvent(new Event('tfpro:screenshot'))}
          className="tf-card hover:border-blue-500 h-7 px-1.5 rounded text-xs shrink-0"
          title="保存 3D 视口高清 PNG 截图"
        >
          <Camera className="w-3.5 h-3.5" />
        </button>
        <button
          id="btn-record-video"
          type="button"
          onClick={() => window.dispatchEvent(new Event('tfpro:toggle-record'))}
          className={`h-7 px-1.5 rounded text-xs border shrink-0 transition ${
            isRecordingVideo
              ? 'bg-red-600 border-red-400 text-white animate-pulse'
              : 'tf-card hover:border-red-500'
          }`}
          title={isRecordingVideo ? '点击结束录制并下载 WebM 仿真视频' : '录制仿真视频 (WebM)'}
        >
          <Video className="w-3.5 h-3.5" />
        </button>

        <button
          id="btn-open-report-modal"
          type="button"
          onClick={() => setReportModalOpen(true)}
          className="h-7 px-2 rounded text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1 whitespace-nowrap shrink-0"
          title="导出 PDF / Word / Excel / CSV 实验报告与管理存档"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
          <span>报告</span>
        </button>

        <button
          id="btn-toggle-theme"
          type="button"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="tf-card h-7 px-1.5 rounded text-xs shrink-0"
          title="切换深色石墨灰 / 浅色工程主题"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
        <button
          id="btn-immersive-fullscreen"
          type="button"
          onClick={toggleImmersiveUI}
          className="tf-card h-7 px-1.5 rounded text-xs shrink-0"
          title="沉浸全屏观看城市 (快捷键 H)"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
