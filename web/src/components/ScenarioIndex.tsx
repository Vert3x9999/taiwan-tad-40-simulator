import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ScenarioPreviewCanvas } from './ScenarioPreviewCanvas';
import { SCENARIO_3D_STILLS } from '../data/scenarioVisuals';
import { formatRoadClass, pickText, useT, type DictKey } from '../i18n/dict';
import type { HighwaySubcategory, RoadGeometriesMap, ScenarioMeta, ThemeMode } from '../types/tad';

interface ScenarioIndexProps {
  theme: ThemeMode;
  scenarios: ScenarioMeta[];
  roadGeometries: RoadGeometriesMap;
  activeCode: string;
  onSelectScenario: (code: string) => void;
  embedded?: boolean;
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

const HIGHWAY_SUB_FILTERS: Array<{ id: HighwaySubcategory; labelKey: DictKey }> = [
  { id: 'exit_queue_spillback', labelKey: 'hwSubExitQueue' },
  { id: 'crash_lane_closure', labelKey: 'hwSubCrashClosure' },
  { id: 'stop_and_go_wave', labelKey: 'hwSubStopAndGo' },
  { id: 'ramp_metering_merge', labelKey: 'hwSubRampMeter' },
];

const HW_SUB_KEY_MAP: Record<HighwaySubcategory, DictKey> = {
  exit_queue_spillback: 'hwSubExitQueue',
  crash_lane_closure: 'hwSubCrashClosure',
  stop_and_go_wave: 'hwSubStopAndGo',
  ramp_metering_merge: 'hwSubRampMeter',
};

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
        'ramp_metering_workzone_merge',
        'fengshan_exit_queue_spillback',
        'freeway_stop_and_go_jam',
        'freeway_crash_closure_diversion',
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
          'freeway_crash_closure_diversion',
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
  embedded = false,
}: ScenarioIndexProps) {
  const { t, locale } = useT();
  const [filter, setFilter] = useState<CategoryFilterId>('all');
  const [hwSubFilter, setHwSubFilter] = useState<HighwaySubcategory | null>(null);
  const [sortBy, setSortBy] = useState<'code' | 'width_asc' | 'category'>('code');
  const [previewMode, setPreviewMode] = useState<'3d' | 'plan'>('3d');
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const filteredScenarios = useMemo(() => {
    const def = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
    const q = searchQuery.trim().toLowerCase();
    const list = scenarios.filter((sc) => {
      if (!def.match(sc)) return false;
      if (hwSubFilter && sc.highway_subcategory !== hwSubFilter) return false;
      if (q) {
        const hay = `${sc.code} ${sc.name} ${sc.name_en ?? ''} ${sc.category_label ?? ''} ${sc.category_label_en ?? ''} ${sc.road_blueprint?.blueprint_id ?? ''} ${sc.template_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'width_asc') {
      return [...list].sort((a, b) => {
        const wa =
          roadGeometries[a.code]?.metadata?.clear_width_m ??
          a.road_blueprint?.clear_width_m ??
          a.road_spec?.clear_width_m ??
          99;
        const wb =
          roadGeometries[b.code]?.metadata?.clear_width_m ??
          b.road_blueprint?.clear_width_m ??
          b.road_spec?.clear_width_m ??
          99;
        return wa - wb || a.code.localeCompare(b.code);
      });
    }
    if (sortBy === 'category') {
      return [...list].sort(
        (a, b) =>
          (a.category || '').localeCompare(b.category || '') || a.code.localeCompare(b.code)
      );
    }
    return list;
  }, [scenarios, filter, hwSubFilter, searchQuery, sortBy, roadGeometries]);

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
      className={
        embedded
          ? 'relative overflow-x-clip'
          : 'relative py-20 lg:py-24 border-b border-[var(--border-hairline)] overflow-x-clip'
      }
    >
      {/* Giant Ultra-Low-Contrast Monospace Watermark (standalone view only) */}
      {!embedded && (
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute top-10 -right-6 font-mono-tech font-medium tracking-[0.06em] leading-none text-[clamp(5.5rem,16vw,15rem)] whitespace-nowrap z-0"
          style={{ color: 'var(--watermark)' }}
        >
          {t('indexWatermark')}
        </div>
      )}

      <div className={embedded ? 'relative z-10' : 'relative z-10 max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8'}>
        {/* Section Header + Keyword Search */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-[var(--border-hairline)]">
          <div>
            <div className="font-mono-tech text-[11px] tracking-[0.18em] text-[var(--accent-metallic)] uppercase">
              {t('indexEyebrow')}
            </div>
            <h2 className="font-display text-[clamp(1.5rem,2.6vw,2.2rem)] text-[var(--text-primary)] mt-2">
              {t('indexHeading')}
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
            <select
              data-testid="index-sort-select"
              aria-label={locale === 'en' ? 'Sort scenarios' : '排序情境'}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'code' | 'width_asc' | 'category')}
              className="tad-input h-9 px-3 text-[12.5px] font-normal cursor-pointer"
            >
              <option value="code">
                {locale === 'en' ? 'Sort: ID (S01–S40)' : '排序：依編號 S01–S40'}
              </option>
              <option value="width_asc">
                {locale === 'en' ? 'Sort: Narrowest Road' : '排序：最窄淨寬優先'}
              </option>
              <option value="category">
                {locale === 'en' ? 'Sort: Category Group' : '排序：依情境分類'}
              </option>
            </select>

            <input
              id="index-scenario-search"
              name="scenarioSearch"
              type="text"
              data-testid="index-scenario-search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHoveredCode(null);
              }}
              aria-label={locale === 'en' ? 'Search 40 scenarios by code or keyword' : '依題號或關鍵字搜尋 40 情境'}
              placeholder={locale === 'en' ? 'Filter 40 scenarios (e.g. S30, bridge)…' : '搜尋 40 情境（如 S30、夜市、國道）…'}
              className="tad-input w-full sm:w-64 h-9 px-3 text-[12.5px] placeholder:text-[var(--text-muted)]"
            />
          </div>
        </div>

        {/* Minimal Horizontal Category Filter Row */}
        <div
          className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-4 pb-3 border-b border-[var(--border-hairline)] font-mono-tech text-[11px]"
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
                    if (f.id !== 'bridge_freeway' && f.id !== 'all') {
                      setHwSubFilter(null);
                    }
                    setHoveredCode(null);
                  }}
                  className={`relative pb-1.5 transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
                    isActive
                      ? 'text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{t(f.labelKey)}</span>
                  <span className="ml-1.5 opacity-60 tabular-nums">{count}</span>
                  {isActive && (
                    <motion.span
                      layoutId="index-filter-underline"
                      transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.9 }}
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent)]"
                    />
                  )}
                </button>
              );
            })}
          </div>

        {/* Highway Dynamic Sub-Category Filter Bar (出口排隊回堵 / 事故封道變道 / 走走停停波浪 / 匝道儀控匯流) */}
        <div
          data-testid="highway-subcategory-bar"
          className="flex flex-wrap items-center gap-2 pt-3 pb-4 border-b border-[var(--border-hairline)] font-mono-tech text-[10.5px]"
        >
          <span className="text-[var(--text-muted)] tracking-[0.12em] uppercase mr-1 shrink-0">
            {t('hwSubLabel')} //
          </span>
          <button
            type="button"
            data-testid="hw-sub-all"
            aria-pressed={hwSubFilter === null}
            onClick={() => {
              setHwSubFilter(null);
              setHoveredCode(null);
            }}
            className={`relative px-2.5 py-1 rounded-[8px] transition-colors duration-200 active:scale-[0.98] cursor-pointer whitespace-nowrap ${
              hwSubFilter === null
                ? 'text-[var(--accent)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {hwSubFilter === null && (
              <motion.span
                layoutId="index-hw-sub-pill"
                transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.9 }}
                className="pointer-events-none absolute inset-0 rounded-[8px] bg-[var(--accent-soft)]"
              />
            )}
            <span className="relative z-10">{t('hwSubAll')}</span>
          </button>
          {HIGHWAY_SUB_FILTERS.map((sub) => {
            const active = hwSubFilter === sub.id;
            const subCount = scenarios.filter((s) => s.highway_subcategory === sub.id).length;
            return (
              <button
                key={sub.id}
                type="button"
                data-testid={`hw-sub-${sub.id}`}
                aria-pressed={active}
                onClick={() => {
                  const next = active ? null : sub.id;
                  setHwSubFilter(next);
                  if (next) setFilter('bridge_freeway');
                  setHoveredCode(null);
                }}
                className={`relative px-2.5 py-1 rounded-[8px] transition-colors duration-200 active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                  active
                    ? 'text-[var(--accent)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="index-hw-sub-pill"
                    transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.9 }}
                    className="pointer-events-none absolute inset-0 rounded-[8px] bg-[var(--accent-soft)]"
                  />
                )}
                <span className="relative z-10">{t(sub.labelKey)}</span>
                <span className="relative z-10 ml-1 opacity-60 tabular-nums">{subCount}</span>
              </button>
            );
          })}
        </div>

        {/* Two-Column Editorial Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start mt-6">
          {/* Left Column: Borderless Numbered List with Sibling 0.25 Dimming (zero row overlap/clipping) */}
          <div
            className="lg:col-span-7 min-w-0"
            onMouseLeave={() => setHoveredCode(null)}
            data-testid="scenario-index-list"
          >
            {filteredScenarios.map((sc, idx) => {
              const isHovered = hoveredCode === sc.code;
              const isDimmed = hoveredCode !== null && hoveredCode !== sc.code;
              const isSelected = activeCode === sc.code;
              const numLabel = String(idx + 1).padStart(2, '0');
              const rowName = pickText(locale, sc.name_en, sc.name, sc.code);
              const hwBadgeKey = sc.highway_subcategory
                ? HW_SUB_KEY_MAP[sc.highway_subcategory]
                : null;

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
                    x: isHovered ? 4 : 0,
                  }}
                  transition={{
                    type: 'spring',
                    stiffness: 380,
                    damping: 32,
                    mass: 0.7,
                  }}
                  className="w-full min-w-0 py-3 px-2 -mx-2 rounded-[8px] border-b border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] flex items-start sm:items-center gap-3 text-left cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-orange)] transition-colors duration-150"
                >
                  <span className="font-mono-tech text-[11px] text-[var(--text-muted)] w-6 shrink-0 tabular-nums pt-0.5 sm:pt-0">
                    {numLabel}
                  </span>

                  <span
                    className={`font-mono-tech text-[11px] w-9 shrink-0 tabular-nums pt-0.5 sm:pt-0 ${
                      isSelected ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {sc.code}
                  </span>

                  <span className="min-w-0 flex-1 text-[14.5px] lg:text-[15px] font-normal text-[var(--text-primary)] leading-[1.45] break-words pr-1">
                    {rowName}
                  </span>

                  {hwBadgeKey && (
                    <span
                      data-testid="highway-sub-badge"
                      className="hidden md:inline-block font-mono-tech text-[10px] px-2 py-0.5 rounded-[6px] bg-[var(--bg-elevated)] text-[var(--status-warn)] shrink-0 whitespace-nowrap"
                    >
                      {t(hwBadgeKey)}
                    </span>
                  )}

                  <span className="hidden sm:inline font-mono-tech text-[10px] text-[var(--text-muted)] shrink-0 whitespace-nowrap">
                    {sc.is_official_scope ? t('scopeShortCore') : t('scopeShortExt')}
                  </span>

                  <span
                    className={`font-mono-tech text-[13px] w-4 text-right shrink-0 transition-opacity duration-150 ${
                      isHovered || isSelected
                        ? 'opacity-100 text-[var(--accent)]'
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
          <div className="lg:col-span-5 min-w-0 lg:sticky lg:top-20">
            {activePreview ? (
              <div
                className="rounded-[4px] border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden transition-colors duration-200"
                data-testid="scenario-preview-panel"
              >
                {/* Top Metadata Hairline */}
                <div className="px-4 py-2.5 border-b border-[var(--color-border)] flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                  <span className="text-[var(--color-text-primary)] truncate tabular-nums">
                    {activePreview.code} // {previewHeaderMeta}
                  </span>
                  <span
                    className={`shrink-0 ${
                      activePreview.is_official_scope
                        ? 'text-[var(--color-text-secondary)]'
                        : 'text-[var(--status-warn)]'
                    }`}
                  >
                    {scopeBadgeLabel}
                  </span>
                </div>

                {/* Real 3D Still (when captured) or Live 1:1 Engineering Plan Canvas */}
                <div className="relative aspect-[16/10] w-full border-b border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden">
                  {SCENARIO_3D_STILLS[activePreview.code] && previewMode === '3d' ? (
                    <img
                      src={SCENARIO_3D_STILLS[activePreview.code].src}
                      alt={
                        locale === 'en'
                          ? SCENARIO_3D_STILLS[activePreview.code].altEn
                          : SCENARIO_3D_STILLS[activePreview.code].altZh
                      }
                      className="w-full h-full object-cover object-center"
                    />
                  ) : (
                    <ScenarioPreviewCanvas
                      theme={theme}
                      scenario={activePreview}
                      roadGeometry={previewGeometry}
                    />
                  )}
                  {SCENARIO_3D_STILLS[activePreview.code] && (
                    <div className="absolute top-2.5 right-2.5 z-10 inline-flex items-center rounded-[2px] bg-[#111214]/80 border border-white/15 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('3d')}
                        className={`px-2 py-0.5 rounded-[2px] cursor-pointer ${
                          previewMode === '3d'
                            ? 'bg-[#F2EFEA] text-[#111214] font-medium'
                            : 'text-[#F2EFEA]/80 hover:text-white'
                        }`}
                      >
                        {locale === 'en' ? '3D' : '3D 實景'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('plan')}
                        className={`px-2 py-0.5 rounded-[2px] cursor-pointer ${
                          previewMode === 'plan'
                            ? 'bg-[#F2EFEA] text-[#111214] font-medium'
                            : 'text-[#F2EFEA]/80 hover:text-white'
                        }`}
                      >
                        {locale === 'en' ? '2D' : '2D 平面'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Metric Specs & Citation */}
                <div className="p-4 space-y-3">
                  <div>
                    <h3 className="text-[16px] font-semibold text-[var(--text-primary)] leading-snug">
                      {previewTitle}
                    </h3>
                    <p className="mt-1.5 text-[12.5px] text-[var(--text-secondary)] leading-relaxed font-normal line-clamp-2">
                      {previewDesc}
                    </p>
                  </div>

                  {/* Exact Metric Road Spec Row */}
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[var(--border-hairline)] font-mono-tech">
                    <div>
                      <div className="text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                        {t('specClearWidth')}
                      </div>
                      <div className="text-[12.5px] text-[var(--text-primary)] mt-0.5 tabular-nums">
                        {typeof clearWidth === 'number' ? (
                          <>
                            {clearWidth.toFixed(2)}
                            <span className="text-[var(--text-muted)] text-[10.5px] ml-0.5 font-normal">m</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                        {typeof angleDeg === 'number'
                          ? t('specAxisAngle')
                          : t('specLaneWidth')}
                      </div>
                      <div className="text-[12.5px] text-[var(--text-primary)] mt-0.5 tabular-nums">
                        {typeof angleDeg === 'number' ? (
                          <>
                            {angleDeg.toFixed(1)}
                            <span className="text-[var(--text-muted)] text-[10.5px] ml-0.5 font-normal">°</span>
                          </>
                        ) : typeof laneWidth === 'number' ? (
                          <>
                            {laneWidth.toFixed(2)}
                            <span className="text-[var(--text-muted)] text-[10.5px] ml-0.5 font-normal">m</span>
                          </>
                        ) : (
                          <>
                            3.25
                            <span className="text-[var(--text-muted)] text-[10.5px] ml-0.5 font-normal">m</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                        {typeof offsetM === 'number' ? t('specOffset') : t('specClass')}
                      </div>
                      <div className="text-[12.5px] text-[var(--text-primary)] mt-0.5 tabular-nums truncate">
                        {typeof offsetM === 'number' ? (
                          <>
                            {offsetM.toFixed(2)}
                            <span className="text-[var(--text-muted)] text-[10.5px] ml-0.5 font-normal">m</span>
                          </>
                        ) : (
                          previewRoadClass
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Verified Source Citation */}
                  <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tech text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                        {t('verifiedSource')}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectScenario(activePreview.code)}
                        className="font-mono-tech text-[11px] text-[var(--accent)] hover:brightness-110 transition-all cursor-pointer"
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
                      className="text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors leading-snug underline decoration-[var(--border-strong)] underline-offset-4 truncate"
                      title={previewSourceTitle}
                    >
                      {previewSourceTitle} ↗
                    </a>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface-solid)] p-8 font-mono-tech text-[12px] text-[var(--text-secondary)]">
                {t('loadingCatalog')}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
