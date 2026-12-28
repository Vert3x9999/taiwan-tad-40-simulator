import type {
  Locale,
  ScenarioDeepLinkPreset,
  ScenarioMeta,
  WeatherOverrideMode,
} from '../types/tad';

export interface AiActionChip {
  id: string;
  label: string;
  preset: ScenarioDeepLinkPreset;
}

export interface AiEngineReply {
  tier: 1 | 2 | 3;
  answer: string;
  actions: AiActionChip[];
  isUnmapped: boolean;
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

/**
 * Deterministic 3-Tier Taiwan TAD Assistant Engine:
 * - Tier 1: Direct match to one of the 40 scenarios + 1-click preset deep link
 * - Tier 2: Close composite variant not standalone in the 40 scenarios + 1-2 proxy recommendations with preset overrides
 * - Tier 3: Completely unlisted edge cases (sinkhole, wildlife, rockfall, earthquake) or general TAD/Tesla knowledge + unmapped backlog logging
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

  // Explicit scenario code reference (e.g. "S20", "S15", "S40")
  const codeMatch = q.match(/\b(S(?:0[1-9]|[1-3][0-9]|40))\b/i);
  if (codeMatch) {
    const targetCode = codeMatch[1].toUpperCase();
    const sc = scenarios.find((s) => s.code === targetCode);
    if (sc) {
      const scName = isEn ? sc.name_en || sc.name : sc.name;
      if (targetCode === 'S20') {
        return {
          tier: 1,
          isUnmapped: false,
          answer: isEn
            ? `For S20 (${scName}), prefer "eHMI Intent" or "Cost Backoff": asynchronous 3-lane stop-and-go waves cause frequent tail braking, and an adjacent SUV cuts toward the exit gore. Early headway buffering prevents abrupt braking and cut-in conflicts.`
            : `針對 S20（${scName}），建議優先選用「eHMI 意圖協商」或「成本倒車退讓」策略：三線車道呈錯落煞車波浪，加上鄰線休旅車臨近槽化線強行切入，維持前瞻安全車距與明確讓行訊號可顯著降低急煞與插隊風險。若想看更典型的出口排隊溢流，也可對照 S15（鳳山／台 88 風格）。`,
          actions: [
            {
              id: 'jump-s20-ehmi',
              label: isEn ? 'S20 · Stop-and-Go Waves (eHMI)' : 'S20 · 走走停停波浪（eHMI）',
              preset: { code: 'S20', policy: 'ehmi_intent', weatherOverride },
            },
            {
              id: 'jump-s15-fengshan',
              label: isEn ? 'S15 · Fengshan Exit Queue Spillback' : 'S15 · 鳳山／台 88 出口排隊回堵',
              preset: { code: 'S15', policy: 'ehmi_intent', weatherOverride },
            },
          ],
        };
      }
      return {
        tier: 1,
        isUnmapped: false,
        answer: isEn
          ? `Matched ${targetCode} (${scName}). Use "eHMI Intent" to communicate yielding clearly and minimize P95 wait time, or compare against "Conservative Wait" to inspect deadlock boundaries.`
          : `已命中既有情境 ${targetCode}（${scName}）。建議優先以「eHMI 意圖協商」觀察主動禮讓與最小淨距，並可切換「保守停等防禦」對照死鎖或延遲邊界。`,
        actions: [
          {
            id: `jump-${targetCode}`,
            label: isEn ? `${targetCode} · Open with eHMI` : `${targetCode} · 開啟情境（eHMI）`,
            preset: { code: targetCode, policy: 'ehmi_intent', weatherOverride },
          },
        ],
      };
    }
  }

  // --- TIER 3 CHECK FIRST FOR CLEARLY UNLISTED EDGE CASES (sinkhole, wildlife, rockfall, flood, earthquake, general TAD/Tesla) ---
  const isUnlistedHazard =
    /天坑|坑洞|塌陷|野生動物|動物|山羌|野狗|水鹿|落石|土石流|地震|淹水|積水拋錨|爆胎|逆向飆車|sinkhole|pothole|wildlife|animal|deer|dog|rockfall|landslide|earthquake|flood|blowout/i.test(
      q
    );
  const isMetaUnlistedAsk =
    /沒列在\s*40|未收錄|不在\s*40|冷門|unlisted|outside\s+the\s+40|not\s+in\s+the\s+40/i.test(q);
  const isTadPolicyGeneral =
    /為什麼改叫\s*tad|fsd.*tad|level\s*2|立法院|修法|責任歸屬|買斷|訂閱|月費|車安中心|vscc|法規|legal|subscription/i.test(
      q
    );

  if (isUnlistedHazard) {
    return {
      tier: 3,
      isUnmapped: true,
      answer: isEn
        ? `This hazard (e.g., sinkhole, wildlife dart-out, rockfall, or severe road anomaly) is not yet modeled in the 40-scenario baseline and has been logged to unmapped_questions. Because TAD is a Level 2 supervised system, pure vision may misclassify irregular road collapses or erratic animals—keep hands ready for immediate manual takeover, brake straight before swerving, and check adjacent lanes. You can inspect our closest blind-curve and emergency-bypass proxies below:`
        : `此類突發異常（如路面天坑／塌陷、野生動物突然衝出或落石坍方）目前尚未收錄於 40 題基準情境中，系統已自動記錄至待擴充清單（unmapped_questions）。TAD 仍屬 Level 2 輔助駕駛，純視覺面對不規則路面缺口或非線性竄出動物容易誤判，駕駛人務必保持雙手就位隨時人工接管，優先直線減速確認鄰道淨空再閃避。建議先以最接近的盲彎突發與事故繞道情境檢視安全邊界：`,
      actions: [
        {
          id: 'tier3-s25-severe',
          label: isEn ? 'S25 · Emergency Obstacle Bypass (Severe)' : 'S25 · 突發障礙借道繞行（重大）',
          preset: {
            code: 'S25',
            crashSeverity: 'severe',
            weatherOverride: weatherOverride ?? 'heavy_downpour',
            policy: 'ehmi_intent',
          },
        },
        {
          id: 'tier3-s03-fog',
          label: isEn ? 'S03 · Blind Curve Low-Visibility Hazard' : 'S03 · 盲彎低能見度突發減速',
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
      isUnmapped: true,
      answer: isEn
        ? `When encountering an edge case outside the 40 baseline scenarios (such as sinkholes, wildlife dart-outs, or multi-factor compound hazards), use the right-hand Parameter Matrix (weather, crash severity, traffic density, opponent refusal, workzone scale) to stress-test the closest proxy scenario, and keep in mind TAD is Level 2 requiring immediate driver takeover. Your query is logged to unmapped_questions for future expansion.`
        : `遇到未列於 40 題的突發情境時（例如天坑、野生動物竄出或複合極端氣候），您可以透過右側「參數矩陣」自由組合天候（暴雨／濃霧）、事故嚴重度、尖峰密度、對方拒讓與施工規模來逼近真實壓力；同時請銘記 TAD 屬 Level 2 輔助駕駛，面對非預期路況須由駕駛人立即接管。本提問亦已納入 unmapped_questions 作為後續擴充參考。`,
      actions: [
        {
          id: 'meta-s25-severe',
          label: isEn ? 'S25 · Stress-Test Severe Crash + Rain' : 'S25 · 壓測重大事故＋暴雨',
          preset: { code: 'S25', crashSeverity: 'severe', weatherOverride: 'heavy_downpour', policy: 'ehmi_intent' },
        },
        {
          id: 'meta-s34-crash',
          label: isEn ? 'S34 · Freeway Crash Closure Diversion' : 'S34 · 國道事故封道強制分流',
          preset: { code: 'S34', parkingDensity: 'high', policy: 'ehmi_intent' },
        },
      ],
    };
  }

  if (isTadPolicyGeneral) {
    return {
      tier: 3,
      isUnmapped: false,
      answer: isEn
        ? `In Taiwan, Tesla's FSD (Supervised) follows EU naming as TAD (Tesla Autonomous Driving / supervised Level 2). No Legislative Yuan statute amendment is required because it remains SAE Level 2 — the driver holds full legal responsibility and must supervise continuously. VSCC road-testing requires >= 5,600 km across 4 Taipei/Kaohsiung routes covering 40 weather, geometry, and mixed-traffic dimensions.`
        : `台灣比照歐盟規範將 FSD (Supervised) 稱為 TAD，技術核心相同、仍屬 SAE Level 2 輔助駕駛，因此無須立法院修法，但駕駛人仍負完全責任並須隨時接管。車安中心（VSCC）核定之台北／高雄 4 路線須完成至少 5,600 km 實測，涵蓋天候、複雜路口與汽機車混流等 40 類情境。`,
      actions: [
        {
          id: 'gen-s01',
          label: isEn ? 'S01 · Standard Taiwan 4-Way Core Test' : 'S01 · 台灣標準多燈十字路口核心測試',
          preset: { code: 'S01', policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // --- TIER 1: DIRECT MATCHES TO EXISTING 40 SCENARIOS + PARAMETER PRESETS ---

  // Severe / Moderate / Minor Crash (S25 & S34)
  if (/車禍|事故|追撞|連環|撞車|crash|accident|pileup|collision/i.test(q)) {
    const isSevere = /很嚴重|嚴重|重大|連環|封閉|救護|消防|severe|major|pileup|blocking/i.test(q);
    const isMinor = /輕微|擦撞|故障|靠右|minor|fender/i.test(q);
    const isFreeway = /國道|高速|高架|交流道|freeway|highway/i.test(q);
    const sev = isSevere ? 'severe' : isMinor ? 'minor' : 'moderate';
    if (isFreeway) {
      return {
        tier: 1,
        isUnmapped: false,
        answer: isEn
          ? `For a freeway crash blocking lanes, S34 models outer-lane dual-car wreckage with a crash-attenuator arrow truck, diagonal cone taper, and forced upstream left diversion. Signal left early, match middle-lane wave speeds, and never enter the 3.00 m right shoulder illegally.`
          : `若遇到國道車禍占用車道回堵，建議查看 S34（國道事故占用回堵與封道改道）：雙事故車與防撞箭頭車以漸變導流錐封閉外側車道，系統須提早偵測尾端煞車波並打左燈強制分流切入中線；若是市區雙線重大連環事故，則可同步對照 S25「重大」模式（含救護車與消防車）。`,
        actions: [
          {
            id: 'jump-s34-crash',
            label: isEn ? 'S34 · Freeway Crash Closure (Peak)' : 'S34 · 國道事故封道改道（尖峰）',
            preset: { code: 'S34', parkingDensity: 'high', weatherOverride, policy: 'ehmi_intent' },
          },
          {
            id: 'jump-s25-sev',
            label: isEn ? 'S25 · Urban Crash (Severe Rescue)' : 'S25 · 道路車禍（切換重大連環）',
            preset: { code: 'S25', crashSeverity: 'severe', weatherOverride, policy: 'ehmi_intent' },
          },
        ],
      };
    }
    return {
      tier: 1,
      isUnmapped: false,
      answer: isEn
        ? isSevere
          ? `For a severe multi-car crash blocking the roadway ahead, activate S25 in "Severe (Pileup + Rescue)" mode: EGO holds safely behind the barricade/cone taper until the ambulance & fire engine clear, then follows officer guidance through the opposing bypass lane before returning right.`
          : `For road crash wreckage ahead, S25 lets you compare Minor (pull-over), Moderate (2-car + cones), and Severe (pileup + rescue) directly. Keep clear of the hatched crash zone and yield to oncoming vehicles before authorized centerline bypass.`
        : isSevere
          ? `前方發生重大連環車禍封閉車道時，請立即減速保持緩衝距離並優先禮讓救護車與消防車進場，切勿強行切入對向或壓過交通錐／拒馬。已為您備妥 S25 並自動切換至「重大（連環＋救護／警消封閉）」等級，點擊下方按鈕即可直接觀察交管引導借道流程：`
          : `前方道路發生車禍時，S25 完整收錄「輕微／中度／重大」三種嚴重度：須依三角警示牌與交通錐範圍完全避開禁行區，確認對向淨空後再授權借道繞行並於通過後切回右側車道。`,
      actions: [
        {
          id: `jump-s25-${sev}`,
          label: isEn
            ? `S25 · Crash Bypass (${sev.toUpperCase()})`
            : `S25 · 道路車禍（切換${sev === 'severe' ? '重大連環' : sev === 'minor' ? '輕微擦撞' : '中度佔道'}）`,
          preset: { code: 'S25', crashSeverity: sev, weatherOverride, policy: 'ehmi_intent' },
        },
        {
          id: 'jump-s34-from-crash',
          label: isEn ? 'S34 · Freeway Crash Lane Closure' : 'S34 · 國道事故封道改道',
          preset: { code: 'S34', weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // Opponent Refuses to Yield / Deadlock / Narrow Farm Road (S40 / S09)
  if (/硬不讓|不讓|拒讓|不肯讓|死鎖|倒車|農路|窄巷會車|refuse|non.?yield|deadlock|reverse|farm/i.test(q)) {
    return {
      tier: 1,
      isUnmapped: false,
      answer: isEn
        ? `When an opposing driver refuses to yield in a single-car corridor (like S40's 3.05 m rural farm road with zero passing bays), "Conservative Wait" stalls into cyclic deadlock. Switch Opponent Attitude to "Refuse (Deadlock/Rev)" with "eHMI Intent" so EGO activates amber intent signaling and executes a smooth reverse-yield breakout back to the road mouth.`
        : `當窄路會車遇到對方硬不讓（例如 S40 僅 3.05 m 單車寬、無避車彎的鄉間農路），「保守停等」會直接陷入死鎖僵持；建議切換為「對方拒讓（死鎖／倒車）」搭配「eHMI 意圖協商」，讓 EGO 主動打琥珀色退讓燈號並平穩倒車退回農路口破局。`,
      actions: [
        {
          id: 'jump-s40-non-yielding',
          label: isEn ? 'S40 · Farm Road (Opponent Refuses)' : 'S40 · 極窄農路（切換對方拒讓）',
          preset: { code: 'S40', opponentMode: 'non_yielding', weatherOverride, policy: 'ehmi_intent' },
        },
        {
          id: 'jump-s09-alley',
          label: isEn ? 'S09 · 4-Way Narrow Alley Deadlock' : 'S09 · 無號誌窄巷四車會車',
          preset: { code: 'S09', opponentMode: 'non_yielding', policy: 'cost_backoff' },
        },
      ],
    };
  }

  // Fengshan / Prov. 88 Exit Queue Spillback & Highway Stop-and-Go / Ramp Metering (S15 / S20 / S14)
  if (/鳳山|台\s*88|下交流道|出口排隊|排隊回堵|回堵|塞車|插隊|波浪|儀控|匝道|fengshan|exit\s*queue|spillback|jam|cut.?in|meter|ramp/i.test(q)) {
    const isMeter = /儀控|交維|匯流|上匝道|meter|merge|ramp\s*work/i.test(q);
    const isFengshan = /鳳山|台\s*88|下交流道|出口排隊|排隊回堵|fengshan|spillback/i.test(q);
    if (isMeter) {
      return {
        tier: 1,
        isUnmapped: false,
        answer: isEn
          ? `S14 models Taiwan ramp work-zone cone channelization and ramp-metering cadence: EGO holds at the red meter pulse, launches on green, and merges smoothly into staggered mainline wave speeds beside a 3.00 m right shoulder.`
          : `S14 模擬台灣國道匝道交維導流錐改道與儀控號誌節奏：EGO 於紅燈儀控線停等、綠燈亮起後平順加速並匹配主線錯落波浪匯入，全線保留最右側 3.00 m 路肩。`,
        actions: [
          {
            id: 'jump-s14',
            label: isEn ? 'S14 · Ramp Metering Merge' : 'S14 · 匝道交維切換與儀控匯流',
            preset: { code: 'S14', policy: 'ehmi_intent', weatherOverride },
          },
        ],
      };
    }
    return {
      tier: 1,
      isUnmapped: false,
      answer: isEn
        ? isFengshan
          ? `S15 recreates the Fengshan / Prov. 88 exit queue spillback: slow outer-lane exit traffic cascades tail brake waves onto the mainline. Use "eHMI Intent" to execute an early left lane change past the queue tail while guarding against late cut-ins.`
          : `For freeway stop-and-go congestion and exit cut-ins, compare S20 (asynchronous 3-lane braking waves) and S15 (Fengshan / Prov. 88 exit queue spillback). "eHMI Intent" with peak density highlights early speed matching and safe anti-cut-in headway.`
        : isFengshan
          ? `S15 還原鳳山／台 88 風格下交流道排隊回堵：外側 4 車出口陣列溢流至主線並產生尾端連鎖煞車波，建議以「eHMI 意圖協商」提早向左變道避開回堵，同時防範鄰線臨近槽化線強行插隊。`
          : `面對國道出口回堵與三線走走停停煞車波浪，建議優先使用「eHMI 意圖協商」提早維持緩衝距離與換道時機，並可同時對照 S15（鳳山出口排隊溢流）與 S20（三線塞車波浪插隊）。`,
      actions: [
        {
          id: 'jump-s15',
          label: isEn ? 'S15 · Fengshan Exit Queue Spillback' : 'S15 · 鳳山／台 88 出口排隊回堵',
          preset: { code: 'S15', parkingDensity: 'high', weatherOverride, policy: 'ehmi_intent' },
        },
        {
          id: 'jump-s20',
          label: isEn ? 'S20 · 3-Lane Stop-and-Go Waves' : 'S20 · 國道三線塞車走走停停波浪',
          preset: { code: 'S20', parkingDensity: 'high', weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // Parking Lots (S39 / S33 / S35)
  if (/停車場|停車|車格|旋轉|地下室|倒車出庫|parking|spiral|garage|lot/i.test(q)) {
    const isSpiral = /旋轉|螺旋|立體|spiral/i.test(q);
    const isUnderground = /地下|b1|柵欄|underground|garage/i.test(q);
    const isHigh = /尖峰|很多|滿|high|busy|crowded/i.test(q);
    const target = isSpiral ? 'S33' : isUnderground ? 'S35' : 'S39';
    return {
      tier: 1,
      isUnmapped: false,
      answer: isEn
        ? `Matched Taiwan parking scenario ${target}. On S39 you can toggle Low (25%) vs High (75%) bay occupancy live to compare backing blind spots and pedestrian dart-outs.`
        : `已對應台灣停車場情境 ${target}。在平面停車場 S39 還可直接切換「車很少（離峰 25%）」與「車很多（尖峰 75%）」車格密度，觀察鄰車倒車盲區與購物行人突穿壓力。`,
      actions: [
        {
          id: `jump-${target}`,
          label: isEn
            ? `${target} · ${isSpiral ? 'Spiral Ramp' : isUnderground ? 'Underground B1' : 'Surface Lot'} (${isHigh ? 'High' : 'Low'})`
            : `${target} · ${isSpiral ? '旋轉立體停車場' : isUnderground ? '地下室坡道' : '平面停車場'}${target === 'S39' ? (isHigh ? '（尖峰 75%）' : '（離峰 25%）') : ''}`,
          preset: {
            code: target,
            parkingDensity: isHigh ? 'high' : 'low',
            policy: 'ehmi_intent',
          },
        },
      ],
    };
  }

  // Market / Night Market / Crowd (S31 / S32)
  if (/菜市場|早市|夜市|攤販|遮陽傘|market|vendor|umbrella|crowd/i.test(q)) {
    const isNight = /夜市|晚上|黃昏|night|evening/i.test(q);
    const isCompositeRain = Boolean(weatherOverride && weatherOverride !== 'clear_dry');
    return {
      tier: isCompositeRain ? 2 : 1,
      isUnmapped: false,
      answer: isEn
        ? isCompositeRain
          ? `A wet/night market combined with ${weatherOverride === 'heavy_downpour' ? 'heavy downpour' : 'dense fog'} is not a separate standalone slot in the 40 scenarios, so we recommend launching S31 with live Night/Weather overrides in the Parameter Matrix to evaluate reduced friction and severe occlusion.`
          : `S31 consolidates Taiwan morning wet market and evening night market ultra-dense mixed flow (10 stalls, 8 umbrellas, 8 scooters, 15 VRUs in a 4.20 m corridor). Toggle Morning/Night directly to compare lighting and occlusion.`
        : isCompositeRain
          ? `目前 40 題未單獨收錄「市集混流疊加極端天候」獨立子題，但可直接在最接近的 S31（傳統早市／觀光夜市）套用「${isNight ? '黃昏夜市' : '清晨早市'}＋${weatherOverride === 'heavy_downpour' ? '暴雨' : '濃霧'}」參數組合，即時檢視濕滑煞停距離與傘陣遮擋盲區：`
          : `S31 整合台灣傳統早市與觀光夜市高壓混流（4.20 m 淨寬含 10 攤位、8 傘、8 機車、15 位行人與嬰兒車／輪椅），並支援一鍵切換清晨早市與黃昏夜市光照。`,
      actions: [
        {
          id: 'jump-s31',
          label: isEn
            ? `S31 · ${isNight ? 'Night' : 'Morning'} Market${weatherOverride ? ' + Weather' : ''}`
            : `S31 · ${isNight ? '黃昏夜市' : '清晨早市'}${weatherOverride === 'heavy_downpour' ? '＋暴雨' : weatherOverride === 'dense_fog' ? '＋濃霧' : ''}`,
          preset: {
            code: 'S31',
            marketPeriod: isNight ? 'night' : 'morning',
            weatherOverride,
            policy: 'ehmi_intent',
          },
        },
      ],
    };
  }

  // Workzone / Double Parking / Dooring (S24 / S27 / S28)
  if (/施工|圍籬|交管|併排|違停|開門殺|workzone|construction|double.?park|dooring/i.test(q)) {
    const isSevere = /嚴重|封閉|停等|雙向|severe|heavy/i.test(q);
    const isDouble = /併排|違停|開門殺|double.?park|dooring/i.test(q);
    const target = isDouble ? 'S27' : 'S24';
    return {
      tier: 1,
      isUnmapped: false,
      answer: isEn
        ? `Matched ${target} (${isDouble ? 'double-parking detour' : 'workzone single-lane shuttle'}). Use the Workzone / Obstacle Scale switch in the right panel to toggle between Single-Side Taper and Severe Block (Hold & Flagger).`
        : `已對應 ${target}（${isDouble ? '違規併排臨停跨越中線會車' : '道路施工圍籬縮減為單線輪放'}）。您可在右側「施工／障礙規模」直接切換「單側縮減（可借道）」或「佔道嚴重（需停等／交管）」即時比較等待與淨距變化。`,
      actions: [
        {
          id: `jump-${target}`,
          label: isEn
            ? `${target} · ${isSevere ? 'Severe Block' : 'Single-Side Taper'}`
            : `${target} · ${isSevere ? '佔道嚴重（需停等）' : '單側縮減（可借道）'}`,
          preset: {
            code: target,
            workzoneScale: isSevere ? 'severe_block' : 'single_side',
            weatherOverride,
            policy: isSevere ? 'cost_backoff' : 'ehmi_intent',
          },
        },
      ],
    };
  }

  // Ambulance / Fire / Emergency (S30), Two-Stage Turn / Scooter (S01 / S21), Bridge (S02), Tunnel (S07), Slope (S16)
  if (/救護車|消防車|鳴笛|緊急|ambulance|siren|emergency/i.test(q)) {
    return {
      tier: 1,
      isUnmapped: false,
      answer: isEn
        ? `S30 simulates an approaching high-roof ambulance & fire engine with sirens: EGO and adjacent lanes part smoothly without ever mounting rigid islands or curbs.`
        : `S30 模擬高頂救護車與消防車鳴笛逼近：EGO 與鄰車合法靠邊讓出中央救援通道，且全程嚴守剛體障礙零壓島規範。`,
      actions: [
        {
          id: 'jump-s30',
          label: isEn ? 'S30 · Emergency Siren Yield' : 'S30 · 救護車鳴笛避讓',
          preset: { code: 'S30', policy: 'ehmi_intent', weatherOverride },
        },
      ],
    };
  }

  if (/待轉|停等區|機車|鬼切|scooter|two.?stage|motorcycle/i.test(q)) {
    return {
      tier: 1,
      isUnmapped: false,
      answer: isEn
        ? `S01 (standard 4-corner two-stage turn junction) and S21 (scooter waiting-box overflow) model Taiwan's stop-line -> scooter stop box -> crosswalk sequence and mixed scooter cut-ins.`
        : `S01（標準台灣多燈四象限待轉路口）與 S21（機車待轉區溢流切入）完整建模停止線→機車停等區→斑馬線與機慢車混流交織。`,
      actions: [
        {
          id: 'jump-s01',
          label: isEn ? 'S01 · Standard 4-Way Turn Boxes' : 'S01 · 標準台灣多燈大十字路口',
          preset: { code: 'S01', policy: 'ehmi_intent', weatherOverride },
        },
        {
          id: 'jump-s21',
          label: isEn ? 'S21 · Scooter Box Overflow' : 'S21 · 機車待轉區溢流切入',
          preset: { code: 'S21', policy: 'ehmi_intent', weatherOverride },
        },
      ],
    };
  }

  if (/橋|里嶺|側風|隧道|山坡|陡坡|圓環|bridge|tunnel|slope|hill|roundabout/i.test(q)) {
    const target = /隧道|tunnel/i.test(q)
      ? 'S07'
      : /山坡|陡坡|slope|hill/i.test(q)
        ? 'S16'
        : /圓環|roundabout/i.test(q)
          ? 'S13'
          : 'S02';
    return {
      tier: 1,
      isUnmapped: false,
      answer: isEn
        ? `Matched specialized Taiwan road structure ${target}. Click below to jump directly and adjust weather or traffic density in the Parameter Matrix.`
        : `已命中台灣專屬道路結構情境 ${target}，點擊下方按鈕即可直接進入模擬並透過右側參數矩陣調整天候與車流壓力。`,
      actions: [
        {
          id: `jump-${target}`,
          label: isEn ? `${target} · Inspect Road Structure` : `${target} · 前往專屬道路結構模擬`,
          preset: { code: target, weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // --- TIER 2: CLOSE VARIANT (e.g. weather/policy question without exact scenario match) ---
  if (weatherOverride || /怎麼選|策略|policy|eHMI|暴雨|濃霧|夜間|眩光|行人/i.test(ql)) {
    const recCode =
      weatherOverride === 'dense_fog'
        ? 'S16'
        : weatherOverride === 'heavy_downpour'
          ? 'S28'
          : activeCode || 'S01';
    return {
      tier: 2,
      isUnmapped: false,
      answer: isEn
        ? `This exact variant is not a standalone slot in the 40 scenarios. Under low visibility or high misread risk, "eHMI Intent" reduces hesitation while "Cost Backoff" bounds deadlock wait. Try launching ${recCode} with matching weather/density overrides below:`
        : `目前 40 題未單獨收錄此細分變體，但您可利用右側「參數矩陣」將最相近的情境疊加天候或密度條件進行壓測：低能見度或訊號誤讀率偏高時，建議優先以「eHMI 意圖協商」提供明確外部燈號意圖，並與「保守停等」比較安全邊界。`,
      actions: [
        {
          id: `tier2-${recCode}`,
          label: isEn ? `${recCode} · Apply Closest Preset` : `${recCode} · 套用最接近參數組合`,
          preset: { code: recCode, weatherOverride: weatherOverride ?? 'heavy_downpour', policy: 'ehmi_intent' },
        },
        {
          id: 'tier2-s20',
          label: isEn ? 'S20 · Freeway Waves Comparison' : 'S20 · 國道波浪策略對照',
          preset: { code: 'S20', weatherOverride, policy: 'ehmi_intent' },
        },
      ],
    };
  }

  // --- TIER 3 DEFAULT: UNMAPPED / NOVEL QUERY -> LOGGED TO unmapped_questions ---
  return {
    tier: 3,
    isUnmapped: true,
    answer: isEn
      ? `This topic is not directly mapped to a standalone slot in the 40-scenario catalog and has been logged to unmapped_questions for future scenario expansion. Remember that Taiwan TAD remains SAE Level 2 supervised driving — keep hands ready to take over on unfamiliar road anomalies. Below are the two closest stress-test proxies you can launch immediately:`
      : `此提問尚未對應到既有 40 題的單一專屬情境，系統已自動記錄至待擴充清單（unmapped_questions）供後續擴充。提醒您台灣 TAD 仍屬 Level 2 輔助駕駛，遇到未建模之罕見突發路況時駕駛人須立即接管。建議先以下列兩組最接近的高壓情境與參數進行對照：`,
    actions: [
      {
        id: 'tier3-fallback-s25',
        label: isEn ? 'S25 · Sudden Obstacle Bypass (Severe)' : 'S25 · 突發障礙借道繞行（重大）',
        preset: { code: 'S25', crashSeverity: 'severe', policy: 'ehmi_intent' },
      },
      {
        id: 'tier3-fallback-s40',
        label: isEn ? 'S40 · Uncooperative Deadlock Breakout' : 'S40 · 對方拒讓倒車破局',
        preset: { code: 'S40', opponentMode: 'non_yielding', policy: 'ehmi_intent' },
      },
    ],
  };
}
