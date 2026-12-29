import { AutomotiveBlueprintSvg } from './AutomotiveBlueprintSvg';
import { useT } from '../i18n/dict';

export function AboutPlatformSection() {
  const { locale } = useT();
  const isEn = locale === 'en';

  const pillars = isEn
    ? [
        {
          num: '01',
          title: 'Why Taiwan Needs Its Own 40 Scenarios',
          body: 'Overseas highway benchmarks rarely capture Taiwan’s daily friction: two-stage scooter left-turn boxes, 3.05 m rural farm lanes, double-parked arterial bypasses, and dense night-market occlusion.',
        },
        {
          num: '02',
          title: '1:1 Metric Fidelity Over Schematic Guesswork',
          body: 'Every road width, curb setback, signal cantilever, and vehicle envelope is anchored to real metric specs—starting from a 4.79 × 1.92 m 2025 Model Y public dimension anchor and a 3.00 m freeway rightmost shoulder.',
        },
        {
          num: '03',
          title: 'Making Level 2 Boundaries Tangible',
          body: 'Adjust detection rate, signal misread rate, eHMI intent lighting, weather, and opponent attitude to observe how TTC and deadlock risk shift—and where human supervision remains irreplaceable.',
        },
      ]
    : [
        {
          num: '01',
          title: '為什麼需要台灣專屬的 40 種道路情境？',
          body: '歐美以寬闊幹道與高速巡航為主的測試基準，難以涵蓋台灣日常高頻衝突：機車兩段式待轉交織、3.05 m 極窄農路會車、路邊併排臨停繞越與傳統市集高密度盲區混流。',
        },
        {
          num: '02',
          title: '以 1:1 真實公制尺度取代示意動畫',
          body: '所有車道寬度、號誌位置與車輛體積皆依台灣道路工程基準建立：以 2025 Model Y（4.79 × 1.92 m）為公開物理尺寸基準車型，對齊市區 3.25 m 車道與國道右側 3.00 m 路肩，避免比例失真誤判空間感。',
        },
        {
          num: '03',
          title: '直覺觀察 Level 2 邊界與風險變化',
          body: '在 3D 舞台即時調整偵測率、誤讀率、eHMI 禮讓訊號、天候與對方態度，直接看見最小 TTC、死鎖機率與煞車距離的物理變化，理解為何輔助駕駛仍須駕駛人全程監控。',
        },
      ];

  const ledgerRows = isEn
    ? [
        { label: 'Reference Vehicle Benchmark', value: '4.79 × 1.92 × 1.62', unit: 'm', note: '2025 Model Y public metric dimensions (1:1 GLB)' },
        { label: 'Freeway Right Shoulder', value: '3.00', unit: 'm', note: 'Beside 3.65 m mainline lanes' },
        { label: 'Urban Standard Lane', value: '3.25', unit: 'm', note: 'Symmetric center=0 & 4-corner turn boxes' },
        { label: 'Evaluation Matrix', value: '40 × 4', unit: 'runs', note: '160 reproducible policy trajectories' },
        { label: 'Physics Hard Gate', value: '0 / 0', unit: 'err', note: 'Zero OBB overlap & zero off-road excursion' },
        { label: 'Legal Scope', value: 'Level 2', unit: '', note: 'Supervised ADAS — driver fully liable' },
      ]
    : [
        { label: '公開尺寸基準車型', value: '4.79 × 1.92 × 1.62', unit: 'm', note: '2025 Model Y 公開物理尺度（1:1 GLB）' },
        { label: '國道右側路肩基準', value: '3.00', unit: 'm', note: '對應 3.65 m 主線車道與門架退縮' },
        { label: '市區標準車道寬度', value: '3.25', unit: 'm', note: '對稱切分＋標準 4 角機車待轉區' },
        { label: '完整評測實驗矩陣', value: '40 × 4', unit: '組', note: '40 情境 × 4 種協商策略（160 組可重現）' },
        { label: '幾何物理驗證門檻', value: '0 / 0', unit: '違規', note: 'Shapely OBB 零碰撞重疊、零離道越界' },
        { label: '台灣現行法規定位', value: 'Level 2', unit: '', note: '駕駛輔助系統，駕駛人負完全法律責任' },
      ];

  return (
    <section
      id="about"
      data-testid="about-platform-section"
      className="tad-mineral-grain bg-[var(--bg-canvas-alt)] py-20 lg:py-24 border-b border-[var(--border-default)] scroll-mt-16"
    >
      <div className="relative z-10 max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-start">
          {/* Left 6 Columns: Editorial Narrative (Zero Generic Cards) */}
          <div className="lg:col-span-6 min-w-0">
            <div className="font-mono-tech text-[11px] tracking-[0.16em] uppercase text-[var(--accent-metallic)]">
              {isEn ? '01 // About the Platform' : '01 // 認識平台'}
            </div>
            <h2 className="font-editorial-serif text-[clamp(1.65rem,2.7vw,2.15rem)] text-[var(--text-primary)] mt-3 leading-[1.26]">
              {isEn
                ? 'Built to make Taiwan’s complex road interactions readable at a glance.'
                : '把台灣最複雜的路況交互，轉化為看得見的空間物理。'}
            </h2>
            <p className="mt-4 text-[14.5px] text-[var(--text-secondary)] leading-[1.8] max-w-[52ch]">
              {isEn
                ? 'TAD Taiwan is an independent road-safety and ADAS spatial research workbench. Whether you are a driver curious about Level 2 limits, an educator, or a transport reviewer, you can inspect real metric geometry and test edge cases directly in the browser.'
                : 'TAD Taiwan 是一個獨立建置的台灣道路工程尺度與 3D 物理模擬研究平台。無論你是想了解輔助駕駛極限的一般車主、道安教育者或交通研究者，都能在瀏覽器直接觀察路權互動與極端風險。'}
            </p>

            {/* Hairline Editorial Numbered List (Champagne Precision Indices) */}
            <div
              className="mt-8 divide-y divide-[var(--border-subtle)]"
              style={{ borderTop: '1px solid var(--accent-metallic-hairline)' }}
            >
              {pillars.map((item) => (
                <div key={item.num} className="py-5 grid grid-cols-12 gap-4 items-start">
                  <span className="col-span-2 sm:col-span-1 font-mono-tech text-[12px] font-semibold text-[var(--accent-metallic)] tabular-nums pt-0.5">
                    {item.num}
                  </span>
                  <div className="col-span-10 sm:col-span-11 min-w-0">
                    <h3 className="text-[15px] font-semibold text-[var(--text-primary)] leading-snug">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-[13.5px] text-[var(--text-secondary)] leading-[1.75]">
                      {item.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right 6 Columns: 1:1 Automotive CAD Blueprint + Metric Engineering Ledger */}
          <div className="lg:col-span-6 min-w-0 lg:pt-4">
            <div className="tad-marble-panel tad-specular-top rounded-[14px] overflow-hidden">
              <AutomotiveBlueprintSvg />

              <div className="px-5 py-3 border-b border-[var(--border-default)] flex items-center justify-between gap-3 bg-[var(--bg-surface)]">
                <span className="font-mono-tech text-[11px] tracking-[0.14em] uppercase text-[var(--accent-metallic)]">
                  {isEn ? 'Metric Engineering Baseline' : '平台物理與工程基準表'}
                </span>
                <span className="font-mono-tech text-[10.5px] text-[var(--status-safe)] tabular-nums">
                  1:1 METRIC · VERIFIED
                </span>
              </div>

              <div className="divide-y divide-[var(--border-subtle)]">
                {ledgerRows.map((row) => (
                  <div
                    key={row.label}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5 sm:gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text-primary)]">
                        {row.label}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5">
                        {row.note}
                      </div>
                    </div>
                    <div className="font-mono-tech text-[14.5px] font-semibold text-[var(--text-primary)] tabular-nums whitespace-nowrap shrink-0">
                      {row.value}
                      {row.unit && (
                        <span className="text-[11px] font-normal text-[var(--text-muted)] ml-1">
                          {row.unit}
                        </span>
                      )}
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
