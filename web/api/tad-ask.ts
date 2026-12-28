// Vercel Serverless Function: POST /api/tad-ask
// Dual-track AI bridge with Web Search Grounding + Google Colab GPU proxy + seamless Auto-Fallback:
//   1) Colab GPU ({endpoint}/ask, strict https://, 8s timeout) -> mode: "colab_gpu"
//   2) Standard Web-Grounded LLM API (SEARCH_API_KEY / Gemini google_search / AI Gateway / OpenAI) -> mode: "standard_api"
//   3) Offline Local Knowledge Base fallback (never HTTP 500, never fabricates external URLs) -> mode: "local_kb"
// All API keys & tokens are read strictly from server environment variables or per-session HTTPS headers/body (NEVER hardcoded).

type ComputeMode = 'colab_gpu' | 'standard_api' | 'local_kb';

interface WebSource {
  title: string;
  href?: string;
  kind?: 'web' | 'internal';
  scrollTarget?: string;
}

interface SuggestedAction {
  id?: string;
  kind: 'jump' | 'ui_action';
  label: string;
  preset?: Record<string, unknown>;
  uiAction?: string;
}

interface AskPayload {
  action?: 'ask' | 'health';
  question?: string;
  locale?: 'zh-TW' | 'en';
  activeCode?: string;
  tierHint?: 1 | 2 | 3;
  isUnmapped?: boolean;
  fallbackReply?: string;
  colabEndpoint?: string;
  colabToken?: string;
  recommendations?: Array<{
    code: string;
    label: string;
    preset?: Record<string, unknown>;
  }>;
}

interface VercelReq {
  method?: string;
  body?: AskPayload | string;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
}

const SYSTEM_PROMPT_ZH =
  '你是台灣 Tesla TAD (原 FSD Supervised) 40 情境 1:1 公制物理研究工作台的全域顧問。回答強制規則：(1) 先給直球結論與機率／物理推理（例：P正確=偵測率×(1-誤讀率)、P誤讀=偵測率×誤讀率；當誤讀率>0.50時強制開eHMI反而更危險）；(2) 100% 精準回答站內名詞（訊號靈敏度含偵測率／誤讀率／eHMI 覆寫、死鎖率、平均脫困時間、P95 等待時間、最小 TTC、OBB、視線盲區、CBF、Model Y 4.79×1.92×1.62m、國道最右側 3.00m 路肩、3.25m 市區車道、S01–S40 全部 40 題與快捷鍵）；(3) 立即糾正任何錯誤數值或不存在題號（僅有 S01–S40，嚴禁編造 S43/S47 或假網址）；(4) 明確提醒台灣 TAD 屬 SAE Level 2 輔助駕駛，駕駛須全程監控隨時接手。';

const SYSTEM_PROMPT_EN =
  'You are the global engineering advisor for the Taiwan Tesla TAD (FSD Supervised) 40-Scenario 1:1 Metric Physics Workbench. Mandatory rules: (1) Lead with a direct conclusion and quantitative/physical reasoning (e.g., P_correct = detect*(1-misread), P_misread = detect*misread; when misread > 0.50 forcing eHMI ON is MORE dangerous); (2) Accurately explain all UI terms (Signal Sensitivity: Detection Rate, Misread Rate, eHMI Override; Deadlock Rate, Mean Recovery, P95 Wait, Min TTC; OBB, Blind Spots, CBF; 2025 Model Y 4.79×1.92×1.62m; rightmost 3.00m freeway shoulder; S01–S40); (3) Immediately correct false numbers or non-existent scenario codes (only S01–S40 exist; NEVER invent S43/S47 or fake URLs); (4) Note TAD is SAE Level 2 supervised driving requiring continuous driver readiness.';

/**
 * Strictly validate that a Colab tunnel endpoint uses https:// and does not point to private/loopback addresses.
 */
function validateHttpsEndpoint(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed.startsWith('https://')) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local')
    ) {
      return null;
    }
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Track 1: Google Colab GPU Tunnel Proxy ({endpoint}/ask, 8s timeout)
 */
async function queryColabGpu(
  endpoint: string,
  token: string | undefined,
  question: string,
  locale: 'zh-TW' | 'en',
  activeCode: string
): Promise<{
  text: string;
  sources: WebSource[];
  suggested_actions: SuggestedAction[];
  gpu?: string;
  model?: string;
} | null> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  const res = await fetchWithTimeout(
    `${endpoint}/ask`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ question, locale, activeCode }),
    },
    8000
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    answer?: string;
    text?: string;
    sources?: Array<{ title?: string; href?: string; kind?: string; scrollTarget?: string }>;
    suggested_actions?: SuggestedAction[];
    gpu?: string;
    model?: string;
  };
  const text = (data.answer || data.text || '').trim();
  if (!text) return null;
  const sources: WebSource[] = [];
  for (const s of data.sources ?? []) {
    if (s.href && /^https?:\/\//i.test(s.href)) {
      sources.push({ title: (s.title || s.href).trim(), href: s.href.trim(), kind: 'web' });
    } else if (s.title && s.scrollTarget && s.scrollTarget.startsWith('#')) {
      sources.push({ title: s.title.trim(), kind: 'internal', scrollTarget: s.scrollTarget });
    }
    if (sources.length >= 4) break;
  }
  const suggested_actions: SuggestedAction[] = [];
  for (const act of data.suggested_actions ?? []) {
    if (!act || typeof act !== 'object' || typeof act.label !== 'string' || !act.label.trim()) continue;
    if (act.kind === 'jump' || act.kind === 'ui_action') {
      suggested_actions.push({
        id: typeof act.id === 'string' ? act.id : undefined,
        kind: act.kind,
        label: act.label.trim(),
        preset: act.kind === 'jump' && act.preset ? act.preset : undefined,
        uiAction: act.kind === 'ui_action' ? act.uiAction : undefined,
      });
      if (suggested_actions.length >= 3) break;
    }
  }
  return { text, sources, suggested_actions, gpu: data.gpu, model: data.model };
}

/**
 * Optional dedicated web search grounding via SEARCH_API_KEY (Tavily or Serper compatible)
 */
async function fetchWebSearchContext(
  searchKey: string,
  question: string
): Promise<{ snippets: string; sources: WebSource[] }> {
  const sources: WebSource[] = [];
  const lines: string[] = [];
  try {
    const provider = (process.env.SEARCH_PROVIDER || 'tavily').toLowerCase();
    if (provider === 'serper') {
      const res = await fetchWithTimeout(
        'https://google.serper.dev/search',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-KEY': searchKey },
          body: JSON.stringify({ q: question, num: 4 }),
        },
        6000
      );
      if (res.ok) {
        const data = (await res.json()) as {
          organic?: Array<{ title?: string; link?: string; snippet?: string }>;
        };
        for (const item of (data.organic ?? []).slice(0, 4)) {
          if (item.link && /^https?:\/\//i.test(item.link)) {
            sources.push({ title: (item.title || item.link).trim(), href: item.link.trim() });
            if (item.snippet) lines.push(`- ${item.title}: ${item.snippet}`);
          }
        }
      }
    } else {
      // Default: Tavily Search API
      const res = await fetchWithTimeout(
        'https://api.tavily.com/search',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: searchKey,
            query: question,
            max_results: 4,
            search_depth: 'basic',
          }),
        },
        6000
      );
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{ title?: string; url?: string; content?: string }>;
        };
        for (const item of (data.results ?? []).slice(0, 4)) {
          if (item.url && /^https?:\/\//i.test(item.url)) {
            sources.push({ title: (item.title || item.url).trim(), href: item.url.trim() });
            if (item.content) lines.push(`- ${item.title}: ${item.content.slice(0, 220)}`);
          }
        }
      }
    }
  } catch {
    // Non-fatal: fall through cleanly without throwing
  }
  return { snippets: lines.join('\n'), sources };
}

async function queryGemini(
  apiKey: string,
  question: string,
  locale: 'zh-TW' | 'en',
  activeCode: string,
  extraContext: string
): Promise<{ text: string; sources: WebSource[] } | null> {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const systemText = locale === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH;
  const userText =
    locale === 'en'
      ? `Active simulator scenario: ${activeCode}.\n${extraContext ? `Web search context:\n${extraContext}\n` : ''}User question: ${question}`
      : `目前模擬器情境：${activeCode}。\n${extraContext ? `聯網檢索參考：\n${extraContext}\n` : ''}使用者提問：${question}`;

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.35, maxOutputTokens: 420 },
      }),
    },
    9000
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      };
    }>;
  };
  const cand = data.candidates?.[0];
  const text = cand?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();
  if (!text) return null;

  const sources: WebSource[] = [];
  const seen = new Set<string>();
  for (const ch of cand?.groundingMetadata?.groundingChunks ?? []) {
    const uri = ch.web?.uri?.trim();
    const title = ch.web?.title?.trim();
    if (uri && /^https?:\/\//i.test(uri) && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title: title || uri, href: uri });
      if (sources.length >= 4) break;
    }
  }
  return { text, sources };
}

async function queryOpenAiCompatible(
  apiKey: string,
  baseUrl: string,
  model: string,
  question: string,
  locale: 'zh-TW' | 'en',
  activeCode: string,
  extraContext: string
): Promise<string | null> {
  const systemText = locale === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH;
  const userText =
    locale === 'en'
      ? `Active simulator scenario: ${activeCode}.\n${extraContext ? `Web search context:\n${extraContext}\n` : ''}User question: ${question}`
      : `目前模擬器情境：${activeCode}。\n${extraContext ? `聯網檢索參考：\n${extraContext}\n` : ''}使用者提問：${question}`;

  const res = await fetchWithTimeout(
    `${baseUrl.replace(/\/$/, '')}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.35,
        max_tokens: 420,
        messages: [
          { role: 'system', content: systemText },
          { role: 'user', content: userText },
        ],
      }),
    },
    9000
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() || null;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  let body: AskPayload = {};
  try {
    body = typeof req.body === 'string' ? (JSON.parse(req.body) as AskPayload) : (req.body || {});
  } catch {
    res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
    return;
  }

  const locale: 'zh-TW' | 'en' = body.locale === 'en' ? 'en' : 'zh-TW';
  const rawEndpoint = (body.colabEndpoint || process.env.COLAB_AI_ENDPOINT || '').trim();
  const validColabEndpoint = validateHttpsEndpoint(rawEndpoint);
  const colabToken = (body.colabToken || process.env.COLAB_AI_TOKEN || '').trim() || undefined;

  // --- Health / Connection Test Action ---
  if (body.action === 'health') {
    if (!rawEndpoint) {
      res.status(200).json({
        ok: true,
        reachable: false,
        mode: 'local_kb' as ComputeMode,
        message:
          locale === 'en'
            ? 'No Colab endpoint configured. Using local knowledge base / standard fallback.'
            : '尚未設定 Colab 網址，維持離線知識庫／標準模式。',
      });
      return;
    }
    if (!validColabEndpoint) {
      res.status(200).json({
        ok: true,
        reachable: false,
        mode: 'local_kb' as ComputeMode,
        message:
          locale === 'en'
            ? 'Invalid endpoint: must be a public https:// URL. Degraded safely to Offline KB.'
            : '網址格式無效：僅允許公開 https:// 網址，已安全降級回離線知識庫。',
      });
      return;
    }

    const t0 = Date.now();
    try {
      const headers: Record<string, string> = {};
      if (colabToken) headers.Authorization = `Bearer ${colabToken}`;
      const hRes = await fetchWithTimeout(`${validColabEndpoint}/health`, { method: 'GET', headers }, 5000);
      const latencyMs = Date.now() - t0;
      if (hRes.ok) {
        const hData = (await hRes.json().catch(() => ({}))) as { gpu?: string; model?: string };
        res.status(200).json({
          ok: true,
          reachable: true,
          mode: 'colab_gpu' as ComputeMode,
          latencyMs,
          gpu: hData.gpu || 'Colab GPU',
          model: hData.model || 'Open-Source LLM',
          message:
            locale === 'en'
              ? `Connected to Colab GPU (${hData.gpu || 'GPU'}, ${latencyMs}ms).`
              : `已連線至 Colab GPU（${hData.gpu || 'GPU'}，${latencyMs}ms）。`,
        });
        return;
      }
      res.status(200).json({
        ok: true,
        reachable: false,
        mode: 'local_kb' as ComputeMode,
        latencyMs,
        message:
          locale === 'en'
            ? `Colab endpoint returned HTTP ${hRes.status}. Degraded cleanly to Offline KB.`
            : `Colab 端點回傳 HTTP ${hRes.status}，已自動降級回離線知識庫。`,
      });
      return;
    } catch {
      const latencyMs = Date.now() - t0;
      res.status(200).json({
        ok: true,
        reachable: false,
        mode: 'local_kb' as ComputeMode,
        latencyMs,
        message:
          locale === 'en'
            ? 'Colab GPU connection timed out or unreachable. Auto-fallback to Offline KB active.'
            : 'Colab GPU 連線逾時或休眠，已自動降級回本機離線知識庫。',
      });
      return;
    }
  }

  // --- Standard Ask Action with 3-Stage Auto-Fallback ---
  const question = String(body.question || '').trim().slice(0, 400);
  const activeCode = String(body.activeCode || 'S01').slice(0, 8);
  const isUnmapped = Boolean(body.isUnmapped || body.tierHint === 3);

  if (!question) {
    res.status(400).json({ ok: false, error: 'Question is required' });
    return;
  }

  const unmappedRecord = isUnmapped
    ? {
        ts: new Date().toISOString(),
        question,
        locale,
        activeCode,
        status: 'queued_for_expansion',
      }
    : null;
  if (unmappedRecord) {
    console.info('[TAD_UNMAPPED_QUESTIONS]', JSON.stringify(unmappedRecord));
  }

  let mode: ComputeMode = 'local_kb';
  let provider = 'local-kb-fallback';
  let aiAnswer: string | null = null;
  let webSources: WebSource[] = [];
  let suggestedActions: SuggestedAction[] = [];
  let fallbackNotice: string | null = null;

  // Stage 1: Colab GPU Dual-Track Proxy (8s timeout)
  if (validColabEndpoint) {
    try {
      const colabRes = await queryColabGpu(validColabEndpoint, colabToken, question, locale, activeCode);
      if (colabRes) {
        aiAnswer = colabRes.text;
        webSources = colabRes.sources;
        suggestedActions = colabRes.suggested_actions;
        mode = 'colab_gpu';
        provider = colabRes.gpu ? `colab:${colabRes.gpu}` : 'colab-gpu';
      } else {
        fallbackNotice =
          locale === 'en'
            ? 'Colab GPU unavailable; auto-fallback engaged.'
            : 'Colab GPU 未回應，已自動降級。';
      }
    } catch {
      fallbackNotice =
        locale === 'en'
          ? 'Colab GPU timed out (>8s); auto-fallback engaged.'
          : 'Colab GPU 逾時（>8s），已自動降級。';
    }
  }

  // Stage 2: Standard Web-Grounded LLM API (SEARCH_API_KEY + Gemini / AI Gateway / OpenAI)
  if (!aiAnswer) {
    try {
      const searchKey = process.env.SEARCH_API_KEY;
      let searchContext = '';
      if (searchKey) {
        const sr = await fetchWebSearchContext(searchKey, question);
        searchContext = sr.snippets;
        webSources = sr.sources;
      }

      const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
      const gatewayKey = process.env.AI_GATEWAY_API_KEY;
      const openaiKey = process.env.OPENAI_API_KEY;

      if (geminiKey) {
        const gemRes = await queryGemini(geminiKey, question, locale, activeCode, searchContext);
        if (gemRes) {
          aiAnswer = gemRes.text;
          if (gemRes.sources.length > 0) {
            webSources = [...gemRes.sources, ...webSources].slice(0, 4);
          }
          mode = 'standard_api';
          provider = 'gemini-search';
        }
      } else if (gatewayKey) {
        const gwText = await queryOpenAiCompatible(
          gatewayKey,
          process.env.AI_GATEWAY_BASE_URL || 'https://ai-gateway.vercel.sh/v1',
          process.env.AI_GATEWAY_MODEL || 'google/gemini-2.5-flash',
          question,
          locale,
          activeCode,
          searchContext
        );
        if (gwText) {
          aiAnswer = gwText;
          mode = 'standard_api';
          provider = 'vercel-ai-gateway';
        }
      } else if (openaiKey) {
        const oaText = await queryOpenAiCompatible(
          openaiKey,
          process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
          process.env.OPENAI_MODEL || 'gpt-4o-mini',
          question,
          locale,
          activeCode,
          searchContext
        );
        if (oaText) {
          aiAnswer = oaText;
          mode = 'standard_api';
          provider = 'openai';
        }
      }
    } catch (err) {
      console.warn('[TAD_ASK_PROVIDER_ERROR]', err instanceof Error ? err.message : String(err));
    }
  }

  // Stage 3: Seamless Offline Local KB Fallback (NEVER HTTP 500, NEVER fake URLs)
  res.status(200).json({
    ok: true,
    tier: body.tierHint ?? 3,
    mode,
    provider,
    answer: aiAnswer || body.fallbackReply || '',
    sources: mode === 'local_kb' ? [] : webSources,
    suggested_actions: mode === 'colab_gpu' ? suggestedActions : [],
    fallbackNotice,
    loggedUnmapped: Boolean(unmappedRecord),
    unmappedRecord,
  });
}
