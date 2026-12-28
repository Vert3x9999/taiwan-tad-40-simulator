import { useEffect, useRef, useState } from 'react';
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
  const { t, toggleLocale } = useT();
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
          ? 'bg-[var(--surface-elevated)] backdrop-blur-xl border-b border-[var(--border)]'
          : 'bg-transparent border-b border-transparent'
      }`}
    >
      <div className="max-w-[1440px] h-full mx-auto px-4 sm:px-6 lg:px-10 gap-2 flex items-center justify-between">
        <button
          type="button"
          onClick={onScrollTop}
          className="font-mono-tech text-[11.5px] sm:text-[12.5px] font-semibold tracking-[0.08em] text-[var(--text)] hover:text-[var(--accent)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          aria-label={t('navScrollTopAria')}
        >
          TAD // TW-40
        </button>

        <nav className="flex items-center gap-1 sm:gap-2 font-mono-tech text-[11px] sm:text-[12px] whitespace-nowrap shrink-0">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            data-testid="open-cmdk"
            className="px-2 py-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
            aria-label={t('navOpenCmdkAria')}
          >
            [ ⌘K ]
          </button>

          <button
            type="button"
            onClick={onJumpOpenData}
            data-testid="nav-open-data"
            className="hidden sm:inline-flex px-2 py-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('navOpenData')}
          </button>

          <button
            ref={themeBtnRef}
            type="button"
            onClick={() => onToggleTheme(themeBtnRef.current)}
            data-testid="theme-toggle"
            aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
            className="px-2 py-1 rounded-lg text-[var(--text)] font-medium hover:bg-[var(--border)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            {theme === 'dark' ? t('navThemeDark') : t('navThemeLight')}
          </button>

          <button
            type="button"
            onClick={toggleLocale}
            data-testid="lang-toggle"
            aria-label={t('navLangAria')}
            className="px-2 py-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('navLangLabel')}
          </button>
        </nav>
      </div>
    </header>
  );
}
