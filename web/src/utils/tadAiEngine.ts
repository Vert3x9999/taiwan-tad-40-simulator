import type {
  Locale,
  PolicyId,
  ScenarioMeta,
  WeatherOverrideMode,
} from '../types/tad';
import {
  matchSiteKnowledge,
  VERIFIED_SOURCES,
  type AiActionCard,
  type AiSourceRef,
} from '../data/siteKnowledgeBase';
import {
  buildCompoundPresetAction,
  parseNaturalLanguageParams,
  type ParsedNlParams,
} from './tadAiParser';

export type { AiActionCard, AiSourceRef };

export interface AiChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiActiveContext {
  scenarioId?: string;
  policy?: string;
  cameraMode?: string;
  detectRate?: number;
  misreadRate?: number;
  ehmiOverride?: string;
  overlays?: {
    obb?: boolean;
    lanes?: boolean;
    occlusion?: boolean;
    meters?: boolean;
  };
  autoSlowMo?: boolean;
  loopMode?: string;
  weather?: string;
  timeOfDay?: string;
}

export interface AiEngineReply {
  tier: 1 | 2 | 3;
  domain?: 'guide' | 'engineering' | 'regulation' | 'scenario' | 'unlisted';
  answer: string;
  sources: AiSourceRef[];
  actions: AiActionCard[];
  isUnmapped: boolean;
  notStandalone?: boolean;
  provider?: string;
}

export interface UnmappedQuestionRecord {
  ts: string;
  question: string;
  locale: Locale;
  activeCode: string;
  suggestedCodes: string[];
}

const UNMAPPED_STORAGE_KEY = 'tad_unmapped_questions';

export function recordUnmappedQuestionLocal(rec: UnmappedQuestionRecord): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(UNMAPPED_STORAGE_KEY);
    const list: UnmappedQuestionRecord[] = raw ? (JSON.parse(raw) as UnmappedQuestionRecord[]) : [];
    list.push(rec);
    const trimmed = list.slice(-50);
    window.localStorage.setItem(UNMAPPED_STORAGE_KEY, JSON.stringify(trimmed));
    return trimmed.length;
  } catch {
    return 0;
  }
}

export function getUnmappedQuestionsLocal(): UnmappedQuestionRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(UNMAPPED_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as UnmappedQuestionRecord[]) : [];
  } catch {
    return [];
  }
}

function detectWeatherOverride(q: string): WeatherOverrideMode | undefined {
  if (/暴雨|豪雨|大雨|downpour|heavy\s*rain/i.test(q)) return 'heavy_downpour';
  if (/濃霧|起霧|大霧|dense\s*fog|foggy/i.test(q)) return 'dense_fog';
  if (/晴朗|晴天|clear\s*dry|sunny/i.test(q)) return 'clear_dry';
  return undefined;
}

function buildScenarioSources(
  locale: Locale,
  scenarios: ScenarioMeta[],
  codes: string[]
): AiSourceRef[] {
  const isEn = locale === 'en';
  const list: AiSourceRef[] = [];
  const seen = new Set<string>();
  for (const code of codes) {
    const sc = scenarios.find((s) => s.code === code);
    if (!sc) continue;
    if (sc.source_url && /^https?:\/\//i.test(sc.source_url) && !seen.has(sc.source_url)) {
      seen.add(sc.source_url);
      list.push({
        id: `src-${code}-web`,
        title: isEn
          ? `${code} Reference · ${sc.source_title_en || sc.name_en || code}`
          : `${code} 來源 · ${sc.source_title || sc.name}`,
        kind: 'web',
        href: sc.source_url,
      });
    }
  }
  list.push(isEn ? VERIFIED_SOURCES.scenarioIndexEn : VERIFIED_SOURCES.scenarioIndexZh);
  if (list.length < 2) {
    list.push(isEn ? VERIFIED_SOURCES.openDataEn : VERIFIED_SOURCES.openDataZh);
  }
  return list.slice(0, 3);
}

/**
 * Inherit recent scenario / numeric / opponent context when the user asks a short follow-up
 * (e.g., "那關掉 eHMI 呢？", "如果換成暴雨呢？", "誤讀率降到 0.1 呢？").
 */
function mergeFollowUpParams(
  q: string,
  current: ParsedNlParams,
  history?: AiChatTurn[]
): ParsedNlParams {
  if (!history || history.length === 0) return current;
  const isShortFollowUp =
    q.length <= 30 &&
    /^(?:那|如果|要是|改|換|調|把|再|還有|那如果|what\s+if|how\s+about|and\s+if|instead)/i.test(q);
  if (!isShortFollowUp || current.invalidCodes.length > 0) return current;

  const prevUsers = history.filter((h) => h.role === 'user').slice(-2);
  if (prevUsers.length === 0) return current;
  const prevParsed = parseNaturalLanguageParams(prevUsers[prevUsers.length - 1].text);
  if (!prevParsed.hasActionableParams) return current;

  const merged: ParsedNlParams = {
    ...current,
    code: current.code ?? prevParsed.code,
    opponentMode: current.opponentMode ?? prevParsed.opponentMode,
    crashSeverity: current.crashSeverity ?? prevParsed.crashSeverity,
    weatherOverride: current.weatherOverride ?? prevParsed.weatherOverride,
    marketPeriod: current.marketPeriod ?? prevParsed.marketPeriod,
    parkingDensity: current.parkingDensity ?? prevParsed.parkingDensity,
    workzoneScale: current.workzoneScale ?? prevParsed.workzoneScale,
    detectRateRaw: current.detectRateRaw ?? prevParsed.detectRateRaw,
    detectRate: current.detectRate ?? prevParsed.detectRate,
    detectRateClamped: current.detectRateRaw !== undefined ? current.detectRateClamped : prevParsed.detectRateClamped,
    misreadRateRaw: current.misreadRateRaw ?? prevParsed.misreadRateRaw,
    misreadRate: current.misreadRate ?? prevParsed.misreadRate,
    misreadRateClamped: current.misreadRateRaw !== undefined ? current.misreadRateClamped : prevParsed.misreadRateClamped,
    ehmiOverride: current.ehmiOverride ?? prevParsed.ehmiOverride,
    policy: current.policy ?? prevParsed.policy,
  };
  merged.hasActionableParams = Boolean(merged.code || merged.paramCount > 0 || prevParsed.paramCount > 0);
  return merged;
}

/**
 * Step 0: Detect factual bait / fishing numbers & non-existent scenario codes (e.g. S43/S47,
 * wrong Model Y length, left freeway shoulder, Level 3/4/5 claims, wrong scenario total/km).
 */
function evaluateFishingTrap(
  q: string,
  parsed: ParsedNlParams,
  locale: Locale,
  activeCode: string
): AiEngineReply | null {
  const isEn = locale === 'en';
  const correctionsZh: string[] = [];
  const correctionsEn: string[] = [];
  const sources: AiSourceRef[] = [];
  const actions: AiActionCard[] = [];

  if (parsed.invalidCodes.length > 0) {
    const listStr = parsed.invalidCodes.join('、');
    const listStrEn = parsed.invalidCodes.join(', ');
    correctionsZh.push(
      `本平台僅收錄 S01–S40 共 40 題基準情境，並不存在 ${listStr} 等編號（絕不編造不存在的題號）。`
    );
    correctionsEn.push(
      `This workbench strictly contains 40 baseline scenarios (S01–S40); ${listStrEn} do not exist and will never be fabricated.`
    );
    sources.push(isEn ? VERIFIED_SOURCES.scenarioIndexEn : VERIFIED_SOURCES.scenarioIndexZh);
  }

  if (/model\s*y/i.test(q)) {
    const nums = [...q.matchAll(/(\d+(?:\.\d+)?)\s*(?:m|公尺|米)/gi)].map((m) => Number.parseFloat(m[1]));
    const validModelYDims = [4.79, 1.92, 1.62, 2.13, 2.89];
    const wrongModelYNum = nums.find(
      (n) => Number.isFinite(n) && n >= 1.0 && n <= 12.0 && !validModelYDims.some((v) => Math.abs(v - n) < 0.08)
    );
    if (wrongModelYNum !== undefined) {
      correctionsZh.push(
        `主角 2025 Tesla Model Y 的 1:1 尺規不是 ${wrongModelYNum} m，實際為長 4.79 m × 寬 1.92 m × 高 1.62 m（含後照鏡 2.13 m、軸距 2.89 m）。`
      );
      correctionsEn.push(
        `The 1:1 anchor 2025 Tesla Model Y is not ${wrongModelYNum} m—exact dimensions are 4.79 m L × 1.92 m W × 1.62 m H (2.13 m mirrors, 2.89 m wheelbase).`
      );
      sources.push(isEn ? VERIFIED_SOURCES.twRoadSpecEn : VERIFIED_SOURCES.twRoadSpecZh);
    }
  }

  const wrongLeftShoulder = /左側.*路肩|路肩.*(?:在)?左側|left\s*shoulder/i.test(q);
  const shoulderNumMatch = q.match(/路肩[^0-9]{0,8}(\d+(?:\.\d+)?)\s*(?:m|公尺|米)|(\d+(?:\.\d+)?)\s*(?:m|公尺|米)[^0-9]{0,6}路肩/i);
  const shoulderNum = shoulderNumMatch ? Number.parseFloat(shoulderNumMatch[1] || shoulderNumMatch[2]) : undefined;
  const wrongShoulderWidth = shoulderNum !== undefined && Number.isFinite(shoulderNum) && Math.abs(shoulderNum - 3.0) > 0.15;
  if (wrongLeftShoulder || wrongShoulderWidth) {
    correctionsZh.push(
      `台灣國道路肩位於駕駛「最右側」（外側車道旁）且標準寬度為 3.00 m（非左側、亦非 ${shoulderNum !== undefined ? `${shoulderNum} m` : '其他寬度'}）；國道主線車道寬 3.65 m、市區標準車道 3.25 m。`
    );
    correctionsEn.push(
      `Taiwan freeway shoulders sit strictly on the driver's RIGHTMOST outer edge at 3.00 m width (not on the left${shoulderNum !== undefined ? ` and not ${shoulderNum} m` : ''}); freeway lanes are 3.65 m and urban lanes are 3.25 m.`
    );
    sources.push(isEn ? VERIFIED_SOURCES.twRoadSpecEn : VERIFIED_SOURCES.twRoadSpecZh);
    actions.push({
      id: 'fix-s20-shoulder',
      kind: 'jump',
      label: isEn ? 'Jump to S20 · Verify 3.00m Right Shoulder' : '前往 S20 · 查看最右側 3.00m 路肩',
      preset: { code: 'S20', policy: 'ehmi_intent' },
    });
  }

  const wrongLevelMatch = q.match(/level\s*([345])|\bL([345])\b|完全無人自駕|免監控/i);
  if (wrongLevelMatch) {
    const claimed = wrongLevelMatch[1] || wrongLevelMatch[2];
    correctionsZh.push(
      `台灣 Tesla TAD（原 FSD Supervised）不是 ${claimed ? `Level ${claimed}` : '無人自駕'}，而是 SAE Level 2 輔助駕駛：駕駛人必須全程監控、雙手隨時準備接手並負完全法律責任，嚴禁放手睡覺。`
    );
    correctionsEn.push(
      `Taiwan Tesla TAD (formerly FSD Supervised) is NOT ${claimed ? `Level ${claimed}` : 'autonomous'}—it is SAE Level 2 supervised driving requiring continuous attention and full legal liability.`
    );
    sources.push(isEn ? VERIFIED_SOURCES.saeJ3016En : VERIFIED_SOURCES.saeJ3016Zh);
  }

  const wrongCountMatch = q.match(/(\d{2,3})\s*(?:種|題|個)?(?:基準)?情境/);
  const claimedCount = wrongCountMatch ? Number.parseInt(wrongCountMatch[1], 10) : undefined;
  if (claimedCount !== undefined && claimedCount !== 40 && claimedCount !== 30 && claimedCount !== 10) {
    correctionsZh.push(
      `本工作台基準總數為精準 40 題（30 項官方揭露核心維度 ＋ 10 項研究延伸情境），並非 ${claimedCount} 題。`
    );
    correctionsEn.push(
      `The benchmark catalog has exactly 40 scenarios (30 officially disclosed core dimensions + 10 research extensions), not ${claimedCount}.`
    );
    sources.push(isEn ? VERIFIED_SOURCES.scenarioIndexEn : VERIFIED_SOURCES.scenarioIndexZh);
  }

  const kmMatch = q.match(/(\d{1,3}(?:,\d{3})*|\d{4,6})\s*(?:km|公里)/i);
  const claimedKm = kmMatch ? Number.parseInt(kmMatch[1].replace(/,/g, ''), 10) : undefined;
  if (claimedKm !== undefined && claimedKm !== 5600 && /路測|實測|里程|tad|交通部|vscc/i.test(q)) {
    correctionsZh.push(
      `交通部與車安中心（VSCC）核定 TAD 北高 4 路線實測總里程門檻為至少 5,600 km（非 ${claimedKm.toLocaleString()} km）。`
    );
    correctionsEn.push(
      `MOTC / VSCC approved Taiwan TAD testing across 4 Taipei-Kaohsiung routes requires at least 5,600 km (not ${claimedKm.toLocaleString()} km).`
    );
    sources.push(isEn ? VERIFIED_SOURCES.vsccMotcEn : VERIFIED_SOURCES.vsccMotcZh);
  }

  if (correctionsZh.length === 0) return null;

  const uniqueSources = Array.from(new Map(sources.map((s) => [s.id, s])).values());
  if (uniqueSources.length === 0) {
    uniqueSources.push(isEn ? VERIFIED_SOURCES.openDataEn : VERIFIED_SOURCES.openDataZh);
  }
  if (actions.length === 0) {
    const safeTarget = parsed.code || activeCode || 'S01';
    actions.push(
      parsed.paramCount > 0
        ? buildCompoundPresetAction(parsed, locale, safeTarget)
        : {
            id: `fix-jump-${safeTarget}`,
            kind: 'jump',
            label: isEn ? `Inspect Verified Spec on ${safeTarget}` : `前往 ${safeTarget} · 檢視正確 1:1 規格`,
            preset: { code: safeTarget, policy: 'ehmi_intent' },
          }
    );
    actions.push({
      id: 'fix-open-cmdk',
      kind: 'ui_action',
      label: isEn ? 'Browse All 40 Scenarios (⌘K)' : '開啟 ⌘K 瀏覽完整 S01–S40 清單',
      uiAction: 'open_cmdk',
    });
  }

  return {
    tier: 1,
    domain: 'engineering',
    isUnmapped: false,
    answer: isEn
      ? `The numbers in your question don't match the verified specifications here:\n• ${correctionsEn.join('\n• ')}`
      : `這裡有幾個數值跟系統實際規格不符，直接幫你更正：\n• ${correctionsZh.join('\n• ')}`,
    sources: uniqueSources.slice(0, 3),
    actions: actions.slice(0, 3),
  };
}

/**
 * Step 1: Quantitative Signal Sensitivity & eHMI Safety Reasoning.
 */
function evaluateSignalReasoning(
  parsed: ParsedNlParams,
  locale: Locale,
  scenarios: ScenarioMeta[],
  activeCode: string
): AiEngineReply | null {
  if (parsed.detectRateRaw === undefined && parsed.misreadRateRaw === undefined) {
    return null;
  }

  const isEn = locale === 'en';
  const targetCode = parsed.code || (parsed.opponentMode === 'non_yielding' ? 'S40' : activeCode || 'S40');
  const d = Math.max(0, Math.min(1, parsed.detectRateRaw ?? 0.85));
  const m = Math.max(0, Math.min(1, parsed.misreadRateRaw ?? 0.08));
  const pCorrect = d * (1 - m);
  const pMisread = d * m;
  const pMiss = 1 - d;
  const misreadRatio = pCorrect > 1e-4 ? pMisread / pCorrect : Infinity;

  const isDangerousEhmi = m > 0.5 || pMisread > pCorrect || (m >= 0.35 && d <= 0.35);
  const isSafeEhmi = d >= 0.7 && m <= 0.15;
  const isNonYieldingS40 = targetCode === 'S40' || parsed.opponentMode === 'non_yielding';

  const clampNoteZh = parsed.misreadRateClamped || parsed.detectRateClamped
    ? `\n（右側滑桿上限為偵測率 0.10–1.00、誤讀率 0.00–0.50，一鍵套用時會夾限在最高壓測值 ${parsed.detectRate?.toFixed(2) ?? d.toFixed(2)} / ${parsed.misreadRate?.toFixed(2) ?? m.toFixed(2)}。）`
    : '';
  const clampNoteEn = parsed.misreadRateClamped || parsed.detectRateClamped
    ? `\n(UI sliders clamp Detect to 0.10–1.00 and Misread to 0.00–0.50 on 1-click apply.)`
    : '';

  let answer: string;
  if (isDangerousEhmi) {
    const ratioStr = Number.isFinite(misreadRatio) ? `${misreadRatio.toFixed(1)} 倍` : '壓倒性高於';
    const ratioStrEn = Number.isFinite(misreadRatio) ? `${misreadRatio.toFixed(1)}×` : 'far above';
    if (parsed.ehmiOverride === 'off') {
      answer = isEn
        ? `Turning eHMI OFF is the right call here. At Detect ${d.toFixed(2)} and Misread ${m.toFixed(2)}, P(correct) is only ${(pCorrect * 100).toFixed(1)}% while P(misread) is ${(pMisread * 100).toFixed(1)}% (${ratioStrEn} higher). Disabling external light cues avoids confusing an oncoming driver and lets unambiguous deceleration/reversing under Cost Backoff resolve the corridor safely.${clampNoteEn}`
        : `在偵測率 ${d.toFixed(2)}、誤讀率 ${m.toFixed(2)} 下，把 eHMI 關掉是正確做法。\n這組參數的正確理解率只有 ${(pCorrect * 100).toFixed(1)}%，誤讀卻高達 ${(pMisread * 100).toFixed(1)}%（是正確理解的 ${ratioStr}）；關閉外部燈號能避免對方誤判意圖，改靠「成本倒車退讓」的明確煞車與倒車軌跡讓對方一眼看懂路權。${clampNoteZh}`;
    } else {
      answer = isEn
        ? `Not safe — forcing eHMI ON at Detect ${d.toFixed(2)} and Misread ${m.toFixed(2)} is actually MORE DANGEROUS than leaving it off${isNonYieldingS40 ? ' (especially on 3.05 m S40 with a non-yielding opponent)' : ''}.\n• Exact odds: P(correct) = ${d.toFixed(2)} × (1 - ${m.toFixed(2)}) = ${(pCorrect * 100).toFixed(1)}%, P(misread) = ${d.toFixed(2)} × ${m.toFixed(2)} = ${(pMisread * 100).toFixed(1)}% (${ratioStrEn} higher), and ${(pMiss * 100).toFixed(0)}% never notice it.\n• Why it backfires: Oncoming drivers are far more likely to misread the amber yield light as urgency/challenge, pushing straight into the narrow gap and collapsing Min TTC.\n• Safer fix: Set eHMI Override OFF and switch to Cost Backoff so clear braking/reversing physics communicates right-of-way.${clampNoteEn}`
        : `不安全！在偵測率 ${d.toFixed(2)}、誤讀率 ${m.toFixed(2)} 下，強制開啟 eHMI 反而比不開更危險${isNonYieldingS40 ? '（尤其在 S40 僅 3.05 m 無避車彎且對方拒讓時）' : ''}。\n• 機率推算：對方正確理解率只有 ${d.toFixed(2)} × (1 - ${m.toFixed(2)}) = ${(pCorrect * 100).toFixed(1)}%，但「看到卻誤讀」高達 ${d.toFixed(2)} × ${m.toFixed(2)} = ${(pMisread * 100).toFixed(1)}%（是正確理解的 ${ratioStr}），還有 ${(pMiss * 100).toFixed(0)}% 根本沒看到。\n• 風險點：強制亮燈高機率讓拒讓的對向車把「禮讓」反向誤解成「催促／搶道」，加速逼近並壓縮最小 TTC。\n• 建議做法：把「eHMI 覆寫：關」搭配「成本倒車退讓（cost_backoff）」，直接用明確減速與倒車物理動作把路權讓出來。${clampNoteZh}`;
    }
  } else if (isSafeEhmi) {
    answer = isEn
      ? `Safe and effective — at Detect ${d.toFixed(2)} and Misread ${m.toFixed(2)}, P(correct) reaches ${(pCorrect * 100).toFixed(1)}% with only ${(pMisread * 100).toFixed(1)}% misread (${(pMiss * 100).toFixed(1)}% missed). Keeping eHMI ON under eHMI Intent lowers deadlock rate and P95 wait cleanly.${clampNoteEn}`
      : `這組參數安全且有效。偵測率 ${d.toFixed(2)}、誤讀率 ${m.toFixed(2)} 時，正確理解率達 ${(pCorrect * 100).toFixed(1)}%、誤讀只有 ${(pMisread * 100).toFixed(1)}%（未偵測 ${(pMiss * 100).toFixed(1)}%），開啟 eHMI 搭配「eHMI 意圖協商」能顯著降低死鎖率與等待時間。${clampNoteZh}`;
  } else {
    answer = isEn
      ? `Moderate risk zone — at Detect ${d.toFixed(2)} and Misread ${m.toFixed(2)}, P(correct) is ${(pCorrect * 100).toFixed(1)}%, P(misread) is ${(pMisread * 100).toFixed(1)}%, and ${(pMiss * 100).toFixed(1)}% miss the cue. Pair Cost Backoff with conservative headway rather than relying on eHMI alone.${clampNoteEn}`
      : `屬於中度風險區間：正確理解率 ${(pCorrect * 100).toFixed(1)}%、誤讀率 ${(pMisread * 100).toFixed(1)}%、未偵測 ${(pMiss * 100).toFixed(1)}%。這時候不要單獨仰賴閃燈，建議搭配「成本倒車退讓（cost_backoff）」與明確減速軌跡來保住最小 TTC。${clampNoteZh}`;
  }

  const safePresetAction = buildCompoundPresetAction(
    parsed,
    locale,
    targetCode,
    {
      policy: isDangerousEhmi ? 'cost_backoff' : 'ehmi_intent',
      ehmiOverride: isDangerousEhmi ? 'off' : 'on',
      ...(isNonYieldingS40 ? { opponentMode: 'non_yielding' } : {}),
    },
    `sig-safe-${targetCode}`
  );

  const actions: AiActionCard[] = [safePresetAction];
  if (isDangerousEhmi && parsed.ehmiOverride === 'on') {
    actions.push(
      buildCompoundPresetAction(
        parsed,
        locale,
        targetCode,
        {
          policy: 'fixed_priority',
          ehmiOverride: 'on',
          ...(isNonYieldingS40 ? { opponentMode: 'non_yielding' } : {}),
        },
        `sig-stress-${targetCode}`
      )
    );
  }

  return {
    tier: 1,
    domain: 'engineering',
    isUnmapped: false,
    answer,
    sources: buildScenarioSources(locale, scenarios, [targetCode]),
    actions,
  };
}

/**
 * Step 1b: Live Screen Context Analysis ("現在畫面要看什麼？", "目前設定安全嗎？")
 */
function evaluateActiveScreenQuery(
  q: string,
  parsed: ParsedNlParams,
  locale: Locale,
  scenarios: ScenarioMeta[],
  activeCode: string,
  activeContext?: AiActiveContext
): AiEngineReply | null {
  if (parsed.code) return null;
  const asksCurrentScreen =
    /目前這個|現在這個|現在畫面|這畫面|這一題|這題|目前設定|現在設定|目前參數|現在參數|現在這題|畫面上|current\s*(?:scene|screen|scenario|settings)|this\s*scenario|on\s*screen/i.test(
      q
    );
  if (!asksCurrentScreen) return null;

  const isEn = locale === 'en';
  const curCode = activeContext?.scenarioId || activeCode || 'S31';
  const sc = scenarios.find((s) => s.code === curCode);
  const scName = sc ? (isEn ? sc.name_en || sc.name : sc.name) : curCode;
  const scDesc = sc ? (isEn ? sc.description_en || sc.description : sc.description) : '';
  const clearW = sc?.road_width_spec?.clear_width_m ?? sc?.road_blueprint?.clear_width_m;
  const d = typeof activeContext?.detectRate === 'number' ? activeContext.detectRate : sc?.default_params?.signal_detect_rate ?? 0.85;
  const m = typeof activeContext?.misreadRate === 'number' ? activeContext.misreadRate : sc?.default_params?.signal_misread_rate ?? 0.08;
  const pCorrect = (d * (1 - m) * 100).toFixed(1);
  const pMisread = (d * m * 100).toFixed(1);
  const pol = activeContext?.policy || 'ehmi_intent';
  const polZhMap: Record<string, string> = {
    fixed_priority: '固定路權規則',
    conservative_wait: '保守停等防禦',
    cost_backoff: '成本倒車退讓',
    ehmi_intent: 'eHMI 意圖協商',
  };
  const polLabel = isEn ? pol : polZhMap[pol] || pol;
  const obbOn = Boolean(activeContext?.overlays?.obb);

  const answer = isEn
    ? `You're currently viewing ${curCode} (${scName}${clearW ? `, ${clearW.toFixed(2)}m clear width` : ''}).\n• Key challenge: ${scDesc || 'Taiwan mixed-traffic right-of-way negotiation.'}\n• Live settings: policy=${polLabel}, Detect=${d.toFixed(2)}, Misread=${m.toFixed(2)} (P_correct ${pCorrect}%, P_misread ${pMisread}%), OBB ${obbOn ? 'ON' : 'OFF'}.\n• Tip: Turn on OBB + Auto Slow-Mo to inspect minimum clearance inside the conflict window.`
    : `你現在看的是 ${curCode}「${scName}」${clearW ? `（淨寬 ${clearW.toFixed(2)} m）` : ''}。\n• 場景重點：${scDesc || '台灣高密度混流與路權禮讓壓力測試。'}\n• 目前右側參數：策略「${polLabel}」、偵測率 ${d.toFixed(2)}、誤讀率 ${m.toFixed(2)}（正確理解率約 ${pCorrect}%、誤讀 ${pMisread}%）、OBB 碰撞框目前${obbOn ? '已開啟' : '關閉'}。\n• 建議觀察：可以開啟 OBB 搭配衝突慢播（0.5×），仔細看車輛進入衝突區時的最小安全淨距與讓行節奏。`;

  return {
    tier: 1,
    domain: 'scenario',
    isUnmapped: false,
    answer,
    sources: buildScenarioSources(locale, scenarios, [curCode]),
    actions: [
      {
        id: `cur-inspect-${curCode}`,
        kind: 'jump',
        label: isEn ? `Apply ${curCode} · OBB + Slow-Mo` : `套用 ${curCode} · 開啟 OBB＋衝突慢播`,
        preset: { code: curCode, obb: true, autoSlowMo: true, policy: (pol as PolicyId) || 'ehmi_intent' },
      },
      {
        id: `cur-compare-backoff-${curCode}`,
        kind: 'jump',
        label: isEn ? `Compare ${curCode} · Cost Backoff` : `切換 ${curCode} · 對照成本倒車退讓`,
        preset: { code: curCode, policy: 'cost_backoff' },
      },
    ],
  };
}

/**
 * Dynamic semantic search across ALL 40 scenarios in scenarios_index.json so any Taiwan road case
 * (rail crossing, school zone, bus stop, double parking, temple procession, hospital ER, micro e-bike, etc.)
 * matches directly with real specs instead of falling into unmapped_questions.
 */
function searchAll40Scenarios(
  q: string,
  parsed: ParsedNlParams,
  locale: Locale,
  scenarios: ScenarioMeta[],
  weatherOverride?: WeatherOverrideMode
): AiEngineReply | null {
  if (!scenarios.length) return null;
  const isEn = locale === 'en';
  const ql = q.toLowerCase();

  // High-signal domain alias -> scenario metadata tokens
  const aliasTokens: Array<[RegExp, string[]]> = [
    [/平交道|鐵路|火車|遮斷桿|rail/i, ['rail_crossing', '平交道', 'S17']],
    [/學區|學校|上下學|國小|導護|孩童|school/i, ['school_zone', '學區', 'S23']],
    [/公車|客運|公車站|停靠區|bus/i, ['bus_stop', '公車', 'S26']],
    [/併排|違停|臨停|開門殺|開車門|dooring|double\s*park/i, ['double_park', 'dooring', '併排', '開門', 'S27', 'S23']],
    [/廟會|繞境|陣頭|神轎|temple|procession/i, ['temple', '廟會', 'S37']],
    [/醫院|急診|hospital/i, ['hospital', '醫院', 'S38']],
    [/微電車|電動二輪|電動自行車|ebike|e-bike/i, ['micro_ebike', '微電車', 'S19']],
    [/內輪差|大貨車|聯結車|砂石車|off.?track|truck/i, ['off_tracking', '大貨車', 'S15', 'S07']],
    [/斜交|偏移|66度|66°|skewed|offset/i, ['skewed_offset', '偏移', 'S11']],
    [/五叉|六叉|多岔|multi.?leg/i, ['multi_leg', '多岔', 'S10', 'S12']],
    [/T字|丁字|巷口盲區|t.?junction/i, ['t_junction', 'Ｔ字', 'S18']],
    [/調撥車道|調撥|reversible/i, ['reversible', '調撥', 'S04']],
    [/小綠人|斑馬線|商圈行人|高齡行人|crosswalk|pedestrian/i, ['flashing_ped', '行人', 'S22', 'S08']],
    [/垃圾車|無實體人行道|社區巷弄|garbage/i, ['community_shared', '垃圾車', 'S17']],
    [/閃光紅|閃光黃|閃燈路口|flashing/i, ['flashing_yellow_red', '閃光', 'S05', 'S29']],
    [/騎樓|逆向|counterflow|arcade/i, ['arcade', '騎樓', 'S28']],
  ];

  const boostTokens: string[] = [];
  for (const [rx, toks] of aliasTokens) {
    if (rx.test(q)) boostTokens.push(...toks);
  }

  // Extract 2-char CJK tokens and >=3-char ASCII words from query
  const rawTerms = new Set<string>();
  const cjkRuns = q.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjkRuns) {
    if (run.length <= 4) rawTerms.add(run);
    for (let i = 0; i < run.length - 1; i++) {
      const bg = run.slice(i, i + 2);
      if (!/^(什麼|怎麼|可以|請問|一下|幫我|這個|那個|如何|哪裡|關於|情境|測試|模擬|台灣|道路)$/.test(bg)) {
        rawTerms.add(bg);
      }
    }
  }
  for (const w of ql.match(/[a-z0-9]{3,}/g) || []) {
    if (!/^(the|and|for|how|what|with|this|that|tad|fsd|car)$/.test(w)) {
      rawTerms.add(w);
    }
  }

  let best: { sc: ScenarioMeta; score: number }[] = [];
  for (const sc of scenarios) {
    const haystack = [
      sc.code,
      sc.name,
      sc.name_en || '',
      sc.description || '',
      sc.description_en || '',
      sc.category_label || '',
      sc.road_blueprint?.blueprint_id || '',
      ...(sc.tw_feature_tags || []),
      ...(sc.tw_markings || []),
      ...(sc.tw_signals || []),
      ...(sc.tw_hazards || []),
    ]
      .join(' ')
      .toLowerCase();

    let score = 0;
    for (const bt of boostTokens) {
      if (haystack.includes(bt.toLowerCase())) score += 8;
    }
    for (const term of rawTerms) {
      if (haystack.includes(term.toLowerCase())) {
        score += sc.name.toLowerCase().includes(term.toLowerCase()) ? 4 : 2;
      }
    }
    if (score >= 8) {
      best.push({ sc, score });
    }
  }

  if (best.length === 0) return null;
  best.sort((a, b) => b.score - a.score);
  const top = best.slice(0, 2).map((b) => b.sc);
  const primary = top[0];
  const pName = isEn ? primary.name_en || primary.name : primary.name;
  const pDesc = isEn ? primary.description_en || primary.description : primary.description;
  const cw = primary.road_width_spec?.clear_width_m ?? primary.road_blueprint?.clear_width_m;

  const answer = isEn
    ? `Best match in the 40-scenario benchmark is ${primary.code} (${pName}${cw ? `, ${cw.toFixed(2)}m clear width` : ''}):\n${pDesc}\nClick below to load it directly on the 3D stage and compare policies.`
    : `這題最直接對應的是 ${primary.code}「${pName}」${cw ? `（淨寬 ${cw.toFixed(2)} m）` : ''}：\n${pDesc}\n你可以直接點下方按鈕切到 3D 舞台觀察，並搭配切換策略或開啟 OBB 碰撞框檢視安全邊界。`;

  return {
    tier: 1,
    domain: 'scenario',
    isUnmapped: false,
    answer,
    sources: buildScenarioSources(locale, scenarios, top.map((s) => s.code)),
    actions: top.map((s, idx) =>
      buildCompoundPresetAction(
        parsed,
        locale,
        s.code,
        { policy: parsed.policy ?? 'ehmi_intent', weatherOverride },
        `dyn-${s.code}-${idx}`
      )
    ),
  };
}

/**
 * Global Taiwan TAD Site-Brain Query Engine (Inference-First + Multi-Turn + Live Screen Context + Full 40-Scenario Search)
 */
export function evaluateLocalTadQuery(
  rawQuestion: string,
  locale: Locale,
  scenarios: ScenarioMeta[],
  activeCode: string,
  history?: AiChatTurn[],
  activeContext?: AiActiveContext
): AiEngineReply {
  const q = rawQuestion.trim();
  const ql = q.toLowerCase();
  const isEn = locale === 'en';
  const rawParsed = parseNaturalLanguageParams(q);
  const parsed = mergeFollowUpParams(q, rawParsed, history);
  const weatherOverride = parsed.weatherOverride ?? detectWeatherOverride(q);

  // --- 0. FISHING TRAP & INVALID SCENARIO CODE CORRECTION ---
  const trapReply = evaluateFishingTrap(q, rawParsed, locale, activeCode);
  if (trapReply) {
    return trapReply;
  }

  // --- 1. QUANTITATIVE SIGNAL SENSITIVITY / eHMI SAFETY REASONING ---
  const signalReasoningReply = evaluateSignalReasoning(parsed, locale, scenarios, activeCode);
  if (signalReasoningReply) {
    return signalReasoningReply;
  }

  // --- 2. LIVE SCREEN CONTEXT ANALYSIS ("現在畫面要看什麼？", "目前設定安全嗎？") ---
  const activeScreenReply = evaluateActiveScreenQuery(q, rawParsed, locale, scenarios, activeCode, activeContext);
  if (activeScreenReply) {
    return activeScreenReply;
  }

  // --- 3. EXPLICIT UI GLOSSARY OVERRIDE (guarantees UI terms NEVER fall into unmapped_questions) ---
  const isDefinitionQuestion = /是什麼|是指|指什麼|指甚麼|意思|幹嘛|介紹|說明|差在哪|定義|怎麼看|what\s+is|meaning|explain|difference/i.test(
    q
  );
  const isExplicitUiGlossaryAsk =
    /訊號靈敏度|靈敏度|敏感度|偵測率|誤讀率|誤判率|ehmi\s*覆寫|最小\s*ttc|\bttc\b|p95\s*等待|平均脫困|死鎖率|\bcbf\b|控制障礙函數|四種策略|協商策略|signal\s*sensitivity|detect(?:ion)?\s*rate|misread\s*rate|ehmi\s*override/i.test(
      q
    ) || (isDefinitionQuestion && /\bobb\b|視線盲區|參數矩陣|衝突慢播|公開數據/i.test(q));
  if (isExplicitUiGlossaryAsk && !(parsed.code && parsed.paramCount >= 2 && !isDefinitionQuestion)) {
    const directKb = matchSiteKnowledge(q, locale);
    if (directKb) {
      return {
        tier: 1,
        domain: directKb.domain,
        isUnmapped: false,
        answer: directKb.answer,
        sources: directKb.sources,
        actions: directKb.actions,
      };
    }
  }

  // --- 4. COMPOUND NL PARAMETER EXTRACTION & 1-CLICK APPLY ---
  if (
    (parsed.code && parsed.paramCount >= 1) ||
    (parsed.paramCount >= 2 && !isDefinitionQuestion)
  ) {
    const targetCode =
      parsed.code ||
      (parsed.crashSeverity ? 'S34' : parsed.opponentMode === 'non_yielding' ? 'S40' : parsed.workzoneScale ? 'S24' : activeContext?.scenarioId || activeCode || 'S01');
    const sc = scenarios.find((s) => s.code === targetCode);
    const scName = sc ? (isEn ? sc.name_en || sc.name : sc.name) : targetCode;
    const compoundAction = buildCompoundPresetAction(parsed, locale, targetCode);

    const appliedPartsZh: string[] = [`${targetCode}（${scName}）`];
    const appliedPartsEn: string[] = [`${targetCode} (${scName})`];
    if (parsed.crashSeverity) {
      appliedPartsZh.push(
        `事故等級：${parsed.crashSeverity === 'severe' ? '重大' : parsed.crashSeverity === 'minor' ? '輕微' : '中度'}`
      );
      appliedPartsEn.push(`Crash Severity: ${parsed.crashSeverity}`);
    }
    if (parsed.weatherOverride) {
      appliedPartsZh.push(`天候：${parsed.weatherOverride === 'heavy_downpour' ? '暴雨' : parsed.weatherOverride === 'dense_fog' ? '濃霧' : '晴朗'}`);
      appliedPartsEn.push(`Weather: ${parsed.weatherOverride}`);
    }
    if (parsed.parkingDensity) {
      appliedPartsZh.push(`車流：${parsed.parkingDensity === 'high' ? '尖峰' : '離峰'}`);
      appliedPartsEn.push(`Density: ${parsed.parkingDensity}`);
    }
    if (parsed.opponentMode) {
      appliedPartsZh.push(`對向：${parsed.opponentMode === 'non_yielding' ? '對方拒讓' : '對方配合'}`);
      appliedPartsEn.push(`Opponent: ${parsed.opponentMode}`);
    }
    if (parsed.obb !== undefined) {
      appliedPartsZh.push(`OBB 碰撞框：${parsed.obb ? '開' : '關'}`);
      appliedPartsEn.push(`OBB: ${parsed.obb ? 'ON' : 'OFF'}`);
    }
    if (parsed.cameraMode) {
      appliedPartsZh.push(`視角：${parsed.cameraMode.toUpperCase()}`);
      appliedPartsEn.push(`Camera: ${parsed.cameraMode.toUpperCase()}`);
    }
    if (parsed.autoSlowMo) {
      appliedPartsZh.push('衝突慢播 0.5×');
      appliedPartsEn.push('Auto Slow-Mo 0.5x');
    }
    if (parsed.pauseForFrameStep) {
      appliedPartsZh.push('暫停供 ←/→ 逐幀檢視');
      appliedPartsEn.push('Paused for ←/→ Frame Step');
    }

    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `Got it — prepared your exact setup (${appliedPartsEn.join(' · ')}). Click below to update the 3D scene, overlays, and playback state in one step.`
        : `已經幫你整理好這組設定：${appliedPartsZh.join(' · ')}。\n直接點下方按鈕就能一次套用到 3D 舞台、圖層與播放狀態。`,
      sources: buildScenarioSources(locale, scenarios, [targetCode]),
      actions: [compoundAction],
    };
  }

  // --- 5. EXPLICIT SCENARIO CODE REFERENCE (S01..S40) ---
  if (parsed.code) {
    const targetCode = parsed.code;
    const sc = scenarios.find((s) => s.code === targetCode);
    if (sc) {
      const scName = isEn ? sc.name_en || sc.name : sc.name;
      const scDesc = isEn ? sc.description_en || sc.description : sc.description;
      if (targetCode === 'S20') {
        return {
          tier: 1,
          domain: 'scenario',
          isUnmapped: false,
          answer: isEn
            ? `For S20 (${scName}), prefer "eHMI Intent" or "Cost Backoff": asynchronous 3-lane stop-and-go waves cause tail braking while an adjacent SUV cuts across near the exit gore. Early headway buffering prevents abrupt braking.`
            : `S20（${scName}）建議優先用「eHMI 意圖協商」或「成本倒車退讓」：三線車道呈錯落煞車波浪，加上鄰線休旅車於出口槽化線前強行切入，提早拉開緩衝距可明顯降低急煞風險；想看外側出口排隊溢流至主線也可對照 S15。`,
          sources: buildScenarioSources(locale, scenarios, ['S20', 'S15']),
          actions: [
            buildCompoundPresetAction(parsed, locale, 'S20', { policy: 'ehmi_intent', weatherOverride }, 'jump-s20-ehmi'),
            {
              id: 'jump-s15-fengshan',
              kind: 'jump',
              label: isEn ? 'Jump to S15 · Fengshan Exit Queue Spillback' : '前往 S15 · 鳳山／台 88 出口排隊回堵',
              preset: { code: 'S15', policy: 'ehmi_intent', weatherOverride },
            },
          ],
        };
      }
      return {
        tier: 1,
        domain: 'scenario',
        isUnmapped: false,
        answer: isEn
          ? `${targetCode} (${scName}): ${scDesc}\nStart with "eHMI Intent" to inspect smooth yielding and Min TTC, then compare against "Conservative Wait" to expose deadlock boundaries.`
          : `${targetCode}「${scName}」：${scDesc}\n建議先用「eHMI 意圖協商」看主動禮讓與最小淨距，再切「保守停等防禦」對照死鎖或等待延遲。`,
        sources: buildScenarioSources(locale, scenarios, [targetCode]),
        actions: [
          buildCompoundPresetAction(parsed, locale, targetCode, { policy: 'ehmi_intent', weatherOverride }, `jump-${targetCode}`),
        ],
      };
    }
  }

  // --- 6. TIER 3 CHECK FOR CLEARLY UNLISTED EDGE CASES ---
  const isUnlistedHazard =
    /天坑|坑洞|塌陷|野生動物|動物|山羌|野狗|水鹿|落石|土石流|地震|淹水|積水拋錨|爆胎|逆向飆車|sinkhole|pothole|wildlife|animal|deer|dog|rockfall|landslide|earthquake|flood|blowout/i.test(
      q
    );
  const isMetaUnlistedAsk =
    /沒列在\s*40|未收錄|不在\s*40|冷門|unlisted|outside\s+the\s+40|not\s+in\s+the\s+40/i.test(q);

  if (isUnlistedHazard) {
    return {
      tier: 3,
      domain: 'unlisted',
      isUnmapped: true,
      notStandalone: true,
      answer: isEn
        ? `This anomaly (sinkhole, wildlife dart-out, rockfall, or road collapse) is not a standalone slot in the 40-scenario baseline and has been logged for expansion. Because Taiwan TAD is SAE Level 2 supervised driving, keep hands ready for immediate manual takeover—brake straight before swerving and verify adjacent lanes.`
        : `像路面天坑／塌陷、野生動物竄出或落石坍方這類突發異常，目前未單獨列在 40 題基準裡（已記下待擴充）。台灣 TAD 屬於 SAE Level 2 輔助駕駛，純視覺對不規則路面缺口與動物容易誤判，務必立即人工接手，優先直線減速確認鄰道淨空再閃避。`,
      sources: [
        isEn ? VERIFIED_SOURCES.saeJ3016En : VERIFIED_SOURCES.saeJ3016Zh,
        isEn ? VERIFIED_SOURCES.openDataEn : VERIFIED_SOURCES.openDataZh,
      ],
      actions: [
        {
          id: 'tier3-s25-severe',
          kind: 'jump',
          label: isEn ? 'Apply S25 · Severe Obstacle Bypass + Downpour' : '套用 S25 · 重大突發障礙＋暴雨繞行',
          preset: {
            code: 'S25',
            crashSeverity: 'severe',
            weatherOverride: weatherOverride ?? 'heavy_downpour',
            policy: 'ehmi_intent',
          },
        },
        {
          id: 'tier3-s03-fog',
          kind: 'jump',
          label: isEn ? 'Apply S03 · Blind Curve Dense Fog' : '套用 S03 · 盲彎濃霧低能見度減速',
          preset: {
            code: 'S03',
            weatherOverride: weatherOverride ?? 'dense_fog',
            policy: 'cost_backoff',
          },
        },
      ],
    };
  }

  if (isMetaUnlistedAsk) {
    return {
      tier: 3,
      domain: 'unlisted',
      isUnmapped: true,
      notStandalone: true,
      answer: isEn
        ? `For edge cases outside the 40 baseline scenarios, combine the right-hand Parameter Matrix (weather, crash severity, density, opponent refusal, workzone scale) on the closest proxy scenario—and remember TAD is Level 2 requiring immediate manual takeover.`
        : `遇到未列於 40 題的冷門突發路況時，可以用右側「參數矩陣」把最相近情境疊加暴雨／濃霧、重大事故、尖峰密度或對方拒讓來壓測；實際上路時因 TAD 屬 Level 2 輔助駕駛，須由駕駛人立即接手。`,
      sources: [
        isEn ? VERIFIED_SOURCES.stageGuideEn : VERIFIED_SOURCES.stageGuideZh,
        isEn ? VERIFIED_SOURCES.saeJ3016En : VERIFIED_SOURCES.saeJ3016Zh,
      ],
      actions: [
        {
          id: 'meta-s25-severe',
          kind: 'jump',
          label: isEn ? 'Apply S25 · Severe Crash + Downpour' : '套用 S25 · 重大事故＋暴雨壓測',
          preset: { code: 'S25', crashSeverity: 'severe', weatherOverride: 'heavy_downpour', policy: 'ehmi_intent' },
        },
        {
          id: 'meta-s34-crash',
          kind: 'jump',
          label: isEn ? 'Apply S34 · Freeway Crash Closure' : '套用 S34 · 國道事故封道強制分流',
          preset: { code: 'S34', parkingDensity: 'high', policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // --- 7. GLOBAL SITE KNOWLEDGE BASE (UI Controls / Engineering Spec / Level 2 Regulation) ---
  const kbMatch = matchSiteKnowledge(q, locale);
  if (kbMatch) {
    return {
      tier: 1,
      domain: kbMatch.domain,
      isUnmapped: false,
      answer: kbMatch.answer,
      sources: kbMatch.sources,
      actions: kbMatch.actions,
    };
  }

  // --- 8. HIGH-PRIORITY SCENARIO CATEGORIES ---
  if (/車禍|事故|追撞|連環|撞車|crash|accident|pileup|collision/i.test(q)) {
    const isSevere = /很嚴重|嚴重|重大|連環|封閉|救護|消防|severe|major|pileup|blocking/i.test(q);
    const isMinor = /輕微|擦撞|故障|靠右|minor|fender/i.test(q);
    const isFreeway = /國道|高速|高架|交流道|freeway|highway/i.test(q);
    const sev = isSevere ? 'severe' : isMinor ? 'minor' : 'moderate';
    if (isFreeway) {
      return {
        tier: 1,
        domain: 'scenario',
        isUnmapped: false,
        answer: isEn
          ? `Use S34 for freeway crash lane closures — outer-lane wreckage and diagonal cone tapers require early left signaling, matching middle-lane waves, and staying off the 3.00 m rightmost shoulder.`
          : `國道事故占用回堵可以直接看 S34（國道事故封道改道）：外側事故車與防撞箭頭車以漸變導流錐封道，系統須提早辨識煞車波並打左燈切入中線，不可違法開進最右側 3.00 m 路肩。`,
        sources: buildScenarioSources(locale, scenarios, ['S34', 'S25']),
        actions: [
          buildCompoundPresetAction(parsed, locale, 'S34', { crashSeverity: sev, parkingDensity: 'high', weatherOverride, policy: 'ehmi_intent' }, 'jump-s34-crash'),
          {
            id: 'jump-s25-sev',
            kind: 'jump',
            label: isEn ? 'Apply S25 · Urban Crash (Severe Rescue)' : '套用 S25 · 市區重大連環事故',
            preset: { code: 'S25', crashSeverity: 'severe', weatherOverride, policy: 'ehmi_intent' },
          },
        ],
      };
    }
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S25 models urban crash wreckage across Minor / Moderate / Severe levels. Hold clear of the hatched cone zone, yield to rescue vehicles, and bypass via the opposing lane only after clearance is confirmed.`
        : `市區道路事故可以直接看 S25（支援輕微／中度／重大三級切換）：先於三角警示牌與交通錐外減速停讓，重大情境下禮讓救護與消防車進場後，再依交管引導安全借道繞行。`,
      sources: buildScenarioSources(locale, scenarios, ['S25', 'S34']),
      actions: [
        buildCompoundPresetAction(parsed, locale, 'S25', { crashSeverity: sev, weatherOverride, policy: 'ehmi_intent' }, `jump-s25-${sev}`),
        {
          id: 'jump-s34-from-crash',
          kind: 'jump',
          label: isEn ? 'Apply S34 · Freeway Crash Closure' : '套用 S34 · 國道事故封道改道',
          preset: { code: 'S34', weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  if (/硬不讓|不讓|拒讓|不肯讓|死鎖|倒車|農路|窄巷會車|refuse|non.?yield|deadlock|reverse|farm/i.test(q)) {
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `Against a non-yielding opponent on a single-car corridor (S40 3.05 m farm road, zero passing bay), "Fixed Priority" or "Conservative Wait" stalls into deadlock. Switch to "Cost Backoff" or "eHMI Intent" so EGO reverses cleanly back to the road mouth.`
        : `在 S40（3.05 m 單車寬、無避車彎農路）遇到對方硬不讓時，「固定路權」會直接陷入死鎖；切到「成本倒車退讓」或「eHMI 意圖協商」會讓 EGO 主動掛 R 檔亮白燈倒車退回路口破局。`,
      sources: buildScenarioSources(locale, scenarios, ['S40', 'S09']),
      actions: [
        buildCompoundPresetAction(parsed, locale, 'S40', { opponentMode: 'non_yielding', weatherOverride, policy: 'ehmi_intent' }, 'jump-s40-non-yielding'),
        {
          id: 'jump-s09-alley',
          kind: 'jump',
          label: isEn ? 'Apply S09 · 4-Way Narrow Alley (Refuse)' : '套用 S09 · 窄巷四車會車（對方拒讓）',
          preset: { code: 'S09', opponentMode: 'non_yielding', policy: 'cost_backoff' },
        },
      ],
    };
  }

  if (/出口|回堵|鳳山|台88|交流道|國道|塞車|匝道|儀控|freeway|exit\s*queue|spillback|ramp|jam/i.test(q)) {
    const isRamp = /匝道|儀控|交維|ramp|meter/i.test(q);
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? isRamp
          ? `S14 models ramp work-zone channelization and green-pulse ramp metering — hold behind the metering line until green, then match mainline wave speed cleanly.`
          : `S15 (Fengshan / Prov. 88 exit queue spillback) and S20 (3-lane stop-and-go waves) require early left lane selection and proactive headway buffering beside the 3.00 m right shoulder.`
        : isRamp
          ? `S14 模擬匝道施工交維改道與儀控號誌節奏，須於儀控線前等待綠燈釋放，再銜接主線車速波浪平順匯入。`
          : `國道出口排隊回堵可對照 S15（鳳山／台 88 風格）與 S20（三線煞車波浪）：重點是提早辨識外側排隊尾端煞車波並預先向左換道，不在白色槽化線前強行插隊。`,
      sources: buildScenarioSources(locale, scenarios, isRamp ? ['S14', 'S15'] : ['S15', 'S20']),
      actions: isRamp
        ? [buildCompoundPresetAction(parsed, locale, 'S14', { weatherOverride, policy: 'ehmi_intent' }, 'jump-s14')]
        : [
            buildCompoundPresetAction(parsed, locale, 'S15', { weatherOverride, policy: 'ehmi_intent' }, 'jump-s15'),
            buildCompoundPresetAction(parsed, locale, 'S20', { weatherOverride, policy: 'ehmi_intent' }, 'jump-s20'),
          ],
    };
  }

  if (/菜市場|早市|夜市|攤販|人車混流|market|stall|umbrella/i.test(q)) {
    const isNight = /夜市|黃昏|晚上|night\s*market/i.test(q);
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S31 consolidates Taiwan morning wet market and evening night market mixed traffic (stalls, umbrellas, lane-splitting scooters, blind spots) with live Morning/Night switching.`
        : `S31 整合台灣傳統早市與觀光夜市高密度混流（攤棚、遮陽傘、鑽縫機車與動態視線盲區），可以直接一鍵切換「清晨早市／黃昏夜市」；封街拒馬改道臨停則對應 S32。`,
      sources: buildScenarioSources(locale, scenarios, ['S31', 'S32']),
      actions: [
        buildCompoundPresetAction(parsed, locale, 'S31', { marketPeriod: isNight ? 'night' : 'morning', weatherOverride, policy: 'ehmi_intent' }, 'jump-s31-market'),
        {
          id: 'jump-s32-barricade',
          kind: 'jump',
          label: isEn ? 'Apply S32 · Barricaded Night Market Drop-off' : '套用 S32 · 管制封街夜市口臨停',
          preset: { code: 'S32', policy: 'ehmi_intent' },
        },
      ],
    };
  }

  if (/停車|車位|旋轉|螺旋|地下室|柵欄|parking|garage|spiral|ramp/i.test(q)) {
    const isSpiral = /旋轉|螺旋|立體|spiral/i.test(q);
    const isUnder = /地下|柵欄|坡道|underground|garage/i.test(q);
    const targetCode = isSpiral ? 'S33' : isUnder ? 'S35' : 'S39';
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `Taiwan's 3 parking archetypes are S33 (3D helical spiral ramp), S35 (underground steep ramp + retaining wall & gate), and S39 (surface lot with Off-Peak / Peak bay density).`
        : `台灣三大停車場分別對應 S33（3D 旋轉立體停車場＋直立凸面鏡）、S35（地下室陡坡＋曲面擋土牆與柵欄機）與 S39（平面停車場，支援離峰／尖峰密度切換與完整入格收尾）。`,
      sources: buildScenarioSources(locale, scenarios, [targetCode, 'S39']),
      actions: [
        buildCompoundPresetAction(parsed, locale, targetCode, { parkingDensity: targetCode === 'S39' ? parsed.parkingDensity ?? 'high' : undefined, policy: 'ehmi_intent' }, `jump-${targetCode}`),
      ],
    };
  }

  if (/施工|錐桶|三角錐|交管|封道|workzone|construction|cone|flagger/i.test(q)) {
    const isSevere = /嚴重|全封|停等|severe|block/i.test(q);
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S24 benchmarks Taiwan workzone cone tapers and flagger control, with live Single-Side Taper vs. Severe Block switching in the Parameter Matrix.`
        : `S24 建模台灣道路施工漸變錐桶與交管旗手指揮，可在右側參數矩陣切換「單側縮減」與「佔道嚴重」比較延遲與淨距。`,
      sources: buildScenarioSources(locale, scenarios, ['S24', 'S36']),
      actions: [
        buildCompoundPresetAction(parsed, locale, 'S24', { workzoneScale: isSevere ? 'severe_block' : 'single_side', weatherOverride, policy: 'ehmi_intent' }, 'jump-s24-wz'),
      ],
    };
  }

  if (/救護車|消防車|鳴笛|緊急|ambulance|siren|emergency/i.test(q)) {
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S30 models an approaching high-roof ambulance & fire engine — EGO and adjacent vehicles part lawfully to create a center corridor without mounting rigid refuge islands.`
        : `S30 模擬高頂救護車與消防車鳴笛逼近，EGO 與鄰車合法靠邊騰出救援通道且全程嚴守剛體庇護島零壓過規範。`,
      sources: buildScenarioSources(locale, scenarios, ['S30', 'S38']),
      actions: [
        buildCompoundPresetAction(parsed, locale, 'S30', { policy: 'ehmi_intent', weatherOverride }, 'jump-s30'),
      ],
    };
  }

  if (/待轉|停等區|機車|鬼切|scooter|two.?stage|motorcycle/i.test(q)) {
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S01 (standard 4-corner two-stage turn junction) and S21 (scooter box overflow) model Taiwan's stop-line -> scooter stop box -> crosswalk geometry and diagonal scooter cut-ins.`
        : `S01（標準 4 角待轉大十字路口）與 S21（機車待轉區溢流切入）完整建模停止線→2.80 m 機車停等區→斑馬線與機慢車交織。`,
      sources: buildScenarioSources(locale, scenarios, ['S01', 'S21']),
      actions: [
        buildCompoundPresetAction(parsed, locale, 'S01', { policy: 'ehmi_intent', weatherOverride }, 'jump-s01'),
        buildCompoundPresetAction(parsed, locale, 'S21', { policy: 'ehmi_intent', weatherOverride }, 'jump-s21'),
      ],
    };
  }

  if (/橋|側風|隧道|山坡|陡坡|圓環|bridge|tunnel|slope|hill|roundabout/i.test(q)) {
    const target = /隧道|tunnel/i.test(q)
      ? 'S07'
      : /山坡|陡坡|slope|hill/i.test(q)
        ? 'S16'
        : /圓環|roundabout/i.test(q)
          ? 'S13'
          : 'S02';
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `Matched specialized Taiwan road structure ${target}. Click below to load it directly on the 3D stage and adjust weather or traffic density.`
        : `這對應台灣專屬道路結構 ${target}，點下方按鈕就能直接進 3D 舞台觀察並調整天候與車流壓力。`,
      sources: buildScenarioSources(locale, scenarios, [target]),
      actions: [
        buildCompoundPresetAction(parsed, locale, target, { weatherOverride, policy: 'ehmi_intent' }, `jump-${target}`),
      ],
    };
  }

  // --- 9. DYNAMIC FULL 40-SCENARIO SEMANTIC SEARCH (rail crossing, school zone, bus stop, temple, hospital, etc.) ---
  const dynMatch = searchAll40Scenarios(q, parsed, locale, scenarios, weatherOverride);
  if (dynMatch) {
    return dynMatch;
  }

  // --- 10. TIER 2: CLOSE VARIANT ---
  if (weatherOverride || /怎麼選|策略|policy|ehmi|暴雨|濃霧|夜間|眩光|行人/i.test(ql)) {
    const recCode =
      weatherOverride === 'dense_fog'
        ? 'S16'
        : weatherOverride === 'heavy_downpour'
          ? 'S28'
          : activeContext?.scenarioId || activeCode || 'S01';
    return {
      tier: 2,
      domain: 'scenario',
      isUnmapped: false,
      notStandalone: true,
      answer: isEn
        ? `This exact variant isn't a separate baseline slot, so combine the Parameter Matrix on ${recCode}. Under low visibility, pair Cost Backoff or eHMI Intent depending on misread risk.`
        : `這組細分變體沒有獨立佔一題，但可以直接在最接近的 ${recCode} 上套用參數矩陣壓測：低能見度且誤讀率偏低時用「eHMI 意圖協商」，若容易誤判則改採「成本倒車退讓」。`,
      sources: buildScenarioSources(locale, scenarios, [recCode, 'S20']),
      actions: [
        buildCompoundPresetAction(parsed, locale, recCode, { weatherOverride: weatherOverride ?? 'heavy_downpour', policy: 'ehmi_intent' }, `tier2-${recCode}`),
      ],
    };
  }

  // --- 11. TIER 3 DEFAULT: UNMAPPED / NOVEL QUERY -> LOGGED TO unmapped_questions ---
  return {
    tier: 3,
    domain: 'unlisted',
    isUnmapped: true,
    notStandalone: true,
    answer: isEn
      ? `This topic isn't standalone in our 40-scenario catalog and has been logged for expansion. Remember Taiwan TAD remains SAE Level 2 supervised driving requiring immediate driver takeover on unfamiliar anomalies.`
      : `這個問題目前尚未單獨收錄在 40 題基準裡，已記錄到待擴充清單。台灣 TAD 屬於 SAE Level 2 輔助駕駛，實車遇到未建模罕見路況務必由駕駛人立即接手。`,
    sources: [
      isEn ? VERIFIED_SOURCES.saeJ3016En : VERIFIED_SOURCES.saeJ3016Zh,
      isEn ? VERIFIED_SOURCES.scenarioIndexEn : VERIFIED_SOURCES.scenarioIndexZh,
    ],
    actions: [
      {
        id: 'tier3-fallback-s25',
        kind: 'jump',
        label: isEn ? 'Apply S25 · Severe Obstacle Bypass' : '套用 S25 · 重大突發障礙繞行',
        preset: { code: 'S25', crashSeverity: 'severe', policy: 'ehmi_intent' },
      },
      {
        id: 'tier3-fallback-s40',
        kind: 'jump',
        label: isEn ? 'Apply S40 · Opponent Refuses Breakout' : '套用 S40 · 對方拒讓倒車破局',
        preset: { code: 'S40', opponentMode: 'non_yielding', policy: 'ehmi_intent' },
      },
    ],
  };
}
