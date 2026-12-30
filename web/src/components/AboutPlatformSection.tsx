import { AutomotiveBlueprintSvg } from './AutomotiveBlueprintSvg';
import { useT } from '../i18n/dict';

/**
 * Storytelling Band 1 — Full-Width Engineering Manifesto & 1:1 Scale Blueprint
 * Open architectural composition with massive purposeful whitespace and zero boxed cards.
 */
export function AboutPlatformSection() {
  const { locale } = useT();
  const isEn = locale === 'en';

  const pillars = isEn
    ? [
        {
          num: '01',
          title: 'Taiwan-Native 40 Scenarios',
          body: 'Captures everyday Taiwan friction absent from overseas highway suites: two-stage scooter left-turn boxes, 3.05 m rural farm lanes, double-parked arterial bypasses, and dense market occlusion.',
        },
        {
          num: '02',
          title: '1:1 Metric Road Fidelity',
          body: 'Every lane width, curb setback, signal cantilever, and vehicle envelope is calibrated to real metric engineering specs—anchored on the 4.79 × 1.92 m 2025 Model Y and 3.00 m freeway right shoulder.',
        },
        {
          num: '03',
          title: 'Observable Level 2 Boundaries',
          body: 'Tune detection rate, misread probability, eHMI intent lighting, weather, and opponent attitude to watch TTC, clearance, and deadlock risk evolve in real time.',
        },
      ]
    : [
        {
          num: '01',
          title: '台灣專屬的 40 種真實路況',
          body: '補足歐美高速測試基準難以涵蓋的台灣日常衝突：機車兩段式待轉交織、3.05 m 極窄農路會車、路邊併排臨停繞越與傳統市集高密度遮擋盲區。',
        },
        {
          num: '02',
          title: '1:1 真實公制道路尺度',
          body: '全站車道寬度、號誌位置與車身輪廓皆依台灣道路工程基準建立：以 2025 Model Y（4.79 × 1.92 m）為物理基準車型，嚴格對齊市區 3.25 m 車道與國道右側 3.00 m 路肩。',
        },
        {
          num: '03',
          title: '看得見的 Level 2 物理邊界',
          body: '即時調整偵測率、誤讀率、eHMI 訊號、天候與對方態度，直接觀察最小 TTC、安全淨距與死鎖機率的真實變化，理解為何輔助駕駛仍須全程監控。',
        },
      ];

  const specs = isEn
    ? [
        { label: 'Reference Vehicle', value: '4.79 × 1.92 m', note: '2025 Model Y 1:1 GLB' },
        { label: 'Urban Lane', value: '3.25 m', note: '4-corner scooter turn box' },
        { label: 'Freeway Shoulder', value: '3.00 m', note: 'Rightmost beside 3.65 m lane' },
        { label: 'Policy Matrix', value: '40 × 4', note: '160 reproducible runs' },
        { label: 'Collision Gate', value: '0 / 0', note: 'Zero OBB overlap verified' },
        { label: 'Legal Scope', value: 'Level 2', note: 'Driver-supervised ADAS' },
      ]
    : [
        { label: '基準車型比例', value: '4.79 × 1.92 m', note: '2025 Model Y 實車 1:1' },
        { label: '市區標準車道', value: '3.25 m', note: '對稱切分與 4 角待轉區' },
        { label: '國道右側路肩', value: '3.00 m', note: '對應 3.65 m 主線車道' },
        { label: '評測實驗矩陣', value: '40 × 4', note: '160 組可重現軌跡' },
        { label: '幾何物理驗證', value: '0 / 0', note: 'Shapely OBB 零碰撞越界' },
        { label: '現行法規定位', value: 'Level 2', note: '駕駛人負完全監控責任' },
      ];

  return (
    <section
      id="about"
      data-testid="about-platform-section"
      className="bg-[var(--color-bg-secondary)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-14"
    >
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8">
        {/* Top Monumental Editorial Statement */}
        <div className="max-w-[780px]">
          <div className="font-mono-tech text-[11px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
            {isEn ? '01 · PLATFORM POSITIONING' : '01 · 平台定位與實車尺度'}
          </div>
          <h2 className="mt-4 font-display font-medium text-[clamp(1.85rem,3.3vw,2.75rem)] text-[var(--color-text-primary)] leading-[1.2] tracking-[-0.02em]">
            {isEn
              ? 'Turning Taiwan’s most complex road interactions into observable spatial physics.'
              : '把台灣最複雜的路況交互，轉化為看得見的空間物理。'}
          </h2>
          <p className="mt-5 text-[15.5px] font-normal text-[var(--color-text-secondary)] leading-[1.82] max-w-[58ch]">
            {isEn
              ? 'TAD Taiwan is an independent spatial physics and ADAS boundary research workbench—built so drivers, educators, and engineers can inspect metric right-of-way conflicts directly in the browser.'
              : 'TAD Taiwan 是一個獨立建置的台灣道路工程尺度與 3D 物理模擬研究台，讓一般車主、道安教育者與研究者能在瀏覽器中直接量測路權互動與輔助駕駛極限。'}
          </p>
        </div>

        {/* Centerpiece: Full-Width Open 1:1 Automotive Engineering Blueprint (Zero Box Chrome) */}
        <div className="mt-14 lg:mt-16 border-y border-[var(--color-border)] bg-[var(--color-surface)]/60">
          <AutomotiveBlueprintSvg />
        </div>

        {/* Open 3-Column Engineering Pillars (Zero Cards) */}
        <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-10 lg:gap-14">
          {pillars.map((item) => (
            <div key={item.num} className="min-w-0">
              <div className="font-mono-tech text-[12px] font-medium text-[var(--color-gold)] tabular-nums">
                {item.num}
              </div>
              <h3 className="mt-3 text-[17px] font-medium text-[var(--color-text-primary)] leading-snug">
                {item.title}
              </h3>
              <p className="mt-2.5 text-[14px] font-normal text-[var(--color-text-secondary)] leading-[1.78]">
                {item.body}
              </p>
            </div>
          ))}
        </div>

        {/* Quiet 6-Column Horizontal Metric Baseline Strip */}
        <div className="mt-16 pt-10 border-t border-[var(--color-border)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-6">
          {specs.map((row) => (
            <div key={row.label} className="min-w-0">
              <div className="text-[11.5px] font-normal text-[var(--color-text-muted)]">
                {row.label}
              </div>
              <div className="mt-1.5 font-mono-tech text-[18px] font-medium text-[var(--color-text-primary)] tabular-nums tracking-[-0.01em]">
                {row.value}
              </div>
              <div className="mt-1 text-[11.5px] text-[var(--color-text-secondary)] leading-snug">
                {row.note}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
