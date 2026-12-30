import { AutomotiveBlueprintSvg } from './AutomotiveBlueprintSvg';
import { MARBLE_ACCENT_TEXTURES, SCENARIO_3D_STILLS } from '../data/scenarioVisuals';
import { useT } from '../i18n/dict';
import type { ThemeMode } from '../types/tad';

export interface AboutPlatformSectionProps {
  theme: ThemeMode;
}

/**
 * 02. UNDERSTANDING TAD — Editorial Opening + Interleaved 3D Visual & 1:1 Scale Proof
 *
 * Pure architectural typography, massive whitespace, real 3D Taiwan traffic scene
 * paired with 1:1 Model Y technical blueprint. Zero generic card grids.
 */
export function AboutPlatformSection({ theme }: AboutPlatformSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';
  const marbleTexture =
    theme === 'dark' ? MARBLE_ACCENT_TEXTURES.dark : MARBLE_ACCENT_TEXTURES.light;
  const featureStill = SCENARIO_3D_STILLS.S30;

  const metrics = isEn
    ? [
        { value: '4.79 × 1.92 m', label: '2025 Model Y 1:1 vehicle anchor' },
        { value: '3.25 m / 3.00 m', label: 'Taiwan urban lane & freeway right shoulder' },
        { value: '40 × 4 Matrix', label: '160 rigid-body verified trajectories (0 overlap)' },
      ]
    : [
        { value: '4.79 × 1.92 m', label: '2025 Model Y 實車 1:1 比例' },
        { value: '3.25 m / 3.00 m', label: '市區車道與國道右側路肩基準' },
        { value: '40 × 4 矩陣', label: '160 組剛體零碰撞驗證軌跡' },
      ];

  return (
    <section
      id="about"
      data-testid="about-platform-section"
      className="bg-[var(--color-bg-secondary)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-[68px]"
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* TOP ASYMMETRIC EDITORIAL OPENING (7 cols Headline / 5 cols Plain-Language Purpose) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-end">
          <div className="lg:col-span-7 min-w-0">
            <div className="font-mono-tech text-[11.5px] tracking-[0.18em] uppercase text-[var(--color-gold)]">
              {isEn ? '02 · ABOUT TAD' : '02 · 認識 TAD'}
            </div>
            <h2
              className={`mt-4 font-display ${
                isEn ? 'font-semibold tracking-[-0.024em]' : 'font-medium tracking-[-0.01em]'
              } text-[clamp(1.75rem,2.75vw,2.45rem)] text-[var(--color-text-primary)] leading-[1.24]`}
            >
              {isEn ? (
                <>
                  A 1:1 road physics platform
                  <br className="hidden sm:inline" /> built for Taiwan streets.
                </>
              ) : (
                <>
                  專為台灣真實路況打造的
                  <br className="hidden sm:inline" />
                  1:1 物理模擬研究台。
                </>
              )}
            </h2>
          </div>

          <div className="lg:col-span-5 min-w-0 space-y-4">
            <p className="text-[15.5px] font-normal text-[var(--color-text-secondary)] leading-[1.82]">
              {isEn
                ? 'Overseas ADAS benchmarks rarely reflect Taiwan streets—two-stage scooter left-turn boxes, 3.05 m rural farm lanes, double-parked arterial bypasses, and dense market stalls.'
                : '歐美常見的測試基準很少涵蓋台灣真實的日常路況：機車兩段式待轉交織、3.05 m 極窄農路會車、路邊併排臨停繞越，以及傳統市集的高密度視線遮擋。'}
            </p>
            <p className="text-[15px] font-normal text-[var(--color-text-muted)] leading-[1.8]">
              {isEn
                ? 'TAD Taiwan brings 40 everyday conflicts into a 1:1 browser physics engine so drivers and researchers can inspect right-of-way friction and Level 2 boundaries without real-world risk.'
                : 'TAD 將這 40 種高頻路況搬進瀏覽器裡的 1:1 公制物理引擎，不必承擔實車上路風險，就能反覆觀察系統反應與 Level 2 輔助駕駛的真實極限。'}
            </p>
          </div>
        </div>

        {/* LOWER INTERLEAVED VISUAL & TECHNICAL SCALE BAND (7 cols Real 3D / 5 cols Blueprint & Metrics) */}
        <div className="mt-14 lg:mt-16 pt-12 border-t border-[var(--color-border)] grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left 7 Cols: Crisp Real 3D Simulation Scene */}
          <div className="lg:col-span-7 min-w-0">
            <div className="aspect-[16/10] w-full overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[#1B1E24]">
              <img
                src={featureStill.src}
                alt={isEn ? featureStill.altEn : featureStill.altZh}
                loading="lazy"
                className="w-full h-full object-cover object-center"
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--color-text-muted)]">
              <span className="font-mono-tech">
                {isEn ? featureStill.captionEn : featureStill.captionZh}
              </span>
              <span className="font-mono-tech tabular-nums">
                {isEn ? 'REAL-TIME 3D ENGINE' : '本專案真實 3D 模擬引擎'}
              </span>
            </div>
          </div>

          {/* Right 5 Cols: Localized 2px Marble Datum + 1:1 Engineering Blueprint + 3 Typographic Metrics */}
          <div className="lg:col-span-5 min-w-0 flex flex-col justify-between">
            <div className="border-t border-[var(--color-border)] bg-[var(--color-surface)]/75">
              {/* Restrained 2px Localized Marble Accent Rule */}
              <div
                aria-hidden="true"
                className="tad-marble-strip h-[2px] w-full opacity-60"
                style={{ backgroundImage: `url(${marbleTexture})` }}
              />
              <div className="px-4 py-4 border-x border-b border-[var(--color-border)]">
                <AutomotiveBlueprintSvg />
              </div>
            </div>

            <dl className="mt-6 divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
              {metrics.map((m) => (
                <div key={m.value} className="py-3.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5">
                  <dt className="font-mono-tech text-[14.5px] font-medium text-[var(--color-text-primary)] tabular-nums shrink-0">
                    {m.value}
                  </dt>
                  <dd className="text-[13px] font-normal text-[var(--color-text-secondary)] sm:text-right">
                    {m.label}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}
