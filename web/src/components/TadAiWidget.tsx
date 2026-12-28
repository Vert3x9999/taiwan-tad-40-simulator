import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Sparkles,
  X,
  Send,
  ArrowUpRight,
  SlidersHorizontal,
  BookOpen,
  ExternalLink,
  Settings,
} from 'lucide-react';
import { useT } from '../i18n/dict';
import { useSimStore } from '../store/simStore';
import type { ScenarioDeepLinkPreset, ScenarioMeta } from '../types/tad';
import type { AiActionCard, AiSourceRef, AiUiActionType } from '../data/siteKnowledgeBase';
import {
  evaluateLocalTadQuery,
  recordUnmappedQuestionLocal,
} from '../utils/tadAiEngine';

type ComputeMode = 'local_kb' | 'standard_api' | 'colab_gpu';

const SESSION_COLAB_URL_KEY = 'tad_colab_endpoint';
const SESSION_COLAB_TOKEN_KEY = 'tad_colab_token';

function readSessionValue(key: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeSessionValue(key: string, val: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (val) window.sessionStorage.setItem(key, val);
    else window.sessionStorage.removeItem(key);
  } catch {
    // ignore storage quota/privacy restrictions
  }
}

function isValidPublicHttps(raw: string): boolean {
  const s = raw.trim();
  if (!s.startsWith('https://')) return false;
  try {
    const u = new URL(s);
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '::1' ||
      h.startsWith('10.') ||
      h.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
      !h.includes('.')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

interface TadAiWidgetProps {
  scenarios: ScenarioMeta[];
  activeCode: string;
  onApplyPreset: (preset: ScenarioDeepLinkPreset) => void;
  onExecuteUiAction?: (action: AiUiActionType) => void;
  onScrollToSection?: (selector: string) => void;
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  reasoning?: string;
  tier?: 1 | 2 | 3;
  domain?: 'guide' | 'engineering' | 'regulation' | 'scenario' | 'unlisted';
  notStandalone?: boolean;
  sources?: AiSourceRef[];
  actions?: AiActionCard[];
  loggedUnmapped?: boolean;
}

function sanitizeBackendActions(raw: unknown): AiActionCard[] {
  if (!Array.isArray(raw)) return [];
  const validUiActions = new Set<AiUiActionType>([
    'camera_2d',
    'camera_25d',
    'camera_fsd',
    'enable_slowmo',
    'toggle_light',
    'toggle_dark',
    'open_cmdk',
    'toggle_obb',
    'scroll_opendata',
  ]);
  const out: AiActionCard[] = [];
  for (let i = 0; i < raw.length && out.length < 3; i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (!label) continue;
    if (item.kind === 'jump' && item.preset && typeof item.preset === 'object') {
      const p = item.preset as Record<string, unknown>;
      const code = typeof p.code === 'string' ? p.code.trim().toUpperCase() : '';
      if (/^S(?:0[1-9]|[1-3][0-9]|40)$/.test(code)) {
        out.push({
          id: typeof item.id === 'string' && item.id ? item.id : `colab-jump-${i}`,
          kind: 'jump',
          label,
          preset: {
            ...(p as unknown as ScenarioDeepLinkPreset),
            code,
          },
        });
      }
    } else if (
      item.kind === 'ui_action' &&
      typeof item.uiAction === 'string' &&
      validUiActions.has(item.uiAction as AiUiActionType)
    ) {
      out.push({
        id: typeof item.id === 'string' && item.id ? item.id : `colab-act-${i}`,
        kind: 'ui_action',
        label,
        uiAction: item.uiAction as AiUiActionType,
      });
    }
  }
  return out;
}

function isLocalStaticPreview(): boolean {
  if (typeof window === 'undefined') return true;
  if ((window as unknown as { __TAD_ENABLE_LOCAL_API__?: boolean }).__TAD_ENABLE_LOCAL_API__) {
    return false;
  }
  const h = window.location.hostname;
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function shortModelName(raw?: string): string {
  if (!raw) return '';
  const parts = raw.split('/');
  return parts[parts.length - 1] || raw;
}

export function TadAiWidget({
  scenarios,
  activeCode,
  onApplyPreset,
  onExecuteUiAction,
  onScrollToSection,
}: TadAiWidgetProps) {
  const { t, locale } = useT();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [computeMode, setComputeMode] = useState<ComputeMode>('local_kb');
  const [activeModel, setActiveModel] = useState<string>('');
  const [activeGpuMeta, setActiveGpuMeta] = useState<string>('');
  const [lastFallbackReason, setLastFallbackReason] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [colabUrl, setColabUrl] = useState<string>(() => readSessionValue(SESSION_COLAB_URL_KEY));
  const [colabToken, setColabToken] = useState<string>(() => readSessionValue(SESSION_COLAB_TOKEN_KEY));
  const [testingColab, setTestingColab] = useState(false);
  const [colabStatusMsg, setColabStatusMsg] = useState<string>('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Clear transient status notice when switching UI locale so EN mode never shows stale ZH text
  useEffect(() => {
    setColabStatusMsg('');
  }, [locale]);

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
    let finalReasoning: string | undefined;
    let finalSources: AiSourceRef[] = [...localEval.sources];
    let finalActions: AiActionCard[] = [...localEval.actions];
    let loggedUnmapped = false;

    if (localEval.isUnmapped) {
      recordUnmappedQuestionLocal({
        ts: new Date().toISOString(),
        question,
        locale,
        activeCode,
        suggestedCodes: localEval.actions
          .filter((a) => a.preset?.code)
          .map((a) => a.preset!.code),
      });
      loggedUnmapped = true;
    }

    const activeColabUrl = colabUrl.trim();
    const activeColabToken = colabToken.trim();
    const hasInvalidColabUrl = activeColabUrl.length > 0 && !isValidPublicHttps(activeColabUrl);

    if (hasInvalidColabUrl) {
      setComputeMode('local_kb');
      setActiveModel('');
      setLastFallbackReason('invalid_https');
    }

    const storeSnap = useSimStore.getState();
    const activeContext = {
      scenarioId: activeCode,
      policy: storeSnap.policy,
      cameraMode: storeSnap.cameraMode,
      detectRate: storeSnap.detectRate,
      misreadRate: storeSnap.misreadRate,
      ehmiOverride: storeSnap.ehmiOverride,
      overlays: storeSnap.overlays,
      autoSlowMo: storeSnap.autoSlowMo,
      loopMode: storeSnap.loopMode,
      weather: storeSnap.activeClimate?.weather,
      timeOfDay: storeSnap.activeClimate?.time_of_day,
    };
    const history = messages.slice(-6).map((m) => ({
      role: m.role,
      text: m.text.slice(0, 500),
    }));

    const shouldCallBackend =
      !isLocalStaticPreview() &&
      !hasInvalidColabUrl &&
      (isValidPublicHttps(activeColabUrl) || computeMode === 'colab_gpu' || localEval.tier === 3);

    // Call backend /api/tad-ask with full question + history + activeContext + locale
    if (shouldCallBackend) {
      try {
        const res = await fetch('/api/tad-ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'ask',
            question,
            history,
            activeContext,
            locale,
            activeCode,
            tierHint: localEval.tier,
            isUnmapped: localEval.isUnmapped,
            fallbackReply: localEval.answer,
            colabEndpoint: isValidPublicHttps(activeColabUrl) ? activeColabUrl : undefined,
            colabToken: activeColabToken || undefined,
            recommendations: localEval.actions
              .filter((a) => a.preset)
              .map((a) => ({
                code: a.preset!.code,
                label: a.label,
                preset: a.preset,
              })),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            mode?: ComputeMode;
            reasoning?: string;
            answer?: string;
            model?: string;
            gpu?: string;
            quantization?: string;
            kb_version?: string;
            fallback_reason?: string | null;
            fallback_detail?: string | null;
            sources?: Array<{ title?: string; href?: string; kind?: string; scrollTarget?: string }>;
            suggested_actions?: unknown[];
            loggedUnmapped?: boolean;
          };
          if (data.mode) {
            setComputeMode(data.mode);
          }
          if (data.mode === 'colab_gpu') {
            setLastFallbackReason(null);
            if (data.model) setActiveModel(data.model);
            const metaParts = [data.gpu, data.quantization, data.kb_version].filter(Boolean);
            if (metaParts.length > 0) setActiveGpuMeta(metaParts.join(' · '));
          } else {
            if (data.fallback_reason && data.fallback_reason !== 'no_colab_endpoint') {
              setLastFallbackReason(data.fallback_reason);
            }
          }
          if (data.ok && data.answer && data.answer.trim().length > 0) {
            finalAnswer = data.answer.trim();
          }
          if (typeof data.reasoning === 'string' && data.reasoning.trim().length > 0) {
            finalReasoning = data.reasoning.trim();
          }
          if (Array.isArray(data.sources) && data.sources.length > 0) {
            const parsedRefs: AiSourceRef[] = data.sources
              .filter((s) => (s.href && /^https?:\/\//i.test(s.href)) || (s.scrollTarget && s.title))
              .slice(0, 3)
              .map((s, idx) =>
                s.href && /^https?:\/\//i.test(s.href)
                  ? {
                      id: `web-${Date.now()}-${idx}`,
                      title: (s.title || s.href).trim(),
                      kind: 'web' as const,
                      href: s.href.trim(),
                    }
                  : {
                      id: `srv-int-${Date.now()}-${idx}`,
                      title: (s.title || '').trim(),
                      kind: 'internal' as const,
                      scrollTarget: s.scrollTarget,
                    }
              );
            if (parsedRefs.length > 0) {
              finalSources = [...parsedRefs, ...finalSources].slice(0, 4);
            }
          }
          const colabActions = sanitizeBackendActions(data.suggested_actions);
          if (colabActions.length > 0) {
            const seenLabels = new Set(colabActions.map((a) => a.label));
            const merged = [...colabActions, ...finalActions.filter((a) => !seenLabels.has(a.label))];
            finalActions = merged.slice(0, 3);
          }
          if (data.loggedUnmapped) {
            loggedUnmapped = true;
          }
        } else {
          setComputeMode('local_kb');
          setLastFallbackReason(`http_${res.status}`);
        }
      } catch {
        setComputeMode('local_kb');
        setLastFallbackReason('network_error');
      }
    } else if (!hasInvalidColabUrl) {
      setComputeMode('local_kb');
      if (isValidPublicHttps(activeColabUrl) && isLocalStaticPreview()) {
        setLastFallbackReason('local_preview_no_proxy');
      }
    }

    // Ensure offline mode explicitly cites Offline KB if no sources exist (never fake external URLs)
    if (finalSources.length === 0) {
      finalSources = [
        {
          id: `offline-kb-${Date.now()}`,
          title: t('aiOfflineSourceLabel'),
          kind: 'internal',
          scrollTarget: '#open-data',
        },
      ];
    }

    const botMsg: ChatMessage = {
      id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      text: finalAnswer,
      reasoning: finalReasoning,
      tier: localEval.tier,
      domain: localEval.domain,
      notStandalone: localEval.notStandalone,
      sources: finalSources,
      actions: finalActions,
      loggedUnmapped,
    };
    setMessages((prev) => [...prev, botMsg]);
    setThinking(false);
  };

  const handleTestColabConnection = async () => {
    const trimmedUrl = colabUrl.trim();
    const trimmedTok = colabToken.trim();
    writeSessionValue(SESSION_COLAB_URL_KEY, trimmedUrl);
    writeSessionValue(SESSION_COLAB_TOKEN_KEY, trimmedTok);

    if (!isValidPublicHttps(trimmedUrl)) {
      setComputeMode('local_kb');
      setActiveModel('');
      setActiveGpuMeta('');
      setLastFallbackReason('invalid_https');
      setColabStatusMsg(t('aiColabInvalidHttps'));
      return;
    }

    setTestingColab(true);
    setColabStatusMsg(t('aiColabTesting'));

    if (isLocalStaticPreview()) {
      // Static vite preview does not run /api/tad-ask; degrade explicitly with observable fallback reason
      await new Promise((r) => setTimeout(r, 180));
      setComputeMode('local_kb');
      setActiveModel('');
      setActiveGpuMeta('');
      setLastFallbackReason('local_preview_no_proxy');
      setColabStatusMsg(t('aiColabLocalPreviewFallback'));
      setTestingColab(false);
      return;
    }

    try {
      const res = await fetch('/api/tad-ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'health',
          locale,
          colabEndpoint: trimmedUrl,
          colabToken: trimmedTok || undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          reachable?: boolean;
          mode?: ComputeMode;
          model?: string;
          gpu?: string;
          quantization?: string;
          kb_version?: string;
          fallback_reason?: string | null;
          message?: string;
        };
        if (data.reachable) {
          setComputeMode('colab_gpu');
          setActiveModel(data.model || 'Open-Source LLM');
          const metaParts = [data.gpu, data.quantization, data.kb_version].filter(Boolean);
          setActiveGpuMeta(metaParts.join(' · '));
          setLastFallbackReason(null);
        } else {
          setComputeMode(data.mode ?? 'local_kb');
          setActiveModel('');
          setActiveGpuMeta('');
          setLastFallbackReason(data.fallback_reason || 'network_error');
        }
        setColabStatusMsg(data.message || t('aiColabLocalPreviewFallback'));
      } else {
        setComputeMode('local_kb');
        setActiveModel('');
        setActiveGpuMeta('');
        setLastFallbackReason(`http_${res.status}`);
        setColabStatusMsg(t('aiColabLocalPreviewFallback'));
      }
    } catch {
      setComputeMode('local_kb');
      setActiveModel('');
      setActiveGpuMeta('');
      setLastFallbackReason('network_error');
      setColabStatusMsg(t('aiColabLocalPreviewFallback'));
    } finally {
      setTestingColab(false);
    }
  };

  const handleResetCompute = () => {
    setColabUrl('');
    setColabToken('');
    writeSessionValue(SESSION_COLAB_URL_KEY, '');
    writeSessionValue(SESSION_COLAB_TOKEN_KEY, '');
    setComputeMode('local_kb');
    setActiveModel('');
    setActiveGpuMeta('');
    setLastFallbackReason(null);
    setColabStatusMsg(t('aiColabResetDone'));
  };

  const computeModeLabel =
    computeMode === 'colab_gpu'
      ? t('aiModeColabGpu')
      : computeMode === 'standard_api'
        ? t('aiModeStandardApi')
        : t('aiModeLocalKb');

  const computeModeColor =
    computeMode === 'colab_gpu'
      ? '#58C48A'
      : computeMode === 'standard_api'
        ? 'var(--ehmi)'
        : 'var(--text-muted)';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleAsk(input);
  };

  const handleActionClick = (act: AiActionCard) => {
    if (act.kind === 'jump' && act.preset) {
      onApplyPreset(act.preset);
      setOpen(false);
    } else if (act.kind === 'ui_action' && act.uiAction) {
      onExecuteUiAction?.(act.uiAction);
      setOpen(false);
    }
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
          className="pointer-events-auto mb-2.5 w-[min(380px,calc(100vw-24px))] max-w-[calc(100vw-24px)] min-w-0 max-h-[min(360px,calc(100svh-336px))] md:max-h-[min(520px,calc(100svh-140px))] rounded-2xl flex flex-col border border-[var(--border)] bg-[var(--surface-elevated)] backdrop-blur-xl text-[var(--text)] shadow-xl overflow-hidden"
        >
          {/* Header: clean title + status dot + tiny gear icon (Colab settings strictly collapsed by default) */}
          <div className="px-3.5 py-2.5 border-b border-[var(--border)] bg-[var(--bg)] space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="font-mono-tech text-[11px] tracking-[0.10em] text-[var(--text)] uppercase truncate">
                  {t('aiPanelTitle')}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 font-mono-tech text-[9.5px] min-w-0">
                  <span
                    data-testid="ai-compute-status"
                    data-compute-mode={computeMode}
                    style={{ color: computeModeColor }}
                    className="truncate max-w-full"
                  >
                    ● {computeModeLabel}
                    {computeMode === 'colab_gpu' && activeModel ? ` · ${shortModelName(activeModel)}` : ''}
                  </span>
                  {lastFallbackReason && computeMode !== 'colab_gpu' && (
                    <span
                      data-testid="ai-fallback-reason"
                      data-fallback-reason={lastFallbackReason}
                      className="text-[9px] text-[var(--ehmi)] truncate max-w-full"
                    >
                      {t('aiFallbackShortPrefix')}
                      {lastFallbackReason}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-testid="ai-compute-toggle"
                  aria-expanded={settingsOpen}
                  aria-label={t('aiComputeSettingsAria')}
                  title={t('aiComputeSettingsBtn')}
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  className={`w-7 h-7 inline-flex items-center justify-center rounded-lg cursor-pointer transition-colors duration-150 ${
                    settingsOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)]'
                  }`}
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="tad-ai-close"
                  aria-label={t('aiCloseAria')}
                  onClick={() => setOpen(false)}
                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border)] cursor-pointer transition-colors duration-150"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Collapsible Advanced Compute Settings Drawer (hidden by default, sessionStorage ONLY, strictly https://) */}
            {settingsOpen && (
              <div
                data-testid="ai-compute-drawer"
                className="pt-2 mt-1.5 border-t border-[var(--border)] space-y-2 text-[10.5px] min-w-0 overflow-x-hidden"
              >
                <p
                  data-testid="ai-colab-advanced-notice"
                  className="text-[10.5px] leading-snug text-[var(--text-muted)] bg-[var(--surface)]/80 border border-[var(--border)] rounded px-2 py-1.5 min-w-0 break-words [overflow-wrap:anywhere]"
                >
                  {t('aiColabAdvancedNotice')}
                </p>
                {/* Live Bridge Observability Box */}
                <div
                  data-testid="ai-diagnostics-box"
                  className="px-2 py-1.5 rounded bg-[var(--surface)]/60 border border-[var(--border)] font-mono-tech text-[9.5px] space-y-0.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="text-[var(--text-muted)] shrink-0">{t('aiDiagModeLabel')}</span>
                    <span className="text-[var(--text)] truncate" style={{ color: computeModeColor }}>
                      {computeModeLabel}
                    </span>
                  </div>
                  {activeModel && (
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-[var(--text-muted)] shrink-0">{t('aiDiagModelLabel')}</span>
                      <span data-testid="ai-diag-model" className="text-[var(--text)] truncate">
                        {activeModel}
                      </span>
                    </div>
                  )}
                  {activeGpuMeta && (
                    <div className="text-[9px] text-[var(--text-muted)] truncate">{activeGpuMeta}</div>
                  )}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="text-[var(--text-muted)] shrink-0">{t('aiDiagFallbackLabel')}</span>
                    <span
                      data-testid="ai-diag-fallback"
                      className={`truncate ${lastFallbackReason ? 'text-[var(--ehmi)]' : 'text-[var(--text-muted)]'}`}
                    >
                      {lastFallbackReason || t('aiDiagFallbackNone')}
                    </span>
                  </div>
                </div>
                <div className="font-mono-tech min-w-0">
                  <label className="block text-[9px] tracking-[0.1em] uppercase text-[var(--text-muted)] mb-1 break-words">
                    {t('aiColabUrlLabel')}
                  </label>
                  <input
                    type="url"
                    data-testid="ai-colab-url"
                    value={colabUrl}
                    onChange={(e) => setColabUrl(e.target.value)}
                    placeholder={t('aiColabUrlPlaceholder')}
                    className="w-full min-w-0 px-2 py-1 border border-[var(--border)] bg-[var(--surface)] text-[10.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
                  />
                </div>
                <div className="font-mono-tech min-w-0">
                  <label className="block text-[9px] tracking-[0.1em] uppercase text-[var(--text-muted)] mb-1 break-words">
                    {t('aiColabTokenLabel')}
                  </label>
                  <input
                    type="password"
                    data-testid="ai-colab-token"
                    value={colabToken}
                    onChange={(e) => setColabToken(e.target.value)}
                    placeholder={t('aiColabTokenPlaceholder')}
                    className="w-full min-w-0 px-2 py-1 border border-[var(--border)] bg-[var(--surface)] text-[10.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono-tech text-[10px] min-w-0">
                  <button
                    type="button"
                    data-testid="ai-colab-test"
                    disabled={testingColab}
                    onClick={() => void handleTestColabConnection()}
                    className="px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--ehmi)] hover:text-[var(--ehmi)] disabled:opacity-50 cursor-pointer transition-colors duration-150"
                  >
                    [ {testingColab ? t('aiColabTesting') : t('aiColabTestBtn')} ]
                  </button>
                  <button
                    type="button"
                    data-testid="ai-colab-reset"
                    onClick={handleResetCompute}
                    className="px-2 py-1 border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] cursor-pointer transition-colors duration-150"
                  >
                    [ {t('aiColabResetBtn')} ]
                  </button>
                </div>
                {colabStatusMsg && (
                  <div
                    data-testid="ai-colab-test-msg"
                    className="font-mono-tech text-[9.5px] leading-snug text-[var(--text-muted)] min-w-0 break-words [overflow-wrap:anywhere]"
                  >
                    {colabStatusMsg}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Messages Scroll Area */}
          <div
            ref={scrollRef}
            data-lenis-prevent
            className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden tad-scroll px-3.5 py-3 space-y-3 text-[12px] leading-relaxed"
          >
            {/* Welcome Card + Global Quick Question Pills */}
            <div className="space-y-2 min-w-0 max-w-full">
              <div className="p-2.5 border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] min-w-0 max-w-full break-words [overflow-wrap:anywhere]">
                {t('aiWelcome')}
              </div>
              <div
                data-testid="tad-ai-quick-pills"
                className="flex flex-wrap gap-1.5 min-w-0 max-w-full"
              >
                {quickQuestions.map((qq) => (
                  <button
                    key={qq.id}
                    type="button"
                    data-testid={qq.id}
                    onClick={() => void handleAsk(qq.text)}
                    className="max-w-full min-w-0 px-2 py-1 border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--ehmi)] text-[var(--text-muted)] hover:text-[var(--text)] font-mono-tech text-[10px] leading-snug text-left whitespace-normal break-words [overflow-wrap:anywhere] cursor-pointer transition-colors duration-150"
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
                data-ai-domain={msg.domain ?? undefined}
                className={
                  msg.role === 'user'
                    ? 'ml-6 max-w-[calc(100%-24px)] min-w-0 overflow-hidden p-2.5 border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--text)]'
                    : 'w-full max-w-full min-w-0 overflow-hidden border border-[var(--border)] bg-[var(--bg)]/90 text-[var(--text)] divide-y divide-[var(--border)]'
                }
              >
                {msg.role === 'user' ? (
                  <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] min-w-0">
                    {msg.text}
                  </div>
                ) : (
                  <>
                    {/* Section 1: Inference-First Direct Answer (zero canned "命中 40 題" / "站內知識庫" prefixes) */}
                    <div data-testid="ai-section-answer" className="p-2.5 space-y-1.5 min-w-0 overflow-hidden">
                      {msg.notStandalone && (
                        <div className="flex flex-wrap items-center gap-1.5 font-mono-tech text-[9.5px] min-w-0">
                          <span
                            data-testid="ai-not-standalone-tag"
                            className="px-1.5 py-0.5 rounded bg-[var(--surface)] text-[9px] text-[var(--ehmi)] max-w-full break-words"
                          >
                            {t('aiNotStandaloneTag')}
                          </span>
                        </div>
                      )}

                      <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] min-w-0 text-[12px] leading-[1.6] text-[var(--text)]">
                        {msg.text}
                      </div>

                      {msg.reasoning && (
                        <details
                          data-testid="ai-reasoning-details"
                          className="mt-1.5 pt-1.5 border-t border-[var(--border)] text-[10.5px] text-[var(--text-muted)]"
                        >
                          <summary className="cursor-pointer font-mono-tech text-[9.5px] hover:text-[var(--text)] select-none">
                            {t('aiReasoningSummary')}
                          </summary>
                          <div className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                            {msg.reasoning}
                          </div>
                        </details>
                      )}

                      {msg.loggedUnmapped && (
                        <div
                          data-testid="ai-unmapped-badge"
                          className="font-mono-tech text-[9.5px] text-[var(--text-muted)] pt-1 break-words [overflow-wrap:anywhere]"
                        >
                          {t('aiUnmappedLogged')}
                        </div>
                      )}
                    </div>

                    {/* Section 2: Cited Sources (Internal anchors or real verified web URLs — NEVER fabricated) */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div data-testid="ai-section-sources" className="px-2.5 py-2 space-y-1.5 min-w-0 overflow-hidden">
                        <div className="font-mono-tech text-[9px] tracking-[0.12em] uppercase text-[var(--text-muted)] flex items-center gap-1 min-w-0">
                          <BookOpen className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{t('aiSourcesHeading')}</span>
                        </div>
                        <div className="flex flex-wrap gap-1 min-w-0 max-w-full">
                          {msg.sources.map((src) =>
                            src.kind === 'web' && src.href ? (
                              <a
                                key={src.id}
                                href={src.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid="ai-source-link"
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text)] font-mono-tech text-[9.5px] leading-snug max-w-full min-w-0 overflow-hidden transition-colors duration-150"
                              >
                                <span className="truncate min-w-0">{src.title}</span>
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            ) : (
                              <button
                                key={src.id}
                                type="button"
                                data-testid="ai-source-internal"
                                onClick={() => {
                                  if (src.scrollTarget) {
                                    onScrollToSection?.(src.scrollTarget);
                                    setOpen(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text)] font-mono-tech text-[9.5px] leading-snug max-w-full min-w-0 overflow-hidden cursor-pointer transition-colors duration-150"
                              >
                                <span className="truncate min-w-0">{src.title}</span>
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {/* Section 3: Bottom Jump / One-Click UI Action Cards */}
                    {msg.actions && msg.actions.length > 0 && (
                      <div data-testid="ai-section-actions" className="p-2.5 space-y-1.5 bg-[var(--surface)]/50 min-w-0 overflow-hidden">
                        <div className="font-mono-tech text-[9px] tracking-[0.12em] uppercase text-[var(--text-muted)] truncate">
                          {t('aiActionsHeading')}
                        </div>
                        <div className="flex flex-col gap-1.5 min-w-0">
                          {msg.actions.map((act) =>
                            act.kind === 'jump' && act.preset ? (
                              <button
                                key={act.id}
                                type="button"
                                data-testid="ai-jump-btn"
                                data-jump-code={act.preset.code}
                                data-jump-severity={act.preset.crashSeverity ?? ''}
                                data-jump-opponent={act.preset.opponentMode ?? ''}
                                data-jump-obb={act.preset.obb === undefined ? '' : String(act.preset.obb)}
                                data-jump-slowmo={act.preset.autoSlowMo === undefined ? '' : String(act.preset.autoSlowMo)}
                                onClick={() => handleActionClick(act)}
                                className="w-full max-w-full min-w-0 overflow-hidden px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--ehmi)] text-[var(--text)] hover:text-[var(--ehmi)] font-mono-tech text-[10.5px] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors duration-150"
                              >
                                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                                  {t('aiJumpPrefix')}
                                  {act.label}
                                </span>
                                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                              </button>
                            ) : (
                              <button
                                key={act.id}
                                type="button"
                                data-testid="ai-action-btn"
                                data-action-type={act.uiAction ?? ''}
                                onClick={() => handleActionClick(act)}
                                className="w-full max-w-full min-w-0 overflow-hidden px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--ehmi)] text-[var(--text)] hover:text-[var(--ehmi)] font-mono-tech text-[10.5px] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors duration-150"
                              >
                                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                                  [ {act.label} ]
                                </span>
                                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}

            {thinking && (
              <div className="font-mono-tech text-[10.5px] text-[var(--text-muted)] px-1 break-words">
                {t('aiThinking')}
              </div>
            )}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-2.5 border-t border-[var(--border)] bg-[var(--bg)] flex items-center gap-1.5 min-w-0 overflow-hidden"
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
              className="h-[32px] px-2.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--ehmi)] hover:text-[var(--ehmi)] disabled:opacity-40 font-mono-tech text-[10.5px] inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors duration-150"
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
        className={`pointer-events-auto group relative w-[46px] h-[46px] rounded-full border flex items-center justify-center cursor-pointer transition-colors duration-150 shadow-md ${
          open
            ? 'border-[var(--accent)] bg-[var(--surface)] text-[var(--accent)]'
            : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] backdrop-blur-xl text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
        }`}
      >
        {open ? <X className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
      </button>
    </div>
  );
}
