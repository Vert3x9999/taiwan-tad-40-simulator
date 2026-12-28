import type {
  CameraMode,
  CrashSeverityMode,
  EhmiOverrideMode,
  Locale,
  LoopMode,
  MarketPeriod,
  OpponentMode,
  ParkingDensityMode,
  PolicyId,
  ScenarioDeepLinkPreset,
  WeatherOverrideMode,
  WorkzoneScaleMode,
} from '../types/tad';
import type { AiActionCard } from '../data/siteKnowledgeBase';

export interface ParsedNlParams {
  /** Valid scenario code in S01..S40 if explicitly mentioned */
  code?: string;
  /** Out-of-range scenario codes mentioned by user (e.g. S00, S43, S47) for honest correction */
  invalidCodes: string[];
  policy?: PolicyId;
  weatherOverride?: WeatherOverrideMode;
  marketPeriod?: MarketPeriod;
  crashSeverity?: CrashSeverityMode;
  parkingDensity?: ParkingDensityMode;
  opponentMode?: OpponentMode;
  workzoneScale?: WorkzoneScaleMode;
  /** Raw parsed detection rate in [0, 1] before slider clamping */
  detectRateRaw?: number;
  /** Slider-clamped detection rate in [0.10, 1.00] */
  detectRate?: number;
  detectRateClamped: boolean;
  /** Raw parsed misread rate in [0, 1] before slider clamping */
  misreadRateRaw?: number;
  /** Slider-clamped misread rate in [0.00, 0.50] */
  misreadRate?: number;
  misreadRateClamped: boolean;
  ehmiOverride?: EhmiOverrideMode;
  cameraMode?: CameraMode;
  obb?: boolean;
  lanes?: boolean;
  occlusion?: boolean;
  meters?: boolean;
  autoSlowMo?: boolean;
  pauseForFrameStep?: boolean;
  loopMode?: LoopMode;
  /** True when at least one actionable parameter, layer, playback mode, or valid code was extracted */
  hasActionableParams: boolean;
  /** Count of extracted parameter axes (excluding code alone) */
  paramCount: number;
}

function parseUnitProbability(rawNum: string, isPercent: boolean): number | undefined {
  const n = Number.parseFloat(rawNum);
  if (!Number.isFinite(n) || n < 0) return undefined;
  if (isPercent || n > 1.0) {
    return n <= 100 ? n / 100 : n / 100;
  }
  return n;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Extract explicit numeric parameters (detectRate, misreadRate, eHMI override)
 * and semantic environment / layer / playback parameters from Chinese or English natural language.
 */
export function parseNaturalLanguageParams(rawQuery: string): ParsedNlParams {
  const q = rawQuery.trim();
  const out: ParsedNlParams = {
    invalidCodes: [],
    detectRateClamped: false,
    misreadRateClamped: false,
    hasActionableParams: false,
    paramCount: 0,
  };
  if (!q) return out;

  // 1. Extract valid (S01..S40) and out-of-range (e.g. S00, S41..S99, S100+) scenario codes
  const allCodeMatches = [...q.matchAll(/\bS(\d{1,3})\b/gi)];
  const seenInvalid = new Set<string>();
  for (const m of allCodeMatches) {
    const num = Number.parseInt(m[1], 10);
    const norm = num < 10 ? `S0${num}` : `S${num}`;
    if (num >= 1 && num <= 40) {
      if (!out.code) out.code = norm;
    } else if (!seenInvalid.has(norm)) {
      seenInvalid.add(norm);
      out.invalidCodes.push(norm);
    }
  }

  // 2. Numeric Detection Rate (e.g., "偵測率 0.2", "偵測率調成 0.20", "detect rate 20%")
  const detectMatch = q.match(
    /(?:偵測率|偵側率|detect(?:ion)?\s*rate)[^0-9.%]{0,12}(\d+(?:\.\d+)?)\s*(%|％)?/i
  );
  if (detectMatch) {
    const prob = parseUnitProbability(detectMatch[1], Boolean(detectMatch[2]));
    if (prob !== undefined) {
      out.detectRateRaw = round2(prob);
      const clamped = Math.max(0.1, Math.min(1.0, prob));
      out.detectRate = round2(clamped);
      out.detectRateClamped = Math.abs(clamped - prob) > 0.005;
      out.paramCount += 1;
    }
  }

  // 3. Numeric Misread Rate (e.g., "誤讀率 0.85", "誤判率調到 85%", "misread rate 0.4")
  const misreadMatch = q.match(
    /(?:誤讀率|誤判率|misread\s*rate)[^0-9.%]{0,12}(\d+(?:\.\d+)?)\s*(%|％)?/i
  );
  if (misreadMatch) {
    const prob = parseUnitProbability(misreadMatch[1], Boolean(misreadMatch[2]));
    if (prob !== undefined) {
      out.misreadRateRaw = round2(prob);
      const clamped = Math.max(0.0, Math.min(0.5, prob));
      out.misreadRate = round2(clamped);
      out.misreadRateClamped = Math.abs(clamped - prob) > 0.005;
      out.paramCount += 1;
    }
  }

  // 4. eHMI Override (on / off / auto)
  if (
    /(?:強制\s*關|關閉|關掉|不開|停用)\s*ehmi|ehmi\s*(?:覆寫)?\s*[:：=]?\s*(?:關|關閉|off)|force\s+ehmi\s+off/i.test(
      q
    )
  ) {
    out.ehmiOverride = 'off';
    out.paramCount += 1;
  } else if (
    /(?:強制\s*開|開啟|打開|開)\s*ehmi|ehmi\s*(?:覆寫)?\s*[:：=]?\s*(?:開|開啟|on)|force\s+ehmi\s+on/i.test(
      q
    )
  ) {
    out.ehmiOverride = 'on';
    out.paramCount += 1;
  } else if (/ehmi\s*(?:覆寫)?\s*[:：=]?\s*(?:自動|auto)/i.test(q)) {
    out.ehmiOverride = 'auto';
    out.paramCount += 1;
  }

  // 5. Weather Override
  if (/暴雨|豪雨|大雨|downpour|heavy\s*rain/i.test(q)) {
    out.weatherOverride = 'heavy_downpour';
    out.paramCount += 1;
  } else if (/濃霧|起霧|大霧|dense\s*fog|foggy/i.test(q)) {
    out.weatherOverride = 'dense_fog';
    out.paramCount += 1;
  } else if (/晴朗|晴天|clear\s*dry|sunny/i.test(q)) {
    out.weatherOverride = 'clear_dry';
    out.paramCount += 1;
  }

  // 6. Market Period
  if (/夜市|黃昏夜市|night\s*market/i.test(q)) {
    out.marketPeriod = 'night';
    out.paramCount += 1;
  } else if (/早市|清晨早市|morning\s*market/i.test(q)) {
    out.marketPeriod = 'morning';
    out.paramCount += 1;
  }

  // 7. Crash Severity
  if (/重大事故|嚴重事故|重大車禍|很嚴重.*車禍|重大連環|連環事故|severe\s*(?:crash|accident)/i.test(q) || (/(?:車禍|事故|S25|S34)/i.test(q) && /重大|嚴重|severe/i.test(q))) {
    out.crashSeverity = 'severe';
    out.paramCount += 1;
  } else if (/輕微事故|輕微車禍|輕微擦撞|minor\s*(?:crash|accident)/i.test(q) || (/(?:車禍|事故|S25|S34)/i.test(q) && /輕微|擦撞|minor/i.test(q))) {
    out.crashSeverity = 'minor';
    out.paramCount += 1;
  } else if (/中度事故|中度車禍|moderate\s*(?:crash|accident)/i.test(q) || (/(?:車禍|事故|S25|S34)/i.test(q) && /中度|moderate/i.test(q))) {
    out.crashSeverity = 'moderate';
    out.paramCount += 1;
  }

  // 8. Traffic / Parking Density
  if (/離峰|車很少|車少|稀疏車流|low\s*density|off.?peak/i.test(q)) {
    out.parkingDensity = 'low';
    out.paramCount += 1;
  } else if (/尖峰|車很多|高密度車流|擁擠車潮|high\s*density|peak\s*(?:traffic|lot|density)/i.test(q)) {
    out.parkingDensity = 'high';
    out.paramCount += 1;
  }

  // 9. Opponent Attitude
  if (/拒讓|硬不讓|不肯讓|不讓|不配合|non.?yield|refus(?:e|es|ing)/i.test(q)) {
    out.opponentMode = 'non_yielding';
    out.paramCount += 1;
  } else if (/對方配合|配合讓行|yielding\s*opponent/i.test(q)) {
    out.opponentMode = 'yielding';
    out.paramCount += 1;
  }

  // 10. Workzone Scale
  if (/佔道嚴重|嚴重施工|封道施工|severe\s*block/i.test(q)) {
    out.workzoneScale = 'severe_block';
    out.paramCount += 1;
  } else if (/單側縮減|single.?side/i.test(q)) {
    out.workzoneScale = 'single_side';
    out.paramCount += 1;
  }

  // 11. Negotiation Policy
  if (/固定路權|固定規則|fixed_priority|fixed\s*priority/i.test(q)) {
    out.policy = 'fixed_priority';
    out.paramCount += 1;
  } else if (/保守停等|保守等待|conservative_wait|conservative\s*wait/i.test(q)) {
    out.policy = 'conservative_wait';
    out.paramCount += 1;
  } else if (/成本倒車|成本退讓|cost_backoff|cost\s*backoff/i.test(q)) {
    out.policy = 'cost_backoff';
    out.paramCount += 1;
  } else if (/ehmi\s*(?:意圖)?協商|ehmi_intent|ehmi\s*intent/i.test(q)) {
    out.policy = 'ehmi_intent';
    out.paramCount += 1;
  }

  // 12. Visual Layers (OBB, Blind Spots, Metric Rulers, Lanes)
  if (/(?:關|關閉|隱藏|off)\s*(?:掉)?\s*(?:obb|碰撞框|包圍盒)|(?:obb|碰撞框)\s*(?:關|關閉|off)/i.test(q)) {
    out.obb = false;
    out.paramCount += 1;
  } else if (/\bobb\b|碰撞框|有向包圍盒/i.test(q)) {
    out.obb = true;
    out.paramCount += 1;
  }

  if (/(?:關|關閉|隱藏)\s*(?:視線盲區|盲區|遮擋扇形)/i.test(q)) {
    out.occlusion = false;
    out.paramCount += 1;
  } else if (/(?:開|開啟|打開|顯示)\s*(?:視線盲區|盲區|遮擋扇形)/i.test(q)) {
    out.occlusion = true;
    out.paramCount += 1;
  }

  if (/(?:關|關閉|隱藏)\s*(?:公尺標尺|標尺)/i.test(q)) {
    out.meters = false;
    out.paramCount += 1;
  } else if (/(?:開|開啟|打開|顯示)\s*(?:公尺標尺|標尺)/i.test(q)) {
    out.meters = true;
    out.paramCount += 1;
  }

  // 13. Camera Mode
  if (/fsd\s*視角|追尾視角|切(?:換)?(?:到|至)?\s*fsd|switch\s+to\s+fsd/i.test(q)) {
    out.cameraMode = 'fsd';
    out.paramCount += 1;
  } else if (/2\.5d\s*視角|切(?:換)?(?:到|至)?\s*2\.5d/i.test(q)) {
    out.cameraMode = '2.5d';
    out.paramCount += 1;
  } else if (/2d\s*視角|平面圖視角|切(?:換)?(?:到|至)?\s*2d/i.test(q)) {
    out.cameraMode = '2d';
    out.paramCount += 1;
  }

  // 14. Playback Controls (Auto Slow-Mo, Frame-Stepping Pause, Loop Mode)
  if (/衝突慢播|慢播|慢動作|0\.5x|slow.?mo/i.test(q)) {
    out.autoSlowMo = true;
    out.paramCount += 1;
  }
  if (/逐幀|一幀一幀|定格|暫停細看|frame\s*step|step\s*frame/i.test(q)) {
    out.pauseForFrameStep = true;
    out.paramCount += 1;
  }
  if (/衝突段循環|鎖定衝突|conflict\s*loop/i.test(q)) {
    out.loopMode = 'conflict';
    out.paramCount += 1;
  } else if (/單次停住|播完停住|loop\s*once/i.test(q)) {
    out.loopMode = 'once';
    out.paramCount += 1;
  }

  out.hasActionableParams = Boolean(out.code || out.paramCount > 0);
  return out;
}

/**
 * Convert extracted NL parameters into an atomic ScenarioDeepLinkPreset and a concise one-click action card.
 */
export function buildCompoundPresetAction(
  parsed: ParsedNlParams,
  locale: Locale,
  targetCode: string,
  overrides?: Partial<ScenarioDeepLinkPreset>,
  customId?: string
): AiActionCard {
  const isEn = locale === 'en';
  const preset: ScenarioDeepLinkPreset = {
    code: targetCode,
    ...(parsed.policy ? { policy: parsed.policy } : {}),
    ...(parsed.weatherOverride ? { weatherOverride: parsed.weatherOverride } : {}),
    ...(parsed.marketPeriod ? { marketPeriod: parsed.marketPeriod } : {}),
    ...(parsed.crashSeverity ? { crashSeverity: parsed.crashSeverity } : {}),
    ...(parsed.parkingDensity ? { parkingDensity: parsed.parkingDensity } : {}),
    ...(parsed.opponentMode ? { opponentMode: parsed.opponentMode } : {}),
    ...(parsed.workzoneScale ? { workzoneScale: parsed.workzoneScale } : {}),
    ...(parsed.detectRate !== undefined ? { detectRate: parsed.detectRate } : {}),
    ...(parsed.misreadRate !== undefined ? { misreadRate: parsed.misreadRate } : {}),
    ...(parsed.ehmiOverride ? { ehmiOverride: parsed.ehmiOverride } : {}),
    ...(parsed.cameraMode ? { cameraMode: parsed.cameraMode } : {}),
    ...(parsed.obb !== undefined ? { obb: parsed.obb } : {}),
    ...(parsed.lanes !== undefined ? { lanes: parsed.lanes } : {}),
    ...(parsed.occlusion !== undefined ? { occlusion: parsed.occlusion } : {}),
    ...(parsed.meters !== undefined ? { meters: parsed.meters } : {}),
    ...(parsed.autoSlowMo !== undefined ? { autoSlowMo: parsed.autoSlowMo } : {}),
    ...(parsed.pauseForFrameStep !== undefined ? { pauseForFrameStep: parsed.pauseForFrameStep } : {}),
    ...(parsed.loopMode ? { loopMode: parsed.loopMode } : {}),
    ...overrides,
  };

  const chips: string[] = [];
  if (preset.crashSeverity) {
    chips.push(
      isEn
        ? preset.crashSeverity === 'severe'
          ? 'Severe Crash'
          : preset.crashSeverity === 'minor'
            ? 'Minor Crash'
            : 'Moderate Crash'
        : preset.crashSeverity === 'severe'
          ? '重大事故'
          : preset.crashSeverity === 'minor'
            ? '輕微事故'
            : '中度事故'
    );
  }
  if (preset.opponentMode === 'non_yielding') {
    chips.push(isEn ? 'Opponent Refuses' : '對方拒讓');
  } else if (preset.opponentMode === 'yielding') {
    chips.push(isEn ? 'Yielding' : '對方配合');
  }
  if (preset.weatherOverride && preset.weatherOverride !== 'default') {
    chips.push(
      isEn
        ? preset.weatherOverride === 'heavy_downpour'
          ? 'Downpour'
          : preset.weatherOverride === 'dense_fog'
            ? 'Dense Fog'
            : 'Clear'
        : preset.weatherOverride === 'heavy_downpour'
          ? '暴雨'
          : preset.weatherOverride === 'dense_fog'
            ? '濃霧'
            : '晴朗'
    );
  }
  if (preset.parkingDensity) {
    chips.push(
      isEn
        ? preset.parkingDensity === 'high'
          ? 'Peak'
          : 'Off-Peak'
        : preset.parkingDensity === 'high'
          ? '尖峰'
          : '離峰'
    );
  }
  if (preset.workzoneScale) {
    chips.push(
      isEn
        ? preset.workzoneScale === 'severe_block'
          ? 'Severe Workzone'
          : 'Single-Side'
        : preset.workzoneScale === 'severe_block'
          ? '佔道嚴重'
          : '單側縮減'
    );
  }
  if (preset.detectRate !== undefined) {
    chips.push(isEn ? `Detect ${preset.detectRate.toFixed(2)}` : `偵測 ${preset.detectRate.toFixed(2)}`);
  }
  if (preset.misreadRate !== undefined) {
    chips.push(isEn ? `Misread ${preset.misreadRate.toFixed(2)}` : `誤讀 ${preset.misreadRate.toFixed(2)}`);
  }
  if (preset.ehmiOverride) {
    chips.push(
      isEn
        ? `eHMI ${preset.ehmiOverride.toUpperCase()}`
        : `eHMI ${preset.ehmiOverride === 'on' ? '開' : preset.ehmiOverride === 'off' ? '關' : '自動'}`
    );
  }
  if (preset.policy) {
    const polMap: Record<PolicyId, [string, string]> = {
      fixed_priority: ['固定路權', 'Fixed'],
      conservative_wait: ['保守停等', 'Conservative'],
      cost_backoff: ['成本退讓', 'Cost Backoff'],
      ehmi_intent: ['eHMI 協商', 'eHMI Intent'],
    };
    chips.push(isEn ? polMap[preset.policy][1] : polMap[preset.policy][0]);
  }
  if (preset.obb) chips.push('OBB');
  if (preset.cameraMode) chips.push(preset.cameraMode.toUpperCase());
  if (preset.autoSlowMo) chips.push(isEn ? 'Slow-Mo' : '慢播');
  if (preset.pauseForFrameStep) chips.push(isEn ? 'Frame Step' : '逐幀');

  const suffix = chips.length > 0 ? ` · ${chips.slice(0, 5).join('＋')}` : '';
  return {
    id: customId || `apply-${preset.code}-${chips.length}`,
    kind: 'jump',
    label: isEn ? `Apply ${preset.code}${suffix}` : `套用 ${preset.code}${suffix}`,
    preset,
  };
}
