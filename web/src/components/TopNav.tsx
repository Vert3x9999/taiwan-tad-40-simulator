import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, Moon, Search, Sun, X } from 'lucide-react';
import { useT } from '../i18n/dict';
import { TadBrandMark } from './TadBrandMark';
import type { ThemeMode } from '../types/tad';

export type NavSectionId =
  | 'hero'
  | 'about'
  | 'simulation'
  | 'scenarios'
  | 'how-it-works'
  | 'intelligence'
  | 'community';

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
  { id: 'about', zh: '認識 TAD', en: 'About' },
  { id: 'scenarios', zh: '情境探索', en: 'Scenarios' },
  { id: 'intelligence', zh: '道路安全資訊', en: 'Intelligence' },
  { id: 'community', zh: '社群觀點', en: 'Community' },
  { id: 'how-it-works', zh: '使用指南', en: 'Guide' },
];

/**
 * 04. NAVIGATION — Clean Architectural Sticky Bar (68px desktop, max-w-1440px)
 *
 * Left: TAD / 40 brand identity
 * Center: 5 clean editorial links (Home, Platform, Scenarios, Road Safety, Guide)
 * Right: Minimalist theme toggle, quiet locale toggle, primary Start Simulation CTA
 * Zero excessive glassmorphism or glowing chrome.
 */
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
      className={`fixed top-0 inset-x-0 z-50 bg-[var(--color-bg)] transition-colors duration-200 border-b ${
        scrolled ? 'border-[var(--color-border)]' : 'border-[var(--color-border-subtle)]'
      }`}
    >
      <div className="max-w-[1440px] h-[60px] lg:h-[68px] mx-auto px-5 sm:px-8 lg:px-10 flex items-center justify-between gap-4">
        {/* Left: TAD / 40 Identity */}
        <button
          type="button"
          onClick={() => handleNavClick('hero')}
          aria-label={t('navScrollTopAria')}
          className="inline-flex items-center hover:opacity-80 transition-opacity cursor-pointer shrink-0"
        >
          <TadBrandMark variant="nav" />
        </button>

        {/* Center: 5 Airy Navigation Links */}
        <nav
          aria-label={isEn ? 'Primary Navigation' : '主導覽列'}
          className="hidden lg:flex items-center gap-2 xl:gap-4 text-[14px]"
        >
          {NAV_ITEMS.map((item) => {
            const isActive =
              viewMode === 'editorial' &&
              (activeSection === item.id ||
                (item.id === 'about' && activeSection === 'simulation'));
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-link-${item.id}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleNavClick(item.id)}
                className={`relative px-3.5 py-2 transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-[var(--color-text-primary)] font-medium'
                    : 'text-[var(--color-text-secondary)] font-normal hover:text-[var(--color-text-primary)]'
                }`}
              >
                <span>{isEn ? item.en : item.zh}</span>
                {isActive && (
                  <motion.span
                    layoutId="topnav-active-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.85 }}
                    className="pointer-events-none absolute bottom-0 inset-x-3.5 h-[1.5px] bg-[var(--color-brand-orange)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Restrained Theme / Locale Controls + Primary CTA */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => onToggleTheme(e.currentTarget)}
            data-testid="theme-toggle"
            aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
            className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-[3px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer whitespace-nowrap text-[13px] font-normal"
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
            className="hidden sm:inline-flex items-center h-9 px-2 rounded-[3px] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer whitespace-nowrap font-mono-tech text-[11.5px] font-normal"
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
            className="ml-1 inline-flex items-center h-9 px-4 sm:px-5 rounded-[3px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[13px] font-medium active:scale-[0.98] transition-colors cursor-pointer whitespace-nowrap"
          >
            {viewMode === 'simulator'
              ? isEn
                ? '3D Active'
                : '模擬進行中'
              : isEn
                ? 'Start Simulation'
                : '開始模擬'}
          </button>

          {/* Mobile Drawer Trigger (< lg) */}
          <button
            type="button"
            data-testid="mobile-menu-toggle"
            aria-expanded={mobileMenuOpen}
            aria-label={isEn ? 'Toggle navigation menu' : '開啟導覽選單'}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-[3px] text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer shrink-0"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Clean Mobile Slide-Down Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-nav-drawer"
            data-testid="mobile-nav-drawer"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="lg:hidden border-t border-[var(--color-border)] bg-[var(--color-bg)] px-5 py-4 space-y-1"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = viewMode === 'editorial' && activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full min-h-[44px] px-2 flex items-center justify-between text-left text-[15px] transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[var(--color-text-primary)] font-medium'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <span>{isEn ? item.en : item.zh}</span>
                  {isActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-brand-orange)]" />
                  )}
                </button>
              );
            })}
            <div className="pt-3 mt-2 border-t border-[var(--color-border-subtle)] flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenCommandPalette();
                }}
                className="flex-1 min-h-[42px] px-3 rounded-[3px] border border-[var(--color-border)] text-[var(--color-text-secondary)] text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{isEn ? 'Search 40 Scenarios' : '搜尋 40 情境'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleLocale();
                  setMobileMenuOpen(false);
                }}
                className="min-h-[42px] px-4 rounded-[3px] border border-[var(--color-border)] font-mono-tech text-[12px] text-[var(--color-text-secondary)] cursor-pointer"
              >
                {t('navLangLabel')}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
