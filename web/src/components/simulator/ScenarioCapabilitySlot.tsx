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
 * 05 // SCENARIO MATRIX — Conditional Data-Driven Capability Slot (Atelier Flush Switches).
 * Collapses cleanly to `null` when the scenario has no special parameter axes.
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
      className={`px-4 py-3.5 border-b border-[var(--color-border)] space-y-3 min-w-0 max-w-full ${
        aiHighlighted ? 'tad-ai-highlight' : ''
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="font-mono-tech text-[11px] font-semibold tracking-[0.12em] tad-champagne-text">
          05
        </span>
        <span className="font-mono-tech text-[11px] tracking-[0.1em] uppercase text-[var(--color-text-muted)]">
          {isEn ? '// SCENARIO MATRIX' : '// 本題專屬參數'}
        </span>
      </div>

      {/* Market / Procession Time-of-Day Period */}
      {capabilities.hasMarketPeriod && (
        <div data-testid="rail-market-period-toggle" data-cap-axis="market_period" className="min-w-0">
          <div className="text-[11.5px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('marketPeriodLabel')}
          </div>
          <div className="surface-inset grid grid-cols-2 divide-x divide-[var(--color-border)] rounded-[4px] overflow-hidden text-[12px] min-w-0">
            <button
              type="button"
              data-testid="rail-market-morning"
              aria-pressed={marketPeriod === 'morning'}
              onClick={() => onSelectMarketPeriod('morning')}
              className={`relative px-2 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                marketPeriod === 'morning'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {marketPeriod === 'morning' && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
              {t('marketPeriodMorning')}
            </button>
            <button
              type="button"
              data-testid="rail-market-night"
              aria-pressed={marketPeriod === 'night'}
              onClick={() => onSelectMarketPeriod('night')}
              className={`relative px-2 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                marketPeriod === 'night'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {marketPeriod === 'night' && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
              {t('marketPeriodNight')}
            </button>
          </div>
        </div>
      )}

      {/* 3-Level Crash Severity */}
      {capabilities.hasCrashSeverity && (
        <div data-testid="s25-severity-toggle" data-cap-axis="crash_severity" className="min-w-0">
          <div className="text-[11.5px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('crashSeverityLabel')}
          </div>
          <div className="surface-inset rounded-[4px] overflow-hidden divide-y divide-[var(--color-border)] text-[12px] min-w-0">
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
                  className={`relative w-full px-3 py-2 text-left leading-snug cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                    active
                      ? 'bg-[var(--color-surface-elevated)] font-semibold'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute inset-y-0 left-0 w-[2.5px]"
                      style={{ backgroundColor: accent }}
                    />
                  )}
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Traffic & Parking Density */}
      {capabilities.hasDensityMode && (
        <div data-testid="s39-density-toggle" data-cap-axis="density" className="min-w-0">
          <div className="text-[11.5px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('densityModeLabel')}
          </div>
          <div className="surface-inset grid grid-cols-2 divide-x divide-[var(--color-border)] rounded-[4px] overflow-hidden text-[12px] min-w-0">
            <button
              type="button"
              data-testid="density-low"
              aria-pressed={parkingDensity === 'low'}
              onClick={() => onSelectParkingDensity('low')}
              className={`relative px-2 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                parkingDensity === 'low'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {parkingDensity === 'low' && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
              {t('densityLow')}
            </button>
            <button
              type="button"
              data-testid="density-high"
              aria-pressed={parkingDensity === 'high'}
              onClick={() => onSelectParkingDensity('high')}
              className={`relative px-2 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                parkingDensity === 'high'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {parkingDensity === 'high' && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
              {t('densityHigh')}
            </button>
          </div>
        </div>
      )}

      {/* Opponent Attitude */}
      {capabilities.hasOpponentMode && (
        <div data-testid="rail-opponent-toggle" data-cap-axis="opponent" className="min-w-0">
          <div className="text-[11.5px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('opponentModeLabel')}
          </div>
          <div className="surface-inset grid grid-cols-2 divide-x divide-[var(--color-border)] rounded-[4px] overflow-hidden text-[12px] min-w-0">
            <button
              type="button"
              data-testid="rail-opponent-yielding"
              aria-pressed={opponentMode === 'yielding'}
              onClick={() => onSelectOpponentMode('yielding')}
              className={`relative px-2 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                opponentMode === 'yielding'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {opponentMode === 'yielding' && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
              {t('opponentYieldingFull')}
            </button>
            <button
              type="button"
              data-testid="rail-opponent-non_yielding"
              aria-pressed={opponentMode === 'non_yielding'}
              onClick={() => onSelectOpponentMode('non_yielding')}
              className={`relative px-2 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                opponentMode === 'non_yielding'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--status-warn)] font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {opponentMode === 'non_yielding' && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--status-warn)]" />
              )}
              {t('opponentNonYieldingFull')}
            </button>
          </div>
        </div>
      )}

      {/* Workzone & Obstruction Scale */}
      {capabilities.hasWorkzoneScale && (
        <div data-testid="workzone-scale-toggle" data-cap-axis="workzone" className="min-w-0">
          <div className="text-[11.5px] font-medium text-[var(--color-text-secondary)] mb-1.5">
            {t('workzoneScaleLabel')}
          </div>
          <div className="surface-inset grid grid-cols-2 divide-x divide-[var(--color-border)] rounded-[4px] overflow-hidden text-[12px] min-w-0">
            <button
              type="button"
              data-testid="workzone-single_side"
              aria-pressed={workzoneScale === 'single_side'}
              onClick={() => onSelectWorkzoneScale('single_side')}
              className={`relative px-2 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                workzoneScale === 'single_side'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {workzoneScale === 'single_side' && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
              {t('workzoneSingleSide')}
            </button>
            <button
              type="button"
              data-testid="workzone-severe_block"
              aria-pressed={workzoneScale === 'severe_block'}
              onClick={() => onSelectWorkzoneScale('severe_block')}
              className={`relative px-2 py-2 text-center leading-tight cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                workzoneScale === 'severe_block'
                  ? 'bg-[var(--color-surface-elevated)] text-[var(--status-danger)] font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {workzoneScale === 'severe_block' && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--status-danger)]" />
              )}
              {t('workzoneSevereBlock')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
