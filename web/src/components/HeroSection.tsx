import { motion } from 'framer-motion';
import { HeroShader } from './HeroShader';
import { useT } from '../i18n/dict';
import type { ThemeMode } from '../types/tad';

interface HeroSectionProps {
  theme: ThemeMode;
  totalScenarios: number;
  officialCount: number;
  researchCount: number;
  onJumpIndex: () => void;
  onJumpStage: () => void;
  onOpenCommandPalette: () => void;
}

export function HeroSection({
  theme,
  totalScenarios,
  officialCount,
  researchCount,
  onJumpIndex,
  onJumpStage,
  onOpenCommandPalette,
}: HeroSectionProps) {
  const { t } = useT();

  return (
    <section
      id="hero"
      className="relative h-[100svh] max-h-[920px] min-h-[720px] flex flex-col justify-between pt-20 pb-12 md:pb-16 overflow-hidden border-b border-[var(--border)]"
    >
      {/* Full-bleed WebGL Topographic Contours & Restrained Road Silhouette */}
      <div className="absolute inset-0 z-0 pointer-events-auto">
        <HeroShader theme={theme} />
      </div>

      {/* Soft left-side readability veil (contrast <= 0.12 under title/subtitle, zero box) */}
      <div
        className="absolute inset-0 z-[1] pointer-events-none"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(ellipse 74% 66% at 24% 48%, rgba(11,10,16,0.82) 0%, rgba(11,10,16,0.44) 58%, rgba(11,10,16,0.16) 100%)'
              : 'radial-gradient(ellipse 74% 66% at 24% 48%, rgba(236,239,243,0.92) 0%, rgba(236,239,243,0.56) 58%, rgba(236,239,243,0.18) 100%)',
        }}
      />

      {/* Editorial Centerpiece */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10 flex-1 flex flex-col justify-center py-6 lg:py-10 pointer-events-none">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-[980px] pointer-events-auto"
        >
          <div className="font-mono-tech text-[11px] tracking-[0.18em] uppercase text-[var(--text-muted)] mb-5 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{t('heroEyebrow1')}</span>
            <span className="opacity-40">/</span>
            <span>{t('heroEyebrow2')}</span>
            <span className="opacity-40">/</span>
            <span>{t('heroEyebrow3')}</span>
          </div>

          <h1 className="font-display text-[clamp(2.5rem,4.35vw,4.15rem)] text-[var(--text)] tracking-[-0.03em] leading-[1.08]">
            {t('heroTitleLine1Prefix')}{' '}
            <span className="whitespace-nowrap">{t('heroTitleLine1Span')}</span>
            <br />
            {t('heroTitleLine2')}
          </h1>

          <p className="mt-5 text-[15px] lg:text-[16px] text-[var(--text-muted)] max-w-[58ch] leading-[1.7] font-light">
            {t('heroBody')}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-6 font-mono-tech text-[12px]">
            <button
              type="button"
              onClick={onJumpStage}
              className="text-[var(--text)] font-medium pb-1 border-b border-[var(--text)] hover:opacity-75 transition-opacity duration-150 cursor-pointer"
            >
              {t('heroCtaStage')}
            </button>
            <button
              type="button"
              onClick={onJumpIndex}
              className="text-[var(--text-muted)] hover:text-[var(--text)] pb-1 border-b border-[var(--border)] hover:border-[var(--text)] transition-colors duration-150 cursor-pointer tabular-nums"
            >
              {t('heroCtaIndexPrefix')}
              {totalScenarios}
              {t('heroCtaIndexSuffix')}
            </button>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="text-[var(--text-muted)] hover:text-[var(--text)] pb-1 border-b border-[var(--border)] hover:border-[var(--text)] transition-colors duration-150 cursor-pointer"
            >
              {t('heroCtaCmdk')}
            </button>
          </div>
        </motion.div>
      </div>

      {/* Bottom 1:1 Metric Specification Strip + Scroll Cue (extra right gutter clear of circular AI FAB) */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10 shrink-0">
        <div className="pt-5 border-t border-[var(--border)] flex flex-col lg:flex-row lg:items-end justify-between gap-5 lg:pr-14">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-8 gap-y-4 flex-1">
            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                {t('heroSpecScaleLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] text-[var(--text-data)] mt-1">
                {t('heroSpecScaleValue')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                {t('heroSpecGateLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] text-[var(--text-data)] mt-1">
                {t('heroSpecGateValue')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase tabular-nums">
                {t('heroSpecScopeLabelPrefix')}
                {officialCount} + {researchCount}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] text-[var(--text-data)] mt-1">
                {officialCount} {t('heroSpecScopeCore')} · {researchCount} {t('heroSpecScopeExt')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                {t('heroSpecMatrixLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] text-[var(--text-data)] mt-1">
                {totalScenarios}
                {t('heroSpecMatrixValueSuffix')}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onJumpIndex}
            className="hidden lg:flex items-center gap-3 font-mono-tech text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-150 cursor-pointer shrink-0"
          >
            <span>{t('heroScrollCue')}</span>
            <span className="relative w-px h-7 bg-[var(--border-strong)] overflow-hidden">
              <motion.span
                className="absolute top-0 left-0 w-px h-3 bg-[var(--text)]"
                animate={{ y: [-12, 28] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
              />
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
