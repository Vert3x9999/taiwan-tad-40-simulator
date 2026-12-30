import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Menu, Moon, Search, Sun, X } from 'lucide-react';
import { useT } from '../i18n/dict';
import { TadBrandMark } from './TadBrandMark';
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
          : 'bg-[var(--color-bg)]/88 backdrop-blur-md border-b border-[var(--color-border-subtle)]'
      }`}
    >
      {/* Subtle 1px brushed champagne architectural crest */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 h-px opacity-70"
        style={{
          background:
            'linear-gradient(90deg, transparent 5%, var(--color-bronze) 24%, var(--color-gold-highlight) 50%, var(--color-bronze) 76%, transparent 95%)',
        }}
      />

      <div className="max-w-[1320px] h-14 mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        {/* Left: Proprietary TAD / 40 Engineering Atelier Mark */}
        <button
          type="button"
          onClick={() => handleNavClick('hero')}
          aria-label={t('navScrollTopAria')}
          className="inline-flex items-center hover:opacity-90 transition-opacity duration-150 cursor-pointer shrink-0"
        >
          <TadBrandMark variant="nav" />
        </button>

        {/* Center: Architectural Hairline-Underlined Navigation (Zero Pill Clutter) */}
        <nav
          aria-label={isEn ? 'Primary Navigation' : '主導覽列'}
          className="hidden lg:flex items-center h-full gap-1 text-[13.5px]"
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
                className={`relative h-full px-3.5 inline-flex items-center transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-[var(--color-text-primary)] font-semibold'
                    : 'text-[var(--color-text-secondary)] font-normal hover:text-[var(--color-text-primary)]'
                }`}
              >
                <span className="relative z-10">{isEn ? item.en : item.zh}</span>
                {isActive && (
                  <motion.span
                    layoutId="topnav-active-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.85 }}
                    className="pointer-events-none absolute bottom-0 inset-x-2 h-[2px]"
                    style={{
                      background:
                        'linear-gradient(90deg, var(--color-bronze), var(--color-gold-highlight), var(--color-brand-orange))',
                    }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Flush Hairline-Joined Utility Strip + Sharp Chamfered CTA */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center h-8 rounded-[4px] border border-[var(--color-border)] bg-[var(--color-surface-inset)] divide-x divide-[var(--color-border)] overflow-hidden">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              data-testid="open-cmdk"
              aria-label={t('navOpenCmdkAria')}
              className="hidden sm:inline-flex items-center gap-1.5 h-full px-2.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors duration-150 cursor-pointer whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
              <kbd className="font-mono-tech text-[11px] text-[var(--color-text-muted)]">⌘K</kbd>
            </button>

            <button
              type="button"
              onClick={(e) => onToggleTheme(e.currentTarget)}
              data-testid="theme-toggle"
              aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
              className="inline-flex items-center gap-1.5 h-full px-2.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors duration-150 cursor-pointer whitespace-nowrap text-[12px] font-medium"
            >
              {theme === 'dark' ? (
                <Moon className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
              ) : (
                <Sun className="w-3.5 h-3.5 shrink-0 text-[var(--color-gold)]" />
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
              className="inline-flex items-center h-full px-2.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors duration-150 cursor-pointer whitespace-nowrap font-mono-tech text-[11.5px] font-medium"
            >
              {t('navLangLabel')}
            </button>
          </div>

          <button
            type="button"
            data-testid="nav-start-sim"
            onClick={() => {
              setMobileMenuOpen(false);
              onEnterSimulator();
            }}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[4px] text-[12.5px] font-semibold tracking-[0.01em] active:scale-[0.98] transition-all duration-150 cursor-pointer whitespace-nowrap ${
              viewMode === 'simulator'
                ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] border border-[var(--color-brand-orange)]/45'
                : 'bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)]'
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
            className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-[4px] border border-[var(--color-border)] bg-[var(--color-surface-inset)] text-[var(--color-text-primary)] active:scale-[0.96] transition-all cursor-pointer shrink-0"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Clean Architectural Mobile Slide-Down Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-nav-drawer"
            data-testid="mobile-nav-drawer"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="lg:hidden border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 space-y-0.5"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = viewMode === 'editorial' && activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full min-h-[44px] px-3 flex items-center justify-between text-left text-[14px] border-l-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'border-l-[var(--color-brand-orange)] bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] font-semibold'
                      : 'border-l-transparent text-[var(--color-text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <span>{isEn ? item.en : item.zh}</span>
                  {isActive && (
                    <span className="font-mono-tech text-[10px] tracking-[0.14em] uppercase tad-champagne-text">
                      ACTIVE
                    </span>
                  )}
                </button>
              );
            })}
            <div className="pt-2.5 mt-2 border-t border-[var(--color-border-subtle)] flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenCommandPalette();
                }}
                className="flex-1 min-h-[42px] px-3 rounded-[4px] border border-[var(--color-border)] bg-[var(--color-surface-inset)] text-[var(--color-text-secondary)] text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[var(--color-gold)]" />
                <span>{isEn ? 'Search 40 Scenarios (⌘K)' : '搜尋 40 情境 (⌘K)'}</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
