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
  controlsZh: string[];
  controlsEn: string[];
  image: {
    src: string;
    altZh: string;
    altEn: string;
    captionZh: string;
    captionEn: string;
  };
}

const CAPABILITIES: readonly CapabilityItem[] = [
  {
    id: 'perception',
    num: '01',
    code: 'S01',
    titleZh: '感測靈敏度、號誌與物理圖層',
    titleEn: 'Perception, Signals & Physics Layers',
    summaryZh:
      '自由調整偵測率、誤讀率與 eHMI 外部溝通燈號，並即時開關導引路徑帶、OBB 安全包絡線與視線盲區，直接觀察紅綠燈切換與最小 TTC 變化。',
    summaryEn:
      'Tune detection rate, misread probability, and eHMI intent lighting while toggling guidance ribbons, OBB safety envelopes, and blind-spot wedges under live Taiwan traffic signals.',
    controlsZh: ['偵測率 / 誤讀率滑桿', 'eHMI 覆寫', 'OBB 包絡 / 視線盲區'],
    controlsEn: ['Detection / Misread Sliders', 'eHMI Override', 'OBB & Blind-Spot Layers'],
    image: SIM_TELEMETRY_3D_STILL,
  },
  {
    id: 'weather',
    num: '02',
    code: 'S15',
    titleZh: '天候光影覆寫與國道路肩基準',
    titleEn: 'Weather Overrides & Freeway Shoulder',
    summaryZh:
      '一鍵切換晴朗、暴雨或濃霧，實際驅動 3D 場景的光照色溫、能見度霧效與路面濕滑反光，同時驗證 3.65 m 國道主線與最右側 3.00 m 路肩邊界。',
    summaryEn:
      'Switch between Clear, Downpour, and Dense Fog to drive real 3D lighting, fog density, and wet asphalt reflections beside the 3.65 m mainline and 3.00 m right shoulder.',
    controlsZh: ['晴朗 / 暴雨 / 濃霧切換', '黃昏眩光物理', '3.00 m 右側路肩'],
    controlsEn: ['Clear / Rain / Fog', 'Dusk Glare Physics', '3.00 m Right Shoulder'],
    image: SCENARIO_3D_STILLS.S15,
  },
  {
    id: 'optics',
    num: '03',
    code: 'S31',
    titleZh: '三重視角切換與衝突自動慢播',
    titleEn: 'Three Camera Optics & Conflict Slow-Mo',
    summaryZh:
      '在 2D 工程俯視、2.5D 自由環繞與 3D FSD 追尾視角之間平滑切換，搭配最小 TTC 區段自動降速慢播，清晰檢視市集遮擋與方向燈連動細節。',
    summaryEn:
      'Glide smoothly between 2D Top-Down, 2.5D Free Orbit, and 3D FSD Chase cameras with automatic slow-motion across minimum-TTC conflict windows.',
    controlsZh: ['2D / 2.5D / FSD 視角', '衝突自動慢播', '0.25x–2.0x 時間軸'],
    controlsEn: ['2D / 2.5D / FSD Optics', 'Auto Conflict Slow-Mo', '0.25x–2.0x Scrubber'],
    image: SCENARIO_3D_STILLS.S31,
  },
  {
    id: 'matrix',
    num: '04',
    code: 'S40',
    titleZh: '專屬場域參數與破局策略對照',
    titleEn: 'Scenario-Specific Parameter Matrix',
    summaryZh:
      '依不同路況解鎖專屬變因：農路會車切換「對方配合／對方拒讓」驗證倒車退讓，事故路段切換輕中重封道等級，市集則支援早市與夜市時段切換。',
    summaryEn:
      'Unlock authentic per-scenario variables: yielding vs. non-yielding backoff on 3.05 m farm lanes, minor-to-severe crash closures, and morning vs. night market lighting.',
    controlsZh: ['對方配合 / 拒讓分支', '輕／中／重事故封道', '早市 / 夜市光照'],
    controlsEn: ['Yield / Non-Yield Branch', 'Crash Closure Severity', 'Morning / Night Market'],
    image: SCENARIO_3D_STILLS.S40,
  },
];

/**
 * 03. THE SIMULATION — Reversed Asymmetric Visual-Left / Interactive-Controls-Right Band
 *
 * Shows real 3D simulator captures alongside the actual adjustable parameters so
 * visitors understand what they can manipulate before entering the workbench.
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
      className="bg-[var(--color-bg)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-14"
    >
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8">
        {/* Section Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-[64ch]">
            <div className="font-mono-tech text-[11px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
              {isEn ? '03 · THE SIMULATION' : '03 · 3D 物理模擬工作台'}
            </div>
            <h2
              className={`mt-4 ${
                isEn ? 'font-display' : 'font-editorial-serif'
              } font-medium text-[clamp(1.75rem,2.9vw,2.5rem)] text-[var(--color-text-primary)] leading-[1.26] tracking-[-0.015em] [text-wrap:balance]`}
            >
              {isEn
                ? 'Not a pre-baked video. Adjust real conditions and watch outcomes shift.'
                : '不只是觀看動畫——親手調整條件，即時觀察物理結果變化。'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onStartSimulator}
            className="self-start lg:self-end inline-flex items-center gap-2 h-10 px-5 rounded-[4px] border border-[var(--color-border-strong)] text-[13.5px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer shrink-0"
          >
            <span>{isEn ? 'Open Live Workbench' : '直接開啟 3D 工作台'}</span>
            <ArrowUpRight className="w-4 h-4 shrink-0" />
          </button>
        </div>

        {/* REVERSED ASYMMETRIC STAGE: Visual Left (7 cols) + Interactive Capability Accordion/Tabs Right (5 cols) */}
        <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* LEFT 7 COLUMNS: Large Real-Engine 3D Frame */}
          <div className="lg:col-span-7 min-w-0">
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
              className="relative aspect-[16/10] w-full rounded-[6px] overflow-hidden border border-[var(--color-border)] bg-[#14171E] cursor-pointer group"
            >
              <AnimatePresence mode="wait">
                <motion.img
                  key={activeCap.id}
                  src={activeCap.image.src}
                  alt={isEn ? activeCap.image.altEn : activeCap.image.altZh}
                  loading="lazy"
                  initial={{ opacity: 0.35, scale: 1.01 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0.35 }}
                  transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full h-full object-cover object-center group-hover:scale-[1.015] transition-transform duration-500"
                />
              </AnimatePresence>

              {/* Viewport-Native Bottom Caption Strip */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4 sm:p-5 bg-gradient-to-t from-black/75 via-black/35 to-transparent flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-mono-tech text-[11px] text-[#C2B295] tabular-nums">
                    {activeCap.code} · LIVE 3D ENGINE CAPTURE
                  </div>
                  <div className="mt-0.5 text-[13.5px] text-[#F2EFEA] font-normal">
                    {isEn ? activeCap.image.captionEn : activeCap.image.captionZh}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 font-mono-tech text-[11px] text-[#F2EFEA] bg-black/55 backdrop-blur-sm border border-white/15 px-2.5 py-1 rounded-[3px]">
                  {isEn ? 'LAUNCH' : '啟動實測'} ↗
                </span>
              </div>
            </div>

            {/* Active Adjustable Control Tags */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[var(--color-text-secondary)]">
                {(isEn ? activeCap.controlsEn : activeCap.controlsZh).map((ctrl) => (
                  <span key={ctrl} className="inline-flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-brand-orange)]" />
                    <span>{ctrl}</span>
                  </span>
                ))}
              </div>
              <button
                type="button"
                data-testid={`sim-showcase-launch-${activeCap.code}`}
                onClick={() => onSelectScenario(activeCap.code)}
                className="inline-flex items-center gap-1 font-medium text-[var(--color-brand-orange)] hover:text-[var(--color-brand-orange-hover)] transition-colors cursor-pointer"
              >
                <span>
                  {isEn ? `Try ${activeCap.code} Now` : `進入 ${activeCap.code} 實際調整`}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>

          {/* RIGHT 5 COLUMNS: Clean Hairline Interactive Capability Selector (Zero Boxed Cards) */}
          <div className="lg:col-span-5 min-w-0 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            {CAPABILITIES.map((cap) => {
              const selected = cap.id === activeCap.id;
              return (
                <button
                  key={cap.id}
                  type="button"
                  data-testid={`sim-cap-${cap.id}`}
                  aria-pressed={selected}
                  onClick={() => setActiveId(cap.id)}
                  className={`w-full py-5 text-left transition-colors cursor-pointer block ${
                    selected
                      ? 'text-[var(--color-text-primary)]'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <div className="flex items-baseline gap-3.5">
                    <span
                      className={`font-mono-tech text-[12px] tabular-nums shrink-0 ${
                        selected ? 'text-[var(--color-brand-orange)] font-medium' : 'text-[var(--color-gold)]'
                      }`}
                    >
                      {cap.num}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3
                          className={`text-[16px] leading-snug ${
                            selected
                              ? 'font-medium text-[var(--color-text-primary)]'
                              : 'font-normal text-[var(--color-text-primary)]/85'
                          }`}
                        >
                          {isEn ? cap.titleEn : cap.titleZh}
                        </h3>
                        <span className="font-mono-tech text-[11px] text-[var(--color-text-muted)] tabular-nums shrink-0">
                          {cap.code}
                        </span>
                      </div>

                      {selected && (
                        <motion.p
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.22 }}
                          className="mt-2.5 text-[13.5px] font-normal text-[var(--color-text-secondary)] leading-[1.78]"
                        >
                          {isEn ? cap.summaryEn : cap.summaryZh}
                        </motion.p>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
