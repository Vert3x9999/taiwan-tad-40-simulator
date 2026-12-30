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

const CURATED_PICKS: ReadonlyArray<{
  code: string;
  tagZh: string;
  tagEn: string;
  riskZh: string;
  riskEn: string;
}> = [
  {
    code: 'S01',
    tagZh: '標準大十字路口',
    tagEn: 'Urban 4-Way Junction',
    riskZh: '綠燈起步時機車停等區與兩段式待轉區交織，觀察號誌同步與橫向煞停。',
    riskEn: 'Scooter stop-box launch meets two-stage left-turn weaving under live 3–5 aspect signals.',
  },
  {
    code: 'S15',
    tagZh: '國道出口回堵',
    tagEn: 'Freeway Spillback',
    riskZh: '外側下交流道車陣溢流主線，對照右側 3.00 m 路肩邊界與提早變道時機。',
    riskEn: 'Exit queue spills onto mainline lanes beside the 3.00 m right shoulder—testing early lane-change timing.',
  },
  {
    code: 'S25',
    tagZh: '前方車禍繞行',
    tagEn: 'Crash Bypass',
    riskZh: '事故車閃雙黃燈與三角錐縮減車道，測試輕微／中度／重大三級封道與借道讓行。',
    riskEn: 'Hazard-flashing crash vehicles & cone taper—compare minor, moderate, and severe lane-closure bypasses.',
  },
  {
    code: 'S30',
    tagZh: '救護車鳴笛避讓',
    tagEn: 'Emergency Yield',
    riskZh: '緊急車輛從後方高速接近，觀察合法靠右亮右方向燈讓道與零壓庇護島軌跡。',
    riskEn: 'Approaching siren ambulance triggers lawful right-signal pull-over without clipping refuge islands.',
  },
  {
    code: 'S31',
    tagZh: '傳統市集混流',
    tagEn: 'Market Mixed Flow',
    riskZh: '攤棚外推壓縮淨寬至 4.20 m，行人側跨、推車與機車鑽縫構成嚴重動態遮擋盲區。',
    riskEn: 'Protruding stalls narrow clearance to 4.20 m with dynamic pedestrian, stroller, and scooter occlusion.',
  },
  {
    code: 'S40',
    tagZh: '3.05 m 極窄農路',
    tagEn: '3.05 m Farm Lane',
    riskZh: '單車寬鄉間農路正面會車，一鍵切換「對方配合／對方拒讓」驗證倒車破局策略。',
    riskEn: 'Single-width rural lane head-on encounter—toggle yielding vs. non-yielding opponent to test backoff.',
  },
];

/**
 * 04. 40 SCENARIOS — Curated Real-3D Showcase + Supporting 2D Engineering Plan Toggle
 *
 * Presents 6 iconic Taiwan conflicts with genuine 3D engine visuals by default,
 * demoting the 2D schematic canvas to a purposeful engineering plan view toggle,
 * plus an on-demand full 40-scenario catalog.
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
  const [selectedCode, setSelectedCode] = useState<string>('S01');
  const [stageView, setStageView] = useState<'3d' | 'plan'>('3d');

  const curatedEntries = useMemo(
    () =>
      CURATED_PICKS.map((pick) => ({
        ...pick,
        meta: scenarios.find((s) => s.code === pick.code) ?? null,
      })),
    [scenarios]
  );

  const activePick =
    curatedEntries.find((c) => c.code === selectedCode) ?? curatedEntries[0];
  const activeGeometry = roadGeometries[activePick.code] ?? null;
  const activeStill = SCENARIO_3D_STILLS[activePick.code] ?? SCENARIO_3D_STILLS.S01;
  const clearWidth =
    activeGeometry?.metadata?.clear_width_m ??
    activePick.meta?.road_blueprint?.clear_width_m ??
    activePick.meta?.road_spec?.clear_width_m;

  const activeTitle = activePick.meta
    ? pickText(locale, activePick.meta.name_en, activePick.meta.name, activePick.code)
    : activePick.code;

  return (
    <section
      id="scenarios"
      data-testid="featured-scenarios-section"
      className="bg-[var(--color-bg-secondary)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-14"
    >
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8">
        {/* Top Row: Calm Editorial Title + Full-40 & Search Triggers */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-[60ch]">
            <div className="font-mono-tech text-[11px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
              {isEn ? '04 · 40 SCENARIOS' : '04 · 40 種台灣真實路況'}
            </div>
            <h2
              className={`mt-4 ${
                isEn ? 'font-display' : 'font-editorial-serif'
              } font-medium text-[clamp(1.75rem,2.9vw,2.5rem)] text-[var(--color-text-primary)] leading-[1.26] tracking-[-0.015em]`}
            >
              {isEn
                ? 'Six iconic Taiwan conflicts. Forty complete scenarios.'
                : '從六大代表路況切入，完整收錄 40 種台灣情境。'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[4px] text-[13px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{isEn ? 'Search ⌘K' : '搜尋 ⌘K'}</span>
            </button>
            <button
              type="button"
              data-testid="toggle-all-40-btn"
              aria-expanded={allScenariosOpen}
              onClick={onToggleAllScenarios}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[4px] border border-[var(--color-border-strong)] text-[13px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <span>
                {allScenariosOpen
                  ? isEn
                    ? 'Hide Full 40 Catalog'
                    : '收合全部 40 情境'
                  : isEn
                    ? `Browse All ${scenarios.length || 40} Scenarios`
                    : `探索全部 ${scenarios.length || 40} 種情境`}
              </span>
              {allScenariosOpen ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>
          </div>
        </div>

        {/* Wide Specimen Stage: 8-Col Visual (3D Default / 2D Plan Toggle) + 4-Col Editorial Spec */}
        <div className="mt-12 border-t border-[var(--color-border)] pt-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-8 min-w-0">
              <div className="relative aspect-[16/10] w-full rounded-[6px] overflow-hidden border border-[var(--color-border)] bg-[#14171E]">
                {stageView === '3d' ? (
                  <div
                    onClick={() => onSelectScenario(activePick.code)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectScenario(activePick.code);
                      }
                    }}
                    aria-label={`${activePick.code} ${activeTitle}`}
                    className="w-full h-full cursor-pointer"
                  >
                    <AnimatePresence mode="wait">
                      <motion.img
                        key={`sc-${activePick.code}`}
                        src={activeStill.src}
                        alt={isEn ? activeStill.altEn : activeStill.altZh}
                        loading="lazy"
                        initial={{ opacity: 0.35 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0.35 }}
                        transition={{ duration: 0.3 }}
                        className="w-full h-full object-cover object-center"
                      />
                    </AnimatePresence>
                  </div>
                ) : (
                  <div
                    onClick={() => onSelectScenario(activePick.code)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectScenario(activePick.code);
                      }
                    }}
                    aria-label={`${activePick.code} 2D Engineering Plan`}
                    className="w-full h-full cursor-pointer bg-[var(--color-bg)]"
                  >
                    <ScenarioPreviewCanvas
                      theme={theme}
                      scenario={activePick.meta}
                      roadGeometry={activeGeometry}
                    />
                  </div>
                )}

                {/* Subtle Top-Right Mode Switch: 3D Scene vs 2D Engineering Plan */}
                <div className="absolute top-3.5 right-3.5 z-10 inline-flex items-center rounded-[4px] bg-black/65 backdrop-blur-md border border-white/15 p-0.5 text-[11.5px]">
                  <button
                    type="button"
                    data-testid="scenario-stage-view-3d"
                    onClick={() => setStageView('3d')}
                    className={`px-2.5 py-1 rounded-[3px] transition-colors cursor-pointer ${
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
                    className={`px-2.5 py-1 rounded-[3px] transition-colors cursor-pointer ${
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

            {/* Right 4-Column Quiet Editorial Spec & Launch CTA */}
            <div className="lg:col-span-4 min-w-0 space-y-5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tech text-[12px]">
                <span className="text-[var(--color-gold)] font-medium tabular-nums">
                  {activePick.code}
                </span>
                <span className="text-[var(--color-text-muted)]">·</span>
                <span className="text-[var(--color-text-secondary)]">
                  {isEn ? activePick.tagEn : activePick.tagZh}
                </span>
                {typeof clearWidth === 'number' && (
                  <>
                    <span className="text-[var(--color-text-muted)]">·</span>
                    <span className="text-[var(--color-text-primary)] tabular-nums">
                      {clearWidth.toFixed(2)} m
                    </span>
                  </>
                )}
              </div>

              <h3 className="text-[22px] sm:text-[24px] font-medium text-[var(--color-text-primary)] leading-[1.35] tracking-[-0.015em]">
                {activeTitle}
              </h3>

              <p className="text-[14.5px] font-normal text-[var(--color-text-secondary)] leading-[1.8]">
                {isEn ? activePick.riskEn : activePick.riskZh}
              </p>

              <div className="pt-2">
                <button
                  type="button"
                  data-testid={`featured-launch-${activePick.code}`}
                  onClick={() => onSelectScenario(activePick.code)}
                  className="inline-flex items-center gap-2 h-11 px-6 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[14px] font-medium active:scale-[0.98] transition-colors cursor-pointer"
                >
                  <span>
                    {isEn ? `Launch ${activePick.code} in 3D` : `進入 ${activePick.code} 3D 模擬`}
                  </span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          </div>

          {/* Horizontal 6-Scenario Minimalist Selection Strip */}
          <div className="mt-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-t border-[var(--color-border)]">
            {curatedEntries.map((item) => {
              const isSelected = item.code === activePick.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  data-testid={`featured-pick-${item.code}`}
                  onClick={() => setSelectedCode(item.code)}
                  className={`relative pt-4 pb-3 pr-4 text-left transition-colors cursor-pointer min-w-0 ${
                    isSelected
                      ? 'text-[var(--color-text-primary)]'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {isSelected && (
                    <span className="absolute top-[-1px] inset-x-0 right-4 h-[2px] bg-[var(--color-brand-orange)]" />
                  )}
                  <div
                    className={`font-mono-tech text-[11.5px] tabular-nums ${
                      isSelected ? 'text-[var(--color-gold)] font-medium' : ''
                    }`}
                  >
                    {item.code}
                  </div>
                  <div
                    className={`mt-1 text-[13.5px] truncate ${
                      isSelected ? 'font-medium text-[var(--color-text-primary)]' : 'font-normal'
                    }`}
                  >
                    {isEn ? item.tagEn : item.tagZh}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Expandable Complete 40-Scenario Catalog */}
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
