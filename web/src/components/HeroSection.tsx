import { motion } from 'framer-motion';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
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
  onSelectScenario: (code: string) => void;
}

const FEATURED_DOMAINS = [
  {
    code: 'S01',
    titleZh: '標準台灣多燈大十字路口',
    metaZh: '4 角待轉區 · 3.25m 車道',
    titleEn: 'Standard Taiwan 4-Way Junction',
    metaEn: '4-Corner Turn Box · 3.25m Lanes',
  },
  {
    code: 'S15',
    titleZh: '國道下交流道排隊回堵',
    metaZh: '鳳山／台 88 · 右側 3.00m 路肩',
    titleEn: 'Freeway Exit Queue Spillback',
    metaEn: 'Prov. 88 Style · 3.00m Right Shoulder',
  },
  {
    code: 'S31',
    titleZh: '傳統早市／觀光夜市混流',
    metaZh: '高密度人車 · 時段即時切換',
    titleEn: 'Morning / Night Market Mixed Flow',
    metaEn: 'Dense Occlusion · Live Period Switch',
  },
  {
    code: 'S40',
    titleZh: '鄉間 3.05m 極窄農路會車',
    metaZh: '無避車彎 · 對方拒讓倒車破局',
    titleEn: '3.05m Rural Farm Road Yield',
    metaEn: 'Zero Passing Bay · Reverse Breakout',
  },
] as const;

export function HeroSection({
  theme,
  totalScenarios,
  officialCount,
  researchCount,
  onJumpIndex,
  onJumpStage,
  onSelectScenario,
}: HeroSectionProps) {
  const { t, locale } = useT();
  const isEn = locale === 'en';
  const isLight = theme === 'light';

  return (
    <section
      id="hero"
      className="relative min-h-[700px] lg:h-[100svh] lg:max-h-[880px] flex flex-col justify-between pt-20 pb-10 md:pb-14 overflow-hidden border-b border-[var(--border)]"
    >
      {/* Ultra-low-contrast topographic contour hairline backdrop (<= 0.08) */}
      <div className="absolute inset-0 z-0 pointer-events-auto">
        <HeroShader theme={theme} />
      </div>

      {/* Radial readability mask keeping left text zone completely calm */}
      <div
        className="absolute inset-0 z-[1] pointer-events-none"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(ellipse 72% 72% at 22% 46%, rgba(10,11,14,0.94) 0%, rgba(10,11,14,0.52) 58%, rgba(10,11,14,0.12) 100%)'
              : 'radial-gradient(ellipse 72% 72% at 22% 46%, rgba(247,248,250,0.96) 0%, rgba(247,248,250,0.56) 58%, rgba(247,248,250,0.10) 100%)',
        }}
      />

      {/* Golden-Ratio Two-Column Centerpiece (7 / 5 split) */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10 flex-1 flex items-center py-8 lg:py-10">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left 7 Columns: Minimal Eyebrow, Bold Rounded Title, Concise Subtitle, 1 Solid CTA + 1 Quiet Link */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7 min-w-0"
          >
            <div className="inline-flex items-center gap-2 font-mono-tech text-[11px] tracking-[0.08em] text-[var(--text-muted)] mb-5">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
              <span>{t('heroBadgeMinimal')}</span>
            </div>

            <h1 className="font-display font-bold text-[clamp(2.35rem,4.1vw,3.85rem)] text-[var(--text)] tracking-tight leading-[1.15]">
              {t('heroTitleLine1Prefix')}{' '}
              <span className="whitespace-nowrap">{t('heroTitleLine1Span')}</span>
              <br />
              {t('heroTitleLine2')}
            </h1>

            <p className="mt-5 text-[15px] lg:text-[16.5px] text-[var(--text-muted)] max-w-[46ch] leading-[1.7] font-medium">
              {t('heroBodyConcise')}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={onJumpStage}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--text)] text-[var(--bg)] text-[14px] font-semibold tracking-tight hover:opacity-90 transition-opacity duration-150 cursor-pointer shadow-sm"
              >
                <span>{t('heroPrimaryCta')}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onJumpIndex}
                className="inline-flex items-center gap-1.5 py-2 text-[14px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-150 cursor-pointer tabular-nums"
              >
                <span>
                  {t('heroSecondaryCtaPrefix')}
                  {totalScenarios}
                  {t('heroSecondaryCtaSuffix')}
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </motion.div>

          {/* Right 5 Columns: Linear / Apple-Grade Precision Telemetry Card (single 1px hairline border, zero box-in-box, zero orange border) */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5 min-w-0"
          >
            <div
              data-testid="hero-architecture-card"
              className={`rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] backdrop-blur-xl overflow-hidden transition-colors duration-150 ${
                isLight
                  ? 'shadow-[0_16px_44px_-12px_rgba(15,23,42,0.08)]'
                  : 'shadow-[0_20px_50px_-14px_rgba(0,0,0,0.55)]'
              }`}
            >
              {/* Top: 3 Aligned Key Precision Spec Metrics */}
              <div className="grid grid-cols-3 divide-x divide-[var(--border)] border-b border-[var(--border)]">
                <div className="px-4 py-3.5 min-w-0">
                  <div className="font-mono-tech tabular-nums text-[20px] font-semibold text-[var(--text)] leading-none">
                    {totalScenarios}
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)] mt-1.5 truncate">
                    {t('heroCardStat2Suffix')}
                  </div>
                </div>
                <div className="px-4 py-3.5 min-w-0">
                  <div className="font-mono-tech tabular-nums text-[20px] font-semibold text-[var(--text)] leading-none">
                    1:1
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)] mt-1.5 truncate">
                    {t('heroCardMetricModelY')}
                  </div>
                </div>
                <div className="px-4 py-3.5 min-w-0">
                  <div className="font-mono-tech tabular-nums text-[20px] font-semibold text-[var(--accent)] leading-none">
                    10 Hz
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)] mt-1.5 truncate">
                    {t('heroCardStat3Label')}
                  </div>
                </div>
              </div>

              {/* Monochrome 1:1 Taiwan Junction + Model Y Vector Perception Strip (hairline CAD aesthetic, zero noise) */}
              <div className="relative h-[76px] border-b border-[var(--border)] px-4 flex items-center justify-between overflow-hidden">
                <svg
                  viewBox="0 0 360 76"
                  fill="none"
                  role="img"
                  aria-label={t('heroCardSvgAria')}
                  className="w-full h-full"
                >
                  {/* Intersection horizontal & vertical curb hairlines */}
                  <line x1="0" y1="18" x2="144" y2="18" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
                  <line x1="216" y1="18" x2="360" y2="18" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
                  <line x1="0" y1="58" x2="144" y2="58" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
                  <line x1="216" y1="58" x2="360" y2="58" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
                  <line x1="144" y1="0" x2="144" y2="18" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
                  <line x1="216" y1="0" x2="216" y2="18" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
                  <line x1="144" y1="58" x2="144" y2="76" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
                  <line x1="216" y1="58" x2="216" y2="76" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />

                  {/* Center lane dashed line & zebra ticks */}
                  <line x1="8" y1="38" x2="128" y2="38" stroke="currentColor" strokeOpacity="0.14" strokeDasharray="5 5" strokeWidth="1" />
                  <line x1="232" y1="38" x2="352" y2="38" stroke="currentColor" strokeOpacity="0.14" strokeDasharray="5 5" strokeWidth="1" />
                  <g stroke="currentColor" strokeOpacity="0.22" strokeWidth="2">
                    <line x1="136" y1="22" x2="136" y2="27" />
                    <line x1="136" y1="31" x2="136" y2="36" />
                    <line x1="136" y1="40" x2="136" y2="45" />
                    <line x1="136" y1="49" x2="136" y2="54" />
                    <line x1="224" y1="22" x2="224" y2="27" />
                    <line x1="224" y1="31" x2="224" y2="36" />
                    <line x1="224" y1="40" x2="224" y2="45" />
                    <line x1="224" y1="49" x2="224" y2="54" />
                  </g>

                  {/* Restrained TAD planned path & forward LiDAR arc */}
                  <path
                    d="M 102 47 C 160 47, 210 47, 298 47"
                    stroke="var(--accent)"
                    strokeOpacity="0.72"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                  <path
                    d="M 134 32 A 34 34 0 0 1 134 62"
                    stroke="var(--accent)"
                    strokeOpacity="0.34"
                    strokeWidth="1"
                  />
                  <path
                    d="M 154 26 A 54 54 0 0 1 154 68"
                    stroke="var(--accent)"
                    strokeOpacity="0.18"
                    strokeWidth="1"
                  />

                  {/* 1:1 Model Y Monochrome Silhouette (4.79 x 1.92 m proportion) */}
                  <rect
                    x="62"
                    y="39.5"
                    width="38"
                    height="15"
                    rx="5"
                    fill="var(--text)"
                    fillOpacity="0.10"
                    stroke="var(--text)"
                    strokeOpacity="0.75"
                    strokeWidth="1.2"
                  />
                  <rect
                    x="74"
                    y="42"
                    width="15"
                    height="10"
                    rx="2.5"
                    fill="var(--accent)"
                    fillOpacity="0.18"
                  />

                  {/* Opposing vehicle outline */}
                  <rect
                    x="252"
                    y="22"
                    width="34"
                    height="14"
                    rx="4"
                    stroke="currentColor"
                    strokeOpacity="0.34"
                    strokeWidth="1"
                  />

                  {/* Scale caption */}
                  <text
                    x="352"
                    y="70"
                    textAnchor="end"
                    fill="currentColor"
                    fillOpacity="0.48"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    4.79×1.92m · OBB OK
                  </text>
                </svg>
              </div>

              {/* Center: Clean 4-Scenario Quick-Launch Directory (zero nested inner borders, smooth hover slide) */}
              <div className="divide-y divide-[var(--border)]">
                {FEATURED_DOMAINS.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => onSelectScenario(item.code)}
                    className="group w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--accent-soft)] transition-colors duration-150 cursor-pointer"
                  >
                    <div className="flex items-baseline gap-3.5 min-w-0">
                      <span className="font-mono-tech tabular-nums text-[12px] font-semibold text-[var(--accent)] shrink-0">
                        {item.code}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold text-[var(--text)] truncate">
                          {isEn ? item.titleEn : item.titleZh}
                        </div>
                        <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate tabular-nums">
                          {isEn ? item.metaEn : item.metaZh}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all duration-150 shrink-0" />
                  </button>
                ))}
              </div>

              {/* Footer: Clean Single-Line Action Bar */}
              <button
                type="button"
                onClick={onJumpStage}
                className="group w-full px-5 py-3 border-t border-[var(--border)] flex items-center justify-between text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-150 cursor-pointer"
              >
                <span>{t('heroCardFooterAction')}</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0 group-hover:text-[var(--accent)] transition-colors duration-150" />
              </button>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Bottom 1:1 Metric Specification Strip (clear of bottom-right circular AI FAB) */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10 shrink-0">
        <div className="pt-5 border-t border-[var(--border)] flex flex-col lg:flex-row lg:items-end justify-between gap-5 lg:pr-14">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-8 gap-y-4 flex-1">
            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.1em] text-[var(--text-muted)] uppercase">
                {t('heroSpecScaleLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] font-medium text-[var(--text-data)] mt-1">
                {t('heroSpecScaleValue')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.1em] text-[var(--text-muted)] uppercase">
                {t('heroSpecGateLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] font-medium text-[var(--text-data)] mt-1">
                {t('heroSpecGateValue')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.1em] text-[var(--text-muted)] uppercase tabular-nums">
                {t('heroSpecScopeLabelPrefix')}
                {officialCount} + {researchCount}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] font-medium text-[var(--text-data)] mt-1">
                {officialCount} {t('heroSpecScopeCore')} · {researchCount} {t('heroSpecScopeExt')}
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.1em] text-[var(--text-muted)] uppercase">
                {t('heroSpecMatrixLabel')}
              </div>
              <div className="font-mono-tech tabular-nums text-[12px] font-medium text-[var(--text-data)] mt-1">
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
            <span className="relative w-px h-6 bg-[var(--border-strong)] overflow-hidden">
              <motion.span
                className="absolute top-0 left-0 w-px h-2.5 bg-[var(--accent)]"
                animate={{ y: [-10, 24] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
              />
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
