import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Sparkles, X, Send, ArrowUpRight } from 'lucide-react';
import { useT } from '../i18n/dict';
import type { ScenarioDeepLinkPreset, ScenarioMeta } from '../types/tad';
import {
  evaluateLocalTadQuery,
  recordUnmappedQuestionLocal,
  type AiActionChip,
} from '../utils/tadAiEngine';

interface TadAiWidgetProps {
  scenarios: ScenarioMeta[];
  activeCode: string;
  onApplyPreset: (preset: ScenarioDeepLinkPreset) => void;
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  tier?: 1 | 2 | 3;
  actions?: AiActionChip[];
  loggedUnmapped?: boolean;
}

function isLocalStaticPreview(): boolean {
  if (typeof window === 'undefined') return true;
  const h = window.location.hostname;
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

export function TadAiWidget({
  scenarios,
  activeCode,
  onApplyPreset,
}: TadAiWidgetProps) {
  const { t, locale } = useT();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Close cleanly on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Auto-scroll chat log when messages update
  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, thinking, open]);

  const quickQuestions = [
    { id: 'ai-quick-1', text: t('aiQuick1') },
    { id: 'ai-quick-2', text: t('aiQuick2') },
    { id: 'ai-quick-3', text: t('aiQuick3') },
    { id: 'ai-quick-4', text: t('aiQuick4') },
  ];

  const handleAsk = async (rawText: string) => {
    const question = rawText.trim();
    if (!question || thinking) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: question,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setThinking(true);

    const localEval = evaluateLocalTadQuery(question, locale, scenarios, activeCode);
    let finalAnswer = localEval.answer;
    let loggedUnmapped = false;

    if (localEval.isUnmapped) {
      recordUnmappedQuestionLocal({
        ts: new Date().toISOString(),
        question,
        locale,
        activeCode,
        suggestedCodes: localEval.actions.map((a) => a.preset.code),
      });
      loggedUnmapped = true;
    }

    // Tier 3 queries on deployed environments call backend /api/tad-ask (env-var AI + server unmapped log)
    // On static local vite preview (127.0.0.1/localhost), stay purely deterministic with zero 404/console noise.
    if (localEval.tier === 3 && !isLocalStaticPreview()) {
      try {
        const res = await fetch('/api/tad-ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            locale,
            activeCode,
            tierHint: localEval.tier,
            isUnmapped: localEval.isUnmapped,
            fallbackReply: localEval.answer,
            recommendations: localEval.actions.map((a) => ({
              code: a.preset.code,
              label: a.label,
              preset: a.preset,
            })),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            answer?: string;
            loggedUnmapped?: boolean;
          };
          if (data.ok && data.answer && data.answer.trim().length > 0) {
            finalAnswer = data.answer.trim();
          }
          if (data.loggedUnmapped) {
            loggedUnmapped = true;
          }
        }
      } catch {
        // Keep deterministic offline fallback cleanly without throwing errors
      }
    }

    const botMsg: ChatMessage = {
      id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      text: finalAnswer,
      tier: localEval.tier,
      actions: localEval.actions,
      loggedUnmapped,
    };
    setMessages((prev) => [...prev, botMsg]);
    setThinking(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleAsk(input);
  };

  const tierLabel = (tier?: 1 | 2 | 3) => {
    if (tier === 1) return t('aiTier1Badge');
    if (tier === 2) return t('aiTier2Badge');
    return t('aiTier3Badge');
  };

  return (
    <div
      data-testid="tad-ai-widget-root"
      className="fixed bottom-[272px] right-3 md:bottom-5 md:right-5 z-[65] flex flex-col items-end pointer-events-none"
    >
      {/* Expandable Compact Editorial Chat Panel */}
      {open && (
        <div
          data-testid="tad-ai-panel"
          data-lenis-prevent
          className="pointer-events-auto mb-2.5 w-[min(360px,calc(100vw-24px))] max-h-[min(360px,calc(100svh-336px))] md:max-h-[min(470px,calc(100svh-164px))] flex flex-col border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] shadow-lg overflow-hidden"
        >
          {/* Header */}
          <div className="px-3.5 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--bg)]">
            <div className="min-w-0">
              <div className="font-mono-tech text-[11px] tracking-[0.12em] text-[var(--text)] uppercase truncate">
                {t('aiPanelTitle')}
              </div>
              <div className="font-mono-tech text-[9.5px] text-[var(--text-muted)] truncate mt-0.5">
                {t('aiPanelSubtitle')}
              </div>
            </div>
            <button
              type="button"
              data-testid="tad-ai-close"
              aria-label={t('aiCloseAria')}
              onClick={() => setOpen(false)}
              className="w-7 h-7 inline-flex items-center justify-center border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] cursor-pointer shrink-0 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Messages Scroll Area */}
          <div
            ref={scrollRef}
            data-lenis-prevent
            className="flex-1 overflow-y-auto tad-scroll px-3.5 py-3 space-y-3 text-[12px] leading-relaxed"
          >
            {/* Welcome Card + Quick Question Pills */}
            <div className="space-y-2">
              <div className="p-2.5 border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]">
                {t('aiWelcome')}
              </div>
              <div
                data-testid="tad-ai-quick-pills"
                className="flex flex-wrap gap-1.5"
              >
                {quickQuestions.map((qq) => (
                  <button
                    key={qq.id}
                    type="button"
                    data-testid={qq.id}
                    onClick={() => void handleAsk(qq.text)}
                    className="px-2 py-1 border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--ehmi)] text-[var(--text-muted)] hover:text-[var(--text)] font-mono-tech text-[10px] leading-snug text-left cursor-pointer transition-colors"
                  >
                    {qq.text}
                  </button>
                ))}
              </div>
            </div>

            {messages.map((msg) => (
              <div
                key={msg.id}
                data-testid={`ai-msg-${msg.role}`}
                data-ai-tier={msg.tier ?? undefined}
                className={
                  msg.role === 'user'
                    ? 'ml-8 p-2.5 border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--text)]'
                    : 'mr-2 p-2.5 border border-[var(--border)] bg-[var(--bg)]/80 text-[var(--text)] space-y-2'
                }
              >
                {msg.role === 'assistant' && msg.tier && (
                  <div className="flex items-center justify-between gap-2 font-mono-tech text-[9.5px] tracking-[0.08em] uppercase">
                    <span
                      className={
                        msg.tier === 1
                          ? 'text-[var(--ehmi)]'
                          : msg.tier === 2
                            ? 'text-[var(--text)]'
                            : 'text-[var(--text-muted)]'
                      }
                    >
                      ● {tierLabel(msg.tier)}
                    </span>
                  </div>
                )}

                <div className="whitespace-pre-wrap break-words">{msg.text}</div>

                {msg.loggedUnmapped && (
                  <div
                    data-testid="ai-unmapped-badge"
                    className="font-mono-tech text-[9.5px] text-[var(--text-muted)] border-t border-[var(--border)] pt-1.5"
                  >
                    {t('aiUnmappedLogged')}
                  </div>
                )}

                {msg.actions && msg.actions.length > 0 && (
                  <div className="flex flex-col gap-1.5 pt-1">
                    {msg.actions.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        data-testid="ai-jump-btn"
                        data-jump-code={act.preset.code}
                        data-jump-severity={act.preset.crashSeverity ?? ''}
                        data-jump-opponent={act.preset.opponentMode ?? ''}
                        onClick={() => {
                          onApplyPreset(act.preset);
                          setOpen(false);
                        }}
                        className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--ehmi)] text-[var(--text)] hover:text-[var(--ehmi)] font-mono-tech text-[10.5px] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                      >
                        <span className="min-w-0 break-words">
                          {t('aiJumpPrefix')}
                          {act.label}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {thinking && (
              <div className="font-mono-tech text-[10.5px] text-[var(--text-muted)] px-1">
                {t('aiThinking')}
              </div>
            )}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-2.5 border-t border-[var(--border)] bg-[var(--bg)] flex items-center gap-1.5"
          >
            <input
              ref={inputRef}
              type="text"
              data-testid="tad-ai-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('aiPlaceholder')}
              className="flex-1 min-w-0 px-2.5 py-1.5 border border-[var(--border)] bg-[var(--surface)] text-[11.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="submit"
              data-testid="tad-ai-send"
              disabled={!input.trim() || thinking}
              aria-label={t('aiSendLabel')}
              className="h-[32px] px-2.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--ehmi)] hover:text-[var(--ehmi)] disabled:opacity-40 font-mono-tech text-[10.5px] inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
            >
              <Send className="w-3 h-3" />
              <span>{t('aiSendLabel')}</span>
            </button>
          </form>
        </div>
      )}

      {/* Minimalist Floating Circular FAB (46px x 46px, zero neon glow, clear of dock & mobile sheet) */}
      <button
        type="button"
        data-testid="tad-ai-fab"
        aria-label={t('aiFabAria')}
        aria-expanded={open}
        title={t('aiFabTooltip')}
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              setTimeout(() => inputRef.current?.focus(), 60);
            }
            return next;
          });
        }}
        className={`pointer-events-auto group relative w-[46px] h-[46px] rounded-full border flex items-center justify-center cursor-pointer transition-colors shadow-md ${
          open
            ? 'border-[var(--ehmi)] bg-[var(--surface)] text-[var(--ehmi)]'
            : 'border-[var(--border-strong)] bg-[var(--surface)]/95 backdrop-blur-sm text-[var(--text)] hover:border-[var(--ehmi)] hover:text-[var(--ehmi)]'
        }`}
      >
        {open ? <X className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
      </button>
    </div>
  );
}
