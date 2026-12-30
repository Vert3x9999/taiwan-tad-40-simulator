import { useState, type CSSProperties } from 'react';
import { ChevronDown, RotateCcw, Sparkles } from 'lucide-react';
import {
  formatEventKind,
  pickText,
  POLICY_LABELS,
  TIME_OF_DAY_LABELS,
  useT,
  WEATHER_LABELS,
} from '../../i18n/dict';
import { ScenarioCapabilitySlot } from './ScenarioCapabilitySlot';
import type {
  ClimateProfile,
  CrashSeverityMode,
  EhmiOverrideMode,
  MarketPeriod,
  OpponentMode,
  OverlayFlags,
  ParkingDensityMode,
  PolicyId,
  PolicyKpis,
  ScenarioCapabilities,
  ScenarioMeta,
  SignalPhaseSnapshot,
  SimEvent,
  TelemetrySnapshot,
  WeatherOverrideMode,
  WorkzoneScaleMode,
} from '../../types/tad';

export interface ScenarioControlPanelProps {
  code: string;
  scenario: ScenarioMeta | null;
  scenarioTitle: string;
  clearWidthM?: number;
  twFeatureTags: Array<{ key: string; label: string }>;
  capabilities: ScenarioCapabilities;
  climate: ClimateProfile | null;
  weatherOverride: WeatherOverrideMode;
  marketPeriod: MarketPeriod;
  crashSeverity: CrashSeverityMode;
  parkingDensity: ParkingDensityMode;
  opponentMode: OpponentMode;
  workzoneScale: WorkzoneScaleMode;
  policy: PolicyId;
  detectRate: number;
  misreadRate: number;
  ehmiOverride: EhmiOverrideMode;
  overlays: OverlayFlags;
  telemetrySnapshot: TelemetrySnapshot | null;
  hudSignalPhase: SignalPhaseSnapshot | null;
  egoSpeedFormatted: string;
  displayedKpis: PolicyKpis;
  isAdjusted: boolean;
  events: SimEvent[];
  playheadSec: number;
  aiHighlightTargets: string[];
  onSelectWeatherOverride: (next: WeatherOverrideMode) => void;
  onSelectMarketPeriod: (next: MarketPeriod) => void;
  onSelectCrashSeverity: (next: CrashSeverityMode) => void;
  onSelectParkingDensity: (next: ParkingDensityMode) => void;
  onSelectOpponentMode: (next: OpponentMode) => void;
  onSelectWorkzoneScale: (next: WorkzoneScaleMode) => void;
  onChangePolicy: (policy: PolicyId) => void;
  onChangeDetectRate: (v: number) => void;
  onChangeMisreadRate: (v: number) => void;
  onChangeEhmiOverride: (m: EhmiOverrideMode) => void;
  onToggleOverlay: (key: keyof OverlayFlags) => void;
  onScrubEvent: (sec: number) => void;
  onResetParams: () => void;
  onAskAiAboutScenario: () => void;
}

const POLICY_IDS: PolicyId[] = [
  'fixed_priority',
  'conservative_wait',
  'cost_backoff',
  'ehmi_intent',
];

function parseSpeedMetrics(raw: string): {
  kmh: number | null;
  kmhText: string;
  isReverse: boolean;
} {
  const kmhMatch = raw.match(/(-?[\d.]+)\s*km\/h/i);
  const msMatch = raw.match(/(-?[\d.]+)\s*m\/s/i);
  const kmhRaw = kmhMatch
    ? parseFloat(kmhMatch[1])
    : msMatch
      ? parseFloat(msMatch[1]) * 3.6
      : null;
  const isReverse = kmhRaw !== null && Number.isFinite(kmhRaw) && kmhRaw < -0.05;
  const kmhAbs = kmhRaw !== null && Number.isFinite(kmhRaw) ? Math.abs(kmhRaw) : null;
  const kmhText = kmhAbs !== null ? kmhAbs.toFixed(1) : '0.0';
  return { kmh: kmhAbs, kmhText, isReverse };
}

/**
 * TAD AUTOMOTIVE ENGINEERING — Monolithic Vehicle Engineering Panel (Shared by S01–S40)
 *
 * Tesla-inspired clarity & typographic hierarchy:
 * - Zero repetitive bordered cards or pill soup
 * - Generous whitespace separated by quiet 1px hairlines
 * - Monumental light-weight speedometer + crisp safety margin bars + calm controls
 */
export function ScenarioControlPanel({
  code,
  scenario,
  scenarioTitle,
  clearWidthM,
  twFeatureTags,
  capabilities,
  climate,
  weatherOverride,
  marketPeriod,
  crashSeverity,
  parkingDensity,
  opponentMode,
  workzoneScale,
  policy,
  detectRate,
  misreadRate,
  ehmiOverride,
  overlays,
  telemetrySnapshot,
  hudSignalPhase,
  egoSpeedFormatted,
  displayedKpis,
  isAdjusted,
  events,
  playheadSec,
  aiHighlightTargets,
  onSelectWeatherOverride,
  onSelectMarketPeriod,
  onSelectCrashSeverity,
  onSelectParkingDensity,
  onSelectOpponentMode,
  onSelectWorkzoneScale,
  onChangePolicy,
  onChangeDetectRate,
  onChangeMisreadRate,
  onChangeEhmiOverride,
  onToggleOverlay,
  onScrubEvent,
  onResetParams,
  onAskAiAboutScenario,
}: ScenarioControlPanelProps) {
  const { t, locale } = useT();
  const isEn = locale === 'en';
  const [activeSlider, setActiveSlider] = useState<'detect' | 'misread' | null>(null);
  const [eventsExpanded, setEventsExpanded] = useState(false);

  const detectSliderPct = `${Math.max(0, Math.min(100, ((detectRate - 0.1) / 0.9) * 100)).toFixed(1)}%`;
  const misreadSliderPct = `${Math.max(0, Math.min(100, (misreadRate / 0.5) * 100)).toFixed(1)}%`;

  const descriptionText = scenario
    ? pickText(locale, scenario.description_en, scenario.description, '')
    : '';
  const categoryText = scenario
    ? pickText(locale, scenario.category_label_en, scenario.category_label, scenario.category)
    : '';

  const speedParsed = parseSpeedMetrics(egoSpeedFormatted);
  const speedGaugePct =
    speedParsed.kmh !== null ? Math.min(100, Math.max(1.5, (speedParsed.kmh / 60) * 100)) : 0;

  const liveMinClearance = telemetrySnapshot
    ? Math.min(telemetrySnapshot.minVehicleClearanceM, telemetrySnapshot.minVruClearanceM)
    : null;
  const hasClearance =
    liveMinClearance !== null && Number.isFinite(liveMinClearance) && liveMinClearance < 90;
  const clearanceText = hasClearance ? `${liveMinClearance.toFixed(2)}` : '—';
  const clearanceGaugePct = hasClearance
    ? Math.min(100, Math.max(4, (liveMinClearance / 10) * 100))
    : 0;
  const clearanceColor =
    hasClearance && liveMinClearance < 1.2
      ? 'var(--status-danger)'
      : hasClearance && liveMinClearance < 2.8
        ? 'var(--status-warn)'
        : 'var(--status-safe)';

  const liveTtcVal =
    telemetrySnapshot?.minTtcS !== null && telemetrySnapshot?.minTtcS !== undefined
      ? telemetrySnapshot.minTtcS
      : displayedKpis.min_ttc_sec > 0
        ? displayedKpis.min_ttc_sec
        : null;
  const ttcText = liveTtcVal !== null ? `${liveTtcVal.toFixed(2)}` : '—';
  const ttcGaugePct =
    liveTtcVal !== null ? Math.min(100, Math.max(5, (Math.min(liveTtcVal, 8) / 8) * 100)) : 0;
  const ttcColor =
    liveTtcVal !== null && liveTtcVal < 1.5
      ? 'var(--status-danger)'
      : liveTtcVal !== null && liveTtcVal < 3.0
        ? 'var(--status-warn)'
        : 'var(--status-safe)';

  const signalStatus = (() => {
    if (!hudSignalPhase?.active) {
      return {
        active: false,
        primaryLabel: isEn ? 'Unsignalized' : '無號誌路口',
        crossLabel: '',
        primaryColor: 'var(--color-text-muted)',
        crossColor: 'var(--color-text-muted)',
      };
    }
    if (hudSignalPhase.isAllRed) {
      return {
        active: true,
        primaryLabel: t('hudSignalAllRed'),
        crossLabel: '',
        primaryColor: 'var(--status-danger)',
        crossColor: 'var(--status-danger)',
      };
    }
    const isPedMidblock =
      hudSignalPhase.phaseLabel.startsWith('PED_') || code === 'S38';
    const pText =
      hudSignalPhase.primary === 'GREEN'
        ? t('hudSignalGreen')
        : hudSignalPhase.primary === 'YELLOW'
          ? t('hudSignalYellow')
          : t('hudSignalRed');
    const cText =
      hudSignalPhase.cross === 'GREEN'
        ? t('hudSignalGreen')
        : hudSignalPhase.cross === 'YELLOW'
          ? isPedMidblock
            ? isEn
              ? 'Flash'
              : '閃綠'
            : t('hudSignalYellow')
          : t('hudSignalRed');
    return {
      active: true,
      primaryLabel: `${isEn ? 'Primary' : '主向'} ${pText}`,
      crossLabel: `${isPedMidblock ? (isEn ? 'Ped' : '行人') : isEn ? 'Cross' : '橫向'} ${cText}`,
      primaryColor:
        hudSignalPhase.primary === 'GREEN'
          ? 'var(--status-safe)'
          : hudSignalPhase.primary === 'YELLOW'
            ? 'var(--status-warn)'
            : 'var(--status-danger)',
      crossColor:
        hudSignalPhase.cross === 'GREEN'
          ? 'var(--status-safe)'
          : hudSignalPhase.cross === 'YELLOW'
            ? 'var(--status-warn)'
            : 'var(--status-danger)',
    };
  })();

  const weatherSummaryText = climate
    ? `${WEATHER_LABELS[locale][climate.weather]} · ${TIME_OF_DAY_LABELS[locale][climate.time_of_day]}`
    : null;

  return (
    <div
      data-testid="scenario-control-panel"
      className="flex flex-col min-w-0 max-w-full break-words box-border pb-20 lg:pb-10"
    >
      {/* ====================================================================
          1. SCENARIO BRIEF (Calm Editorial Hierarchy — Zero Pill Soup)
          ==================================================================== */}
      <section
        data-testid="panel-section-summary"
        className="px-5 py-4 border-b border-[var(--color-border)] min-w-0 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 text-[11.5px] min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 truncate text-[var(--color-text-muted)]">
            {categoryText && <span className="truncate">{categoryText}</span>}
            {scenario && (
              <>
                <span>·</span>
                <span className="text-[var(--color-gold)] shrink-0">
                  {scenario.is_official_scope
                    ? isEn
                      ? 'Core'
                      : '官方核心'
                    : isEn
                      ? 'Extended'
                      : '研究延伸'}
                </span>
              </>
            )}
          </div>
          {typeof clearWidthM === 'number' && (
            <span className="font-mono-tech tabular-nums text-[12px] text-[var(--color-text-primary)] shrink-0">
              {clearWidthM.toFixed(2)} m
            </span>
          )}
        </div>

        <h2 className="font-display text-[16px] font-medium text-[var(--color-text-primary)] leading-[1.45] tracking-[-0.01em] break-words">
          {scenarioTitle}
        </h2>

        {descriptionText && (
          <p className="text-[12.5px] font-normal text-[var(--color-text-secondary)] leading-[1.7] line-clamp-3">
            {descriptionText}
          </p>
        )}

        {twFeatureTags.length > 0 && (
          <div
            data-testid="tw-feature-tags"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[11.5px] text-[var(--color-text-muted)] min-w-0"
          >
            {twFeatureTags.map((tag, idx) => (
              <span
                key={tag.key}
                data-testid="tw-feature-tag"
                className="inline-flex items-center gap-2 leading-tight"
              >
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span>{tag.label}</span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* ====================================================================
          2. LIVE VEHICLE TELEMETRY (Tesla-Minimalist Instrument Hierarchy)
          ==================================================================== */}
      <section
        data-testid="panel-section-telemetry"
        className="px-5 py-5 border-b border-[var(--color-border)] min-w-0 space-y-5"
      >
        <div data-testid="live-telemetry-grid" className="space-y-5 min-w-0">
          {/* Monumental Velocity Readout + Ultra-Thin Linear Track */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-normal text-[var(--color-text-muted)]">
                {isEn ? 'EGO Velocity' : '即時車速'}
              </span>
              <span
                data-testid="rail-ego-speed"
                className="font-mono-tech text-[11px] text-[var(--color-text-muted)] tabular-nums"
              >
                {egoSpeedFormatted}
              </span>
            </div>

            <div className="flex items-baseline gap-2">
              <span className="font-display text-[38px] font-medium tracking-[-0.03em] leading-none text-[var(--color-text-primary)] tabular-nums">
                {speedParsed.kmhText}
              </span>
              <span className="font-mono-tech text-[12px] font-normal text-[var(--color-text-secondary)]">
                km/h
              </span>
              {speedParsed.isReverse && (
                <span className="ml-auto font-mono-tech text-[10.5px] font-medium tracking-[0.12em] text-[var(--status-warn)]">
                  REV
                </span>
              )}
            </div>

            {/* Minimal 2px Velocity Bar */}
            <div className="space-y-1">
              <div className="relative h-[2px] w-full bg-[var(--color-border)] overflow-hidden">
                <div
                  className="h-full bg-[var(--color-brand-orange)] transition-[width] duration-150 ease-out"
                  style={{ width: `${speedGaugePct}%` }}
                />
              </div>
              <div className="flex justify-between font-mono-tech text-[10px] text-[var(--color-text-muted)] tabular-nums">
                <span>0</span>
                <span>30</span>
                <span>60 km/h</span>
              </div>
            </div>
          </div>

          {/* Borderless Two-Column Safety Metrics (Min TTC | Safety Clearance) */}
          <div className="grid grid-cols-2 gap-5">
            <div className="min-w-0 space-y-1.5">
              <div className="text-[11.5px] font-normal text-[var(--color-text-muted)]">
                {isEn ? 'Min TTC' : '最小 TTC'}
              </div>
              <div
                data-testid="rail-live-ttc"
                className="font-mono-tech text-[20px] font-medium leading-none tabular-nums"
                style={{
                  color:
                    liveTtcVal !== null && liveTtcVal < 1.5
                      ? 'var(--status-danger)'
                      : 'var(--color-text-primary)',
                }}
              >
                {ttcText}
                {liveTtcVal !== null && (
                  <span className="text-[11.5px] font-normal text-[var(--color-text-muted)] ml-1">
                    s
                  </span>
                )}
              </div>
              <div className="h-[2px] w-full bg-[var(--color-border)] overflow-hidden">
                <div
                  className="h-full transition-[width] duration-150"
                  style={{ width: `${ttcGaugePct}%`, backgroundColor: ttcColor }}
                />
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="text-[11.5px] font-normal text-[var(--color-text-muted)]">
                {isEn ? 'Safety Distance' : '安全距離'}
              </div>
              <div
                data-testid="rail-live-clearance"
                className="font-mono-tech text-[20px] font-medium leading-none text-[var(--color-text-primary)] tabular-nums"
              >
                {clearanceText}
                {hasClearance && (
                  <span className="text-[11.5px] font-normal text-[var(--color-text-muted)] ml-1">
                    m
                  </span>
                )}
              </div>
              <div className="h-[2px] w-full bg-[var(--color-border)] overflow-hidden">
                <div
                  className="h-full transition-[width] duration-150"
                  style={{ width: `${clearanceGaugePct}%`, backgroundColor: clearanceColor }}
                />
              </div>
            </div>
          </div>

          {/* Collision & Traffic Signal Status Line */}
          <div className="pt-3 border-t border-[var(--color-border-subtle)] flex items-center justify-between gap-2 text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-mono-tech text-[var(--status-safe)] shrink-0 tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-safe)]" />
              <span>{t('railZeroCollisions')}</span>
            </span>

            <div
              data-testid="rail-live-signal"
              className="font-mono-tech text-[11.5px] text-[var(--color-text-primary)] tabular-nums flex items-center gap-2.5 min-w-0 truncate"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: signalStatus.primaryColor }}
                />
                <span className="truncate">{signalStatus.primaryLabel}</span>
              </span>
              {signalStatus.crossLabel && (
                <span className="inline-flex items-center gap-1.5 truncate text-[var(--color-text-secondary)]">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: signalStatus.crossColor }}
                  />
                  <span className="truncate">{signalStatus.crossLabel}</span>
                </span>
              )}
            </div>
          </div>

          {/* Quiet 3-Column Statistical Benchmark Row */}
          <div className="pt-3 border-t border-[var(--color-border-subtle)] grid grid-cols-3 gap-2 font-mono-tech tabular-nums">
            <div className="min-w-0">
              <div className="text-[11px] font-sans text-[var(--color-text-muted)] truncate">
                {t('kpiDeadlockRate')}
              </div>
              <div
                className="text-[14px] font-medium mt-0.5"
                style={{
                  color:
                    displayedKpis.deadlock_rate >= 20
                      ? 'var(--status-danger)'
                      : 'var(--color-text-primary)',
                }}
              >
                {displayedKpis.deadlock_rate.toFixed(1)}%
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-sans text-[var(--color-text-muted)] truncate">
                {t('kpiMeanRecovery')}
              </div>
              <div className="text-[14px] font-medium text-[var(--color-text-primary)] mt-0.5">
                {displayedKpis.mean_recovery_sec.toFixed(2)}s
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-sans text-[var(--color-text-muted)] truncate">
                {t('kpiP95Wait')}
              </div>
              <div className="text-[14px] font-medium text-[var(--color-text-primary)] mt-0.5">
                {displayedKpis.p95_wait_sec.toFixed(2)}s
              </div>
            </div>
          </div>
          {isAdjusted && (
            <div className="text-[11px] font-mono-tech text-[var(--status-warn)]">
              {t('railMetricsAdjusted')}
            </div>
          )}
        </div>
      </section>

      {/* ====================================================================
          3. ENVIRONMENT & WEATHER (Borderless Minimalist Underline Tabs)
          ==================================================================== */}
      <section
        data-testid="panel-section-weather"
        data-ai-highlighted={aiHighlightTargets.includes('matrix') ? 'true' : undefined}
        className={`px-5 py-4 border-b border-[var(--color-border)] min-w-0 space-y-3 ${
          aiHighlightTargets.includes('matrix') ? 'tad-ai-highlight' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-[var(--color-text-primary)]">
            {isEn ? 'Environment' : '環境與天候'}
          </span>
          {climate && (
            <span className="font-mono-tech tabular-nums text-[11px] text-[var(--color-text-muted)]">
              μ {climate.friction_mu.toFixed(2)} · {Math.round(climate.visibility_m)}m
            </span>
          )}
        </div>

        <div data-testid="weather-override-toggle" className="min-w-0">
          <div className="grid grid-cols-4 border-b border-[var(--color-border)] text-[12.5px] min-w-0">
            {(
              [
                ['default', t('weatherPresetDefault')],
                ['clear_dry', t('weatherPresetClear')],
                ['heavy_downpour', t('weatherPresetRain')],
                ['dense_fog', t('weatherPresetFog')],
              ] as const
            ).map(([wk, label]) => {
              const active = weatherOverride === wk;
              return (
                <button
                  key={wk}
                  type="button"
                  data-testid={`weather-${wk}`}
                  aria-pressed={active}
                  onClick={() => onSelectWeatherOverride(wk)}
                  className={`relative pb-2 pt-1 text-center leading-tight cursor-pointer transition-colors min-w-0 ${
                    active
                      ? 'text-[var(--color-text-primary)] font-medium'
                      : 'text-[var(--color-text-secondary)] font-normal hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <span>{label}</span>
                  {active && (
                    <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--color-brand-orange)]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {weatherSummaryText && (
          <div className="text-[11.5px] text-[var(--color-text-muted)] flex items-center justify-between gap-2">
            <span className="truncate">{weatherSummaryText}</span>
            <span className="font-mono-tech text-[10.5px] text-[var(--color-gold)] shrink-0">
              {code}
            </span>
          </div>
        )}
      </section>

      {/* ====================================================================
          4. NEGOTIATION POLICY, SENSING & OVERLAYS (Zero Box Clutter)
          ==================================================================== */}
      <section
        data-testid="panel-section-sensors"
        data-ai-highlighted={aiHighlightTargets.includes('signal') ? 'true' : undefined}
        className={`px-5 py-4 border-b border-[var(--color-border)] min-w-0 space-y-5 ${
          aiHighlightTargets.includes('signal') ? 'tad-ai-highlight' : ''
        }`}
      >
        {/* Negotiation Policy: Minimal 2x2 Borderless Selector */}
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-[var(--color-text-primary)]">
            {t('railPolicyHeading')}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {POLICY_IDS.map((pid) => {
              const active = policy === pid;
              const pLabel = POLICY_LABELS[locale][pid];
              return (
                <button
                  key={pid}
                  type="button"
                  data-testid={`policy-${pid}`}
                  title={pLabel.full}
                  onClick={() => onChangePolicy(pid)}
                  className={`relative px-3 py-2 rounded-[4px] text-left text-[12px] leading-tight transition-colors cursor-pointer min-w-0 truncate ${
                    active
                      ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-medium'
                      : 'text-[var(--color-text-secondary)] font-normal hover:bg-[var(--bg-subtle)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-1.5 left-0 w-[2px] bg-[var(--color-brand-orange)]"
                    />
                  )}
                  <span className="truncate block">{pLabel.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Signal Detection & Misread Sliders */}
        <div data-testid="signal-controls-section" className="space-y-3.5">
          <div>
            <div className="flex items-center justify-between text-[12px] mb-1.5">
              <label htmlFor="sim-detect-rate" className="text-[var(--color-text-secondary)]">
                {t('signalDetectRate')}
              </label>
              <span
                className={`font-mono-tech text-[12px] tabular-nums ${
                  activeSlider === 'detect'
                    ? 'text-[var(--color-brand-orange)] font-medium'
                    : 'text-[var(--color-text-primary)]'
                }`}
              >
                {detectRate.toFixed(2)}
              </span>
            </div>
            <input
              id="sim-detect-rate"
              name="detectRate"
              type="range"
              data-testid="rail-detect-slider"
              min={0.1}
              max={1.0}
              step={0.05}
              value={detectRate}
              style={{ '--slider-pct': detectSliderPct } as CSSProperties}
              aria-label={t('signalDetectAria')}
              onPointerDown={() => setActiveSlider('detect')}
              onPointerUp={() => setActiveSlider(null)}
              onFocus={() => setActiveSlider('detect')}
              onBlur={() => setActiveSlider(null)}
              onChange={(e) => onChangeDetectRate(parseFloat(e.target.value))}
              className="tad-slider"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-[12px] mb-1.5">
              <label htmlFor="sim-misread-rate" className="text-[var(--color-text-secondary)]">
                {t('signalMisreadRate')}
              </label>
              <span
                className={`font-mono-tech text-[12px] tabular-nums ${
                  activeSlider === 'misread'
                    ? 'text-[var(--color-brand-orange)] font-medium'
                    : 'text-[var(--color-text-primary)]'
                }`}
              >
                {misreadRate.toFixed(2)}
              </span>
            </div>
            <input
              id="sim-misread-rate"
              name="misreadRate"
              type="range"
              data-testid="rail-misread-slider"
              min={0.0}
              max={0.5}
              step={0.02}
              value={misreadRate}
              style={{ '--slider-pct': misreadSliderPct } as CSSProperties}
              aria-label={t('signalMisreadAria')}
              onPointerDown={() => setActiveSlider('misread')}
              onPointerUp={() => setActiveSlider(null)}
              onFocus={() => setActiveSlider('misread')}
              onBlur={() => setActiveSlider(null)}
              onChange={(e) => onChangeMisreadRate(parseFloat(e.target.value))}
              className="tad-slider"
            />
          </div>

          {/* Quiet Inline eHMI Override */}
          <div className="flex items-center justify-between text-[12px] pt-1 gap-2">
            <span className="text-[var(--color-text-secondary)]">{t('signalEhmiOverride')}</span>
            <div className="inline-flex items-center gap-1">
              {(['auto', 'on', 'off'] as const).map((m) => {
                const active = ehmiOverride === m;
                return (
                  <button
                    key={m}
                    type="button"
                    data-testid={`ehmi-override-${m}`}
                    aria-pressed={active}
                    onClick={() => onChangeEhmiOverride(m)}
                    className={`px-2 py-1 rounded-[4px] text-[11.5px] cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--color-surface-elevated)] text-[var(--status-warn)] font-medium'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    {m === 'auto'
                      ? t('overrideAuto')
                      : m === 'on'
                        ? t('overrideOn')
                        : t('overrideOff')}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Minimalist 3D Overlay Toggle List */}
        <div className="space-y-1">
          <div className="text-[12px] font-medium text-[var(--color-text-primary)] mb-1.5">
            {isEn ? '3D Overlays' : '3D 視覺圖層'}
          </div>
          <div className="divide-y divide-[var(--color-border-subtle)] text-[12.5px]">
            {(
              [
                ['obb', isEn ? 'OBB Bounds (Debug)' : 'OBB 碰撞框（診斷）'],
                ['lanes', isEn ? 'Lane Guides (Debug)' : '車道導引（診斷）'],
                ['occlusion', isEn ? 'Blind Spots' : '視線盲區'],
                ['meters', isEn ? 'Metric Scale' : '公尺標尺'],
              ] as const
            ).map(([layerKey, label]) => {
              const active = overlays[layerKey];
              return (
                <button
                  key={layerKey}
                  type="button"
                  data-testid={`panel-layer-${layerKey}`}
                  aria-pressed={active}
                  onClick={() => onToggleOverlay(layerKey)}
                  className="w-full py-2 flex items-center justify-between cursor-pointer hover:text-[var(--color-text-primary)] transition-colors"
                >
                  <span
                    className={
                      active
                        ? 'text-[var(--color-text-primary)] font-normal'
                        : 'text-[var(--color-text-secondary)] font-normal'
                    }
                  >
                    {label}
                  </span>
                  <span
                    className={`w-7 h-4 rounded-full p-0.5 inline-flex items-center transition-colors shrink-0 ${
                      active
                        ? 'bg-[var(--color-brand-orange)] justify-end'
                        : 'bg-[var(--color-border-strong)] justify-start'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full bg-[var(--accent-ink)]" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ====================================================================
          5. SCENARIO CAPABILITY SLOT (Conditional — collapses cleanly to null)
          ==================================================================== */}
      <ScenarioCapabilitySlot
        capabilities={capabilities}
        marketPeriod={marketPeriod}
        crashSeverity={crashSeverity}
        parkingDensity={parkingDensity}
        opponentMode={opponentMode}
        workzoneScale={workzoneScale}
        aiHighlighted={aiHighlightTargets.includes('matrix')}
        onSelectMarketPeriod={onSelectMarketPeriod}
        onSelectCrashSeverity={onSelectCrashSeverity}
        onSelectParkingDensity={onSelectParkingDensity}
        onSelectOpponentMode={onSelectOpponentMode}
        onSelectWorkzoneScale={onSelectWorkzoneScale}
      />

      {/* ====================================================================
          6. ACTIONS & STRUCTURED EVENT TIMELINE
          ==================================================================== */}
      <section
        data-testid="panel-section-actions"
        className="px-5 py-4 space-y-3 min-w-0 max-w-full"
      >
        <div className="space-y-2">
          <button
            type="button"
            data-testid="ask-ai-scenario-btn"
            onClick={onAskAiAboutScenario}
            className="w-full h-10 px-4 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] active:scale-[0.99] inline-flex items-center justify-center gap-2 text-[13px] font-medium cursor-pointer transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {isEn ? 'Ask TAD Assistant' : '向 TAD 助理詢問此情境'}
            </span>
          </button>

          <button
            type="button"
            data-testid="reset-scenario-params-btn"
            onClick={onResetParams}
            className="w-full h-8 px-3 rounded-[4px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] inline-flex items-center justify-center gap-1.5 text-[12px] font-normal cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>{isEn ? 'Reset Parameters' : '重設本題參數'}</span>
          </button>
        </div>

        {/* Collapsible Structured Event Log */}
        <div className="pt-2 border-t border-[var(--color-border-subtle)]">
          <button
            type="button"
            data-testid="toggle-event-log-btn"
            aria-expanded={eventsExpanded}
            onClick={() => setEventsExpanded((v) => !v)}
            className="w-full py-1.5 flex items-center justify-between text-[12px] font-normal text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer transition-colors"
          >
            <span>
              {t('railEventLogPrefix')}
              {events.length}
              {t('railEventLogSuffix')}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                eventsExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {eventsExpanded && (
            <div className="mt-1 space-y-1 text-[11.5px]">
              {events.length === 0 ? (
                <div className="text-[var(--color-text-muted)] py-1">{t('railNoEvents')}</div>
              ) : (
                events.map((ev, i) => {
                  const isPast = ev.t <= playheadSec + 0.05;
                  const color =
                    ev.severity === 'alert'
                      ? 'var(--status-danger)'
                      : ev.severity === 'yield'
                        ? 'var(--status-warn)'
                        : 'var(--color-text-secondary)';
                  const evMsg = pickText(
                    locale,
                    ev.message_en,
                    ev.message,
                    `${ev.actor_id} · ${formatEventKind(locale, ev.kind)}`
                  );
                  return (
                    <button
                      key={`${ev.t}-${ev.actor_id}-${i}`}
                      type="button"
                      onClick={() => onScrubEvent(ev.t)}
                      className={`w-full text-left py-2 border-b border-[var(--color-border-subtle)] transition-opacity cursor-pointer min-w-0 ${
                        isPast ? 'opacity-100' : 'opacity-45 hover:opacity-85'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono-tech text-[11px] tabular-nums text-[var(--color-gold)]">
                          {ev.t.toFixed(1).padStart(4, '0')}s
                        </span>
                        <span className="text-[var(--color-text-muted)]">·</span>
                        <span className="font-mono-tech text-[11px] text-[var(--color-text-primary)]">
                          {ev.actor_id}
                        </span>
                        <span className="text-[var(--color-text-muted)]">·</span>
                        <span className="text-[11px]" style={{ color }}>
                          {formatEventKind(locale, ev.kind)}
                        </span>
                      </div>
                      <div className="text-[11.5px] text-[var(--color-text-secondary)] mt-0.5 leading-snug line-clamp-2 break-words">
                        {evMsg}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
