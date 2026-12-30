import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Share2,
  Sun,
} from 'lucide-react';
import { pickText, useT } from '../../i18n/dict';
import { TadBrandMark } from '../TadBrandMark';
import type { ScenarioMeta, ThemeMode } from '../../types/tad';

export interface ScenarioHeaderBarProps {
  code: string;
  scenario: ScenarioMeta | null;
  scenarios: ScenarioMeta[];
  scenarioTitle: string;
  theme: ThemeMode;
  sidebarOpen: boolean;
  aiHighlighted?: boolean;
  onBackHome: () => void;
  onStepScenario: (delta: -1 | 1) => void;
  onSelectScenario: (code: string) => void;
  onOpenCommandPalette: () => void;
  onOpenShare: () => void;
  onToggleTheme: (originEl?: HTMLElement | null) => void;
  onToggleSidebar: () => void;
}

const POPOVER_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.85,
};

type CategoryFilterKey = 'all' | 'weather_lighting' | 'complex_junction' | 'mixed_traffic_workzone' | 'research_extension';

const CATEGORY_FILTERS: Array<{ key: CategoryFilterKey; zh: string; en: string }> = [
  { key: 'all', zh: '全部 40', en: 'All 40' },
  { key: 'weather_lighting', zh: '天候日夜', en: 'Weather' },
  { key: 'complex_junction', zh: '複雜路口', en: 'Junctions' },
  { key: 'mixed_traffic_workzone', zh: '混流施工', en: 'Mixed/Work' },
  { key: 'research_extension', zh: '研究延伸', en: 'Extended' },
];

function matchCategory(sc: ScenarioMeta, filter: CategoryFilterKey): boolean {
  if (filter === 'all') return true;
  if (filter === 'research_extension') return !sc.is_official_scope;
  const cat = `${sc.category} ${sc.category_label} ${sc.category_label_en ?? ''}`.toLowerCase();
  if (filter === 'weather_lighting') {
    return cat.includes('weather') || cat.includes('天候') || cat.includes('日夜');
  }
  if (filter === 'complex_junction') {
    return cat.includes('junction') || cat.includes('route') || cat.includes('路口') || cat.includes('路線');
  }
  if (filter === 'mixed_traffic_workzone') {
    return cat.includes('mixed') || cat.includes('work') || cat.includes('混流') || cat.includes('施工');
  }
  return true;
}

/**
 * TAD AUTOMOTIVE ENGINEERING ATELIER — Unified Scenario Header Bar (Shared by S01–S40)
 *
 * Replaces loose rounded pills with a single architectural fascia:
 * - Left: Home return + TAD/40 Brand Mark + Sculptural Champagne Scenario Plate (S01 / 40) + Title
 * - Center: Unified recessed Segmented Scenario Navigator (< | 01/40 Switcher | >)
 * - Right: Flush hairline-joined Atelier Utility Strip (Share | EN | Theme | Rail)
 */
export function ScenarioHeaderBar({
  code,
  scenario,
  scenarios,
  scenarioTitle,
  theme,
  sidebarOpen,
  aiHighlighted = false,
  onBackHome,
  onStepScenario,
  onSelectScenario,
  onOpenCommandPalette,
  onOpenShare,
  onToggleTheme,
  onToggleSidebar,
}: ScenarioHeaderBarProps) {
  const { t, locale, toggleLocale } = useT();
  const isEn = locale === 'en';

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterKey>('all');
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwitcherOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [switcherOpen]);

  useEffect(() => {
    if (switcherOpen) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    } else {
      setSearchQuery('');
      setCategoryFilter('all');
    }
  }, [switcherOpen]);

  const filteredScenarios = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scenarios.filter((item) => {
      if (!matchCategory(item, categoryFilter)) return false;
      if (!q) return true;
      const haystack = [
        item.code,
        item.name,
        item.name_en ?? '',
        item.category_label,
        item.category_label_en ?? '',
        item.template_id,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [scenarios, categoryFilter, searchQuery]);

  const currentIdx = useMemo(
    () => scenarios.findIndex((s) => s.code === code),
    [scenarios, code]
  );
  const paddedIndex = currentIdx >= 0 ? String(currentIdx + 1).padStart(2, '0') : code.replace(/^S/i, '');

  const hwBadgeLabel = scenario?.highway_subcategory
    ? scenario.highway_subcategory === 'exit_queue_spillback'
      ? t('hwSubExitQueue')
      : scenario.highway_subcategory === 'crash_lane_closure'
        ? t('hwSubCrashClosure')
        : scenario.highway_subcategory === 'stop_and_go_wave'
          ? t('hwSubStopAndGo')
          : t('hwSubRampMeter')
    : null;

  return (
    <header
      data-testid="scenario-header-bar"
      className="surface-matte-stone tad-specular-top !shadow-none shrink-0 z-40 w-full min-h-[56px] border-x-0 border-t-0 border-b border-[var(--color-border)] px-3 sm:px-4 lg:px-5 py-2 lg:py-0 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-2"
    >
      {/* LEFT: Home Return + Brand Identifier + Sculptural Champagne Scenario Plate + Title */}
      <div
        data-testid="stage-title-wrap"
        data-ai-highlighted={aiHighlighted ? 'true' : undefined}
        className={`flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 basis-[210px] ${
          aiHighlighted ? 'tad-ai-highlight px-1.5 -mx-1.5 py-0.5' : ''
        }`}
      >
        <button
          type="button"
          data-testid="back-to-editorial-btn"
          onClick={onBackHome}
          title={isEn ? 'Back to Homepage' : '返回平台首頁'}
          aria-label={isEn ? 'Back to Homepage' : '返回平台首頁'}
          className="inline-flex items-center gap-2 h-8 px-2 rounded-[4px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.98] transition-colors duration-150 cursor-pointer shrink-0 text-[12px] font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
          <span className="hidden xl:inline-flex items-center">
            <TadBrandMark variant="header" />
          </span>
          <span className="xl:hidden hidden sm:inline">{isEn ? 'Home' : '首頁'}</span>
        </button>

        <span
          aria-hidden="true"
          className="h-5 w-px bg-[var(--color-border)] shrink-0"
        />

        {/* Sculptural Scenario Index Plate (SCENARIO S01 — single node visible across all breakpoints) */}
        <div className="flex flex-col leading-none shrink-0">
          <span className="hidden md:block font-mono-tech text-[9px] tracking-[0.16em] uppercase text-[var(--color-text-muted)]">
            SCENARIO
          </span>
          <span
            data-testid="header-scenario-code"
            className="font-mono-tech tabular-nums text-[13.5px] md:text-[14px] font-semibold tracking-[0.04em] tad-champagne-text md:mt-0.5"
          >
            {code}
          </span>
        </div>

        <span
          aria-hidden="true"
          className="hidden md:block h-5 w-px bg-[var(--color-gold-hairline)] shrink-0"
        />

        <h1
          title={scenarioTitle}
          className="min-w-0 flex-1 text-[14px] sm:text-[15px] font-semibold tracking-[-0.01em] text-[var(--color-text-primary)] truncate leading-snug"
        >
          {scenarioTitle}
        </h1>

        {hwBadgeLabel && (
          <span
            data-testid="stage-highway-sub-badge"
            className="hidden 2xl:inline-flex items-center pl-2.5 border-l border-[var(--color-gold-hairline)] font-mono-tech text-[11px] font-medium text-[var(--color-brand-orange)] shrink-0"
          >
            {hwBadgeLabel}
          </span>
        )}
      </div>

      {/* CENTER: Unified Recessed Segmented Scenario Navigator Chassis (< | 01/40 | >) */}
      <div className="flex items-center shrink-0">
        <div className="surface-inset inline-flex items-center h-8 rounded-[4px] divide-x divide-[var(--color-border)]">
          <button
            type="button"
            data-testid="stage-prev-btn"
            onClick={() => onStepScenario(-1)}
            title={isEn ? 'Previous scenario' : '上一題情境'}
            aria-label={isEn ? 'Previous scenario' : '上一題情境'}
            className="h-full px-2.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.97] inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer transition-colors duration-150"
          >
            <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">{isEn ? 'Prev' : '上一題'}</span>
          </button>

          {/* Quick Switcher Popover Anchor */}
          <div ref={switcherRef} className="relative h-full">
            <button
              type="button"
              data-testid="scenario-switcher-trigger"
              aria-expanded={switcherOpen}
              aria-haspopup="listbox"
              onClick={() => setSwitcherOpen((open) => !open)}
              className={`h-full px-3 inline-flex items-center gap-2 text-[12px] font-medium cursor-pointer transition-colors duration-150 ${
                switcherOpen
                  ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)]'
                  : 'text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Search className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
              <span className="font-mono-tech tabular-nums text-[12px] font-semibold">
                {paddedIndex}
                <span className="text-[var(--color-text-muted)] font-normal">
                  /{scenarios.length || 40}
                </span>
              </span>
              <span className="hidden md:inline text-[var(--color-text-secondary)]">
                {isEn ? 'Index' : '情境索引'}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 opacity-70 transition-transform duration-150 ${
                  switcherOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence>
              {switcherOpen && (
                <motion.div
                  key="scenario-switcher-popover"
                  initial={{ opacity: 0, y: -6, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.985 }}
                  transition={POPOVER_SPRING}
                  data-testid="scenario-switcher-popover"
                  data-lenis-prevent
                  className="surface-matte-stone tad-specular-top absolute left-1/2 -translate-x-1/2 lg:left-0 lg:translate-x-0 top-full mt-2 z-50 w-[min(440px,calc(100vw-24px))] rounded-[4px] overflow-hidden flex flex-col"
                >
                  {/* Search Row */}
                  <div className="p-2.5 border-b border-[var(--color-border)] space-y-2">
                    <div className="relative flex items-center">
                      <Search className="w-3.5 h-3.5 text-[var(--color-gold)] absolute left-2.5 pointer-events-none" />
                      <input
                        ref={searchInputRef}
                        id="header-scenario-search"
                        name="headerScenarioSearch"
                        type="text"
                        data-testid="scenario-switcher-search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                          isEn
                            ? 'Search S01–S40 by code, keyword, or template...'
                            : '搜尋 S01–S40 編號、路況或關鍵字...'
                        }
                        aria-label={isEn ? 'Search 40 scenarios' : '搜尋 40 種情境'}
                        className="surface-inset w-full h-8 pl-8 pr-3 rounded-[4px] text-[12.5px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-brand-orange)]"
                      />
                    </div>

                    {/* Flush Architectural Category Tabs */}
                    <div
                      role="tablist"
                      aria-label={isEn ? 'Filter scenarios by category' : '依分類篩選情境'}
                      className="flex flex-wrap items-center gap-x-1 gap-y-1 border-t border-[var(--color-border-subtle)] pt-2"
                    >
                      {CATEGORY_FILTERS.map((cat) => {
                        const active = categoryFilter === cat.key;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            data-testid={`switcher-cat-${cat.key}`}
                            onClick={() => setCategoryFilter(cat.key)}
                            className={`px-2 py-1 text-[11.5px] cursor-pointer transition-colors duration-150 border-b-2 ${
                              active
                                ? 'border-b-[var(--color-brand-orange)] text-[var(--color-text-primary)] font-semibold'
                                : 'border-b-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                            }`}
                          >
                            {isEn ? cat.en : cat.zh}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Scrollable Scenario Rows */}
                  <div
                    role="listbox"
                    data-lenis-prevent
                    className="max-h-[340px] overflow-y-auto overflow-x-hidden tad-scroll divide-y divide-[var(--color-border-subtle)]"
                  >
                    {filteredScenarios.length === 0 ? (
                      <div className="px-3 py-6 text-center text-[12.5px] text-[var(--color-text-muted)]">
                        {isEn ? 'No matching scenarios found.' : '找不到符合條件的情境。'}
                      </div>
                    ) : (
                      filteredScenarios.map((item) => {
                        const active = item.code === code;
                        const itemTitle = pickText(locale, item.name_en, item.name, item.code);
                        const catLabel = pickText(
                          locale,
                          item.category_label_en,
                          item.category_label,
                          item.category
                        );
                        return (
                          <button
                            key={item.code}
                            type="button"
                            role="option"
                            aria-selected={active}
                            data-testid={`switcher-option-${item.code}`}
                            onClick={() => {
                              onSelectScenario(item.code);
                              setSwitcherOpen(false);
                            }}
                            className={`w-full px-3 py-2 flex items-start gap-2.5 text-left transition-colors duration-150 cursor-pointer border-l-2 ${
                              active
                                ? 'bg-[var(--color-surface-elevated)] border-l-[var(--color-brand-orange)]'
                                : 'border-l-transparent hover:bg-[var(--bg-subtle)]'
                            }`}
                          >
                            <span
                              className={`font-mono-tech tabular-nums text-[11.5px] font-semibold mt-0.5 shrink-0 ${
                                active
                                  ? 'text-[var(--color-brand-orange)]'
                                  : 'tad-champagne-text'
                              }`}
                            >
                              {item.code}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-[12.5px] font-medium text-[var(--color-text-primary)] leading-snug line-clamp-1">
                                {itemTitle}
                              </div>
                              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 flex items-center gap-1.5">
                                <span className="truncate">{catLabel}</span>
                                <span>/</span>
                                <span className="shrink-0">
                                  {item.is_official_scope
                                    ? isEn
                                      ? 'Core'
                                      : '核心'
                                    : isEn
                                      ? 'Ext'
                                      : '延伸'}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Footer Shortcut */}
                  <div className="px-3 py-2 border-t border-[var(--color-border)] bg-[var(--color-surface-inset)] flex items-center justify-between text-[11px] text-[var(--color-text-muted)]">
                    <span className="font-mono-tech tabular-nums">
                      SCENARIO {filteredScenarios.length} / {scenarios.length || 40}
                    </span>
                    <button
                      type="button"
                      data-testid="open-cmdk"
                      onClick={() => {
                        setSwitcherOpen(false);
                        onOpenCommandPalette();
                      }}
                      className="inline-flex items-center gap-1.5 text-[var(--color-text-secondary)] hover:text-[var(--color-brand-orange)] cursor-pointer transition-colors"
                    >
                      <span>{isEn ? 'Command Palette' : '開啟全域指令面板'}</span>
                      <kbd className="font-mono-tech text-[10.5px] px-1.5 py-0.5 rounded-[3px] bg-[var(--color-surface)] border border-[var(--color-border)]">
                        ⌘K
                      </kbd>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            data-testid="stage-next-btn"
            onClick={() => onStepScenario(1)}
            title={isEn ? 'Next scenario' : '下一題情境'}
            aria-label={isEn ? 'Next scenario' : '下一題情境'}
            className="h-full px-2.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.97] inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer transition-colors duration-150"
          >
            <span className="hidden xl:inline">{isEn ? 'Next' : '下一題'}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* RIGHT: Flush Hairline-Joined Atelier Utility Toolbar (Share | EN | Theme | Rail) */}
      <div className="flex items-center shrink-0">
        <div className="surface-inset inline-flex items-center h-8 rounded-[4px] divide-x divide-[var(--color-border)] overflow-hidden">
          <button
            type="button"
            data-testid="share-trigger-btn"
            onClick={onOpenShare}
            title={isEn ? 'Share scenario link or 1080×1920 IG Story card' : '分享情境連結或產生 IG 限動分享卡'}
            aria-label={isEn ? 'Share scenario' : '分享情境'}
            className="h-full px-2.5 text-[var(--color-text-primary)] hover:bg-[var(--color-gold-soft)] hover:text-[var(--color-brand-orange)] active:scale-[0.98] inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-colors duration-150"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
            <span className="hidden xl:inline">{isEn ? 'Share' : '分享'}</span>
          </button>

          <button
            type="button"
            data-testid="lang-toggle"
            onClick={toggleLocale}
            aria-label={t('navLangAria')}
            className="h-full px-2.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] font-mono-tech text-[11.5px] font-medium cursor-pointer transition-colors duration-150"
          >
            {t('navLangLabel')}
          </button>

          <button
            type="button"
            data-testid="theme-toggle"
            onClick={(e) => onToggleTheme(e.currentTarget)}
            aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
            className="h-full px-2.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-colors duration-150"
          >
            {theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
            ) : (
              <Sun className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
            )}
            <span className="hidden sm:inline">
              {theme === 'dark' ? t('navThemeDark') : t('navThemeLight')}
            </span>
          </button>

          <button
            type="button"
            data-testid="sidebar-collapse-btn"
            aria-expanded={sidebarOpen}
            onClick={onToggleSidebar}
            title={
              sidebarOpen
                ? isEn
                  ? 'Collapse control panel'
                  : '收合右側控制欄'
                : isEn
                  ? 'Expand control panel'
                  : '展開右側控制欄'
            }
            aria-label={
              sidebarOpen
                ? isEn
                  ? 'Collapse control panel'
                  : '收合右側控制欄'
                : isEn
                  ? 'Expand control panel'
                  : '展開右側控制欄'
            }
            className={`h-full px-2.5 inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-colors duration-150 ${
              sidebarOpen
                ? 'text-[var(--color-text-primary)] bg-[var(--color-surface-elevated)]'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {sidebarOpen ? (
              <PanelRightClose className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
            )}
            <span className="hidden xl:inline">{isEn ? 'Console' : '儀表欄'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
