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
 * Conditional Scenario-Specific Controls — Tesla-Minimalist Underline & Detent Controls.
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
      className={`px-5 py-4 border-b border-[var(--color-border)] space-y-4 min-w-0 max-w-full ${
        aiHighlighted ? 'tad-ai-highlight' : ''
      }`}
    >
      <div className="text-[12px] font-medium text-[var(--color-text-primary)]">
        {isEn ? 'Scenario Parameters' : '本題專屬參數'}
      </div>

      {/* Market / Procession Time-of-Day Period */}
      {capabilities.hasMarketPeriod && (
        <div data-testid="rail-market-period-toggle" data-cap-axis="market_period" className="min-w-0">
          <div className="text-[11.5px] text-[var(--color-text-muted)] mb-1.5">
            {t('marketPeriodLabel')}
          </div>
          <div className="grid grid-cols-2 border-b border-[var(--color-border)] text-[12px] min-w-0">
            <button
              type="button"
              data-testid="rail-market-morning"
              aria-pressed={marketPeriod === 'morning'}
              onClick={() => onSelectMarketPeriod('morning')}
              className={`relative pb-2 pt-1 text-center cursor-pointer transition-colors min-w-0 break-words ${
                marketPeriod === 'morning'
                  ? 'text-[var(--color-text-primary)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('marketPeriodMorning')}
              {marketPeriod === 'morning' && (
                <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
            </button>
            <button
              type="button"
              data-testid="rail-market-night"
              aria-pressed={marketPeriod === 'night'}
              onClick={() => onSelectMarketPeriod('night')}
              className={`relative pb-2 pt-1 text-center cursor-pointer transition-colors min-w-0 break-words ${
                marketPeriod === 'night'
                  ? 'text-[var(--color-text-primary)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('marketPeriodNight')}
              {marketPeriod === 'night' && (
                <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* 3-Level Crash Severity */}
      {capabilities.hasCrashSeverity && (
        <div data-testid="s25-severity-toggle" data-cap-axis="crash_severity" className="min-w-0">
          <div className="text-[11.5px] text-[var(--color-text-muted)] mb-1.5">
            {t('crashSeverityLabel')}
          </div>
          <div className="space-y-1 text-[12px] min-w-0">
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
                  className={`relative w-full px-3 py-2 rounded-[4px] text-left leading-snug cursor-pointer transition-colors min-w-0 break-words ${
                    active
                      ? 'bg-[var(--color-surface-elevated)] font-medium'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute inset-y-1.5 left-0 w-[2px]"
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
          <div className="text-[11.5px] text-[var(--color-text-muted)] mb-1.5">
            {t('densityModeLabel')}
          </div>
          <div className="grid grid-cols-2 border-b border-[var(--color-border)] text-[12px] min-w-0">
            <button
              type="button"
              data-testid="density-low"
              aria-pressed={parkingDensity === 'low'}
              onClick={() => onSelectParkingDensity('low')}
              className={`relative pb-2 pt-1 text-center cursor-pointer transition-colors min-w-0 break-words ${
                parkingDensity === 'low'
                  ? 'text-[var(--color-text-primary)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('densityLow')}
              {parkingDensity === 'low' && (
                <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
            </button>
            <button
              type="button"
              data-testid="density-high"
              aria-pressed={parkingDensity === 'high'}
              onClick={() => onSelectParkingDensity('high')}
              className={`relative pb-2 pt-1 text-center cursor-pointer transition-colors min-w-0 break-words ${
                parkingDensity === 'high'
                  ? 'text-[var(--color-text-primary)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('densityHigh')}
              {parkingDensity === 'high' && (
                <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Opponent Attitude */}
      {capabilities.hasOpponentMode && (
        <div data-testid="rail-opponent-toggle" data-cap-axis="opponent" className="min-w-0">
          <div className="text-[11.5px] text-[var(--color-text-muted)] mb-1.5">
            {t('opponentModeLabel')}
          </div>
          <div className="grid grid-cols-2 border-b border-[var(--color-border)] text-[12px] min-w-0">
            <button
              type="button"
              data-testid="rail-opponent-yielding"
              aria-pressed={opponentMode === 'yielding'}
              onClick={() => onSelectOpponentMode('yielding')}
              className={`relative pb-2 pt-1 text-center cursor-pointer transition-colors min-w-0 break-words ${
                opponentMode === 'yielding'
                  ? 'text-[var(--color-text-primary)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('opponentYieldingFull')}
              {opponentMode === 'yielding' && (
                <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
            </button>
            <button
              type="button"
              data-testid="rail-opponent-non_yielding"
              aria-pressed={opponentMode === 'non_yielding'}
              onClick={() => onSelectOpponentMode('non_yielding')}
              className={`relative pb-2 pt-1 text-center cursor-pointer transition-colors min-w-0 break-words ${
                opponentMode === 'non_yielding'
                  ? 'text-[var(--status-warn)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('opponentNonYieldingFull')}
              {opponentMode === 'non_yielding' && (
                <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--status-warn)]" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Workzone & Obstruction Scale */}
      {capabilities.hasWorkzoneScale && (
        <div data-testid="workzone-scale-toggle" data-cap-axis="workzone" className="min-w-0">
          <div className="text-[11.5px] text-[var(--color-text-muted)] mb-1.5">
            {t('workzoneScaleLabel')}
          </div>
          <div className="grid grid-cols-2 border-b border-[var(--color-border)] text-[12px] min-w-0">
            <button
              type="button"
              data-testid="workzone-single_side"
              aria-pressed={workzoneScale === 'single_side'}
              onClick={() => onSelectWorkzoneScale('single_side')}
              className={`relative pb-2 pt-1 text-center cursor-pointer transition-colors min-w-0 break-words ${
                workzoneScale === 'single_side'
                  ? 'text-[var(--color-text-primary)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('workzoneSingleSide')}
              {workzoneScale === 'single_side' && (
                <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--color-brand-orange)]" />
              )}
            </button>
            <button
              type="button"
              data-testid="workzone-severe_block"
              aria-pressed={workzoneScale === 'severe_block'}
              onClick={() => onSelectWorkzoneScale('severe_block')}
              className={`relative pb-2 pt-1 text-center cursor-pointer transition-colors min-w-0 break-words ${
                workzoneScale === 'severe_block'
                  ? 'text-[var(--status-danger)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('workzoneSevereBlock')}
              {workzoneScale === 'severe_block' && (
                <span className="absolute bottom-[-1px] inset-x-1 h-[2px] bg-[var(--status-danger)]" />
              )}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
