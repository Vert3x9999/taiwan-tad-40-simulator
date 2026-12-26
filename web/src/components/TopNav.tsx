import { useEffect, useRef, useState } from 'react';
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
          aria-label="Scroll to top"
        >
          TAD // TW-40
        </button>

        <nav className="flex items-center gap-4 sm:gap-6 font-mono-tech text-[11px] sm:text-[12px]">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            data-testid="open-cmdk"
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
            aria-label="Open command palette"
          >
            [ ⌘K ]
          </button>

          <button
            type="button"
            onClick={onJumpOpenData}
            data-testid="nav-open-data"
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            [ open data ]
          </button>

          <button
            ref={themeBtnRef}
            type="button"
            onClick={() => onToggleTheme(themeBtnRef.current)}
            data-testid="theme-toggle"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="text-[var(--text)] hover:opacity-75 transition-opacity cursor-pointer"
          >
            {theme === 'dark' ? '[ ☾ dark ]' : '[ ☀ light ]'}
          </button>
        </nav>
      </div>
    </header>
  );
}
