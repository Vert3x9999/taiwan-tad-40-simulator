import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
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
    code: 'S40',
    shortZh: '極窄農路會車',
    shortEn: '3.05m Farm Lane',
    fallbackTitleZh: '鄉間極窄農路對向會車',
    fallbackTitleEn: '3.05m Rural Farm Road Yield',
  },
] as const;

/**
 * TAD AUTOMOTIVE ENGINEERING — Full-Viewport Tesla-Inspired Product Hero
 *
 * The 1:1 live Taiwan road geometry & moving vehicle simulation IS the hero stage—
 * floating edge-to-edge on an infinite matte cyclorama with zero boxed cards,
 * bold restrained typography, dual CTAs, and a minimal bottom specimen selector.
 */
export function HeroSection({
  theme,
  totalScenarios,
  scenarios,
  roadGeometries,
  onJumpAbout,
  onStartSimulator,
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

  const activeTitle = activeScenario
    ? pickText(locale, activeScenario.name_en, activeScenario.name, activeTab.fallbackTitleEn)
    : isEn
      ? activeTab.fallbackTitleEn
      : activeTab.fallbackTitleZh;

  const clearWidth = activeGeometry?.metadata?.clear_width_m;

  return (
    <section
      id="hero"
      className="relative min-h-[92svh] bg-[var(--color-bg)] flex flex-col justify-between pt-20 pb-8 sm:pt-24 sm:pb-10 overflow-hidden border-b border-[var(--color-border)]"
    >
      {/* 1. TOP CENTERED AUTOMOTIVE MONUMENTAL HEADER */}
      <div className="relative z-20 max-w-[1100px] w-full mx-auto px-5 sm:px-8 text-center">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="font-mono-tech text-[11.5px] font-medium tracking-[0.24em] uppercase text-[var(--color-gold)]">
            TAD / {totalScenarios || 40} · AUTOMOTIVE ENGINEERING
          </div>

          <h1 className="mt-4 font-display font-semibold text-[clamp(2.15rem,4.5vw,3.75rem)] text-[var(--color-text-primary)] leading-[1.18] tracking-[-0.025em]">
            {isEn ? (
              <>
                See Taiwan road risks.
                <br className="hidden sm:inline" /> Understand Level 2 limits.
              </>
            ) : (
              <>看見台灣路況，理解輔助駕駛邊界。</>
            )}
          </h1>

          <p className="mt-4 mx-auto text-[15px] sm:text-[16px] font-normal text-[var(--color-text-secondary)] max-w-[54ch] leading-[1.72]">
            {isEn
              ? '1:1 metric 3D road physics calibrated to the 2025 Model Y (4.79 × 1.92 m) across 40 real Taiwan traffic conflicts.'
              : '以 2025 Model Y（4.79 × 1.92 m）實車比例打造的 40 情境 3D 道路物理模擬平台。'}
          </p>

          {/* Clean Tesla-Style Dual CTA Row */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3.5">
            <button
              type="button"
              data-testid="hero-start-sim"
              onClick={onStartSimulator}
              className="min-w-[168px] h-11 px-7 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[14px] font-medium active:scale-[0.98] transition-colors cursor-pointer"
            >
              {isEn ? 'Start Simulation' : '開始模擬'}
            </button>

            <button
              type="button"
              data-testid="hero-learn-more"
              onClick={onJumpAbout}
              className="min-w-[168px] h-11 px-7 rounded-[4px] border border-[var(--color-border-strong)] bg-transparent hover:bg-[var(--bg-subtle)] text-[var(--color-text-primary)] text-[14px] font-medium active:scale-[0.98] transition-colors cursor-pointer"
            >
              {isEn ? 'About TAD' : '認識 TAD'}
            </button>
          </div>
        </motion.div>
      </div>

      {/* 2. CENTER IMMERSIVE FULL-WIDTH LIVE 1:1 ROAD GEOMETRY PRODUCT STAGE (ZERO BOX WRAPPER) */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.65, delay: 0.08 }}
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
        className="relative z-10 w-full max-w-[1380px] mx-auto my-4 sm:my-6 h-[300px] sm:h-[380px] lg:h-[440px] cursor-pointer group"
      >
        <ScenarioPreviewCanvas
          theme={theme}
          scenario={activeScenario}
          roadGeometry={activeGeometry}
        />

        {/* Quiet Edge Vignette Blending Cyclorama Seamlessly into Page */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              theme === 'dark'
                ? 'radial-gradient(ellipse 84% 82% at 50% 50%, transparent 58%, #111214 100%)'
                : 'radial-gradient(ellipse 84% 82% at 50% 50%, transparent 58%, #F3F1ED 100%)',
          }}
        />
      </motion.div>

      {/* 3. BOTTOM FLOATING MINIMALIST SPECIMEN SELECTOR & ENGINEERING DATUM */}
      <div className="relative z-20 max-w-[1380px] w-full mx-auto px-5 sm:px-8">
        <div className="pt-5 border-t border-[var(--color-border)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* 4-Scenario Minimalist Specimen Switcher */}
          <div
            role="tablist"
            data-testid="hero-preview-tabs"
            aria-label={isEn ? 'Featured road previews' : '精選道路預覽'}
            className="flex flex-wrap items-center gap-x-6 gap-y-2"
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
                  className={`relative pb-1.5 inline-flex items-baseline gap-2 text-left transition-colors cursor-pointer ${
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

          {/* Right: Active Datum & Direct Launch Link */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
            <span className="font-mono-tech text-[var(--color-text-muted)] tabular-nums">
              4.79 × 1.92 m ·{' '}
              {typeof clearWidth === 'number' ? `${clearWidth.toFixed(2)} m` : '1:1 METRIC'} · L2
            </span>
            <button
              type="button"
              onClick={() => onSelectScenario(previewCode)}
              className="inline-flex items-center gap-1 font-medium text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors cursor-pointer"
            >
              <span>
                {isEn ? `Open ${previewCode} in 3D` : `進入 ${previewCode} 3D 模擬`}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
