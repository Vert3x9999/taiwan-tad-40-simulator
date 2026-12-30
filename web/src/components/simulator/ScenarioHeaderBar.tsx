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
import type { ScenarioMeta, ThemeMode } from '../../types/tad';

export interface ScenarioHeaderBarProps {
  theme: ThemeMode;
  scenario: ScenarioMeta | null;
  scenarios: ScenarioMeta[];
  code: string;
  scenarioTitle: string;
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

type CategoryFilterKey =
  | 'all'
  | 'weather_lighting'
  | 'intersection_geometry'
  | 'mixed_traffic_workzone'
  | 'research_extension';

const CATEGORY_FILTERS: Array<{
  key: CategoryFilterKey;
  zh: string;
  en: string;
}> = [
  { key: 'all', zh: '全部 40', en: 'All 40' },
  { key: 'weather_lighting', zh: '天候日夜', en: 'Weather' },
  { key: 'intersection_geometry', zh: '複雜路口', en: 'Junctions' },
  { key: 'mixed_traffic_workzone', zh: '混流施工', en: 'Mixed' },
  { key: 'research_extension', zh: '研究延伸', en: 'Research' },
];

const POPOVER_SPRING = { type: 'spring' as const, stiffness: 400, damping: 32, mass: 0.85 };

export function ScenarioHeaderBar({
  theme,
  scenario,
  scenarios,
  code,
  scenarioTitle,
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

  // Close quick switcher on outside click or Escape
  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [switcherOpen]);

  // Focus search input when opening quick switcher
  useEffect(() => {
    if (switcherOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    } else {
      setSearchQuery('');
    }
  }, [switcherOpen]);

  const filteredScenarios = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scenarios.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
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
      className="surface-matte-stone tad-specular-top shrink-0 z-40 w-full min-h-[56px] border-x-0 border-t-0 border-b border-[var(--color-border)] px-3 sm:px-4 lg:px-5 py-2 lg:py-0 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-2"
    >
      {/* LEFT: Back Home + IBM Plex Mono Code + Truncated Title w/ Full Tooltip */}
      <div
        data-testid="stage-title-wrap"
        data-ai-highlighted={aiHighlighted ? 'true' : undefined}
        className={`flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 basis-[210px] ${
          aiHighlighted ? 'tad-ai-highlight px-1.5 -mx-1.5 py-0.5' : ''
        }`}
      >
        <button
          type="button"
          data-testid="back-to-editorial-btn"
          onClick={onBackHome}
          title={isEn ? 'Back to Homepage' : '返回平台首頁'}
          aria-label={isEn ? 'Back to Homepage' : '返回平台首頁'}
          className="inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-secondary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] transition-all duration-150 cursor-pointer shrink-0 text-[12px] font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{isEn ? 'Home' : '首頁'}</span>
        </button>

        <span
          aria-hidden="true"
          className="hidden sm:block h-4 w-px bg-[var(--color-border)] shrink-0"
        />

        <span
          data-testid="header-scenario-code"
          className="surface-inset font-mono-tech tabular-nums text-[12px] font-semibold text-[var(--color-brand-orange)] px-2 py-0.5 rounded-[6px] shrink-0"
        >
          {code}
        </span>

        <h1
          title={scenarioTitle}
          className="min-w-0 flex-1 text-[13.5px] sm:text-[14.5px] font-semibold text-[var(--color-text-primary)] truncate leading-snug"
        >
          {scenarioTitle}
        </h1>

        {hwBadgeLabel && (
          <span
            data-testid="stage-highway-sub-badge"
            className="hidden 2xl:inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-mono-tech text-[10.5px] font-semibold shrink-0"
          >
            {hwBadgeLabel}
          </span>
        )}
      </div>

      {/* CENTER: Prev / 40-Scenario Quick Switcher (Category Filter + Search) / Next */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          data-testid="stage-prev-btn"
          onClick={() => onStepScenario(-1)}
          title={isEn ? 'Previous scenario' : '上一題情境'}
          aria-label={isEn ? 'Previous scenario' : '上一題情境'}
          className="h-8 px-2 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-secondary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer transition-all duration-150"
        >
          <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden xl:inline">{isEn ? 'Prev' : '上一題'}</span>
        </button>

        {/* Quick Switcher Popover Anchor */}
        <div ref={switcherRef} className="relative">
          <button
            type="button"
            data-testid="scenario-switcher-trigger"
            aria-expanded={switcherOpen}
            aria-haspopup="listbox"
            onClick={() => setSwitcherOpen((open) => !open)}
            className={`h-8 px-2.5 sm:px-3 rounded-[8px] border inline-flex items-center gap-2 text-[12px] font-medium cursor-pointer active:scale-[0.98] transition-all duration-150 ${
              switcherOpen
                ? 'border-[var(--color-brand-orange)] bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface-inset)] text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]'
            }`}
          >
            <Search className="w-3.5 h-3.5 shrink-0 opacity-75" />
            <span className="font-mono-tech tabular-nums text-[11.5px]">
              {currentIdx >= 0 ? `${currentIdx + 1}/${scenarios.length || 40}` : `${code}/40`}
            </span>
            <span className="hidden md:inline text-[var(--color-text-secondary)]">
              {isEn ? 'Scenarios' : '40 情境切換'}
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
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={POPOVER_SPRING}
                data-testid="scenario-switcher-popover"
                data-lenis-prevent
                className="surface-matte-stone tad-specular-top absolute left-1/2 -translate-x-1/2 lg:left-0 lg:translate-x-0 top-full mt-2 z-50 w-[min(430px,calc(100vw-24px))] rounded-[12px] overflow-hidden flex flex-col"
              >
                {/* Search Row */}
                <div className="p-2.5 border-b border-[var(--color-border-subtle)] space-y-2">
                  <div className="relative flex items-center">
                    <Search className="w-3.5 h-3.5 text-[var(--color-text-muted)] absolute left-2.5 pointer-events-none" />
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
                      className="surface-inset w-full h-8 pl-8 pr-3 rounded-[8px] text-[12px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-brand-orange)]"
                    />
                  </div>

                  {/* Category Filter Chips */}
                  <div
                    role="tablist"
                    aria-label={isEn ? 'Filter scenarios by category' : '依分類篩選情境'}
                    className="flex flex-wrap items-center gap-1"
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
                          className={`px-2 py-1 rounded-[6px] text-[11px] font-medium cursor-pointer transition-colors duration-150 ${
                            active
                              ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold'
                              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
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
                  className="max-h-[340px] overflow-y-auto overflow-x-hidden tad-scroll p-1.5 space-y-0.5"
                >
                  {filteredScenarios.length === 0 ? (
                    <div className="px-3 py-6 text-center text-[12px] text-[var(--color-text-muted)]">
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
                          className={`w-full px-2.5 py-2 rounded-[8px] flex items-start gap-2.5 text-left transition-colors duration-150 cursor-pointer ${
                            active
                              ? 'bg-[var(--color-brand-orange-soft)] border border-[var(--color-brand-orange)]/40'
                              : 'border border-transparent hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span
                            className={`font-mono-tech tabular-nums text-[11px] font-semibold mt-0.5 shrink-0 ${
                              active
                                ? 'text-[var(--color-brand-orange)]'
                                : 'text-[var(--color-gold)]'
                            }`}
                          >
                            {item.code}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-medium text-[var(--color-text-primary)] leading-snug line-clamp-1">
                              {itemTitle}
                            </div>
                            <div className="text-[10.5px] text-[var(--color-text-muted)] mt-0.5 flex items-center gap-1.5">
                              <span className="truncate">{catLabel}</span>
                              <span>·</span>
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
                <div className="px-3 py-2 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface-inset)] flex items-center justify-between text-[11px] text-[var(--color-text-muted)]">
                  <span className="font-mono-tech tabular-nums">
                    {filteredScenarios.length} / {scenarios.length || 40}
                  </span>
                  <button
                    type="button"
                    data-testid="open-cmdk"
                    onClick={() => {
                      setSwitcherOpen(false);
                      onOpenCommandPalette();
                    }}
                    className="inline-flex items-center gap-1 text-[var(--color-text-secondary)] hover:text-[var(--color-brand-orange)] cursor-pointer transition-colors"
                  >
                    <span>{isEn ? 'Command Palette' : '開啟全域指令面板'}</span>
                    <kbd className="font-mono-tech text-[10px] px-1 py-0.5 rounded bg-[var(--color-surface)] border border-[var(--color-border)]">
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
          className="h-8 px-2 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-secondary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer transition-all duration-150"
        >
          <span className="hidden xl:inline">{isEn ? 'Next' : '下一題'}</span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>

      {/* RIGHT: Share Snapshot Trigger + Language + Theme Toggle + Sidebar Collapse */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Share Scenario & IG Story Card Trigger */}
        <button
          type="button"
          data-testid="share-trigger-btn"
          onClick={onOpenShare}
          title={isEn ? 'Share scenario link or 1080×1920 IG Story card' : '分享情境連結或產生 IG 限動分享卡'}
          aria-label={isEn ? 'Share scenario' : '分享情境'}
          className="h-8 px-2.5 rounded-[8px] border border-[var(--color-gold-hairline)] bg-[var(--color-surface-secondary)] text-[var(--color-text-primary)] hover:border-[var(--color-brand-orange)] hover:text-[var(--color-brand-orange)] active:scale-[0.98] inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-all duration-150"
        >
          <Share2 className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
          <span className="hidden xl:inline">{isEn ? 'Share' : '分享'}</span>
        </button>

        {/* Language Toggle */}
        <button
          type="button"
          data-testid="lang-toggle"
          onClick={toggleLocale}
          aria-label={t('navLangAria')}
          className="h-8 px-2.5 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-secondary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] font-mono-tech text-[11.5px] font-medium cursor-pointer transition-all duration-150"
        >
          {t('navLangLabel')}
        </button>

        {/* Theme Toggle */}
        <button
          type="button"
          data-testid="theme-toggle"
          onClick={(e) => onToggleTheme(e.currentTarget)}
          aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
          className="h-8 px-2.5 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-secondary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-all duration-150"
        >
          {theme === 'dark' ? (
            <Moon className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Sun className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="hidden sm:inline">
            {theme === 'dark' ? t('navThemeDark') : t('navThemeLight')}
          </span>
        </button>

        {/* Sidebar Collapse / Expand Toggle */}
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
          className={`h-8 px-2.5 rounded-[8px] border inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer active:scale-[0.98] transition-all duration-150 ${
            sidebarOpen
              ? 'border-[var(--color-border)] bg-[var(--color-surface-secondary)] text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]'
              : 'border-[var(--color-brand-orange)]/60 bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)]'
          }`}
        >
          {sidebarOpen ? (
            <PanelRightClose className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <PanelRightOpen className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="hidden md:inline">
            {sidebarOpen ? (isEn ? 'Panel' : '控制欄') : isEn ? 'Show Panel' : '展開面板'}
          </span>
        </button>
      </div>
    </header>
  );
}
