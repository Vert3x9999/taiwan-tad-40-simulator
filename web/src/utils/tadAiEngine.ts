import type {
  Locale,
  ScenarioMeta,
  WeatherOverrideMode,
} from '../types/tad';
import {
  matchSiteKnowledge,
  VERIFIED_SOURCES,
  type AiActionCard,
  type AiSourceRef,
} from '../data/siteKnowledgeBase';

export type { AiActionCard, AiSourceRef };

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
 * Global Taiwan TAD Site-Brain Query Engine:
 * 1. Global Site Knowledge Base (Website Controls / Engineering & Physics Spec / TAD Level 2 Regulation)
 * 2. Tier 1: Direct match to any of the 40 scenarios + 1-click preset jump cards
 * 3. Tier 2: Close composite variant + risk advice + proxy jump cards
 * 4. Tier 3: Unlisted edge cases (sinkhole, wildlife, rockfall, etc.) -> honest "not standalone" tag + unmapped_questions logging
 */
export function evaluateLocalTadQuery(
  rawQuestion: string,
  locale: Locale,
  scenarios: ScenarioMeta[],
  activeCode: string
): AiEngineReply {
  const q = rawQuestion.trim();
  const ql = q.toLowerCase();
  const isEn = locale === 'en';
  const weatherOverride = detectWeatherOverride(q);

  // --- 0a. EXPLICIT UI GLOSSARY OVERRIDE (even if user mentions an Sxx code like "S31裡的訊號靈敏度是什麼") ---
  const isExplicitUiGlossaryAsk =
    /訊號靈敏度|靈敏度|敏感度|偵測率|誤讀率|誤判率|ehmi\s*覆寫|最小\s*ttc|\bttc\b|p95\s*等待|平均脫困|死鎖率|\bobb\b|\bcbf\b|控制障礙函數|四種策略|協商策略|signal\s*sensitivity|detect(?:ion)?\s*rate|misread\s*rate|ehmi\s*override/i.test(
      q
    );
  if (isExplicitUiGlossaryAsk) {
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

  // --- 0b. EXPLICIT SCENARIO CODE REFERENCE (e.g. "S20", "S15", "S40") ---
  const codeMatch = q.match(/\b(S(?:0[1-9]|[1-3][0-9]|40))\b/i);
  if (codeMatch) {
    const targetCode = codeMatch[1].toUpperCase();
    const sc = scenarios.find((s) => s.code === targetCode);
    if (sc) {
      const scName = isEn ? sc.name_en || sc.name : sc.name;
      if (targetCode === 'S20') {
        return {
          tier: 1,
          domain: 'scenario',
          isUnmapped: false,
          answer: isEn
            ? `For S20 (${scName}), prefer "eHMI Intent" or "Cost Backoff": asynchronous 3-lane stop-and-go waves cause frequent tail braking, and an adjacent SUV cuts toward the exit gore. Early headway buffering prevents abrupt braking and cut-in conflicts.`
            : `針對 S20（${scName}），建議優先選用「eHMI 意圖協商」或「成本倒車退讓」策略：三線車道呈錯落煞車波浪，加上鄰線休旅車臨近槽化線強行切入，維持前瞻安全車距與明確讓行訊號可顯著降低急煞與插隊風險。若想看更典型的出口排隊溢流，也可對照 S15（鳳山／台 88 風格）。`,
          sources: buildScenarioSources(locale, scenarios, ['S20', 'S15']),
          actions: [
            {
              id: 'jump-s20-ehmi',
              kind: 'jump',
              label: isEn ? 'Jump to S20 · Stop-and-Go Waves (eHMI)' : '前往 S20 · 出口與走走停停波浪（eHMI）',
              preset: { code: 'S20', policy: 'ehmi_intent', weatherOverride },
            },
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
          ? `Matched ${targetCode} (${scName}). Use "eHMI Intent" to communicate yielding clearly and minimize P95 wait time, or compare against "Conservative Wait" to inspect deadlock boundaries.`
          : `已命中既有情境 ${targetCode}（${scName}）。建議優先以「eHMI 意圖協商」觀察主動禮讓與最小淨距，並可切換「保守停等防禦」對照死鎖或延遲邊界。`,
        sources: buildScenarioSources(locale, scenarios, [targetCode]),
        actions: [
          {
            id: `jump-${targetCode}`,
            kind: 'jump',
            label: isEn ? `Jump to ${targetCode} · Open with eHMI` : `前往 ${targetCode} · 開啟情境（eHMI）`,
            preset: { code: targetCode, policy: 'ehmi_intent', weatherOverride },
          },
        ],
      };
    }
  }

  // --- 1. TIER 3 CHECK FOR CLEARLY UNLISTED EDGE CASES (sinkhole, wildlife, rockfall, flood, earthquake) ---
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
        ? `This hazard (e.g., sinkhole, wildlife dart-out, rockfall, or severe road anomaly) is not standalone in our 40-scenario baseline and has been logged to unmapped_questions. Because TAD is SAE Level 2 supervised driving, pure vision may misclassify irregular road collapses or erratic animals—keep hands ready for immediate manual takeover, brake straight before swerving, and verify adjacent lanes.`
        : `此類突發異常（如路面天坑／塌陷、野生動物突然衝出或落石坍方）目前站內尚未單獨收錄於 40 題基準情境，系統已自動記錄至 unmapped_questions 待擴充清單。TAD 仍屬 Level 2 輔助駕駛，純視覺面對不規則路面缺口或非線性竄出動物容易誤判，駕駛人務必保持雙手就位隨時人工接管，優先直線減速確認鄰道淨空再閃避。`,
      sources: [
        isEn ? VERIFIED_SOURCES.saeJ3016En : VERIFIED_SOURCES.saeJ3016Zh,
        isEn ? VERIFIED_SOURCES.openDataEn : VERIFIED_SOURCES.openDataZh,
      ],
      actions: [
        {
          id: 'tier3-s25-severe',
          kind: 'jump',
          label: isEn ? 'Jump to S25 · Emergency Bypass (Severe)' : '前往 S25 · 突發障礙借道繞行（重大）',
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
          label: isEn ? 'Jump to S03 · Blind Curve Low-Visibility' : '前往 S03 · 盲彎低能見度突發減速',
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
        ? `When encountering an edge case outside the 40 baseline scenarios, use the right-hand Parameter Matrix (weather, crash severity, traffic density, opponent refusal, workzone scale) to stress-test the closest proxy scenario, and remember TAD is Level 2 requiring immediate driver takeover. Your query is logged to unmapped_questions.`
        : `遇到未列於 40 題的冷門突發情境時，您可以透過右側「參數矩陣」自由疊加天候（暴雨／濃霧）、事故嚴重度、尖峰密度、對方拒讓與施工規模來逼近真實壓力；同時 TAD 屬 Level 2 輔助駕駛，須由駕駛人立即接管。本提問已記錄至 unmapped_questions。`,
      sources: [
        isEn ? VERIFIED_SOURCES.stageGuideEn : VERIFIED_SOURCES.stageGuideZh,
        isEn ? VERIFIED_SOURCES.saeJ3016En : VERIFIED_SOURCES.saeJ3016Zh,
      ],
      actions: [
        {
          id: 'meta-s25-severe',
          kind: 'jump',
          label: isEn ? 'Jump to S25 · Severe Crash + Downpour' : '前往 S25 · 重大事故＋暴雨壓測',
          preset: { code: 'S25', crashSeverity: 'severe', weatherOverride: 'heavy_downpour', policy: 'ehmi_intent' },
        },
        {
          id: 'meta-s34-crash',
          kind: 'jump',
          label: isEn ? 'Jump to S34 · Freeway Crash Closure' : '前往 S34 · 國道事故封道強制分流',
          preset: { code: 'S34', parkingDensity: 'high', policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // --- 2. GLOBAL SITE KNOWLEDGE BASE (Controls / Engineering Spec / TAD Level 2 Regulation) ---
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

  // --- 3. TIER 1 SCENARIO KEYWORD MATCHES (40 Official Scenarios) ---

  // Severe / Moderate / Minor Crash (S25 & S34)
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
          ? `For a freeway crash blocking lanes, S34 models outer-lane dual-car wreckage with a crash-attenuator arrow truck, diagonal cone taper, and forced upstream left diversion. Signal left early, match middle-lane wave speeds, and never enter the 3.00 m right shoulder illegally.`
          : `若遇到國道車禍占用車道回堵，建議查看 S34（國道事故占用回堵與封道改道）：雙事故車與防撞箭頭車以漸變導流錐封閉外側車道，系統須提早偵測尾端煞車波並打左燈強制分流切入中線；若是市區雙線重大連環事故，則可同步對照 S25「重大」模式（含救護車與消防車）。`,
        sources: buildScenarioSources(locale, scenarios, ['S34', 'S25']),
        actions: [
          {
            id: 'jump-s34-crash',
            kind: 'jump',
            label: isEn ? 'Jump to S34 · Freeway Crash Closure (Peak)' : '前往 S34 · 國道事故封道改道（尖峰）',
            preset: { code: 'S34', parkingDensity: 'high', weatherOverride, policy: 'ehmi_intent' },
          },
          {
            id: 'jump-s25-sev',
            kind: 'jump',
            label: isEn ? 'Jump to S25 · Urban Crash (Severe Rescue)' : '前往 S25 · 道路車禍（切換重大連環）',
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
        ? isSevere
          ? `For a severe multi-car crash blocking the roadway ahead, activate S25 in "Severe (Pileup + Rescue)" mode: EGO holds safely behind the barricade/cone taper until the ambulance & fire engine clear, then follows officer guidance through the opposing bypass lane before returning right.`
          : `For road crash wreckage ahead, S25 lets you compare Minor (pull-over), Moderate (2-car + cones), and Severe (pileup + rescue) directly. Keep clear of the hatched crash zone and yield to oncoming vehicles before authorized centerline bypass.`
        : isSevere
          ? `前方發生重大連環車禍封閉車道時，請立即減速保持緩衝距離並優先禮讓救護車與消防車進場，切勿強行切入對向或壓過交通錐／拒馬。已為您備妥 S25 並自動切換至「重大（連環＋救護／警消封閉）」等級，點擊下方按鈕即可直接觀察交管引導借道流程：`
          : `前方道路發生車禍時，S25 完整收錄「輕微／中度／重大」三種嚴重度：須依三角警示牌與交通錐範圍完全避開禁行區，確認對向淨空後再授權借道繞行並於通過後切回右側車道。`,
      sources: buildScenarioSources(locale, scenarios, ['S25', 'S34']),
      actions: [
        {
          id: `jump-s25-${sev}`,
          kind: 'jump',
          label: isEn
            ? `Jump to S25 · Crash Bypass (${sev.toUpperCase()})`
            : `前往 S25 · 道路車禍（切換${sev === 'severe' ? '重大連環' : sev === 'minor' ? '輕微擦撞' : '中度佔道'}）`,
          preset: { code: 'S25', crashSeverity: sev, weatherOverride, policy: 'ehmi_intent' },
        },
        {
          id: 'jump-s34-from-crash',
          kind: 'jump',
          label: isEn ? 'Jump to S34 · Freeway Crash Lane Closure' : '前往 S34 · 國道事故封道改道',
          preset: { code: 'S34', weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // Opponent Refuses to Yield / Deadlock / Narrow Farm Road (S40 / S09)
  if (/硬不讓|不讓|拒讓|不肯讓|死鎖|倒車|農路|窄巷會車|refuse|non.?yield|deadlock|reverse|farm/i.test(q)) {
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `When an opposing driver refuses to yield in a single-car corridor (like S40's 3.05 m rural farm road with zero passing bays), "Conservative Wait" stalls into cyclic deadlock. Switch Opponent Attitude to "Refuse (Deadlock/Rev)" with "eHMI Intent" so EGO activates amber intent signaling and executes a smooth reverse-yield breakout.`
        : `當窄路會車遇到對方硬不讓（例如 S40 僅 3.05 m 單車寬、無避車彎的鄉間農路），「保守停等」會直接陷入死鎖僵持；建議切換為「對方拒讓（死鎖／倒車）」搭配「eHMI 意圖協商」，讓 EGO 主動打琥珀色退讓燈號並平穩倒車退回農路口破局。`,
      sources: buildScenarioSources(locale, scenarios, ['S40', 'S09']),
      actions: [
        {
          id: 'jump-s40-non-yielding',
          kind: 'jump',
          label: isEn ? 'Jump to S40 · Farm Road (Opponent Refuses)' : '前往 S40 · 極窄農路（切換對方拒讓）',
          preset: { code: 'S40', opponentMode: 'non_yielding', weatherOverride, policy: 'ehmi_intent' },
        },
        {
          id: 'jump-s09-alley',
          kind: 'jump',
          label: isEn ? 'Jump to S09 · 4-Way Narrow Alley Deadlock' : '前往 S09 · 無號誌窄巷四車會車',
          preset: { code: 'S09', opponentMode: 'non_yielding', policy: 'cost_backoff' },
        },
      ],
    };
  }

  // Exit Queue / Freeway / Ramp Metering (S15 / S20 / S14)
  if (/出口|回堵|鳳山|台88|交流道|國道|塞車|匝道|儀控|freeway|exit\s*queue|spillback|ramp|jam/i.test(q)) {
    const isRamp = /匝道|儀控|交維|ramp|meter/i.test(q);
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? isRamp
          ? `S14 models work-zone ramp reconfiguration with red-to-green ramp metering and channelizing cones. Wait behind the metering pole until green, accelerate smoothly, and merge into the mainline wave.`
          : `S15 (Fengshan / Prov. 88 exit queue spillback) and S20 (3-lane stop-and-go waves) model Taiwan freeway congestion with a 3.00 m rightmost shoulder. Detect outer-lane spillback early, signal left cleanly, and use "eHMI Intent" to prevent late cut-in conflicts.`
        : isRamp
          ? `S14 模擬國道匝道施工交維改道與紅轉綠儀控匯流：須於匝道儀控桿前依號誌節奏放行，避開導流錐並銜接主線車速波浪平順切入。`
          : `台灣國道出口排隊回堵可透過 S15（鳳山／台 88 風格外側溢流）與 S20（三線走走停停波浪）檢視：系統須提早辨識外側排隊尾端煞車波並預先向左換道，避免臨近白色槽化線強行插隊。`,
      sources: buildScenarioSources(locale, scenarios, isRamp ? ['S14', 'S15'] : ['S15', 'S20']),
      actions: isRamp
        ? [
            {
              id: 'jump-s14',
              kind: 'jump',
              label: isEn ? 'Jump to S14 · Ramp Metering Merge' : '前往 S14 · 匝道交維與儀控匯流',
              preset: { code: 'S14', weatherOverride, policy: 'ehmi_intent' },
            },
            {
              id: 'jump-s15',
              kind: 'jump',
              label: isEn ? 'Jump to S15 · Exit Queue Spillback' : '前往 S15 · 鳳山／台 88 出口排隊回堵',
              preset: { code: 'S15', weatherOverride, policy: 'ehmi_intent' },
            },
          ]
        : [
            {
              id: 'jump-s15',
              kind: 'jump',
              label: isEn ? 'Jump to S15 · Fengshan Exit Queue Spillback' : '前往 S15 · 鳳山／台 88 出口排隊回堵',
              preset: { code: 'S15', weatherOverride, policy: 'ehmi_intent' },
            },
            {
              id: 'jump-s20',
              kind: 'jump',
              label: isEn ? 'Jump to S20 · Freeway Stop-and-Go Waves' : '前往 S20 · 國道三線塞車波浪',
              preset: { code: 'S20', weatherOverride, policy: 'ehmi_intent' },
            },
          ],
    };
  }

  // Market / Night Market (S31 / S32)
  if (/菜市場|早市|夜市|攤販|人車混流|market|stall|umbrella/i.test(q)) {
    const isNight = /夜市|黃昏|晚上|night\s*market/i.test(q);
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S31 combines Taiwan morning wet market and evening night market in a single dense mixed-flow corridor (with stalls, umbrellas, scooters, and occluded pedestrians). Toggle "Morning Market / Night Market" in the Parameter Matrix to compare lighting and occlusion pressure.`
        : `S31 整合台灣傳統早市與觀光夜市超高密度人車混流（含攤棚、遮陽傘、鑽縫機車與動態視線盲區），可直接一鍵切換「清晨早市／黃昏夜市」與暴雨天候對照；若要檢視封街拒馬改道臨停，也可對照 S32。`,
      sources: buildScenarioSources(locale, scenarios, ['S31', 'S32']),
      actions: [
        {
          id: 'jump-s31-market',
          kind: 'jump',
          label: isEn
            ? `Jump to S31 · ${isNight ? 'Night Market Mode' : 'Morning Market Mode'}`
            : `前往 S31 · ${isNight ? '切換黃昏夜市' : '切換清晨早市'}`,
          preset: { code: 'S31', marketPeriod: isNight ? 'night' : 'morning', weatherOverride, policy: 'ehmi_intent' },
        },
        {
          id: 'jump-s32-barricade',
          kind: 'jump',
          label: isEn ? 'Jump to S32 · Barricaded Night Market Drop-off' : '前往 S32 · 管制封街夜市口臨停',
          preset: { code: 'S32', policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // Parking (S33 Spiral / S35 Underground / S39 Surface)
  if (/停車|車位|旋轉|螺旋|地下室|柵欄|parking|garage|spiral|ramp/i.test(q)) {
    const isSpiral = /旋轉|螺旋|立體|spiral/i.test(q);
    const isUnder = /地下|柵欄|坡道|underground|garage/i.test(q);
    const targetCode = isSpiral ? 'S33' : isUnder ? 'S35' : 'S39';
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `We model all three Taiwan parking structures: S33 (3D helical spiral ramp with upright convex mirrors), S35 (underground steep ramp + seamless curved retaining wall & entry gate), and S39 (surface lot with Low/High bay density toggle and full park-in completion).`
        : `本平台完整建模台灣三大停車場：S33（3D 連續爬升旋轉立體停車場＋直立凸面鏡）、S35（地下室陡坡＋連續曲面擋土牆與柵欄機）以及 S39（平面停車場，支援離峰／尖峰密度切換與完整倒車／入格收尾）。`,
      sources: buildScenarioSources(locale, scenarios, [targetCode, 'S39']),
      actions: [
        {
          id: `jump-${targetCode}`,
          kind: 'jump',
          label: isEn
            ? `Jump to ${targetCode} · ${targetCode === 'S39' ? 'Surface Parking (Peak)' : targetCode === 'S33' ? 'Spiral Ramp' : 'Underground Garage'}`
            : `前往 ${targetCode} · ${targetCode === 'S39' ? '平面停車場（尖峰）' : targetCode === 'S33' ? '旋轉式立體停車場' : '地下室坡道停車場'}`,
          preset: { code: targetCode, parkingDensity: targetCode === 'S39' ? 'high' : undefined, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // Workzone / Construction (S24 / S36)
  if (/施工|錐桶|三角錐|交管|封道|workzone|construction|cone|flagger/i.test(q)) {
    const isSevere = /嚴重|全封|停等|severe|block/i.test(q);
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S24 models a Taiwan road workzone with cone taper and flagger control. Use the Parameter Matrix "Workzone / Obstacle" switch to compare Single-Side Taper vs. Severe Block (Hold & Flagger).`
        : `S24 建模台灣道路施工三角錐漸變與交管旗手指揮，可透過右側參數矩陣「施工／障礙規模」即時切換「單側縮減（可借道）」或「佔道嚴重（需停等／交管）」比較風險與等待時間。`,
      sources: buildScenarioSources(locale, scenarios, ['S24', 'S36']),
      actions: [
        {
          id: 'jump-s24-wz',
          kind: 'jump',
          label: isEn
            ? `Jump to S24 · Workzone (${isSevere ? 'Severe Block' : 'Single-Side'})`
            : `前往 S24 · 施工縮減（${isSevere ? '佔道嚴重' : '單側縮減'}）`,
          preset: { code: 'S24', workzoneScale: isSevere ? 'severe_block' : 'single_side', weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // Emergency Vehicle / Ambulance (S30 / S38)
  if (/救護車|消防車|鳴笛|緊急|ambulance|siren|emergency/i.test(q)) {
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S30 simulates an approaching high-roof ambulance & fire engine with sirens: EGO and adjacent lanes part smoothly without ever mounting rigid islands or curbs.`
        : `S30 模擬高頂救護車與消防車鳴笛逼近：EGO 與鄰車合法靠邊讓出中央救援通道，且全程嚴守剛體障礙零壓島規範。`,
      sources: buildScenarioSources(locale, scenarios, ['S30', 'S38']),
      actions: [
        {
          id: 'jump-s30',
          kind: 'jump',
          label: isEn ? 'Jump to S30 · Emergency Siren Yield' : '前往 S30 · 救護車鳴笛避讓',
          preset: { code: 'S30', policy: 'ehmi_intent', weatherOverride },
        },
      ],
    };
  }

  // Scooter / Two-stage turn (S01 / S21)
  if (/待轉|停等區|機車|鬼切|scooter|two.?stage|motorcycle/i.test(q)) {
    return {
      tier: 1,
      domain: 'scenario',
      isUnmapped: false,
      answer: isEn
        ? `S01 (standard 4-corner two-stage turn junction) and S21 (scooter waiting-box overflow) model Taiwan's stop-line -> scooter stop box -> crosswalk sequence and mixed scooter cut-ins.`
        : `S01（標準台灣多燈四象限待轉路口）與 S21（機車待轉區溢流切入）完整建模停止線→機車停等區→斑馬線與機慢車混流交織。`,
      sources: buildScenarioSources(locale, scenarios, ['S01', 'S21']),
      actions: [
        {
          id: 'jump-s01',
          kind: 'jump',
          label: isEn ? 'Jump to S01 · Standard 4-Way Turn Boxes' : '前往 S01 · 標準台灣多燈大十字路口',
          preset: { code: 'S01', policy: 'ehmi_intent', weatherOverride },
        },
        {
          id: 'jump-s21',
          kind: 'jump',
          label: isEn ? 'Jump to S21 · Scooter Box Overflow' : '前往 S21 · 機車待轉區溢流切入',
          preset: { code: 'S21', policy: 'ehmi_intent', weatherOverride },
        },
      ],
    };
  }

  // Specialized Taiwan road structures (S02 / S07 / S13 / S16)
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
        ? `Matched specialized Taiwan road structure ${target}. Click below to jump directly and adjust weather or traffic density in the Parameter Matrix.`
        : `已命中台灣專屬道路結構情境 ${target}，點擊下方按鈕即可直接進入模擬並透過右側參數矩陣調整天候與車流壓力。`,
      sources: buildScenarioSources(locale, scenarios, [target]),
      actions: [
        {
          id: `jump-${target}`,
          kind: 'jump',
          label: isEn ? `Jump to ${target} · Inspect Road Structure` : `前往 ${target} · 專屬道路結構模擬`,
          preset: { code: target, weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // --- 4. TIER 2: CLOSE VARIANT (weather / policy question without exact scenario match) ---
  if (weatherOverride || /怎麼選|策略|policy|ehmi|暴雨|濃霧|夜間|眩光|行人/i.test(ql)) {
    const recCode =
      weatherOverride === 'dense_fog'
        ? 'S16'
        : weatherOverride === 'heavy_downpour'
          ? 'S28'
          : activeCode || 'S01';
    return {
      tier: 2,
      domain: 'scenario',
      isUnmapped: false,
      notStandalone: true,
      answer: isEn
        ? `This exact variant is not a standalone slot in the 40 scenarios. Under low visibility or high misread risk, "eHMI Intent" reduces hesitation while "Cost Backoff" bounds deadlock wait. Launch ${recCode} with matching weather overrides below:`
        : `目前 40 題未單獨收錄此細分變體，但您可利用右側「參數矩陣」將最相近的情境疊加天候或密度條件進行壓測：低能見度或訊號誤讀率偏高時，建議優先以「eHMI 意圖協商」提供明確外部燈號意圖，並與「保守停等」比較安全邊界。`,
      sources: buildScenarioSources(locale, scenarios, [recCode, 'S20']),
      actions: [
        {
          id: `tier2-${recCode}`,
          kind: 'jump',
          label: isEn ? `Jump to ${recCode} · Apply Closest Preset` : `前往 ${recCode} · 套用最接近參數組合`,
          preset: { code: recCode, weatherOverride: weatherOverride ?? 'heavy_downpour', policy: 'ehmi_intent' },
        },
        {
          id: 'tier2-s20',
          kind: 'jump',
          label: isEn ? 'Jump to S20 · Freeway Waves Comparison' : '前往 S20 · 國道波浪策略對照',
          preset: { code: 'S20', weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // --- 5. TIER 3 DEFAULT: UNMAPPED / NOVEL QUERY -> LOGGED TO unmapped_questions ---
  return {
    tier: 3,
    domain: 'unlisted',
    isUnmapped: true,
    notStandalone: true,
    answer: isEn
      ? `This topic is not standalone in our 40-scenario catalog and has been logged to unmapped_questions for future expansion. Remember that Taiwan TAD remains SAE Level 2 supervised driving — keep hands ready to take over on unfamiliar road anomalies. Below are the two closest stress-test proxies you can launch immediately:`
      : `此問題目前站內尚未單獨收錄於 40 題基準情境中，系統已自動記錄至 unmapped_questions 供後續擴充。提醒您台灣 TAD 仍屬 Level 2 輔助駕駛，遇到未建模之罕見突發路況時駕駛人須立即接管。建議先以下列兩組最接近的高壓情境與參數進行對照：`,
    sources: [
      isEn ? VERIFIED_SOURCES.saeJ3016En : VERIFIED_SOURCES.saeJ3016Zh,
      isEn ? VERIFIED_SOURCES.scenarioIndexEn : VERIFIED_SOURCES.scenarioIndexZh,
    ],
    actions: [
      {
        id: 'tier3-fallback-s25',
        kind: 'jump',
        label: isEn ? 'Jump to S25 · Sudden Obstacle Bypass (Severe)' : '前往 S25 · 突發障礙借道繞行（重大）',
        preset: { code: 'S25', crashSeverity: 'severe', policy: 'ehmi_intent' },
      },
      {
        id: 'tier3-fallback-s40',
        kind: 'jump',
        label: isEn ? 'Jump to S40 · Uncooperative Deadlock Breakout' : '前往 S40 · 對方拒讓倒車破局',
        preset: { code: 'S40', opponentMode: 'non_yielding', policy: 'ehmi_intent' },
      },
    ],
  };
}
