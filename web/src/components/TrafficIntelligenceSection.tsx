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
  onJumpOpenData?: () => void;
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

/**
 * Storytelling Band 4 — Digital Publication Editorial Layout for Road Safety & Law
 * Clean broadsheet column typography, zero rounded card boxes or loud pill chips.
 */
export function TrafficIntelligenceSection({
  onAskAi,
  onSelectScenario,
  onJumpOpenData,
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
            all: 'All',
            policy: 'Law & Policy',
            adas: 'ADAS',
            highway: 'Freeway',
          }
        : {
            all: '全部',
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

  const leadBaseline = OFFICIAL_BASELINES[0];
  const secondaryBaselines = OFFICIAL_BASELINES.slice(1);
  const leadArticle = filteredArticles[0] ?? null;
  const secondaryArticles = filteredArticles.slice(1, 7);

  return (
    <section
      id="intelligence"
      data-testid="traffic-intelligence-section"
      className="bg-[var(--color-bg-secondary)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-[68px]"
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Masthead Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[var(--color-border)]">
          <div className="max-w-[62ch]">
            <div className="font-mono-tech text-[11.5px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
              {isEn ? '06 · ROAD INTELLIGENCE' : '06 · 道路安全資訊'}
            </div>
            <h2
              className={`mt-4 font-display ${
                isEn ? 'font-medium' : 'font-normal'
              } text-[clamp(1.85rem,3vw,2.65rem)] text-[var(--color-text-primary)] leading-[1.24] tracking-[-0.02em]`}
            >
              {isEn ? (
                <>
                  Official Taiwan road-safety baselines
                  <br className="hidden sm:inline" /> and traffic law references.
                </>
              ) : (
                <>
                  台灣官方道路安全基準，
                  <br className="hidden sm:inline" />
                  與交通法規參考。
                </>
              )}
            </h2>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span
              data-testid="news-status-indicator"
              className="inline-flex items-center gap-2 font-mono-tech text-[11.5px] text-[var(--color-text-secondary)]"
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
                    ? 'Syncing RSS…'
                    : '同步即時新聞中…'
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
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] text-[12.5px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Refresh' : '重新整理'}</span>
            </button>
          </div>
        </div>

        {/* Tier 1: Digital Broadsheet 2-Column Editorial Layout (Zero Boxed Cards) */}
        <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Lead Legal Column (5 cols) */}
          {leadBaseline && (
            <article
              data-testid={`official-baseline-${leadBaseline.id}`}
              className="lg:col-span-5 lg:pr-8 lg:border-r lg:border-[var(--color-border)] space-y-5"
            >
              <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px] tracking-[0.12em] uppercase">
                <span className="text-[var(--color-gold)]">
                  {isEn ? leadBaseline.tagEn : leadBaseline.tagZh}
                </span>
                <span className="text-[var(--color-text-muted)] tabular-nums">
                  {leadBaseline.verifiedDate}
                </span>
              </div>
              <h3 className="font-display font-medium text-[22px] sm:text-[24px] text-[var(--color-text-primary)] leading-[1.35] tracking-[-0.015em]">
                {isEn ? leadBaseline.titleEn : leadBaseline.titleZh}
              </h3>
              <p className="text-[14.5px] font-normal text-[var(--color-text-secondary)] leading-[1.82]">
                {isEn ? leadBaseline.summaryEn : leadBaseline.summaryZh}
              </p>

              <div className="pt-4 border-t border-[var(--color-border-subtle)] space-y-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tech text-[11.5px]">
                  <span className="text-[var(--color-text-muted)]">
                    {isEn ? 'Related:' : '關聯情境：'}
                  </span>
                  {leadBaseline.relatedCodes.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => onSelectScenario(code)}
                      className="text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors cursor-pointer tabular-nums"
                    >
                      {code} ↗
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <a
                    href={leadBaseline.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] underline decoration-[var(--color-border-strong)] underline-offset-4 truncate max-w-[260px]"
                    title={isEn ? leadBaseline.sourceEn : leadBaseline.sourceZh}
                  >
                    <span className="truncate">
                      {isEn ? leadBaseline.sourceEn : leadBaseline.sourceZh}
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>

                  <button
                    type="button"
                    data-testid={`ask-ai-baseline-${leadBaseline.id}`}
                    onClick={() =>
                      onAskAi(
                        buildNewsAiPrompt(
                          isEn ? leadBaseline.titleEn : leadBaseline.titleZh,
                          isEn ? leadBaseline.tagEn : leadBaseline.tagZh,
                          locale
                        )
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-brand-orange)] hover:text-[var(--color-brand-orange-hover)] transition-colors cursor-pointer shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>{isEn ? 'Ask TAD AI' : '問 TAD 助理'}</span>
                  </button>
                </div>
              </div>
            </article>
          )}

          {/* Secondary Official References Ledger (7 cols) */}
          <div className="lg:col-span-7 divide-y divide-[var(--color-border)]">
            {secondaryBaselines.map((item) => {
              const tag = isEn ? item.tagEn : item.tagZh;
              const title = isEn ? item.titleEn : item.titleZh;
              const summary = isEn ? item.summaryEn : item.summaryZh;
              const source = isEn ? item.sourceEn : item.sourceZh;

              return (
                <article
                  key={item.id}
                  data-testid={`official-baseline-${item.id}`}
                  className="py-6 first:pt-0 last:pb-0 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-tech text-[11px] tracking-[0.1em] uppercase text-[var(--color-gold)]">
                      {tag} · <span className="text-[var(--color-text-muted)] tabular-nums">{item.verifiedDate}</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-3 font-mono-tech text-[11.5px]">
                      {item.relatedCodes.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => onSelectScenario(code)}
                          className="text-[var(--color-text-secondary)] hover:text-[var(--color-brand-orange)] transition-colors cursor-pointer tabular-nums"
                        >
                          {code} ↗
                        </button>
                      ))}
                    </div>
                  </div>

                  <h3 className="text-[17px] font-medium text-[var(--color-text-primary)] leading-snug">
                    {title}
                  </h3>
                  <p className="text-[13.5px] font-normal text-[var(--color-text-secondary)] leading-[1.76]">
                    {summary}
                  </p>

                  <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                    <a
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[12px] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] underline decoration-[var(--color-border-strong)] underline-offset-4 truncate max-w-[280px]"
                      title={source}
                    >
                      <span className="truncate">{source}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>

                    <button
                      type="button"
                      data-testid={`ask-ai-baseline-${item.id}`}
                      onClick={() => onAskAi(buildNewsAiPrompt(title, tag, locale))}
                      className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-brand-orange)] hover:text-[var(--color-brand-orange-hover)] transition-colors cursor-pointer shrink-0"
                    >
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span>{isEn ? 'Ask TAD AI' : '問 TAD 助理'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Tier 2: Live RSS Dispatches (Publication Stream + Honest Offline Disclosure) */}
        <div className="mt-14 pt-10 border-t border-[var(--color-border)]">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div className="font-mono-tech text-[11px] tracking-[0.16em] uppercase text-[var(--color-text-muted)]">
              {isEn
                ? 'Live Dispatches · Google News Taiwan RSS'
                : '即時新聞追蹤 · Google News Taiwan RSS'}
            </div>

            {!degraded && articles.length > 0 && (
              <div className="flex flex-wrap items-center gap-4 text-[12.5px]">
                {(['all', 'policy', 'adas', 'highway'] as const).map((cat) => {
                  const active = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={`pb-1 border-b transition-colors cursor-pointer ${
                        active
                          ? 'border-b-[var(--color-brand-orange)] text-[var(--color-text-primary)] font-medium'
                          : 'border-b-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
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
              <div className="lg:col-span-5 h-36 bg-[var(--color-surface)] animate-pulse" />
              <div className="lg:col-span-7 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-12 bg-[var(--color-surface)] animate-pulse" />
                ))}
              </div>
            </div>
          ) : !degraded && leadArticle ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <article className="lg:col-span-5 lg:pr-8 lg:border-r lg:border-[var(--color-border)] space-y-4">
                <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                  <span className="text-[var(--color-gold)]">
                    {categoryLabels[leadArticle.category]}
                  </span>
                  <span className="text-[var(--color-text-muted)] tabular-nums">
                    {formatNewsDate(leadArticle.pubDate, locale)}
                  </span>
                </div>
                <h3 className="font-display font-medium text-[20px] text-[var(--color-text-primary)] leading-[1.4]">
                  {leadArticle.title}
                </h3>
                <div className="text-[12.5px] text-[var(--color-text-muted)]">
                  {leadArticle.source}
                </div>
                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <a
                    href={leadArticle.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors"
                  >
                    <span>{isEn ? 'Read Original' : '閱讀原始報導'}</span>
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
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-brand-orange)] cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Ask TAD AI' : '問 TAD 助理'}</span>
                  </button>
                </div>
              </article>

              <div className="lg:col-span-7 divide-y divide-[var(--color-border-subtle)]">
                {secondaryArticles.map((art) => (
                  <div
                    key={art.id}
                    className="py-4 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px] text-[var(--color-text-muted)]">
                        <span className="text-[var(--color-gold)]">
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
                        className="mt-1 inline-flex items-baseline gap-1.5 text-[14.5px] font-normal text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] leading-snug transition-colors"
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
                      className="self-start sm:self-center inline-flex items-center gap-1 text-[12px] font-medium text-[var(--color-brand-orange)] hover:text-[var(--color-brand-orange-hover)] transition-colors cursor-pointer shrink-0"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{isEn ? 'Ask AI' : '問助理'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* Quiet Honest Offline Source Note — Calm Editorial Hairline (Zero Fake Headlines) */
            <div
              data-testid="news-degraded-notice"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[var(--color-text-muted)]"
            >
              <p className="max-w-[74ch] leading-relaxed">
                {isEn
                  ? 'Displaying verified official Taiwan legal baselines. Live Google News Taiwan RSS synchronizes automatically on production; zero synthetic headlines are ever generated.'
                  : '目前呈現經核實之台灣官方常設法規與道安基準；正式站環境會自動同步台灣即時道安 RSS，離線期間不生成任何虛構新聞。'}
                {fetchedAt ? ` (${fetchedAt})` : ''}
              </p>

              <button
                type="button"
                onClick={() => void fetchNews()}
                className="self-start sm:self-center inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Check RSS' : '檢查即時來源'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Tier 3: Wynnpool-Inspired Factual Platform Verification & Release Status Bar */}
        <div
          data-testid="platform-status-strip"
          className="mt-10 pt-6 border-t border-[var(--color-border)] flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-[12.5px]"
        >
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-mono-tech text-[11.5px] text-[var(--color-text-secondary)] tabular-nums">
            <span className="inline-flex items-center gap-2 text-[var(--color-text-primary)]">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-safe)]" />
              <span>{isEn ? '40/40 Zero-Overlap Verified' : '40/40 物理零碰撞驗證'}</span>
            </span>
            <span>{isEn ? '160 Benchmark Runs' : '160 組公開基準軌跡'}</span>
            <span>{isEn ? 'Model Y 4.79×1.92m GLB' : '2025 Model Y 1:1 GLB'}</span>
            <span className="text-[var(--color-text-muted)]">
              {isEn ? 'Baseline 2026-12' : '資料基準 2026-12'}
            </span>
          </div>

          {onJumpOpenData && (
            <button
              type="button"
              onClick={onJumpOpenData}
              className="self-start lg:self-center inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors cursor-pointer shrink-0"
            >
              <span>{isEn ? 'View All Benchmark Data ↗' : '檢視全部公開基準數據 ↗'}</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
