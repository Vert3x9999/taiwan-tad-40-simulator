export type ThemeMode = 'dark' | 'light';

export type Locale = 'zh-TW' | 'en';

export type CameraMode = '2d' | '2.5d' | 'fsd';

export type PolicyId =
  | 'fixed_priority'
  | 'conservative_wait'
  | 'cost_backoff'
  | 'ehmi_intent';

export type EhmiOverrideMode = 'auto' | 'on' | 'off';

export type PlaybackSpeed = 0.25 | 0.5 | 1 | 1.5 | 2;

export type LoopMode = 'all' | 'conflict' | 'once';

export type QualityMode = 'auto' | 'high' | 'eco';

export type ResolvedQuality = 'high' | 'eco';

export type EgoStatusKey = 'cruise' | 'yield' | 'hold' | 'avoid' | 'deadlock';

export type EhmiMode = 'off' | 'yield_amber' | 'caution_pulse' | 'blocked_coral';

export interface TelemetrySnapshot {
  simTimeS: number;
  frameIndex: number;
  ego: {
    speedMps: number;
    speedKmh: number;
    accelMps2: number;
    headingRad: number;
    statusKey: EgoStatusKey;
    ehmiActive: boolean;
    ehmiMode: EhmiMode;
  };
  actorsById: Record<string, { speedMps: number; speedKmh: number; statusKey: string }>;
  minVehicleClearanceM: number;
  minVruClearanceM: number;
  minTtcS: number | null;
}

export interface OverlayFlags {
  obb: boolean;
  lanes: boolean;
  occlusion: boolean;
  meters: boolean;
}

export type TimeOfDay =
  | 'dawn_low_sun'
  | 'noon_harsh'
  | 'dusk_rush'
  | 'night_urban'
  | 'night_glare'
  | 'tunnel_transition';

export type WeatherKind =
  | 'clear_dry'
  | 'humid_haze'
  | 'light_rain'
  | 'heavy_downpour'
  | 'dense_fog'
  | 'windy_gust';

export interface ClimateProfile {
  time_of_day: TimeOfDay;
  weather: WeatherKind;
  friction_mu: number;
  misread_delta: number;
  visibility_m: number;
  rain_intensity: number;
  fog_density: number;
  wind_mps: number;
}

export type EntityType =
  | 'ego'
  | 'sedan'
  | 'suv'
  | 'taxi'
  | 'ambulance'
  | 'fire_truck'
  | 'bus'
  | 'garbage_truck'
  | 'work_truck'
  | 'heavy_truck'
  | 'semi_truck'
  | 'scooter'
  | 'micro_ebike'
  | 'bicycle'
  | 'pedestrian'
  | 'ped_stroller'
  | 'ped_wheelchair'
  | 'flagger'
  | 'crossing_guard';

export type EndState = 'cleared' | 'deadlock_timeout' | 'parked_complete';

export interface TimelineMilestones {
  conflict_start_s: number;
  yield_trigger_s: number;
  cleared_s: number | null;
  exit_fade_start_s?: number | null;
  special_event_s?: number;
  special_event_key?: string;
}

export interface TwMarkingItem {
  id?: string;
  kind:
    | 'two_stage_turn_box'
    | 'no_motorcycle_lane'
    | 'scooter_stop_box'
    | 'slow_vehicle_lane'
    | 'yellow_box_junction'
    | 'green_crosswalk_refuge'
    | 'offset_left_turn'
    | 'optical_speed_bars'
    | 'reversible_lane'
    | 'divider_gap'
    | 'rail_tracks';
  x: number;
  y: number;
  heading: number;
  width?: number;
  length?: number;
  points?: Point2D[];
  polygon?: Point2D[];
  label?: string;
  overflow?: boolean;
  sign_pos?: Point2D;
  refuge_island?: {
    x: number;
    y: number;
    heading: number;
    width: number;
    length: number;
  };
  gap_center?: Point2D;
  gap_length?: number;
  [key: string]: unknown;
}

export interface TwSignalItem {
  id?: string;
  kind:
    | 'flashing_yellow_red'
    | 'flashing_ped_signal'
    | 'exclusive_ped_phase'
    | 'leading_ped_interval'
    | 'rail_crossing'
    | 'reversible_gantry';
  x: number;
  y: number;
  heading: number;
  cycle_s?: number;
  phase_offset_s?: number;
  gate_close_s?: number;
  gate_open_s?: number;
  flashing_start_s?: number;
  gantry_lanes?: Array<{
    offset_m: number;
    state: 'green_arrow' | 'red_x';
    switch_s?: number;
  }>;
  signal_role?: 'yellow' | 'red' | 'ped' | 'rail' | 'gantry';
  sync_to_signal_phase?: boolean;
  [key: string]: unknown;
}

export interface TwHazardSpec {
  id?: string;
  kind:
    | 'double_parking_bypass'
    | 'micro_ebike'
    | 'dooring_event'
    | 'divider_gap_cutin'
    | 'off_tracking_blindspot'
    | 'creep_and_peek';
  trigger_s?: number;
  duration_s?: number;
  target_prop_id?: string;
  actor_id?: string;
  x?: number;
  y?: number;
  heading?: number;
  side?: 'left' | 'right';
  sweep_radius_m?: number;
  sweep_arc_rad?: number;
  [key: string]: unknown;
}

export interface VisualNoiseItem {
  id?: string;
  kind:
    | 'asphalt_patch'
    | 'drain_manhole'
    | 'wet_ghost_reflection'
    | 'blacked_out_markings'
    | 'branch_occluded_sign'
    | 'elevated_bridge_stripes';
  x: number;
  y: number;
  heading: number;
  length?: number;
  width?: number;
  spacing_m?: number;
  count?: number;
  shape?: 'rect' | 'circle' | 'grate';
  sign_kind?: 'stop' | 'yield';
  [key: string]: unknown;
}

export type StaticPropType =
  | 'stall'
  | 'night_stall'
  | 'umbrella'
  | 'cone'
  | 'sedan'
  | 'suv'
  | 'taxi'
  | 'work_truck'
  | 'bus'
  | 'garbage_truck'
  | 'island'
  | 'jersey_barrier'
  | 'sound_wall'
  | 'gantry'
  | 'arcade_pillar'
  | 'bus_shelter'
  | 'barricade'
  | 'arrow_board'
  | 'garage_pillar'
  | 'convex_mirror'
  | 'guardrail'
  | 'tree';

export type Point2D = [number, number];

export interface EntityDimension {
  length?: number;
  width?: number;
  mirror_width?: number;
  height: number;
  wheelbase?: number;
  min_turn_radius?: number;
  radius?: number;
  diameter?: number;
  pole_radius?: number;
  depth?: number;
}

export interface DimensionsConfig {
  schema_version?: string;
  unit?: string;
  entities: {
    ego: EntityDimension & {
      length: number;
      width: number;
      mirror_width: number;
      height: number;
      wheelbase: number;
      min_turn_radius: number;
    };
    sedan: EntityDimension & { length: number; width: number; height: number };
    ambulance: EntityDimension & { length: number; width: number; height: number };
    work_truck: EntityDimension & { length: number; width: number; height: number };
    heavy_truck: EntityDimension & { length: number; width: number; height: number };
    scooter: EntityDimension & { length: number; width: number; height: number };
    pedestrian: EntityDimension & { length: number; width: number; height: number; radius: number };
    flagger: EntityDimension & { length: number; width: number; height: number; radius: number };
    cone: EntityDimension & { length: number; width: number; height: number };
    umbrella: EntityDimension & { diameter: number; radius: number; height: number; pole_radius: number };
    stall: EntityDimension & { depth: number; length: number; height: number };
    [key: string]: EntityDimension;
  };
  roads: {
    freeway: { lane_width: number; shoulder_width: number; accel_ramp_width: number };
    expressway: { lane_width: number };
    urban: { fast_lane: number; mixed_lane: number; scooter_lane: number };
    narrow_alley: {
      total_width_min: number;
      total_width_max: number;
      clear_width_min: number;
      clear_width_max: number;
    };
    peak_market: { total_width: number; stall_encroachment_each_side: number; clear_width: number };
    skewed_offset_junction: { angle_deg: number; centerline_offset_m: number; lane_width: number };
    roundabout: { island_radius: number; ring_width: number };
    crosswalk: { stripe_width: number; stripe_gap: number; length: number };
    [key: string]: Record<string, number>;
  };
}

export interface ScenarioRoadSpec {
  road_class: string;
  clear_width_m: number;
  angle_deg?: number;
  offset_m?: number;
  lane_width_m: number;
  summary: string;
  summary_en?: string;
}

export interface RoadBlueprint {
  blueprint_id: string;
  road_class: string;
  total_width_m: number;
  clear_width_m: number;
  lane_count: number;
  angle_deg?: number;
  offset_m?: number;
  curvature_inv_m?: number;
  has_forbidden_zone?: boolean;
  [key: string]: unknown;
}

export interface ScenarioDefaultParams {
  scenario_type?: string;
  policy?: PolicyId;
  signal_detect_rate?: number;
  signal_misread_rate?: number;
  ehmi_enabled?: boolean;
  ped_density?: number;
  scooter_density?: number;
  stall_encroachment?: number;
  [key: string]: unknown;
}

export type OpponentMode = 'yielding' | 'non_yielding';
export type MarketPeriod = 'morning' | 'night';
export type ParkingDensityMode = 'low' | 'high';
export type CrashSeverityMode = 'minor' | 'moderate' | 'severe';
export type WeatherOverrideMode = 'default' | 'clear_dry' | 'heavy_downpour' | 'dense_fog';
export type WorkzoneScaleMode = 'single_side' | 'severe_block';
export type HighwaySubcategory =
  | 'exit_queue_spillback'
  | 'crash_lane_closure'
  | 'stop_and_go_wave'
  | 'ramp_metering_merge';

export interface ScenarioDeepLinkPreset {
  code: string;
  policy?: PolicyId;
  weatherOverride?: WeatherOverrideMode;
  marketPeriod?: MarketPeriod;
  crashSeverity?: CrashSeverityMode;
  parkingDensity?: ParkingDensityMode;
  opponentMode?: OpponentMode;
  workzoneScale?: WorkzoneScaleMode;
  detectRate?: number;
  misreadRate?: number;
  ehmiOverride?: EhmiOverrideMode;
  cameraMode?: CameraMode;
  obb?: boolean;
  lanes?: boolean;
  occlusion?: boolean;
  meters?: boolean;
  autoSlowMo?: boolean;
  pauseForFrameStep?: boolean;
  loopMode?: LoopMode;
  nonce?: number;
}

export interface RoadWidthSpec {
  total_width_m: number;
  clear_width_m: number;
  lane_width_m: number;
  lane_count: number;
}

export interface LaneArrowSpec {
  lane_id: string;
  x: number;
  y: number;
  heading: number;
  is_mixed_lane: boolean;
  arrow: 'straight' | 'straight_left' | 'straight_right' | 'straight_left_right' | 'left_only' | 'right_only' | 'none';
}

export interface ScenarioCapabilities {
  /** Market / procession time-of-day toggle (morning vs night) */
  hasMarketPeriod: boolean;
  defaultMarketPeriod: MarketPeriod;
  /** 3-level crash severity toggle (minor / moderate / severe) */
  hasCrashSeverity: boolean;
  defaultCrashSeverity: CrashSeverityMode;
  /** Traffic or parking density toggle (low vs high) */
  hasDensityMode: boolean;
  defaultDensityMode: ParkingDensityMode;
  /** Client-side actor thinning when low density is selected without baked density_modes */
  supportsTrafficThinning: boolean;
  /** Client-side stall/umbrella thinning for off-peak market scenarios */
  supportsStallThinning: boolean;
  /** Opponent attitude toggle (yielding vs non-yielding) */
  hasOpponentMode: boolean;
  defaultOpponentMode: OpponentMode;
  /** Workzone / roadside obstruction scale toggle (single_side vs severe_block) */
  hasWorkzoneScale: boolean;
  defaultWorkzoneScale: WorkzoneScaleMode;
  /** Client-side curbside warning cone augmentation for severe obstruction */
  supportsCurbsideConeAugmentation: boolean;
  /** Optional highway regime subcategory badge */
  highwaySubcategory: HighwaySubcategory | null;
  /** True when at least one scenario-specific capability control should mount in ScenarioCapabilitySlot */
  hasAnySpecialControls: boolean;
}

export interface ScenarioMeta {
  id: string;
  code: string;
  category: string;
  category_label: string;
  category_label_en?: string;
  is_official_scope: boolean;
  scope_tag?: string;
  scope_tag_en?: string;
  name: string;
  name_en?: string;
  description: string;
  description_en?: string;
  template_id: string;
  template_label?: string;
  weather_tint?: string;
  climate_profile?: ClimateProfile;
  road_blueprint?: RoadBlueprint;
  prop_manifest?: Record<string, number>;
  actor_manifest?: Record<string, number>;
  fingerprint?: string;
  default_policy?: PolicyId;
  default_ehmi?: boolean;
  default_params?: ScenarioDefaultParams;
  road_spec?: ScenarioRoadSpec;
  road_width_spec?: RoadWidthSpec;
  opponent_modes?: OpponentMode[];
  opponent_mode?: OpponentMode;
  market_periods?: MarketPeriod[];
  default_market_period?: MarketPeriod;
  density_modes?: ParkingDensityMode[];
  default_density?: ParkingDensityMode;
  crash_severities?: CrashSeverityMode[];
  default_crash_severity?: CrashSeverityMode;
  workzone_scales?: WorkzoneScaleMode[];
  default_workzone_scale?: WorkzoneScaleMode;
  highway_subcategory?: HighwaySubcategory;
  /** Optional explicit data-driven capability declaration for ScenarioCapabilitySlot */
  capabilities?: Partial<ScenarioCapabilities>;
  source_id?: string;
  source_title: string;
  source_title_en?: string;
  source_url: string;
  risk_focus?: string;
  taiwan_context?: string;
  tw_markings?: string[];
  tw_signals?: string[];
  tw_hazards?: string[];
  visual_noise?: string[];
  tw_feature_tags?: string[];
  end_state?: EndState;
  timeline_milestones?: TimelineMilestones;
}

export interface SourceRegistryItem {
  id: string;
  title: string;
  title_en?: string;
  url: string;
}

export interface ScenariosCatalog {
  schema_version: string;
  project: string;
  updated_at: string;
  total_scenarios: number;
  official_scope_count: number;
  research_extension_count: number;
  disclaimer: string;
  disclaimer_en?: string;
  sources_registry?: SourceRegistryItem[];
  scenarios: ScenarioMeta[];
}

export type ScenariosIndexFile = ScenariosCatalog;

export interface RoadBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ForbiddenZone {
  id: string;
  label: string;
  label_en?: string;
  polygon: Point2D[];
}

export interface RoadLane {
  id: string;
  kind: string;
  width: number;
  centerline: Point2D[];
}

export interface CrosswalkSpec {
  x: number;
  y: number;
  heading: number;
  width: number;
  length: number;
  stripe_width: number;
  stripe_gap: number;
}

export type MarkingKind =
  | 'solid'
  | 'double_yellow'
  | 'dashed'
  | 'stop_line'
  | 'road_edge'
  | 'curb'
  | 'red_line'
  | 'gore_hatch';

export interface RoadMarking {
  kind: MarkingKind;
  points: Point2D[];
}

export interface StaticProp {
  id: string;
  type: StaticPropType;
  x: number;
  y: number;
  heading: number;
  length?: number;
  width?: number;
  height?: number;
  radius?: number;
  color_variant?: string;
}

export interface MeterAnnotation {
  p1: Point2D;
  p2: Point2D;
  label: string;
  label_en?: string;
}

export interface RoadGeometry {
  bounds: RoadBounds;
  drivable_polygon: Point2D[];
  road_buffered_polygon?: Point2D[];
  drivable_holes?: Point2D[][];
  pedestrian_walkable?: Point2D[][];
  forbidden_zones: ForbiddenZone[];
  lanes: RoadLane[];
  crosswalks: CrosswalkSpec[];
  markings: RoadMarking[];
  static_props: StaticProp[];
  density_props?: Record<ParkingDensityMode, StaticProp[]>;
  severity_variants?: Record<
    CrashSeverityMode,
    { static_props: StaticProp[]; forbidden_zones: ForbiddenZone[] }
  >;
  workzone_variants?: Record<
    WorkzoneScaleMode,
    { static_props: StaticProp[]; forbidden_zones: ForbiddenZone[] }
  >;
  meter_annotations: MeterAnnotation[];
  tw_markings?: TwMarkingItem[];
  tw_signals?: TwSignalItem[];
  tw_hazards?: TwHazardSpec[];
  visual_noise?: VisualNoiseItem[];
  road_width_spec?: RoadWidthSpec;
  lane_arrows?: LaneArrowSpec[];
  metadata?: {
    angle_deg?: number;
    offset_m?: number;
    clear_width_m?: number;
    blueprint_id?: string;
    [key: string]: unknown;
  };
}

export type RoadGeometriesMap = Record<string, RoadGeometry>;

export type TrafficParticipantRole =
  | 'ego'
  | 'scripted_hazard'
  | 'ambient_traffic'
  | 'vru';

export interface TrajectoryActor {
  id: string;
  type: EntityType;
  role: string;
  /** Semantic Stage 2/4 traffic participant role distinguishing scripted hazards from law-abiding ambient traffic. */
  trafficRole?: TrafficParticipantRole;
  label: string;
  label_en?: string;
  length: number;
  width: number;
  height: number;
  /** Explicit flag for scripted red-light runners / cut-in / violator / priority emergency NPCs. */
  isScriptedViolator?: boolean;
  /** Explicit flag for stalled/accident/shoulder hazard vehicles emitting double-amber hazard flashers. */
  isHazard?: boolean;
}

export type EntityMotionState =
  | 'moving'
  | 'yielding'
  | 'deadlock'
  | 'stopped'
  | 'reversing'
  | 'emergency';

export interface SimEntityState {
  id: string;
  x: number;
  y: number;
  z?: number;
  pitch?: number;
  heading: number;
  speed: number;
  steer: number;
  state: EntityMotionState;
  v?: number;
  brake?: boolean;
  reverse?: boolean;
  hazard?: boolean;
  turn?: -1 | 0 | 1;
  ehmi: boolean;
  siren: boolean;
  turn_signal: -1 | 0 | 1;
  phase: number;
}

export type SignalAspect = 'GREEN' | 'YELLOW' | 'RED';

export type SignalAxis = 'primary' | 'cross';

export interface SignalPhaseSnapshot {
  active: boolean;
  simTime: number;
  primaryAxisWorld: 'ew' | 'ns';
  primary: SignalAspect;
  cross: SignalAspect;
  isAllRed: boolean;
  primaryLeftArrow: boolean;
  crossLeftArrow: boolean;
  phaseLabel: string;
  remainingSec: number;
}

export interface OcclusionSector {
  origin: Point2D;
  polygon: Point2D[];
}

export interface SimFrame {
  t: number;
  entities: SimEntityState[];
  wait_edges: [string, string][];
  occlusion_sectors: OcclusionSector[];
}

export interface PolicyKpis {
  deadlock_rate: number;
  mean_recovery_sec: number;
  p95_wait_sec: number;
  min_ttc_sec: number;
}

export interface SimEvent {
  t: number;
  actor_id: string;
  kind: string;
  message: string;
  message_en?: string;
  severity: 'info' | 'yield' | 'alert';
}

export interface PolicyTrajectoryData {
  duration?: number;
  end_state?: EndState;
  timeline_milestones?: TimelineMilestones;
  kpis: PolicyKpis;
  events: SimEvent[];
  frames: SimFrame[];
}

export interface ScenarioTrajectoryVariant {
  actors: TrajectoryActor[];
  policies: Record<PolicyId, PolicyTrajectoryData>;
}

export interface ScenarioTrajectoryFile {
  code: string;
  dt: number;
  duration: number;
  actors: TrajectoryActor[];
  policies: Record<PolicyId, PolicyTrajectoryData>;
  opponent_mode?: OpponentMode;
  opponent_modes?: Record<OpponentMode, Record<PolicyId, PolicyTrajectoryData>>;
  density_mode?: ParkingDensityMode;
  density_modes?: Record<ParkingDensityMode, ScenarioTrajectoryVariant>;
  crash_severity?: CrashSeverityMode;
  severity_modes?: Record<CrashSeverityMode, ScenarioTrajectoryVariant>;
  workzone_scale?: WorkzoneScaleMode;
  workzone_modes?: Record<WorkzoneScaleMode, ScenarioTrajectoryVariant>;
}

export interface SampleResultRow {
  code: string;
  scenario_id: string;
  name: string;
  name_en?: string;
  template_id: string;
  is_official_scope: boolean;
  policy: PolicyId;
  signal_detect_rate: number;
  signal_misread_rate: number;
  ehmi_enabled: boolean;
  deadlock_rate: number;
  mean_recovery_sec: number;
  p95_wait_sec: number;
  min_ttc_sec: number;
  episodes: number;
  hardware_profile: string;
  overlap_count: number;
  off_road_count: number;
}

export interface SampleResultsFile {
  schema_version?: string;
  simulator_version?: string;
  project?: string;
  data_provenance?: string;
  disclaimer?: string;
  disclaimer_en?: string;
  generated_at?: string;
  meta?: Record<string, unknown>;
  runs: SampleResultRow[];
}

export interface HoveredEntity {
  id: string;
  label: string;
  label_en?: string;
  type: EntityType;
  role: string;
  speed: number;
  state: EntityMotionState;
  ehmi: boolean;
  siren?: boolean;
  x?: number;
  y?: number;
}

export interface ProjectedHudAnnotation {
  id: string;
  text: string;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  visible: boolean;
  clamped: boolean;
}
