import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, ChevronDown, ChevronUp, Search } from 'lucide-react';
import { ScenarioPreviewCanvas } from './ScenarioPreviewCanvas';
import { ScenarioIndex } from './ScenarioIndex';
import { SCENARIO_3D_STILLS } from '../data/scenarioVisuals';
import { pickText, useT } from '../i18n/dict';
import type { RoadGeometriesMap, ScenarioMeta, ThemeMode } from '../types/tad';

export interface FeaturedScenariosSectionProps {
  theme: ThemeMode;
  scenarios: ScenarioMeta[];
  roadGeometries: RoadGeometriesMap;
  activeCode: string;
  allScenariosOpen: boolean;
  onToggleAllScenarios: () => void;
  onSelectScenario: (code: string) => void;
  onOpenCommandPalette: () => void;
}

const LEAD_CODE = 'S15';

const CURATED_GALLERY: ReadonlyArray<{
  code: string;
  titleZh: string;
  titleEn: string;
  oneLineZh: string;
  oneLineEn: string;
}> = [
  {
    code: 'S01',
    titleZh: '標準多燈大十字路口',
    titleEn: 'Standard Taiwan 4-Way Junction',
    oneLineZh: '綠燈起步時機車停等區與兩段式待轉區交織，驗證懸臂號誌與橫向煞停。',
    oneLineEn: 'Scooter stop-box launch and two-stage left-turn weaving under live cantilever signals.',
  },
  {
    code: 'S25',
    titleZh: '前方車禍封道繞行',
    titleEn: 'Crash Lane-Closure Bypass',
    oneLineZh: '雙黃閃燈事故車與導流錐陣列，比較輕、中、重度封道借道策略。',
    oneLineEn: 'Hazard-flashing crash vehicles and cones testing multi-level lane closure bypasses.',
  },
  {
    code: 'S31',
    titleZh: '傳統市集高密度混流',
    titleEn: 'Traditional Market Mixed Flow',
    oneLineZh: '攤棚壓縮通行淨寬，行人側跨與機車鑽縫構成動態視線盲區。',
    oneLineEn: 'Protruding stalls narrow clearance with dense pedestrian and scooter occlusion.',
  },
  {
    code: 'S40',
    titleZh: '3.05 m 極窄農路會車',
    titleEn: '3.05 m Rural Farm Lane',
    oneLineZh: '無避車彎單車寬農路正面交會，切換對方配合或拒讓驗證倒車破局。',
    oneLineEn: 'Single-width rural lane encounter testing yielding vs. non-yielding backoff.',
  },
];

/**
 * 04. 40 ROAD SCENARIOS — Asymmetric Lead Specimen (3D + 2D Plan Toggle) + Frameless 4-Up Editorial Gallery
 *
 * Shows curated flagship Taiwan conflicts with ID, title, one-sentence summary, and
 * direct simulation entry, plus an expandable full 40-scenario catalog on demand.
 */
export function FeaturedScenariosSection({
  theme,
  scenarios,
  roadGeometries,
  activeCode,
  allScenariosOpen,
  onToggleAllScenarios,
  onSelectScenario,
  onOpenCommandPalette,
}: FeaturedScenariosSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';
  const [stageView, setStageView] = useState<'3d' | 'plan'>('3d');

  const leadMeta = useMemo(
    () => scenarios.find((s) => s.code === LEAD_CODE) ?? null,
    [scenarios]
  );
  const leadGeometry = roadGeometries[LEAD_CODE] ?? null;
  const leadStill = SCENARIO_3D_STILLS[LEAD_CODE];
  const leadWidth =
    leadGeometry?.metadata?.clear_width_m ??
    leadMeta?.road_blueprint?.clear_width_m ??
    leadMeta?.road_spec?.clear_width_m;

  const leadTitle = leadMeta
    ? pickText(locale, leadMeta.name_en, leadMeta.name, 'Freeway Exit Queue Spillback')
    : isEn
      ? 'Freeway Exit Queue Spillback'
      : '國道下交流道排隊回堵與外側匯出交織';

  return (
    <section
      id="scenarios"
      data-testid="featured-scenarios-section"
      className="bg-[var(--color-bg-secondary)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-[68px]"
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Header Row */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-[60ch]">
            <div className="font-mono-tech text-[11.5px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
              {isEn ? '04 · 40 ROAD SCENARIOS' : '04 · 精選情境與完整目錄'}
            </div>
            <h2
              className={`mt-4 font-display ${
                isEn ? 'font-medium' : 'font-normal'
              } text-[clamp(1.85rem,3vw,2.65rem)] text-[var(--color-text-primary)] leading-[1.24] tracking-[-0.02em]`}
            >
              {isEn ? (
                <>
                  Five iconic Taiwan conflicts.
                  <br className="hidden sm:inline" /> Forty complete road scenarios.
                </>
              ) : (
                <>
                  從五個代表性路況切入，
                  <br className="hidden sm:inline" />
                  完整涵蓋 40 種情境。
                </>
              )}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[3px] text-[13px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{isEn ? 'Search ⌘K' : '搜尋 ⌘K'}</span>
            </button>
            <button
              type="button"
              data-testid="toggle-all-40-btn"
              aria-expanded={allScenariosOpen}
              onClick={onToggleAllScenarios}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-[3px] border border-[var(--color-border-strong)] text-[13.5px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <span>
                {allScenariosOpen
                  ? isEn
                    ? 'Hide Full 40 Catalog'
                    : '收合全部 40 情境'
                  : isEn
                    ? `Browse All ${scenarios.length || 40} Scenarios`
                    : `檢視全部 ${scenarios.length || 40} 種情境`}
              </span>
              {allScenariosOpen ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>
          </div>
        </div>

        {/* LEAD ASYMMETRIC SPECIMEN (S01: 8-Col Visual with 3D / 2D Engineering Plan Switch + 4-Col Spec) */}
        <div className="mt-12 pt-10 border-t border-[var(--color-border)] grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-8 min-w-0">
            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[#1B1E24]">
              {stageView === '3d' ? (
                <div
                  onClick={() => onSelectScenario(LEAD_CODE)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectScenario(LEAD_CODE);
                    }
                  }}
                  aria-label={`${LEAD_CODE} ${leadTitle}`}
                  className="w-full h-full cursor-pointer group"
                >
                  <img
                    src={leadStill.src}
                    alt={isEn ? leadStill.altEn : leadStill.altZh}
                    loading="lazy"
                    className="w-full h-full object-cover object-center group-hover:scale-[1.015] transition-transform duration-500"
                  />
                </div>
              ) : (
                <div
                  onClick={() => onSelectScenario(LEAD_CODE)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectScenario(LEAD_CODE);
                    }
                  }}
                  aria-label={`${LEAD_CODE} 2D Engineering Plan`}
                  className="w-full h-full cursor-pointer bg-[var(--color-bg)]"
                >
                  <ScenarioPreviewCanvas
                    theme={theme}
                    scenario={leadMeta}
                    roadGeometry={leadGeometry}
                  />
                </div>
              )}

              {/* Minimal Top-Right Mode Switch: 3D Scene vs Supporting 2D Engineering Plan */}
              <div className="absolute top-3.5 right-3.5 z-10 inline-flex items-center rounded-[2px] bg-[#111214]/80 border border-white/15 p-0.5 text-[11.5px]">
                <button
                  type="button"
                  data-testid="scenario-stage-view-3d"
                  onClick={() => setStageView('3d')}
                  className={`px-2.5 py-1 rounded-[2px] transition-colors cursor-pointer ${
                    stageView === '3d'
                      ? 'bg-[#F2EFEA] text-[#111214] font-medium'
                      : 'text-[#F2EFEA]/80 hover:text-white'
                  }`}
                >
                  {isEn ? '3D Scene' : '3D 實景'}
                </button>
                <button
                  type="button"
                  data-testid="scenario-stage-view-plan"
                  onClick={() => setStageView('plan')}
                  className={`px-2.5 py-1 rounded-[2px] transition-colors cursor-pointer ${
                    stageView === 'plan'
                      ? 'bg-[#F2EFEA] text-[#111214] font-medium'
                      : 'text-[#F2EFEA]/80 hover:text-white'
                  }`}
                >
                  {isEn ? '2D Plan' : '工程平面圖'}
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 min-w-0 space-y-5">
            <div className="flex items-center gap-3 font-mono-tech text-[12px]">
              <span className="text-[var(--color-gold)] font-medium tabular-nums">{LEAD_CODE}</span>
              <span className="text-[var(--color-text-muted)]">·</span>
              <span className="text-[var(--color-text-secondary)]">
                {isEn ? 'Freeway Exit Spillback' : '國道交流道示範'}
              </span>
              {typeof leadWidth === 'number' && (
                <>
                  <span className="text-[var(--color-text-muted)]">·</span>
                  <span className="text-[var(--color-text-primary)] tabular-nums">
                    {leadWidth.toFixed(2)} m
                  </span>
                </>
              )}
            </div>

            <h3 className="text-[22px] sm:text-[24px] font-medium text-[var(--color-text-primary)] leading-[1.35] tracking-[-0.015em]">
              {leadTitle}
            </h3>

            <p className="text-[14.5px] font-normal text-[var(--color-text-secondary)] leading-[1.8]">
              {isEn
                ? 'Exit queue spills onto mainline lanes beside the 3.00 m rightmost shoulder under dusk rain—testing early lane changes and braking waves.'
                : '外側下交流道車陣排隊回堵溢流至主線，在黃昏雨幕下對照右側 3.00 m 路肩邊界、提早變道時機與煞車波浪反應。'}
            </p>

            <div className="pt-2">
              <button
                type="button"
                data-testid="featured-launch-S15"
                onClick={() => onSelectScenario(LEAD_CODE)}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-[3px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[14px] font-medium active:scale-[0.985] transition-colors cursor-pointer"
              >
                <span>{isEn ? 'Enter S15 Simulation' : '進入 S15 模擬'}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>

        {/* SECONDARY FRAMELESS 4-SCENARIO EDITORIAL GALLERY (Zero Rounded Card Boxes) */}
        <div className="mt-14 pt-12 border-t border-[var(--color-border)] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-x-7 gap-y-10">
          {CURATED_GALLERY.map((item) => {
            const still = SCENARIO_3D_STILLS[item.code] ?? SCENARIO_3D_STILLS.S01;
            const meta = scenarios.find((s) => s.code === item.code);
            const title = meta
              ? pickText(locale, meta.name_en, meta.name, item.titleEn)
              : isEn
                ? item.titleEn
                : item.titleZh;
            return (
              <article
                key={item.code}
                data-testid={`featured-pick-${item.code}`}
                className="group min-w-0 flex flex-col justify-between"
              >
                <div>
                  <button
                    type="button"
                    onClick={() => onSelectScenario(item.code)}
                    aria-label={`${item.code} ${title}`}
                    className="block w-full aspect-[16/10] overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[#1B1E24] cursor-pointer"
                  >
                    <img
                      src={still.src}
                      alt={isEn ? still.altEn : still.altZh}
                      loading="lazy"
                      className="w-full h-full object-cover object-center group-hover:scale-[1.025] transition-transform duration-500"
                    />
                  </button>

                  <div className="mt-4 flex items-baseline justify-between gap-2">
                    <span className="font-mono-tech text-[12px] font-medium text-[var(--color-gold)] tabular-nums">
                      {item.code}
                    </span>
                  </div>

                  <h3 className="mt-1.5 text-[16px] font-medium text-[var(--color-text-primary)] leading-snug">
                    {isEn ? item.titleEn : item.titleZh}
                  </h3>

                  <p className="mt-2 text-[13.5px] font-normal text-[var(--color-text-secondary)] leading-[1.72]">
                    {isEn ? item.oneLineEn : item.oneLineZh}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[var(--color-border-subtle)]">
                  <button
                    type="button"
                    data-testid={`featured-launch-${item.code}`}
                    onClick={() => onSelectScenario(item.code)}
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors cursor-pointer"
                  >
                    <span>{isEn ? 'Enter Simulation' : '進入模擬'}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {/* EXPANDABLE FULL 40-SCENARIO CATALOG */}
        <AnimatePresence initial={false}>
          {allScenariosOpen && (
            <motion.div
              key="full-40-explorer"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="mt-14 pt-12 border-t border-[var(--color-border)]"
            >
              <ScenarioIndex
                theme={theme}
                scenarios={scenarios}
                roadGeometries={roadGeometries}
                activeCode={activeCode}
                onSelectScenario={onSelectScenario}
                embedded
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
