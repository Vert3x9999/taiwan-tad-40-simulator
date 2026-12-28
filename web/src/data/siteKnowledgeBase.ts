import type { Locale, ScenarioDeepLinkPreset } from '../types/tad';

export type AiSourceKind = 'internal' | 'web';

export interface AiSourceRef {
  id: string;
  title: string;
  kind: AiSourceKind;
  /** External verified URL (ONLY real verified URLs or live grounding URLs; never fabricated). */
  href?: string;
  /** In-page section scroll target for internal site citations (e.g. '#stage', '#index', '#open-data'). */
  scrollTarget?: string;
}

export type AiUiActionType =
  | 'camera_2d'
  | 'camera_25d'
  | 'camera_fsd'
  | 'enable_slowmo'
  | 'toggle_light'
  | 'toggle_dark'
  | 'open_cmdk'
  | 'toggle_obb'
  | 'scroll_opendata';

export interface AiActionCard {
  id: string;
  kind: 'jump' | 'ui_action';
  label: string;
  preset?: ScenarioDeepLinkPreset;
  uiAction?: AiUiActionType;
}

export interface SiteKnowledgeKeyword {
  term: string;
  weight: number;
}

export interface SiteKnowledgeEntry {
  id: string;
  domain: 'guide' | 'engineering' | 'regulation';
  patterns: RegExp;
  keywords: SiteKnowledgeKeyword[];
  answerZh: string;
  answerEn: string;
  sourcesZh: AiSourceRef[];
  sourcesEn: AiSourceRef[];
  actionsZh: AiActionCard[];
  actionsEn: AiActionCard[];
}

/**
 * Verified internal & public reference anchors (strictly zero fabricated URLs).
 */
export const VERIFIED_SOURCES = {
  stageGuideZh: {
    id: 'src-stage-guide',
    title: '站內操作指南 · 模擬舞台與播放控制塢',
    kind: 'internal' as const,
    scrollTarget: '#stage',
  },
  stageGuideEn: {
    id: 'src-stage-guide',
    title: 'Workbench Guide · Stage & Playback Dock',
    kind: 'internal' as const,
    scrollTarget: '#stage',
  },
  twRoadSpecZh: {
    id: 'src-tw-road-spec',
    title: '站內規範 · docs/TW_ROAD_ENGINEERING_SPEC.md',
    kind: 'internal' as const,
    scrollTarget: '#open-data',
  },
  twRoadSpecEn: {
    id: 'src-tw-road-spec',
    title: 'Internal Spec · docs/TW_ROAD_ENGINEERING_SPEC.md',
    kind: 'internal' as const,
    scrollTarget: '#open-data',
  },
  openDataZh: {
    id: 'src-open-data',
    title: '站內公開數據 · 1:1 物理方法論與 Data Card',
    kind: 'internal' as const,
    scrollTarget: '#open-data',
  },
  openDataEn: {
    id: 'src-open-data',
    title: 'Open Data · 1:1 Metric Physics & Data Card',
    kind: 'internal' as const,
    scrollTarget: '#open-data',
  },
  scenarioIndexZh: {
    id: 'src-scenario-index',
    title: '站內基準索引 · 台灣 TAD 40 情境總表',
    kind: 'internal' as const,
    scrollTarget: '#index',
  },
  scenarioIndexEn: {
    id: 'src-scenario-index',
    title: 'Baseline Index · Taiwan TAD 40 Scenarios',
    kind: 'internal' as const,
    scrollTarget: '#index',
  },
  vsccMotcZh: {
    id: 'src-motc-vscc',
    title: '台灣交通部 (MOTC) / 車安中心 (VSCC) 公開資訊',
    kind: 'web' as const,
    href: 'https://www.vscc.org.tw/',
  },
  vsccMotcEn: {
    id: 'src-motc-vscc',
    title: 'Taiwan VSCC Official Portal',
    kind: 'web' as const,
    href: 'https://www.vscc.org.tw/',
  },
  teslaFsdZh: {
    id: 'src-tesla-fsd',
    title: 'Tesla 官方支援 · FSD (Supervised) 駕駛監控規範',
    kind: 'web' as const,
    href: 'https://www.tesla.com/support/autopilot',
  },
  teslaFsdEn: {
    id: 'src-tesla-fsd',
    title: 'Tesla Support · Autopilot & FSD (Supervised)',
    kind: 'web' as const,
    href: 'https://www.tesla.com/support/autopilot',
  },
  saeJ3016Zh: {
    id: 'src-sae-j3016',
    title: 'SAE J3016 自動駕駛分級標準 (Level 2 定義)',
    kind: 'web' as const,
    href: 'https://www.sae.org/standards/content/j3016_202104/',
  },
  saeJ3016En: {
    id: 'src-sae-j3016',
    title: 'SAE J3016 Levels of Driving Automation (Level 2)',
    kind: 'web' as const,
    href: 'https://www.sae.org/standards/content/j3016_202104/',
  },
};

/**
 * Global Site Knowledge Base covering 100% of visible UI terms, controls, policies, KPIs,
 * physics/road engineering specifications, Open Data / Colab compute, and Taiwan TAD Level 2 regulations.
 */
export const SITE_KNOWLEDGE_ENTRIES: SiteKnowledgeEntry[] = [
  // 0a. Signal Sensitivity / Detection Rate / Misread Rate / eHMI Override
  {
    id: 'kb-signal-sensitivity',
    domain: 'guide',
    patterns:
      /訊號靈敏度|靈敏度|敏感度|偵測率|誤讀率|誤判率|ehmi\s*覆寫|訊號覆寫|強制開燈|外部燈號|招手|閃燈禮讓|辨識率|signal\s*sensitivity|detect(?:ion)?\s*rate|misread\s*rate|ehmi\s*override/i,
    keywords: [
      { term: '訊號靈敏度', weight: 12 },
      { term: '靈敏度', weight: 9 },
      { term: '敏感度', weight: 8 },
      { term: '偵測率', weight: 10 },
      { term: '誤讀率', weight: 10 },
      { term: '誤判率', weight: 9 },
      { term: 'ehmi覆寫', weight: 11 },
      { term: '覆寫', weight: 6 },
      { term: '訊號', weight: 4 },
      { term: '偵測', weight: 4 },
      { term: '誤讀', weight: 5 },
      { term: 'signalsensitivity', weight: 12 },
      { term: 'detectrate', weight: 10 },
      { term: 'detectionrate', weight: 10 },
      { term: 'misreadrate', weight: 10 },
      { term: 'ehmioverride', weight: 11 },
    ],
    answerZh:
      '右側欄的「訊號靈敏度（Signal Sensitivity）」用來模擬對向與周圍用路人辨識 EGO 意圖訊號（車頭 eHMI 琥珀色退讓燈條、方向燈或禮讓減速動作）的可靠度，包含三項核心控制：\n• 偵測率（Detection Rate）：對方成功「看到」訊號的機率（晴天高、雨夜／前擋反光低）；越低代表對方越容易沒注意到、遲疑或搶道。\n• 誤讀率（Misread Rate）：對方看到訊號卻「理解錯誤」的機率（例如把閃燈誤認成催促而非禮讓）；越高越容易誤判意圖造成危險逼近。\n• eHMI 覆寫（自動／開／關）：強制開啟或關閉外部意圖溝通燈號，用來直接對照「開燈 vs 不開燈」在同一情境下的死鎖率與最小 TTC 差異。',
    answerEn:
      'The right-rail "Signal Sensitivity" panel models how reliably oncoming and surrounding road users perceive EGO intent cues (front eHMI amber yield lightbar, turn signals, and yielding deceleration):\n• Detection Rate: Probability that other drivers see the signal (high in clear daylight, lower in rain/glare); lower values cause hesitation or right-of-way grabs.\n• Misread Rate: Probability of misinterpreting a detected signal (e.g., reading a courtesy flash as urgency); higher values increase aggressive approach and shrink Min TTC.\n• eHMI Override (auto / on / off): Forces external intent lights on or off so you can directly benchmark deadlock rate and wait time with vs. without eHMI.',
    sourcesZh: [VERIFIED_SOURCES.stageGuideZh, VERIFIED_SOURCES.openDataZh],
    sourcesEn: [VERIFIED_SOURCES.stageGuideEn, VERIFIED_SOURCES.openDataEn],
    actionsZh: [
      {
        id: 'sig-s40-ehmi',
        kind: 'jump',
        label: '前往 S40 · 對照 eHMI 協商破局',
        preset: { code: 'S40', opponentMode: 'non_yielding', policy: 'ehmi_intent' },
      },
      {
        id: 'sig-s31-market',
        kind: 'jump',
        label: '前往 S31 · 菜市場高誤讀混流測試',
        preset: { code: 'S31', policy: 'ehmi_intent' },
      },
    ],
    actionsEn: [
      {
        id: 'sig-s40-ehmi',
        kind: 'jump',
        label: 'Jump to S40 · Test eHMI Breakout',
        preset: { code: 'S40', opponentMode: 'non_yielding', policy: 'ehmi_intent' },
      },
      {
        id: 'sig-s31-market',
        kind: 'jump',
        label: 'Jump to S31 · High-Misread Market Flow',
        preset: { code: 'S31', policy: 'ehmi_intent' },
      },
    ],
  },

  // 0b. Run Metrics / KPIs (Deadlock Rate, Mean Recovery, P95 Wait, Min TTC, Live EGO Speed)
  {
    id: 'kb-kpi-metrics',
    domain: 'engineering',
    patterns:
      /死鎖率|平均脫困|脫困時間|p95|等待時間|最小\s*ttc|\bttc\b|碰撞時間|執行指標|即時\s*ego\s*車速|車速顯示|已調校|deadlock\s*rate|mean\s*recovery|p95\s*wait|min\s*ttc|time\s*to\s*collision|run\s*metrics|live\s*ego\s*speed|\bkpi\b/i,
    keywords: [
      { term: '死鎖率', weight: 10 },
      { term: '平均脫困時間', weight: 11 },
      { term: '脫困時間', weight: 9 },
      { term: 'p95等待時間', weight: 11 },
      { term: 'p95', weight: 9 },
      { term: '最小ttc', weight: 11 },
      { term: 'ttc', weight: 10 },
      { term: '執行指標', weight: 9 },
      { term: '即時ego車速', weight: 10 },
      { term: '碰撞時間', weight: 9 },
      { term: '等待時間', weight: 7 },
      { term: 'deadlockrate', weight: 10 },
      { term: 'meanrecovery', weight: 10 },
      { term: 'p95wait', weight: 10 },
      { term: 'minttc', weight: 11 },
      { term: 'runmetrics', weight: 9 },
    ],
    answerZh:
      '右側欄「執行指標（Run Metrics）」會隨協商策略與訊號靈敏度即時計算，包含五項關鍵數據：\n• 死鎖率（Deadlock Rate）：壓力測試中陷入循環僵持（停滯 >= 6s）的回合比例，越低越好。\n• 平均脫困時間（Mean Recovery）：從進入衝突區到安全淨空所需的平均秒數。\n• P95 等待時間（P95 Wait）：95% 回合中的長尾最長停等延遲上界，用來評估極端卡關風險。\n• 最小 TTC（Min TTC，Time-to-Collision）：全程與其他車輛或行人之間的最小碰撞餘裕秒數，數值越大代表安全邊際越寬。\n• 即時 EGO 車速：與滑鼠懸停資訊卡共讀同一份遙測快照（誤差 0.00），倒車退讓時會誠實顯示負向車速。',
    answerEn:
      'The right-rail "Run Metrics" update live with your selected policy and Signal Sensitivity:\n• Deadlock Rate: Share of benchmark trials stalling into cyclic deadlock (>= 6s); lower is better.\n• Mean Recovery: Average seconds from conflict entry until clean clearance.\n• P95 Wait: 95th-percentile worst-case waiting tail.\n• Min TTC (Time-to-Collision): Smallest temporal safety margin to any vehicle or pedestrian across the run; higher means wider safety margin.\n• Live EGO Speed: Shares a single telemetry snapshot with hover tooltips (0.00 drift) and shows signed negative speed during reverse-yield maneuvers.',
    sourcesZh: [VERIFIED_SOURCES.openDataZh, VERIFIED_SOURCES.stageGuideZh],
    sourcesEn: [VERIFIED_SOURCES.openDataEn, VERIFIED_SOURCES.stageGuideEn],
    actionsZh: [
      { id: 'kpi-opendata', kind: 'ui_action', label: '前往公開數據總表對照', uiAction: 'scroll_opendata' },
      {
        id: 'kpi-s09',
        kind: 'jump',
        label: '前往 S09 · 窄巷死鎖率對照',
        preset: { code: 'S09', policy: 'ehmi_intent' },
      },
    ],
    actionsEn: [
      { id: 'kpi-opendata', kind: 'ui_action', label: 'Jump to Open Data Table', uiAction: 'scroll_opendata' },
      {
        id: 'kpi-s09',
        kind: 'jump',
        label: 'Jump to S09 · Narrow Alley Deadlock',
        preset: { code: 'S09', policy: 'ehmi_intent' },
      },
    ],
  },

  // 0c. 4 Negotiation Policies (Fixed Priority, Conservative Wait, Cost Backoff, eHMI Intent)
  {
    id: 'kb-policies-4',
    domain: 'guide',
    patterns:
      /協商策略|四種策略|4\s*種策略|策略差在哪|策略比較|固定路權|保守停等|成本倒車|成本退讓|ehmi\s*意圖協商|ehmi\s*協商|fixed_priority|conservative_wait|cost_backoff|ehmi_intent|negotiation\s*polic/i,
    keywords: [
      { term: '協商策略', weight: 12 },
      { term: '四種策略', weight: 12 },
      { term: '4種策略', weight: 12 },
      { term: '策略差在哪', weight: 11 },
      { term: '策略比較', weight: 10 },
      { term: '固定路權規則', weight: 11 },
      { term: '固定路權', weight: 10 },
      { term: '保守停等防禦', weight: 11 },
      { term: '保守停等', weight: 10 },
      { term: '成本倒車退讓', weight: 11 },
      { term: '成本退讓', weight: 10 },
      { term: 'ehmi意圖協商', weight: 11 },
      { term: 'ehmi協商', weight: 9 },
      { term: 'fixedpriority', weight: 11 },
      { term: 'conservativewait', weight: 11 },
      { term: 'costbackoff', weight: 11 },
      { term: 'ehmiintent', weight: 11 },
      { term: 'negotiationpolicy', weight: 11 },
    ],
    answerZh:
      '右側欄「協商策略（Negotiation Policy）」提供 4 種對照算法，同一情境可一鍵切換比較：\n• 固定路權規則（Fixed Priority）：依預設先後優先權通行；遇到不配合的對向車或複雜多岔口時，較容易發生搶道或僵持死鎖。\n• 保守停等防禦（Conservative Wait）：採取高度保守停讓，最小 TTC 較寬裕，但在無號誌窄巷最容易陷入雙向互等（Cyclic Wait）死鎖。\n• 成本倒車退讓（Cost Backoff）：綜合等待時間、距離與讓行成本主動退縮或倒車破局，有效打斷死鎖並降低 P95 等待時間。\n• eHMI 意圖協商（eHMI Intent）：結合車頭外部琥珀色讓行燈條與主動讓行軌跡，讓對向與機車騎士提早理解意圖，在多數台灣混流情境下死鎖率最低、通行最平順。',
    answerEn:
      'The right-rail "Negotiation Policy" selector benchmarks 4 decision policies on identical geometry:\n• Fixed Priority: Follows static right-of-way precedence; fast when everyone complies, but deadlocks or clashes when opponents refuse to yield.\n• Conservative Wait: Maximizes cautious stopping margin (wide Min TTC), yet most prone to cyclic-wait deadlock in narrow alleys.\n• Cost Backoff: Weighs wait cost and clearance to yield or reverse proactively, breaking deadlocks and trimming P95 wait tails.\n• eHMI Intent: Pairs proactive yielding trajectories with an external amber eHMI intent bar so oncoming vehicles and scooters resolve conflicts fastest with the lowest deadlock rate.',
    sourcesZh: [VERIFIED_SOURCES.stageGuideZh, VERIFIED_SOURCES.openDataZh],
    sourcesEn: [VERIFIED_SOURCES.stageGuideEn, VERIFIED_SOURCES.openDataEn],
    actionsZh: [
      {
        id: 'pol-s40-compare',
        kind: 'jump',
        label: '前往 S40 · 對照固定路權死鎖 vs eHMI 破局',
        preset: { code: 'S40', opponentMode: 'non_yielding', policy: 'ehmi_intent' },
      },
      { id: 'pol-opendata', kind: 'ui_action', label: '前往公開數據對照 160 組指標', uiAction: 'scroll_opendata' },
    ],
    actionsEn: [
      {
        id: 'pol-s40-compare',
        kind: 'jump',
        label: 'Jump to S40 · Compare Fixed vs eHMI Breakout',
        preset: { code: 'S40', opponentMode: 'non_yielding', policy: 'ehmi_intent' },
      },
      { id: 'pol-opendata', kind: 'ui_action', label: 'Compare 160 Runs in Open Data', uiAction: 'scroll_opendata' },
    ],
  },

  // 0d. OBB / Blind Spots / CBF Control Barrier Function
  {
    id: 'kb-obb-blindspot-cbf',
    domain: 'engineering',
    patterns:
      /\bobb\b|有向包圍盒|碰撞框|包圍盒|視線盲區|遮擋扇形|遮蔽區|\bcbf\b|控制障礙函數|安全屏障|control\s*barrier|blind\s*spot|occlusion\s*sector|oriented\s*bounding/i,
    keywords: [
      { term: 'obb', weight: 11 },
      { term: '有向包圍盒', weight: 11 },
      { term: '碰撞框', weight: 10 },
      { term: '碰撞邊界', weight: 9 },
      { term: '視線盲區', weight: 10 },
      { term: '遮擋扇形', weight: 10 },
      { term: '遮蔽區', weight: 8 },
      { term: 'cbf', weight: 12 },
      { term: '控制障礙函數', weight: 12 },
      { term: '安全屏障', weight: 9 },
      { term: 'controlbarrier', weight: 12 },
      { term: 'blindspot', weight: 10 },
      { term: 'orientedboundingbox', weight: 11 },
    ],
    answerZh:
      '本工作台透過三項空間安全機制驗證 160 組軌跡零碰撞：\n• OBB（Oriented Bounding Box，有向邊界框）：依 1:1 實車長寬與航向角建立精確旋轉矩形（Model Y 為 4.79×1.92m），由 Shapely 逐幀驗證 0 碰撞重疊。\n• 視線盲區（Blind Spots）：自 EGO 前保險桿投射 ±70° 視野並依天候能見度計算 2D Visibility Polygon，再以道路外擴 2.5m 多邊形裁切，只呈現真實路幅內被攤販或鄰車遮擋的盲區。\n• CBF 控制障礙函數（Control Barrier Function）：於 10 Hz 物理求解中強制維持車距／行人安全淨距下限，確保剛體障礙（庇護島、結構柱、拒馬）全程零穿越。',
    answerEn:
      'The workbench enforces three spatial safety primitives across all 160 benchmark runs:\n• OBB (Oriented Bounding Box): Exact rotated 1:1 metric footprints (Model Y 4.79×1.92m) verified frame-by-frame via Shapely for zero overlap.\n• Blind Spots: 2D Visibility Polygons cast from the EGO front bumper (±70° FOV, weather-bounded range) and clipped to the road+2.5m corridor.\n• CBF (Control Barrier Function): 10 Hz trajectory safety filter enforcing vehicle/VRU clearance floors and zero rigid-obstacle encroachment (islands, pillars, barricades).',
    sourcesZh: [VERIFIED_SOURCES.openDataZh, VERIFIED_SOURCES.twRoadSpecZh],
    sourcesEn: [VERIFIED_SOURCES.openDataEn, VERIFIED_SOURCES.twRoadSpecEn],
    actionsZh: [
      { id: 'cbf-obb', kind: 'ui_action', label: '開啟 OBB 碰撞框檢視', uiAction: 'toggle_obb' },
      {
        id: 'cbf-s31',
        kind: 'jump',
        label: '前往 S31 · 檢視市場視線盲區',
        preset: { code: 'S31', policy: 'ehmi_intent' },
      },
    ],
    actionsEn: [
      { id: 'cbf-obb', kind: 'ui_action', label: 'Toggle OBB Wireframes', uiAction: 'toggle_obb' },
      {
        id: 'cbf-s31',
        kind: 'jump',
        label: 'Jump to S31 · Inspect Blind Spots',
        preset: { code: 'S31', policy: 'ehmi_intent' },
      },
    ],
  },

  // 1. Camera Modes, Shortcuts, Playback Dock, Auto Slow-Mo & 3-State Loop
  {
    id: 'kb-camera-shortcuts',
    domain: 'guide',
    patterns:
      /怎麼操作|如何操作|操作指南|教學|視角|fsd\s*視角|\b2d\b|2\.5d|快捷鍵|快速鍵|熱鍵|cmdk|⌘k|ctrl\+k|衝突慢播|慢播|慢動作|三態循環|循環模式|全段|衝突段|重播|逐幀|播放條|播放塢|怎麼用|camera|shortcut|hotkey|slow.?mo|loop\s*mode|playback|how\s+to\s+use|controls/i,
    keywords: [
      { term: 'fsd視角', weight: 11 },
      { term: '視角', weight: 8 },
      { term: '2.5d', weight: 8 },
      { term: '2d', weight: 6 },
      { term: '快捷鍵', weight: 11 },
      { term: '快速鍵', weight: 10 },
      { term: '熱鍵', weight: 9 },
      { term: '⌘k', weight: 10 },
      { term: 'cmdk', weight: 10 },
      { term: '衝突慢播', weight: 11 },
      { term: '慢播', weight: 9 },
      { term: '三態循環', weight: 10 },
      { term: '逐幀', weight: 9 },
      { term: '操作指南', weight: 10 },
      { term: '怎麼操作', weight: 9 },
      { term: 'space', weight: 7 },
      { term: 'slowmo', weight: 10 },
      { term: 'shortcut', weight: 10 },
      { term: 'camera', weight: 8 },
    ],
    answerZh:
      '本工作台支援三種即時 3D 視角：2D（正射平面圖）、2.5D（建築等角）與 FSD（2025 Model Y 追尾車機視角），按鍵盤 1 / 2 / 3 即可秒切。底部兩層式播放塢支援：\n• Space：播放／暫停；← / →：0.1s 逐幀步進；R：重播；⌘K（或 Ctrl+K）：快速搜尋 40 題與工作台指令。\n• 衝突慢播（0.5×）：進入衝突區間自動降速，方便細看讓行與最小 TTC。\n• 三態循環：「全段」完整重播、「衝突段」鎖定衝突視窗反覆研判、「停住」單次播畢停在終點。',
    answerEn:
      'The workbench offers three live cameras—2D CAD plan, 2.5D isometric, and FSD chase cam behind the 2025 Model Y—switchable via keys 1 / 2 / 3. Playback dock controls:\n• Space: Play/Pause; ← / →: 0.1s frame stepping; R: Replay; ⌘K / Ctrl+K: Command Palette.\n• Auto Slow-Mo (0.5x): Automatically halves speed inside the conflict window.\n• 3-State Loop: All (full run), Conflict (loop conflict window only), or Once (hold at end frame).',
    sourcesZh: [VERIFIED_SOURCES.stageGuideZh, VERIFIED_SOURCES.scenarioIndexZh],
    sourcesEn: [VERIFIED_SOURCES.stageGuideEn, VERIFIED_SOURCES.scenarioIndexEn],
    actionsZh: [
      { id: 'act-cam-fsd', kind: 'ui_action', label: '切換至 FSD 視角', uiAction: 'camera_fsd' },
      { id: 'act-slowmo', kind: 'ui_action', label: '開啟衝突慢播', uiAction: 'enable_slowmo' },
      { id: 'act-cmdk', kind: 'ui_action', label: '開啟 ⌘K 指令面板', uiAction: 'open_cmdk' },
    ],
    actionsEn: [
      { id: 'act-cam-fsd', kind: 'ui_action', label: 'Switch to FSD Cam', uiAction: 'camera_fsd' },
      { id: 'act-slowmo', kind: 'ui_action', label: 'Enable Auto Slow-Mo', uiAction: 'enable_slowmo' },
      { id: 'act-cmdk', kind: 'ui_action', label: 'Open ⌘K Palette', uiAction: 'open_cmdk' },
    ],
  },

  // 2. Layers Menu, Quality Tier, Theme Switch & 5-Axis Parameter Matrix
  {
    id: 'kb-layers-matrix-theme',
    domain: 'guide',
    patterns:
      /圖層|公尺標尺|標尺|空間圖例|圖例|畫質|輕量|節能|淺色模式|深色模式|主題切換|參數矩陣|五軸|天候覆寫|市集時段|事故嚴重度|車流密度|對向行為|施工規模|layers|meter\s*ruler|legend|quality|light\s*mode|dark\s*mode|theme|parameter\s*matrix|weather\s*override/i,
    keywords: [
      { term: '圖層', weight: 11 },
      { term: '參數矩陣', weight: 12 },
      { term: '五軸', weight: 10 },
      { term: '天候覆寫', weight: 11 },
      { term: '市集時段', weight: 10 },
      { term: '事故嚴重度', weight: 10 },
      { term: '車流密度', weight: 10 },
      { term: '對向行為', weight: 10 },
      { term: '施工規模', weight: 10 },
      { term: '公尺標尺', weight: 10 },
      { term: '標尺', weight: 8 },
      { term: '圖例', weight: 9 },
      { term: '畫質', weight: 10 },
      { term: '淺色模式', weight: 10 },
      { term: '深色模式', weight: 10 },
      { term: '主題', weight: 8 },
      { term: 'parametermatrix', weight: 12 },
      { term: 'layers', weight: 10 },
      { term: 'lightmode', weight: 10 },
      { term: 'darkmode', weight: 10 },
    ],
    answerZh:
      '工作台提供兩大視覺與變因控制台：\n• 底部「[ 圖層 ▾ ]」：獨立開關 OBB 碰撞框、車道與禁行區、視線盲區、公尺標尺、空間圖例、遙測側欄與畫質分級（自動／高／輕量），右上角可無縫切換深／淺色主題與中／英介面。\n• 右側「參數矩陣」：在不膨脹 40 題基準下，即時驅動 3D 畫面與軌跡變化——涵蓋天候覆寫（預設／晴朗／暴雨／濃霧）、市集時段（清晨早市／黃昏夜市）、事故嚴重度（輕微／中度／重大）、車流密度（離峰／尖峰）、對向行為（對方配合／對方拒讓）與施工／障礙規模（單側縮減／佔道嚴重）。',
    answerEn:
      'Two panels govern visual layers and live stress-test parameters:\n• Bottom "[ Layers ▾ ]": Toggle OBB wireframes, lane/forbidden zones, road-clipped blind spots, metric rulers, legend, inspector rail, and render quality (Auto/High/Eco). Switch Dark/Light theme and ZH/EN at top-right.\n• Right "Parameter Matrix": Drives real 3D geometry, lighting, and trajectories across 5 axes without bloating the 40 scenarios—Weather Override (Default/Clear/Downpour/Fog), Market Period (Morning/Night), Crash Severity (Minor/Moderate/Severe), Traffic/Lot Density (Low/High), Opponent Attitude (Yielding/Refuse), and Workzone Scale.',
    sourcesZh: [VERIFIED_SOURCES.stageGuideZh, VERIFIED_SOURCES.openDataZh],
    sourcesEn: [VERIFIED_SOURCES.stageGuideEn, VERIFIED_SOURCES.openDataEn],
    actionsZh: [
      { id: 'act-light', kind: 'ui_action', label: '切換淺色模式', uiAction: 'toggle_light' },
      { id: 'act-obb', kind: 'ui_action', label: '開啟 OBB 碰撞框', uiAction: 'toggle_obb' },
      { id: 'act-opendata', kind: 'ui_action', label: '前往公開數據區', uiAction: 'scroll_opendata' },
    ],
    actionsEn: [
      { id: 'act-light', kind: 'ui_action', label: 'Switch to Light Mode', uiAction: 'toggle_light' },
      { id: 'act-obb', kind: 'ui_action', label: 'Toggle OBB Wireframes', uiAction: 'toggle_obb' },
      { id: 'act-opendata', kind: 'ui_action', label: 'Jump to Open Data', uiAction: 'scroll_opendata' },
    ],
  },

  // 2b. Open Data, Sim-to-Real CSV, Event Log & Colab GPU Compute Drawer
  {
    id: 'kb-opendata-colab',
    domain: 'guide',
    patterns:
      /公開數據|open\s*data|虛實比對|實車紀錄|evidence_log|下載.*csv|下載.*json|事件紀錄|event\s*log|colab\s*gpu|算力設定|tunnel|trycloudflare|離線知識庫|開源模型/i,
    keywords: [
      { term: '公開數據', weight: 12 },
      { term: 'opendata', weight: 12 },
      { term: '虛實比對', weight: 11 },
      { term: '實車紀錄', weight: 10 },
      { term: 'evidencelog', weight: 10 },
      { term: '事件紀錄', weight: 10 },
      { term: 'eventlog', weight: 10 },
      { term: 'colabgpu', weight: 12 },
      { term: 'colab', weight: 9 },
      { term: '算力設定', weight: 12 },
      { term: 'trycloudflare', weight: 11 },
      { term: '離線知識庫', weight: 10 },
      { term: '開源模型', weight: 9 },
    ],
    answerZh:
      '本平台強調完全透明可重現：\n• 公開數據（Open Data）：下方區塊可直接下載 160 組基準 JSON、表格 CSV、預先登錄假說與 GPU 重現 Notebook，並支援拖曳實車紀錄 CSV（100% 瀏覽器端解析）自動計算虛實誤差 Δ。\n• 事件紀錄（Event Log）：右側欄最下方按秒列出該回合的 eHMI 啟動、CBF 減速、禮讓與脫困事件。\n• Colab GPU 算力設定（選配）：一般使用者無需填寫，AI 助手預設即具備完整離線知識庫與標準 API；進階研究者可點 AI 視窗右上角「⚙」貼上自架 Google Colab GPU 的 HTTPS Tunnel 網址啟用開源大語言模型，斷線時會自動安全降級。',
    answerEn:
      'The workbench is designed for open, reproducible benchmarking:\n• Open Data: Download all 160 runs (JSON/CSV), pre-registered hypotheses, and GPU Colab notebooks, or drop a real-world evidence_log.csv (100% client-side) to compute sim-to-real KPI deltas.\n• Event Log: Bottom of the right rail logs timestamped eHMI, CBF braking, yield, and clearance events.\n• Optional Colab GPU Compute: General users need zero setup—the AI defaults cleanly to the built-in KB / Standard API. Advanced users can click the top-right gear (⚙) to paste a Google Colab HTTPS tunnel URL for self-hosted open-source LLMs with automatic offline fallback.',
    sourcesZh: [VERIFIED_SOURCES.openDataZh, VERIFIED_SOURCES.stageGuideZh],
    sourcesEn: [VERIFIED_SOURCES.openDataEn, VERIFIED_SOURCES.stageGuideEn],
    actionsZh: [
      { id: 'od-scroll', kind: 'ui_action', label: '前往公開數據與實車比對', uiAction: 'scroll_opendata' },
      { id: 'od-cmdk', kind: 'ui_action', label: '開啟 ⌘K 指令面板', uiAction: 'open_cmdk' },
    ],
    actionsEn: [
      { id: 'od-scroll', kind: 'ui_action', label: 'Jump to Open Data & CSV Tool', uiAction: 'scroll_opendata' },
      { id: 'od-cmdk', kind: 'ui_action', label: 'Open ⌘K Palette', uiAction: 'open_cmdk' },
    ],
  },

  // 3. Engineering & Physics Principles (Model Y 1:1, TW Road Rules, Lane-Centering, Zero-Collision, Exit Fade)
  {
    id: 'kb-engineering-physics',
    domain: 'engineering',
    patterns:
      /model\s*y|4\.79|1\.92|1:1|公制|尺度|道路規範|工程規範|3\.25|3\.00|路肩|四角待轉|待轉區.*規範|里嶺|螺旋停車|厚壁隧道|lane.?center|車道置中|剛體|零碰撞|shapely|淡出|盡頭|物理引擎|怎麼算|原理|metric|dimension|engineering\s*spec|road\s*rule|physics|rigid|fade/i,
    keywords: [
      { term: 'modely', weight: 11 },
      { term: '4.79', weight: 10 },
      { term: '1:1', weight: 9 },
      { term: '公制', weight: 9 },
      { term: '尺度', weight: 9 },
      { term: '道路規範', weight: 11 },
      { term: '工程規範', weight: 11 },
      { term: '3.25', weight: 9 },
      { term: '3.00', weight: 8 },
      { term: '路肩', weight: 8 },
      { term: '車道置中', weight: 10 },
      { term: 'lanecentering', weight: 10 },
      { term: '剛體', weight: 8 },
      { term: '零碰撞', weight: 9 },
      { term: 'shapely', weight: 10 },
      { term: '物理引擎', weight: 10 },
      { term: 'engineeringspec', weight: 11 },
      { term: 'roadrule', weight: 10 },
    ],
    answerZh:
      '全站以 2025 Tesla Model Y（4.79m × 1.92m × 1.62m）作為 1:1 公制尺度錨點（1 unit = 1.0 m），嚴格落實台灣道路工程規範：標準市區車道 3.25m、停止線→2.80m 機車停等區→斑馬線與 4 角待轉區、里嶺大橋同向 2 汽車道＋1 外側白線機車道、國道最右側 3.00m 路肩、連續爬升螺旋停車場與 >=45m 厚壁剖面隧道。物理引擎採 10Hz Kinematic Bicycle＋IDM＋Social Force＋Shapely OBB 剛體零穿越與車道置中（誤差 <=0.18m），全車駛離盡頭最後 4m 平滑淡出。',
    answerEn:
      'Every scene uses the 2025 Tesla Model Y (4.79m × 1.92m × 1.62m) as a 1:1 metric anchor (1 unit = 1.0 m) enforcing Taiwan road specs: 3.25m arterial lanes, stop-line → 2.80m scooter stop box → zebra crosswalk + 4-corner two-stage turn boxes, Liling Bridge (2 car + 1 outer white-line scooter lane), 3.00m rightmost freeway shoulders, 3D helical spiral parking, and >=45m thick-wall cutaway tunnels. The 10Hz solver enforces Shapely OBB rigid zero-collision, <=0.18m lane-centering, and smooth 4m end-of-road fade-out.',
    sourcesZh: [VERIFIED_SOURCES.twRoadSpecZh, VERIFIED_SOURCES.openDataZh],
    sourcesEn: [VERIFIED_SOURCES.twRoadSpecEn, VERIFIED_SOURCES.openDataEn],
    actionsZh: [
      {
        id: 'eng-s01',
        kind: 'jump',
        label: '前往 S01 · 標準台灣 4 角待轉路口',
        preset: { code: 'S01', policy: 'ehmi_intent' },
      },
      {
        id: 'eng-s02',
        kind: 'jump',
        label: '前往 S02 · 里嶺大橋 2汽車+1機車道',
        preset: { code: 'S02', policy: 'ehmi_intent' },
      },
      { id: 'eng-opendata', kind: 'ui_action', label: '前往公開數據與方法論', uiAction: 'scroll_opendata' },
    ],
    actionsEn: [
      {
        id: 'eng-s01',
        kind: 'jump',
        label: 'Jump to S01 · 4-Corner Turn Boxes',
        preset: { code: 'S01', policy: 'ehmi_intent' },
      },
      {
        id: 'eng-s02',
        kind: 'jump',
        label: 'Jump to S02 · Liling Bridge Spec',
        preset: { code: 'S02', policy: 'ehmi_intent' },
      },
      { id: 'eng-opendata', kind: 'ui_action', label: 'Jump to Open Data Card', uiAction: 'scroll_opendata' },
    ],
  },

  // 4. Taiwan TAD Road-Test Background, Level 2 Regulation & US/EU Comparison
  {
    id: 'kb-tad-regulation',
    domain: 'regulation',
    patterns:
      /tad.*法規|法規|level\s*2|\bl2\b|睡覺|放手|免扶|自動駕駛分級|為什麼改叫|改名|fsd.*tad|美版|歐盟|差異|修法|立法院|責任|肇責|5600|5,600|車安中心|vscc|交通部|訂閱|買斷|regulation|legal|sleep|hands.?off|\beu\b|us\s*fsd|liability|vscc|motc/i,
    keywords: [
      { term: 'level2', weight: 12 },
      { term: '法規', weight: 11 },
      { term: '放手', weight: 10 },
      { term: '睡覺', weight: 10 },
      { term: '車安中心', weight: 11 },
      { term: 'vscc', weight: 11 },
      { term: '交通部', weight: 10 },
      { term: '5600', weight: 10 },
      { term: '肇責', weight: 10 },
      { term: '責任', weight: 8 },
      { term: '歐盟', weight: 9 },
      { term: '美版', weight: 9 },
      { term: '修法', weight: 9 },
      { term: 'regulation', weight: 11 },
      { term: 'handsoff', weight: 11 },
      { term: 'sleep', weight: 10 },
      { term: 'liability', weight: 10 },
    ],
    answerZh:
      '台灣比照歐盟規範將 Tesla FSD (Supervised) 稱為 TAD，核心技術相同但仍屬 SAE Level 2 輔助駕駛——駕駛人必須全程保持專注、隨時接手控制並負完全法律責任，嚴禁放手睡覺或視作無人自駕。因此開放不需立法院修法，但須通過交通部與車安中心（VSCC）北高 4 路線至少 5,600 km 與 40 類台灣高複雜情境（汽機車混流、待轉、窄巷、天候）實測審查；相較美版以寬直幹道為主、歐版偏重 UNECE DCAS 規範，台灣框架特別強化高密度機慢車與窄巷禮讓驗證。',
    answerEn:
      'Following EU naming, Tesla FSD (Supervised) is designated TAD in Taiwan. It remains SAE Level 2 supervised driving—drivers must stay attentive, keep ready to take over immediately, and hold full legal liability (hands-off sleeping is strictly unsafe and unlawful). While no statutory amendment is required for Level 2, MOTC & VSCC require >= 5,600 km across 4 Taipei/Kaohsiung routes covering 40 Taiwan-specific dimensions. Compared to US wide arterials and EU UNECE DCAS frameworks, Taiwan emphasizes dense scooter mixed flow, two-stage turns, and narrow-alley negotiation.',
    sourcesZh: [
      VERIFIED_SOURCES.vsccMotcZh,
      VERIFIED_SOURCES.saeJ3016Zh,
      VERIFIED_SOURCES.teslaFsdZh,
      VERIFIED_SOURCES.scenarioIndexZh,
    ],
    sourcesEn: [
      VERIFIED_SOURCES.vsccMotcEn,
      VERIFIED_SOURCES.saeJ3016En,
      VERIFIED_SOURCES.teslaFsdEn,
      VERIFIED_SOURCES.scenarioIndexEn,
    ],
    actionsZh: [
      {
        id: 'reg-s01',
        kind: 'jump',
        label: '前往 S01 · 台灣多燈路口核心實測',
        preset: { code: 'S01', policy: 'ehmi_intent' },
      },
      {
        id: 'reg-s31',
        kind: 'jump',
        label: '前往 S31 · 台灣早市／夜市高密度混流',
        preset: { code: 'S31', policy: 'ehmi_intent' },
      },
    ],
    actionsEn: [
      {
        id: 'reg-s01',
        kind: 'jump',
        label: 'Jump to S01 · Taiwan Core Junction',
        preset: { code: 'S01', policy: 'ehmi_intent' },
      },
      {
        id: 'reg-s31',
        kind: 'jump',
        label: 'Jump to S31 · Peak Market Mixed Flow',
        preset: { code: 'S31', policy: 'ehmi_intent' },
      },
    ],
  },

  // 5. 2026 Taiwan Tesla Model Y / Model 3 Buying Guide & EAP vs FSD (TAD)
  {
    id: 'kb-tesla-2026-tw',
    domain: 'regulation',
    patterns:
      /\beap\b|增強版自動輔助駕駛|eap.*fsd|fsd.*eap|買斷|22\.2|11\.1|189\.99|229\.99|249\.99|174\.99|model\s*3|rwd|long\s*range|performance|選購|推薦買哪台|比較.*model|noa|自動下交流道|智慧召喚/i,
    keywords: [
      { term: 'eap', weight: 14 },
      { term: '增強版自動輔助駕駛', weight: 14 },
      { term: '買斷', weight: 10 },
      { term: '22.2萬', weight: 11 },
      { term: '11.1萬', weight: 11 },
      { term: 'model3', weight: 12 },
      { term: 'rwd', weight: 9 },
      { term: 'longrange', weight: 9 },
      { term: '189.99', weight: 11 },
      { term: '229.99', weight: 11 },
      { term: '174.99', weight: 11 },
      { term: 'noa', weight: 10 },
      { term: '智慧召喚', weight: 10 },
    ],
    answerZh:
      '直接給結論：以 2026 台灣現行規格來看，若主要跑國道長途通勤，選 Model 3 Long Range RWD（174.99 萬、WLTP 預估 711 km）＋ 視需求加選 EAP（約 11.1 萬）最划算；若重視視野與載物空間選 Model Y（RWD 189.99 萬 / LR AWD 229.99 萬 / Performance 249.99 萬），兩者車寬皆為 1.92 m，窄巷會車死鎖壓力完全相同。\n\n軟體差異與現實邊界：\n• EAP（約 11.1 萬）：含自動變換車道、NoA 自動下交流道、自動停車與智慧召喚，主要價值集中在高速公路（例如 S20 國道車流與出口變道），但對台灣傳統市場、無號誌窄巷或 S40 極窄農路毫無幫助。\n• FSD / TAD：台灣已於 2026/06/30 停售 22.2 萬買斷制，改待後續訂閱制與車安中心 5,600 km 路測審查通過。\n• 法規底線：台灣現行所有 AP / EAP / FSD（TAD）皆屬 SAE Level 2 輔助駕駛，駕駛人須全程專注隨時接手，嚴禁放手睡覺。',
    answerEn:
      'Bottom line for 2026 Taiwan buyers: high-mileage freeway commuters get the best range-per-dollar from Model 3 Long Range RWD (NT$1.7499M, ~711 km WLTP est.), while drivers needing cargo space and visibility pick Model Y (RWD NT$1.8999M / 517 km / 175 kW; LR AWD NT$2.2999M / 641 km / 250 kW; Performance NT$2.4999M). All Model Y trims share identical 4.79 m × 1.92 m dimensions, so narrow-alley deadlock clearance is unchanged.\n\nSoftware & legal reality:\n• EAP (~NT$111k): Adds Auto Lane Change, Navigate on Autopilot (NoA) highway exits, Autopark, and Summon—valuable on freeways (e.g., S20), but offers zero help in Taiwan wet markets, narrow alleys, or S40 farm roads.\n• FSD / TAD: Taiwan discontinued the NT$222k one-time buyout on 2026/06/30 pending subscription launch and VSCC 5,600 km testing.\n• Legal boundary: All AP, EAP, and FSD/TAD systems in Taiwan remain SAE Level 2 supervised driving—hands-off sleeping is strictly prohibited.',
    sourcesZh: [VERIFIED_SOURCES.teslaFsdZh, VERIFIED_SOURCES.vsccMotcZh, VERIFIED_SOURCES.saeJ3016Zh],
    sourcesEn: [VERIFIED_SOURCES.teslaFsdEn, VERIFIED_SOURCES.vsccMotcEn, VERIFIED_SOURCES.saeJ3016En],
    actionsZh: [
      {
        id: 'tw26-s20-eap',
        kind: 'jump',
        label: '前往 S20 · 觀察國道變道與交流道情境（EAP 主場）',
        preset: { code: 'S20', policy: 'ehmi_intent' },
      },
    ],
    actionsEn: [
      {
        id: 'tw26-s20-eap',
        kind: 'jump',
        label: 'Jump to S20 · Freeway Lane-Change Context (EAP Focus)',
        preset: { code: 'S20', policy: 'ehmi_intent' },
      },
    ],
  },
];

/**
 * Normalize colloquial Chinese & English punctuation/spacing so informal queries
 * (e.g. "你裡面訊號靈敏度是指甚麼", "TTC 是啥", "四種策略差在哪") match reliably.
 */
function normalizeQuery(raw: string): { text: string; compact: string } {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/甚麼/g, '什麼')
    .replace(/啥意思|是啥|啥米|啥/g, '什麼')
    .replace(/偵側/g, '偵測')
    .replace(/靈敏渡|靈名度|敏感度/g, '靈敏度')
    .replace(/誤讀渡|誤判渡/g, '誤讀率')
    .replace(/死鎖律/g, '死鎖率')
    .replace(/[？?！!，,。.\s_\-／/（）()「」『』【】[\]：:]+/g, ' ')
    .trim();
  const compact = text.replace(/\s+/g, '');
  return { text, compact };
}

/**
 * Compute lightweight Chinese character bigram overlap for fuzzy fallback tolerance.
 */
function cjkBigramHits(compactQuery: string, compactTerm: string): number {
  if (compactTerm.length < 3 || compactQuery.length < 2) return 0;
  let hits = 0;
  for (let i = 0; i < compactTerm.length - 1; i++) {
    const bg = compactTerm.slice(i, i + 2);
    if (/[\u4e00-\u9fff]{2}/.test(bg) && compactQuery.includes(bg)) {
      hits += 1;
    }
  }
  return hits;
}

export function matchSiteKnowledge(
  question: string,
  locale: Locale
): {
  id: string;
  domain: SiteKnowledgeEntry['domain'];
  answer: string;
  sources: AiSourceRef[];
  actions: AiActionCard[];
} | null {
  const raw = question.trim();
  if (!raw) return null;
  const { text, compact } = normalizeQuery(raw);

  let bestEntry: SiteKnowledgeEntry | null = null;
  let bestScore = 0;

  for (const entry of SITE_KNOWLEDGE_ENTRIES) {
    let score = 0;
    if (entry.patterns.test(raw) || entry.patterns.test(text) || entry.patterns.test(compact)) {
      score += 10;
    }
    for (const kw of entry.keywords) {
      const kCompact = kw.term.toLowerCase().replace(/\s+/g, '');
      if (compact.includes(kCompact)) {
        score += kw.weight;
      } else if (kCompact.length >= 3) {
        const bgHits = cjkBigramHits(compact, kCompact);
        if (bgHits >= 2) {
          score += Math.min(kw.weight - 1, bgHits * 3);
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  if (!bestEntry || bestScore < 6) {
    return null;
  }

  const isEn = locale === 'en';
  return {
    id: bestEntry.id,
    domain: bestEntry.domain,
    answer: isEn ? bestEntry.answerEn : bestEntry.answerZh,
    sources: isEn ? bestEntry.sourcesEn : bestEntry.sourcesZh,
    actions: isEn ? bestEntry.actionsEn : bestEntry.actionsZh,
  };
}
