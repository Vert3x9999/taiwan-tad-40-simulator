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
      className={`fixed top-0 inset-x-0 z-50 h-14 transition-colors duration-300 ${
        scrolled
          ? 'bg-[var(--surface-elevated)] backdrop-blur-md border-b border-[var(--border)]'
          : 'bg-transparent border-b border-transparent'
      }`}
    >
      <div className="max-w-[1440px] h-full mx-auto px-6 lg:px-10 flex items-center justify-between">
        <button
          type="button"
          onClick={onScrollTop}
          className="font-mono-tech text-[12px] tracking-[0.16em] text-[var(--text)] hover:opacity-75 transition-opacity cursor-pointer"
          aria-label={t('navScrollTopAria')}
        >
          TAD // TW-40
        </button>

        <nav className="flex items-center gap-4 sm:gap-6 font-mono-tech text-[11px] sm:text-[12px]">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            data-testid="open-cmdk"
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
            aria-label={t('navOpenCmdkAria')}
          >
            [ ⌘K ]
          </button>

          <button
            type="button"
            onClick={onJumpOpenData}
            data-testid="nav-open-data"
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            {t('navOpenData')}
          </button>

          <button
            ref={themeBtnRef}
            type="button"
            onClick={() => onToggleTheme(themeBtnRef.current)}
            data-testid="theme-toggle"
            aria-label={theme === 'dark' ? t('navThemeToLightAria') : t('navThemeToDarkAria')}
            className="text-[var(--text)] hover:opacity-75 transition-opacity cursor-pointer"
          >
            {theme === 'dark' ? t('navThemeDark') : t('navThemeLight')}
          </button>

          <button
            type="button"
            onClick={toggleLocale}
            data-testid="lang-toggle"
            aria-label={t('navLangAria')}
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            {t('navLangLabel')}
          </button>
        </nav>
      </div>
    </header>
  );
}
