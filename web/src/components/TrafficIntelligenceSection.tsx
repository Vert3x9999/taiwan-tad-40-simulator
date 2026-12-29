import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, Sparkles } from 'lucide-react';
import {
  buildNewsAiPrompt,
  OFFICIAL_BASELINES,
  type NewsArticleItem,
  type NewsCategory,
  type TadNewsResponse,
} from '../data/trafficIntelligence';
import { useT } from '../i18n/dict';

export interface TrafficIntelligenceSectionProps {
  onAskAi: (prompt: string) => void;
  onSelectScenario: (code: string) => void;
}

function isLocalStaticHost(): boolean {
  if (typeof window === 'undefined') return true;
  if ((window as unknown as { __TAD_ENABLE_LOCAL_API__?: boolean }).__TAD_ENABLE_LOCAL_API__) {
    return false;
  }
  const h = window.location.hostname;
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function formatNewsDate(pubDate: string, locale: 'zh-TW' | 'en'): string {
  if (!pubDate) return '';
  const ts = Date.parse(pubDate);
  if (!Number.isFinite(ts)) return pubDate;
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-TW', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return pubDate;
  }
}

export function TrafficIntelligenceSection({
  onAskAi,
  onSelectScenario,
}: TrafficIntelligenceSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';

  const [loading, setLoading] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const [articles, setArticles] = useState<NewsArticleItem[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string>('');
  const [activeCategory, setActiveCategory] = useState<'all' | NewsCategory>('all');

  const fetchNews = useCallback(async () => {
    if (isLocalStaticHost()) {
      setLoading(false);
      setDegraded(true);
      setArticles([]);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/tad-news?locale=${locale}`, {
        headers: { Accept: 'application/json' },
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) {
        setDegraded(true);
        setArticles([]);
        return;
      }
      const data = (await res.json()) as TadNewsResponse;
      if (data.ok && Array.isArray(data.items) && data.items.length > 0) {
        setArticles(data.items);
        setDegraded(false);
        setFetchedAt(data.fetchedAt || '');
      } else {
        setArticles([]);
        setDegraded(true);
        setFetchedAt(data.fetchedAt || '');
      }
    } catch {
      setArticles([]);
      setDegraded(true);
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void fetchNews();
  }, [fetchNews]);

  const categoryLabels: Record<'all' | NewsCategory, string> = useMemo(
    () =>
      isEn
        ? {
            all: 'All Updates',
            policy: 'Law & Policy',
            adas: 'ADAS & Vehicles',
            highway: 'Freeway & Testing',
          }
        : {
            all: '全部動態',
            policy: '法規政策',
            adas: '輔助駕駛',
            highway: '國道與路測',
          },
    [isEn]
  );

  const filteredArticles = useMemo(() => {
    if (activeCategory === 'all') return articles;
    return articles.filter((a) => a.category === activeCategory);
  }, [articles, activeCategory]);

  const leadArticle = filteredArticles[0] ?? null;
  const secondaryArticles = filteredArticles.slice(1, 7);

  return (
    <section
      id="intelligence"
      data-testid="traffic-intelligence-section"
      className="py-20 lg:py-24 border-b border-[var(--border-hairline)] scroll-mt-16"
    >
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[var(--border-hairline)]">
          <div className="max-w-[60ch]">
            <div className="font-mono-tech text-[11px] tracking-[0.16em] uppercase text-[var(--accent-primary)]">
              {isEn ? '03 // Traffic Intelligence' : '03 // 道路安全與法規動態'}
            </div>
            <h2 className="font-display text-[clamp(1.75rem,3vw,2.5rem)] text-[var(--text-primary)] mt-3 leading-[1.22]">
              {isEn
                ? 'Official Taiwan legal baselines paired with live road-safety tracking.'
                : '台灣官方常設法規基準，結合即時道路安全新聞追蹤。'}
            </h2>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              data-testid="news-status-indicator"
              className="inline-flex items-center gap-1.5 font-mono-tech text-[11px] text-[var(--text-secondary)]"
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor:
                    !degraded && articles.length > 0
                      ? 'var(--status-safe)'
                      : 'var(--status-warn)',
                }}
              />
              <span>
                {loading
                  ? isEn
                    ? 'Refreshing RSS…'
                    : '同步即時 RSS 中…'
                  : !degraded && articles.length > 0
                    ? isEn
                      ? 'Live RSS Active'
                      : '即時 RSS 已同步'
                    : isEn
                      ? 'Official Baseline Mode'
                      : '官方常設參考模式'}
              </span>
            </span>

            <button
              type="button"
              data-testid="refresh-news-btn"
              disabled={loading}
              onClick={() => void fetchNews()}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-[0.98] disabled:opacity-50 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Refresh' : '重新整理'}</span>
            </button>
          </div>
        </div>

        {/* Tier 1: Official Standing Legal & Road-Safety Baselines (Always Rendered) */}
        <div className="mt-10">
          <div className="flex items-center justify-between gap-2 mb-4">
            <span className="font-mono-tech text-[11px] tracking-[0.14em] uppercase text-[var(--text-secondary)]">
              {isEn
                ? 'Tier 1 — Official Taiwan Standing References'
                : '第一層 — 台灣官方常設參考（永久可用）'}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {OFFICIAL_BASELINES.map((item) => {
              const title = isEn ? item.titleEn : item.titleZh;
              const tag = isEn ? item.tagEn : item.tagZh;
              const summary = isEn ? item.summaryEn : item.summaryZh;
              const source = isEn ? item.sourceEn : item.sourceZh;

              return (
                <article
                  key={item.id}
                  data-testid={`official-baseline-${item.id}`}
                  className="rounded-[12px] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-5 transition-colors duration-200"
                >
                  <div>
                    <div className="font-mono-tech text-[10.5px] font-semibold text-[var(--accent-primary)]">
                      {tag}
                    </div>
                    <h3 className="mt-2 text-[15.5px] font-semibold text-[var(--text-primary)] leading-snug">
                      {title}
                    </h3>
                    <p className="mt-2 text-[13px] text-[var(--text-secondary)] leading-[1.72]">
                      {summary}
                    </p>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-[var(--border-hairline)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.relatedCodes.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => onSelectScenario(code)}
                          className="px-2 py-0.5 rounded-[6px] bg-[var(--bg-elevated)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] font-mono-tech text-[10.5px] text-[var(--text-secondary)] transition-colors cursor-pointer tabular-nums"
                        >
                          {code} ↗
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-4 truncate max-w-[200px]"
                        title={source}
                      >
                        <span className="truncate">{source}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>

                      <button
                        type="button"
                        data-testid={`ask-ai-baseline-${item.id}`}
                        onClick={() => onAskAi(buildNewsAiPrompt(title, tag, locale))}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] hover:bg-[var(--accent)]/20 text-[var(--accent)] text-[11.5px] font-medium active:scale-[0.98] transition-all cursor-pointer shrink-0"
                      >
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>{isEn ? 'Ask TAD AI' : '問 TAD 助理'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Tier 2: Live RSS Traffic News Feed (Editorial Magazine Layout + Honest Degraded Fallback) */}
        <div className="mt-12 pt-10 border-t border-[var(--border-hairline)]">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div className="font-mono-tech text-[11px] tracking-[0.14em] uppercase text-[var(--text-secondary)]">
              {isEn
                ? 'Tier 2 — Live Taiwan Road-Safety & ADAS RSS Feed'
                : '第二層 — 即時道路安全與法規新聞追蹤（Google News Taiwan RSS）'}
            </div>

            {!degraded && articles.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                {(['all', 'policy', 'adas', 'highway'] as const).map((cat) => {
                  const active = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={`px-2.5 py-1 rounded-[8px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {categoryLabels[cat]}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-5 h-48 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] animate-pulse" />
              <div className="lg:col-span-7 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-14 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : !degraded && leadArticle ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Magazine Lead Story */}
              <article className="lg:col-span-5 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 flex flex-col justify-between gap-6">
                <div>
                  <div className="flex items-center justify-between gap-2 font-mono-tech text-[10.5px]">
                    <span className="text-[var(--accent-primary)] font-semibold">
                      {categoryLabels[leadArticle.category]}
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {formatNewsDate(leadArticle.pubDate, locale)}
                    </span>
                  </div>
                  <h3 className="mt-3 font-display text-[20px] text-[var(--text-primary)] leading-[1.35]">
                    {leadArticle.title}
                  </h3>
                  <div className="mt-2 text-[12px] text-[var(--text-secondary)]">
                    {leadArticle.source}
                  </div>
                </div>

                <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
                  <a
                    href={leadArticle.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors"
                  >
                    <span>{isEn ? 'Read Original Report' : '閱讀原始報導'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <button
                    type="button"
                    onClick={() =>
                      onAskAi(
                        buildNewsAiPrompt(
                          leadArticle.title,
                          categoryLabels[leadArticle.category],
                          locale
                        )
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--accent-soft)] hover:bg-[var(--accent)]/20 text-[var(--accent)] text-[12px] font-medium active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{isEn ? 'Ask TAD AI' : '問 TAD 助理'}</span>
                  </button>
                </div>
              </article>

              {/* Compact Secondary News List */}
              <div className="lg:col-span-7 divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                {secondaryArticles.map((art) => (
                  <div
                    key={art.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[10.5px] text-[var(--text-muted)]">
                        <span className="text-[var(--accent-primary)] font-medium">
                          {categoryLabels[art.category]}
                        </span>
                        <span>·</span>
                        <span>{art.source}</span>
                        {art.pubDate && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">
                              {formatNewsDate(art.pubDate, locale)}
                            </span>
                          </>
                        )}
                      </div>
                      <a
                        href={art.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-baseline gap-1.5 text-[14px] font-medium text-[var(--text-primary)] hover:text-[var(--accent)] leading-snug transition-colors"
                      >
                        <span>{art.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                      </a>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onAskAi(
                          buildNewsAiPrompt(
                            art.title,
                            categoryLabels[art.category],
                            locale
                          )
                        )
                      }
                      className="self-start sm:self-center inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent)] text-[11px] font-medium active:scale-[0.98] transition-all cursor-pointer shrink-0"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{isEn ? 'Ask AI' : '問 TAD 助理'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* Honest Degraded State — ZERO Fabricated Headlines */
            <div
              data-testid="news-degraded-notice"
              className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  {isEn
                    ? 'Live RSS news feed is currently in offline fallback mode.'
                    : '即時 RSS 新聞來源目前處於離線降級模式（絕不以假新聞填充）。'}
                </div>
                <p className="mt-1 text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                  {isEn
                    ? 'When deployed on Vercel, /api/tad-news fetches live Taiwan road-safety & ADAS headlines with 30-minute CDN caching. All official Taiwan references above remain clickable and ready for TAD AI analysis.'
                    : '部署於 Vercel 正式環境後，/api/tad-news 會透過伺服器端抓取台灣 Google News RSS 並提供 30 分鐘 CDN 快取；離線期間上方官方常設法規基準與「問 TAD 助理」皆可正常使用。'}
                </p>
                {fetchedAt && (
                  <div className="mt-1 font-mono-tech text-[10.5px] text-[var(--text-muted)] tabular-nums">
                    {isEn ? 'Last check: ' : '最後檢查：'}
                    {fetchedAt}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void fetchNews()}
                className="self-start sm:self-center inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] active:scale-[0.98] transition-all cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Retry Live Feed' : '重試即時新聞'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
