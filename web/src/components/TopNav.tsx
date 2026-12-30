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
  | 'social-pulse';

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
  { id: 'simulation', zh: '3D 模擬', en: 'Simulation' },
  { id: 'scenarios', zh: '40 情境', en: 'Scenarios' },
  { id: 'intelligence', zh: '安全與法規', en: 'Intelligence' },
  { id: 'social-pulse', zh: '社群觀點', en: 'Social Pulse' },
];

/**
 * TAD AUTOMOTIVE ENGINEERING — Ultra-Minimal Tesla-Inspired Top Navigation (52px)
 *
 * Transparent over the full-viewport Hero cyclorama, smoothly frosting on scroll.
 * Zero boxed button containers; pure typography, calm spacing, clear primary CTA.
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
      const next = window.scrollY > 20;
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
      className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${
        scrolled
          ? 'bg-[var(--bg-surface-translucent)] backdrop-blur-xl border-b border-[var(--color-border)]'
          : 'bg-[var(--color-bg)]/88 backdrop-blur-md border-b border-[var(--color-border-subtle)]'
      }`}
    >
      <div className="max-w-[1380px] h-[54px] mx-auto px-5 sm:px-8 flex items-center justify-between gap-4">
        {/* Left: Quiet Proprietary TAD / 40 Identity */}
        <button
          type="button"
          onClick={() => handleNavClick('hero')}
          aria-label={t('navScrollTopAria')}
          className="inline-flex items-center hover:opacity-80 transition-opacity cursor-pointer shrink-0"
        >
          <TadBrandMark variant="nav" />
        </button>

        {/* Center: Clean Airy Editorial Links (Zero Pill Boxes) */}
        <nav
          aria-label={isEn ? 'Primary Navigation' : '主導覽列'}
          className="hidden lg:flex items-center gap-1 text-[13.5px]"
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
                className={`relative px-3.5 py-1.5 rounded-[4px] transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-[var(--color-text-primary)] font-medium'
                    : 'text-[var(--color-text-secondary)] font-normal hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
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

        {/* Right: Borderless Quiet Utilities + Clear Primary CTA */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            data-testid="open-cmdk"
            aria-label={t('navOpenCmdkAria')}
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <kbd className="font-mono-tech text-[11px] text-[var(--color-text-muted)]">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={(e) => onToggleTheme(e.currentTarget)}
            data-testid="theme-toggle"
            aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer whitespace-nowrap text-[12.5px] font-normal"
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
            className="inline-flex items-center h-8 px-2 rounded-[4px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer whitespace-nowrap font-mono-tech text-[11.5px] font-normal"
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
            className="ml-1 inline-flex items-center h-8 px-4 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[12.5px] font-medium active:scale-[0.98] transition-colors cursor-pointer whitespace-nowrap"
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
            className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-[4px] text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer shrink-0"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Minimal Mobile Slide-Down Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-nav-drawer"
            data-testid="mobile-nav-drawer"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="lg:hidden border-t border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 space-y-1"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = viewMode === 'editorial' && activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full min-h-[44px] px-2 flex items-center justify-between text-left text-[14.5px] transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[var(--color-text-primary)] font-medium'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <span>{isEn ? item.en : item.zh}</span>
                  {isActive && <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-brand-orange)]" />}
                </button>
              );
            })}
            <div className="pt-3 mt-2 border-t border-[var(--color-border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenCommandPalette();
                }}
                className="w-full min-h-[42px] px-3 rounded-[4px] border border-[var(--color-border)] text-[var(--color-text-secondary)] text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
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
