import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { HeroShader } from './HeroShader';
import { ScenarioPreviewCanvas } from './ScenarioPreviewCanvas';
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
      className="tad-marble-canvas relative pt-24 pb-16 lg:pt-28 lg:pb-20 overflow-hidden border-b border-[var(--border-default)]"
    >
      {/* Transparent automotive vehicle-dynamics overlay directly over real Portoro / Calacatta marble slab */}
      <div className="absolute inset-0 z-[1] pointer-events-auto">
        <HeroShader theme={theme} />
      </div>

      {/* Gentle asymmetric readability wash behind left typography (leaves marble veining crisp on right) */}
      <div
        className="absolute inset-0 z-[2] pointer-events-none"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(ellipse 56% 74% at 20% 48%, rgba(27,27,28,0.88) 0%, rgba(27,27,28,0.52) 55%, rgba(27,27,28,0.08) 100%)'
              : 'radial-gradient(ellipse 56% 74% at 20% 48%, rgba(222,217,206,0.88) 0%, rgba(222,217,206,0.50) 55%, rgba(222,217,206,0.06) 100%)',
        }}
      />

      {/* Asymmetric 5 / 7 Swiss Automotive Editorial Split */}
      <div className="relative z-10 max-w-[1320px] w-full mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left 5 Columns: Crisp Editorial Positioning & Clear Next Step */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5 min-w-0"
          >
            <div className="inline-flex items-center gap-2.5 text-[12px] font-semibold tracking-[0.08em] text-[var(--gold-light)] mb-4">
              <span className="w-7 h-[1.5px] bg-[var(--gold-base)] shrink-0" />
              <span>
                {isEn
                  ? 'Taiwan Road Risk & Level 2 Physics Workbench'
                  : '台灣道路風險與 Level 2 物理模擬研究平台'}
              </span>
            </div>

            <h1 className="font-editorial-serif text-[clamp(2.45rem,3.6vw,3rem)] text-[var(--text-primary)] leading-[1.2]">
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

            <p className="mt-5 text-[15px] lg:text-[15.5px] text-[var(--text-secondary)] max-w-[40ch] leading-[1.8] font-normal">
              {isEn
                ? 'Built to 1:1 metric scale around the 2025 Model Y (4.79 × 1.92 m) and 40 real Taiwan road scenarios—turning traffic risks from abstract guidelines into observable, interactive physics.'
                : '以 2025 Model Y（4.79 × 1.92 m）與台灣真實道路比例打造的 40 情境 3D 物理模擬台，讓道路風險不再只是紙上知識，而是可觀察、可調參的互動體驗。'}
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                data-testid="hero-start-sim"
                onClick={onStartSimulator}
                className="inline-flex items-center gap-2 h-11 px-5 rounded-[8px] bg-[var(--accent-functional)] hover:bg-[var(--accent-functional-hover)] text-[var(--accent-ink)] text-[14px] font-semibold tracking-tight active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
              >
                <span>{isEn ? 'Start Simulation' : '開始模擬'}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                data-testid="hero-learn-more"
                onClick={onJumpAbout}
                className="inline-flex items-center gap-1.5 h-11 px-4 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] hover:border-[var(--border-strong)] active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
              >
                <span>{isEn ? 'About Platform' : '認識平台'}</span>
                <ArrowDownRight className="w-4 h-4 text-[var(--accent-metallic)] shrink-0" />
              </button>
            </div>

            {/* Restrained 3-Column Benchmark Anchor Row (Champagne Hairline Separators) */}
            <div
              className="mt-8 pt-6 grid grid-cols-3 gap-4 max-w-[440px]"
              style={{ borderTop: '1px solid var(--accent-metallic-hairline)' }}
            >
              <div>
                <div className="font-mono-tech text-[17px] font-semibold text-[var(--text-primary)] tabular-nums">
                  {totalScenarios}
                  <span className="text-[11px] font-normal text-[var(--text-muted)] ml-0.5">
                    {isEn ? ' scenes' : ' 種'}
                  </span>
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5">
                  {isEn ? 'Taiwan Scenarios' : '台灣真實情境'}
                </div>
              </div>
              <div
                className="pl-4"
                style={{ borderLeft: '1px solid var(--accent-metallic-hairline)' }}
              >
                <div className="font-mono-tech text-[17px] font-semibold text-[var(--text-primary)] tabular-nums">
                  4.79
                  <span className="text-[11px] font-normal text-[var(--text-muted)] ml-0.5">
                    m
                  </span>
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5">
                  {isEn ? 'Model Y 1:1 Scale' : 'Model Y 1:1 比例'}
                </div>
              </div>
              <div
                className="pl-4"
                style={{ borderLeft: '1px solid var(--accent-metallic-hairline)' }}
              >
                <div className="font-mono-tech text-[17px] font-semibold text-[var(--text-primary)] tabular-nums">
                  L2
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5">
                  {isEn ? 'Driver-Supervised' : '輔助駕駛邊界'}
                </div>
              </div>
            </div>
          </motion.div>

          {/* Right 7 Columns: Live 1:1 Interactive Road Geometry Viewport (Zero Pure-White Strips) */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7 min-w-0"
          >
            <div
              data-testid="hero-architecture-card"
              className="tad-marble-panel tad-specular-top rounded-2xl overflow-hidden transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[var(--border-strong)]"
            >
              {/* Layered Mineral Viewport Header (Obsidian #343940 / Limestone #E3E0D8 — zero pure white) */}
              <div
                data-testid="hero-preview-header"
                className="px-4 sm:px-5 py-3 bg-[var(--bg-surface-secondary)] border-b border-[var(--border-default)] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-[var(--accent-functional)] shrink-0" />
                  <span className="font-mono-tech text-[12px] font-semibold text-[var(--accent-functional)] shrink-0 tabular-nums">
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
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-functional)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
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
                <ScenarioPreviewCanvas
                  theme={theme}
                  scenario={activeScenario}
                  roadGeometry={activeGeometry}
                />
              </div>

              {/* Layered Mineral 4-Scenario Switcher Strip (TAD Orange Active Indicator, Zero Blue) */}
              <div
                role="tablist"
                data-testid="hero-preview-tabs"
                aria-label={t('heroLiveTabsAria')}
                className="grid grid-cols-2 sm:grid-cols-4 bg-[var(--bg-surface-secondary)] border-t border-[var(--border-default)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-default)]"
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
                      className={`relative px-3.5 py-2.5 text-left transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer min-w-0 ${
                        selected ? '' : 'hover:bg-[var(--bg-surface)]/70'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="hero-tab-indicator"
                          transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.9 }}
                          className="pointer-events-none absolute inset-0 bg-[var(--bg-surface-elevated)] border-t-2 border-t-[var(--accent-functional)]"
                        />
                      )}
                      <div
                        className={`relative z-10 font-mono-tech text-[11px] font-semibold tabular-nums ${
                          selected ? 'text-[var(--accent-functional)]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {tab.code}
                      </div>
                      <div
                        className={`relative z-10 text-[12px] mt-0.5 truncate ${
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
