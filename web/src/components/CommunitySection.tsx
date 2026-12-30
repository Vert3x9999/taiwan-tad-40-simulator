import { ArrowUpRight, ExternalLink, MessageSquarePlus, Sparkles } from 'lucide-react';
import {
  buildSocialPulseAiPrompt,
  SOCIAL_PULSE_TRACKS,
  VERIFIED_SOCIAL_POSTS,
  type SocialPulsePost,
} from '../data/socialPulse';
import { useT } from '../i18n/dict';

export interface CommunitySectionProps {
  posts?: readonly SocialPulsePost[];
  onAskAi: (prompt: string) => void;
  onEnterSimulator: () => void;
}

const GITHUB_ISSUES_URL =
  'https://github.com/Vert3x9999/taiwan-tad-40-simulator/issues/new';
const GITHUB_REPO_URL =
  'https://github.com/Vert3x9999/taiwan-tad-40-simulator';

/**
 * 07. COMMUNITY — Wynnpool Social Pulse + Mimii Maple Lightweight Feedback Rail
 *
 * Compact, zero-fabrication community & feedback hub:
 * - Left 7 cols: Honest TAD Social Pulse (never fabricates posts or mislabels general
 *   Tesla posts as TAD discussions) + verified official Taiwan portals.
 * - Right 5 cols: Lightweight feedback, issue reporting, and AI discussion shortcuts.
 */
export function CommunitySection({
  posts = VERIFIED_SOCIAL_POSTS,
  onAskAi,
  onEnterSimulator,
}: CommunitySectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';

  return (
    <section
      id="community"
      data-testid="community-section"
      className="bg-[var(--color-bg)] py-20 lg:py-24 border-b border-[var(--color-border)] scroll-mt-[68px]"
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Compact Editorial Header */}
        <div className="max-w-[64ch]">
          <div className="font-mono-tech text-[11.5px] tracking-[0.18em] uppercase text-[var(--color-gold)]">
            {isEn ? '07 · COMMUNITY & FEEDBACK' : '07 · 社群觀點與回饋入口'}
          </div>
          <h2
            className={`mt-4 font-display ${
              isEn ? 'font-semibold tracking-[-0.024em]' : 'font-medium tracking-[-0.01em]'
            } text-[clamp(1.75rem,2.6vw,2.35rem)] text-[var(--color-text-primary)] leading-[1.24]`}
          >
            {isEn ? (
              <>
                Verified public discussions,
                <br className="hidden sm:inline" /> and a direct channel for road feedback.
              </>
            ) : (
              <>
                只收錄真實公開來源，
                <br className="hidden sm:inline" />
                並提供精簡的問題回報與回饋入口。
              </>
            )}
          </h2>
        </div>

        {/* 12-Col Split: Left 7 Cols Social Pulse + Right 5 Cols Lightweight Feedback Rail */}
        <div className="mt-10 pt-10 border-t border-[var(--color-border)] grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* LEFT 7 COLUMNS: TAD Social Pulse & Verified Official Portals */}
          <div className="lg:col-span-7 min-w-0 space-y-8">
            {posts.length > 0 ? (
              <div className="divide-y divide-[var(--color-border)]">
                {posts.slice(0, 3).map((post) => (
                  <article key={post.id} className="py-4 first:pt-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px] text-[var(--color-text-muted)]">
                      <span className="text-[var(--color-gold)] uppercase">{post.platform}</span>
                      <time className="tabular-nums">{post.publishedAt}</time>
                    </div>
                    <div className="text-[14.5px] font-medium text-[var(--color-text-primary)]">
                      {post.author}
                    </div>
                    <p className="text-[13.5px] text-[var(--color-text-secondary)] leading-[1.68]">
                      {isEn && post.excerptEn ? post.excerptEn : post.excerpt}
                    </p>
                    <a
                      href={post.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[12.5px] text-[var(--color-text-primary)] hover:text-[var(--color-brand-orange)] transition-colors"
                    >
                      <span>{isEn ? 'Original Post' : '檢視原始來源'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </article>
                ))}
              </div>
            ) : (
              <div data-testid="social-pulse-empty-state" className="tad-empty-state space-y-2">
                <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                  <span className="text-[var(--color-gold)] tracking-[0.12em] uppercase">
                    {isEn ? 'TAD SOCIAL PULSE · ZERO FABRICATION' : 'TAD SOCIAL PULSE · 零虛構原則'}
                  </span>
                  <span className="text-[var(--color-text-muted)] tabular-nums">0 VERIFIED</span>
                </div>
                <p className="text-[14px] text-[var(--color-text-secondary)] leading-[1.7] max-w-[60ch]">
                  {isEn
                    ? 'No audited public TAD-specific community posts are published yet. We never fabricate driver quotes or mislabel generic Tesla posts as TAD discussions.'
                    : '目前尚無經人工核實收錄之 TAD 專屬公開貼文。本平台絕不虛構社群討論，也不將一般特斯拉新聞誤標為 TAD 測試心得。'}
                </p>
              </div>
            )}

            {/* Verified Taiwan Public Discussion & Safety Portals */}
            <div className="divide-y divide-[var(--color-border-subtle)] border-t border-[var(--color-border)]">
              {SOCIAL_PULSE_TRACKS.map((track) => (
                <div
                  key={track.id}
                  data-testid={`community-track-${track.id}`}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2.5">
                      <span className="font-mono-tech text-[11.5px] text-[var(--color-gold)] tabular-nums">
                        {track.num}
                      </span>
                      <span className="text-[14.5px] font-medium text-[var(--color-text-primary)]">
                        {isEn ? track.labelEn : track.labelZh}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] text-[var(--color-text-secondary)] leading-relaxed">
                      {isEn ? track.scopeEn : track.scopeZh}
                    </p>
                  </div>

                  <a
                    href={track.portalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="self-start sm:self-center inline-flex items-center gap-1.5 text-[12.5px] text-[var(--color-text-secondary)] hover:text-[var(--color-brand-orange)] transition-colors shrink-0 whitespace-nowrap"
                  >
                    <span>{isEn ? track.portalNameEn : track.portalNameZh}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
              ))}
            </div>
          </div>

          {/* RIGHT 5 COLUMNS: Mimii Maple-Inspired Lightweight Feedback & Participation Rail */}
          <div className="lg:col-span-5 min-w-0 lg:pl-8 lg:border-l lg:border-[var(--color-border)] space-y-6">
            <div>
              <div className="font-mono-tech text-[11px] tracking-[0.16em] uppercase text-[var(--color-text-muted)]">
                {isEn ? 'PARTICIPATE & REPORT' : '參與回饋與問題回報'}
              </div>
              <p className="mt-2.5 text-[14px] text-[var(--color-text-secondary)] leading-[1.72]">
                {isEn
                  ? 'Spotted a Taiwan road marking nuance, signal timing bug, or scenario idea? Send it directly through our open issue tracker.'
                  : '發現台灣標線細節、號誌邏輯問題，或有想補充的台灣高風險路況？歡迎透過精簡管道直接回報。'}
              </p>
            </div>

            <div className="divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
              <a
                href={GITHUB_ISSUES_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="community-report-issue"
                className="py-4 flex items-center justify-between gap-3 group"
              >
                <div className="min-w-0">
                  <div className="text-[14.5px] font-medium text-[var(--color-text-primary)] group-hover:text-[var(--color-brand-orange)] transition-colors inline-flex items-center gap-2">
                    <MessageSquarePlus className="w-4 h-4 shrink-0 text-[var(--color-brand-orange)]" />
                    <span>{isEn ? 'Submit Scenario Idea / Bug Report' : '提交路況建議或問題回報'}</span>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)]">
                    GitHub Issues · Vert3x9999/taiwan-tad-40-simulator
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-[var(--color-text-muted)] group-hover:text-[var(--color-brand-orange)] shrink-0" />
              </a>

              <button
                type="button"
                data-testid="community-ask-ai"
                onClick={() => onAskAi(buildSocialPulseAiPrompt(null, locale))}
                className="w-full py-4 flex items-center justify-between gap-3 text-left group cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[14.5px] font-medium text-[var(--color-text-primary)] group-hover:text-[var(--color-brand-orange)] transition-colors inline-flex items-center gap-2">
                    <Sparkles className="w-4 h-4 shrink-0 text-[var(--color-gold)]" />
                    <span>{isEn ? 'Discuss Taiwan ADAS Risks with TAD AI' : '與 TAD AI 助理即時討論路況'}</span>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)]">
                    {isEn ? 'Ask about any of the 40 scenarios or Level 2 limits' : '白話解析 40 情境物理邊界與現行台灣法規'}
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-[var(--color-text-muted)] group-hover:text-[var(--color-brand-orange)] shrink-0" />
              </button>

              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="py-4 flex items-center justify-between gap-3 group"
              >
                <div className="min-w-0">
                  <div className="text-[14.5px] font-medium text-[var(--color-text-primary)] group-hover:text-[var(--color-brand-orange)] transition-colors">
                    {isEn ? 'Open Repository & Model Licenses' : '公開原始碼與 3D 模型授權'}
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)]">
                    {isEn ? 'Discord server not yet public — tracked via GitHub' : '官方 Discord 尚未開放，目前統一透過 GitHub 追蹤'}
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-[var(--color-text-muted)] group-hover:text-[var(--color-brand-orange)] shrink-0" />
              </a>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={onEnterSimulator}
                className="tad-btn-secondary h-10 px-5 text-[13.5px]"
              >
                <span>{isEn ? 'Verify Directly in 3D Workbench' : '直接進入 3D 工作台實測'}</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
