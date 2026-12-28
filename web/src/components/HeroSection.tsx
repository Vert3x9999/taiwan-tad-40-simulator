import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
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
  const { t, locale } = useT();
  const isEn = locale === 'en';
  const isLight = theme === 'light';

  return (
    <section
      id="hero"
      className="relative min-h-[720px] lg:h-[100svh] lg:max-h-[900px] flex flex-col justify-between pt-20 pb-10 md:pb-14 overflow-hidden border-b border-[var(--border)]"
    >
      {/* Full-bleed WebGL Low-Contrast Topographic Contours */}
      <div className="absolute inset-0 z-0 pointer-events-auto">
        <HeroShader theme={theme} />
      </div>

      {/* Soft left-side readability veil */}
      <div
        className="absolute inset-0 z-[1] pointer-events-none"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(ellipse 74% 68% at 24% 48%, rgba(11,10,16,0.82) 0%, rgba(11,10,16,0.42) 60%, rgba(11,10,16,0.16) 100%)'
              : 'radial-gradient(ellipse 74% 68% at 24% 48%, rgba(236,239,243,0.92) 0%, rgba(236,239,243,0.54) 60%, rgba(236,239,243,0.16) 100%)',
        }}
      />

      {/* Editorial Two-Column Centerpiece */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10 flex-1 flex items-center py-6 lg:py-8">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left Column: Bold Rounded Typography & Actions */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7 min-w-0"
          >
            <div className="font-mono-tech text-[11px] tracking-[0.14em] uppercase text-[var(--text-muted)] mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{t('heroEyebrow1')}</span>
              <span className="opacity-40">/</span>
              <span>{t('heroEyebrow2')}</span>
              <span className="opacity-40">/</span>
              <span>{t('heroEyebrow3')}</span>
            </div>

            <h1 className="font-display font-bold text-[clamp(2.25rem,4.0vw,3.75rem)] text-[var(--text)] tracking-[-0.015em] leading-[1.2]">
              {t('heroTitleLine1Prefix')}{' '}
              <span className="whitespace-nowrap">{t('heroTitleLine1Span')}</span>
              <br />
              {t('heroTitleLine2')}
            </h1>

            <p className="mt-5 text-[15px] lg:text-[16px] text-[var(--text-muted)] max-w-[54ch] leading-[1.75] font-medium">
              {t('heroBody')}
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-4 sm:gap-6 font-mono-tech text-[12px]">
              <button
                type="button"
                onClick={onJumpStage}
                className="px-4 py-2 rounded-lg border border-[var(--text)] bg-[var(--text)] text-[var(--bg)] font-semibold hover:opacity-85 transition-opacity duration-150 cursor-pointer"
              >
                {t('heroCtaStage')}
              </button>
              <button
                type="button"
                onClick={onJumpIndex}
                className="text-[var(--text)] hover:opacity-75 pb-1 border-b border-[var(--border-strong)] hover:border-[var(--text)] transition-colors duration-150 cursor-pointer tabular-nums"
              >
                {t('heroCtaIndexPrefix')}
                {totalScenarios}
                {t('heroCtaIndexSuffix')}
              </button>
              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="text-[var(--text-muted)] hover:text-[var(--text)] pb-1 border-b border-transparent hover:border-[var(--text)] transition-colors duration-150 cursor-pointer"
              >
                {t('heroCtaCmdk')}
              </button>
            </div>
          </motion.div>

          {/* Right Column: High-Craft Interactive 1:1 Architecture Preview Card */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5 min-w-0"
          >
            <div
              data-testid="hero-architecture-card"
              className={`group rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] backdrop-blur-md overflow-hidden transition-all duration-200 hover:border-[var(--ehmi)]/75 ${
                isLight ? 'shadow-[0_12px_36px_rgba(15,23,42,0.08)]' : 'shadow-[0_14px_40px_rgba(0,0,0,0.45)]'
              }`}
            >
              {/* Card Header */}
              <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-2 font-mono-tech text-[10.5px]">
                <span className="text-[var(--text)] tracking-[0.08em] uppercase truncate">
                  {t('heroCardHeader')}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#38A169] dark:text-[#58C48A] shrink-0 tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                  <span>10 Hz · 1:1</span>
                </span>
              </div>

              {/* 1:1 Vector Top-Down Taiwan Standard Junction + 2025 Model Y Schematic */}
              <div className="p-3.5 bg-[#11151F] border-b border-[var(--border)] relative">
                <svg
                  viewBox="0 0 420 218"
                  role="img"
                  aria-label={t('heroCardSvgAria')}
                  className="w-full h-auto block rounded-md select-none"
                >
                  {/* Deep slate asphalt ground */}
                  <rect x="0" y="0" width="420" height="218" fill="#131824" />
                  {/* Subtle drafting grid */}
                  <g stroke="#263044" strokeWidth="0.6" opacity="0.55">
                    <line x1="70" y1="0" x2="70" y2="218" />
                    <line x1="140" y1="0" x2="140" y2="218" />
                    <line x1="210" y1="0" x2="210" y2="218" />
                    <line x1="280" y1="0" x2="280" y2="218" />
                    <line x1="350" y1="0" x2="350" y2="218" />
                    <line x1="0" y1="55" x2="420" y2="55" />
                    <line x1="0" y1="109" x2="420" y2="109" />
                    <line x1="0" y1="163" x2="420" y2="163" />
                  </g>

                  {/* 4 Corner Sidewalks with 15cm Curb Lip */}
                  <g fill="#222A3A" stroke="#3B475F" strokeWidth="1.2">
                    <rect x="0" y="0" width="152" height="58" rx="4" />
                    <rect x="268" y="0" width="152" height="58" rx="4" />
                    <rect x="0" y="160" width="152" height="58" rx="4" />
                    <rect x="268" y="160" width="152" height="58" rx="4" />
                  </g>

                  {/* Drivable Arterial Pavement */}
                  <rect x="0" y="58" width="420" height="102" fill="#252D3D" />
                  <rect x="152" y="0" width="116" height="218" fill="#252D3D" />

                  {/* Double-Yellow Centerlines (cleanly truncated before stop lines) */}
                  <g stroke="#E2B93B" strokeWidth="1.4" opacity="0.9">
                    <line x1="0" y1="107" x2="104" y2="107" />
                    <line x1="0" y1="111" x2="104" y2="111" />
                    <line x1="316" y1="107" x2="420" y2="107" />
                    <line x1="316" y1="111" x2="420" y2="111" />
                    <line x1="208" y1="0" x2="208" y2="30" />
                    <line x1="212" y1="0" x2="212" y2="30" />
                    <line x1="208" y1="188" x2="208" y2="218" />
                    <line x1="212" y1="188" x2="212" y2="218" />
                  </g>

                  {/* Dashed Same-Direction Lane Dividers (3.25m lanes) */}
                  <g stroke="#DCE3EE" strokeWidth="1.1" strokeDasharray="8 8" opacity="0.65">
                    <line x1="0" y1="83" x2="102" y2="83" />
                    <line x1="0" y1="135" x2="102" y2="135" />
                    <line x1="318" y1="83" x2="420" y2="83" />
                    <line x1="318" y1="135" x2="420" y2="135" />
                  </g>

                  {/* Stop Lines + Scooter Stop Box (West approach) */}
                  <line x1="106" y1="112" x2="106" y2="158" stroke="#FFFFFF" strokeWidth="2.4" />
                  <rect x="108" y="114" width="20" height="42" fill="none" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.88" />
                  <line x1="314" y1="60" x2="314" y2="106" stroke="#FFFFFF" strokeWidth="2.4" />
                  <rect x="292" y="62" width="20" height="42" fill="none" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.88" />

                  {/* 4 Zebra Crosswalks */}
                  <g fill="#F4F7FB" opacity="0.9">
                    {[64, 74, 84, 94, 104, 114, 124, 134, 144, 152].map((y) => (
                      <rect key={`wl-${y}`} x="132" y={y} width="16" height="4.5" />
                    ))}
                    {[64, 74, 84, 94, 104, 114, 124, 134, 144, 152].map((y) => (
                      <rect key={`wr-${y}`} x="272" y={y} width="16" height="4.5" />
                    ))}
                    {[158, 169, 180, 191, 202, 213, 224, 235, 246, 257].map((x) => (
                      <rect key={`wt-${x}`} x={x} y="40" width="5" height="14" />
                    ))}
                    {[158, 169, 180, 191, 202, 213, 224, 235, 246, 257].map((x) => (
                      <rect key={`wb-${x}`} x={x} y="164" width="5" height="14" />
                    ))}
                  </g>

                  {/* 4-Corner Taiwan Two-Stage Scooter Turn Boxes (NW/SE wide, NE/SW tall) */}
                  <g fill="none" stroke="#FFFFFF" strokeWidth="1.3" opacity="0.92">
                    <rect x="158" y="59" width="28" height="12" />
                    <rect x="255" y="66" width="12" height="28" />
                    <rect x="234" y="147" width="28" height="12" />
                    <rect x="153" y="124" width="12" height="28" />
                  </g>

                  {/* Ice-Blue Tesla Planned Path Ribbon */}
                  <path
                    d="M 88 135 L 222 135 Q 250 135 280 135 L 352 135"
                    fill="none"
                    stroke="#52B8FF"
                    strokeWidth="6"
                    strokeLinecap="round"
                    opacity="0.24"
                  />
                  <path
                    d="M 88 135 L 348 135"
                    fill="none"
                    stroke="#52B8FF"
                    strokeWidth="2.2"
                    strokeDasharray="7 5"
                    className="transition-all duration-300 group-hover:opacity-100 opacity-85"
                  />

                  {/* Subtle Road-Clipped Blind-Spot Wedge */}
                  <polygon points="94,135 230,96 230,124" fill="#E06C62" opacity="0.13" />

                  {/* 2025 Tesla Model Y Hero Silhouette (4.79 x 1.92m proportion) + eHMI Amber Bar */}
                  <g transform="translate(54, 125)">
                    <rect x="-2" y="-2" width="42" height="24" rx="5" fill="none" stroke="#52B8FF" strokeWidth="0.9" strokeDasharray="3 2" opacity="0.7" />
                    <rect x="0" y="0" width="38" height="20" rx="6" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
                    <rect x="10" y="3" width="17" height="14" rx="3" fill="#1E293B" />
                    {/* Front eHMI Amber Intent Signal Bar */}
                    <rect x="36.5" y="4" width="2.2" height="12" rx="1" fill="#F2A33C" />
                    {/* Rear Full-Width Tail Light Bar */}
                    <rect x="-0.5" y="3.5" width="1.8" height="13" rx="0.8" fill="#E06C62" />
                  </g>

                  {/* Oncoming Vehicle + Scooter Vectors */}
                  <g transform="translate(278, 74)">
                    <rect x="0" y="0" width="34" height="18" rx="5" fill="#94A3B8" stroke="#64748B" strokeWidth="1" />
                    <rect x="9" y="3" width="15" height="12" rx="2.5" fill="#1E293B" />
                  </g>
                  <g transform="translate(158, 134)">
                    <rect x="0" y="0" width="11" height="5" rx="2" fill="#E0A048" />
                    <circle cx="5.5" cy="2.5" r="2.1" fill="#F8FAFC" />
                  </g>

                  {/* Crisp Metric Callout Tags */}
                  <g fontFamily="JetBrains Mono, monospace" fontSize="8.5">
                    <rect x="10" y="10" width="128" height="19" rx="3" fill="#0B0E17" fillOpacity="0.86" stroke="#334155" strokeWidth="0.8" />
                    <text x="17" y="22.5" fill="#E2E8F0">
                      {isEn ? 'MODEL Y · 4.79×1.92m' : 'MODEL Y · 4.79×1.92m'}
                    </text>

                    <rect x="282" y="188" width="128" height="19" rx="3" fill="#0B0E17" fillOpacity="0.86" stroke="#334155" strokeWidth="0.8" />
                    <text x="289" y="200.5" fill="#93C5FD">
                      {isEn ? 'TW 4-CORNER TURN BOX' : '台灣 4 角待轉區 · 3.25m'}
                    </text>
                  </g>
                </svg>
              </div>

              {/* 3 Live Status Indicator Tiles */}
              <div className="grid grid-cols-3 divide-x divide-[var(--border)] bg-[var(--surface)]/80 font-mono-tech">
                <div className="px-3 py-2.5 min-w-0">
                  <div className="text-[9.5px] text-[var(--text-muted)] uppercase truncate">
                    {t('heroCardStat1Label')}
                  </div>
                  <div className="text-[12px] font-semibold text-[#2F855A] dark:text-[#58C48A] tabular-nums mt-0.5 truncate">
                    {t('heroCardStat1Value')}
                  </div>
                </div>
                <div className="px-3 py-2.5 min-w-0">
                  <div className="text-[9.5px] text-[var(--text-muted)] uppercase truncate">
                    {t('heroCardStat2Label')}
                  </div>
                  <div className="text-[12px] font-semibold text-[var(--text-data)] tabular-nums mt-0.5 truncate">
                    {totalScenarios} {t('heroCardStat2Suffix')}
                  </div>
                </div>
                <div className="px-3 py-2.5 min-w-0">
                  <div className="text-[9.5px] text-[var(--text-muted)] uppercase truncate">
                    {t('heroCardStat3Label')}
                  </div>
                  <div className="text-[12px] font-semibold text-[var(--text-data)] tabular-nums mt-0.5 truncate">
                    {t('heroCardStat3Value')}
                  </div>
                </div>
              </div>

              {/* Quick Launch Footer Bar */}
              <button
                type="button"
                onClick={onJumpStage}
                className="w-full px-4 py-2 border-t border-[var(--border)] bg-[var(--bg)]/60 hover:bg-[var(--bg)] flex items-center justify-between font-mono-tech text-[11px] text-[var(--text)] hover:text-[var(--ehmi)] transition-colors duration-150 cursor-pointer"
              >
                <span>{t('heroCardFooterAction')}</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </button>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Bottom 1:1 Metric Specification Strip + Scroll Cue (clear of bottom-right circular AI FAB) */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10 shrink-0">
        <div className="pt-5 border-t border-[var(--border)] flex flex-col lg:flex-row lg:items-end justify-between gap-5 lg:pr-14">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-8 gap-y-4 flex-1">
            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                {t('heroSpecScaleLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] font-semibold text-[var(--text-data)] mt-1">
                {t('heroSpecScaleValue')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                {t('heroSpecGateLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] font-semibold text-[var(--text-data)] mt-1">
                {t('heroSpecGateValue')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase tabular-nums">
                {t('heroSpecScopeLabelPrefix')}
                {officialCount} + {researchCount}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] font-semibold text-[var(--text-data)] mt-1">
                {officialCount} {t('heroSpecScopeCore')} · {researchCount} {t('heroSpecScopeExt')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                {t('heroSpecMatrixLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] font-semibold text-[var(--text-data)] mt-1">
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
