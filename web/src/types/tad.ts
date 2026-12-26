export type ThemeMode = 'dark' | 'light';

export type CameraMode = '2d' | '2.5d';

export type PolicyId =
  | 'fixed_priority'
  | 'conservative_wait'
  | 'cost_backoff'
  | 'ehmi_intent';

export interface OverlayFlags {
  obb: boolean;
  lanes: boolean;
  occlusion: boolean;
  meters: boolean;
}

export type EntityType =
  | 'ego'
  | 'sedan'
  | 'ambulance'
  | 'work_truck'
  | 'heavy_truck'
  | 'scooter'
  | 'pedestrian'
  | 'flagger';

export type StaticPropType =
  | 'stall'
  | 'umbrella'
  | 'cone'
  | 'sedan'
  | 'work_truck'
  | 'island';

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
    sedan: EntityDimension & {
      length: number;
      width: number;
      height: number;
      wheelbase: number;
      min_turn_radius: number;
    };
    ambulance: EntityDimension & {
      length: number;
      width: number;
      height: number;
      wheelbase: number;
      min_turn_radius: number;
    };
    work_truck: EntityDimension & {
      length: number;
      width: number;
      height: number;
      wheelbase: number;
      min_turn_radius: number;
    };
    heavy_truck: EntityDimension & {
      length: number;
      width: number;
      height: number;
      wheelbase: number;
      min_turn_radius: number;
    };
    scooter: EntityDimension & {
      length: number;
      width: number;
      height: number;
      wheelbase: number;
      min_turn_radius: number;
    };
    pedestrian: EntityDimension & {
      length: number;
      width: number;
      height: number;
      radius: number;
    };
    flagger: EntityDimension & {
      length: number;
      width: number;
      height: number;
      radius: number;
    };
    cone: EntityDimension & {
      length: number;
      width: number;
      height: number;
    };
    umbrella: EntityDimension & {
      diameter: number;
      radius: number;
      height: number;
      pole_radius: number;
    };
    stall: EntityDimension & {
      depth: number;
      length: number;
      height: number;
    };
    [key: string]: EntityDimension;
  };
  roads: {
    freeway: {
      lane_width: number;
      shoulder_width: number;
      accel_ramp_width: number;
    };
    expressway: {
      lane_width: number;
    };
    urban: {
      fast_lane: number;
      mixed_lane: number;
      scooter_lane: number;
    };
    narrow_alley: {
      total_width_min: number;
      total_width_max: number;
      clear_width_min: number;
      clear_width_max: number;
    };
    peak_market: {
      total_width: number;
      stall_encroachment_each_side: number;
      clear_width: number;
    };
    skewed_offset_junction: {
      angle_deg: number;
      centerline_offset_m: number;
      lane_width: number;
    };
    roundabout: {
      island_radius: number;
      ring_width: number;
    };
    crosswalk: {
      stripe_width: number;
      stripe_gap: number;
      length: number;
    };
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

export interface ScenarioMeta {
  id: string;
  code: string;
  category: string;
  category_label: string;
  is_official_scope: boolean;
  scope_tag: string;
  name: string;
  description: string;
  template_id: string;
  template_label?: string;
  weather_tint?: string;
  default_policy?: PolicyId;
  default_ehmi?: boolean;
  default_params?: ScenarioDefaultParams;
  road_spec?: ScenarioRoadSpec;
  source_id?: string;
  source_title: string;
  source_url: string;
  risk_focus?: string;
  taiwan_context?: string;
}

export interface SourceRegistryItem {
  id: string;
  title: string;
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
  sources_registry: SourceRegistryItem[];
  scenarios: ScenarioMeta[];
}

export interface RoadBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ForbiddenZone {
  id: string;
  label: string;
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
  | 'dashed'
  | 'stop_line'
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
}

export interface RoadGeometry {
  bounds: RoadBounds;
  drivable_polygon: Point2D[];
  drivable_holes?: Point2D[][];
  pedestrian_walkable?: Point2D[][];
  forbidden_zones: ForbiddenZone[];
  lanes: RoadLane[];
  crosswalks: CrosswalkSpec[];
  markings: RoadMarking[];
  static_props: StaticProp[];
  meter_annotations: MeterAnnotation[];
  metadata?: {
    angle_deg?: number;
    offset_m?: number;
    clear_width_m?: number;
    [key: string]: unknown;
  };
}

export type RoadGeometriesMap = Record<string, RoadGeometry>;

export interface TrajectoryActor {
  id: string;
  type: EntityType;
  role: string;
  label: string;
  length: number;
  width: number;
  height: number;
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
  heading: number;
  speed: number;
  steer: number;
  state: EntityMotionState;
  ehmi: boolean;
  siren: boolean;
  turn_signal: -1 | 0 | 1;
  phase: number;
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
  severity: 'info' | 'yield' | 'alert';
}

export interface PolicyTrajectoryData {
  kpis: PolicyKpis;
  events: SimEvent[];
  frames: SimFrame[];
}

export interface ScenarioTrajectoryFile {
  code: string;
  dt: number;
  duration: number;
  actors: TrajectoryActor[];
  policies: Record<PolicyId, PolicyTrajectoryData>;
}

export interface SampleResultRow {
  code: string;
  scenario_id: string;
  name: string;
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
  generated_at?: string;
  meta?: Record<string, unknown>;
  runs: SampleResultRow[];
}

export interface HoveredEntity {
  id: string;
  label: string;
  type: EntityType;
  role: string;
  speed: number;
  state: EntityMotionState;
  ehmi: boolean;
  siren?: boolean;
  x?: number;
  y?: number;
}
