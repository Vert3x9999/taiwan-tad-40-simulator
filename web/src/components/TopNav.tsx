import { useEffect, useRef, useState } from 'react';
import { Moon, Search, Sun } from 'lucide-react';
import { useT } from '../i18n/dict';
import type { ThemeMode } from '../types/tad';

interface TopNavProps {
  theme: ThemeMode;
  onToggleTheme: (originEl?: HTMLElement | null) => void;
  onOpenCommandPalette: () => void;
  onScrollTop: () => void;
  onJumpOpenData: () => void;
}

export function TopNav({
  theme,
  onToggleTheme,
  onOpenCommandPalette,
  onScrollTop,
  onJumpOpenData,
}: TopNavProps) {
  const { t, locale, toggleLocale } = useT();
  const [scrolled, setScrolled] = useState(false);
  const themeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`fixed top-0 inset-x-0 z-50 h-14 transition-colors duration-200 ${
        scrolled
          ? 'tad-glass border-x-0 border-t-0'
          : 'bg-transparent border-b border-transparent'
      }`}
    >
      <div className="max-w-[1440px] h-full mx-auto px-4 sm:px-6 lg:px-10 gap-3 flex items-center justify-between">
        <button
          type="button"
          onClick={onScrollTop}
          className="inline-flex items-center gap-2.5 text-[14px] font-semibold tracking-tight text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          aria-label={t('navScrollTopAria')}
        >
          <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />
          <span>TAD Taiwan</span>
          <span className="hidden sm:inline text-[12px] font-normal text-[var(--text-secondary)]">
            {locale === 'en' ? '40 Scenarios' : '40 情境模擬'}
          </span>
        </button>

        <nav className="flex items-center gap-1.5 sm:gap-2 text-[12.5px] font-medium whitespace-nowrap shrink-0">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            data-testid="open-cmdk"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/75 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer whitespace-nowrap shrink-0"
            aria-label={t('navOpenCmdkAria')}
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline text-[12px]">
              {locale === 'en' ? 'Search' : '搜尋情境'}
            </span>
            <kbd className="font-mono-tech text-[10.5px] text-[var(--text-muted)] pl-0.5">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={onJumpOpenData}
            data-testid="nav-open-data"
            className="hidden sm:inline-flex items-center h-8 px-2.5 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('navOpenData')}
          </button>

          <button
            ref={themeBtnRef}
            type="button"
            onClick={() => onToggleTheme(themeBtnRef.current)}
            data-testid="theme-toggle"
            aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer whitespace-nowrap shrink-0"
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

          <button
            type="button"
            onClick={toggleLocale}
            data-testid="lang-toggle"
            aria-label={t('navLangAria')}
            className="inline-flex items-center h-8 px-2.5 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.98] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer whitespace-nowrap shrink-0 font-mono-tech text-[11.5px]"
          >
            {t('navLangLabel')}
          </button>
        </nav>
      </div>
    </header>
  );
}
