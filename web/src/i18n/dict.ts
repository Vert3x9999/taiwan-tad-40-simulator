import { useCallback } from 'react';
import { useSimStore } from '../store/simStore';
import type {
  EntityMotionState,
  EntityType,
  Locale,
  PolicyId,
  TimeOfDay,
  WeatherKind,
} from '../types/tad';

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/;

export function hasCjk(text: string | undefined | null): boolean {
  return Boolean(text && CJK_RE.test(text));
}

/**
 * Defensively pick localized text from bilingual JSON fields.
 * In 'en' mode, NEVER returns any string containing CJK characters;
 * falls back to `enFallback` (e.g. scenario code 'S31' or safe English label).
 */
export function pickText(
  locale: Locale,
  enValue: string | undefined | null,
  zhValue: string | undefined | null,
  enFallback: string
): string {
  if (locale === 'en') {
    if (enValue && enValue.trim().length > 0 && !hasCjk(enValue)) {
      return enValue;
    }
    if (zhValue && zhValue.trim().length > 0 && !hasCjk(zhValue)) {
      return zhValue;
    }
    return hasCjk(enFallback) ? '' : enFallback;
  }
  if (zhValue && zhValue.trim().length > 0) {
    return zhValue;
  }
  return enValue && enValue.trim().length > 0 ? enValue : enFallback;
}

export const DICT = {
  'zh-TW': {
    // TopNav
    navScrollTopAria: '捲動至頁面頂端',
    navOpenCmdkAria: '開啟指令面板',
    navOpenData: '[ 公開數據 ]',
    navThemeDark: '[ ☾ 深色 ]',
    navThemeLight: '[ ☀ 淺色 ]',
    navThemeToLightAria: '切換為淺色主題',
    navThemeToDarkAria: '切換為深色主題',
    navLangLabel: '[ 中 / EN ]',
    navLangAria: '切換為英文介面',

    // HeroSection
    heroEyebrow1: '台灣 TAD 基準測試',
    heroEyebrow2: '1:1 公制空間物理',
    heroEyebrow3: 'OBB 零碰撞驗證',
    heroTitleLine1Prefix: '台灣 TAD',
    heroTitleLine1Span: '40 情境',
    heroTitleLine2: '公制物理研究工作台',
    heroBody:
      '以 1:1 公尺級物理尺度重建台灣交通部與車安中心（VSCC）核定 TAD 路測之 40 類在地情境。涵蓋 66° 偏移路口、傳統市場遮蔽混流、高頂救護車讓道與國道匝道匯入，實證非號誌死鎖與 eHMI 意圖訊號之安全邊界。',
    heroCtaStage: '[ 進入 1:1 模擬舞台 ↗ ]',
    heroCtaIndexPrefix: '[ 瀏覽情境索引 // ',
    heroCtaIndexSuffix: ' ↓ ]',
    heroCtaCmdk: '[ ⌘K 快速搜尋 ]',
    heroSpecScaleLabel: '尺度 // 1:1 公制',
    heroSpecScaleValue: '4.75×1.92 m EGO · 0.72 m 機車',
    heroSpecGateLabel: '閘門 // SAT 幾何驗證',
    heroSpecGateValue: '0 碰撞重疊 · 0 離道越界 · 10 Hz',
    heroSpecScopeLabelPrefix: '範疇 // ',
    heroSpecScopeCore: '官方核心',
    heroSpecScopeExt: '研究延伸',
    heroSpecMatrixLabel: '基準 // 評測矩陣',
    heroSpecMatrixValueSuffix: ' 情境 × 4 策略',
    heroScrollCue: '捲動至情境索引',

    // ScenarioIndex
    indexWatermark: 'TAD-40',
    indexEyebrow: '索引 // 40',
    indexHeading: '台灣 TAD 40 情境索引',
    indexFilterAria: '依類別篩選情境',
    filterAll: '全部',
    filterWeather: '天候與日夜',
    filterJunction: '複雜路口',
    filterHighway: '國道與匝道',
    filterMixed: '汽機行人混流',
    filterResearch: '研究延伸',
    scopeShortCore: '核心',
    scopeShortExt: '延伸',
    scopeFullCore: '官方揭露核心維度',
    scopeFullExt: '研究延伸細分情境',
    specClearWidth: '淨寬',
    specAxisAngle: '軸線夾角',
    specLaneWidth: '車道寬',
    specOffset: '偏移距',
    specClass: '道路類型',
    verifiedSource: '已查證來源',
    openScenarioPrefix: '[ 開啟 ',
    openScenarioSuffix: ' ↗ ]',
    loadingCatalog: '[ 載入 40 情境目錄中… ]',
    previewCanvasAriaSuffix: '道路幾何平面圖',
    previewCanvasAriaFallback: '道路幾何平面圖',
    previewLoadingGeom: '載入道路幾何中',
    previewSelectPrompt: '請選擇情境',
    previewScaleTag: '1:1 公制平面圖',

    // SimulationStage
    stageEyebrow: '模擬舞台 // 1:1 公制物理',
    stagePrev: '[ ← 上一個 ]',
    stageNext: '[ 下一個 → ]',
    stageSwitch: '[ ⌘K 切換情境 ]',
    hudDeadlockPrefix: '● 停等循環死鎖 (',
    hudDeadlockSuffix: ')',
    hudEhmiActive: '◆ eHMI 意圖訊號作用中',
    hoverSpeed: '速度',
    hoverState: '狀態',
    hoverEhmi: 'eHMI',
    hoverEhmiOn: '作用中',
    hoverEhmiOff: '關閉',
    loadingTrajectoryPrefix: '[ 載入 10 Hz 公制軌跡 ',
    loadingTrajectorySuffix: ' 中… ]',
    trajectoryErrorPrefix: '[ 軌跡 ',
    trajectoryErrorMid: ' 無法載入：',
    trajectoryErrorSuffix: ' ]',
    dockPlay: '[ 播放 ]',
    dockPause: '[ 暫停 ]',
    dockScrubberAria: '模擬時間軸拉桿',
    dockCam2d: '[ 2D ]',
    dockCam25d: '[ 2.5D ]',
    dockObbOn: '[ OBB：開 ]',
    dockObbOff: '[ OBB：關 ]',
    dockLanesOn: '[ 車道：開 ]',
    dockLanesOff: '[ 車道：關 ]',
    dockOcclusionOn: '[ 視線盲區：開 ]',
    dockOcclusionOff: '[ 視線盲區：關 ]',
    dockMetersOn: '[ 公尺標尺：開 ]',
    dockMetersOff: '[ 公尺標尺：關 ]',
    dockRail: '[ 遙測欄 ]',
    dockPanelToggle: '[ 面板 ]',
    dockQualityAuto: '[ 畫質：自動 ]',
    dockQualityHigh: '[ 畫質：高 ]',
    dockQualityEco: '[ 畫質：輕量 ]',
    qualityLabel: '畫質',
    qualityAuto: '自動',
    qualityHigh: '高',
    qualityEco: '輕量',
    sheetExpand: '展開',
    sheetHalf: '半開',
    sheetCollapse: '收合',
    egoStatusCruise: '巡航通行',
    egoStatusYield: '禮讓減速',
    egoStatusHold: '停止等候',
    egoStatusAvoid: '閃避微調',
    egoStatusDeadlock: '死鎖僵持',
    railTelemetryPrefix: '遙測 // ',
    railZeroCollisions: '0 碰撞',
    railClearWidthSuffix: ' m 淨寬',
    railWeatherLabel: '天候',
    railMetricsHeading: '執行指標',
    railMetricsAdjusted: '已調校',
    kpiDeadlockRate: '死鎖率',
    kpiMeanRecovery: '平均脫困時間',
    kpiP95Wait: 'P95 等待時間',
    kpiMinTtc: '最小 TTC',
    kpiLiveEgoSpeed: '即時 EGO 車速',
    railPolicyHeading: '協商策略',
    railSignalHeading: '訊號靈敏度',
    signalDetectRate: '偵測率',
    signalDetectAria: '訊號偵測率',
    signalMisreadRate: '誤讀率',
    signalMisreadAria: '訊號誤讀率',
    signalEhmiOverride: 'eHMI 覆寫',
    overrideAuto: '自動',
    overrideOn: '開',
    overrideOff: '關',
    railEventLogPrefix: '事件紀錄 (',
    railEventLogSuffix: ')',
    railNoEvents: '— 無離散事件紀錄',

    // OpenDataSection
    openDataEyebrow: '公開數據 // 可重現基準',
    openDataHeading: 'Open Data 遙測與實車驗證',
    openDataRunsSuffix: ' 組基準執行 · OBB 零碰撞驗證',
    openDataDownloadsHeading: '直接下載研究檔案',
    dlSampleMeta: '160 組基準執行結果（JSON）',
    dlMetricsMeta: '表格式指標匯出（CSV）',
    dlPredictionsMeta: '預先登錄研究假說（JSON）',
    dlTemplateMeta: '實車對照紀錄範本（CSV）',
    dlNotebookMeta: 'GPU 雲端重現筆記本',
    tableSearchPlaceholder: '篩選編號 / 情境 / 策略…',
    tableSearchAria: '篩選基準測試紀錄',
    tableAllPolicies: '全部策略',
    tableAllScope: '全部範疇',
    tableScopeOfficial: '官方核心',
    tableScopeResearch: '研究延伸',
    tableShowingPrefix: '顯示 ',
    tableShowingMid: ' / ',
    tableShowingSuffix: ' 筆紀錄',
    thCode: '編號',
    thScenario: '情境',
    thPolicy: '策略',
    thDeadlock: '死鎖率',
    thRecovery: '脫困時間',
    thP95Wait: 'P95 等待',
    thMinTtc: '最小 TTC',
    thOvlpOff: '重疊 / 離道',
    reconHeading: '虛實比對驗證 // 實車紀錄 CSV',
    reconLoadTemplate: '[ 載入範本預覽 ]',
    reconDropPromptPrefix: '將 ',
    reconDropPromptSuffix: ' 拖曳至此，或點擊選擇檔案',
    reconDropSub: '100% 於瀏覽器端解析 · 自動比對情境編號與策略之模擬指標',
    reconErrNoRows: 'CSV 檔案中找不到有效的實車對照列。',
    reconErrParse: '無法解析 CSV 檔案格式。',
    reconErrTemplate: '無法載入實車對照範本檔案。',
    reconFilePrefix: '檔案：',
    reconMatchedPrefix: '已比對 ',
    reconMatchedMid: ' / ',
    reconMatchedSuffix: ' 列',
    reconMeanDeadlockDelta: '平均死鎖率誤差 Δ',
    reconMeanRecoveryDelta: '平均脫困時間誤差 Δ',
    reconSimPrefix: '模擬 ',
    reconObsMid: ' 對照實測 ',
    reconNa: '無資料',
    dataCardHeading: '資料卡 // 方法論與來源聲明',
    dataCardEngineTitle: '1:1 公制物理引擎：',
    dataCardEngineBody:
      '全部 40 類情境皆以 10 Hz 執行運動學自行車模型、IDM 跟車、Social Force 行人與機車閃避，以及 OBB 與 CBF 控制屏障函數，確保 160 組執行全程零碰撞、零離道與零禁行區越界。',
    dataCardDisclaimerTitle: '資料來源與非官方聲明：',
    dataCardDisclaimerFallback:
      '本平台所有物理軌跡、死鎖率與 eHMI 成效指標皆為開源研究模擬數據，非台灣交通部、車安中心（VSCC）或車廠官方實測遙測數據。30 項核心維度與 10 項研究延伸情境均已明確標示並附可查證之公開來源連結。',
    dataCardFooterLeft: 'TAD // TW-40 研究工作台',
    dataCardFooterRight: '1:1 公制 · 開源研究',

    // CommandPalette
    cmdkDialogLabel: 'TAD 40 情境指令面板',
    cmdkPlaceholder: '搜尋 40 類情境（S01–S40）或工作台指令…',
    cmdkClose: '[ 關閉 ]',
    cmdkEmpty: '找不到符合的情境或指令。',
    cmdkGroupScenarios: '情境索引 // S01 – S40',
    cmdkGroupCommands: '工作台指令',
    cmdkActiveTag: '[ 檢視中 ]',
    cmdkToggleLang: '切換介面語言（繁體中文 / 英文）',
    cmdkToggleLangHint: '[ 中 → EN ]',
    cmdkToggleTheme: '切換深色 / 淺色主題',
    cmdkThemeDarkToLight: '[ 深色 → 淺色 ]',
    cmdkThemeLightToDark: '[ 淺色 → 深色 ]',
    cmdkToggleCamera: '切換 2D 平面 / 2.5D 等角視角',
    cmdkCam25To2: '[ 2.5D → 2D ]',
    cmdkCam2To25: '[ 2D → 2.5D ]',
    cmdkToggleObb: '切換 OBB 碰撞邊界框線',
    cmdkToggleLanes: '切換車道線與禁行區圖層',
    cmdkToggleOcclusion: '切換視線盲區圖層',
    cmdkToggleMeters: '切換公尺標尺標註',
    cmdkToggleQuality: '切換渲染畫質（自動 / 高 / 輕量）',
    cmdkJumpIndex: '跳轉至 40 情境索引',
    cmdkJumpOpenData: '跳轉至公開數據與實車比對',
    cmdkFooterNav: '↑↓ 導覽 · ↵ 選擇 · Esc 關閉',

    // WebGLErrorBoundary
    webglEyebrow: 'WebGL // 安全備援',
    webglTitle: '3D 視圖暫時中斷',
    webglContextLost: '瀏覽器 WebGL 繪圖上下文已遺失或 GPU 資源受限。',
    webglRenderError: '3D 模擬畫布發生渲染異常，已安全攔截以維持工作台運作。',
    webglRetry: '[ 重新初始化 3D 畫布 ]',
  },
  en: {
    // TopNav
    navScrollTopAria: 'Scroll to top',
    navOpenCmdkAria: 'Open command palette',
    navOpenData: '[ open data ]',
    navThemeDark: '[ ☾ dark ]',
    navThemeLight: '[ ☀ light ]',
    navThemeToLightAria: 'Switch to light theme',
    navThemeToDarkAria: 'Switch to dark theme',
    navLangLabel: '[ ZH / EN ]',
    navLangAria: 'Switch to Traditional Chinese',

    // HeroSection
    heroEyebrow1: 'TAIWAN TAD BENCHMARK',
    heroEyebrow2: '1:1 METRIC SPATIAL PHYSICS',
    heroEyebrow3: 'SHAPELY OBB ZERO-COLLISION',
    heroTitleLine1Prefix: 'Taiwan TAD',
    heroTitleLine1Span: '40-Scenario',
    heroTitleLine2: 'Metric Physics Workbench',
    heroBody:
      '1:1 metric-scale reconstruction of 40 Taiwan-specific TAD road-test scenarios anchored to MOTC and VSCC disclosures—spanning 66° skewed-offset junctions, occluded wet-market mixed traffic, high-roof ambulance yielding, and freeway ramp merges to benchmark unsignalised deadlock recovery and eHMI intent boundaries.',
    heroCtaStage: '[ enter 1:1 stage ↗ ]',
    heroCtaIndexPrefix: '[ browse index // ',
    heroCtaIndexSuffix: ' ↓ ]',
    heroCtaCmdk: '[ ⌘K quick search ]',
    heroSpecScaleLabel: 'SCALE // 1:1 METRIC',
    heroSpecScaleValue: '4.75×1.92m EGO · 0.72m SCOOTER',
    heroSpecGateLabel: 'GATE // SHAPELY SAT',
    heroSpecGateValue: '0 OVERLAPS · 0 OFF-ROAD · 10 HZ',
    heroSpecScopeLabelPrefix: 'SCOPE // ',
    heroSpecScopeCore: 'OFFICIAL CORE',
    heroSpecScopeExt: 'RESEARCH EXT',
    heroSpecMatrixLabel: 'BENCHMARK // MATRIX',
    heroSpecMatrixValueSuffix: ' SCENARIOS × 4 POLICIES',
    heroScrollCue: 'SCROLL TO INDEX',

    // ScenarioIndex
    indexWatermark: 'SCENARIOS',
    indexEyebrow: 'INDEX // 40',
    indexHeading: 'Taiwan TAD Scenario Index',
    indexFilterAria: 'Filter scenarios by category',
    filterAll: 'ALL',
    filterWeather: 'Weather & Lighting',
    filterJunction: 'Junctions',
    filterHighway: 'Highways & Ramps',
    filterMixed: 'Mixed Traffic',
    filterResearch: 'Research Extension',
    scopeShortCore: 'CORE',
    scopeShortExt: 'EXT',
    scopeFullCore: 'Officially disclosed core dimension',
    scopeFullExt: 'Research extension scenario',
    specClearWidth: 'CLEAR WIDTH',
    specAxisAngle: 'AXIS ANGLE',
    specLaneWidth: 'LANE WIDTH',
    specOffset: 'OFFSET',
    specClass: 'CLASS',
    verifiedSource: 'VERIFIED SOURCE',
    openScenarioPrefix: '[ open ',
    openScenarioSuffix: ' ↗ ]',
    loadingCatalog: '[ loading 40 scenarios catalog... ]',
    previewCanvasAriaSuffix: 'road geometry schematic',
    previewCanvasAriaFallback: 'Road geometry schematic',
    previewLoadingGeom: 'LOADING GEOMETRY',
    previewSelectPrompt: 'SELECT SCENARIO',
    previewScaleTag: '1:1 METRIC CAD',

    // SimulationStage
    stageEyebrow: 'STAGE // 1:1 METRIC SIMULATION',
    stagePrev: '[ ← prev ]',
    stageNext: '[ next → ]',
    stageSwitch: '[ ⌘K switch ]',
    hudDeadlockPrefix: '● WAIT-FOR DEADLOCK (',
    hudDeadlockSuffix: ')',
    hudEhmiActive: '◆ eHMI INTENT SIGNAL ACTIVE',
    hoverSpeed: 'SPEED',
    hoverState: 'STATE',
    hoverEhmi: 'eHMI',
    hoverEhmiOn: 'ACTIVE',
    hoverEhmiOff: 'OFF',
    loadingTrajectoryPrefix: '[ loading 10Hz metric trajectory ',
    loadingTrajectorySuffix: '... ]',
    trajectoryErrorPrefix: '[ trajectory ',
    trajectoryErrorMid: ' unavailable: ',
    trajectoryErrorSuffix: ' ]',
    dockPlay: '[ play ]',
    dockPause: '[ pause ]',
    dockScrubberAria: 'Simulation timeline scrubber',
    dockCam2d: '[ 2d ]',
    dockCam25d: '[ 2.5d ]',
    dockObbOn: '[ obb: on ]',
    dockObbOff: '[ obb: off ]',
    dockLanesOn: '[ lanes: on ]',
    dockLanesOff: '[ lanes: off ]',
    dockOcclusionOn: '[ blind spots: on ]',
    dockOcclusionOff: '[ blind spots: off ]',
    dockMetersOn: '[ meters: on ]',
    dockMetersOff: '[ meters: off ]',
    dockRail: '[ rail ]',
    dockPanelToggle: '[ panel ]',
    dockQualityAuto: '[ quality: auto ]',
    dockQualityHigh: '[ quality: high ]',
    dockQualityEco: '[ quality: eco ]',
    qualityLabel: 'Quality',
    qualityAuto: 'Auto',
    qualityHigh: 'High',
    qualityEco: 'Eco',
    sheetExpand: 'Full',
    sheetHalf: 'Half',
    sheetCollapse: 'Peek',
    egoStatusCruise: 'Cruise',
    egoStatusYield: 'Yield',
    egoStatusHold: 'Hold',
    egoStatusAvoid: 'Avoid',
    egoStatusDeadlock: 'Deadlock',
    railTelemetryPrefix: 'TELEMETRY // ',
    railZeroCollisions: '0 COLLISIONS',
    railClearWidthSuffix: 'm clear',
    railWeatherLabel: 'WEATHER',
    railMetricsHeading: 'RUN METRICS',
    railMetricsAdjusted: 'ADJUSTED',
    kpiDeadlockRate: 'DEADLOCK RATE',
    kpiMeanRecovery: 'MEAN RECOVERY',
    kpiP95Wait: 'P95 WAIT',
    kpiMinTtc: 'MIN TTC',
    kpiLiveEgoSpeed: 'LIVE EGO SPEED',
    railPolicyHeading: 'NEGOTIATION POLICY',
    railSignalHeading: 'SIGNAL SENSITIVITY',
    signalDetectRate: 'Detect Rate',
    signalDetectAria: 'Signal detection rate',
    signalMisreadRate: 'Misread Rate',
    signalMisreadAria: 'Signal misread rate',
    signalEhmiOverride: 'eHMI Override',
    overrideAuto: 'auto',
    overrideOn: 'on',
    overrideOff: 'off',
    railEventLogPrefix: 'EVENT LOG (',
    railEventLogSuffix: ')',
    railNoEvents: '— no discrete events logged',

    // OpenDataSection
    openDataEyebrow: 'OPEN DATA // REPRODUCIBLE BENCHMARK',
    openDataHeading: 'Open Telemetry & Sim-to-Real Verification',
    openDataRunsSuffix: ' BENCHMARK RUNS · SHAPELY OBB VERIFIED',
    openDataDownloadsHeading: 'DIRECT ARTIFACT DOWNLOADS',
    dlSampleMeta: '160 benchmark runs',
    dlMetricsMeta: 'Tabular KPI export',
    dlPredictionsMeta: 'Pre-registered hypotheses',
    dlTemplateMeta: 'Sim-to-Real template',
    dlNotebookMeta: 'Colab H100/A100/L4/T4',
    tableSearchPlaceholder: 'Filter code / scenario / template...',
    tableSearchAria: 'Filter benchmark runs',
    tableAllPolicies: 'all policies',
    tableAllScope: 'all scope',
    tableScopeOfficial: 'official',
    tableScopeResearch: 'research',
    tableShowingPrefix: 'SHOWING ',
    tableShowingMid: ' / ',
    tableShowingSuffix: ' RUNS',
    thCode: 'CODE',
    thScenario: 'SCENARIO',
    thPolicy: 'POLICY',
    thDeadlock: 'DEADLOCK',
    thRecovery: 'RECOVERY',
    thP95Wait: 'P95 WAIT',
    thMinTtc: 'MIN TTC',
    thOvlpOff: 'OVLP / OFF',
    reconHeading: 'SIM-TO-REAL RECONCILIATION // EVIDENCE_LOG.CSV',
    reconLoadTemplate: '[ load template preview ]',
    reconDropPromptPrefix: 'Drop ',
    reconDropPromptSuffix: ' here or click to browse',
    reconDropSub:
      'Parsed 100% client-side · matches scenario_code & policy against simulated KPIs',
    reconErrNoRows: 'No valid evidence rows found in CSV.',
    reconErrParse: 'Failed to parse CSV file.',
    reconErrTemplate: 'Could not load evidence_log.template.csv.',
    reconFilePrefix: 'FILE: ',
    reconMatchedPrefix: 'MATCHED ',
    reconMatchedMid: ' / ',
    reconMatchedSuffix: ' ROWS',
    reconMeanDeadlockDelta: 'MEAN DEADLOCK Δ',
    reconMeanRecoveryDelta: 'MEAN RECOVERY Δ',
    reconSimPrefix: 'sim ',
    reconObsMid: ' vs obs ',
    reconNa: 'N/A',
    dataCardHeading: 'DATA CARD // METHODOLOGY & PROVENANCE',
    dataCardEngineTitle: '1:1 Metric Physics Engine:',
    dataCardEngineBody:
      'All 40 scenarios execute at 10 Hz using Kinematic Bicycle dynamics, IDM car-following, Social Force pedestrian/scooter avoidance, and Shapely OBB Control Barrier Functions enforcing zero collisions and zero off-road or forbidden-zone encroachments across all 160 runs.',
    dataCardDisclaimerTitle: 'Provenance & Non-Official Disclaimer:',
    dataCardDisclaimerFallback:
      'All physical trajectories, deadlock rates, and eHMI metrics on this platform are open-source simulated benchmark data, not official telemetry from Taiwan MOTC, VSCC, or any OEM. The 30 officially disclosed core dimensions and 10 research extension scenarios are clearly tagged with verifiable public source citations.',
    dataCardFooterLeft: 'TAD // TW-40 WORKBENCH',
    dataCardFooterRight: 'METRIC 1:1 · MIT OPEN RESEARCH',

    // CommandPalette
    cmdkDialogLabel: 'TAD 40-Scenario Command Palette',
    cmdkPlaceholder: 'Search 40 scenarios (S01–S40) or workbench commands...',
    cmdkClose: '[ esc ]',
    cmdkEmpty: 'No matching scenario or command.',
    cmdkGroupScenarios: 'SCENARIOS // S01 – S40',
    cmdkGroupCommands: 'WORKBENCH COMMANDS',
    cmdkActiveTag: '[ active ]',
    cmdkToggleLang: 'Switch Language (English / Traditional Chinese)',
    cmdkToggleLangHint: '[ EN → ZH ]',
    cmdkToggleTheme: 'Toggle Dark / Light Theme',
    cmdkThemeDarkToLight: '[ dark → light ]',
    cmdkThemeLightToDark: '[ light → dark ]',
    cmdkToggleCamera: 'Switch 2D CAD / 2.5D Isometric',
    cmdkCam25To2: '[ 2.5d → 2d ]',
    cmdkCam2To25: '[ 2d → 2.5d ]',
    cmdkToggleObb: 'Toggle OBB Wireframes',
    cmdkToggleLanes: 'Toggle Lane & Forbidden Zones',
    cmdkToggleOcclusion: 'Toggle Blind Spots Layer',
    cmdkToggleMeters: 'Toggle Metric Dimensions',
    cmdkToggleQuality: 'Cycle Render Quality (Auto / High / Eco)',
    cmdkJumpIndex: 'Jump to Scenario Index (40)',
    cmdkJumpOpenData: 'Jump to Open Data & Sim-to-Real',
    cmdkFooterNav: '↑↓ navigate · ↵ select · esc close',

    // WebGLErrorBoundary
    webglEyebrow: 'WEBGL // SAFE FALLBACK',
    webglTitle: '3D Viewport Interrupted',
    webglContextLost: 'The WebGL rendering context was lost or GPU resources are constrained.',
    webglRenderError: 'The 3D simulation viewport encountered a rendering error and recovered safely.',
    webglRetry: '[ reinitialize 3D canvas ]',
  },
} as const;

export type DictKey = keyof (typeof DICT)['en'];

export const POLICY_LABELS: Record<Locale, Record<PolicyId, { short: string; full: string }>> = {
  'zh-TW': {
    fixed_priority: { short: '固定路權', full: '固定路權規則' },
    conservative_wait: { short: '保守停等', full: '保守停等防禦' },
    cost_backoff: { short: '成本退讓', full: '成本倒車退讓' },
    ehmi_intent: { short: 'eHMI 協商', full: 'eHMI 意圖協商' },
  },
  en: {
    fixed_priority: { short: 'fixed_priority', full: 'Fixed Priority' },
    conservative_wait: { short: 'conservative_wait', full: 'Conservative Wait' },
    cost_backoff: { short: 'cost_backoff', full: 'Cost Backoff' },
    ehmi_intent: { short: 'ehmi_intent', full: 'eHMI Intent' },
  },
};

export const WEATHER_LABELS: Record<Locale, Record<WeatherKind, string>> = {
  'zh-TW': {
    clear_dry: '晴朗乾燥',
    humid_haze: '濕熱薄霧',
    light_rain: '細雨濕滑',
    heavy_downpour: '豪雨積水',
    dense_fog: '山區濃霧',
    windy_gust: '強陣側風',
  },
  en: {
    clear_dry: 'Clear & Dry',
    humid_haze: 'Humid Haze',
    light_rain: 'Light Rain',
    heavy_downpour: 'Heavy Downpour',
    dense_fog: 'Dense Fog',
    windy_gust: 'Windy Gust',
  },
};

export const TIME_OF_DAY_LABELS: Record<Locale, Record<TimeOfDay, string>> = {
  'zh-TW': {
    dawn_low_sun: '清晨低斜光',
    noon_harsh: '正午強光',
    dusk_rush: '黃昏尖峰',
    night_urban: '都會夜間',
    night_glare: '夜間眩光',
    tunnel_transition: '隧道口光差',
  },
  en: {
    dawn_low_sun: 'Dawn Low Sun',
    noon_harsh: 'Harsh Noon',
    dusk_rush: 'Dusk Rush',
    night_urban: 'Night Urban',
    night_glare: 'Night Glare',
    tunnel_transition: 'Tunnel Portal',
  },
};

export const MOTION_STATE_LABELS: Record<Locale, Record<EntityMotionState, string>> = {
  'zh-TW': {
    moving: '行進中',
    yielding: '禮讓中',
    deadlock: '死鎖停等',
    stopped: '靜止停等',
    reversing: '倒車退讓',
    emergency: '緊急優先',
  },
  en: {
    moving: 'MOVING',
    yielding: 'YIELDING',
    deadlock: 'DEADLOCK',
    stopped: 'STOPPED',
    reversing: 'REVERSING',
    emergency: 'EMERGENCY',
  },
};

export const ENTITY_TYPE_LABELS: Record<Locale, Record<EntityType, string>> = {
  'zh-TW': {
    ego: 'EGO 自駕車',
    sedan: '小客車',
    suv: '休旅車',
    taxi: '計程車',
    ambulance: '救護車',
    fire_truck: '消防車',
    bus: '市區公車',
    garbage_truck: '垃圾車',
    work_truck: '工程貨車',
    heavy_truck: '大貨車',
    semi_truck: '聯結車',
    scooter: '普通重機',
    bicycle: '自行車',
    pedestrian: '行人',
    ped_stroller: '嬰兒車行人',
    ped_wheelchair: '輪椅使用者',
    flagger: '交管旗手',
    crossing_guard: '導護志工',
  },
  en: {
    ego: 'EGO',
    sedan: 'SEDAN',
    suv: 'SUV',
    taxi: 'TAXI',
    ambulance: 'AMBULANCE',
    fire_truck: 'FIRE TRUCK',
    bus: 'CITY BUS',
    garbage_truck: 'GARBAGE TRUCK',
    work_truck: 'WORK TRUCK',
    heavy_truck: 'HEAVY TRUCK',
    semi_truck: 'SEMI TRUCK',
    scooter: 'SCOOTER',
    bicycle: 'BICYCLE',
    pedestrian: 'PEDESTRIAN',
    ped_stroller: 'STROLLER VRU',
    ped_wheelchair: 'WHEELCHAIR VRU',
    flagger: 'FLAGGER',
    crossing_guard: 'CROSSING GUARD',
  },
};

const EVENT_KIND_ZH: Record<string, string> = {
  deadlock: '死鎖',
  yield: '禮讓',
  ehmi: 'eHMI',
  recovery: '脫困',
  alert: '警戒',
  merge: '匯入',
  siren: '鳴笛',
  brake: '減速',
  stop: '停等',
  clear: '淨空',
  backoff: '退讓',
  pass: '通過',
  info: '資訊',
};

export function formatEventKind(locale: Locale, kind: string): string {
  const key = kind.trim().toLowerCase();
  if (locale === 'en') {
    return hasCjk(kind) ? 'EVENT' : kind.toUpperCase();
  }
  return EVENT_KIND_ZH[key] ?? '事件';
}

const ROAD_CLASS_ZH: Record<string, string> = {
  freeway: '國道高速公路',
  expressway: '快速道路',
  urban: '市區幹道',
  urban_arterial: '市區幹道',
  narrow_alley: '窄巷交會',
  peak_market: '傳統市場廊道',
  night_market: '夜市混流街區',
  skewed_offset_junction: '斜交偏移路口',
  multi_leg_junction: '多岔路口',
  roundabout: '圓環路口',
  workzone: '施工縮減路段',
  tunnel: '隧道出入口',
  mountain_curve: '山區彎道',
  rural_bay: '鄉道避車彎',
  garage_ramp: '地下車道坡道',
  school_zone: '學區通學道',
  emergency_corridor: '緊急禮讓廊道',
};

const ROAD_CLASS_EN: Record<string, string> = {
  freeway: 'Freeway',
  expressway: 'Expressway',
  urban: 'Urban Arterial',
  urban_arterial: 'Urban Arterial',
  narrow_alley: 'Narrow Alley',
  peak_market: 'Wet Market',
  night_market: 'Night Market',
  skewed_offset_junction: 'Skewed Junction',
  multi_leg_junction: 'Multi-Leg Junction',
  roundabout: 'Roundabout',
  workzone: 'Workzone Taper',
  tunnel: 'Tunnel Portal',
  mountain_curve: 'Mountain Curve',
  rural_bay: 'Passing Bay',
  garage_ramp: 'Garage Ramp',
  school_zone: 'School Zone',
  emergency_corridor: 'Emergency Corridor',
};

export function formatRoadClass(
  locale: Locale,
  roadClass: string | undefined | null,
  fallbackEn: string,
  fallbackZh: string
): string {
  const raw = (roadClass ?? '').trim();
  const key = raw.toLowerCase();
  if (locale === 'en') {
    if (ROAD_CLASS_EN[key]) return ROAD_CLASS_EN[key];
    if (raw && !hasCjk(raw)) return raw.replace(/_/g, ' ');
    return hasCjk(fallbackEn) ? 'Urban Road' : fallbackEn;
  }
  if (ROAD_CLASS_ZH[key]) return ROAD_CLASS_ZH[key];
  if (raw && hasCjk(raw)) return raw;
  return fallbackZh || '市區道路';
}

export function useT() {
  const locale = useSimStore((s) => s.locale);
  const setLocale = useSimStore((s) => s.setLocale);
  const toggleLocale = useSimStore((s) => s.toggleLocale);

  const t = useCallback(
    (key: DictKey): string => DICT[locale][key],
    [locale]
  );

  return { t, locale, setLocale, toggleLocale };
}
