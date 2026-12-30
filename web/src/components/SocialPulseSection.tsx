import { useMemo, useState } from 'react';
import { ArrowUpRight, ExternalLink, Sparkles } from 'lucide-react';
import {
  buildSocialPulseAiPrompt,
  selectHomepageSocialPosts,
  SOCIAL_PULSE_TRACKS,
  VERIFIED_SOCIAL_POSTS,
  type SocialPlatform,
  type SocialPulseCategory,
  type SocialPulsePost,
} from '../data/socialPulse';
import { useT } from '../i18n/dict';

export interface SocialPulseSectionProps {
  posts?: readonly SocialPulsePost[];
  onAskAi: (prompt: string) => void;
  onEnterSimulator: () => void;
}

const PLATFORM_LABELS: Record<SocialPlatform, string> = {
  x: 'X',
  threads: 'Threads',
  youtube: 'YouTube',
  facebook: 'Facebook',
  instagram: 'Instagram',
  ptt: 'PTT',
  blog: 'Editorial',
};

function formatPostDate(iso: string, locale: 'zh-TW' | 'en'): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-TW', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(ts));
  } catch {
    return iso;
  }
}

export function SocialPulseSection({
  posts = VERIFIED_SOCIAL_POSTS,
  onAskAi,
  onEnterSimulator,
}: SocialPulseSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';
  const [activeCategory, setActiveCategory] = useState<'all' | SocialPulseCategory>('all');

  const visiblePosts = useMemo(
    () => selectHomepageSocialPosts(posts, activeCategory, 3),
    [posts, activeCategory]
  );

  const visibleTracks = useMemo(() => {
    if (activeCategory === 'all') return SOCIAL_PULSE_TRACKS;
    return SOCIAL_PULSE_TRACKS.filter((t) => t.id === activeCategory);
  }, [activeCategory]);

  const filterOptions: Array<{ id: 'all' | SocialPulseCategory; label: string }> = useMemo(
    () => [
      { id: 'all', label: isEn ? 'All Tracks' : '全部觀點' },
      ...SOCIAL_PULSE_TRACKS.map((tr) => ({
        id: tr.id,
        label: isEn ? tr.labelEn : tr.labelZh,
      })),
    ],
    [isEn]
  );

  const activeTrackObj =
    activeCategory === 'all'
      ? null
      : SOCIAL_PULSE_TRACKS.find((tr) => tr.id === activeCategory) ?? null;

  return (
    <section
      id="social-pulse"
      data-testid="social-pulse-section"
      className="tad-mineral-grain bg-[var(--color-bg-secondary)] py-20 lg:py-24 border-b border-[var(--color-border)] scroll-mt-16"
    >
      <div className="relative z-10 max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Editorial Section Header + 3-Track Category Filter */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[var(--color-border)]">
          <div className="max-w-[60ch]">
            <div className="font-mono-tech text-[11px] tracking-[0.16em] uppercase text-[var(--color-gold)]">
              {isEn ? '05 // TAD Social Pulse' : '05 // TAD Social Pulse · 社群觀點'}
            </div>
            <h2 className="font-editorial-serif text-[clamp(1.65rem,2.7vw,2.15rem)] text-[var(--color-text-primary)] mt-3 leading-[1.26]">
              {isEn
                ? 'Verified public perspectives on Taiwan road safety and ADAS.'
                : '社群觀點與道路科技動態，嚴格收錄真實公開來源。'}
            </h2>
          </div>

          <div
            role="tablist"
            aria-label={isEn ? 'Filter Social Pulse categories' : '篩選社群觀點分類'}
            className="flex flex-wrap items-center gap-1.5"
          >
            {filterOptions.map((opt) => {
              const active = activeCategory === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`social-filter-${opt.id}`}
                  onClick={() => setActiveCategory(opt.id)}
                  className={`px-3 py-1.5 rounded-[8px] text-[12px] font-medium transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-brand-orange)]/40'
                      : 'surface-inset text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Verified Posts Mode (Max 3 on Homepage) OR Honest Anti-Fabrication Empty State */}
        {visiblePosts.length > 0 ? (
          <div
            data-testid="social-pulse-feed"
            className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch"
          >
            {visiblePosts.map((post, idx) => {
              const track = SOCIAL_PULSE_TRACKS.find((t) => t.id === post.category);
              const isLead = idx === 0 && visiblePosts.length >= 2;
              return (
                <article
                  key={post.id}
                  data-testid={`social-post-${post.id}`}
                  className={`${
                    isLead ? 'lg:col-span-6' : 'lg:col-span-6'
                  } surface-matte-stone tad-specular-top rounded-[14px] p-6 flex flex-col justify-between gap-5`}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-[6px] surface-inset text-[var(--color-gold)] font-semibold">
                          {PLATFORM_LABELS[post.platform]}
                        </span>
                        <span className="text-[var(--color-text-secondary)]">
                          {track ? (isEn ? track.labelEn : track.labelZh) : post.category}
                        </span>
                        {post.isOfficial && (
                          <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--status-safe)]/15 text-[var(--status-safe)] text-[10px]">
                            {isEn ? 'Official' : '官方來源'}
                          </span>
                        )}
                        {post.isTadRelated && (
                          <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] text-[10px]">
                            TAD
                          </span>
                        )}
                      </div>
                      <time className="text-[var(--color-text-muted)] tabular-nums">
                        {formatPostDate(post.publishedAt, locale)}
                      </time>
                    </div>

                    {post.thumbnail && (
                      <div className="rounded-[10px] overflow-hidden border border-[var(--color-border-subtle)] aspect-[16/9] bg-[var(--color-surface-inset)]">
                        <img
                          src={post.thumbnail}
                          alt={post.author}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <div className="text-[14px] font-semibold text-[var(--color-text-primary)]">
                      {post.author}
                    </div>
                    <p className="text-[13.5px] text-[var(--color-text-secondary)] leading-[1.76]">
                      {isEn && post.excerptEn ? post.excerptEn : post.excerpt}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-3">
                    <a
                      href={post.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors"
                    >
                      <span>{isEn ? 'View Original Post' : '前往原始公開來源'}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onAskAi(buildSocialPulseAiPrompt(track ?? null, locale))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] text-[11.5px] font-semibold cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span>{isEn ? 'Ask TAD AI' : '問 TAD 助理'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          /* Honest Editorial Empty State — Zero Fabricated Posts / Accounts / Likes */
          <div
            data-testid="social-pulse-empty-state"
            className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
          >
            {/* Left 5 Columns: Editorial Honesty Disclosure Card */}
            <div className="lg:col-span-5 surface-matte-stone tad-specular-top rounded-[14px] p-6 space-y-5">
              <div className="flex items-center justify-between gap-2 font-mono-tech text-[10.5px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--color-gold)] font-semibold uppercase tracking-[0.1em]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-gold)]" />
                  {isEn ? 'Verified Curation Policy' : '真實來源查核原則'}
                </span>
                <span className="text-[var(--color-text-muted)] tabular-nums">0 / 3</span>
              </div>

              <div className="space-y-2.5">
                <h3 className="font-display text-[18px] text-[var(--color-text-primary)] leading-[1.34]">
                  {isEn
                    ? 'No unverified social posts are fabricated here.'
                    : '目前尚無已人工查核的公開社群貼文。'}
                </h3>
                <p className="text-[13.5px] text-[var(--color-text-secondary)] leading-[1.78]">
                  {isEn
                    ? 'TAD Social Pulse enforces a strict zero-fabrication standard: we never invent fake driver quotes, placeholder handles, or synthetic engagement counts. The structured data contract is ready to display up to 3 curated posts once real public sources are verified.'
                    : '為維持工程研究與道安資訊公信力，本區嚴禁捏造假貼文、假帳號、假互動數或模擬評論。目前已完成三分類資料契約與安全外連架構，待人工查核真實公開討論後即可直接填入呈現（首頁精選上限 3 則）。'}
                </p>
              </div>

              <div className="surface-inset rounded-[10px] px-3.5 py-2.5 font-mono-tech text-[11px] text-[var(--color-text-secondary)] space-y-1">
                <div className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-muted)]">
                  {isEn ? 'Active Schema Contract' : '就緒資料結構欄位'}
                </div>
                <div className="text-[11px] text-[var(--color-text-primary)] break-words leading-relaxed">
                  platform · author · originalUrl · publishedAt · category · excerpt · isOfficial · isTadRelated
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="social-pulse-ask-ai"
                  onClick={() => onAskAi(buildSocialPulseAiPrompt(activeTrackObj, locale))}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[12.5px] font-semibold active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{isEn ? 'Discuss Topic with TAD AI' : '與 TAD 助理討論議題'}</span>
                </button>

                <button
                  type="button"
                  onClick={onEnterSimulator}
                  className="surface-inset inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-[12.5px] font-medium text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] transition-all cursor-pointer"
                >
                  <span>{isEn ? 'Test in 3D' : '直接進 3D 驗證'}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            </div>

            {/* Right 7 Columns: 3 Editorial Topic Tracks & Verified Public Portals */}
            <div className="lg:col-span-7 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
              {visibleTracks.map((track) => (
                <div
                  key={track.id}
                  data-testid={`social-track-${track.id}`}
                  className="py-5 first:pt-1 last:pb-1 grid grid-cols-12 gap-4 items-start"
                >
                  <span className="col-span-2 sm:col-span-1 font-mono-tech text-[12px] font-semibold text-[var(--color-gold)] tabular-nums pt-0.5">
                    {track.num}
                  </span>

                  <div className="col-span-10 sm:col-span-11 min-w-0 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[15.5px] font-semibold text-[var(--color-text-primary)]">
                        {isEn ? track.labelEn : track.labelZh}
                      </h3>
                      <span className="font-mono-tech text-[10.5px] px-2 py-0.5 rounded-[6px] surface-inset text-[var(--color-text-muted)]">
                        {isEn ? 'Awaiting Verified Posts' : '待人工查核收錄'}
                      </span>
                    </div>

                    <p className="text-[13px] text-[var(--color-text-secondary)] leading-[1.74]">
                      {isEn ? track.scopeEn : track.scopeZh}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <a
                        href={track.portalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[12px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] underline decoration-[var(--color-border-strong)] underline-offset-4"
                      >
                        <span>
                          {isEn ? 'Verified Portal: ' : '官方公開入口：'}
                          {isEn ? track.portalNameEn : track.portalNameZh}
                        </span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>

                      <button
                        type="button"
                        onClick={() => onAskAi(buildSocialPulseAiPrompt(track, locale))}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] text-[11px] font-semibold active:scale-[0.98] transition-all cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>{isEn ? 'Ask TAD AI' : '問 TAD 助理'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
