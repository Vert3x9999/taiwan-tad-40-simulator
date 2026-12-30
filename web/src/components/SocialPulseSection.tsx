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

/**
 * Storytelling Band 5 — Minimalist Digital Publication for TAD Social Pulse
 * Zero fabricated posts, zero bulky rounded cards, clean editorial typography.
 */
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
      { id: 'all', label: isEn ? 'All' : '全部觀點' },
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
      className="bg-[var(--color-bg)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-14"
    >
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8">
        {/* Header + Borderless Underline Filter Tabs */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[var(--color-border)]">
          <div className="max-w-[60ch]">
            <div className="font-mono-tech text-[11px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
              {isEn ? '07 · SOCIAL PULSE' : '07 · TAD Social Pulse 社群觀點'}
            </div>
            <h2
              className={`mt-4 ${
                isEn ? 'font-display' : 'font-editorial-serif'
              } font-medium text-[clamp(1.75rem,2.9vw,2.5rem)] text-[var(--color-text-primary)] leading-[1.26] tracking-[-0.015em] [text-wrap:balance]`}
            >
              {isEn
                ? 'Verified public perspectives—never fabricated.'
                : '社群觀點與實測討論，只收錄真實公開來源。'}
            </h2>
          </div>

          <div
            role="tablist"
            aria-label={isEn ? 'Filter Social Pulse categories' : '篩選社群觀點分類'}
            className="flex flex-wrap items-center gap-5"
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
                  className={`pb-1.5 text-[13px] border-b transition-colors cursor-pointer ${
                    active
                      ? 'border-b-[var(--color-brand-orange)] text-[var(--color-text-primary)] font-medium'
                      : 'border-b-transparent text-[var(--color-text-secondary)] font-normal hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Verified Posts Feed OR Honest Editorial Empty State */}
        {visiblePosts.length > 0 ? (
          <div
            data-testid="social-pulse-feed"
            className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-10"
          >
            {visiblePosts.map((post) => {
              const track = SOCIAL_PULSE_TRACKS.find((t) => t.id === post.category);
              return (
                <article
                  key={post.id}
                  data-testid={`social-post-${post.id}`}
                  className="pt-5 border-t border-[var(--color-border)] flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                      <span className="text-[var(--color-gold)]">
                        {PLATFORM_LABELS[post.platform]}
                        {track ? ` · ${isEn ? track.labelEn : track.labelZh}` : ''}
                      </span>
                      <time className="text-[var(--color-text-muted)] tabular-nums">
                        {formatPostDate(post.publishedAt, locale)}
                      </time>
                    </div>
                    <div className="text-[15px] font-medium text-[var(--color-text-primary)]">
                      {post.author}
                    </div>
                    <p className="text-[13.5px] font-normal text-[var(--color-text-secondary)] leading-[1.76]">
                      {isEn && post.excerptEn ? post.excerptEn : post.excerpt}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[var(--color-border-subtle)] flex items-center justify-between gap-3">
                    <a
                      href={post.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors"
                    >
                      <span>{isEn ? 'Original Post' : '檢視原始來源'}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onAskAi(buildSocialPulseAiPrompt(track ?? null, locale))}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--color-brand-orange)] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span>{isEn ? 'Ask AI' : '問助理'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          /* Honest Editorial Empty State — Open Publication Layout (Zero Boxed Cards) */
          <div
            data-testid="social-pulse-empty-state"
            className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start"
          >
            {/* Left 5 Columns: Editorial Honesty Statement */}
            <div className="lg:col-span-5 lg:pr-8 lg:border-r lg:border-[var(--color-border)] space-y-5">
              <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px] text-[var(--color-gold)]">
                <span>{isEn ? 'VERIFIED CURATION POLICY' : '真實來源查核原則'}</span>
                <span className="text-[var(--color-text-muted)] tabular-nums">0 / 3</span>
              </div>

              <h3 className="font-display font-medium text-[20px] text-[var(--color-text-primary)] leading-[1.38]">
                {isEn
                  ? 'No unverified social posts are fabricated here.'
                  : '目前尚無已人工查核的公開社群貼文。'}
              </h3>

              <p className="text-[14px] font-normal text-[var(--color-text-secondary)] leading-[1.8]">
                {isEn
                  ? 'TAD Social Pulse enforces a zero-fabrication standard: we never invent fake driver quotes, placeholder handles, or synthetic likes. Up to 3 verified public posts will appear here once audited.'
                  : '為維持道安研究公信力，本區嚴禁捏造假貼文、假帳號或模擬互動數。結構化資料契約與安全外連已就緒，待人工查核真實公開討論後即直接收錄呈現。'}
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-testid="social-pulse-ask-ai"
                  onClick={() => onAskAi(buildSocialPulseAiPrompt(activeTrackObj, locale))}
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[13px] font-medium active:scale-[0.98] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{isEn ? 'Discuss with TAD AI' : '與 TAD 助理討論議題'}</span>
                </button>

                <button
                  type="button"
                  onClick={onEnterSimulator}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[4px] border border-[var(--color-border-strong)] text-[13px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <span>{isEn ? 'Test in 3D' : '進 3D 驗證'}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            </div>

            {/* Right 7 Columns: 3 Open Topic Tracks & Verified Public Portals */}
            <div className="lg:col-span-7 divide-y divide-[var(--color-border)]">
              {visibleTracks.map((track) => (
                <div
                  key={track.id}
                  data-testid={`social-track-${track.id}`}
                  className="py-6 first:pt-0 last:pb-0 grid grid-cols-12 gap-4 items-start"
                >
                  <span className="col-span-2 sm:col-span-1 font-mono-tech text-[12px] text-[var(--color-gold)] tabular-nums pt-0.5">
                    {track.num}
                  </span>

                  <div className="col-span-10 sm:col-span-11 min-w-0 space-y-2.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-[16px] font-medium text-[var(--color-text-primary)]">
                        {isEn ? track.labelEn : track.labelZh}
                      </h3>
                      <span className="font-mono-tech text-[11px] text-[var(--color-text-muted)]">
                        {isEn ? 'Awaiting Verified Posts' : '待人工查核收錄'}
                      </span>
                    </div>

                    <p className="text-[13.5px] font-normal text-[var(--color-text-secondary)] leading-[1.76]">
                      {isEn ? track.scopeEn : track.scopeZh}
                    </p>

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                      <a
                        href={track.portalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] underline decoration-[var(--color-border-strong)] underline-offset-4"
                      >
                        <span>
                          {isEn ? 'Official Portal: ' : '官方公開入口：'}
                          {isEn ? track.portalNameEn : track.portalNameZh}
                        </span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>

                      <button
                        type="button"
                        onClick={() => onAskAi(buildSocialPulseAiPrompt(track, locale))}
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--color-brand-orange)] hover:text-[var(--color-brand-orange-hover)] transition-colors cursor-pointer"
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
