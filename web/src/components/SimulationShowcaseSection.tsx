import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { SCENARIO_3D_STILLS, SIM_TELEMETRY_3D_STILL } from '../data/scenarioVisuals';
import { useT } from '../i18n/dict';

export interface SimulationShowcaseSectionProps {
  onSelectScenario: (code: string) => void;
  onStartSimulator: () => void;
}

interface CapabilityItem {
  id: string;
  num: string;
  code: string;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  paramsZh: string;
  paramsEn: string;
  image: {
    src: string;
    altZh: string;
    altEn: string;
  };
}

const CAPABILITIES: readonly CapabilityItem[] = [
  {
    id: 'perception',
    num: '01',
    code: 'S01',
    titleZh: '3D 道路與交通號誌',
    titleEn: '3D Roads & Traffic Signals',
    summaryZh: '同步運作的三至五燈台灣懸臂號誌、停止線、機車停等區與 OBB 剛體包絡線。',
    summaryEn: 'Synchronized 3–5 aspect Taiwan cantilever signals, scooter stop boxes, and rigid-body OBB envelopes.',
    paramsZh: '號誌同步 · OBB 包絡 · 視線盲區',
    paramsEn: 'Live Signals · OBB Bounds · Blind Spots',
    image: SIM_TELEMETRY_3D_STILL,
  },
  {
    id: 'weather',
    num: '02',
    code: 'S15',
    titleZh: '天候光影與摩擦物理',
    titleEn: 'Weather, Lighting & Grip',
    summaryZh: '即時切換晴朗、暴雨與濃霧，驅動能見度霧效、濕滑反光與右側 3.00 m 路肩對照。',
    summaryEn: 'Switch Clear, Downpour, or Dense Fog to alter fog density, wet asphalt grip, and 3.00 m shoulder clearance.',
    paramsZh: '晴朗 / 暴雨 / 濃霧 · 黃昏眩光',
    paramsEn: 'Clear / Rain / Fog · Dusk Glare',
    image: SCENARIO_3D_STILLS.S15,
  },
  {
    id: 'controls',
    num: '03',
    code: 'S25',
    titleZh: '車輛動態與感測參數',
    titleEn: 'Dynamics & Sensor Controls',
    summaryZh: '直接拉動偵測率、誤讀率、eHMI 覆寫與事故封道等級，即時觀察煞停與繞道差異。',
    summaryEn: 'Tune detection rate, misread probability, eHMI override, and crash severity to observe live bypass behavior.',
    paramsZh: '偵測率 / 誤讀率 · eHMI · 輕中重事故',
    paramsEn: 'Detect / Misread · eHMI · Crash Severity',
    image: SCENARIO_3D_STILLS.S25,
  },
  {
    id: 'results',
    num: '04',
    code: 'S40',
    titleZh: '多重視角與模擬結果',
    titleEn: 'Multi-Optics & Live Telemetry',
    summaryZh: '自由切換 2D、2.5D 與 3D FSD 視角，搭配最小 TTC 衝突慢播與即時安全淨距讀數。',
    summaryEn: 'Switch 2D, 2.5D, and 3D FSD cameras with automatic minimum-TTC slow-motion and live clearance readouts.',
    paramsZh: '2D / 2.5D / FSD · 衝突慢播 · 對方拒讓',
    paramsEn: '2D / 2.5D / FSD · Auto Slow-Mo · Non-Yield',
    image: SCENARIO_3D_STILLS.S40,
  },
];

/**
 * 03. SIMULATION EXPERIENCE — Full-Width Media Narrative + Borderless 4-Column Capability Ledger
 *
 * Distinct visual cadence from Section 02: expansive full-bleed 3D workbench frame
 * above a pure Swiss hairline 4-column interactive control strip (zero boxed cards).
 */
export function SimulationShowcaseSection({
  onSelectScenario,
  onStartSimulator,
}: SimulationShowcaseSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';
  const [activeId, setActiveId] = useState<string>(CAPABILITIES[0].id);

  const activeCap = CAPABILITIES.find((c) => c.id === activeId) ?? CAPABILITIES[0];

  return (
    <section
      id="simulation"
      data-testid="simulation-showcase-section"
      className="bg-[var(--color-bg)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-[68px]"
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Clean Editorial Header Row */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-[66ch]">
            <div className="font-mono-tech text-[11.5px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
              {isEn ? '03 · SIMULATION EXPERIENCE' : '03 · 模擬體驗與即時操作'}
            </div>
            <h2
              className={`mt-4 font-display ${
                isEn ? 'font-medium' : 'font-normal'
              } text-[clamp(1.85rem,3vw,2.65rem)] text-[var(--color-text-primary)] leading-[1.24] tracking-[-0.02em]`}
            >
              {isEn ? (
                <>
                  Adjust conditions in real time.
                  <br className="hidden sm:inline" /> Watch physical outcomes shift.
                </>
              ) : (
                <>
                  親手調整道路與感測條件，
                  <br className="hidden sm:inline" />
                  直接驗證物理結果。
                </>
              )}
            </h2>
          </div>

          <button
            type="button"
            onClick={onStartSimulator}
            className="self-start lg:self-end inline-flex items-center gap-2 h-10 px-5 rounded-[3px] border border-[var(--color-border-strong)] text-[13.5px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer shrink-0"
          >
            <span>{isEn ? 'Open 3D Workbench' : '開啟 3D 模擬工作台'}</span>
            <ArrowUpRight className="w-4 h-4 shrink-0" />
          </button>
        </div>

        {/* REVERSED ASYMMETRIC STAGE: Uncropped 16:10 3D Viewport Left (8 cols) + Hairline Capability Controls Right (4 cols) */}
        <div className="mt-10 pt-10 border-t border-[var(--color-border)] grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <div className="lg:col-span-8 min-w-0">
            <div
              onClick={() => onSelectScenario(activeCap.code)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectScenario(activeCap.code);
                }
              }}
              aria-label={`${activeCap.code} ${isEn ? activeCap.titleEn : activeCap.titleZh}`}
              className="relative w-full aspect-[16/10] overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[#1B1E24] cursor-pointer group"
            >
              <AnimatePresence mode="wait">
                <motion.img
                  key={activeCap.id}
                  src={activeCap.image.src}
                  alt={isEn ? activeCap.image.altEn : activeCap.image.altZh}
                  loading="lazy"
                  initial={{ opacity: 0.4, scale: 1.01 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0.4 }}
                  transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full h-full object-cover object-center group-hover:scale-[1.012] transition-transform duration-500"
                />
              </AnimatePresence>
            </div>
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--color-text-muted)]">
              <span className="font-mono-tech">
                {activeCap.code} · {isEn ? activeCap.paramsEn : activeCap.paramsZh}
              </span>
              <button
                type="button"
                data-testid={`sim-showcase-launch-${activeCap.code}`}
                onClick={() => onSelectScenario(activeCap.code)}
                className="inline-flex items-center gap-1 font-medium text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors cursor-pointer"
              >
                <span>{isEn ? `Try ${activeCap.code} Live` : `進入 ${activeCap.code} 實測`}</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>

          {/* RIGHT 4-COLUMN BORDERLESS CAPABILITY LEDGER (Zero Boxed Cards) */}
          <div className="lg:col-span-4 min-w-0 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            {CAPABILITIES.map((cap) => {
              const selected = cap.id === activeCap.id;
              return (
                <div key={cap.id} className="relative py-5">
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-[-1px] inset-x-0 h-[2px] bg-[var(--color-brand-orange)]"
                    />
                  )}
                  <button
                    type="button"
                    data-testid={`sim-cap-${cap.id}`}
                    aria-pressed={selected}
                    onClick={() => setActiveId(cap.id)}
                    className="w-full text-left cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono-tech text-[11.5px] tabular-nums">
                      <span
                        className={
                          selected
                            ? 'text-[var(--color-brand-orange)] font-medium'
                            : 'text-[var(--color-gold)]'
                        }
                      >
                        {cap.num}
                      </span>
                      <span className="text-[var(--color-text-muted)]">{cap.code}</span>
                    </div>
                    <h3
                      className={`mt-2 text-[16px] leading-snug transition-colors ${
                        selected
                          ? 'font-medium text-[var(--color-text-primary)]'
                          : 'font-normal text-[var(--color-text-secondary)] group-hover:text-[var(--color-text-primary)]'
                      }`}
                    >
                      {isEn ? cap.titleEn : cap.titleZh}
                    </h3>
                    <p className="mt-2 text-[13.5px] font-normal text-[var(--color-text-secondary)] leading-[1.74]">
                      {isEn ? cap.summaryEn : cap.summaryZh}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
