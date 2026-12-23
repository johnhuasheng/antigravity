export type VehicleKind =
  | 'sedan'
  | 'suv'
  | 'ev'
  | 'taxi'
  | 'bus'
  | 'heavy_truck'
  | 'light_truck'
  | 'ambulance'
  | 'fire_truck'
  | 'motorcycle'
  | 'bicycle';

export type ZoneKind =
  | 'cbd'
  | 'office_tower'
  | 'mall'
  | 'residential'
  | 'industrial'
  | 'university'
  | 'school'
  | 'hospital'
  | 'fire_station'
  | 'bus_hub'
  | 'train_station'
  | 'parking'
  | 'park'
  | 'river'
  | 'bridge'
  | 'expressway'
  | 'elevated'
  | 'tunnel';

export type WeatherKind = 'sunny' | 'cloudy' | 'rainy' | 'foggy';
export type QualityPreset = 'performance' | 'standard' | 'high' | 'ultra';

export type CameraMode =
  | 'isometric_45'
  | 'top_down'
  | 'free_fly'
  | 'pedestrian_eye'
  | 'follow_vehicle'
  | 'driver_fpv'
  | 'intersection_cctv'
  | 'cinematic'
  | 'quad_monitor';

export type LeftSidebarTab =
  | 'algorithms'
  | 'signals'
  | 'editor'
  | 'events_campaigns'
  | 'rl_center'
  | 'arena'
  | 'projects';

export interface PhaseDefinition {
  phase_id: number;
  code: string;
  name_zh: string;
  green: number;
  yellow: number;
  all_red: number;
  min_green: number;
  max_green: number;
  enabled: boolean;
  allowed_movements: string[];
  ped_axes: string[];
}

export interface SignalPlanConfig {
  node_id: string;
  offset: number;
  mode: 'auto' | 'manual';
  manual_target_phase?: number | null;
  phase_sequence: number[];
  phases: PhaseDefinition[];
}

export interface IntersectionNode {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  node_type: 'cross' | 't_junction' | 'roundabout' | 'spawn' | 'ramp';
  has_signal: boolean;
  signal_plan?: SignalPlanConfig | null;
}

export interface RoadEdge {
  id: string;
  name: string;
  from_node: string;
  to_node: string;
  lanes: number;
  speed_limit: number;
  road_type: 'arterial' | 'secondary' | 'expressway' | 'elevated' | 'tunnel' | 'bridge' | 'local';
  one_way: boolean;
  elevation: number;
  control_points: [number, number][];
  has_sidewalk: boolean;
  has_median: boolean;
  has_bus_stop: boolean;
}

export interface CityZone {
  id: string;
  zone_type: ZoneKind;
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  rotation: number;
  height_scale: number;
  seed: number;
  nearest_node_id?: string | null;
}

export interface CityMap {
  id: string;
  name: string;
  description: string;
  grid_label: string;
  bounds: [number, number, number, number];
  river_z?: number | null;
  nodes: IntersectionNode[];
  edges: RoadEdge[];
  zones: CityZone[];
}

export interface VehicleFrameItem {
  id: string;
  k: VehicleKind;
  c: string;
  x: number;
  y: number;
  z: number;
  h: number;
  v: number;
  a: number;
  st: number;
  wa: number;
  br: number;
  ts: '' | 'L' | 'R' | 'H';
  em: number;
}

export interface PedestrianFrameItem {
  id: string;
  x: number;
  z: number;
  h: number;
  w: number;
  ph: number;
  c: string;
}

export interface SignalRuntimeState {
  node_id: string;
  current_phase_id: number;
  phase_code: string;
  phase_name: string;
  stage: 'GREEN' | 'YELLOW' | 'ALL_RED';
  elapsed: number;
  remaining_est: number;
  cycle_time: number;
  mode: 'auto' | 'manual';
  offset: number;
  switch_count: number;
  last_reason: string;
  lights: Record<string, 'G' | 'Y' | 'R'>;
  ped_ns: boolean;
  ped_ew: boolean;
  diagnostics: Record<string, unknown>;
}

export interface SimMetrics {
  sim_time: number;
  clock: string;
  active_vehicles: number;
  backlog_vehicles: number;
  pedestrian_count: number;
  completed_trips: number;
  throughput_vph: number;
  avg_speed_kmh: number;
  avg_wait_sec: number;
  avg_travel_sec: number;
  queue_length: number;
  congestion_index: number;
  saturation_pct: number;
  total_stops: number;
  cumulative_delay_sec: number;
  fuel_liters: number;
  co2_kg: number;
  density_veh_km: number;
  mfd_flow_vph: number;
  wait_histogram: number[];
  intersection_ranking: Array<{
    node_id: string;
    name: string;
    queue: number;
    vehicles: number;
    saturation_pct: number;
    phase_name: string;
  }>;
  zone_demand: Record<string, number>;
  edge_heat: Record<
    string,
    {
      count: number;
      queue: number;
      saturation: number;
      avg_speed_kmh: number;
      level: number;
    }
  >;
  physics_step_ms: number;
}

export interface ActiveEventItem {
  event_id: string;
  kind: string;
  name_zh: string;
  start_sim_time: number;
  duration: number;
  remaining: number;
  target_edge_id?: string | null;
  target_node_id?: string | null;
  target_vehicle_id?: string | null;
  x: number;
  z: number;
  description: string;
}

export interface WorldSnapshot {
  engine: 'micro' | 'sumo';
  car_following: 'IDM' | 'Krauss';
  routing_algo: 'astar' | 'dijkstra';
  algorithm: string;
  sim_time: number;
  time_of_day: number;
  clock: string;
  weather: WeatherKind;
  seed: number;
  vehicles: VehicleFrameItem[];
  pedestrians: PedestrianFrameItem[];
  signals: Record<string, SignalRuntimeState>;
  events: ActiveEventItem[];
  logs: Array<{ sim_time: number; clock: string; level: string; message: string }>;
  metrics: SimMetrics;
}

export interface HardwareStatus {
  os: string;
  python_version: string;
  cpu_cores: number;
  cpu_percent: number;
  ram_used_gb: number;
  ram_total_gb: number;
  ram_percent: number;
  cuda_available: boolean;
  gpu_name: string | null;
  gpu_util_percent: number | null;
  gpu_mem_used_mb: number | null;
  gpu_mem_total_mb: number | null;
}

export interface VehicleDetail {
  id: string;
  kind: VehicleKind;
  label_zh: string;
  color: string;
  speed_kmh: number;
  max_speed_kmh: number;
  accel: number;
  origin_node: string;
  dest_node: string;
  current_edge: string;
  lane: number;
  route: string[];
  route_idx: number;
  distance_traveled_m: number;
  remaining_distance_m: number;
  wait_time_sec: number;
  travel_time_sec: number;
  stop_count: number;
  reroute_count: number;
  next_turn: string;
  turn_signal: string;
  is_broken_down: boolean;
  aggressiveness: number;
}

export interface AlgorithmMeta {
  id: string;
  name_zh: string;
  category: string;
  principle: string;
  formula_latex: string;
  scenarios: string;
  pros: string[];
  cons: string[];
  default_params: Record<string, number | string>;
}

export interface CampaignLevel {
  level_id: number;
  title: string;
  subtitle: string;
  background: string;
  map_id: string;
  focus_node: string;
  time_of_day: number;
  weather: WeatherKind;
  demand_scale: number;
  initial_algorithm: string;
  initial_events: string[];
  permissions: string[];
  time_limit_sec: number;
  targets: {
    min_completed_trips: number;
    max_avg_wait_sec: number;
    max_congestion_index: number;
  };
  best_record?: { best_score: number; stars: number; passed: boolean } | null;
}

export interface CampaignProgress {
  level_id: number;
  title: string;
  elapsed_sec: number;
  remaining_sec: number;
  finished: boolean;
  passed: boolean;
  score: number;
  stars: number;
  targets: CampaignLevel['targets'];
  current_metrics: Record<string, number>;
  summary_zh: string;
}

export interface RLStatus {
  status: 'idle' | 'running' | 'paused' | 'completed' | 'stopped' | 'error';
  algo: 'DQN' | 'PPO' | 'A2C';
  learning_rate: number;
  episodes: number;
  episode_duration_sec: number;
  demand_scale: number;
  map_id: string;
  reward_weights: Record<string, number>;
  device: string;
  current_timesteps: number;
  total_target_timesteps: number;
  progress_pct: number;
  steps_per_sec: number;
  elapsed_sec: number;
  best_reward: number | null;
  active_model_name: string | null;
  model_loaded: boolean;
  error_message: string;
  history: Array<{
    episode: number;
    reward: number;
    avg_wait_sec: number;
    avg_queue: number;
    completed_trips: number;
    timesteps: number;
  }>;
  last_evaluation: {
    eval_seed: number;
    duration_sec: number;
    algo: string;
    baseline_fixed_time: Record<string, number>;
    rl_model_metrics: Record<string, number>;
    wait_reduction_pct: number;
  } | null;
  saved_models: Array<{
    name: string;
    algo: string;
    timesteps?: number;
    best_reward?: number | null;
    saved_at?: string;
  }>;
  hardware: HardwareStatus;
}

export interface ArenaSnapshot {
  seed: number;
  sim_time: number;
  duration_sec: number;
  finished: boolean;
  leader: string;
  left: {
    controller: string;
    label_zh: string;
    eval: Record<string, number>;
    world: WorldSnapshot;
  };
  right: {
    controller: string;
    label_zh: string;
    eval: Record<string, number>;
    world: WorldSnapshot;
  };
}
