export const PRODUCTION_ORIGIN = 'https://taiwan-tad-40-simulator.vercel.app';

const SCENARIO_CODE_RE = /^S(0[1-9]|[1-3]\d|40)$/i;

export function normalizeScenarioCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  if (!SCENARIO_CODE_RE.test(trimmed)) return null;
  return trimmed;
}

export interface InitialRouteResolution {
  viewMode: 'editorial' | 'simulator';
  code: string;
  invalidRequestedCode: string | null;
}

/**
 * Parses `/?scenario=S01` (primary canonical URL) and `/scenario/S01` (compatible alias),
 * plus legacy `?view=sim` / `?showcase=tw-structures` / `#stage` deep links.
 * Invalid scenario IDs gracefully fall back to `S01` with `invalidRequestedCode` populated
 * so the UI can show a friendly redirect notice + home button.
 */
export function resolveScenarioRouteFromLocation(
  loc: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location
): InitialRouteResolution {
  const params = new URLSearchParams(loc.search);
  const queryRaw = params.get('scenario') ?? params.get('s');

  const pathMatch = loc.pathname.match(/^\/scenario\/([^/?#]+)\/?$/i);
  const pathRaw = pathMatch ? decodeURIComponent(pathMatch[1]) : null;

  const requestedRaw = queryRaw ?? pathRaw;
  if (requestedRaw !== null && requestedRaw.trim() !== '') {
    const valid = normalizeScenarioCode(requestedRaw);
    if (valid) {
      return {
        viewMode: 'simulator',
        code: valid,
        invalidRequestedCode: null,
      };
    }
    return {
      viewMode: 'simulator',
      code: 'S01',
      invalidRequestedCode: requestedRaw.trim().slice(0, 24),
    };
  }

  if (
    params.get('view') === 'sim' ||
    params.get('showcase') === 'tw-structures' ||
    loc.hash === '#stage'
  ) {
    return {
      viewMode: 'simulator',
      code: 'S01',
      invalidRequestedCode: null,
    };
  }

  return {
    viewMode: 'editorial',
    code: 'S01',
    invalidRequestedCode: null,
  };
}

export function isLocalDevOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(origin);
}

/**
 * Canonical direct scenario URL (`/?scenario=SXX`).
 * Always works on both local preview and production, ideal for F5 refresh & QR scanning.
 */
export function buildDirectScenarioUrl(code: string, origin?: string): string {
  const safeCode = normalizeScenarioCode(code) ?? 'S01';
  const base =
    origin ||
    (typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : PRODUCTION_ORIGIN);
  return `${base.replace(/\/$/, '')}/?scenario=${safeCode}`;
}

/**
 * Public-facing canonical direct URL displayed on IG Story cards & encoded in QR codes
 * (always points to the production domain so exported cards remain scannable anywhere).
 */
export function buildPublicDirectScenarioUrl(code: string): string {
  const safeCode = normalizeScenarioCode(code) ?? 'S01';
  return `${PRODUCTION_ORIGIN}/?scenario=${safeCode}`;
}

/**
 * Social-preview share URL:
 * - On production origins, uses the isolated `/api/share?s=SXX` endpoint so LINE / FB /
 *   Threads / X / Discord crawlers receive per-scenario OG metadata while browsers 302
 *   directly into `/?scenario=SXX`.
 * - On localhost static preview, uses `/?scenario=SXX` so copying & opening locally works cleanly.
 */
export function buildSocialShareUrl(code: string, origin?: string): string {
  const safeCode = normalizeScenarioCode(code) ?? 'S01';
  const resolvedOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : PRODUCTION_ORIGIN);
  if (isLocalDevOrigin(resolvedOrigin)) {
    return `${resolvedOrigin.replace(/\/$/, '')}/?scenario=${safeCode}`;
  }
  return `${resolvedOrigin.replace(/\/$/, '')}/api/share?s=${safeCode}`;
}

export function syncBrowserUrlForView(
  viewMode: 'editorial' | 'simulator',
  code: string,
  method: 'replace' | 'push' = 'replace'
): void {
  if (typeof window === 'undefined' || !window.history) return;
  const safeCode = normalizeScenarioCode(code) ?? 'S01';
  const target = viewMode === 'simulator' ? `/?scenario=${safeCode}` : '/';
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === target) return;
  try {
    if (method === 'push') {
      window.history.pushState({ viewMode, code: safeCode }, '', target);
    } else {
      window.history.replaceState({ viewMode, code: safeCode }, '', target);
    }
  } catch {
    // ignore SecurityError in restricted iframe environments
  }
}
