// Vercel Serverless Function: POST /api/tad-ask
// Reads generative AI API keys strictly from server environment variables (NEVER hardcoded in frontend).
// Supports Gemini (with Google Search grounding) or OpenAI, and always degrades cleanly to deterministic fallback + unmapped_questions log.

interface AskPayload {
  question?: string;
  locale?: 'zh-TW' | 'en';
  activeCode?: string;
  tierHint?: 1 | 2 | 3;
  isUnmapped?: boolean;
  fallbackReply?: string;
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
  '你是台灣 Tesla TAD (原 FSD Supervised) 40 情境 1:1 公制物理研究工作台的專業顧問。請用繁體中文、精簡工程語氣（120–180 字內）回答台灣路測規範、Level 2 輔助駕駛責任邊界、突發異常路況（如天坑、野生動物、落石、極端氣候）的防禦性處置，並明確提醒 TAD 仍屬 Level 2 輔助駕駛、駕駛人須隨時準備接管且負完全責任。嚴禁捏造官方未公布的實測數據。';

const SYSTEM_PROMPT_EN =
  'You are an engineering advisor for the Taiwan Tesla TAD (formerly FSD Supervised) 40-Scenario 1:1 Metric Physics Workbench. Reply concisely in English (90–140 words) on Taiwan road-testing practices, Level 2 supervised driving boundaries, and defensive handling of rare edge cases (potholes/sinkholes, wildlife dart-outs, rockfall, extreme weather). Explicitly note TAD remains Level 2 requiring full driver supervision and takeover readiness. Never fabricate official telemetry.';

async function queryGemini(
  apiKey: string,
  question: string,
  locale: 'zh-TW' | 'en',
  activeCode: string
): Promise<{ text: string; sources: Array<{ title: string; href: string }> } | null> {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const systemText = locale === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH;
  const userText =
    locale === 'en'
      ? `Active simulator scenario: ${activeCode}. User question: ${question}`
      : `目前模擬器情境：${activeCode}。使用者提問：${question}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemText }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.35, maxOutputTokens: 420 },
    }),
  });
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

  const sources: Array<{ title: string; href: string }> = [];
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
  activeCode: string
): Promise<string | null> {
  const systemText = locale === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH;
  const userText =
    locale === 'en'
      ? `Active simulator scenario: ${activeCode}. User question: ${question}`
      : `目前模擬器情境：${activeCode}。使用者提問：${question}`;

  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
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
  });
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

  const question = String(body.question || '').trim().slice(0, 400);
  const locale: 'zh-TW' | 'en' = body.locale === 'en' ? 'en' : 'zh-TW';
  const activeCode = String(body.activeCode || 'S01').slice(0, 8);
  const isUnmapped = Boolean(body.isUnmapped || body.tierHint === 3);

  if (!question) {
    res.status(400).json({ ok: false, error: 'Question is required' });
    return;
  }

  // Record unmapped/novel scenarios to server structured log for future 40+ scenario backlog expansion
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

  let aiAnswer: string | null = null;
  let webSources: Array<{ title: string; href: string }> = [];
  let provider = 'deterministic-fallback';

  try {
    const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const gatewayKey = process.env.AI_GATEWAY_API_KEY;
    const openaiKey = process.env.OPENAI_API_KEY;

    if (geminiKey) {
      const gemRes = await queryGemini(geminiKey, question, locale, activeCode);
      if (gemRes) {
        aiAnswer = gemRes.text;
        webSources = gemRes.sources;
        provider = 'gemini-search';
      }
    } else if (gatewayKey) {
      aiAnswer = await queryOpenAiCompatible(
        gatewayKey,
        process.env.AI_GATEWAY_BASE_URL || 'https://ai-gateway.vercel.sh/v1',
        process.env.AI_GATEWAY_MODEL || 'google/gemini-2.5-flash',
        question,
        locale,
        activeCode
      );
      if (aiAnswer) provider = 'vercel-ai-gateway';
    } else if (openaiKey) {
      aiAnswer = await queryOpenAiCompatible(
        openaiKey,
        process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
        process.env.OPENAI_MODEL || 'gpt-4o-mini',
        question,
        locale,
        activeCode
      );
      if (aiAnswer) provider = 'openai';
    }
  } catch (err) {
    console.warn('[TAD_ASK_PROVIDER_ERROR]', err instanceof Error ? err.message : String(err));
  }

  res.status(200).json({
    ok: true,
    tier: body.tierHint ?? 3,
    provider,
    answer: aiAnswer || body.fallbackReply || '',
    sources: webSources,
    loggedUnmapped: Boolean(unmappedRecord),
    unmappedRecord,
  });
}
