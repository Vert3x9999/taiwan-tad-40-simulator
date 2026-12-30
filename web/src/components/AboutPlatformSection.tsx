import { AutomotiveBlueprintSvg } from './AutomotiveBlueprintSvg';
import { MARBLE_ACCENT_TEXTURES } from '../data/scenarioVisuals';
import { useT } from '../i18n/dict';
import type { ThemeMode } from '../types/tad';

export interface AboutPlatformSectionProps {
  theme: ThemeMode;
}

/**
 * 02. ABOUT TAD — Asymmetric Left-Narrative / Right-Engineering-Visual Layout
 *
 * Explains in plain language what TAD is, why it was built for Taiwan roads,
 * what it offers, and the real-world value of 3D road physics simulation.
 */
export function AboutPlatformSection({ theme }: AboutPlatformSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';
  const marbleTexture =
    theme === 'dark' ? MARBLE_ACCENT_TEXTURES.dark : MARBLE_ACCENT_TEXTURES.light;

  const answers = isEn
    ? [
        {
          label: 'Why Taiwan Needs Its Own Testbed',
          body: 'Overseas highway benchmarks rarely include two-stage scooter left-turn boxes, 3.05 m rural lanes, or dense market stalls protruding into active traffic. TAD brings those real daily conflicts into one browser.',
        },
        {
          label: 'What You Can Explore Here',
          body: '40 calibrated Taiwan scenarios built around the exact 4.79 × 1.92 m 2025 Model Y envelope, synchronized Taiwan traffic signals, weather physics, and an interactive TAD AI assistant.',
        },
        {
          label: 'Why 3D Road Physics Matters',
          body: 'By replaying critical seconds without real-world risk, drivers and educators can see exactly where perception degrades, why deadlocks form, and why Level 2 systems still require constant supervision.',
        },
      ]
    : [
        {
          label: '為什麼建立這個平台',
          body: '歐美常見的高速公路測試很難涵蓋台灣的日常路況——機車兩段式待轉、3.05 m 鄉間窄農路、路邊併排臨停與傳統市集人車混流。TAD 把這些高頻衝突搬進瀏覽器裡重現。',
        },
        {
          label: '平台實際提供什麼',
          body: '完整收錄 40 種台灣代表性路況、以 2025 Model Y（4.79 × 1.92 m）建立的 1:1 3D 實車模型、同步運作的台灣紅綠燈與方向燈物理，以及能直接解釋參數的 TAD AI 助理。',
        },
        {
          label: '道路物理模擬的價值',
          body: '不必承擔實車上路風險，就能反覆觀察系統在視線遮擋、天候惡化或對方拒讓時的反應極限，看懂為什麼現行 Level 2 輔助駕駛仍須由駕駛人全程監控。',
        },
      ];

  const specs = isEn
    ? [
        { label: 'Reference Vehicle', value: '4.79 × 1.92 m', note: '2025 Model Y 1:1 GLB' },
        { label: 'Urban / Freeway', value: '3.25 / 3.00 m', note: 'Standard lane & right shoulder' },
        { label: 'Reproducible Matrix', value: '40 × 4', note: '160 verified simulation runs' },
        { label: 'Physics Gate', value: '0 Overlap', note: 'Strict rigid-body verification' },
      ]
    : [
        { label: '基準實車尺度', value: '4.79 × 1.92 m', note: '2025 Model Y 1:1 公制' },
        { label: '道路工程基準', value: '3.25 / 3.00 m', note: '市區車道與國道右側路肩' },
        { label: '可重現實驗矩陣', value: '40 × 4', note: '160 組公開基準軌跡' },
        { label: '剛體幾何驗收', value: '0 碰撞越界', note: 'OBB 與道路多邊形檢核' },
      ];

  return (
    <section
      id="about"
      data-testid="about-platform-section"
      className="bg-[var(--color-bg-secondary)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-14"
    >
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
          {/* LEFT 6 COLUMNS: Plain-Language Editorial Narrative */}
          <div className="lg:col-span-6 min-w-0">
            <div className="font-mono-tech text-[11px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
              {isEn ? '02 · ABOUT TAD' : '02 · 認識 TAD 平台'}
            </div>

            <h2
              className={`mt-4 ${
                isEn ? 'font-display' : 'font-editorial-serif'
              } font-medium text-[clamp(1.75rem,2.9vw,2.5rem)] text-[var(--color-text-primary)] leading-[1.26] tracking-[-0.015em]`}
            >
              {isEn
                ? 'A plain-sight 3D laboratory for everyday Taiwan road risks.'
                : '為台灣真實路況打造的 3D 道路物理研究平台。'}
            </h2>

            <p className="mt-5 text-[15.5px] font-normal text-[var(--color-text-secondary)] leading-[1.82] max-w-[54ch]">
              {isEn
                ? 'TAD Taiwan turns complicated right-of-way conflicts into clear, measurable 3D scenes—built for drivers, road-safety educators, and mobility researchers alike.'
                : 'TAD Taiwan 是一個免費開放的線上道路物理模擬工作台，把台灣街頭最容易發生誤判與事故的瞬間，轉化為所有人都能直覺操作、量測與理解的 3D 實景。'}
            </p>

            {/* Open Typographic Narrative Ledger (Zero Boxed Cards) */}
            <div className="mt-10 divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
              {answers.map((item, idx) => (
                <div key={item.label} className="py-6 grid grid-cols-12 gap-4 items-start">
                  <span className="col-span-2 sm:col-span-1 font-mono-tech text-[12px] text-[var(--color-gold)] tabular-nums pt-0.5">
                    0{idx + 1}
                  </span>
                  <div className="col-span-10 sm:col-span-11 min-w-0">
                    <h3 className="text-[16px] font-medium text-[var(--color-text-primary)] leading-snug">
                      {item.label}
                    </h3>
                    <p className="mt-2 text-[14px] font-normal text-[var(--color-text-secondary)] leading-[1.8]">
                      {item.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* RIGHT 6 COLUMNS: Localized Stone Spec Plaque + 1:1 Engineering Blueprint + Baseline Metrics */}
          <div className="lg:col-span-6 min-w-0 lg:pt-4">
            <div className="border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden rounded-[6px]">
              {/* Localized Marble Brand Accent Header (Restrained Brand Inlay Only) */}
              <div
                className="tad-marble-strip px-5 py-3.5 border-b border-[var(--color-border)] flex items-center justify-between gap-3"
                style={{
                  backgroundImage:
                    theme === 'dark'
                      ? `linear-gradient(90deg, rgba(17,18,20,0.82), rgba(17,18,20,0.72)), url(${marbleTexture})`
                      : `linear-gradient(90deg, rgba(249,248,245,0.86), rgba(249,248,245,0.74)), url(${marbleTexture})`,
                }}
              >
                <span className="font-mono-tech text-[11px] tracking-[0.16em] uppercase text-[var(--color-gold)]">
                  {isEn ? '1:1 METRIC VEHICLE ANCHOR' : '1:1 公制實車尺寸基準'}
                </span>
                <span className="font-mono-tech text-[11px] text-[var(--color-text-secondary)] tabular-nums">
                  4.79 × 1.92 × 1.62 m
                </span>
              </div>

              {/* Clean Technical Elevation & Plan Blueprint */}
              <div className="px-4 py-5 bg-[var(--color-surface)]">
                <AutomotiveBlueprintSvg />
              </div>

              {/* 2×2 Architectural Datum Grid */}
              <div className="grid grid-cols-2 border-t border-[var(--color-border)] divide-x divide-y divide-[var(--color-border)] bg-[var(--color-bg-secondary)]/55">
                {specs.map((row) => (
                  <div key={row.label} className="p-4 sm:p-5 min-w-0">
                    <div className="text-[11.5px] font-normal text-[var(--color-text-muted)]">
                      {row.label}
                    </div>
                    <div className="mt-1.5 font-mono-tech text-[16px] sm:text-[17px] font-medium text-[var(--color-text-primary)] tabular-nums">
                      {row.value}
                    </div>
                    <div className="mt-1 text-[11.5px] text-[var(--color-text-secondary)] leading-snug">
                      {row.note}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
