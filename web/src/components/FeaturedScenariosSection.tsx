import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, ChevronDown, ChevronUp, Search } from 'lucide-react';
import { ScenarioPreviewCanvas } from './ScenarioPreviewCanvas';
import { ScenarioIndex } from './ScenarioIndex';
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

  const curatedEntries = useMemo(() => {
    return CURATED_PICKS.map((pick) => {
      const meta = scenarios.find((s) => s.code === pick.code) ?? null;
      return { ...pick, meta };
    });
  }, [scenarios]);

  const activePick =
    curatedEntries.find((c) => c.code === selectedCode) ?? curatedEntries[0];
  const activeGeometry = roadGeometries[activePick.code] ?? null;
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
      className="py-20 lg:py-24 border-b border-[var(--border-hairline)] scroll-mt-16"
    >
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[var(--border-default)]">
          <div className="max-w-[58ch]">
            <div className="font-mono-tech text-[11px] tracking-[0.16em] uppercase text-[var(--accent-metallic)]">
              {isEn ? '02 // Scenario Explorer' : '02 // 精選代表情境'}
            </div>
            <h2 className="font-editorial-serif text-[clamp(1.65rem,2.7vw,2.15rem)] text-[var(--text-primary)] mt-3 leading-[1.26]">
              {isEn
                ? 'Start with 6 iconic Taiwan road conflicts—or explore all 40.'
                : '先從 6 個最具代表性的台灣路況開始，隨時展開全部 40 題。'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-[0.98] transition-all cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{isEn ? 'Quick Search ⌘K' : '快速搜尋 ⌘K'}</span>
            </button>
            <button
              type="button"
              data-testid="toggle-all-40-btn"
              aria-expanded={allScenariosOpen}
              onClick={onToggleAllScenarios}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[12.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] active:scale-[0.98] transition-all cursor-pointer"
            >
              <span>
                {allScenariosOpen
                  ? isEn
                    ? 'Hide Full 40 Catalog'
                    : '收合全部 40 情境目錄'
                  : isEn
                    ? `Browse All ${scenarios.length || 40} Scenarios`
                    : `查看全部 ${scenarios.length || 40} 個情境`}
              </span>
              {allScenariosOpen ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>
          </div>
        </div>

        {/* Asymmetric Featured Spotlight (Left 7 cols) + 6-Row Editorial Selector (Right 5 cols) */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 7 Columns: Live 1:1 Spotlight Preview */}
          <div className="lg:col-span-7 min-w-0">
            <div className="tad-marble-panel tad-specular-top rounded-[14px] overflow-hidden">
              <div className="px-5 py-3 border-b border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface-secondary)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono-tech text-[12px] font-semibold text-[var(--accent-functional)] tabular-nums">
                    {activePick.code}
                  </span>
                  <span className="text-[12px] text-[var(--text-secondary)]">
                    {isEn ? activePick.tagEn : activePick.tagZh}
                  </span>
                </div>
                {typeof clearWidth === 'number' && (
                  <span className="font-mono-tech text-[11.5px] text-[var(--text-secondary)] tabular-nums">
                    {isEn ? 'Clearance ' : '通行淨寬 '}
                    <strong className="text-[var(--text-primary)]">{clearWidth.toFixed(2)}</strong>
                    <span className="text-[var(--text-muted)] ml-0.5">m</span>
                  </span>
                )}
              </div>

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
                className="relative aspect-[16/10] w-full cursor-pointer border-b border-[var(--border-default)]"
              >
                <ScenarioPreviewCanvas
                  theme={theme}
                  scenario={activePick.meta}
                  roadGeometry={activeGeometry}
                />
              </div>

              <div className="p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-[17px] font-semibold text-[var(--text-primary)] leading-snug">
                    {activeTitle}
                  </h3>
                  <p className="mt-1.5 text-[13.5px] text-[var(--text-secondary)] leading-relaxed max-w-[52ch]">
                    {isEn ? activePick.riskEn : activePick.riskZh}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`featured-launch-${activePick.code}`}
                  onClick={() => onSelectScenario(activePick.code)}
                  className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[8px] bg-[var(--accent-functional)] hover:bg-[var(--accent-functional-hover)] text-[var(--accent-ink)] text-[13px] font-semibold active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{isEn ? 'Launch 3D' : '進入 3D 模擬'}</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          </div>

          {/* Right 5 Columns: Crisp 6-Item Editorial Index */}
          <div className="lg:col-span-5 min-w-0 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-default)]">
            {curatedEntries.map((item) => {
              const isSelected = item.code === activePick.code;
              const title = item.meta
                ? pickText(locale, item.meta.name_en, item.meta.name, item.code)
                : item.code;
              return (
                <div
                  key={item.code}
                  className={`py-3.5 px-3 -mx-3 rounded-[10px] transition-colors duration-200 flex items-start justify-between gap-3 ${
                    isSelected
                      ? 'bg-[var(--bg-surface)] border-l-2 border-l-[var(--gold-base)]'
                      : 'hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`featured-pick-${item.code}`}
                    onClick={() => setSelectedCode(item.code)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono-tech text-[11.5px] font-semibold tabular-nums ${
                          isSelected ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {item.code}
                      </span>
                      <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                        {isEn ? item.tagEn : item.tagZh}
                      </span>
                    </div>
                    <div className="mt-1 text-[14px] font-semibold text-[var(--text-primary)] leading-snug break-words">
                      {title}
                    </div>
                    <p className="mt-1 text-[12px] text-[var(--text-secondary)] leading-relaxed line-clamp-2">
                      {isEn ? item.riskEn : item.riskZh}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectScenario(item.code)}
                    aria-label={`${isEn ? 'Simulate' : '模擬'} ${item.code}`}
                    className="mt-1 w-8 h-8 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/70 text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] inline-flex items-center justify-center shrink-0 active:scale-[0.96] transition-all cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Expandable Complete 40-Scenario Explorer */}
        <AnimatePresence initial={false}>
          {allScenariosOpen && (
            <motion.div
              key="full-40-explorer"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="mt-12 pt-10 border-t border-[var(--border-strong)]"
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
