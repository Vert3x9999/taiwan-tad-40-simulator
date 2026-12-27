import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ScenarioPreviewCanvas } from './ScenarioPreviewCanvas';
import { formatRoadClass, pickText, useT, type DictKey } from '../i18n/dict';
import type { RoadGeometriesMap, ScenarioMeta, ThemeMode } from '../types/tad';

interface ScenarioIndexProps {
  theme: ThemeMode;
  scenarios: ScenarioMeta[];
  roadGeometries: RoadGeometriesMap;
  activeCode: string;
  onSelectScenario: (code: string) => void;
}

type CategoryFilterId =
  | 'all'
  | 'junction_turn'
  | 'bridge_freeway'
  | 'parking'
  | 'markets'
  | 'rural_alley'
  | 'incident_weather';

interface FilterDef {
  id: CategoryFilterId;
  labelKey: DictKey;
  match: (sc: ScenarioMeta) => boolean;
}

const bpOf = (sc: ScenarioMeta) =>
  sc.road_blueprint?.blueprint_id ?? sc.template_id ?? '';

const FILTERS: FilterDef[] = [
  {
    id: 'all',
    labelKey: 'filterAll',
    match: () => true,
  },
  {
    id: 'junction_turn',
    labelKey: 'filterJunctionTurn',
    match: (sc) => {
      const bp = bpOf(sc);
      return (
        [
          'tw_standard_4way_signal',
          'skewed_offset_66deg',
          'multi_leg_5way_urban',
          'multi_leg_6way_plaza',
          'asymmetric_roundabout_tw',
          'asymmetric_flash_junction_tw',
          't_junction_blind_alley',
          'scooter_arterial_3lane',
          'scooter_waiting_box_junction',
          'dusk_twilight_crosswalk',
          'commercial_zebra_plaza',
          'school_zone_dropoff',
        ].includes(bp) ||
        Boolean(sc.tw_markings?.includes('two_stage_turn_box')) ||
        Boolean(sc.tw_markings?.includes('scooter_stop_box'))
      );
    },
  },
  {
    id: 'bridge_freeway',
    labelKey: 'filterBridgeFreeway',
    match: (sc) => {
      const bp = bpOf(sc);
      return [
        'river_bridge_liling',
        'freeway_tunnel_portal',
        'expressway_short_ramp',
        'freeway_interchange_weave',
        'freeway_stop_and_go_jam',
      ].includes(bp);
    },
  },
  {
    id: 'parking',
    labelKey: 'filterParking',
    match: (sc) => {
      const bp = bpOf(sc);
      return [
        'spiral_parking_ramp_3d',
        'surface_parking_lot_250',
        'underground_garage_ramp',
      ].includes(bp);
    },
  },
  {
    id: 'markets',
    labelKey: 'filterMarkets',
    match: (sc) => {
      const bp = bpOf(sc);
      return [
        'peak_wet_market_420',
        'night_market_barricade_dropoff',
        'night_market_lantern_440',
        'temple_procession_corridor',
      ].includes(bp);
    },
  },
  {
    id: 'rural_alley',
    labelKey: 'filterRuralAlley',
    match: (sc) => {
      const bp = bpOf(sc);
      return [
        'rural_ultra_narrow_farm_300',
        'hillside_8pct_skew_junction',
        'mountain_fog_blind_curve',
        'narrow_alley_4way_270',
        'narrow_alley_4way_290',
        'asymmetric_alley_pole_310',
        'alley_delivery_bottleneck',
        'community_shared_lane',
      ].includes(bp);
    },
  },
  {
    id: 'incident_weather',
    labelKey: 'filterIncidentWeather',
    match: (sc) => {
      const bp = bpOf(sc);
      const w = sc.climate_profile?.weather;
      return (
        [
          'road_crash_incident_bypass',
          'workzone_taper_flagger',
          'double_parked_arterial',
          'bus_stop_curb_pocket',
          'emergency_boulevard_wide',
          'hospital_er_dropoff',
          'commuter_arterial_dawn',
        ].includes(bp) ||
        w === 'heavy_downpour' ||
        w === 'dense_fog' ||
        Boolean(sc.tw_hazards?.includes('dooring_event')) ||
        Boolean(sc.tw_hazards?.includes('double_parking_bypass'))
      );
    },
  },
];

export function ScenarioIndex({
  theme,
  scenarios,
  roadGeometries,
  activeCode,
  onSelectScenario,
}: ScenarioIndexProps) {
  const { t, locale } = useT();
  const [filter, setFilter] = useState<CategoryFilterId>('all');
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const filteredScenarios = useMemo(() => {
    const def = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
    return scenarios.filter(def.match);
  }, [scenarios, filter]);

  const activePreview = useMemo<ScenarioMeta | null>(() => {
    if (hoveredCode) {
      const found = scenarios.find((s) => s.code === hoveredCode);
      if (found) return found;
    }
    const current =
      filteredScenarios.find((s) => s.code === activeCode) ??
      scenarios.find((s) => s.code === activeCode) ??
      filteredScenarios[0] ??
      scenarios[0];
    return current ?? null;
  }, [hoveredCode, scenarios, filteredScenarios, activeCode]);

  const previewGeometry = activePreview
    ? roadGeometries[activePreview.code] ?? null
    : null;

  const clearWidth =
    previewGeometry?.metadata?.clear_width_m ??
    activePreview?.road_blueprint?.clear_width_m ??
    activePreview?.road_spec?.clear_width_m;
  const angleDeg =
    previewGeometry?.metadata?.angle_deg ??
    activePreview?.road_blueprint?.angle_deg ??
    activePreview?.road_spec?.angle_deg;
  const offsetM =
    previewGeometry?.metadata?.offset_m ??
    activePreview?.road_blueprint?.offset_m ??
    activePreview?.road_spec?.offset_m;
  const laneWidth = activePreview?.road_spec?.lane_width_m;

  const scopeBadgeLabel = activePreview?.is_official_scope
    ? t('scopeFullCore')
    : t('scopeFullExt');

  const previewTitle = activePreview
    ? pickText(locale, activePreview.name_en, activePreview.name, activePreview.code)
    : '';
  const previewDesc = activePreview
    ? pickText(
        locale,
        activePreview.description_en,
        activePreview.description,
        activePreview.code
      )
    : '';
  const previewSourceTitle = activePreview
    ? pickText(
        locale,
        activePreview.source_title_en,
        activePreview.source_title,
        activePreview.source_id ?? activePreview.code
      )
    : '';
  const previewRoadClass = activePreview
    ? formatRoadClass(
        locale,
        activePreview.road_blueprint?.road_class ?? activePreview.road_spec?.road_class,
        pickText(
          'en',
          activePreview.category_label_en,
          activePreview.category_label,
          activePreview.category
        ),
        activePreview.category_label
      )
    : '';
  const previewHeaderMeta = activePreview
    ? locale === 'en'
      ? activePreview.road_blueprint?.blueprint_id ?? activePreview.template_id
      : previewRoadClass
    : '';

  return (
    <section
      id="index"
      className="relative py-24 lg:py-28 border-b border-[var(--border)] overflow-x-clip"
    >
      {/* Giant Ultra-Low-Contrast Monospace Watermark */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute top-10 -right-6 font-mono-tech font-medium tracking-[0.06em] leading-none text-[clamp(5.5rem,16vw,15rem)] whitespace-nowrap z-0"
        style={{ color: 'var(--watermark)' }}
      >
        {t('indexWatermark')}
      </div>

      <div className="relative z-10 max-w-[1440px] mx-auto px-6 lg:px-10">
        {/* Section Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[var(--border)]">
          <div>
            <div className="font-mono-tech text-[11px] tracking-[0.18em] text-[var(--text-muted)] uppercase">
              {t('indexEyebrow')}
            </div>
            <h2 className="font-display text-[clamp(2rem,3.6vw,3.1rem)] text-[var(--text)] mt-3">
              {t('indexHeading')}
            </h2>
          </div>

          {/* Minimal Horizontal Category Filter Row */}
          <div
            className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono-tech text-[11px]"
            role="tablist"
            aria-label={t('indexFilterAria')}
          >
            {FILTERS.map((f) => {
              const count = scenarios.filter(f.match).length;
              const isActive = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setFilter(f.id);
                    setHoveredCode(null);
                  }}
                  className={`pb-1.5 border-b transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[var(--text)] border-[var(--text)]'
                      : 'text-[var(--text-muted)] border-transparent hover:text-[var(--text)]'
                  }`}
                >
                  <span>{t(f.labelKey)}</span>
                  <span className="ml-1.5 opacity-60 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Two-Column Editorial Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start mt-6">
          {/* Left Column: Borderless Numbered List with Sibling 0.25 Dimming */}
          <div
            className="lg:col-span-7"
            onMouseLeave={() => setHoveredCode(null)}
            data-testid="scenario-index-list"
          >
            {filteredScenarios.map((sc, idx) => {
              const isHovered = hoveredCode === sc.code;
              const isDimmed = hoveredCode !== null && hoveredCode !== sc.code;
              const isSelected = activeCode === sc.code;
              const numLabel = String(idx + 1).padStart(2, '0');
              const rowName = pickText(locale, sc.name_en, sc.name, sc.code);

              return (
                <motion.button
                  key={sc.code}
                  type="button"
                  data-testid={`scenario-row-${sc.code}`}
                  onMouseEnter={() => setHoveredCode(sc.code)}
                  onFocus={() => setHoveredCode(sc.code)}
                  onClick={() => onSelectScenario(sc.code)}
                  animate={{
                    opacity: isDimmed ? 0.25 : 1,
                    x: isHovered ? 8 : 0,
                  }}
                  transition={{
                    type: 'spring',
                    stiffness: 380,
                    damping: 32,
                    mass: 0.7,
                  }}
                  className="w-full py-3.5 border-b border-[var(--border)] flex items-baseline gap-4 text-left cursor-pointer group focus:outline-none"
                >
                  <span className="font-mono-tech text-[11px] text-[var(--text-muted)] w-7 shrink-0 tabular-nums">
                    {numLabel}
                  </span>

                  <span
                    className={`font-mono-tech text-[11px] w-10 shrink-0 tabular-nums ${
                      isSelected ? 'text-[var(--ehmi)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {sc.code}
                  </span>

                  <span className="text-[15px] lg:text-[16px] font-normal text-[var(--text)] flex-1 leading-snug pr-2">
                    {rowName}
                  </span>

                  <span className="hidden sm:inline font-mono-tech text-[10px] text-[var(--text-muted)] shrink-0">
                    {sc.is_official_scope ? t('scopeShortCore') : t('scopeShortExt')}
                  </span>

                  <span
                    className={`font-mono-tech text-[13px] w-5 text-right shrink-0 transition-opacity duration-150 ${
                      isHovered || isSelected
                        ? 'opacity-100 text-[var(--text)]'
                        : 'opacity-0'
                    }`}
                  >
                    ↗
                  </span>
                </motion.button>
              );
            })}
          </div>

          {/* Right Sticky Schematic Preview & Metric Spec Panel */}
          <div className="lg:col-span-5 lg:sticky lg:top-20">
            {activePreview ? (
              <div
                className="border border-[var(--border)] bg-[var(--surface)]"
                data-testid="scenario-preview-panel"
              >
                {/* Top Metadata Hairline */}
                <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                  <span className="text-[var(--text)] truncate">
                    {activePreview.code} // {previewHeaderMeta}
                  </span>
                  <span
                    className={`shrink-0 ${
                      activePreview.is_official_scope
                        ? 'text-[var(--text-muted)]'
                        : 'text-[var(--ehmi)]'
                    }`}
                  >
                    {scopeBadgeLabel}
                  </span>
                </div>

                {/* High-DPI 2D Schematic Canvas */}
                <div className="relative aspect-[16/10] w-full border-b border-[var(--border)] bg-[var(--bg)] overflow-hidden">
                  <ScenarioPreviewCanvas
                    theme={theme}
                    scenario={activePreview}
                    roadGeometry={previewGeometry}
                  />
                </div>

                {/* Metric Specs & Citation */}
                <div className="p-4 space-y-3">
                  <div>
                    <h3 className="text-[16px] font-normal text-[var(--text)] leading-snug">
                      {previewTitle}
                    </h3>
                    <p className="mt-1.5 text-[12.5px] text-[var(--text-muted)] leading-relaxed font-light line-clamp-2">
                      {previewDesc}
                    </p>
                  </div>

                  {/* Exact Metric Road Spec Row */}
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[var(--border)] font-mono-tech">
                    <div>
                      <div className="text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                        {t('specClearWidth')}
                      </div>
                      <div className="text-[12px] text-[var(--text)] mt-0.5 tabular-nums">
                        {typeof clearWidth === 'number'
                          ? `${clearWidth.toFixed(2)} m`
                          : '—'}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                        {typeof angleDeg === 'number'
                          ? t('specAxisAngle')
                          : t('specLaneWidth')}
                      </div>
                      <div className="text-[12px] text-[var(--text)] mt-0.5 tabular-nums">
                        {typeof angleDeg === 'number'
                          ? `${angleDeg.toFixed(1)}°`
                          : typeof laneWidth === 'number'
                          ? `${laneWidth.toFixed(2)} m`
                          : '3.25 m'}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                        {typeof offsetM === 'number' ? t('specOffset') : t('specClass')}
                      </div>
                      <div className="text-[12px] text-[var(--text)] mt-0.5 tabular-nums truncate">
                        {typeof offsetM === 'number'
                          ? `${offsetM.toFixed(2)} m`
                          : previewRoadClass}
                      </div>
                    </div>
                  </div>

                  {/* Verified Source Citation */}
                  <div className="pt-3 border-t border-[var(--border)] flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tech text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                        {t('verifiedSource')}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectScenario(activePreview.code)}
                        className="font-mono-tech text-[11px] text-[var(--text)] hover:opacity-70 transition-opacity cursor-pointer"
                      >
                        {t('openScenarioPrefix')}
                        {activePreview.code}
                        {t('openScenarioSuffix')}
                      </button>
                    </div>
                    <a
                      href={activePreview.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11.5px] text-[var(--text)] hover:opacity-70 transition-opacity leading-snug underline decoration-[var(--border-strong)] underline-offset-4 truncate"
                      title={previewSourceTitle}
                    >
                      {previewSourceTitle} ↗
                    </a>
                  </div>
                </div>
              </div>
            ) : (
              <div className="border border-[var(--border)] bg-[var(--surface)] p-8 font-mono-tech text-[12px] text-[var(--text-muted)]">
                {t('loadingCatalog')}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
