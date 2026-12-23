import { create } from 'zustand';
import type {
  AlgorithmMeta,
  ArenaSnapshot,
  CameraMode,
  CampaignLevel,
  CampaignProgress,
  CityMap,
  HardwareStatus,
  LeftSidebarTab,
  PedestrianFrameItem,
  QualityPreset,
  RLStatus,
  SignalRuntimeState,
  SimMetrics,
  VehicleDetail,
  VehicleFrameItem,
  WorldSnapshot,
} from '../types/simulation';

/**
 * 非响应式高频双缓冲运动池（供 Three.js useFrame 在 60FPS 下零 React 重绘开销平滑插值读取）。
 */
export interface MotionBufferState {
  prevVehicles: Map<string, VehicleFrameItem>;
  currVehicles: Map<string, VehicleFrameItem>;
  prevPeds: Map<string, PedestrianFrameItem>;
  currPeds: Map<string, PedestrianFrameItem>;
  signals: Record<string, SignalRuntimeState>;
  lastFramePerfMs: number;
  frameIntervalMs: number;
  timeOfDay: number;
  weather: 'sunny' | 'cloudy' | 'rainy' | 'foggy';
}

export const motionBuffer: MotionBufferState = {
  prevVehicles: new Map(),
  currVehicles: new Map(),
  prevPeds: new Map(),
  currPeds: new Map(),
  signals: {},
  lastFramePerfMs: performance.now(),
  frameIntervalMs: 65,
  timeOfDay: 8.25,
  weather: 'sunny',
};

export function shortestAngleLerp(a: number, b: number, t: number): number {
  const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

export function pushWorldToMotionBuffer(world: WorldSnapshot): void {
  const now = performance.now();
  const dt = Math.max(25, Math.min(220, now - motionBuffer.lastFramePerfMs));
  motionBuffer.frameIntervalMs = motionBuffer.frameIntervalMs * 0.7 + dt * 0.3;
  motionBuffer.lastFramePerfMs = now;

  motionBuffer.prevVehicles = motionBuffer.currVehicles;
  const nextVeh = new Map<string, VehicleFrameItem>();
  for (const v of world.vehicles) {
    nextVeh.set(v.id, v);
  }
  motionBuffer.currVehicles = nextVeh;

  motionBuffer.prevPeds = motionBuffer.currPeds;
  const nextPeds = new Map<string, PedestrianFrameItem>();
  for (const p of world.pedestrians) {
    nextPeds.set(p.id, p);
  }
  motionBuffer.currPeds = nextPeds;

  motionBuffer.signals = world.signals;
  motionBuffer.timeOfDay = world.time_of_day;
  motionBuffer.weather = world.weather;
}

export interface RenderPerfStats {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  wsLatencyMs: number;
}

interface AppStore {
  initialized: boolean;
  wsConnected: boolean;
  running: boolean;
  speed: number;
  theme: 'dark' | 'light';
  quality: QualityPreset;
  cameraMode: CameraMode;
  showHeatmap: boolean;
  immersiveHideUI: boolean;
  activeLeftTab: LeftSidebarTab;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  bottomCollapsed: boolean;
  leftWidth: number;
  rightWidth: number;
  bottomHeight: number;
  editor2DMode: boolean;

  mapsList: Array<{
    id: string;
    name: string;
    description: string;
    grid_label: string;
    node_count: number;
    edge_count: number;
    zone_count: number;
  }>;
  activeMap: CityMap | null;
  algorithms: Record<string, AlgorithmMeta>;
  eventsCatalog: Record<string, { kind: string; name_zh: string; default_duration: number; description: string }>;
  conflictMatrix: { movements: string[]; matrix: number[][] };
  campaigns: CampaignLevel[];
  activeCampaignProgress: CampaignProgress | null;
  signalPresets: Array<{ id: number; name: string; plan: unknown }>;
  benchmarkComparisons: Array<Record<string, unknown>>;
  projectsList: Array<Record<string, unknown>>;

  worldMeta: Omit<WorldSnapshot, 'vehicles' | 'pedestrians'> | null;
  metricsHistory: SimMetrics[];
  hardware: HardwareStatus | null;
  sumoInfo: { available: boolean; version: string | null } | null;
  rlStatus: RLStatus | null;
  arenaSnapshot: ArenaSnapshot | null;

  selectedNodeId: string | null;
  selectedVehicleId: string | null;
  selectedVehicleDetail: VehicleDetail | null;
  timingModalNodeId: string | null;
  reportModalOpen: boolean;

  renderPerf: RenderPerfStats;
  isRecordingVideo: boolean;

  setTheme: (theme: 'dark' | 'light') => void;
  setQuality: (q: QualityPreset) => void;
  setCameraMode: (m: CameraMode) => void;
  setShowHeatmap: (v: boolean) => void;
  toggleImmersiveUI: () => void;
  setActiveLeftTab: (tab: LeftSidebarTab) => void;
  setLeftCollapsed: (c: boolean) => void;
  setRightCollapsed: (c: boolean) => void;
  setBottomCollapsed: (c: boolean) => void;
  setLeftWidth: (w: number) => void;
  setRightWidth: (w: number) => void;
  setBottomHeight: (h: number) => void;
  setEditor2DMode: (v: boolean) => void;
  selectNode: (id: string | null) => void;
  selectVehicle: (id: string | null, detail?: VehicleDetail | null) => void;
  openTimingModal: (nodeId: string | null) => void;
  setReportModalOpen: (v: boolean) => void;
  updateRenderPerf: (perf: Partial<RenderPerfStats>) => void;
  setIsRecordingVideo: (v: boolean) => void;

  hydrateBootstrap: (payload: Record<string, unknown>) => void;
  ingestWsFrame: (payload: Record<string, unknown>, wsLatencyMs: number) => void;
  setActiveMap: (cmap: CityMap) => void;
  setRlStatus: (st: RLStatus) => void;
  setArenaSnapshot: (ar: ArenaSnapshot | null) => void;
  setBenchmarkComparisons: (rows: Array<Record<string, unknown>>) => void;
}

let lastUiCommitMs = 0;

export const useSimStore = create<AppStore>((set, get) => ({
  initialized: false,
  wsConnected: false,
  running: true,
  speed: 1.0,
  theme: 'dark',
  quality: 'high',
  cameraMode: 'isometric_45',
  showHeatmap: false,
  immersiveHideUI: false,
  activeLeftTab: 'algorithms',
  leftCollapsed: false,
  rightCollapsed: false,
  bottomCollapsed: false,
  leftWidth: 320,
  rightWidth: 332,
  bottomHeight: 236,
  editor2DMode: false,

  mapsList: [],
  activeMap: null,
  algorithms: {},
  eventsCatalog: {},
  conflictMatrix: { movements: [], matrix: [] },
  campaigns: [],
  activeCampaignProgress: null,
  signalPresets: [],
  benchmarkComparisons: [],
  projectsList: [],

  worldMeta: null,
  metricsHistory: [],
  hardware: null,
  sumoInfo: null,
  rlStatus: null,
  arenaSnapshot: null,

  selectedNodeId: 'N_1_1',
  selectedVehicleId: null,
  selectedVehicleDetail: null,
  timingModalNodeId: null,
  reportModalOpen: false,

  renderPerf: {
    fps: 60,
    frameTimeMs: 16.6,
    drawCalls: 0,
    triangles: 0,
    wsLatencyMs: 2,
  },
  isRecordingVideo: false,

  setTheme: (theme) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    set({ theme });
  },
  setQuality: (quality) => set({ quality }),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  setShowHeatmap: (showHeatmap) => set({ showHeatmap }),
  toggleImmersiveUI: () => set((s) => ({ immersiveHideUI: !s.immersiveHideUI })),
  setActiveLeftTab: (activeLeftTab) =>
    set({
      activeLeftTab,
      leftCollapsed: false,
      editor2DMode: activeLeftTab === 'editor' ? get().editor2DMode : false,
    }),
  setLeftCollapsed: (leftCollapsed) => set({ leftCollapsed }),
  setRightCollapsed: (rightCollapsed) => set({ rightCollapsed }),
  setBottomCollapsed: (bottomCollapsed) => set({ bottomCollapsed }),
  setLeftWidth: (w) => set({ leftWidth: Math.max(268, Math.min(480, w)) }),
  setRightWidth: (w) => set({ rightWidth: Math.max(280, Math.min(480, w)) }),
  setBottomHeight: (h) => set({ bottomHeight: Math.max(175, Math.min(420, h)) }),
  setEditor2DMode: (editor2DMode) => set({ editor2DMode }),

  selectNode: (selectedNodeId) => set({ selectedNodeId, selectedVehicleId: null, selectedVehicleDetail: null, rightCollapsed: false }),
  selectVehicle: (selectedVehicleId, detail = null) =>
    set({ selectedVehicleId, selectedVehicleDetail: detail, rightCollapsed: false }),
  openTimingModal: (timingModalNodeId) => set({ timingModalNodeId }),
  setReportModalOpen: (reportModalOpen) => set({ reportModalOpen }),
  updateRenderPerf: (perf) => set((s) => ({ renderPerf: { ...s.renderPerf, ...perf } })),
  setIsRecordingVideo: (isRecordingVideo) => set({ isRecordingVideo }),

  hydrateBootstrap: (payload) => {
    const world = payload.world as WorldSnapshot;
    pushWorldToMotionBuffer(world);
    const { vehicles: _v, pedestrians: _p, ...meta } = world;
    set({
      initialized: true,
      running: Boolean(payload.running),
      speed: Number(payload.speed ?? 1.0),
      sumoInfo: payload.sumo as { available: boolean; version: string | null },
      hardware: payload.hardware as HardwareStatus,
      mapsList: payload.maps as AppStore['mapsList'],
      activeMap: payload.active_map as CityMap,
      algorithms: payload.algorithms as Record<string, AlgorithmMeta>,
      eventsCatalog: payload.events_catalog as AppStore['eventsCatalog'],
      conflictMatrix: payload.conflict_matrix as AppStore['conflictMatrix'],
      campaigns: payload.campaigns as CampaignLevel[],
      signalPresets: (payload.signal_presets as AppStore['signalPresets']) ?? [],
      benchmarkComparisons: (payload.benchmark_comparisons as Array<Record<string, unknown>>) ?? [],
      projectsList: (payload.projects as Array<Record<string, unknown>>) ?? [],
      rlStatus: payload.rl_status as RLStatus,
      worldMeta: meta,
      metricsHistory: (payload.metrics_history as SimMetrics[]) ?? [world.metrics],
      selectedNodeId: (payload.active_map as CityMap)?.nodes.find((n) => n.has_signal)?.id ?? null,
    });
  },

  ingestWsFrame: (payload, wsLatencyMs) => {
    const world = payload.world as WorldSnapshot | undefined;
    if (!world) return;
    pushWorldToMotionBuffer(world);

    // 3D 插值缓冲每帧即时更新，React UI 面板限流至约 4Hz 更新，彻底消除 DOM 重排抢占 GPU 帧率
    const now = performance.now();
    if (now - lastUiCommitMs < 240) return;
    lastUiCommitMs = now;

    const { vehicles: _v, pedestrians: _p, ...meta } = world;
    set((state) => {
      const hist = state.metricsHistory;
      const lastSimT = hist.length > 0 ? hist[hist.length - 1].sim_time : -999;
      const nextHist =
        world.metrics.sim_time - lastSimT >= 1.9
          ? [...hist.slice(-119), world.metrics]
          : hist;

      return {
        wsConnected: true,
        running: Boolean(payload.running),
        speed: Number(payload.speed ?? state.speed),
        worldMeta: meta,
        metricsHistory: nextHist,
        hardware: (payload.hardware as HardwareStatus) ?? state.hardware,
        activeCampaignProgress: (payload.campaign as CampaignProgress | undefined) ?? null,
        arenaSnapshot: (payload.arena as ArenaSnapshot | undefined) ?? null,
        rlStatus: (payload.rl_live as RLStatus) ?? state.rlStatus,
        renderPerf: { ...state.renderPerf, wsLatencyMs },
      };
    });
  },

  setActiveMap: (activeMap) =>
    set({
      activeMap,
      selectedNodeId: activeMap.nodes.find((n) => n.has_signal)?.id ?? null,
    }),
  setRlStatus: (rlStatus) => set({ rlStatus }),
  setArenaSnapshot: (arenaSnapshot) => set({ arenaSnapshot }),
  setBenchmarkComparisons: (benchmarkComparisons) => set({ benchmarkComparisons }),
}));
