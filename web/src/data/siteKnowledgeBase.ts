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

export interface SiteKnowledgeEntry {
  id: string;
  domain: 'guide' | 'engineering' | 'regulation';
  patterns: RegExp;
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
 * Global Site Knowledge Base covering:
 * 1. Website Operation Guide (cameras, shortcuts, slow-mo, 3-state loop, layers, parameter matrix)
 * 2. Engineering & Physics Principles (2025 Model Y 4.79x1.92m, TW road rules, lane-centering, OBB zero-collision, exit fade)
 * 3. Taiwan TAD Road-Test Background & Regulatory Facts (Level 2 supervision, 40-scenario framework, US/EU comparison)
 */
export const SITE_KNOWLEDGE_ENTRIES: SiteKnowledgeEntry[] = [
  // 0a. Signal Sensitivity / Detection Rate / Misread Rate / eHMI Override (HIGHEST PRIORITY UI PARAMETER KB)
  {
    id: 'kb-signal-sensitivity',
    domain: 'guide',
    patterns:
      /訊號靈敏度|靈敏度|偵測率|誤讀率|誤判率|ehmi\s*覆寫|覆寫|招手|閃燈禮讓|辨識率|signal\s*sensitivity|detect(?:ion)?\s*rate|misread\s*rate|ehmi\s*override/i,
    answerZh:
      '右側欄的「訊號靈敏度（Signal Sensitivity）」用來模擬對向與周圍用路人辨識 EGO 意圖訊號（如車頭 eHMI 琥珀色退讓燈條、方向燈或減速動作）的可靠度，包含三項核心參數：\n• 偵測率（Detection Rate）：對方成功「看到」訊號的機率（晴天高、雨夜或前擋反光低）；調低時對方更容易沒注意到、遲疑或直接搶道，導致等待時間上升。\n• 誤讀率（Misread Rate）：對方看到訊號卻「理解錯誤」的機率（例如把閃燈誤認成催促而非禮讓）；調高時會顯著提高衝突與危險逼近機率。\n• eHMI 覆寫（自動／開／關）：可強制開啟或關閉 EGO 外部溝通燈號，直接對照「有開燈 vs 不開燈」在相同情境下的死鎖率與最小 TTC 差異。',
    answerEn:
      'The right-rail "Signal Sensitivity" controls model how reliably surrounding road users perceive and interpret EGO intent cues (eHMI amber yield bar, turn indicators, and deceleration):\n• Detection Rate: Probability that oncoming drivers notice the signal (high in clear weather, lower in rain/glare); lower values increase hesitation and right-of-way conflicts.\n• Misread Rate: Probability of misinterpreting a detected signal (e.g., mistaking a courtesy flash for urgency); higher values raise risk and shrink Min TTC.\n• eHMI Override (auto / on / off): Forces external intent lights on or off so you can directly benchmark deadlock rate and wait time with vs. without eHMI.',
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

  // 0b. Run Metrics / KPIs (Deadlock Rate, Mean Recovery, P95 Wait, Min TTC)
  {
    id: 'kb-kpi-metrics',
    domain: 'engineering',
    patterns:
      /死鎖率|平均脫困|脫困時間|p95|等待時間|最小\s*ttc|ttc|碰撞時間|執行指標|即時\s*ego\s*車速|deadlock\s*rate|mean\s*recovery|p95\s*wait|min\s*ttc|time\s*to\s*collision|run\s*metrics|kpi/i,
    answerZh:
      '右側欄「執行指標（Run Metrics）」即時反映所選策略與訊號靈敏度下的四項安全與效率指標：\n• 死鎖率（Deadlock Rate）：在多回合壓力測試中陷入循環僵持（停滯 >= 6s）的比例，數值越低越好。\n• 平均脫困時間（Mean Recovery）：從進入衝突區到完成禮讓／破局所需的平均秒數。\n• P95 等待時間（P95 Wait）：95% 情境下的最長停等延遲上界，用來觀察極端長尾卡關風險。\n• 最小 TTC（Min TTC，Time-to-Collision）：全程與對向車或弱勢用路人之間的最小碰撞餘裕秒數，數值越大代表安全邊際越寬。',
    answerEn:
      'The right-rail "Run Metrics" display four live safety & efficiency benchmarks modulated by policy and Signal Sensitivity:\n• Deadlock Rate: Percentage of episodes stalling into cyclic deadlock (>= 6s); lower is better.\n• Mean Recovery: Average seconds required from conflict entry until clean clearance.\n• P95 Wait: 95th-percentile worst-case tail delay.\n• Min TTC (Time-to-Collision): Smallest temporal safety margin to surrounding vehicles/VRUs across the episode; higher means safer clearance.',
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

  // 0c. OBB / Blind Spots / CBF Control Barrier Function
  {
    id: 'kb-obb-blindspot-cbf',
    domain: 'engineering',
    patterns:
      /obb|有向包圍盒|碰撞框|包圍盒|視線盲區|遮擋扇形|遮蔽區|cbf|控制障礙函數|control\s*barrier|blind\s*spot|occlusion\s*sector/i,
    answerZh:
      '工作台採三項核心幾何與安全驗收機制：\n• OBB（Oriented Bounding Box，有向邊界框）：依 1:1 實車長寬與航向角建構的精確旋轉矩形（Model Y 為 4.79×1.92m），透過 Shapely 逐幀驗證 0 碰撞重疊。\n• 視線盲區（Blind Spots）：以 EGO 前保險桿為起點、±70° 視野與天候能見度計算 2D Visibility Polygon，並以道路外擴 2.5m 多邊形裁切，只呈現真實路幅內被攤販／車輛遮蔽的盲區。\n• CBF 控制障礙函數（Control Barrier Function）：在 10Hz 軌跡求解中即時強制維持車與車／車與行人安全淨距與剛體障礙（庇護島、柱體、拒馬）零穿越。',
    answerEn:
      'The workbench enforces three spatial safety primitives:\n• OBB (Oriented Bounding Box): Exact rotated 1:1 metric footprints (Model Y 4.79×1.92m) verified frame-by-frame via Shapely for zero overlap.\n• Blind Spots: 2D Visibility Polygons cast from EGO front bumper (±70° FOV, weather-bounded range) and clipped to the road+2.5m corridor.\n• CBF (Control Barrier Function): 10Hz trajectory safety filter enforcing vehicle/VRU clearance floors and zero rigid-obstacle encroachment.',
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

  // 1. Camera Modes & Shortcuts & Playback Operations
  {
    id: 'kb-camera-shortcuts',
    domain: 'guide',
    patterns:
      /怎麼操作|如何操作|操作指南|教學|視角|fsd\s*視角|2d|2\.5d|快捷鍵|快速鍵|熱鍵|cmdk|⌘k|ctrl\+k|衝突慢播|慢播|慢動作|循環|全段|單次|重播|逐幀|怎麼用|camera|shortcut|hotkey|slow.?mo|loop|playback|how\s+to\s+use|controls/i,
    answerZh:
      '本工作台提供三種即時視角：2D（正射平面圖）、2.5D（建築等角）與 FSD（2025 Model Y 追尾車機視角），可用鍵盤 1 / 2 / 3 一鍵切換。播放控制支援 Space（播放／暫停）、← / →（0.1s 逐幀步進）、R（重播）與 ⌘K（40 題快速搜尋）；開啟「衝突慢播」會在衝突區間自動降為 0.5× 慢動作，循環模式支援「全段／衝突／單次」三態切換。',
    answerEn:
      'The workbench offers three live cameras—2D CAD plan, 2.5D isometric, and FSD chase cam behind the 2025 Model Y—switchable via keys 1 / 2 / 3. Playback supports Space (play/pause), ← / → (0.1s frame stepping), R (replay), and ⌘K (command palette). Enabling Auto Slow-Mo halves playback speed (0.5x) inside the conflict window, alongside All / Conflict / Once 3-state looping.',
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

  // 2. Layers Menu, Theme Switch & Parameter Matrix Operations
  {
    id: 'kb-layers-matrix-theme',
    domain: 'guide',
    patterns:
      /圖層|obb|碰撞框|視線盲區|公尺標尺|標尺|圖例|畫質|節能|淺色模式|深色模式|主題|參數矩陣|五軸|早市.*夜市|離峰.*尖峰|layers|blind\s*spot|meter|legend|quality|light\s*mode|dark\s*mode|theme|parameter\s*matrix/i,
    answerZh:
      '點選底部播放塢右側「[ 圖層 ▾ ]」可獨立開關 OBB 碰撞框、車道與禁行區、道路裁剪視線盲區、公尺標尺、空間圖例與畫質分級（自動／高畫質／節能）。右側欄「參數矩陣」則可在 40 題基礎上即時組合早市／夜市、晴朗／暴雨／濃霧、離峰／尖峰密度、事故輕／中／重、對方配合／拒讓與施工佔道規模；右上角可隨時切換深／淺色主題。',
    answerEn:
      'Open "[ Layers ▾ ]" on the bottom dock to toggle OBB wireframes, lane/forbidden zones, road-clipped blind spots, metric rulers, legend, and render quality (Auto/High/Eco). The right-hand Parameter Matrix lets you combine morning/night markets, weather overrides, low/high density, minor/moderate/severe crashes, opponent refusal, and workzone scale in real time; toggle Dark/Light theme at top-right.',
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

  // 3. Engineering & Physics Principles (Model Y 1:1, TW Road Rules, Lane-Centering, Zero-Collision, Exit Fade)
  {
    id: 'kb-engineering-physics',
    domain: 'engineering',
    patterns:
      /model\s*y|4\.79|1\.92|1:1|公制|尺度|道路規範|工程規範|3\.25|3\.00|路肩|四角待轉|待轉區.*規範|里嶺|螺旋停車|厚壁隧道|lane.?center|車道置中|剛體|零碰撞|shapely|淡出|盡頭|物理引擎|怎麼算|原理|metric|dimension|engineering\s*spec|road\s*rule|physics|rigid|fade/i,
    answerZh:
      '全站以 2025 Tesla Model Y（4.79m × 1.92m × 1.62m）作為 1:1 公制尺度錨點（1 unit = 1.0 m），嚴格落實台灣道路工程規範：標準市區車道 3.25m、停止線→2.80m 機車停等區→斑馬線與 4 角待轉區、里嶺大橋同向 2 汽車道＋1 外側白線機車道、國道右側 3.00m 路肩、連續爬升螺旋停車場與 >=45m 厚壁剖面隧道。物理引擎採 10Hz Kinematic Bicycle＋IDM＋Social Force＋Shapely OBB 剛體零穿越與車道置中（誤差 <=0.18m），全車駛離盡頭最後 4m 平滑淡出。',
    answerEn:
      'Every scene uses the 2025 Tesla Model Y (4.79m × 1.92m × 1.62m) as a 1:1 metric anchor (1 unit = 1.0 m) enforcing Taiwan road specs: 3.25m arterial lanes, stop-line → 2.80m scooter stop box → zebra crosswalk + 4-corner two-stage turn boxes, Liling Bridge (2 car + 1 outer white-line scooter lane), 3.00m right freeway shoulders, 3D helical spiral parking, and >=45m thick-wall cutaway tunnels. The 10Hz solver enforces Shapely OBB rigid zero-collision, <=0.18m lane-centering, and smooth 4m end-of-road fade-out.',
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
      /tad.*法規|法規|level\s*2|l2|睡覺|放手|免扶|自動駕駛分級|為什麼改叫|改名|fsd.*tad|美版|歐盟|差異|修法|立法院|責任|肇責|5600|5,600|車安中心|vscc|交通部|訂閱|買斷|regulation|legal|sleep|hands.?off|eu|us\s*fsd|difference|liability|vscc|motc/i,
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
];

export function matchSiteKnowledge(
  question: string,
  locale: Locale
): {
  domain: SiteKnowledgeEntry['domain'];
  answer: string;
  sources: AiSourceRef[];
  actions: AiActionCard[];
} | null {
  const q = question.trim();
  for (const entry of SITE_KNOWLEDGE_ENTRIES) {
    if (entry.patterns.test(q)) {
      const isEn = locale === 'en';
      return {
        domain: entry.domain,
        answer: isEn ? entry.answerEn : entry.answerZh,
        sources: isEn ? entry.sourcesEn : entry.sourcesZh,
        actions: isEn ? entry.actionsEn : entry.actionsZh,
      };
    }
  }
  return null;
}
