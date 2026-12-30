import type {
  CrashSeverityMode,
  MarketPeriod,
  OpponentMode,
  ParkingDensityMode,
  RoadGeometry,
  ScenarioCapabilities,
  ScenarioMeta,
  ScenarioTrajectoryFile,
  WorkzoneScaleMode,
} from '../types/tad';

/**
 * Pure data- & trait-driven capability resolver for all 40 Taiwan TAD scenarios.
 * Eliminates ad-hoc `if (code === 'Sxx')` branches across UI components by deriving
 * capabilities from explicit JSON schema fields (`capabilities`, `market_periods`,
 * `crash_severities`, `density_modes`, `opponent_modes`, `workzone_scales`, trajectory
 * variant maps, geometry variants, and semantic `template_id` / `tw_hazards` traits).
 */
export function resolveScenarioCapabilities(
  scenario?: ScenarioMeta | null,
  trajectory?: ScenarioTrajectoryFile | null,
  roadGeometry?: RoadGeometry | null
): ScenarioCapabilities {
  // Strictly ignore any trajectory belonging to a different scenario during async transitions
  const matchedTrajectory =
    trajectory && scenario && trajectory.code === scenario.code ? trajectory : null;

  const tpl = (scenario?.template_id ?? '').toLowerCase();
  const roadClass = (
    scenario?.road_blueprint?.road_class ??
    scenario?.road_spec?.road_class ??
    ''
  ).toLowerCase();
  const hazards = new Set((scenario?.tw_hazards ?? []).map((h) => h.toLowerCase()));
  const signals = new Set((scenario?.tw_signals ?? []).map((s) => s.toLowerCase()));
  const explicit = scenario?.capabilities;

  // 1. Market / Procession Time-of-Day Period (morning / night)
  const inferredMarketPeriod = Boolean(
    scenario?.market_periods?.length ||
      tpl.includes('market') ||
      tpl.includes('temple_procession')
  );
  const hasMarketPeriod = explicit?.hasMarketPeriod ?? inferredMarketPeriod;
  const defaultMarketPeriod: MarketPeriod =
    explicit?.defaultMarketPeriod ?? scenario?.default_market_period ?? 'morning';

  // 2. Crash Severity (minor / moderate / severe)
  const inferredCrashSeverity = Boolean(
    scenario?.crash_severities?.length ||
      matchedTrajectory?.severity_modes ||
      roadGeometry?.severity_variants ||
      tpl.includes('crash')
  );
  const hasCrashSeverity = explicit?.hasCrashSeverity ?? inferredCrashSeverity;
  const defaultCrashSeverity: CrashSeverityMode =
    explicit?.defaultCrashSeverity ?? scenario?.default_crash_severity ?? 'moderate';

  // 3. Traffic & Parking Density (low / high)
  const hasNativeDensity = Boolean(
    scenario?.density_modes?.length ||
      matchedTrajectory?.density_modes ||
      roadGeometry?.density_props
  );
  const inferredTrafficDensity = Boolean(
    hasNativeDensity ||
      Boolean(scenario?.highway_subcategory) ||
      tpl.includes('scooter_arterial') ||
      tpl.includes('scooter_waiting_box') ||
      tpl.includes('wet_market') ||
      tpl.includes('parking_ramp') ||
      tpl.includes('underground_garage')
  );
  const hasDensityMode = explicit?.hasDensityMode ?? inferredTrafficDensity;
  const isSurfaceParking = tpl.includes('surface_parking') || roadClass.includes('surface_parking');
  const defaultDensityMode: ParkingDensityMode =
    explicit?.defaultDensityMode ??
    scenario?.default_density ??
    (isSurfaceParking ? 'low' : 'high');

  const supportsTrafficThinning =
    explicit?.supportsTrafficThinning ??
    (hasDensityMode && !hasNativeDensity && !isSurfaceParking);
  const supportsStallThinning =
    explicit?.supportsStallThinning ??
    (tpl.includes('wet_market') && !roadGeometry?.density_props);

  // 4. Opponent Attitude (yielding / non_yielding)
  const hasNativeOpponent = Boolean(
    scenario?.opponent_modes?.length || matchedTrajectory?.opponent_modes
  );
  const inferredOpponentMode = Boolean(
    hasNativeOpponent ||
      tpl.includes('narrow_alley') ||
      tpl.includes('asymmetric_alley') ||
      tpl.includes('t_junction_blind') ||
      tpl.includes('asymmetric_flash') ||
      tpl.includes('alley_delivery') ||
      tpl.includes('rural_ultra_narrow') ||
      scenario?.highway_subcategory === 'ramp_metering_merge' ||
      scenario?.highway_subcategory === 'exit_queue_spillback' ||
      scenario?.highway_subcategory === 'stop_and_go_wave' ||
      (signals.has('flashing_yellow_red') && !tpl.includes('school'))
  );
  const hasOpponentMode = explicit?.hasOpponentMode ?? inferredOpponentMode;
  const defaultOpponentMode: OpponentMode =
    explicit?.defaultOpponentMode ?? scenario?.opponent_mode ?? 'yielding';

  // 5. Workzone / Roadside Obstruction Scale (single_side / severe_block)
  const hasNativeWorkzone = Boolean(
    scenario?.workzone_scales?.length ||
      matchedTrajectory?.workzone_modes ||
      roadGeometry?.workzone_variants
  );
  const inferredWorkzoneScale = Boolean(
    hasNativeWorkzone ||
      tpl.includes('workzone') ||
      tpl.includes('bus_stop_curb') ||
      tpl.includes('double_parked') ||
      tpl.includes('arcade_counterflow') ||
      tpl.includes('barricade_dropoff') ||
      tpl.includes('freeway_crash') ||
      tpl.includes('alley_delivery') ||
      tpl.includes('hospital_er') ||
      (hazards.has('double_parking_bypass') && !tpl.includes('road_crash_incident'))
  );
  const hasWorkzoneScale = explicit?.hasWorkzoneScale ?? inferredWorkzoneScale;
  const defaultWorkzoneScale: WorkzoneScaleMode =
    explicit?.defaultWorkzoneScale ?? scenario?.default_workzone_scale ?? 'single_side';

  const supportsCurbsideConeAugmentation =
    explicit?.supportsCurbsideConeAugmentation ??
    (hasWorkzoneScale && !hasNativeWorkzone && !tpl.includes('freeway_crash'));

  const highwaySubcategory =
    explicit?.highwaySubcategory ?? scenario?.highway_subcategory ?? null;

  const hasAnySpecialControls = Boolean(
    hasMarketPeriod ||
      hasCrashSeverity ||
      hasDensityMode ||
      hasOpponentMode ||
      hasWorkzoneScale
  );

  return {
    hasMarketPeriod,
    defaultMarketPeriod,
    hasCrashSeverity,
    defaultCrashSeverity,
    hasDensityMode,
    defaultDensityMode,
    supportsTrafficThinning,
    supportsStallThinning,
    hasOpponentMode,
    defaultOpponentMode,
    hasWorkzoneScale,
    defaultWorkzoneScale,
    supportsCurbsideConeAugmentation,
    highwaySubcategory,
    hasAnySpecialControls,
  };
}
