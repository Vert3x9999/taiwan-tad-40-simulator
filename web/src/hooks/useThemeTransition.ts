import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import type { ThemeMode } from '../types/tad';

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

type StartViewTransitionFn = (callback: () => void) => ViewTransitionLike;

function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') {
      return attr;
    }
  }
  try {
    const saved = localStorage.getItem('tad-theme');
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // ignore storage failures
  }
  return 'dark';
}

function applyTheme(next: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', next);
  root.classList.remove('dark', 'light');
  root.classList.add(next);
}

export function useThemeTransition() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem('tad-theme', theme);
    } catch {
      // ignore storage failures
    }
  }, [theme]);

  const toggleTheme = useCallback(
    (originEl?: HTMLElement | null) => {
      const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
      const startTransition = (
        document as unknown as { startViewTransition?: StartViewTransitionFn }
      ).startViewTransition?.bind(document);

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (!startTransition || prefersReducedMotion) {
        applyTheme(next);
        setTheme(next);
        return;
      }

      let x = window.innerWidth - 48;
      let y = 28;
      if (originEl) {
        const rect = originEl.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }

      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      try {
        const transition = startTransition(() => {
          flushSync(() => {
            applyTheme(next);
            setTheme(next);
          });
        });

        transition.ready
          .then(() => {
            document.documentElement.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${endRadius}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: 520,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                pseudoElement: '::view-transition-new(root)',
              }
            );
          })
          .catch(() => {
            // fallback already applied
          });
      } catch {
        applyTheme(next);
        setTheme(next);
      }
    },
    [theme]
  );

  return { theme, toggleTheme };
}
