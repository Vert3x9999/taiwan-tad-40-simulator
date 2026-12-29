import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { HeroShader } from './HeroShader';
import { ScenarioPreviewCanvas } from './ScenarioPreviewCanvas';
import { pickText, useT } from '../i18n/dict';
import type { RoadGeometriesMap, ScenarioMeta, ThemeMode } from '../types/tad';

interface HeroSectionProps {
  theme: ThemeMode;
  totalScenarios: number;
  scenarios: ScenarioMeta[];
  roadGeometries: RoadGeometriesMap;
  onJumpIndex: () => void;
  onJumpStage: () => void;
  onSelectScenario: (code: string) => void;
}

const FEATURED_TABS = [
  {
    code: 'S01',
    shortZh: '十字路口待轉',
    shortEn: '4-Way Turn Box',
    fallbackTitleZh: '標準台灣多燈大十字路口',
    fallbackTitleEn: 'Standard Taiwan 4-Way Junction',
  },
  {
    code: 'S15',
    shortZh: '國道出口回堵',
    shortEn: 'Freeway Spillback',
    fallbackTitleZh: '國道下交流道排隊回堵',
    fallbackTitleEn: 'Freeway Exit Queue Spillback',
  },
  {
    code: 'S31',
    shortZh: '傳統市集混流',
    shortEn: 'Market Mixed Flow',
    fallbackTitleZh: '傳統早市／觀光夜市混流',
    fallbackTitleEn: 'Morning / Night Market Flow',
  },
  {
    code: 'S40',
    shortZh: '極窄農路會車',
    shortEn: '3.05m Farm Road',
    fallbackTitleZh: '鄉間極窄農路對向會車',
    fallbackTitleEn: '3.05m Rural Farm Road Yield',
  },
] as const;

export function HeroSection({
  theme,
  totalScenarios,
  scenarios,
  roadGeometries,
  onJumpIndex,
  onJumpStage,
  onSelectScenario,
}: HeroSectionProps) {
  const { t, locale } = useT();
  const isEn = locale === 'en';
  const [previewCode, setPreviewCode] = useState<string>('S01');

  const activeTab =
    FEATURED_TABS.find((item) => item.code === previewCode) ?? FEATURED_TABS[0];

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.code === previewCode) ?? null,
    [scenarios, previewCode]
  );

  const activeGeometry = roadGeometries[previewCode] ?? null;

  const activeTitle = activeScenario
    ? pickText(locale, activeScenario.name_en, activeScenario.name, activeTab.fallbackTitleEn)
    : isEn
      ? activeTab.fallbackTitleEn
      : activeTab.fallbackTitleZh;

  const clearWidth = activeGeometry?.metadata?.clear_width_m;

  return (
    <section
      id="hero"
      className="relative min-h-[600px] lg:min-h-[min(760px,92dvh)] flex items-center pt-20 pb-12 lg:pt-24 lg:pb-14 overflow-hidden border-b border-[var(--border-hairline)]"
    >
      {/* Subtle topographic contour backdrop */}
      <div className="absolute inset-0 z-0 pointer-events-auto">
        <HeroShader theme={theme} />
      </div>

      {/* Calm readability wash behind the editorial headline */}
      <div
        className="absolute inset-0 z-[1] pointer-events-none"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(ellipse 70% 75% at 24% 50%, rgba(18,21,27,0.95) 0%, rgba(18,21,27,0.68) 56%, rgba(18,21,27,0.18) 100%)'
              : 'radial-gradient(ellipse 70% 75% at 24% 50%, rgba(236,238,242,0.96) 0%, rgba(236,238,242,0.72) 56%, rgba(236,238,242,0.20) 100%)',
        }}
      />

      {/* Asymmetric 5 / 7 Editorial Split: Left Story + Right Live 1:1 Road Canvas */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left 5 Columns: Crisp Editorial Typography + Singular Primary CTA */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5 min-w-0"
          >
            <p className="text-[12.5px] font-semibold tracking-[0.02em] text-[var(--accent)] mb-4">
              {t('heroBadgeMinimal')}
            </p>

            <h1 className="font-display font-bold text-[clamp(2.2rem,3.8vw,3.35rem)] text-[var(--text-primary)] tracking-[-0.03em] leading-[1.16]">
              {t('heroTitleLine1Prefix')}
              <br />
              {t('heroTitleLine2')}
            </h1>

            <p className="mt-5 text-[15px] lg:text-[16px] text-[var(--text-secondary)] max-w-[38ch] leading-[1.75] font-normal">
              {t('heroBodyConcise')}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={onJumpStage}
                className="inline-flex items-center gap-2 h-11 px-5 rounded-[8px] bg-[var(--accent)] text-[#F7F8FA] text-[14px] font-semibold tracking-tight hover:brightness-110 active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
              >
                <span>{t('heroPrimaryCta')}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onJumpIndex}
                className="inline-flex items-center gap-1.5 h-11 text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer tabular-nums"
              >
                <span>
                  {t('heroSecondaryCtaPrefix')}
                  {totalScenarios}
                  {t('heroSecondaryCtaSuffix')}
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>

            <p className="mt-8 pt-6 border-t border-[var(--border-hairline)] text-[12.5px] text-[var(--text-secondary)] leading-relaxed max-w-[40ch] tabular-nums">
              {t('heroFootnoteClean')}
            </p>
          </motion.div>

          {/* Right 7 Columns: Live 1:1 Interactive Road Geometry Viewport */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7 min-w-0"
          >
            <div
              data-testid="hero-architecture-card"
              style={{ boxShadow: 'var(--shadow-panel)' }}
              className="rounded-2xl border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface-solid)] overflow-hidden transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            >
              {/* Slim Viewport Header */}
              <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />
                  <span className="font-mono-tech text-[12px] font-semibold text-[var(--accent)] shrink-0 tabular-nums">
                    {previewCode}
                  </span>
                  <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                    {activeTitle}
                  </span>
                  {typeof clearWidth === 'number' && (
                    <span className="hidden sm:inline font-mono-tech text-[11.5px] text-[var(--text-secondary)] shrink-0 tabular-nums">
                      · {clearWidth.toFixed(2)}
                      <span className="text-[var(--text-muted)] ml-0.5 font-normal">m</span>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onSelectScenario(previewCode)}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{t('heroLiveLaunch')}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>

              {/* Real Live 1:1 Animated Shapely Road Geometry Canvas */}
              <div
                onClick={() => onSelectScenario(previewCode)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectScenario(previewCode);
                  }
                }}
                aria-label={`${previewCode} ${activeTitle}`}
                className="relative h-[268px] sm:h-[328px] lg:h-[364px] w-full cursor-pointer group"
              >
                <ScenarioPreviewCanvas
                  theme={theme}
                  scenario={activeScenario}
                  roadGeometry={activeGeometry}
                />
              </div>

              {/* Interactive 4-Scenario Live Switcher Strip */}
              <div
                role="tablist"
                aria-label={t('heroLiveTabsAria')}
                className="grid grid-cols-2 sm:grid-cols-4 border-t border-[var(--border-hairline)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]"
              >
                {FEATURED_TABS.map((tab) => {
                  const selected = tab.code === previewCode;
                  return (
                    <button
                      key={tab.code}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setPreviewCode(tab.code)}
                      className={`relative px-3.5 py-3 text-left transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer min-w-0 ${
                        selected ? '' : 'hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="hero-tab-indicator"
                          transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.9 }}
                          className="pointer-events-none absolute inset-0 bg-[var(--accent-soft)] border-t-2 border-t-[var(--accent)]"
                        />
                      )}
                      <div
                        className={`relative z-10 font-mono-tech text-[11px] font-semibold tabular-nums ${
                          selected ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {tab.code}
                      </div>
                      <div
                        className={`relative z-10 text-[12.5px] mt-0.5 truncate ${
                          selected
                            ? 'text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-secondary)] font-medium'
                        }`}
                      >
                        {isEn ? tab.shortEn : tab.shortZh}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
