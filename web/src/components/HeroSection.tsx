import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { SCENARIO_3D_STILLS } from '../data/scenarioVisuals';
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

const HERO_SCENES = [
  {
    code: 'S01',
    shortZh: '標準十字路口',
    shortEn: '4-Way Junction',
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
    code: 'S30',
    shortZh: '救護車避讓',
    shortEn: 'Emergency Yield',
    fallbackTitleZh: '救護車鳴笛接近合法讓道',
    fallbackTitleEn: 'Emergency Vehicle Lawful Yield',
  },
  {
    code: 'S31',
    shortZh: '傳統市集混流',
    shortEn: 'Market Flow',
    fallbackTitleZh: '傳統早市／觀光夜市混流',
    fallbackTitleEn: 'Traditional Market Mixed Flow',
  },
] as const;

/**
 * 01. HERO — TAD / 40 · PRECISION IN MOTION.
 *
 * Swiss/Automotive 12-Column Asymmetric Product Stage:
 * - Left 5 columns: Clean editorial positioning, 48–54px authoritative headline,
 *   plain-language subtitle, dual CTAs, pure typographic engineering datum.
 * - Right 7 columns: Expansive, completely unobstructed 30°–42° architectural 3D
 *   perspective render of our live Three.js Taiwan road scenes — ZERO gradient fog,
 *   ZERO floating cards over the visual.
 */
export function HeroSection({
  totalScenarios,
  scenarios,
  roadGeometries,
  onJumpAbout,
  onSelectScenario,
}: HeroSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';
  const [previewCode, setPreviewCode] = useState<string>('S01');

  const activeTab = HERO_SCENES.find((item) => item.code === previewCode) ?? HERO_SCENES[0];
  const activeScenario = useMemo(
    () => scenarios.find((s) => s.code === previewCode) ?? null,
    [scenarios, previewCode]
  );
  const activeGeometry = roadGeometries[previewCode] ?? null;
  const activeStill = SCENARIO_3D_STILLS[previewCode] ?? SCENARIO_3D_STILLS.S01;

  const activeTitle = activeScenario
    ? pickText(locale, activeScenario.name_en, activeScenario.name, activeTab.fallbackTitleEn)
    : isEn
      ? activeTab.fallbackTitleEn
      : activeTab.fallbackTitleZh;

  const clearWidth = activeGeometry?.metadata?.clear_width_m;

  return (
    <section
      id="hero"
      className="pt-[60px] lg:pt-[68px] bg-[var(--color-bg)] border-b border-[var(--color-border)]"
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10 py-6 sm:py-8 lg:py-8 xl:py-9 lg:min-h-[620px] xl:min-h-[668px] 2xl:min-h-[710px] flex flex-col justify-center">
        {/* 12-COLUMN ASYMMETRIC ARCHITECTURAL GRID */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 xl:gap-12 items-center">
          {/* LEFT 5 COLUMNS: Brand Identity + Monumental Copy + Dual CTAs */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5 min-w-0 flex flex-col justify-center"
          >
            {/* Clean Brand Eyebrow */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-mono-tech text-[12px] font-medium tracking-[0.18em] uppercase text-[var(--color-gold)]">
                TAD / {totalScenarios || 40}
              </span>
              <span aria-hidden="true" className="w-5 h-px bg-[var(--color-border-strong)]" />
              <span className="font-mono-tech text-[11px] font-normal tracking-[0.16em] uppercase text-[var(--color-text-muted)]">
                PRECISION IN MOTION.
              </span>
            </div>

            <div className="mt-2 text-[12.5px] font-normal text-[var(--color-text-muted)]">
              {isEn ? 'Taiwan Road Scenarios & Physics Platform' : '台灣道路情境與物理模擬平台'}
            </div>

            {/* Monumental Authoritative Headline (48–54px on 1440px; crisp 400 weight for zh-TW, 500 for EN) */}
            <h1
              className={`mt-5 lg:mt-6 font-display ${
                isEn ? 'font-medium' : 'font-normal'
              } text-[2.05rem] sm:text-[2.6rem] lg:text-[2.75rem] xl:text-[3.3rem] text-[var(--color-text-primary)] leading-[1.2] tracking-[-0.024em]`}
            >
              {isEn ? (
                <>
                  See Taiwan roads.
                  <br />
                  Understand ADAS limits.
                </>
              ) : (
                <>
                  看見台灣路況，
                  <br />
                  理解輔助駕駛邊界。
                </>
              )}
            </h1>

            {/* Concise Plain-Language Subtitle */}
            <p className="mt-5 text-[15px] sm:text-[16px] font-normal text-[var(--color-text-secondary)] max-w-[38ch] leading-[1.8]">
              {isEn
                ? 'Built on 40 Taiwan road scenarios using 1:1 3D physics simulation to explore vehicle dynamics and driving risks.'
                : '以 40 種台灣道路情境為基礎，透過 3D 物理模擬，探索不同交通環境下的車輛動態與駕駛風險。'}
            </p>

            {/* Mobile-Only 3D Visual Placement (Right between Subtitle & CTAs for natural thumb ergonomics) */}
            <div className="mt-6 lg:hidden">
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
                className="relative aspect-[16/10] w-full overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[#1B1E24] cursor-pointer"
              >
                <AnimatePresence mode="wait">
                  <motion.img
                    key={`mob-${previewCode}`}
                    src={activeStill.src}
                    alt={isEn ? activeStill.altEn : activeStill.altZh}
                    initial={{ opacity: 0.45 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0.45 }}
                    transition={{ duration: 0.28 }}
                    className="w-full h-full object-cover object-center"
                  />
                </AnimatePresence>
              </div>
            </div>

            {/* Clean Architectural Dual CTAs */}
            <div className="mt-6 lg:mt-8 flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                data-testid="hero-start-sim"
                onClick={() => onSelectScenario(previewCode)}
                className="w-full sm:w-auto min-w-[176px] h-12 px-7 rounded-[3px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[14.5px] font-medium active:scale-[0.985] transition-colors cursor-pointer"
              >
                {isEn ? 'Explore 40 Scenarios' : '探索 40 種情境'}
              </button>

              <button
                type="button"
                data-testid="hero-learn-more"
                onClick={onJumpAbout}
                className="w-full sm:w-auto min-w-[136px] h-12 px-6 rounded-[3px] border border-[var(--color-border-strong)] bg-transparent hover:bg-[var(--bg-subtle)] text-[var(--color-text-primary)] text-[14.5px] font-medium active:scale-[0.985] transition-colors cursor-pointer"
              >
                {isEn ? 'About TAD' : '認識 TAD'}
              </button>
            </div>

            {/* Pure Typographic Engineering Datum (Zero Pill Boxes) */}
            <div className="mt-8 lg:mt-10 pt-5 border-t border-[var(--color-border)] grid grid-cols-3 gap-4 max-w-[420px]">
              <div className="min-w-0">
                <div className="font-mono-tech text-[15px] font-medium text-[var(--color-text-primary)] tabular-nums">
                  {totalScenarios || 40}
                </div>
                <div className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">
                  {isEn ? 'Road Scenarios' : '台灣道路情境'}
                </div>
              </div>
              <div className="min-w-0">
                <div className="font-mono-tech text-[15px] font-medium text-[var(--color-text-primary)] tabular-nums">
                  1:1
                </div>
                <div className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">
                  {isEn ? 'Metric 3D Scale' : 'Model Y 實車尺度'}
                </div>
              </div>
              <div className="min-w-0">
                <div className="font-mono-tech text-[15px] font-medium text-[var(--color-text-primary)] tabular-nums">
                  L2
                </div>
                <div className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">
                  {isEn ? 'ADAS Boundary' : '輔助駕駛邊界'}
                </div>
              </div>
            </div>
          </motion.div>

          {/* RIGHT 7 COLUMNS: Large Unobstructed 30°–42° Architectural 3D Perspective Visual */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7 min-w-0 flex flex-col"
          >
            {/* Desktop Expansive 3D Showcase Frame — Zero Gradient Wash, Zero Floating Cards */}
            <div
              data-testid="hero-architecture-card"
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
              className="hidden lg:block relative aspect-[16/10] w-full overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[#1B1E24] cursor-pointer group"
            >
              <AnimatePresence mode="wait">
                <motion.img
                  key={previewCode}
                  src={activeStill.src}
                  alt={isEn ? activeStill.altEn : activeStill.altZh}
                  initial={{ opacity: 0.4, scale: 1.01 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0.4 }}
                  transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full h-full object-cover object-center group-hover:scale-[1.015] transition-transform duration-500 select-none"
                />
              </AnimatePresence>
            </div>

            {/* Clean Architectural Scene Index Bar Below Visual (Flush Right 7-Col Alignment) */}
            <div className="mt-4 pt-3.5 border-t border-[var(--color-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-14 lg:pr-12">
              <div
                role="tablist"
                data-testid="hero-preview-tabs"
                aria-label={isEn ? '3D scene switcher' : '3D 實景切換'}
                className="flex items-center gap-x-5 gap-y-2 overflow-x-auto pb-0.5 sm:pb-0"
              >
                {HERO_SCENES.map((tab) => {
                  const selected = tab.code === previewCode;
                  return (
                    <button
                      key={tab.code}
                      type="button"
                      role="tab"
                      data-testid={`hero-tab-${tab.code}`}
                      aria-selected={selected}
                      onClick={() => setPreviewCode(tab.code)}
                      className={`relative pb-1.5 inline-flex items-baseline gap-1.5 text-left whitespace-nowrap transition-colors cursor-pointer ${
                        selected
                          ? 'text-[var(--color-text-primary)] font-medium'
                          : 'text-[var(--color-text-muted)] font-normal hover:text-[var(--color-text-primary)]'
                      }`}
                    >
                      <span
                        className={`font-mono-tech text-[11.5px] tabular-nums ${
                          selected ? 'text-[var(--color-gold)] font-medium' : ''
                        }`}
                      >
                        {tab.code}
                      </span>
                      <span className="text-[13px]">{isEn ? tab.shortEn : tab.shortZh}</span>
                      {selected && (
                        <motion.span
                          layoutId="hero-tab-indicator"
                          transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.85 }}
                          className="absolute bottom-0 inset-x-0 h-[1.5px] bg-[var(--color-brand-orange)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onSelectScenario(previewCode)}
                className="self-start sm:self-center inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="font-mono-tech text-[11.5px] text-[var(--color-text-muted)] tabular-nums">
                  {typeof clearWidth === 'number' ? `${clearWidth.toFixed(1)} m · ` : ''}
                </span>
                <span>{isEn ? `Launch ${previewCode}` : `進入 ${previewCode} 模擬`}</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
