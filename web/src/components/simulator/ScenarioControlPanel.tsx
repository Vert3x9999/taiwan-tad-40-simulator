import { useState, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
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

const MOTION_SPRING = { type: 'spring' as const, stiffness: 380, damping: 32, mass: 0.9 };

/**
 * Unified 6-Section Scenario Control Panel (fixed A -> B -> C -> D -> E -> F hierarchy).
 * Independent vertical scroll, identical A–D geometry across all 40 scenarios,
 * and conditional Section E (`ScenarioCapabilitySlot`) driven purely by scenario capabilities.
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

  // Live 2x2 Telemetry Instrument values (IBM Plex Mono tabular-nums)
  const liveMinClearance = telemetrySnapshot
    ? Math.min(telemetrySnapshot.minVehicleClearanceM, telemetrySnapshot.minVruClearanceM)
    : null;
  const clearanceText =
    liveMinClearance !== null && Number.isFinite(liveMinClearance) && liveMinClearance < 90
      ? `${liveMinClearance.toFixed(2)} m`
      : '—';

  const liveTtcVal =
    telemetrySnapshot?.minTtcS !== null && telemetrySnapshot?.minTtcS !== undefined
      ? telemetrySnapshot.minTtcS
      : displayedKpis.min_ttc_sec > 0
        ? displayedKpis.min_ttc_sec
        : null;
  const ttcText = liveTtcVal !== null ? `${liveTtcVal.toFixed(2)} s` : '—';

  const signalStatus = (() => {
    if (!hudSignalPhase?.active) {
      return {
        label: isEn ? 'Unsignalized' : '無號誌路口',
        dotColor: 'var(--color-text-muted)',
      };
    }
    if (hudSignalPhase.isAllRed) {
      return {
        label: t('hudSignalAllRed'),
        dotColor: 'var(--status-danger)',
      };
    }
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
          ? t('hudSignalYellow')
          : t('hudSignalRed');
    const dotColor =
      hudSignalPhase.primary === 'GREEN'
        ? 'var(--status-safe)'
        : hudSignalPhase.primary === 'YELLOW'
          ? 'var(--status-warn)'
          : 'var(--status-danger)';
    return {
      label: `${isEn ? 'P' : '主'} ${pText} · ${isEn ? 'C' : '橫'} ${cText}`,
      dotColor,
    };
  })();

  const weatherSummaryText = climate
    ? `${WEATHER_LABELS[locale][climate.weather]} · ${TIME_OF_DAY_LABELS[locale][climate.time_of_day]}`
    : null;

  return (
    <div
      data-testid="scenario-control-panel"
      className="flex flex-col min-w-0 max-w-full break-words box-border pb-20 lg:pb-16"
    >
      {/* ====================================================================
          A. SCENARIO SUMMARY (Category badge + concise description + risk focus)
          ==================================================================== */}
      <section
        data-testid="panel-section-summary"
        className="px-4 py-3.5 border-b border-[var(--color-border-subtle)] min-w-0 space-y-2"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span className="font-mono-tech text-[10.5px] tracking-[0.12em] uppercase text-[var(--color-gold)]">
            {isEn ? 'A · SUMMARY' : 'A · 情境摘要'}
          </span>
          <span className="shrink-0 font-mono-tech text-[10.5px] text-[var(--status-safe)] tabular-nums">
            {t('railZeroCollisions')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {categoryText && (
            <span className="px-2 py-0.5 rounded-[6px] bg-[var(--color-surface-elevated)] border border-[var(--color-border)] text-[10.5px] font-medium text-[var(--color-text-primary)]">
              {categoryText}
            </span>
          )}
          {scenario && (
            <span
              className={`px-2 py-0.5 rounded-[6px] font-mono-tech text-[10px] font-semibold ${
                scenario.is_official_scope
                  ? 'bg-[var(--bg-subtle)] text-[var(--color-text-secondary)] border border-[var(--color-border-subtle)]'
                  : 'bg-[var(--color-gold-soft)] text-[var(--color-gold)] border border-[var(--color-gold-hairline)]'
              }`}
            >
              {scenario.is_official_scope
                ? isEn
                  ? 'CORE'
                  : '官方核心'
                : isEn
                  ? 'EXT'
                  : '研究延伸'}
            </span>
          )}
          {typeof clearWidthM === 'number' && (
            <span className="font-mono-tech tabular-nums text-[10.5px] text-[var(--color-text-secondary)] ml-auto">
              {clearWidthM.toFixed(2)}m
            </span>
          )}
        </div>

        <div className="text-[13px] font-semibold text-[var(--color-text-primary)] leading-snug break-words">
          {scenarioTitle}
        </div>

        {descriptionText && (
          <p className="text-[12px] text-[var(--color-text-secondary)] leading-relaxed line-clamp-3">
            {descriptionText}
          </p>
        )}

        {scenario?.risk_focus && !isEn && (
          <div className="surface-inset px-2.5 py-1.5 rounded-[8px] text-[11px] text-[var(--color-text-secondary)] leading-snug">
            <span className="font-mono-tech text-[10px] text-[var(--color-gold)] mr-1.5">
              風險焦點
            </span>
            <span>{scenario.risk_focus}</span>
          </div>
        )}

        {twFeatureTags.length > 0 && (
          <div
            data-testid="tw-feature-tags"
            className="flex flex-wrap items-center gap-1 pt-0.5 min-w-0"
          >
            {twFeatureTags.map((tag) => (
              <span
                key={tag.key}
                data-testid="tw-feature-tag"
                className="px-2 py-0.5 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--color-border-subtle)] text-[10px] font-medium leading-tight text-[var(--color-text-secondary)]"
              >
                {tag.label}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* ====================================================================
          B. ENVIRONMENT & WEATHER (Connected directly to WeatherClimateRig)
          ==================================================================== */}
      <section
        data-testid="panel-section-weather"
        data-ai-highlighted={aiHighlightTargets.includes('matrix') ? 'true' : undefined}
        className={`px-4 py-3.5 border-b border-[var(--color-border-subtle)] min-w-0 space-y-2.5 ${
          aiHighlightTargets.includes('matrix') ? 'tad-ai-highlight' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-tech text-[10.5px] tracking-[0.12em] uppercase text-[var(--color-gold)]">
            {isEn ? 'B · ENVIRONMENT' : 'B · 環境與天候'}
          </span>
          {climate && (
            <span className="font-mono-tech tabular-nums text-[10px] text-[var(--color-text-muted)]">
              μ {climate.friction_mu.toFixed(2)} · {Math.round(climate.visibility_m)}m
            </span>
          )}
        </div>

        <div data-testid="weather-override-toggle" className="min-w-0">
          <div className="surface-inset grid grid-cols-4 gap-0.5 p-0.5 rounded-[8px] text-[11px] min-w-0">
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
                  className={`relative px-1 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer active:scale-[0.98] transition-colors duration-150 min-w-0 break-words ${
                    active
                      ? 'text-[var(--color-brand-orange)] font-semibold'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="rail-weather-pill"
                      transition={MOTION_SPRING}
                      className="pointer-events-none absolute inset-0 rounded-[6px] bg-[var(--color-surface-elevated)] border border-[var(--color-border)]"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {weatherSummaryText && (
          <div className="text-[11px] text-[var(--color-text-secondary)] flex items-center justify-between gap-2">
            <span className="truncate">{weatherSummaryText}</span>
            <span className="font-mono-tech text-[10px] text-[var(--color-text-muted)] shrink-0">
              {code}
            </span>
          </div>
        )}
      </section>

      {/* ====================================================================
          C. REAL-TIME TELEMETRY INSTRUMENTS (Fixed 2x2 Grid + 4 KPI Benchmark)
          ==================================================================== */}
      <section
        data-testid="panel-section-telemetry"
        className="px-4 py-3.5 border-b border-[var(--color-border-subtle)] min-w-0 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-tech text-[10.5px] tracking-[0.12em] uppercase text-[var(--color-gold)]">
            {isEn ? 'C · LIVE TELEMETRY' : 'C · 即時遙測儀表'}
          </span>
          {isAdjusted && (
            <span className="font-mono-tech text-[10px] text-[var(--status-warn)] shrink-0">
              {t('railMetricsAdjusted')}
            </span>
          )}
        </div>

        {/* Fixed 2x2 Live Instrument Grid: Speed / TTC / Min Clearance / Signal */}
        <div
          data-testid="live-telemetry-grid"
          className="grid grid-cols-2 gap-2 min-w-0"
        >
          {/* 1. EGO Speed */}
          <div className="surface-inset min-w-0 rounded-[9px] px-2.5 py-2">
            <div className="text-[10.5px] font-medium text-[var(--color-text-muted)]">
              {isEn ? 'EGO Speed' : 'EGO 車速'}
            </div>
            <div
              data-testid="rail-ego-speed"
              className="font-mono-tech text-[12px] font-semibold text-[var(--color-text-primary)] tabular-nums mt-0.5 leading-snug break-words"
            >
              {egoSpeedFormatted}
            </div>
          </div>

          {/* 2. TTC */}
          <div className="surface-inset min-w-0 rounded-[9px] px-2.5 py-2">
            <div className="text-[10.5px] font-medium text-[var(--color-text-muted)]">
              {isEn ? 'Min TTC' : '最小 TTC'}
            </div>
            <div
              data-testid="rail-live-ttc"
              className="font-mono-tech text-[14px] font-semibold tabular-nums mt-0.5"
              style={{
                color:
                  liveTtcVal !== null && liveTtcVal < 1.2
                    ? 'var(--status-danger)'
                    : 'var(--color-text-primary)',
              }}
            >
              {ttcText}
            </div>
          </div>

          {/* 3. Minimum Clearance Distance */}
          <div className="surface-inset min-w-0 rounded-[9px] px-2.5 py-2">
            <div className="text-[10.5px] font-medium text-[var(--color-text-muted)]">
              {isEn ? 'Min Clearance' : '最小淨距'}
            </div>
            <div
              data-testid="rail-live-clearance"
              className="font-mono-tech text-[14px] font-semibold text-[var(--color-text-primary)] tabular-nums mt-0.5"
            >
              {clearanceText}
            </div>
          </div>

          {/* 4. Signal State */}
          <div className="surface-inset min-w-0 rounded-[9px] px-2.5 py-2">
            <div className="text-[10.5px] font-medium text-[var(--color-text-muted)]">
              {isEn ? 'Signal Phase' : '號誌狀態'}
            </div>
            <div
              data-testid="rail-live-signal"
              className="font-mono-tech text-[11.5px] font-semibold text-[var(--color-text-primary)] tabular-nums mt-1 flex items-center gap-1.5 min-w-0"
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: signalStatus.dotColor }}
              />
              <span className="truncate">{signalStatus.label}</span>
            </div>
          </div>
        </div>

        {/* Compact Benchmark KPI Summary Row */}
        <div className="grid grid-cols-3 gap-1.5 pt-1 text-center font-mono-tech tabular-nums">
          <div className="px-2 py-1.5 rounded-[7px] bg-[var(--bg-subtle)] border border-[var(--color-border-subtle)] min-w-0">
            <div className="text-[9.5px] text-[var(--color-text-muted)] truncate">
              {t('kpiDeadlockRate')}
            </div>
            <div
              className="text-[12px] font-semibold mt-0.5"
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
          <div className="px-2 py-1.5 rounded-[7px] bg-[var(--bg-subtle)] border border-[var(--color-border-subtle)] min-w-0">
            <div className="text-[9.5px] text-[var(--color-text-muted)] truncate">
              {t('kpiMeanRecovery')}
            </div>
            <div className="text-[12px] font-semibold text-[var(--color-text-primary)] mt-0.5">
              {displayedKpis.mean_recovery_sec.toFixed(2)}s
            </div>
          </div>
          <div className="px-2 py-1.5 rounded-[7px] bg-[var(--bg-subtle)] border border-[var(--color-border-subtle)] min-w-0">
            <div className="text-[9.5px] text-[var(--color-text-muted)] truncate">
              {t('kpiP95Wait')}
            </div>
            <div className="text-[12px] font-semibold text-[var(--color-text-primary)] mt-0.5">
              {displayedKpis.p95_wait_sec.toFixed(2)}s
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          D. SHARED SENSING, POLICY & LAYERS (Identical across all 40 scenarios)
          ==================================================================== */}
      <section
        data-testid="panel-section-sensors"
        data-ai-highlighted={aiHighlightTargets.includes('signal') ? 'true' : undefined}
        className={`px-4 py-3.5 border-b border-[var(--color-border-subtle)] min-w-0 space-y-3 ${
          aiHighlightTargets.includes('signal') ? 'tad-ai-highlight' : ''
        }`}
      >
        <div className="font-mono-tech text-[10.5px] tracking-[0.12em] uppercase text-[var(--color-gold)]">
          {isEn ? 'D · SENSING & LAYERS' : 'D · 共用感測與圖層'}
        </div>

        {/* 4 Negotiation Policies */}
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-1">
            {t('railPolicyHeading')}
          </div>
          <div className="grid grid-cols-2 gap-1">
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
                  className={`px-2 py-1.5 rounded-[7px] text-left text-[11px] leading-tight transition-colors duration-150 cursor-pointer min-w-0 truncate ${
                    active
                      ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-brand-orange)]/40'
                      : 'surface-inset text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {active ? '● ' : '○ '}
                  {pLabel.short}
                </button>
              );
            })}
          </div>
        </div>

        {/* Signal Detection & Misread Sliders */}
        <div data-testid="signal-controls-section" className="space-y-2.5">
          <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
              <label htmlFor="sim-detect-rate" className="text-[var(--color-text-secondary)]">
                {t('signalDetectRate')}
              </label>
              <span
                className={`font-mono-tech tabular-nums transition-colors duration-150 ${
                  activeSlider === 'detect'
                    ? 'px-1.5 py-0.5 rounded-[5px] bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold'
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
            <div className="flex items-center justify-between text-[11px] mb-1">
              <label htmlFor="sim-misread-rate" className="text-[var(--color-text-secondary)]">
                {t('signalMisreadRate')}
              </label>
              <span
                className={`font-mono-tech tabular-nums transition-colors duration-150 ${
                  activeSlider === 'misread'
                    ? 'px-1.5 py-0.5 rounded-[5px] bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold'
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

          {/* eHMI Override */}
          <div className="flex items-center justify-between text-[11px] pt-0.5 gap-2">
            <span className="text-[var(--color-text-secondary)]">{t('signalEhmiOverride')}</span>
            <div className="surface-inset inline-flex items-center gap-0.5 p-0.5 rounded-[7px]">
              {(['auto', 'on', 'off'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  data-testid={`ehmi-override-${m}`}
                  aria-pressed={ehmiOverride === m}
                  onClick={() => onChangeEhmiOverride(m)}
                  className={`px-2 py-0.5 rounded-[5px] cursor-pointer transition-all duration-150 ${
                    ehmiOverride === m
                      ? 'bg-[var(--color-surface-elevated)] text-[var(--status-warn)] font-semibold border border-[var(--color-border)]'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {m === 'auto'
                    ? t('overrideAuto')
                    : m === 'on'
                      ? t('overrideOn')
                      : t('overrideOff')}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Shared 3D Layer Switches */}
        <div className="pt-1">
          <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {isEn ? '3D Overlays' : '3D 視覺圖層'}
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            {(
              [
                ['obb', isEn ? 'OBB Bounds' : 'OBB 碰撞框'],
                ['lanes', isEn ? 'Lane Guides' : '車道導引'],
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
                  className={`px-2.5 py-1.5 rounded-[7px] flex items-center justify-between cursor-pointer transition-colors duration-150 ${
                    active
                      ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-brand-orange)]/40'
                      : 'surface-inset text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <span className="truncate">{label}</span>
                  <span className="font-mono-tech text-[9px] shrink-0">
                    {active ? 'ON' : 'OFF'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ====================================================================
          E. SCENARIO CAPABILITY SLOT (Conditional — collapses cleanly if none)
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
          F. QUICK ACTIONS (Reset Scenario Params + Ask TAD AI + Event Log)
          ==================================================================== */}
      <section
        data-testid="panel-section-actions"
        className="px-4 py-3.5 space-y-2.5 min-w-0 max-w-full"
      >
        <div className="font-mono-tech text-[10.5px] tracking-[0.12em] uppercase text-[var(--color-gold)]">
          {isEn ? 'F · QUICK ACTIONS' : 'F · 快捷操作'}
        </div>

        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            data-testid="ask-ai-scenario-btn"
            onClick={onAskAiAboutScenario}
            className="w-full h-9 px-3 rounded-[8px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] active:scale-[0.98] inline-flex items-center justify-center gap-2 text-[12px] font-semibold cursor-pointer transition-all duration-150"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {isEn ? 'Ask TAD Assistant About This Scenario' : '向 TAD 助理詢問此情境'}
            </span>
          </button>

          <button
            type="button"
            data-testid="reset-scenario-params-btn"
            onClick={onResetParams}
            className="surface-inset w-full h-8 px-3 rounded-[8px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] inline-flex items-center justify-center gap-1.5 text-[11.5px] font-medium cursor-pointer transition-all duration-150"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>{isEn ? 'Reset Scenario Parameters' : '重設本題參數'}</span>
          </button>
        </div>

        {/* Collapsible Structured Event Log */}
        <div className="pt-1 border-t border-[var(--color-border-subtle)]">
          <button
            type="button"
            data-testid="toggle-event-log-btn"
            aria-expanded={eventsExpanded}
            onClick={() => setEventsExpanded((v) => !v)}
            className="w-full py-1.5 flex items-center justify-between text-[11px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer transition-colors"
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
            <div className="mt-1 space-y-1 text-[11px]">
              {events.length === 0 ? (
                <div className="text-[var(--color-text-muted)] text-[11px] py-1">
                  {t('railNoEvents')}
                </div>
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
                      className={`w-full text-left py-1.5 border-b border-[var(--color-border-subtle)] transition-opacity cursor-pointer min-w-0 ${
                        isPast ? 'opacity-100' : 'opacity-45 hover:opacity-85'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono-tech text-[10.5px] tabular-nums text-[var(--color-text-primary)]">
                          {ev.t.toFixed(1).padStart(4, '0')}s
                        </span>
                        <span className="text-[var(--color-text-muted)]">·</span>
                        <span className="font-mono-tech text-[10.5px] text-[var(--color-text-primary)]">
                          {ev.actor_id}
                        </span>
                        <span className="text-[var(--color-text-muted)]">·</span>
                        <span className="font-medium text-[10.5px]" style={{ color }}>
                          {formatEventKind(locale, ev.kind)}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[var(--color-text-secondary)] mt-0.5 leading-snug line-clamp-2 break-words">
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
