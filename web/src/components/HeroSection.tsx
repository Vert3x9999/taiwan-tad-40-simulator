import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { MARBLE_ACCENT_TEXTURES, SCENARIO_3D_STILLS } from '../data/scenarioVisuals';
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
    code: 'S31',
    shortZh: '傳統市集混流',
    shortEn: 'Market Mixed Flow',
    fallbackTitleZh: '傳統早市／觀光夜市混流',
    fallbackTitleEn: 'Morning / Night Market Flow',
  },
  {
    code: 'S33',
    shortZh: '旋轉停車坡道',
    shortEn: 'Spiral Ramp',
    fallbackTitleZh: '立體旋轉停車場坡道',
    fallbackTitleEn: 'Multi-Level Spiral Parking Ramp',
  },
] as const;

/**
 * 01. HERO — Premium Automotive Launch Stage
 *
 * Full-bleed real-engine 3D Taiwan road showcase (2025 Model Y GLB, crosswalks,
 * traffic signals, urban massing & natural lighting) paired with restrained
 * editorial typography, plain-language positioning, and theme-native studio framing.
 */
export function HeroSection({
  theme,
  totalScenarios,
  scenarios,
  roadGeometries,
  onJumpAbout,
  onSelectScenario,
}: HeroSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';
  const [previewCode, setPreviewCode] = useState<string>('S01');

  const activeTab =
    FEATURED_TABS.find((item) => item.code === previewCode) ?? FEATURED_TABS[0];

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.code === previewCode) ?? null,
    [scenarios, previewCode]
  );

  const activeGeometry = roadGeometries[previewCode] ?? null;
  const activeStill = SCENARIO_3D_STILLS[previewCode] ?? SCENARIO_3D_STILLS.S01;
  const marbleTexture =
    theme === 'dark' ? MARBLE_ACCENT_TEXTURES.dark : MARBLE_ACCENT_TEXTURES.light;

  const activeTitle = activeScenario
    ? pickText(locale, activeScenario.name_en, activeScenario.name, activeTab.fallbackTitleEn)
    : isEn
      ? activeTab.fallbackTitleEn
      : activeTab.fallbackTitleZh;

  const clearWidth = activeGeometry?.metadata?.clear_width_m;

  return (
    <section
      id="hero"
      className="relative pt-[54px] bg-[var(--color-bg)] border-b border-[var(--color-border)] overflow-hidden"
    >
      {/* MAIN HERO STAGE — Full-Viewport Asymmetric Automotive Showcase on Desktop, Clean Vertical Stack on Mobile */}
      <div className="relative lg:min-h-[calc(100svh-126px)] lg:max-h-[820px] flex flex-col justify-between">
        {/* DESKTOP FULL-BLEED REAL 3D SCENE BACKDROP (>= lg) */}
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
          className="hidden lg:block absolute inset-0 z-0 cursor-pointer overflow-hidden"
        >
          <AnimatePresence mode="wait">
            <motion.img
              key={previewCode}
              src={activeStill.src}
              alt={isEn ? activeStill.altEn : activeStill.altZh}
              initial={{ opacity: 0.35, scale: 1.015 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.35 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="w-full h-full object-cover object-center select-none"
            />
          </AnimatePresence>

          {/* Theme-Native Directional Studio Veil: Keeps Left Typography Ultra-Crisp & Center-Right 3D Street Vivid */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                theme === 'dark'
                  ? 'linear-gradient(94deg, rgba(17,18,20,0.95) 0%, rgba(17,18,20,0.84) 29%, rgba(17,18,20,0.38) 44%, rgba(17,18,20,0.06) 60%, rgba(17,18,20,0.14) 100%)'
                  : 'linear-gradient(94deg, rgba(243,241,237,0.97) 0%, rgba(243,241,237,0.88) 30%, rgba(243,241,237,0.42) 45%, rgba(243,241,237,0.04) 60%, rgba(243,241,237,0.06) 100%)',
            }}
          />

          {/* Subtle Bottom Grounding Gradient */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28"
            style={{
              background:
                theme === 'dark'
                  ? 'linear-gradient(180deg, transparent 0%, rgba(17,18,20,0.72) 100%)'
                  : 'linear-gradient(180deg, transparent 0%, rgba(243,241,237,0.55) 100%)',
            }}
          />
        </div>

        {/* MOBILE UNOBSTRUCTED 3D HERO IMAGE (< lg, e.g. 390px) */}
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
          className="lg:hidden relative w-full aspect-[16/10] bg-[#161920] overflow-hidden cursor-pointer border-b border-[var(--color-border)]"
        >
          <AnimatePresence mode="wait">
            <motion.img
              key={`mob-${previewCode}`}
              src={activeStill.src}
              alt={isEn ? activeStill.altEn : activeStill.altZh}
              initial={{ opacity: 0.4 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0.4 }}
              transition={{ duration: 0.32 }}
              className="w-full h-full object-cover object-center"
            />
          </AnimatePresence>
          <div className="pointer-events-none absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2">
            <span className="tad-viewport-hud px-2.5 py-1 rounded-[3px] font-mono-tech text-[10.5px] tracking-[0.06em] tabular-nums">
              {previewCode} · 3D REAL-TIME ENGINE
            </span>
          </div>
        </div>

        {/* FOREGROUND EDITORIAL COPY & DUAL CTA */}
        <div className="relative z-10 max-w-[1380px] w-full mx-auto px-5 sm:px-8 py-8 sm:py-12 lg:py-20 flex-1 flex flex-col justify-center">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="max-w-[540px]"
          >
            {/* Brand Lockup Eyebrow */}
            <div className="inline-flex items-center gap-3">
              <span className="font-mono-tech text-[11.5px] font-medium tracking-[0.2em] uppercase text-[var(--color-gold)]">
                TAD / {totalScenarios || 40}
              </span>
              <span aria-hidden="true" className="w-6 h-px bg-[var(--color-border-strong)]" />
              <span className="font-mono-tech text-[11px] font-normal tracking-[0.14em] uppercase text-[var(--color-text-secondary)]">
                {isEn ? 'TAIWAN ROAD PHYSICS' : '台灣道路物理模擬'}
              </span>
            </div>

            {/* Restrained High-Tension Headline */}
            <h1
              className={`mt-4 lg:mt-5 ${
                isEn ? 'font-display' : 'font-editorial-serif'
              } font-medium text-[clamp(2rem,3.9vw,3.35rem)] text-[var(--color-text-primary)] leading-[1.22] tracking-[-0.012em]`}
            >
              {isEn ? (
                <>
                  See Taiwan roads.
                  <br />
                  Understand every risk.
                </>
              ) : (
                <>
                  看見台灣路況，
                  <br />
                  理解道路風險。
                </>
              )}
            </h1>

            {/* Plain-Language Platform Explanation */}
            <p className="mt-4 lg:mt-5 text-[15px] sm:text-[16px] font-normal text-[var(--color-text-secondary)] max-w-[44ch] leading-[1.8]">
              {isEn
                ? 'Explore vehicle dynamics and assisted-driving challenges across 40 Taiwan road scenarios through 1:1 3D physics simulation.'
                : '透過 40 種台灣道路情境與 3D 物理模擬，探索不同交通環境下的車輛動態與輔助駕駛挑戰。'}
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="mt-6 lg:mt-8 flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                data-testid="hero-start-sim"
                onClick={() => onSelectScenario(previewCode)}
                className="w-full sm:w-auto min-w-[172px] h-11 px-7 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[14px] font-medium active:scale-[0.98] transition-colors cursor-pointer"
              >
                {isEn ? 'Explore Scenarios' : '探索模擬情境'}
              </button>

              <button
                type="button"
                data-testid="hero-learn-more"
                onClick={onJumpAbout}
                className="w-full sm:w-auto min-w-[144px] h-11 px-6 rounded-[4px] border border-[var(--color-border-strong)] bg-[var(--color-surface)]/55 backdrop-blur-sm hover:bg-[var(--bg-subtle)] text-[var(--color-text-primary)] text-[14px] font-medium active:scale-[0.98] transition-colors cursor-pointer"
              >
                {isEn ? 'About TAD' : '認識 TAD'}
              </button>
            </div>

            {/* Quiet Real-Vehicle Scale Datum */}
            <div className="mt-7 lg:mt-10 pt-5 border-t border-[var(--color-border)] flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-[var(--color-text-muted)]">
              <span className="font-mono-tech tabular-nums text-[var(--color-text-secondary)]">
                40 {isEn ? 'Taiwan Scenarios' : '種台灣真實情境'}
              </span>
              <span className="font-mono-tech tabular-nums">
                2025 Model Y · 4.79 × 1.92 m
              </span>
              <span className="font-mono-tech tabular-nums">
                {isEn ? '1:1 Metric 3D' : '1:1 公制 3D 引擎'}
              </span>
            </div>
          </motion.div>
        </div>

        {/* Desktop Floating Scene Caption Badge (Bottom-Right over 3D Visual) */}
        <div className="hidden lg:flex relative z-10 max-w-[1380px] w-full mx-auto px-8 pb-5 justify-end pointer-events-none">
          <div className="tad-viewport-hud px-3.5 py-2 rounded-[4px] flex items-center gap-3 pointer-events-auto">
            <span className="font-mono-tech text-[11px] text-[#C2B295] tabular-nums">
              {previewCode}
            </span>
            <span className="text-[12.5px] text-[#F2EFEA]/90 font-normal">
              {activeTitle}
            </span>
            {typeof clearWidth === 'number' && (
              <span className="font-mono-tech text-[11px] text-[#AEABA4] tabular-nums border-l border-white/15 pl-3">
                {clearWidth.toFixed(2)} m
              </span>
            )}
          </div>
        </div>
      </div>

      {/* LOCALIZED SUBTLE MARBLE BRAND ACCENT HAIRLINE (3px Architectural Inlay, Zero Wallpaper) */}
      <div
        aria-hidden="true"
        className="tad-marble-strip h-[3px] w-full opacity-55"
        style={{ backgroundImage: `url(${marbleTexture})` }}
      />

      {/* BOTTOM SPECIMEN BAR — Switch Live 3D Showcase Angles & Launch Direct */}
      <div className="bg-[var(--color-surface)]/80 border-t border-[var(--color-border)]">
        <div className="max-w-[1380px] w-full mx-auto px-5 sm:px-8 pr-16 lg:pr-20 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div
            role="tablist"
            data-testid="hero-preview-tabs"
            aria-label={isEn ? '3D scene showcase switcher' : '3D 實景展示切換'}
            className="flex items-center gap-x-6 gap-y-2 overflow-x-auto pb-0.5 lg:pb-0"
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
                  className={`relative pb-1.5 inline-flex items-baseline gap-2 text-left whitespace-nowrap transition-colors cursor-pointer ${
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

          <div className="flex items-center justify-between lg:justify-end gap-4 text-[12.5px]">
            <span className="font-mono-tech text-[11.5px] text-[var(--color-text-muted)] tabular-nums">
              {isEn ? 'SAE Level 2 Research Platform' : 'SAE Level 2 輔助駕駛風險研究台'}
            </span>
            <button
              type="button"
              onClick={() => onSelectScenario(previewCode)}
              className="inline-flex items-center gap-1 font-medium text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>
                {isEn ? `Launch ${previewCode} in 3D` : `進入 ${previewCode} 3D 模擬`}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
