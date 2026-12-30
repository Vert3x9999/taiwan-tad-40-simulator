import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Menu, Moon, Search, Sun, X } from 'lucide-react';
import { useT } from '../i18n/dict';
import type { ThemeMode } from '../types/tad';

export type NavSectionId =
  | 'hero'
  | 'about'
  | 'scenarios'
  | 'intelligence'
  | 'social-pulse'
  | 'how-it-works';

export interface TopNavProps {
  theme: ThemeMode;
  viewMode: 'editorial' | 'simulator';
  activeSection: NavSectionId;
  onNavigateSection: (section: NavSectionId) => void;
  onEnterSimulator: () => void;
  onToggleTheme: (originEl?: HTMLElement | null) => void;
  onOpenCommandPalette: () => void;
}

const NAV_ITEMS: Array<{ id: NavSectionId; zh: string; en: string }> = [
  { id: 'hero', zh: '首頁', en: 'Home' },
  { id: 'about', zh: '認識平台', en: 'Platform' },
  { id: 'scenarios', zh: '情境模擬', en: 'Scenarios' },
  { id: 'intelligence', zh: '道路安全資訊', en: 'Safety & Law' },
  { id: 'social-pulse', zh: '社群觀點', en: 'Social Pulse' },
  { id: 'how-it-works', zh: '使用指南', en: 'Guide' },
];

export function TopNav({
  theme,
  viewMode,
  activeSection,
  onNavigateSection,
  onEnterSimulator,
  onToggleTheme,
  onOpenCommandPalette,
}: TopNavProps) {
  const { t, locale, toggleLocale } = useT();
  const isEn = locale === 'en';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const next = window.scrollY > 12;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleNavClick = (id: NavSectionId) => {
    setMobileMenuOpen(false);
    onNavigateSection(id);
  };

  return (
    <header
      data-testid="top-nav"
      data-scrolled={scrolled ? 'true' : 'false'}
      className={`fixed top-0 inset-x-0 z-50 transition-all duration-200 border-x-0 border-t-0 ${
        scrolled
          ? 'tad-glass border-b border-[var(--color-border)]'
          : 'bg-[var(--color-bg)]/82 backdrop-blur-md border-b border-[var(--color-border-subtle)]'
      }`}
    >
      <div className="max-w-[1320px] h-14 mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        {/* Left: Brand Mark */}
        <button
          type="button"
          onClick={() => handleNavClick('hero')}
          aria-label={t('navScrollTopAria')}
          className="inline-flex items-center gap-2.5 text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)] hover:text-[var(--accent-functional)] transition-colors duration-200 cursor-pointer whitespace-nowrap shrink-0"
        >
          <span className="w-2 h-2 rounded-full bg-[var(--accent-functional)] shrink-0" />
          <span>TAD Taiwan</span>
        </button>

        {/* Center: Editorial Navigation Links (Desktop >= lg) */}
        <nav
          aria-label={isEn ? 'Primary Navigation' : '主導覽列'}
          className="hidden lg:flex items-center gap-1 text-[13px] font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = viewMode === 'editorial' && activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-link-${item.id}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleNavClick(item.id)}
                className={`relative px-3 py-1.5 rounded-[8px] transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="topnav-active-pill"
                    transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.9 }}
                    className="pointer-events-none absolute inset-0 rounded-[8px] bg-[var(--bg-surface-elevated)] border border-[var(--accent-metallic-hairline)]"
                  >
                    <span className="absolute bottom-0 inset-x-3 h-[1.5px] rounded-full bg-[var(--accent-functional)]" />
                  </motion.span>
                )}
                <span className="relative z-10">{isEn ? item.en : item.zh}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Utility Controls + Primary CTA */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            data-testid="open-cmdk"
            aria-label={t('navOpenCmdkAria')}
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/80 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-[0.98] transition-all duration-200 cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <kbd className="font-mono-tech text-[10.5px] text-[var(--text-muted)]">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={(e) => onToggleTheme(e.currentTarget)}
            data-testid="theme-toggle"
            aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.98] transition-all duration-200 cursor-pointer whitespace-nowrap text-[12.5px] font-medium"
          >
            {theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Sun className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="hidden md:inline">
              {theme === 'dark' ? t('navThemeDark') : t('navThemeLight')}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleLocale}
            data-testid="lang-toggle"
            aria-label={t('navLangAria')}
            className="inline-flex items-center h-8 px-2 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.98] transition-all duration-200 cursor-pointer whitespace-nowrap font-mono-tech text-[11.5px]"
          >
            {t('navLangLabel')}
          </button>

          <button
            type="button"
            data-testid="nav-start-sim"
            onClick={() => {
              setMobileMenuOpen(false);
              onEnterSimulator();
            }}
            className={`inline-flex items-center gap-1.5 h-8 px-3 sm:px-3.5 rounded-[8px] text-[12.5px] font-semibold active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer whitespace-nowrap ${
              viewMode === 'simulator'
                ? 'bg-[var(--accent-functional-soft)] text-[var(--accent-functional)] border border-[var(--accent-functional)]/35'
                : 'bg-[var(--accent-functional)] hover:bg-[var(--accent-functional-hover)] text-[var(--accent-ink)]'
            }`}
          >
            <span>
              {viewMode === 'simulator'
                ? isEn
                  ? '3D Active'
                  : '模擬進行中'
                : isEn
                  ? 'Start Simulation'
                  : '開始模擬'}
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </button>

          {/* Mobile Drawer Trigger (< lg) */}
          <button
            type="button"
            data-testid="mobile-menu-toggle"
            aria-expanded={mobileMenuOpen}
            aria-label={isEn ? 'Toggle navigation menu' : '開啟導覽選單'}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/70 text-[var(--text-primary)] active:scale-[0.96] transition-all cursor-pointer shrink-0"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Clean Mobile Slide-Down Menu Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-nav-drawer"
            data-testid="mobile-nav-drawer"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="lg:hidden border-t border-[var(--border-hairline)] bg-[var(--bg-surface-solid)] px-4 py-3 space-y-1"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = viewMode === 'editorial' && activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full min-h-[44px] px-3 rounded-[8px] flex items-center justify-between text-left text-[14px] transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{isEn ? item.en : item.zh}</span>
                  {isActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)]" />
                  )}
                </button>
              );
            })}
            <div className="pt-2 mt-2 border-t border-[var(--border-hairline)] flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenCommandPalette();
                }}
                className="flex-1 min-h-[44px] px-3 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{isEn ? 'Search 40 Scenarios (⌘K)' : '搜尋 40 情境 (⌘K)'}</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
