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

const MOTION_SPRING = { type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.85 };

function parseSpeedMetrics(raw: string): {
  kmh: number | null;
  msText: string;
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
  const msText = msMatch ? `${parseFloat(msMatch[1]).toFixed(2)} m/s` : '';
  const kmhText = kmhAbs !== null ? kmhAbs.toFixed(1) : '0.0';
  return { kmh: kmhAbs, msText, kmhText, isReverse };
}

/**
 * TAD AUTOMOTIVE ENGINEERING ATELIER — Precision Instrument Control Panel (Shared by S01–S40)
 *
 * Replaces repetitive rounded cards & pill clusters with a cohesive automotive engineering cluster:
 * 01 // SCENARIO BRIEF   (champagne index strip + clean inline feature ledger)
 * 02 // ENVIRONMENT      (flush 4-segment hardware climate bar)
 * 03 // TELEMETRY        (hero speedometer bar gauge + dual safety-margin gauges + LED signal strip + flush benchmark ledger)
 * 04 // CONTROL & LAYERS (2x2 flush policy matrix + calibrated sliders + hardware overlay toggles)
 * 05 // SCENARIO MATRIX  (conditional capability slot, collapses cleanly to null)
 * 06 // ACTIONS & LOG    (chamfered CTA + structured timeline log)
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

  // Telemetry Gauge Derivations
  const speedParsed = parseSpeedMetrics(egoSpeedFormatted);
  const speedGaugePct =
    speedParsed.kmh !== null ? Math.min(100, Math.max(2, (speedParsed.kmh / 60) * 100)) : 0;

  const liveMinClearance = telemetrySnapshot
    ? Math.min(telemetrySnapshot.minVehicleClearanceM, telemetrySnapshot.minVruClearanceM)
    : null;
  const hasClearance =
    liveMinClearance !== null && Number.isFinite(liveMinClearance) && liveMinClearance < 90;
  const clearanceText = hasClearance ? `${liveMinClearance.toFixed(2)} m` : '—';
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
  const ttcText = liveTtcVal !== null ? `${liveTtcVal.toFixed(2)} s` : '—';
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
    return {
      active: true,
      primaryLabel: `${isEn ? 'Primary' : '主向'} ${pText}`,
      crossLabel: `${isEn ? 'Cross' : '橫向'} ${cText}`,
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
          01 // SCENARIO BRIEF (Champagne Identity Plate + Zero Pill Clutter)
          ==================================================================== */}
      <section
        data-testid="panel-section-summary"
        className="px-4 py-3.5 border-b border-[var(--color-border)] min-w-0 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono-tech text-[11px] font-semibold tracking-[0.12em] tad-champagne-text">
              01
            </span>
            <span className="font-mono-tech text-[11px] tracking-[0.1em] uppercase text-[var(--color-text-muted)]">
              {isEn ? '// BRIEF' : '// 情境摘要'}
            </span>
          </div>
          <span className="shrink-0 font-mono-tech text-[11px] font-medium text-[var(--status-safe)] tabular-nums">
            ● {t('railZeroCollisions')}
          </span>
        </div>

        {/* Flush Metadata Datum Strip (Zero Rounded Pill Soup) */}
        <div className="flex items-center justify-between gap-2 py-1.5 border-y border-[var(--color-border-subtle)] text-[11.5px] min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 truncate text-[var(--color-text-secondary)]">
            {categoryText && (
              <span className="font-medium text-[var(--color-text-primary)] truncate">
                {categoryText}
              </span>
            )}
            {scenario && (
              <>
                <span className="text-[var(--color-gold-hairline)]">/</span>
                <span className="font-mono-tech text-[11px] text-[var(--color-gold)] shrink-0">
                  {scenario.is_official_scope
                    ? isEn
                      ? 'CORE'
                      : '官方核心'
                    : isEn
                      ? 'EXT'
                      : '研究延伸'}
                </span>
              </>
            )}
          </div>
          {typeof clearWidthM === 'number' && (
            <span className="font-mono-tech tabular-nums text-[12px] font-semibold text-[var(--color-text-primary)] shrink-0">
              {clearWidthM.toFixed(2)}
              <span className="text-[10.5px] font-normal text-[var(--color-gold)] ml-0.5">m</span>
            </span>
          )}
        </div>

        <div className="text-[14px] font-semibold text-[var(--color-text-primary)] leading-[1.45] tracking-[-0.005em] break-words">
          {scenarioTitle}
        </div>

        {descriptionText && (
          <p className="text-[12.5px] text-[var(--color-text-secondary)] leading-[1.68] line-clamp-3">
            {descriptionText}
          </p>
        )}

        {scenario?.risk_focus && !isEn && (
          <div className="pl-2.5 border-l-2 border-l-[var(--color-gold)] text-[12px] text-[var(--color-text-secondary)] leading-[1.55]">
            <span className="font-mono-tech text-[10.5px] font-semibold text-[var(--color-gold)] mr-1.5">
              風險焦點
            </span>
            <span>{scenario.risk_focus}</span>
          </div>
        )}

        {twFeatureTags.length > 0 && (
          <div
            data-testid="tw-feature-tags"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-[11.5px] text-[var(--color-text-muted)] min-w-0"
          >
            {twFeatureTags.map((tag, idx) => (
              <span
                key={tag.key}
                data-testid="tw-feature-tag"
                className="inline-flex items-center gap-2 leading-tight"
              >
                {idx > 0 && (
                  <span aria-hidden="true" className="text-[var(--color-gold-hairline)]">
                    ·
                  </span>
                )}
                <span className="text-[var(--color-text-secondary)]">{tag.label}</span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* ====================================================================
          02 // ENVIRONMENT (Flush 4-Segment Hardware Climate Switch)
          ==================================================================== */}
      <section
        data-testid="panel-section-weather"
        data-ai-highlighted={aiHighlightTargets.includes('matrix') ? 'true' : undefined}
        className={`px-4 py-3.5 border-b border-[var(--color-border)] min-w-0 space-y-2.5 ${
          aiHighlightTargets.includes('matrix') ? 'tad-ai-highlight' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono-tech text-[11px] font-semibold tracking-[0.12em] tad-champagne-text">
              02
            </span>
            <span className="font-mono-tech text-[11px] tracking-[0.1em] uppercase text-[var(--color-text-muted)]">
              {isEn ? '// ENVIRONMENT' : '// 環境與天候'}
            </span>
          </div>
          {climate && (
            <span className="font-mono-tech tabular-nums text-[11px] text-[var(--color-text-secondary)]">
              μ {climate.friction_mu.toFixed(2)} · {Math.round(climate.visibility_m)}m
            </span>
          )}
        </div>

        <div data-testid="weather-override-toggle" className="min-w-0">
          <div className="surface-inset grid grid-cols-4 divide-x divide-[var(--color-border)] rounded-[4px] overflow-hidden text-[12px] min-w-0">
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
                  className={`relative px-1 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                    active
                      ? 'text-[var(--color-text-primary)] font-semibold'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="rail-weather-pill"
                      transition={MOTION_SPRING}
                      className="pointer-events-none absolute inset-0 bg-[var(--color-surface-elevated)]"
                    >
                      <span
                        className="absolute bottom-0 inset-x-0 h-[2px]"
                        style={{
                          background:
                            'linear-gradient(90deg, var(--color-bronze), var(--color-brand-orange))',
                        }}
                      />
                    </motion.span>
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {weatherSummaryText && (
          <div className="text-[11.5px] text-[var(--color-text-secondary)] flex items-center justify-between gap-2">
            <span className="truncate">{weatherSummaryText}</span>
            <span className="font-mono-tech text-[10.5px] text-[var(--color-gold)] shrink-0">
              {code}
            </span>
          </div>
        )}
      </section>

      {/* ====================================================================
          03 // PRECISION TELEMETRY INSTRUMENTS (Automotive Gauge Cluster)
          ==================================================================== */}
      <section
        data-testid="panel-section-telemetry"
        className="px-4 py-3.5 border-b border-[var(--color-border)] min-w-0 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono-tech text-[11px] font-semibold tracking-[0.12em] tad-champagne-text">
              03
            </span>
            <span className="font-mono-tech text-[11px] tracking-[0.1em] uppercase text-[var(--color-text-muted)]">
              {isEn ? '// TELEMETRY' : '// 精密遙測儀表'}
            </span>
          </div>
          {isAdjusted && (
            <span className="font-mono-tech text-[10.5px] text-[var(--status-warn)] shrink-0">
              {t('railMetricsAdjusted')}
            </span>
          )}
        </div>

        <div data-testid="live-telemetry-grid" className="space-y-3 min-w-0">
          {/* Instrument 1: Primary Digital Speedometer + Calibrated Linear Velocity Gauge */}
          <div className="tad-stone-plate rounded-[4px] px-3 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[10.5px] tracking-[0.12em] uppercase text-[var(--color-text-muted)]">
                {isEn ? 'EGO VELOCITY' : 'EGO 車速'}
              </span>
              <span
                data-testid="rail-ego-speed"
                className="font-mono-tech text-[11px] text-[var(--color-text-secondary)] tabular-nums"
              >
                {egoSpeedFormatted}
              </span>
            </div>

            <div className="flex items-baseline gap-2">
              <span className="font-mono-tech text-[26px] font-semibold tracking-[-0.02em] leading-none text-[var(--color-text-primary)] tabular-nums">
                {speedParsed.kmhText}
              </span>
              <span className="font-mono-tech text-[11.5px] font-medium text-[var(--color-gold)]">
                km/h
              </span>
              {speedParsed.isReverse && (
                <span className="ml-auto font-mono-tech text-[10px] font-semibold tracking-[0.12em] px-1.5 py-0.5 rounded-[3px] bg-[var(--color-brand-orange-soft)] text-[var(--status-warn)]">
                  REV
                </span>
              )}
            </div>

            {/* Linear Velocity Bar + Precision Calibration Ticks */}
            <div className="space-y-1">
              <div className="relative h-1.5 w-full bg-[var(--color-surface-inset)] overflow-hidden">
                <div
                  className="h-full transition-[width] duration-150 ease-out"
                  style={{
                    width: `${speedGaugePct}%`,
                    background:
                      'linear-gradient(90deg, var(--color-bronze) 0%, var(--color-gold-highlight) 60%, var(--color-brand-orange) 100%)',
                  }}
                />
              </div>
              <div className="tad-scale-ticks h-1.5 w-full opacity-80" />
              <div className="flex justify-between font-mono-tech text-[9.5px] text-[var(--color-text-muted)] tabular-nums">
                <span>0</span>
                <span>20</span>
                <span>40</span>
                <span>60 km/h</span>
              </div>
            </div>
          </div>

          {/* Instrument 2 & 3: Flush Hairline-Divided Safety Margin Gauges (Min TTC | Min Clearance) */}
          <div className="grid grid-cols-2 border-y border-[var(--color-border)] divide-x divide-[var(--color-border)]">
            {/* Min TTC Gauge */}
            <div className="pr-3 py-2.5 min-w-0 space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--color-text-muted)]">
                {isEn ? 'Min TTC' : '最小 TTC'}
              </div>
              <div
                data-testid="rail-live-ttc"
                className="font-mono-tech text-[18px] font-semibold leading-none tabular-nums"
                style={{
                  color:
                    liveTtcVal !== null && liveTtcVal < 1.5
                      ? 'var(--status-danger)'
                      : 'var(--color-text-primary)',
                }}
              >
                {ttcText}
              </div>
              <div className="h-[3px] w-full bg-[var(--color-surface-inset)] overflow-hidden">
                <div
                  className="h-full transition-[width] duration-150"
                  style={{ width: `${ttcGaugePct}%`, backgroundColor: ttcColor }}
                />
              </div>
            </div>

            {/* Min Clearance Gauge */}
            <div className="pl-3 py-2.5 min-w-0 space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--color-text-muted)]">
                {isEn ? 'Min Clearance' : '最小淨距'}
              </div>
              <div
                data-testid="rail-live-clearance"
                className="font-mono-tech text-[18px] font-semibold leading-none text-[var(--color-text-primary)] tabular-nums"
              >
                {clearanceText}
              </div>
              <div className="h-[3px] w-full bg-[var(--color-surface-inset)] overflow-hidden">
                <div
                  className="h-full transition-[width] duration-150"
                  style={{ width: `${clearanceGaugePct}%`, backgroundColor: clearanceColor }}
                />
              </div>
            </div>
          </div>

          {/* Instrument 4: Dedicated Signal Aspect Telltale Strip */}
          <div className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-[4px] bg-[var(--color-surface-inset)] border border-[var(--color-border)]">
            <span className="text-[11px] font-medium text-[var(--color-text-muted)] shrink-0">
              {isEn ? 'Signal' : '號誌相位'}
            </span>
            <div
              data-testid="rail-live-signal"
              className="font-mono-tech text-[11.5px] font-semibold text-[var(--color-text-primary)] tabular-nums flex items-center gap-2.5 min-w-0 truncate"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: signalStatus.primaryColor,
                    boxShadow: signalStatus.active ? `0 0 6px ${signalStatus.primaryColor}` : undefined,
                  }}
                />
                <span className="truncate">{signalStatus.primaryLabel}</span>
              </span>
              {signalStatus.crossLabel && (
                <>
                  <span className="text-[var(--color-border-strong)]">|</span>
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: signalStatus.crossColor,
                        boxShadow: `0 0 6px ${signalStatus.crossColor}`,
                      }}
                    />
                    <span className="truncate">{signalStatus.crossLabel}</span>
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Flush 3-Column Benchmark Ledger (Zero Repetitive Mini Boxes) */}
          <div className="grid grid-cols-3 pt-1 divide-x divide-[var(--color-border-subtle)] font-mono-tech tabular-nums">
            <div className="pr-2 min-w-0">
              <div className="text-[10.5px] text-[var(--color-text-muted)] truncate">
                {t('kpiDeadlockRate')}
              </div>
              <div
                className="text-[13.5px] font-semibold mt-0.5"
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
            <div className="px-2.5 min-w-0">
              <div className="text-[10.5px] text-[var(--color-text-muted)] truncate">
                {t('kpiMeanRecovery')}
              </div>
              <div className="text-[13.5px] font-semibold text-[var(--color-text-primary)] mt-0.5">
                {displayedKpis.mean_recovery_sec.toFixed(2)}s
              </div>
            </div>
            <div className="pl-2.5 min-w-0">
              <div className="text-[10.5px] text-[var(--color-text-muted)] truncate">
                {t('kpiP95Wait')}
              </div>
              <div className="text-[13.5px] font-semibold text-[var(--color-text-primary)] mt-0.5">
                {displayedKpis.p95_wait_sec.toFixed(2)}s
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          04 // SHARED SENSING, POLICY & LAYERS (Flush Matrix & Hardware Toggles)
          ==================================================================== */}
      <section
        data-testid="panel-section-sensors"
        data-ai-highlighted={aiHighlightTargets.includes('signal') ? 'true' : undefined}
        className={`px-4 py-3.5 border-b border-[var(--color-border)] min-w-0 space-y-3.5 ${
          aiHighlightTargets.includes('signal') ? 'tad-ai-highlight' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="font-mono-tech text-[11px] font-semibold tracking-[0.12em] tad-champagne-text">
            04
          </span>
          <span className="font-mono-tech text-[11px] tracking-[0.1em] uppercase text-[var(--color-text-muted)]">
            {isEn ? '// CONTROL & LAYERS' : '// 協商策略與圖層'}
          </span>
        </div>

        {/* Flush 2x2 Policy Matrix (Zero Floating Rounded Boxes) */}
        <div className="space-y-1.5">
          <div className="text-[11.5px] font-medium text-[var(--color-text-secondary)]">
            {t('railPolicyHeading')}
          </div>
          <div className="surface-inset grid grid-cols-2 rounded-[4px] overflow-hidden border border-[var(--color-border)]">
            {POLICY_IDS.map((pid, idx) => {
              const active = policy === pid;
              const pLabel = POLICY_LABELS[locale][pid];
              const borderClasses = `${idx % 2 === 1 ? 'border-l border-[var(--color-border)]' : ''} ${
                idx >= 2 ? 'border-t border-[var(--color-border)]' : ''
              }`;
              return (
                <button
                  key={pid}
                  type="button"
                  data-testid={`policy-${pid}`}
                  title={pLabel.full}
                  onClick={() => onChangePolicy(pid)}
                  className={`relative px-2.5 py-2 text-left text-[12px] leading-tight transition-colors duration-150 cursor-pointer min-w-0 truncate ${borderClasses} ${
                    active
                      ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-semibold'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-[2.5px] bg-[var(--color-brand-orange)]"
                    />
                  )}
                  <span className="truncate block">{pLabel.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Calibrated Signal Detection & Misread Sliders */}
        <div data-testid="signal-controls-section" className="space-y-3">
          <div>
            <div className="flex items-center justify-between text-[12px] mb-1">
              <label htmlFor="sim-detect-rate" className="text-[var(--color-text-secondary)]">
                {t('signalDetectRate')}
              </label>
              <span
                className={`font-mono-tech text-[12px] tabular-nums transition-colors duration-150 ${
                  activeSlider === 'detect'
                    ? 'text-[var(--color-brand-orange)] font-semibold'
                    : 'text-[var(--color-text-primary)] font-medium'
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
            <div className="flex items-center justify-between text-[12px] mb-1">
              <label htmlFor="sim-misread-rate" className="text-[var(--color-text-secondary)]">
                {t('signalMisreadRate')}
              </label>
              <span
                className={`font-mono-tech text-[12px] tabular-nums transition-colors duration-150 ${
                  activeSlider === 'misread'
                    ? 'text-[var(--color-brand-orange)] font-semibold'
                    : 'text-[var(--color-text-primary)] font-medium'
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

          {/* Flush eHMI Override Switch */}
          <div className="flex items-center justify-between text-[12px] pt-0.5 gap-2">
            <span className="text-[var(--color-text-secondary)]">{t('signalEhmiOverride')}</span>
            <div className="surface-inset inline-flex items-center rounded-[4px] divide-x divide-[var(--color-border)] overflow-hidden">
              {(['auto', 'on', 'off'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  data-testid={`ehmi-override-${m}`}
                  aria-pressed={ehmiOverride === m}
                  onClick={() => onChangeEhmiOverride(m)}
                  className={`px-2.5 py-1 text-[11.5px] cursor-pointer transition-colors duration-150 ${
                    ehmiOverride === m
                      ? 'bg-[var(--color-surface-elevated)] text-[var(--status-warn)] font-semibold'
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

        {/* Flush Instrumentation Overlay Toggle Rows (Zero Repetitive Rounded Boxes) */}
        <div className="pt-1">
          <div className="text-[11.5px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {isEn ? '3D Overlays' : '3D 視覺圖層'}
          </div>
          <div className="border-y border-[var(--color-border)] divide-y divide-[var(--color-border-subtle)] text-[12px]">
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
                  className="w-full py-2 px-1 flex items-center justify-between cursor-pointer hover:bg-[var(--bg-subtle)] transition-colors duration-150"
                >
                  <span
                    className={`truncate ${
                      active
                        ? 'text-[var(--color-text-primary)] font-medium'
                        : 'text-[var(--color-text-secondary)]'
                    }`}
                  >
                    {label}
                  </span>
                  <span className="inline-flex items-center gap-2 font-mono-tech text-[10.5px] shrink-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        active
                          ? 'bg-[var(--color-brand-orange)]'
                          : 'bg-[var(--color-border-strong)]'
                      }`}
                    />
                    <span
                      className={
                        active
                          ? 'text-[var(--color-brand-orange)] font-semibold'
                          : 'text-[var(--color-text-muted)]'
                      }
                    >
                      {active ? 'ON' : 'OFF'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ====================================================================
          05 // SCENARIO CAPABILITY SLOT (Conditional — collapses cleanly if none)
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
          06 // QUICK ACTIONS & STRUCTURED EVENT LOG
          ==================================================================== */}
      <section
        data-testid="panel-section-actions"
        className="px-4 py-3.5 space-y-2.5 min-w-0 max-w-full"
      >
        <div className="flex items-center gap-2">
          <span className="font-mono-tech text-[11px] font-semibold tracking-[0.12em] tad-champagne-text">
            {capabilities.hasAnySpecialControls ? '06' : '05'}
          </span>
          <span className="font-mono-tech text-[11px] tracking-[0.1em] uppercase text-[var(--color-text-muted)]">
            {isEn ? '// ACTIONS & LOG' : '// 快捷操作與事件'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            data-testid="ask-ai-scenario-btn"
            onClick={onAskAiAboutScenario}
            className="w-full h-9 px-3 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] active:scale-[0.98] inline-flex items-center justify-center gap-2 text-[12.5px] font-semibold cursor-pointer transition-all duration-150"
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
            className="surface-inset w-full h-8 px-3 rounded-[4px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-gold-hairline)] active:scale-[0.98] inline-flex items-center justify-center gap-1.5 text-[12px] font-medium cursor-pointer transition-all duration-150"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
            <span>{isEn ? 'Reset Scenario Parameters' : '重設本題參數'}</span>
          </button>
        </div>

        {/* Collapsible Structured Event Log */}
        <div className="pt-1.5 border-t border-[var(--color-border-subtle)]">
          <button
            type="button"
            data-testid="toggle-event-log-btn"
            aria-expanded={eventsExpanded}
            onClick={() => setEventsExpanded((v) => !v)}
            className="w-full py-1.5 flex items-center justify-between text-[12px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer transition-colors"
          >
            <span>
              {t('railEventLogPrefix')}
              {events.length}
              {t('railEventLogSuffix')}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--color-gold)] transition-transform duration-150 ${
                eventsExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {eventsExpanded && (
            <div className="mt-1 space-y-1 text-[11.5px]">
              {events.length === 0 ? (
                <div className="text-[var(--color-text-muted)] text-[11.5px] py-1">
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
                        <span className="font-mono-tech text-[11px] tabular-nums tad-champagne-text font-semibold">
                          {ev.t.toFixed(1).padStart(4, '0')}s
                        </span>
                        <span className="text-[var(--color-text-muted)]">/</span>
                        <span className="font-mono-tech text-[11px] text-[var(--color-text-primary)]">
                          {ev.actor_id}
                        </span>
                        <span className="text-[var(--color-text-muted)]">/</span>
                        <span className="font-medium text-[11px]" style={{ color }}>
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
