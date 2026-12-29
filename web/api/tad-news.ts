// Vercel Serverless Function: GET /api/tad-news
// Zero-key public Google News Taiwan RSS aggregator for TAD Taiwan Traffic Intelligence.
// - Fetches 3 curated road-safety / ADAS / highway RSS queries in parallel (4500ms timeout each)
// - Native lightweight XML parser (zero external dependencies)
// - Deduplicates, sorts newest-first, and serves with Vercel CDN SWR cache headers
// - Strictly honest degraded fallback: NEVER fabricates headlines or dates, NEVER returns HTTP 500.

export type NewsCategory = 'policy' | 'adas' | 'highway';

export interface ParsedNewsItem {
  id: string;
  title: string;
  link: string;
  pubDate: string;
  publishedAtMs: number;
  source: string;
  category: NewsCategory;
}

interface VercelReq {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
}

const UPSTREAM_TIMEOUT_MS = 4500;
const MAX_TOTAL_ITEMS = 12;
const MAX_PER_FEED = 6;

const FEED_SPECS: Record<'zh-TW' | 'en', Array<{ category: NewsCategory; query: string }>> = {
  'zh-TW': [
    { category: 'policy', query: '台灣 道路安全 交通法規 OR 輔助駕駛 規定' },
    { category: 'adas', query: '台灣 輔助駕駛 OR Tesla FSD OR TAD 自駕' },
    { category: 'highway', query: '台灣 國道 輔助駕駛 事故 OR 路測' },
  ],
  en: [
    { category: 'policy', query: 'Taiwan road safety traffic law driver assistance' },
    { category: 'adas', query: 'Taiwan Tesla FSD TAD autonomous driving' },
    { category: 'highway', query: 'Taiwan freeway highway driver assistance safety' },
  ],
};

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

export function parseRssItems(xml: string, category: NewsCategory): ParsedNewsItem[] {
  const out: ParsedNewsItem[] = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRe.exec(xml)) !== null && out.length < MAX_PER_FEED) {
    const block = match[1];
    const rawTitle = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const pubDate = extractTag(block, 'pubDate');
    let source = extractTag(block, 'source');

    if (!rawTitle || !link || !/^https?:\/\//i.test(link)) continue;

    // Google News RSS often appends " - Source Name" to titles; strip duplicate suffix cleanly
    let title = rawTitle;
    if (!source) {
      const dashIdx = rawTitle.lastIndexOf(' - ');
      if (dashIdx > 8) {
        source = rawTitle.slice(dashIdx + 3).trim();
        title = rawTitle.slice(0, dashIdx).trim();
      }
    } else if (rawTitle.endsWith(` - ${source}`)) {
      title = rawTitle.slice(0, -(source.length + 3)).trim();
    }

    const parsedMs = pubDate ? Date.parse(pubDate) : NaN;
    const publishedAtMs = Number.isFinite(parsedMs) ? parsedMs : 0;

    out.push({
      id: `${category}-${publishedAtMs}-${out.length}`,
      title,
      link,
      pubDate,
      publishedAtMs,
      source: source || 'Google News',
      category,
    });
  }

  return out;
}

export function deduplicateAndSortNews(items: ParsedNewsItem[]): ParsedNewsItem[] {
  const seen = new Set<string>();
  const unique: ParsedNewsItem[] = [];

  const sorted = [...items].sort((a, b) => b.publishedAtMs - a.publishedAtMs);
  for (const item of sorted) {
    const key = item.title
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]+/gu, '')
      .slice(0, 48);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
    if (unique.length >= MAX_TOTAL_ITEMS) break;
  }

  return unique;
}

function buildGoogleNewsRssUrl(query: string, locale: 'zh-TW' | 'en'): string {
  const params =
    locale === 'en'
      ? `q=${encodeURIComponent(query)}&hl=en-US&gl=TW&ceid=TW:en`
      : `q=${encodeURIComponent(query)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`;
  return `https://news.google.com/rss/search?${params}`;
}

async function fetchSingleFeed(
  query: string,
  category: NewsCategory,
  locale: 'zh-TW' | 'en',
  fetchImpl: typeof fetch = fetch
): Promise<ParsedNewsItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const url = buildGoogleNewsRssUrl(query, locale);
    const res = await fetchImpl(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'TAD-Taiwan-Traffic-Intelligence/1.0 (+https://taiwan-tad-40-simulator.vercel.app)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const xml = await res.text();
    if (!xml.includes('<item')) {
      return [];
    }
    return parseRssItems(xml, category);
  } finally {
    clearTimeout(timer);
  }
}

export async function collectTaiwanTrafficNews(
  locale: 'zh-TW' | 'en',
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  degraded: boolean;
  locale: 'zh-TW' | 'en';
  fetchedAt: string;
  items: ParsedNewsItem[];
  reason?: string;
}> {
  const specs = FEED_SPECS[locale];
  const settled = await Promise.allSettled(
    specs.map((spec) => fetchSingleFeed(spec.query, spec.category, locale, fetchImpl))
  );

  const collected: ParsedNewsItem[] = [];
  let succeededFeeds = 0;
  const errors: string[] = [];

  for (const result of settled) {
    if (result.status === 'fulfilled') {
      succeededFeeds += 1;
      collected.push(...result.value);
    } else {
      errors.push(result.reason instanceof Error ? result.reason.message : 'fetch_failed');
    }
  }

  const items = deduplicateAndSortNews(collected);
  const fetchedAt = new Date().toISOString();

  if (succeededFeeds === 0 || items.length === 0) {
    return {
      ok: false,
      degraded: true,
      locale,
      fetchedAt,
      items: [],
      reason: errors[0] || 'no_items_available',
    };
  }

  return {
    ok: true,
    degraded: false,
    locale,
    fetchedAt,
    items,
  };
}

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({
      ok: false,
      degraded: true,
      fetchedAt: new Date().toISOString(),
      items: [],
      reason: 'method_not_allowed',
    });
    return;
  }

  const rawLocale = Array.isArray(req.query?.locale)
    ? req.query?.locale[0]
    : req.query?.locale;
  const locale: 'zh-TW' | 'en' = rawLocale === 'en' ? 'en' : 'zh-TW';

  try {
    const payload = await collectTaiwanTrafficNews(locale);
    res.status(200).json(payload);
  } catch (err) {
    res.status(200).json({
      ok: false,
      degraded: true,
      locale,
      fetchedAt: new Date().toISOString(),
      items: [],
      reason: err instanceof Error ? err.message : 'upstream_error',
    });
  }
}
