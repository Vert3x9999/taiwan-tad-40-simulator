import { useT } from '../../i18n/dict';
import type {
  CrashSeverityMode,
  MarketPeriod,
  OpponentMode,
  ParkingDensityMode,
  ScenarioCapabilities,
  WorkzoneScaleMode,
} from '../../types/tad';

export interface ScenarioCapabilitySlotProps {
  capabilities: ScenarioCapabilities;
  marketPeriod: MarketPeriod;
  crashSeverity: CrashSeverityMode;
  parkingDensity: ParkingDensityMode;
  opponentMode: OpponentMode;
  workzoneScale: WorkzoneScaleMode;
  aiHighlighted?: boolean;
  onSelectMarketPeriod: (next: MarketPeriod) => void;
  onSelectCrashSeverity: (next: CrashSeverityMode) => void;
  onSelectParkingDensity: (next: ParkingDensityMode) => void;
  onSelectOpponentMode: (next: OpponentMode) => void;
  onSelectWorkzoneScale: (next: WorkzoneScaleMode) => void;
}

/**
 * Section E — Conditional Data-Driven Capability Slot.
 * Driven purely by `ScenarioCapabilities` (zero `if (code === 'Sxx')` hacks).
 * Collapses cleanly to `null` when the scenario has no special axes so Sections A–D
 * maintain identical coordinates across all 40 scenarios.
 */
export function ScenarioCapabilitySlot({
  capabilities,
  marketPeriod,
  crashSeverity,
  parkingDensity,
  opponentMode,
  workzoneScale,
  aiHighlighted = false,
  onSelectMarketPeriod,
  onSelectCrashSeverity,
  onSelectParkingDensity,
  onSelectOpponentMode,
  onSelectWorkzoneScale,
}: ScenarioCapabilitySlotProps) {
  const { t, locale } = useT();
  const isEn = locale === 'en';

  if (!capabilities.hasAnySpecialControls) {
    return null;
  }

  return (
    <section
      data-testid="scenario-capability-slot"
      data-ai-highlighted={aiHighlighted ? 'true' : undefined}
      className={`px-4 py-3.5 border-b border-[var(--color-border-subtle)] space-y-3 min-w-0 max-w-full ${
        aiHighlighted ? 'tad-ai-highlight' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-tech text-[10.5px] tracking-[0.12em] uppercase text-[var(--color-gold)]">
          {isEn ? 'E · SCENARIO CONTROLS' : 'E · 本題專屬參數'}
        </span>
      </div>

      {/* Market / Procession Time-of-Day Period */}
      {capabilities.hasMarketPeriod && (
        <div data-testid="rail-market-period-toggle" className="min-w-0">
          <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('marketPeriodLabel')}
          </div>
          <div className="surface-inset grid grid-cols-2 gap-0.5 p-0.5 rounded-[8px] text-[11px] min-w-0">
            <button
              type="button"
              data-testid="rail-market-morning"
              aria-pressed={marketPeriod === 'morning'}
              onClick={() => onSelectMarketPeriod('morning')}
              className={`px-2 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                marketPeriod === 'morning'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('marketPeriodMorning')}
            </button>
            <button
              type="button"
              data-testid="rail-market-night"
              aria-pressed={marketPeriod === 'night'}
              onClick={() => onSelectMarketPeriod('night')}
              className={`px-2 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                marketPeriod === 'night'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('marketPeriodNight')}
            </button>
          </div>
        </div>
      )}

      {/* 3-Level Crash Severity */}
      {capabilities.hasCrashSeverity && (
        <div data-testid="s25-severity-toggle" className="min-w-0">
          <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('crashSeverityLabel')}
          </div>
          <div className="flex flex-col gap-1 text-[11.5px] min-w-0">
            {(
              [
                ['minor', t('crashMinor'), 'var(--color-brand-orange)'],
                ['moderate', t('crashModerate'), 'var(--status-warn)'],
                ['severe', t('crashSevere'), 'var(--status-danger)'],
              ] as const
            ).map(([sevKey, label, accent]) => {
              const active = crashSeverity === sevKey;
              return (
                <button
                  key={sevKey}
                  type="button"
                  data-testid={`severity-${sevKey}`}
                  aria-pressed={active}
                  onClick={() => onSelectCrashSeverity(sevKey)}
                  style={active ? { color: accent } : undefined}
                  className={`w-full px-2.5 py-1.5 rounded-[8px] text-left leading-snug cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                    active
                      ? 'surface-inset font-semibold'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {active ? '● ' : '○ '}
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Traffic & Parking Density */}
      {capabilities.hasDensityMode && (
        <div data-testid="s39-density-toggle" className="min-w-0">
          <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('densityModeLabel')}
          </div>
          <div className="surface-inset grid grid-cols-2 gap-0.5 p-0.5 rounded-[8px] text-[11px] min-w-0">
            <button
              type="button"
              data-testid="density-low"
              aria-pressed={parkingDensity === 'low'}
              onClick={() => onSelectParkingDensity('low')}
              className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                parkingDensity === 'low'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('densityLow')}
            </button>
            <button
              type="button"
              data-testid="density-high"
              aria-pressed={parkingDensity === 'high'}
              onClick={() => onSelectParkingDensity('high')}
              className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                parkingDensity === 'high'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('densityHigh')}
            </button>
          </div>
        </div>
      )}

      {/* Opponent Attitude */}
      {capabilities.hasOpponentMode && (
        <div data-testid="rail-opponent-toggle" className="min-w-0">
          <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('opponentModeLabel')}
          </div>
          <div className="surface-inset grid grid-cols-2 gap-0.5 p-0.5 rounded-[8px] text-[11px] min-w-0">
            <button
              type="button"
              data-testid="rail-opponent-yielding"
              aria-pressed={opponentMode === 'yielding'}
              onClick={() => onSelectOpponentMode('yielding')}
              className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                opponentMode === 'yielding'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('opponentYieldingFull')}
            </button>
            <button
              type="button"
              data-testid="rail-opponent-non_yielding"
              aria-pressed={opponentMode === 'non_yielding'}
              onClick={() => onSelectOpponentMode('non_yielding')}
              className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                opponentMode === 'non_yielding'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--status-warn)] font-semibold border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('opponentNonYieldingFull')}
            </button>
          </div>
        </div>
      )}

      {/* Workzone & Obstruction Scale */}
      {capabilities.hasWorkzoneScale && (
        <div data-testid="workzone-scale-toggle" className="min-w-0">
          <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('workzoneScaleLabel')}
          </div>
          <div className="surface-inset grid grid-cols-2 gap-0.5 p-0.5 rounded-[8px] text-[11px] min-w-0">
            <button
              type="button"
              data-testid="workzone-single_side"
              aria-pressed={workzoneScale === 'single_side'}
              onClick={() => onSelectWorkzoneScale('single_side')}
              className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                workzoneScale === 'single_side'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('workzoneSingleSide')}
            </button>
            <button
              type="button"
              data-testid="workzone-severe_block"
              aria-pressed={workzoneScale === 'severe_block'}
              onClick={() => onSelectWorkzoneScale('severe_block')}
              className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                workzoneScale === 'severe_block'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--status-danger)] font-semibold border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('workzoneSevereBlock')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
