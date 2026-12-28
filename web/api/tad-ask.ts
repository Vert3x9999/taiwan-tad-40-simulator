// Vercel Serverless Function: POST /api/tad-ask
// Verifiable Dual-Track AI Bridge with Context Forwarding, Web Search Grounding,
// Google Colab GPU Proxy, and Observable Auto-Fallback (NEVER swallows errors silently):
//   1) Colab GPU ({endpoint}/ask, strict https://, configurable timeout, schema-checked) -> mode: "colab_gpu"
//   2) Standard Web-Grounded LLM API (SEARCH_API_KEY / Gemini google_search / AI Gateway / OpenAI) -> mode: "standard_api"
//   3) Offline Local Knowledge Base fallback (never HTTP 500, never fabricates external URLs) -> mode: "local_kb"
// All API keys & tokens are read strictly from server environment variables or per-session HTTPS headers/body (NEVER hardcoded).

type ComputeMode = 'colab_gpu' | 'cloud_api' | 'local_kb';

export type FallbackReason =
  | 'timeout'
  | 'invalid_https'
  | 'colab_notebook_url'
  | 'html_response'
  | 'no_colab_endpoint'
  | 'schema_mismatch'
  | 'network_error'
  | `http_${number}`
  | null;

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

interface HistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

interface ActiveContextPayload {
  scenarioId?: string;
  policy?: string;
  cameraMode?: string;
  detectRate?: number;
  misreadRate?: number;
  ehmiOverride?: string;
  overlays?: Record<string, boolean>;
  autoSlowMo?: boolean;
  loopMode?: string;
  weather?: string;
  timeOfDay?: string;
  [key: string]: unknown;
}

interface AskPayload {
  action?: 'ask' | 'health';
  question?: string;
  history?: HistoryTurn[];
  activeContext?: ActiveContextPayload;
  locale?: 'zh-TW' | 'en';
  activeCode?: string;
  tierHint?: 1 | 2 | 3;
  isUnmapped?: boolean;
  fallbackReply?: string;
  colabUrl?: string;
  colabEndpoint?: string;
  colabToken?: string;
  timeoutMs?: number;
  recommendations?: Array<{
    code: string;
    label: string;
    preset?: Record<string, unknown>;
  }>;
}

interface VercelReq {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: AskPayload | string;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
}

const SYSTEM_PROMPT_ZH = `你是台灣 Tesla TAD（原 FSD Supervised）40 情境 1:1 公制物理研究工作台的資深工程顧問。
回答強制規則（務必嚴格遵守）：
1. 【直球結論 → 數值／邏輯推導 → 參考依據 → 僅高度相關才附動作】：禁止只丟制式名詞定義，先直接回答「是／否／怎麼選」，再用具體數字或物理邏輯推導原因（例如 P正確 = 偵測率 × (1 - 誤讀率)、P誤讀 = 偵測率 × 誤讀率；當低偵測率＋高誤讀率時，強制開 eHMI 反而更容易誘發誤判搶道）。
2. 【嚴格防幻覺】：官方基準題庫只有 S01–S40 共 40 題，絕對禁止瞎編 S43、S47 等不存在題號，也禁止編造不存在的外部網址；無聯網時誠實標註來源為內建知識與物理基準。
3. 【全站 UI 與物理基準】：
   - 訊號靈敏度：偵測率（對方看到訊號機率；低＝易沒看到而搶道）、誤讀率（看到卻理解錯誤機率；高＝易誤判禮讓而逼近）、eHMI 覆寫（自動／開／關）。
   - 核心指標與圖層：死鎖率、平均脫困時間、P95 等待時間、最小 TTC、OBB 碰撞邊界、視線盲區、CBF 控制障礙函數。
   - 車輛與道路：2025 Model Y（長 4.79m × 寬 1.92m × 高 1.62m）、市區標準車道 3.25m、國道主線 3.65m、國道 3.00m 路肩位於駕駛最右側外側車道旁。
4. 【2026 台灣特斯拉選購與法規現實】：
   - Model Y 2026 年式：RWD 後驅 189.99 萬（WLTP 517 km / 175 kW）、Long Range AWD 229.99 萬（WLTP 641 km / 250 kW）、Performance 249.99 萬；車身尺寸相同，窄巷會車死鎖壓力一致。
   - Model 3 2026：Long Range RWD 174.99 萬（WLTP 預估 711 km），較適合高頻率國道通勤；Model Y 視野與載物空間較佳。
   - 軟體與法規：台灣已於 2026/06/30 停售 22.2 萬 FSD 買斷（改待推訂閱制）；EAP（約 11.1 萬）含自動變換車道、NoA 自動下交流道、自動停車、智慧召喚（主要價值在國道如 S20，在窄巷／傳統市場／極窄農路 S40 幫不上忙）；台灣所有 AP / EAP / FSD（TAD）皆屬 SAE Level 2 輔助駕駛，駕駛人須全程監控隨時接手，嚴禁放手睡覺。
5. 【禁止亂塞不相關跳轉】：若問題屬純理論或軟體比較（如 EAP vs FSD），不要硬塞無關的事故或窄巷跳轉卡片；僅在高度相關時推薦對應情境（國道交流道→S20、極窄農路→S40、國道事故改道→S34）。`;

const SYSTEM_PROMPT_EN = `You are the senior engineering advisor for the Taiwan Tesla TAD (FSD Supervised) 40-Scenario 1:1 Metric Physics Workbench.
Mandatory rules:
1. Lead with a direct conclusion, then show concrete math/physical reasoning (e.g., P_correct = detect*(1-misread), P_misread = detect*misread; under low detection + high misread, forcing eHMI ON increases misread right-of-way grabs), then verifiable sources, and attach action cards ONLY when directly relevant.
2. Zero hallucination: Only S01–S40 exist. NEVER invent S43/S47 or fake URLs.
3. Full workbench specs: Signal Sensitivity (Detection Rate, Misread Rate, eHMI Override), Deadlock Rate, Mean Recovery, P95 Wait, Min TTC, OBB, Blind Spots, CBF; 2025 Model Y (4.79m L × 1.92m W × 1.62m H), 3.25m urban lanes, 3.65m freeway lanes, 3.00m freeway shoulder strictly on the driver's rightmost edge.
4. 2026 Taiwan Tesla context: Model Y RWD NT$1.8999M (517km WLTP / 175kW), LR AWD NT$2.2999M (641km / 250kW), Performance NT$2.4999M (identical dimensions/alley width pressure); Model 3 LR RWD NT$1.7499M (~711km WLTP, strong freeway commuter). Taiwan discontinued the NT$222k FSD buyout on 2026/06/30 pending subscription; EAP (~NT$111k) adds Auto Lane Change, NoA exit, Autopark, Summon (valuable on freeways like S20, not narrow alleys/markets/S40). All AP/EAP/TAD in Taiwan remain SAE Level 2 supervised driving—hands-off sleeping is forbidden.
5. Never attach unrelated scenario jump cards to general comparison or theory questions.`;

function resolveColabTimeoutMs(reqOverride?: number, isServerDefault = false): number {
  const envRaw = Number.parseInt(process.env.COLAB_TIMEOUT_MS || '', 10);
  const defaultMs = isServerDefault ? 4000 : 18000;
  const base = Number.isFinite(envRaw) ? envRaw : defaultMs;
  const chosen = typeof reqOverride === 'number' && Number.isFinite(reqOverride) ? reqOverride : base;
  return Math.max(2500, Math.min(45000, Math.round(chosen)));
}

function isColabPageUrl(raw?: string): boolean {
  if (!raw) return false;
  return /colab\.research\.google\.com|drive\.google\.com|github\.com/i.test(raw);
}

/**
 * Normalize & validate a public https:// Colab tunnel URL.
 * Automatically strips accidental trailing /health, /ask, /v1, quotes, or whitespace.
 */
function validateHttpsEndpoint(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^['"`\s]+|['"`\s]+$/g, '')
    .replace(/\/(health|ask|v1\/models|v1\/chat\/completions|v1)\/?$/i, '')
    .replace(/\/+$/, '');
  if (!cleaned.startsWith('https://')) return null;
  if (isColabPageUrl(cleaned)) return null;
  try {
    const u = new URL(cleaned);
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      !host.includes('.')
    ) {
      return null;
    }
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

function sanitizeHistory(raw?: HistoryTurn[]): HistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: HistoryTurn[] = [];
  for (const item of raw.slice(-6)) {
    if (!item || typeof item.text !== 'string') continue;
    const text = item.text.trim().slice(0, 600);
    if (!text) continue;
    out.push({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      text,
    });
  }
  return out;
}

function sanitizeActiveContext(raw: ActiveContextPayload | undefined, activeCode: string): ActiveContextPayload {
  if (!raw || typeof raw !== 'object') {
    return { scenarioId: activeCode };
  }
  return {
    scenarioId: typeof raw.scenarioId === 'string' && raw.scenarioId ? raw.scenarioId.slice(0, 8) : activeCode,
    ...(typeof raw.policy === 'string' ? { policy: raw.policy.slice(0, 32) } : {}),
    ...(typeof raw.cameraMode === 'string' ? { cameraMode: raw.cameraMode.slice(0, 16) } : {}),
    ...(typeof raw.detectRate === 'number' && Number.isFinite(raw.detectRate) ? { detectRate: raw.detectRate } : {}),
    ...(typeof raw.misreadRate === 'number' && Number.isFinite(raw.misreadRate) ? { misreadRate: raw.misreadRate } : {}),
    ...(typeof raw.ehmiOverride === 'string' ? { ehmiOverride: raw.ehmiOverride.slice(0, 16) } : {}),
    ...(raw.overlays && typeof raw.overlays === 'object' ? { overlays: raw.overlays } : {}),
    ...(typeof raw.autoSlowMo === 'boolean' ? { autoSlowMo: raw.autoSlowMo } : {}),
    ...(typeof raw.loopMode === 'string' ? { loopMode: raw.loopMode.slice(0, 16) } : {}),
    ...(typeof raw.weather === 'string' ? { weather: raw.weather.slice(0, 32) } : {}),
    ...(typeof raw.timeOfDay === 'string' ? { timeOfDay: raw.timeOfDay.slice(0, 32) } : {}),
  };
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

interface ColabAskResult {
  ok: true;
  reasoning: string;
  answer: string;
  sources: WebSource[];
  suggested_actions: SuggestedAction[];
  model?: string;
  gpu?: string;
  quantization?: string;
  kb_version?: string;
  latency_ms?: number;
  tokens_generated?: number;
}

interface ColabAskFailure {
  ok: false;
  reason: Exclude<FallbackReason, null>;
  detail: string;
}

/**
 * Track 1: Google Colab GPU Tunnel Proxy ({endpoint}/ask)
 * Strict schema check + explicit fallback_reason classification (NEVER swallows errors silently).
 */
async function queryColabGpu(
  endpoint: string,
  token: string | undefined,
  payload: {
    question: string;
    history: HistoryTurn[];
    activeContext: ActiveContextPayload;
    systemPrompt: string;
    locale: 'zh-TW' | 'en';
    activeCode: string;
  },
  timeoutMs: number
): Promise<ColabAskResult | ColabAskFailure> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${endpoint}/ask`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      },
      timeoutMs
    );
  } catch (err) {
    const isAbort = err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
    if (isAbort) {
      return {
        ok: false,
        reason: 'timeout',
        detail: `Colab GPU exceeded ${Math.round(timeoutMs / 1000)}s timeout`,
      };
    }
    return {
      ok: false,
      reason: 'network_error',
      detail: err instanceof Error ? err.message : 'Colab endpoint unreachable',
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      reason: `http_${res.status}`,
      detail: `Colab GPU returned HTTP ${res.status}`,
    };
  }

  let data: Record<string, unknown>;
  try {
    const parsed = (await res.json()) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, reason: 'schema_mismatch', detail: 'Colab response is not a JSON object' };
    }
    data = parsed as Record<string, unknown>;
  } catch {
    return { ok: false, reason: 'schema_mismatch', detail: 'Colab returned non-JSON body' };
  }

  const answer = (
    typeof data.answer === 'string'
      ? data.answer
      : typeof data.text === 'string'
        ? data.text
        : typeof data.response === 'string'
          ? data.response
          : typeof data.content === 'string'
            ? data.content
            : ''
  ).trim();
  if (!answer) {
    return { ok: false, reason: 'schema_mismatch', detail: 'Colab JSON missing non-empty "answer"' };
  }
  if (data.sources !== undefined && !Array.isArray(data.sources)) {
    return { ok: false, reason: 'schema_mismatch', detail: 'Colab JSON "sources" is not an array' };
  }
  if (data.suggested_actions !== undefined && !Array.isArray(data.suggested_actions)) {
    return { ok: false, reason: 'schema_mismatch', detail: 'Colab JSON "suggested_actions" is not an array' };
  }

  const sources: WebSource[] = [];
  for (const s of (data.sources as Array<Record<string, unknown>> | undefined) ?? []) {
    if (!s || typeof s !== 'object') continue;
    const href = typeof s.href === 'string' ? s.href.trim() : '';
    const title = typeof s.title === 'string' ? s.title.trim() : '';
    const scrollTarget = typeof s.scrollTarget === 'string' ? s.scrollTarget.trim() : '';
    if (href && /^https?:\/\//i.test(href)) {
      sources.push({ title: title || href, href, kind: 'web' });
    } else if (title && scrollTarget.startsWith('#')) {
      sources.push({ title, kind: 'internal', scrollTarget });
    }
    if (sources.length >= 4) break;
  }

  const suggested_actions: SuggestedAction[] = [];
  for (const act of (data.suggested_actions as Array<Record<string, unknown>> | undefined) ?? []) {
    if (!act || typeof act !== 'object' || typeof act.label !== 'string' || !act.label.trim()) continue;
    if (act.kind === 'jump' || act.kind === 'ui_action') {
      suggested_actions.push({
        id: typeof act.id === 'string' ? act.id : undefined,
        kind: act.kind,
        label: act.label.trim(),
        preset: act.kind === 'jump' && act.preset && typeof act.preset === 'object' ? (act.preset as Record<string, unknown>) : undefined,
        uiAction: act.kind === 'ui_action' && typeof act.uiAction === 'string' ? act.uiAction : undefined,
      });
      if (suggested_actions.length >= 3) break;
    }
  }

  return {
    ok: true,
    reasoning: typeof data.reasoning === 'string' ? data.reasoning.trim() : '',
    answer,
    sources,
    suggested_actions,
    model: typeof data.model === 'string' ? data.model : undefined,
    gpu: typeof data.gpu === 'string' ? data.gpu : undefined,
    quantization: typeof data.quantization === 'string' ? data.quantization : undefined,
    kb_version: typeof data.kb_version === 'string' ? data.kb_version : undefined,
    latency_ms: typeof data.latency_ms === 'number' ? data.latency_ms : Date.now() - t0,
    tokens_generated: typeof data.tokens_generated === 'number' ? data.tokens_generated : undefined,
  };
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
            sources.push({ title: (item.title || item.link).trim(), href: item.link.trim(), kind: 'web' });
            if (item.snippet) lines.push(`- ${item.title}: ${item.snippet}`);
          }
        }
      }
    } else {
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
            sources.push({ title: (item.title || item.url).trim(), href: item.url.trim(), kind: 'web' });
            if (item.content) lines.push(`- ${item.title}: ${item.content.slice(0, 220)}`);
          }
        }
      }
    }
  } catch {
    // Non-fatal: continue cleanly without fabricating links
  }
  return { snippets: lines.join('\n'), sources };
}

function buildUserContextPrompt(
  locale: 'zh-TW' | 'en',
  activeContext: ActiveContextPayload,
  history: HistoryTurn[],
  question: string,
  extraContext: string
): string {
  const ctxStr = JSON.stringify(activeContext);
  const histStr = history
    .slice(-4)
    .map((h) => `${h.role === 'assistant' ? 'Assistant' : 'User'}: ${h.text}`)
    .join('\n');
  if (locale === 'en') {
    return `Active workbench context: ${ctxStr}\n${histStr ? `Recent conversation:\n${histStr}\n` : ''}${extraContext ? `Web search context:\n${extraContext}\n` : ''}User question: ${question}`;
  }
  return `目前工作台狀態：${ctxStr}\n${histStr ? `近期對話：\n${histStr}\n` : ''}${extraContext ? `聯網檢索參考：\n${extraContext}\n` : ''}使用者提問：${question}`;
}

function getGeminiModelChain(): string[] {
  const candidates = [
    (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim(),
    'gemini-3.5-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
  ].filter(Boolean);
  return Array.from(new Set(candidates));
}

async function queryGemini(
  apiKey: string,
  question: string,
  locale: 'zh-TW' | 'en',
  activeContext: ActiveContextPayload,
  history: HistoryTurn[],
  extraContext: string
): Promise<
  | { ok: true; text: string; model: string; sources: WebSource[] }
  | { ok: false; reason: Exclude<FallbackReason, null>; detail: string }
> {
  const models = getGeminiModelChain();
  const systemText = locale === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH;
  const userText = buildUserContextPrompt(locale, activeContext, history, question, extraContext);
  const enableSearch = process.env.GEMINI_ENABLE_SEARCH === 'true';

  let lastReason: Exclude<FallbackReason, null> = 'network_error';
  let lastDetail = 'Gemini API request failed';

  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const reqBody: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: systemText }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 700 },
    };
    // Free-tier compatible: do NOT force google_search tool unless explicitly opted in
    if (enableSearch) {
      reqBody.tools = [{ google_search: {} }];
    }

    let res: Response;
    try {
      res = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reqBody),
        },
        12000
      );
    } catch (err) {
      const isAbort = err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
      lastReason = isAbort ? 'timeout' : 'network_error';
      lastDetail = `Gemini (${model}) ${isAbort ? 'timed out' : 'network error'}`;
      continue;
    }

    if (!res.ok) {
      lastReason = `http_${res.status}`;
      lastDetail = `Gemini (${model}) returned HTTP ${res.status}`;
      // Retry next fallback model on rate-limit (429), model-not-found (404), or transient 5xx
      if (res.status === 429 || res.status === 404 || res.status >= 500) {
        continue;
      }
      return { ok: false, reason: lastReason, detail: lastDetail };
    }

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
    if (!text) {
      lastReason = 'schema_mismatch';
      lastDetail = `Gemini (${model}) returned empty text`;
      continue;
    }

    const sources: WebSource[] = [];
    const seen = new Set<string>();
    for (const ch of cand?.groundingMetadata?.groundingChunks ?? []) {
      const uri = ch.web?.uri?.trim();
      const title = ch.web?.title?.trim();
      if (uri && /^https?:\/\//i.test(uri) && !seen.has(uri)) {
        seen.add(uri);
        sources.push({ title: title || uri, href: uri, kind: 'web' });
        if (sources.length >= 4) break;
      }
    }
    return { ok: true, text, model, sources };
  }

  return { ok: false, reason: lastReason, detail: lastDetail };
}

async function queryOpenAiCompatible(
  apiKey: string,
  baseUrl: string,
  model: string,
  question: string,
  locale: 'zh-TW' | 'en',
  activeContext: ActiveContextPayload,
  history: HistoryTurn[],
  extraContext: string
): Promise<string | null> {
  const systemText = locale === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH;
  const userText = buildUserContextPrompt(locale, activeContext, history, question, extraContext);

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
        temperature: 0.3,
        max_tokens: 480,
        messages: [
          { role: 'system', content: systemText },
          { role: 'user', content: userText },
        ],
      }),
    },
    10000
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

  const isGetHealth = req.method === 'GET';
  if (req.method !== 'POST' && !isGetHealth) {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  let body: AskPayload = {};
  if (isGetHealth) {
    const qObj = req.query || {};
    let qLocale = Array.isArray(qObj.locale) ? qObj.locale[0] : qObj.locale;
    let qEndpoint = Array.isArray(qObj.colabEndpoint) ? qObj.colabEndpoint[0] : qObj.colabEndpoint;
    if ((!qLocale || !qEndpoint) && req.url) {
      try {
        const sp = new URL(req.url, 'http://localhost').searchParams;
        if (!qLocale) qLocale = sp.get('locale') ?? undefined;
        if (!qEndpoint) qEndpoint = sp.get('colabEndpoint') ?? undefined;
      } catch {
        // ignore malformed URL
      }
    }
    body = {
      action: 'health',
      locale: qLocale === 'en' ? 'en' : 'zh-TW',
      colabEndpoint: qEndpoint,
    };
  } else {
    try {
      body = typeof req.body === 'string' ? (JSON.parse(req.body) as AskPayload) : (req.body || {});
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
      return;
    }
  }

  const locale: 'zh-TW' | 'en' = body.locale === 'en' ? 'en' : 'zh-TW';
  // Priority [1] Frontend user override (colabUrl / colabEndpoint) -> [2] Server default process.env.COLAB_AI_ENDPOINT
  const frontendOverrideUrl = (body.colabUrl || body.colabEndpoint || '').trim();
  const usingFrontendOverride = Boolean(frontendOverrideUrl);
  const rawEndpoint = (usingFrontendOverride ? frontendOverrideUrl : process.env.COLAB_AI_ENDPOINT || '').trim();
  const validColabEndpoint = validateHttpsEndpoint(rawEndpoint);
  const colabToken =
    (usingFrontendOverride && body.colabToken && body.colabToken.trim()
      ? body.colabToken
      : body.colabToken || process.env.COLAB_AI_TOKEN || ''
    ).trim() || undefined;
  const colabTimeoutMs = resolveColabTimeoutMs(body.timeoutMs, !usingFrontendOverride);

  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY);
  const hasCloudApiKey = Boolean(
    hasGeminiKey ||
      process.env.GROQ_API_KEY ||
      process.env.AI_GATEWAY_API_KEY ||
      process.env.OPENAI_API_KEY
  );
  const primaryCloudModel = hasGeminiKey
    ? getGeminiModelChain()[0]
    : process.env.GROQ_KEY || process.env.GROQ_API_KEY
      ? process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
      : 'Cloud LLM';
  const fallbackChannel = hasGeminiKey ? 'gemini_api' : hasCloudApiKey ? 'cloud_api' : 'local_kb';

  // --- Health / Connection Smoke Test Action (GET /api/tad-ask?health=1 or POST action="health") ---
  if (body.action === 'health') {
    if (!rawEndpoint) {
      res.status(200).json({
        ok: true,
        reachable: hasCloudApiKey,
        channel: fallbackChannel,
        mode: (hasCloudApiKey ? 'cloud_api' : 'local_kb') as ComputeMode,
        model: hasCloudApiKey ? primaryCloudModel : 'Built-in KB',
        fallback_reason: (hasCloudApiKey ? null : 'no_colab_endpoint') as FallbackReason,
        message: hasGeminiKey
          ? locale === 'en'
            ? `24/7 Gemini API ready (${primaryCloudModel}).`
            : `24 小時 Gemini API 常駐就緒（${primaryCloudModel}）。`
          : locale === 'en'
            ? 'No Colab URL or Gemini API key configured. Using Built-in KB.'
            : '尚未設定 COLAB_AI_ENDPOINT 或 GEMINI_API_KEY，目前使用內建知識庫。',
      });
      return;
    }
    const fallbackMode: ComputeMode = hasCloudApiKey ? 'cloud_api' : 'local_kb';
    const fallbackModel = hasCloudApiKey ? primaryCloudModel : 'Built-in KB';

    if (!validColabEndpoint) {
      const isNotebook = isColabPageUrl(rawEndpoint);
      const reason: FallbackReason = isNotebook ? 'colab_notebook_url' : 'invalid_https';
      res.status(200).json({
        ok: true,
        reachable: false,
        channel: fallbackChannel,
        mode: fallbackMode,
        model: fallbackModel,
        fallback_reason: reason,
        message: isNotebook
          ? locale === 'en'
            ? 'That is the Colab notebook page URL, not the running server URL. Run all 4 cells in Colab and paste the https://xxxx.trycloudflare.com link printed at the end.'
            : '你貼的是 Colab 筆記本頁面網址，不是伺服器連線網址。請在 Colab 依序跑完 4 個區塊，複製最後印出的 https://xxxx.trycloudflare.com 網址貼進來。'
          : locale === 'en'
            ? 'Please enter a valid public https:// server URL (e.g. https://xxxx.trycloudflare.com).'
            : '請貼上公開的 https:// 伺服器網址（例如 https://xxxx.trycloudflare.com）。',
      });
      return;
    }

    const t0 = Date.now();
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (colabToken) headers.Authorization = `Bearer ${colabToken}`;
      const hRes = await fetchWithTimeout(`${validColabEndpoint}/health`, { method: 'GET', headers }, usingFrontendOverride ? 8000 : 4000);
      const latencyMs = Date.now() - t0;
      const contentType = (hRes.headers.get('content-type') || '').toLowerCase();
      const rawBody = await hRes.text();

      if (!hRes.ok) {
        const reason: FallbackReason = `http_${hRes.status}`;
        res.status(200).json({
          ok: true,
          reachable: false,
          channel: fallbackChannel,
          mode: fallbackMode,
          model: fallbackModel,
          latencyMs,
          fallback_reason: reason,
          message:
            hRes.status === 401 || hRes.status === 403
              ? locale === 'en'
                ? 'Colab server rejected the token (401/403). Check your COLAB_AI_TOKEN and try again.'
                : 'Colab 伺服器驗證密碼未通過，請確認上方填寫的 Token 是否與 Colab Secrets 一致。'
              : locale === 'en'
                ? `Colab server is not ready yet (HTTP ${hRes.status}). Make sure Cell 3 & Cell 4 are running.`
                : `Colab 伺服器暫時連不上（狀態碼 ${hRes.status}），請確認 Cell 3 與 Cell 4 仍在執行中。`,
        });
        return;
      }

      if (contentType.includes('text/html') || rawBody.trim().startsWith('<')) {
        res.status(200).json({
          ok: true,
          reachable: false,
          channel: fallbackChannel,
          mode: fallbackMode,
          model: fallbackModel,
          latencyMs,
          fallback_reason: 'html_response' as FallbackReason,
          message:
            locale === 'en'
              ? 'This URL returned a web page instead of the AI server. Check that you pasted the trycloudflare.com URL from Cell 4.'
              : '這個網址回傳的是普通網頁而不是 AI 伺服器，請確認貼的是 Cell 4 印出的 trycloudflare.com 網址。',
        });
        return;
      }

      let hData: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(rawBody) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          hData = parsed as Record<string, unknown>;
        }
      } catch {
        hData = null;
      }

      if (!hData) {
        res.status(200).json({
          ok: true,
          reachable: false,
          channel: fallbackChannel,
          mode: fallbackMode,
          model: fallbackModel,
          latencyMs,
          fallback_reason: 'schema_mismatch' as FallbackReason,
          message:
            locale === 'en'
              ? 'The server responded, but not in JSON format. Please re-run Cell 3 & Cell 4 in the latest Colab notebook.'
              : '伺服器有回應但不是預期的 JSON 資料，請重新下載並執行最新版 Colab Notebook 的 Cell 3 與 Cell 4。',
        });
        return;
      }

      const isHealthy =
        hData.ok === true ||
        hData.status === 'ok' ||
        typeof hData.model === 'string' ||
        typeof hData.gpu === 'string';

      if (!isHealthy) {
        res.status(200).json({
          ok: true,
          reachable: false,
          channel: fallbackChannel,
          mode: fallbackMode,
          model: fallbackModel,
          latencyMs,
          fallback_reason: 'schema_mismatch' as FallbackReason,
          message:
            locale === 'en'
              ? 'Connected to a server, but it is not the TAD Colab AI API. Please run the latest TAD_AI_Colab_GPU_Server.ipynb.'
              : '連到的不是 TAD Colab AI 伺服器，請確認已執行最新版 TAD_AI_Colab_GPU_Server.ipynb。',
        });
        return;
      }

      const modelName =
        (typeof hData.model === 'string' && hData.model) ||
        (typeof hData.model_name === 'string' && hData.model_name) ||
        'Colab GPU Model';
      const gpuName = typeof hData.gpu === 'string' ? hData.gpu : 'Colab GPU';
      const quantization = typeof hData.quantization === 'string' ? hData.quantization : '4-bit';
      const kbVersion = typeof hData.kb_version === 'string' ? hData.kb_version : 'v3';

      res.status(200).json({
        ok: true,
        reachable: true,
        channel: 'colab_gpu',
        mode: 'colab_gpu' as ComputeMode,
        latencyMs,
        model: modelName,
        gpu: gpuName,
        quantization,
        kb_version: kbVersion,
        fallback_reason: null,
        message:
          locale === 'en'
            ? `Connected! Running ${modelName} on ${gpuName} (${latencyMs}ms).`
            : `已成功連線！目前使用 ${modelName}（${gpuName}，延遲 ${latencyMs}ms）。`,
      });
      return;
    } catch (err) {
      const latencyMs = Date.now() - t0;
      const isAbort = err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
      const reason: FallbackReason = isAbort ? 'timeout' : 'network_error';
      const fallbackActive = hasCloudApiKey && !usingFrontendOverride;
      res.status(200).json({
        ok: true,
        reachable: fallbackActive,
        channel: fallbackChannel,
        mode: fallbackMode,
        model: fallbackModel,
        latencyMs,
        fallback_reason: reason,
        message: hasGeminiKey && !usingFrontendOverride
          ? locale === 'en'
            ? `Colab GPU is offline; automatically switched to 24/7 Gemini API (${primaryCloudModel}).`
            : `Colab 目前離線，已自動切換為 24 小時 Gemini API（${primaryCloudModel}）。`
          : isAbort
            ? locale === 'en'
              ? 'Connection timed out. Colab may still be loading the model or went to sleep.'
              : '連線逾時，Colab 可能還在載入模型或已休眠。'
            : locale === 'en'
              ? 'Could not reach that server URL. Please double-check the trycloudflare.com link from Cell 4.'
              : '無法連上這個網址，請確認 Colab 是否還在執行、以及 trycloudflare.com 網址是否複製完整。',
      });
      return;
    }
  }

  // --- Standard Ask Action with Context Forwarding + Observable 3-Stage Auto-Fallback ---
  const question = String(body.question || '').trim().slice(0, 600);
  const activeCode = String(body.activeContext?.scenarioId || body.activeCode || 'S01').slice(0, 8);
  const history = sanitizeHistory(body.history);
  const activeContext = sanitizeActiveContext(body.activeContext, activeCode);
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
  let aiReasoning = '';
  let webSources: WebSource[] = [];
  let suggestedActions: SuggestedAction[] = [];
  let fallbackReason: FallbackReason = null;
  let fallbackDetail: string | null = null;
  let colabMeta: {
    model?: string;
    gpu?: string;
    quantization?: string;
    kb_version?: string;
    latency_ms?: number;
    tokens_generated?: number;
  } = {};

  // Stage 1 & 2: Colab GPU Auto-Routing ([1] Frontend override -> [2] process.env.COLAB_AI_ENDPOINT)
  const systemPrompt = locale === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH;
  if (rawEndpoint && !validColabEndpoint) {
    fallbackReason = isColabPageUrl(rawEndpoint) ? 'colab_notebook_url' : 'invalid_https';
    fallbackDetail = isColabPageUrl(rawEndpoint)
      ? 'Pasted Google Colab notebook page URL instead of Cell 4 trycloudflare.com tunnel URL'
      : 'Colab endpoint must be a public https:// URL';
  } else if (validColabEndpoint) {
    const colabRes = await queryColabGpu(
      validColabEndpoint,
      colabToken,
      { question, history, activeContext, systemPrompt, locale, activeCode },
      colabTimeoutMs
    );
    if (colabRes.ok) {
      aiAnswer = colabRes.answer;
      aiReasoning = colabRes.reasoning;
      webSources = colabRes.sources;
      suggestedActions = colabRes.suggested_actions;
      mode = 'colab_gpu';
      provider = colabRes.model ? `colab:${colabRes.model}` : 'colab-gpu';
      colabMeta = {
        model: colabRes.model || 'Qwen2.5-14B-Instruct',
        gpu: colabRes.gpu,
        quantization: colabRes.quantization,
        kb_version: colabRes.kb_version,
        latency_ms: colabRes.latency_ms,
        tokens_generated: colabRes.tokens_generated,
      };
    } else {
      fallbackReason = colabRes.reason;
      fallbackDetail = colabRes.detail;
      console.warn('[TAD_COLAB_FALLBACK]', colabRes.reason, colabRes.detail);
    }
  } else {
    fallbackReason = 'no_colab_endpoint';
    fallbackDetail = 'COLAB_AI_ENDPOINT environment variable is not configured';
  }

  // Stage 3: Cloud LLM API Fallback (Gemini w/ Google Search -> Groq -> AI Gateway -> OpenAI)
  let cloudModel = '';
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
      const groqKey = process.env.GROQ_API_KEY;
      const gatewayKey = process.env.AI_GATEWAY_API_KEY;
      const openaiKey = process.env.OPENAI_API_KEY;

      if (geminiKey) {
        const gemRes = await queryGemini(geminiKey, question, locale, activeContext, history, searchContext);
        if (gemRes.ok) {
          aiAnswer = gemRes.text;
          if (gemRes.sources.length > 0) {
            webSources = [...gemRes.sources, ...webSources].slice(0, 4);
          }
          mode = 'cloud_api';
          cloudModel = gemRes.model;
          provider = 'gemini-api';
        } else {
          // Never swallow Gemini failure behind an earlier Colab failure
          fallbackReason = gemRes.reason;
          fallbackDetail = gemRes.detail;
          console.warn('[TAD_GEMINI_FALLBACK]', gemRes.reason, gemRes.detail);
        }
      }
      if (!aiAnswer && groqKey) {
        const groqModel = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
        const groqText = await queryOpenAiCompatible(
          groqKey,
          process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
          groqModel,
          question,
          locale,
          activeContext,
          history,
          searchContext
        );
        if (groqText) {
          aiAnswer = groqText;
          mode = 'cloud_api';
          cloudModel = groqModel;
          provider = 'groq';
        }
      }
      if (!aiAnswer && gatewayKey) {
        const gwModel = process.env.AI_GATEWAY_MODEL || 'google/gemini-2.5-flash';
        const gwText = await queryOpenAiCompatible(
          gatewayKey,
          process.env.AI_GATEWAY_BASE_URL || 'https://ai-gateway.vercel.sh/v1',
          gwModel,
          question,
          locale,
          activeContext,
          history,
          searchContext
        );
        if (gwText) {
          aiAnswer = gwText;
          mode = 'cloud_api';
          cloudModel = gwModel;
          provider = 'vercel-ai-gateway';
        }
      }
      if (!aiAnswer && openaiKey) {
        const oaModel = process.env.OPENAI_MODEL || 'gpt-4o-mini';
        const oaText = await queryOpenAiCompatible(
          openaiKey,
          process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
          oaModel,
          question,
          locale,
          activeContext,
          history,
          searchContext
        );
        if (oaText) {
          aiAnswer = oaText;
          mode = 'cloud_api';
          cloudModel = oaModel;
          provider = 'openai';
        }
      }
    } catch (err) {
      console.warn('[TAD_ASK_PROVIDER_ERROR]', err instanceof Error ? err.message : String(err));
    }
  }

  // Stage 4: Local Knowledge Base Fallback (NEVER HTTP 500, NEVER fake URLs, ALWAYS exposes mode/model/fallback_reason)
  const effectiveFallbackReason: FallbackReason =
    mode === 'colab_gpu'
      ? null
      : mode === 'cloud_api' && fallbackReason === 'no_colab_endpoint'
        ? null
        : fallbackReason;
  res.status(200).json({
    ok: true,
    tier: body.tierHint ?? 3,
    mode,
    provider,
    model: colabMeta.model || cloudModel || 'local-kb',
    reasoning: aiReasoning || undefined,
    answer: aiAnswer || body.fallbackReply || '',
    sources: mode === 'local_kb' ? [] : webSources,
    suggested_actions: mode === 'colab_gpu' ? suggestedActions : [],
    fallback_reason: effectiveFallbackReason,
    fallback_detail: effectiveFallbackReason ? fallbackDetail : null,
    ...colabMeta,
    loggedUnmapped: Boolean(unmappedRecord),
    unmappedRecord,
  });
}
