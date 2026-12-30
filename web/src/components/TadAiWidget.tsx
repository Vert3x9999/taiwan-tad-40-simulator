import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Sparkles,
  X,
  Send,
  ArrowUpRight,
  SlidersHorizontal,
  BookOpen,
  ExternalLink,
  Settings,
  AlertCircle,
} from 'lucide-react';
import { useT } from '../i18n/dict';
import { useSimStore } from '../store/simStore';
import type { Locale, ScenarioDeepLinkPreset, ScenarioMeta } from '../types/tad';
import type { AiActionCard, AiSourceRef, AiUiActionType } from '../data/siteKnowledgeBase';
import {
  evaluateLocalTadQuery,
  recordUnmappedQuestionLocal,
} from '../utils/tadAiEngine';

type ComputeMode = 'local_kb' | 'cloud_api' | 'standard_api' | 'colab_gpu';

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

function normalizeColabUrlInput(raw: string): string {
  return raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\/+(health|ask|v1\/chat\/completions|v1\/models|v1)\/?$/i, '')
    .replace(/\/+$/, '');
}

function isColabNotebookPage(raw: string): boolean {
  try {
    const u = new URL(raw);
    const h = u.hostname.toLowerCase();
    return (
      h === 'colab.research.google.com' ||
      h === 'drive.google.com' ||
      h === 'github.com' ||
      h === 'raw.githubusercontent.com'
    );
  } catch {
    return false;
  }
}

function isValidPublicHttps(raw: string): boolean {
  const s = normalizeColabUrlInput(raw);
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

function describeFallbackReason(reason: string | null, locale: Locale): string {
  if (!reason) return locale === 'en' ? 'Ready' : '正常';
  if (locale === 'en') {
    if (reason === 'colab_notebook_url') {
      return 'Notebook page URL pasted — paste the trycloudflare.com URL from Cell 4 instead.';
    }
    if (reason === 'html_response') {
      return 'Received an HTML page instead of JSON API — verify Colab Cell 4 is running.';
    }
    if (reason === 'schema_mismatch') {
      return 'Unexpected response format — re-run the latest Colab Notebook.';
    }
    if (reason === 'timeout') {
      return 'Colab timed out (warming up or sleeping).';
    }
    if (reason === 'invalid_https') {
      return 'Requires a public https:// tunnel URL.';
    }
    if (reason === 'local_preview_no_proxy') {
      return 'Local static preview has no server proxy — using Built-in Assistant.';
    }
    if (reason === 'http_401' || reason === 'http_403') {
      return 'Bearer Token did not match Colab Secrets.';
    }
    if (reason === 'http_502' || reason === 'http_503' || reason === 'http_504') {
      return 'Colab tunnel is offline or restarting — re-run Cell 4.';
    }
    if (reason.startsWith('http_')) {
      return `Remote returned ${reason.replace('http_', 'HTTP ')}.`;
    }
    return 'Unable to reach Colab — using Built-in Assistant.';
  }

  if (reason === 'colab_notebook_url') {
    return '貼到 Colab 筆記本網址了，請改貼 Cell 4 印出的 trycloudflare.com 網址。';
  }
  if (reason === 'html_response') {
    return '該網址回傳的是網頁而不是模型 API，請確認 Colab Cell 4 正在執行且網址沒貼錯。';
  }
  if (reason === 'schema_mismatch') {
    return '遠端回傳格式不符，請用專案最新版 Notebook 重新執行 Cell 3 與 Cell 4。';
  }
  if (reason === 'timeout') {
    return 'Colab 回應逾時（可能正在暖機或已休眠），已暫時改用內建助理。';
  }
  if (reason === 'invalid_https') {
    return '請填寫公開的 https://xxxx.trycloudflare.com 網址。';
  }
  if (reason === 'local_preview_no_proxy') {
    return '本機靜態預覽沒有雲端代理，已自動改用內建助理。';
  }
  if (reason === 'http_401' || reason === 'http_403') {
    return '存取密碼 Token 與 Colab Secrets 不一致。';
  }
  if (reason === 'http_502' || reason === 'http_503' || reason === 'http_504') {
    return 'Colab Tunnel 目前離線或正在重啟，請回到 Colab 重新執行 Cell 4。';
  }
  if (reason.startsWith('http_')) {
    return `遠端伺服器回傳 ${reason.replace('http_', 'HTTP ')}，已改用內建助理。`;
  }
  return '目前連不上 Colab，已自動改用內建助理回覆。';
}

interface TadAiWidgetProps {
  scenarios: ScenarioMeta[];
  activeCode: string;
  simulatorDock?: 'none' | 'rail-open' | 'rail-closed';
  onApplyPreset: (preset: ScenarioDeepLinkPreset) => void;
  onExecuteUiAction?: (action: AiUiActionType) => void;
  onScrollToSection?: (selector: string) => void;
  externalPrompt?: { id: number; text: string } | null;
  onConsumeExternalPrompt?: () => void;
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
  simulatorDock = 'none',
  onApplyPreset,
  onExecuteUiAction,
  onScrollToSection,
  externalPrompt = null,
  onConsumeExternalPrompt,
}: TadAiWidgetProps) {
  const { t, locale } = useT();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const lastExternalPromptIdRef = useRef<number>(0);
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

  useEffect(() => {
    setColabStatusMsg('');
  }, [locale]);

  // Auto-probe backend default Colab A100 GPU (process.env.COLAB_AI_ENDPOINT) on mount
  // so external visitors immediately get green `● Colab GPU · ModelName` without touching ⚙ settings!
  useEffect(() => {
    if (isLocalStaticPreview()) return;
    let cancelled = false;
    const probeBackendHealth = async () => {
      try {
        const storedUrl = normalizeColabUrlInput(readSessionValue(SESSION_COLAB_URL_KEY));
        const qs = new URLSearchParams({ health: '1', locale });
        if (storedUrl && isValidPublicHttps(storedUrl) && !isColabNotebookPage(storedUrl)) {
          qs.set('colabEndpoint', storedUrl);
        }
        const res = await fetch(`/api/tad-ask?${qs.toString()}`, { method: 'GET' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          reachable?: boolean;
          mode?: ComputeMode;
          model?: string;
          gpu?: string;
          quantization?: string;
          kb_version?: string;
          fallback_reason?: string | null;
        };
        if (cancelled) return;
        if (data.reachable && data.mode === 'colab_gpu') {
          setComputeMode('colab_gpu');
          setActiveModel(data.model || 'Qwen2.5-14B-Instruct');
          const metaParts = [data.gpu, data.quantization, data.kb_version].filter(Boolean);
          if (metaParts.length > 0) setActiveGpuMeta(metaParts.join(' · '));
          setLastFallbackReason(null);
        } else if (data.mode === 'cloud_api' || data.mode === 'standard_api') {
          setComputeMode('cloud_api');
          if (data.model) setActiveModel(data.model);
          setLastFallbackReason(
            data.fallback_reason && data.fallback_reason !== 'no_colab_endpoint'
              ? data.fallback_reason
              : null
          );
        }
      } catch {
        // Silently remain on local_kb when offline
      }
    };
    void probeBackendHealth();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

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

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: question,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setThinking(true);

    // Local smart engine now receives full multi-turn history & live screen activeContext
    const localEval = evaluateLocalTadQuery(
      question,
      locale,
      scenarios,
      activeCode,
      history,
      activeContext
    );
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

    const activeColabUrl = normalizeColabUrlInput(colabUrl);
    const activeColabToken = colabToken.trim();
    const pastedNotebookUrl = activeColabUrl.length > 0 && isColabNotebookPage(activeColabUrl);
    const hasInvalidColabUrl =
      activeColabUrl.length > 0 && (!isValidPublicHttps(activeColabUrl) || pastedNotebookUrl);

    if (pastedNotebookUrl) {
      setComputeMode('local_kb');
      setActiveModel('');
      setLastFallbackReason('colab_notebook_url');
    } else if (hasInvalidColabUrl) {
      setComputeMode('local_kb');
      setActiveModel('');
      setLastFallbackReason('invalid_https');
    }

    // On deployed site, ALWAYS route through /api/tad-ask so visitors auto-connect to server COLAB_AI_ENDPOINT
    // ([1] Frontend override -> [2] Server env COLAB_AI_ENDPOINT -> [3] Cloud API -> [4] Local KB fallback).
    const shouldCallBackend = !isLocalStaticPreview() && !hasInvalidColabUrl;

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
            if (data.mode === 'cloud_api' || data.mode === 'standard_api') {
              if (data.model) setActiveModel(data.model);
            }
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

  // External "Ask TAD AI" handoff (e.g. from Traffic Intelligence baselines & live news)
  useEffect(() => {
    if (!externalPrompt || !externalPrompt.text.trim()) return;
    if (lastExternalPromptIdRef.current === externalPrompt.id) return;
    lastExternalPromptIdRef.current = externalPrompt.id;
    setOpen(true);
    void handleAsk(externalPrompt.text);
    onConsumeExternalPrompt?.();
  }, [externalPrompt, onConsumeExternalPrompt]);

  const handleTestColabConnection = async () => {
    const cleanedUrl = normalizeColabUrlInput(colabUrl);
    const trimmedTok = colabToken.trim();
    setColabUrl(cleanedUrl);
    writeSessionValue(SESSION_COLAB_URL_KEY, cleanedUrl);
    writeSessionValue(SESSION_COLAB_TOKEN_KEY, trimmedTok);

    if (cleanedUrl && isColabNotebookPage(cleanedUrl)) {
      setComputeMode('local_kb');
      setActiveModel('');
      setActiveGpuMeta('');
      setLastFallbackReason('colab_notebook_url');
      setColabStatusMsg(describeFallbackReason('colab_notebook_url', locale));
      return;
    }

    if (!isValidPublicHttps(cleanedUrl)) {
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
      await new Promise((r) => setTimeout(r, 160));
      setComputeMode('local_kb');
      setActiveModel('');
      setActiveGpuMeta('');
      setLastFallbackReason('local_preview_no_proxy');
      setColabStatusMsg(describeFallbackReason('local_preview_no_proxy', locale));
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
          colabEndpoint: cleanedUrl,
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
          setColabStatusMsg(
            data.message ||
              (locale === 'en'
                ? `Connected to Colab GPU (${data.model || 'Open-Source LLM'}).`
                : `已成功連上 Colab GPU（${data.model || '開源模型'}）。`)
          );
        } else {
          const reason = data.fallback_reason || 'network_error';
          setComputeMode(data.mode ?? 'local_kb');
          setActiveModel('');
          setActiveGpuMeta('');
          setLastFallbackReason(reason);
          setColabStatusMsg(data.message || describeFallbackReason(reason, locale));
        }
      } else {
        const reason = `http_${res.status}`;
        setComputeMode('local_kb');
        setActiveModel('');
        setActiveGpuMeta('');
        setLastFallbackReason(reason);
        setColabStatusMsg(describeFallbackReason(reason, locale));
      }
    } catch {
      setComputeMode('local_kb');
      setActiveModel('');
      setActiveGpuMeta('');
      setLastFallbackReason('network_error');
      setColabStatusMsg(describeFallbackReason('network_error', locale));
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

  const isGeminiModel = /gemini/i.test(activeModel);
  const computeModeLabel =
    computeMode === 'colab_gpu'
      ? t('aiModeColabGpu')
      : computeMode === 'cloud_api' || computeMode === 'standard_api'
        ? isGeminiModel
          ? 'Gemini'
          : t('aiModeStandardApi')
        : t('aiModeLocalKb');

  const computeModeColor =
    computeMode === 'colab_gpu' || computeMode === 'cloud_api' || computeMode === 'standard_api'
      ? 'var(--status-safe)'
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

  const humanFallbackText = describeFallbackReason(lastFallbackReason, locale);
  const dockPositionClass =
    simulatorDock === 'rail-open'
      ? 'bottom-4 right-4 lg:bottom-[118px] 2xl:bottom-[84px] lg:right-[calc(clamp(310px,24vw,368px)+16px)]'
      : simulatorDock === 'rail-closed'
        ? 'bottom-4 right-4 lg:bottom-[118px] 2xl:bottom-[84px] lg:right-4'
        : 'bottom-4 right-4';
  const panelMaxHeightClass =
    simulatorDock !== 'none'
      ? 'max-h-[min(460px,calc(100svh-160px))] md:max-h-[min(540px,calc(100svh-140px))] lg:max-h-[min(500px,calc(100svh-240px))] 2xl:max-h-[min(580px,calc(100svh-180px))]'
      : 'max-h-[min(460px,calc(100svh-160px))] md:max-h-[min(580px,calc(100svh-120px))]';

  return (
    <div
      data-testid="tad-ai-widget-root"
      data-simulator-dock={simulatorDock}
      className={`fixed ${dockPositionClass} z-[65] flex flex-col items-end pointer-events-none transition-[right,bottom] duration-200`}
    >
      {/* Matte Frosted Engineering AI Drawer */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="tad-ai-panel"
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.9 }}
            data-testid="tad-ai-panel"
            data-lenis-prevent
            className={`surface-matte-stone tad-specular-top pointer-events-auto mb-3 w-[min(420px,calc(100vw-24px))] max-w-[calc(100vw-24px)] min-w-0 ${panelMaxHeightClass} rounded-[14px] flex flex-col text-[var(--color-text-primary)] overflow-hidden origin-bottom-right`}
          >
          {/* Clean Header */}
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                    {t('aiPanelTitle')}
                  </span>
                  <span
                    data-testid="ai-compute-status"
                    data-compute-mode={computeMode}
                    style={{ color: computeModeColor }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium truncate"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />
                    <span className="truncate">
                      {computeModeLabel}
                      {(computeMode === 'colab_gpu' ||
                        computeMode === 'cloud_api' ||
                        computeMode === 'standard_api') &&
                      activeModel
                        ? ` · ${shortModelName(activeModel)}`
                        : ''}
                    </span>
                  </span>
                </div>

                {/* Friendly clickable status notice ONLY when degraded to local_kb or user-entered Colab URL failed */}
                {lastFallbackReason &&
                  (computeMode === 'local_kb' || Boolean(colabUrl.trim())) &&
                  computeMode !== 'colab_gpu' && (
                  <button
                    type="button"
                    data-testid="ai-fallback-reason"
                    data-fallback-reason={lastFallbackReason}
                    onClick={() => setSettingsOpen(true)}
                    title={humanFallbackText}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--status-warn)] hover:underline cursor-pointer max-w-full text-left"
                  >
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {locale === 'en'
                        ? 'Colab not connected — view reason'
                        : computeMode === 'cloud_api'
                          ? 'Colab 未連上，已自動切至雲端 AI（點我看原因）'
                          : 'Colab 未連上，已改用內建助理（點我看原因）'}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-testid="ai-compute-toggle"
                  aria-expanded={settingsOpen}
                  aria-label={t('aiComputeSettingsAria')}
                  title={t('aiComputeSettingsBtn')}
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  className={`w-8 h-8 inline-flex items-center justify-center rounded-[8px] cursor-pointer transition-colors duration-150 ${
                    settingsOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <Settings className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="tad-ai-close"
                  aria-label={t('aiCloseAria')}
                  onClick={() => setOpen(false)}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors duration-150"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Collapsible Optional Colab GPU Settings Drawer (collapsed by default) */}
            <AnimatePresence initial={false}>
              {settingsOpen && (
                <motion.div
                  key="ai-compute-drawer"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  data-testid="ai-compute-drawer"
                  className="pt-3 mt-1 border-t border-[var(--border-hairline)] space-y-2.5 text-[12px] min-w-0 overflow-x-hidden"
                >
                <p
                  data-testid="ai-colab-advanced-notice"
                  className="text-[11.5px] leading-relaxed text-[var(--text-secondary)] min-w-0 break-words [overflow-wrap:anywhere]"
                >
                  {t('aiColabAdvancedNotice')}
                </p>

                {/* Human-readable Connection Diagnostics Box */}
                <div
                  data-testid="ai-diagnostics-box"
                  className="surface-inset px-3 py-2.5 rounded-[10px] text-[11.5px] space-y-1.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="text-[var(--text-secondary)] shrink-0">{t('aiDiagModeLabel')}</span>
                    <span className="font-medium truncate" style={{ color: computeModeColor }}>
                      {computeModeLabel}
                    </span>
                  </div>
                  {activeModel && (
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-[var(--text-secondary)] shrink-0">{t('aiDiagModelLabel')}</span>
                      <span data-testid="ai-diag-model" className="font-mono-tech text-[11px] text-[var(--text-primary)] truncate">
                        {activeModel}
                      </span>
                    </div>
                  )}
                  {activeGpuMeta && (
                    <div className="font-mono-tech text-[10.5px] text-[var(--text-muted)] truncate">
                      {activeGpuMeta}
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <span className="text-[var(--text-secondary)] shrink-0">{t('aiDiagFallbackLabel')}</span>
                    <span
                      data-testid="ai-diag-fallback"
                      className={`text-right min-w-0 break-words [overflow-wrap:anywhere] ${
                        lastFallbackReason ? 'text-[var(--status-warn)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {lastFallbackReason ? humanFallbackText : t('aiDiagFallbackNone')}
                    </span>
                  </div>
                </div>

                <div className="space-y-1 min-w-0">
                  <label htmlFor="tad-ai-colab-url" className="block text-[11px] font-medium text-[var(--text-secondary)]">
                    {t('aiColabUrlLabel')}
                  </label>
                  <input
                    id="tad-ai-colab-url"
                    name="colabUrl"
                    type="url"
                    data-testid="ai-colab-url"
                    value={colabUrl}
                    onChange={(e) => setColabUrl(e.target.value)}
                    placeholder={t('aiColabUrlPlaceholder')}
                    className="surface-inset w-full min-w-0 px-3 py-1.5 rounded-[8px] font-mono-tech text-[11.5px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-brand-orange)]"
                  />
                </div>

                <div className="space-y-1 min-w-0">
                  <label htmlFor="tad-ai-colab-token" className="block text-[11px] font-medium text-[var(--text-secondary)]">
                    {t('aiColabTokenLabel')}
                  </label>
                  <input
                    id="tad-ai-colab-token"
                    name="colabToken"
                    type="password"
                    data-testid="ai-colab-token"
                    value={colabToken}
                    onChange={(e) => setColabToken(e.target.value)}
                    placeholder={t('aiColabTokenPlaceholder')}
                    className="surface-inset w-full min-w-0 px-3 py-1.5 rounded-[8px] font-mono-tech text-[11.5px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-brand-orange)]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5 min-w-0">
                  <button
                    type="button"
                    data-testid="ai-colab-test"
                    disabled={testingColab}
                    onClick={() => void handleTestColabConnection()}
                    className="h-8 px-3 rounded-[8px] bg-[var(--accent-functional)] hover:bg-[var(--accent-functional-hover)] text-[var(--accent-ink)] text-[11.5px] font-semibold active:scale-[0.98] disabled:opacity-50 cursor-pointer transition-all"
                  >
                    {testingColab ? t('aiColabTesting') : t('aiColabTestBtn')}
                  </button>
                  <button
                    type="button"
                    data-testid="ai-colab-reset"
                    onClick={handleResetCompute}
                    className="h-8 px-3 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-[0.98] text-[11.5px] font-medium cursor-pointer transition-all"
                  >
                    {t('aiColabResetBtn')}
                  </button>
                </div>

                {colabStatusMsg && (
                  <div
                    data-testid="ai-colab-test-msg"
                    className="text-[11.5px] leading-relaxed text-[var(--text-secondary)] min-w-0 break-words [overflow-wrap:anywhere]"
                  >
                    {colabStatusMsg}
                  </div>
                )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Messages Scroll Area */}
          <div
            ref={scrollRef}
            data-lenis-prevent
            className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden tad-scroll px-4 py-3.5 space-y-4 text-[13px] leading-[1.65]"
          >
            {/* Calm Welcome + Lightweight Starter Chips */}
            <div className="space-y-2.5 min-w-0 max-w-full">
              <p className="text-[12.5px] leading-[1.65] text-[var(--text-secondary)] min-w-0 max-w-full break-words [overflow-wrap:anywhere]">
                {t('aiWelcome')}
              </p>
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
                    className="max-w-full min-w-0 px-3 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-[0.98] text-[11.5px] leading-snug text-left whitespace-normal break-words [overflow-wrap:anywhere] cursor-pointer transition-all duration-150"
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
                    ? 'ml-8 max-w-[calc(100%-32px)] min-w-0 overflow-hidden px-3.5 py-2.5 rounded-[12px] rounded-tr-[4px] bg-[var(--accent-soft)] border border-[var(--accent)]/20 text-[var(--text-primary)] text-[13px]'
                    : 'w-full max-w-full min-w-0 overflow-hidden rounded-[10px] bg-[var(--bg-surface-solid)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
                }
              >
                {msg.role === 'user' ? (
                  <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] min-w-0">
                    {msg.text}
                  </div>
                ) : (
                  <div className="p-3.5 space-y-3 min-w-0 overflow-hidden">
                    {/* Section 1: Direct Reasoning Answer (zero canned warning pills) */}
                    <div data-testid="ai-section-answer" className="space-y-2 min-w-0 overflow-hidden">
                      <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] min-w-0 text-[13px] leading-[1.68] text-[var(--text-primary)]">
                        {msg.text}
                      </div>

                      {msg.reasoning && (
                        <details
                          data-testid="ai-reasoning-details"
                          className="pt-2 border-t border-[var(--border-hairline)] text-[12px] text-[var(--text-secondary)]"
                        >
                          <summary className="cursor-pointer font-medium text-[11.5px] hover:text-[var(--text-primary)] select-none">
                            {t('aiReasoningSummary')}
                          </summary>
                          <div className="mt-1.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                            {msg.reasoning}
                          </div>
                        </details>
                      )}

                      {msg.loggedUnmapped && (
                        <div
                          data-testid="ai-unmapped-badge"
                          className="text-[11px] text-[var(--text-muted)] pt-0.5 break-words [overflow-wrap:anywhere]"
                        >
                          {t('aiUnmappedLogged')}
                        </div>
                      )}
                    </div>

                    {/* Section 2: Clean Inline Sources */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div
                        data-testid="ai-section-sources"
                        className="pt-2.5 border-t border-[var(--border-hairline)] space-y-1.5 min-w-0 overflow-hidden"
                      >
                        <div className="text-[10.5px] font-medium text-[var(--text-muted)] flex items-center gap-1.5 min-w-0">
                          <BookOpen className="w-3 h-3 shrink-0" />
                          <span className="truncate">{t('aiSourcesHeading')}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 min-w-0 max-w-full">
                          {msg.sources.map((src) =>
                            src.kind === 'web' && src.href ? (
                              <a
                                key={src.id}
                                href={src.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid="ai-source-link"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[var(--bg-elevated)] hover:text-[var(--accent)] text-[var(--text-secondary)] text-[11px] leading-snug max-w-full min-w-0 overflow-hidden transition-colors"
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
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] text-[var(--text-secondary)] text-[11px] leading-snug max-w-full min-w-0 overflow-hidden cursor-pointer transition-colors"
                              >
                                <span className="truncate min-w-0">{src.title}</span>
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {/* Section 3: One-Click Apply Actions */}
                    {msg.actions && msg.actions.length > 0 && (
                      <div
                        data-testid="ai-section-actions"
                        className="pt-2.5 border-t border-[var(--border-hairline)] space-y-1.5 min-w-0 overflow-hidden"
                      >
                        <div className="text-[10.5px] font-medium text-[var(--text-muted)] truncate">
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
                                className="w-full max-w-full min-w-0 overflow-hidden px-3 py-2 rounded-[8px] bg-[var(--accent-soft)] hover:bg-[var(--accent)]/20 text-[var(--accent)] text-[12px] font-medium flex items-center justify-between gap-2 text-left cursor-pointer transition-colors duration-150"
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
                                className="w-full max-w-full min-w-0 overflow-hidden px-3 py-2 rounded-[8px] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] border border-[var(--border-hairline)] text-[var(--text-primary)] text-[12px] font-medium flex items-center justify-between gap-2 text-left cursor-pointer transition-colors duration-150"
                              >
                                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                                  {act.label}
                                </span>
                                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {thinking && (
              <div className="text-[12px] text-[var(--text-secondary)] px-1 break-words">
                {t('aiThinking')}
              </div>
            )}
          </div>

          {/* Clean Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center gap-2 min-w-0 overflow-hidden"
          >
            <input
              ref={inputRef}
              id="tad-ai-question-input"
              name="question"
              type="text"
              data-testid="tad-ai-input"
              aria-label={t('aiPlaceholder')}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('aiPlaceholder')}
              className="surface-inset flex-1 min-w-0 h-9 px-3 rounded-[8px] text-[12.5px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-brand-orange)]"
            />
            <button
              type="submit"
              data-testid="tad-ai-send"
              disabled={!input.trim() || thinking}
              aria-label={t('aiSendLabel')}
              className="h-9 px-3.5 rounded-[8px] bg-[var(--accent-functional)] hover:bg-[var(--accent-functional-hover)] text-[var(--accent-ink)] active:scale-[0.98] disabled:opacity-35 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-all duration-150"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{t('aiSendLabel')}</span>
            </button>
          </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Minimalist Floating Circular FAB (46px x 46px, clear of dock & mobile sheet) */}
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
        className={`surface-brushed-metal pointer-events-auto group relative w-[46px] h-[46px] rounded-full flex items-center justify-center active:scale-[0.96] cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          open
            ? 'border-[var(--color-brand-orange)] text-[var(--color-brand-orange)]'
            : 'text-[var(--color-text-primary)] hover:border-[var(--color-brand-orange)] hover:text-[var(--color-brand-orange)]'
        }`}
      >
        {open ? <X className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
      </button>
    </div>
  );
}
