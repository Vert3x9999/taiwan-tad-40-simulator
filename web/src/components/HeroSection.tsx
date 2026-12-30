import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { HeroShader } from './HeroShader';
import { ScenarioPreviewCanvas } from './ScenarioPreviewCanvas';
import { TadBrandMark } from './TadBrandMark';
import { pickText, useT } from '../i18n/dict';
import type { RoadGeometriesMap, ScenarioMeta, ThemeMode } from '../types/tad';

interface HeroSectionProps {
  theme: ThemeMode;
  totalScenarios: number;
  scenarios: ScenarioMeta[];
  roadGeometries: RoadGeometriesMap;
  onJumpAbout: () => void;
  onStartSimulator: () => void;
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
  onJumpAbout,
  onStartSimulator,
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
      className="tad-marble-canvas relative pt-24 pb-16 lg:pt-28 lg:pb-20 overflow-hidden border-b border-[var(--color-border)]"
    >
      {/* Subtle automotive road-dynamics geometry overlay (no full-bleed marble wallpaper) */}
      <div className="absolute inset-0 z-[1] pointer-events-auto opacity-85">
        <HeroShader theme={theme} />
      </div>

      {/* Controlled asymmetric matte stone veil keeping left editorial typography ultra-legible */}
      <div
        className="absolute inset-0 z-[2] pointer-events-none"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(ellipse 58% 78% at 22% 48%, rgba(20,21,23,0.92) 0%, rgba(20,21,23,0.62) 55%, rgba(20,21,23,0.14) 100%)'
              : 'radial-gradient(ellipse 58% 78% at 22% 48%, rgba(234,230,223,0.94) 0%, rgba(234,230,223,0.62) 55%, rgba(234,230,223,0.12) 100%)',
        }}
      />

      {/* Asymmetric 5 / 7 Automotive Engineering Atelier Split */}
      <div className="relative z-10 max-w-[1320px] w-full mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left 5 Columns: Architectural Editorial Hierarchy */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5 min-w-0"
          >
            <div className="mb-5">
              <TadBrandMark
                variant="editorial"
                subtitle={
                  isEn
                    ? 'SCENARIO 01—40 · TAIWAN ROAD PHYSICS ATELIER'
                    : 'SCENARIO 01—40 · 台灣道路工程物理研究台'
                }
              />
            </div>

            <h1 className="font-editorial-serif font-bold text-[clamp(2.4rem,3.6vw,3.05rem)] text-[var(--color-text-primary)] leading-[1.22] tracking-[-0.015em]">
              {isEn ? (
                <>
                  See Taiwan road risks.
                  <br />
                  Understand Level 2 limits.
                </>
              ) : (
                <>
                  看見台灣路況，
                  <br />
                  理解輔助駕駛邊界。
                </>
              )}
            </h1>

            <p className="mt-5 text-[15px] lg:text-[15.5px] text-[var(--color-text-secondary)] max-w-[40ch] leading-[1.82] font-normal">
              {isEn
                ? 'Built to 1:1 metric scale around the 2025 Model Y (4.79 × 1.92 m) and 40 real Taiwan road scenarios—turning traffic risks from abstract guidelines into observable, interactive physics.'
                : '以 2025 Model Y（4.79 × 1.92 m）與台灣真實道路尺度打造的 40 情境 3D 物理模擬台，讓道路風險不再只是紙上規範，而是可量測、可調參的工程實證。'}
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="hero-start-sim"
                onClick={onStartSimulator}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[14px] font-semibold tracking-[0.01em] active:scale-[0.98] transition-all duration-150 cursor-pointer"
              >
                <span>{isEn ? 'Start Simulation' : '開始模擬'}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                data-testid="hero-learn-more"
                onClick={onJumpAbout}
                className="inline-flex items-center gap-2 h-11 px-5 rounded-[4px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[14px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-surface-elevated)] hover:border-[var(--color-gold-hairline)] active:scale-[0.98] transition-all duration-150 cursor-pointer"
              >
                <span>{isEn ? 'About Platform' : '認識平台'}</span>
                <ArrowDownRight className="w-4 h-4 text-[var(--color-gold)] shrink-0" />
              </button>
            </div>

            {/* Calibrated Engineering Benchmark Ledger (Brushed Champagne Hairlines + Scale Ticks) */}
            <div className="mt-9 max-w-[448px]">
              <div className="tad-gold-divider w-full" />
              <div className="tad-scale-ticks h-2 w-full opacity-75" />
              <div className="pt-4 grid grid-cols-3 gap-4">
                <div>
                  <div className="font-mono-tech text-[20px] font-semibold text-[var(--color-text-primary)] tabular-nums leading-none">
                    {totalScenarios}
                    <span className="text-[11px] font-normal text-[var(--color-gold)] ml-1">
                      {isEn ? 'SC' : '種'}
                    </span>
                  </div>
                  <div className="text-[12px] text-[var(--color-text-secondary)] mt-1.5 font-medium">
                    {isEn ? 'Taiwan Scenarios' : '台灣真實情境'}
                  </div>
                </div>
                <div className="pl-4 border-l border-[var(--color-border)]">
                  <div className="font-mono-tech text-[20px] font-semibold text-[var(--color-text-primary)] tabular-nums leading-none">
                    4.79
                    <span className="text-[11px] font-normal text-[var(--color-gold)] ml-0.5">
                      m
                    </span>
                  </div>
                  <div className="text-[12px] text-[var(--color-text-secondary)] mt-1.5 font-medium">
                    {isEn ? 'Model Y 1:1 Scale' : 'Model Y 1:1 比例'}
                  </div>
                </div>
                <div className="pl-4 border-l border-[var(--color-border)]">
                  <div className="font-mono-tech text-[20px] font-semibold tad-champagne-text tabular-nums leading-none">
                    L2
                  </div>
                  <div className="text-[12px] text-[var(--color-text-secondary)] mt-1.5 font-medium">
                    {isEn ? 'Driver-Supervised' : '輔助駕駛邊界'}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>

          {/* Right 7 Columns: Framed Engineering Plan Plate (Sharp Architectural Geometry) */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7 min-w-0"
          >
            <div
              data-testid="hero-architecture-card"
              className="surface-matte-stone tad-specular-top rounded-[4px] overflow-hidden transition-colors duration-200 hover:border-[var(--color-border-strong)]"
            >
              {/* Localized Stone-Accent Engineering Plate Header */}
              <div
                data-testid="hero-preview-header"
                className="tad-stone-plate border-x-0 border-t-0 px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono-tech text-[10px] tracking-[0.14em] uppercase text-[var(--color-text-muted)] shrink-0 hidden sm:inline">
                    PLATE
                  </span>
                  <span className="font-mono-tech text-[13px] font-semibold tad-champagne-text shrink-0 tabular-nums">
                    {previewCode}
                  </span>
                  <span className="h-3.5 w-px bg-[var(--color-border)] shrink-0" />
                  <span className="text-[13.5px] font-semibold text-[var(--color-text-primary)] truncate">
                    {activeTitle}
                  </span>
                  {typeof clearWidth === 'number' && (
                    <span className="hidden sm:inline font-mono-tech text-[11.5px] text-[var(--color-text-secondary)] shrink-0 tabular-nums">
                      · {clearWidth.toFixed(2)}m
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onSelectScenario(previewCode)}
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-brand-orange)] hover:text-[var(--color-brand-orange-hover)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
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
                className="relative h-[250px] sm:h-[310px] lg:h-[340px] w-full cursor-pointer group"
              >
                {/* Architectural corner registration reticles */}
                <span aria-hidden="true" className="pointer-events-none absolute top-2.5 left-2.5 z-10 w-2.5 h-2.5 border-t border-l border-[var(--color-gold-hairline)]" />
                <span aria-hidden="true" className="pointer-events-none absolute top-2.5 right-2.5 z-10 w-2.5 h-2.5 border-t border-r border-[var(--color-gold-hairline)]" />
                <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 w-2.5 h-2.5 border-b border-l border-[var(--color-gold-hairline)]" />
                <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 right-2.5 z-10 w-2.5 h-2.5 border-b border-r border-[var(--color-gold-hairline)]" />

                <ScenarioPreviewCanvas
                  theme={theme}
                  scenario={activeScenario}
                  roadGeometry={activeGeometry}
                />
              </div>

              {/* Flush Architectural 4-Scenario Specimen Selector Rail */}
              <div
                role="tablist"
                data-testid="hero-preview-tabs"
                aria-label={t('heroLiveTabsAria')}
                className="grid grid-cols-2 sm:grid-cols-4 bg-[var(--color-surface-inset)] border-t border-[var(--color-border)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--color-border)]"
              >
                {FEATURED_TABS.map((tab) => {
                  const selected = tab.code === previewCode;
                  return (
                    <button
                      key={tab.code}
                      type="button"
                      role="tab"
                      data-testid={`hero-tab-${tab.code}`}
                      aria-selected={selected}
                      onClick={() => setPreviewCode(tab.code)}
                      className={`relative px-3.5 py-2.5 text-left transition-colors duration-150 cursor-pointer min-w-0 ${
                        selected ? '' : 'hover:bg-[var(--color-surface)]/70'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="hero-tab-indicator"
                          transition={{ type: 'spring', stiffness: 400, damping: 34, mass: 0.85 }}
                          className="pointer-events-none absolute inset-0 bg-[var(--color-surface-elevated)]"
                        >
                          <span
                            className="absolute top-0 inset-x-0 h-[2px]"
                            style={{
                              background:
                                'linear-gradient(90deg, var(--color-bronze), var(--color-gold-highlight), var(--color-brand-orange))',
                            }}
                          />
                        </motion.span>
                      )}
                      <div
                        className={`relative z-10 font-mono-tech text-[11px] font-semibold tabular-nums tracking-[0.06em] ${
                          selected ? 'tad-champagne-text' : 'text-[var(--color-text-muted)]'
                        }`}
                      >
                        {tab.code}
                      </div>
                      <div
                        className={`relative z-10 text-[12.5px] mt-0.5 truncate ${
                          selected
                            ? 'text-[var(--color-text-primary)] font-semibold'
                            : 'text-[var(--color-text-secondary)] font-normal'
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
