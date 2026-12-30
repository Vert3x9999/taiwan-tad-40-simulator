# _RUN0_AUDIT.md — TAD Taiwan 唯讀專案偵查與跨對話交接基準（Run 0）

> 產生時間：2026-12-30（Run 0 唯讀盤點）
> 專案：`taiwan-tad-40-simulator`｜正式站：`https://taiwan-tad-40-simulator.vercel.app/`
> 部署邊界：**Vercel Root Directory = `web/`**（所有 Run 1–5 程式碼變更僅限於 `web/` 內，嚴禁動根目錄舊檔 `index.html` / `app.js` / `styles.css`、嚴禁 `git commit` / `git push` / `npx vercel`）。

---

## 1. 目錄與部署結構（`web/`）

### 1.1 框架與套件清單（取自 `web/package.json`）
- **Runtime / UI**：`react ^19.3.1`、`react-dom ^19.3.1`、`tailwindcss ^4.3.5`（`@tailwindcss/vite ^4.3.5`）、`framer-motion ^15.0.3`、`lenis ^1.3.32`、`cmdk ^1.1.1`、`lucide-react ^1.96.0`、`clsx ^2.1.1`、`tailwind-merge ^3.7.3`、`zustand ^5.1.1`
- **3D / WebGL**：`three ^0.187.0`、`@types/three ^0.187.0`、`@react-three/fiber ^9.8.2`、`@react-three/drei ^10.7.9`、`@react-three/postprocessing ^3.2.2`、`postprocessing ^6.39.6`、`maath ^0.10.8`
- **建置與測試**：`vite ^8.4.6`（`base: '/'`、Rolldown 手動切分 `vendor-three / vendor-react / vendor-postfx / vendor-r3f / vendor-motion`）、`typescript ^7.1.2`、`@vitejs/plugin-react ^6.4.0`、`playwright ^1.66.1`、`@gltf-transform/cli ^4.5.1`
- **Scripts**：
  - `dev`: `vite --port 5173 --host`
  - `typecheck`: `tsc --noEmit`
  - `build`: `vite build`
  - `preview`: `vite preview --port 4173 --host`

### 1.2 TypeScript 與 Vercel 部署設定
- **`web/tsconfig.json`**：僅含 `include: ["src"]`（`strict: true`、`noEmit: true`），避免 Vercel 編譯 Serverless 函式時誤載 `vite/client`。
- **`web/api/tsconfig.json`**：獨立設定 `types: ["node"]`、`include: ["./**/*.ts"]`。
- **`web/vercel.json`（存在）**：
  - Immutable 長效快取：`/draco/(.*)`、`/(.*)\.glb`（`model/gltf-binary`）、`/(.*)\.wasm`（`application/wasm`）、`/assets/(.*)`（`max-age=31536000, immutable`）
  - 資料快取：`/data/(.*)`（`max-age=300, stale-while-revalidate=3600`）、`/favicon.svg`（`86400`）
  - **SPA Rewrite**：`/((?!api/|data/|assets/|models/|draco/|favicon\.svg$).*) -> /index.html`

### 1.3 實際檔案地圖（`web/`）
- **`web/api/`（3 檔）**：`tad-ask.ts` (1054L)、`tad-news.ts` (259L)、`tsconfig.json` (260 B)
- **`web/src/assets/`（2 檔）**：`marble_portoro_dark.webp` (19,504 B)、`marble_calacatta_light.webp` (13,182 B)
- **`web/src/components/`（17 檔）**：
  - `TopNav.tsx` (226L)、`HeroSection.tsx` (326L)、`HeroShader.tsx` (299L)
  - `AboutPlatformSection.tsx` (154L)、`AutomotiveBlueprintSvg.tsx` (394L)
  - `FeaturedScenariosSection.tsx` (305L)、`ScenarioIndex.tsx` (647L)、`ScenarioPreviewCanvas.tsx` (564L)
  - `TrafficIntelligenceSection.tsx` (522L)、`HowItWorksSection.tsx` (122L)、`OpenDataSection.tsx` (616L)、`FooterSection.tsx` (151L)
  - `SimulationStage.tsx` (3343L)、`SceneCanvas.tsx` (973L)、`CommandPalette.tsx` (302L)、`TadAiWidget.tsx` (1179L)、`WebGLErrorBoundary.tsx` (135L)
- **`web/src/scene/`（24 檔）**：
  - 核心交規與燈號（嚴格保護）：`signalPhaseController.ts` (1205L)、`taiwanTrafficRules.ts` (692L)、`vehicleLights.ts` (476L)
  - 資產與材質：`ModelLoader.tsx` (805L)、`themePalette.ts` (436L)、`LookDevRig.tsx` (239L)、`WeatherClimateRig.tsx` (1019L)、`BuildingMassing.tsx` (1206L)、`RoadSurfaceMesh.tsx` (1303L)、`RoadNoiseLayer.tsx` (559L)
  - 台灣道路與結構：`TaiwanMarkingsLayer.tsx` (1924L)、`TaiwanSignalsRig.tsx` (1318L)、`TaiwanStructuresRig.tsx` (2225L)、`SpiralParkingStructure.tsx` (729L)、`coords.ts` (146L)
  - 模型與覆蓋層：`models/VehicleModels.tsx` (720L)、`models/VruModels.tsx` (521L)、`models/StreetPropsInstanced.tsx` (1680L)、`OverlayLayers.tsx` (1041L)、`OcclusionLayer.tsx` (387L)、`occlusion2d.ts` (1088L)、`PathRibbon.tsx` (578L)、`SafeAreaHudOverlay.tsx` (480L)、`PerfGovernor.tsx` (183L)
- **`web/src/` 其他模組**：`App.tsx` (599L)、`index.css`、`hooks/useThemeTransition.ts` (116L)、`store/simStore.ts` (299L)、`data/siteKnowledgeBase.ts` (751L)、`data/trafficIntelligence.ts` (95L)、`i18n/dict.ts` (1181L)、`types/tad.ts` (743L)、`utils/device.ts` (69L)、`utils/tadAiEngine.ts` (1083L)、`utils/tadAiParser.ts` (405L)

---

## 2. 首頁與路由架構

- **無第三方 Router**：由 `web/src/App.tsx` 以狀態 `viewMode: 'editorial' | 'simulator'` 控制雙模式切換。
- **URL 啟動條件**：若網址含 `?view=sim`、`?showcase=tw-structures` 或 hash 為 `#stage`，初始直接進入 `simulator`；否則預設為 `editorial` 編輯式首頁。
- **`editorial` 模式區塊順序**：
  1. `TopNav`（固定頂欄、`layoutId="topnav-active-pill"` 捲動追蹤 `activeSection`、手機滑落抽屜 `mobile-nav-drawer`）
  2. `HeroSection` (`#hero`)：Portoro / Calacatta 大理石背景 + `HeroShader` 透明汽車車道疊層 + 右側 1:1 `ScenarioPreviewCanvas`（4 題快速切換：`S01 / S15 / S31 / S40`）
  3. `AboutPlatformSection` (`#about`)：非對稱介紹 + `AutomotiveBlueprintSvg` + 物理工程基準表
  4. `FeaturedScenariosSection` (`#scenarios`)：6 題精選聚光燈（`S01 / S15 / S25 / S30 / S31 / S40`）+ 按需展開完整 40 題 `ScenarioIndex`（含關鍵字搜尋、7 大分類、國道 4 子分類）
  5. `TrafficIntelligenceSection` (`#intelligence`)：第一層台灣官方常設基準（3 條）+ 第二層 `/api/tad-news` 即時 RSS（本機靜態預覽誠實降級）+ `問 TAD 助理`
  6. `HowItWorksSection` (`#how-it-works`)：三步驟操作流程＋公開數據入口
  7. `OpenDataSection`（由 `openDataVisible` 按需展開，含 160 組結果表、CSV 下載與實車對帳上傳）
  8. `FooterSection`
- **`simulator` 模式**：頂部緊湊上下文列（`← 返回平台首頁`｜`40 情境切換 ⌘K`｜`公開數據`）＋ `SimulationStage`。
- **全域常駐**：`CommandPalette`（`⌘K` / `Ctrl+K`）與 `TadAiWidget` 掛載於 `App.tsx` 根層，跨模式保留對話歷史。

---

## 3. 40 種情境完整盤點表（取自 `web/public/data/scenarios_40.json`）

> **全 40 題通用控制項**（`SimulationStage.tsx`）：
> - **4 種協商策略**：`fixed_priority`、`conservative_wait`、`cost_backoff`、`ehmi_intent`
> - **訊號與感測參數**：偵測率（`detectRate` 滑桿）、誤讀率（`misreadRate` 滑桿，預設見下表 `dp_mis`）、`eHMI 覆寫`（`auto / on / off`）
> - **天候即時覆寫（Axis 1a）**：`default / clear_dry / heavy_downpour / dense_fog`
> - **視角與圖層**：`2D / 2.5D / FSD`、播放速度 `0.5x–2x`、`衝突慢播`、`循環模式 (all/conflict/once)`、圖層（`OBB / 車道 / 視線盲區 / 公尺標尺`）
> - **情境專屬矩陣軸**（由資料欄位與 `SimulationStage.tsx` 規則觸發）：市集時段（`S31, S32, S37`）、事故嚴重度（`S25, S34`）、車流／停車密度（`S39, S20` 及 `S14/15/19/21/31/33/34/35`）、對方態度配合／拒讓（`S05, S06, S09, S40` 及 `S14/15/18/20/29/36`）、工區規模（`S24/26/27/28/32/34/36/38`）。

| ID | 原始標題 | 分類（範圍） | 預設天候／時段 | 藍圖／淨寬(m) | 預設誤讀率 | 特殊差異欄位（資料與專屬控制軸） |
|---|---|---|---|---|---|---|
| S01 | 標準台灣多燈大十字路口待轉與左轉交織（正午強逆光） | 天候與日夜 (official) | `clear_dry` / `noon_harsh` | `tw_standard_4way_signal` / 13.0 | 0.05 | `signals=[leading_ped_interval]`, `markings=4` |
| S02 | 跨河長橋白實線機車道與強側風暴雨匯流（里嶺大橋型） | 天候與日夜 (official) | `heavy_downpour` / `dusk_rush` | `river_bridge_liling` / 8.75 | 0.20 | 橋樑專屬鏡頭預設 `bridge`（禁設號誌白名單） |
| S03 | 濃霧低能見度路段會車 | 天候與日夜 (official) | `dense_fog` / `dawn_low_sun` | `mountain_fog_blind_curve` / 6.8 | 0.20 | `markings=1` |
| S04 | 晨間尖峰低角度斜陽逆光 | 天候與日夜 (official) | `clear_dry` / `dawn_low_sun` | `commuter_arterial_dawn` / 8.7 | 0.20 | `signals=[reversible_gantry]`, `markings=4` |
| S05 | 夜間市區招牌眩光與對向遠光燈 | 天候與日夜 (official) | `clear_dry` / `night_glare` | `narrow_alley_4way_290` / 2.9 | 0.20 | `opponent_modes=[yielding,non_yielding]`, `signals=[flashing_yellow_red]` |
| S06 | 雨夜不對稱窄巷電線桿凸出與隔熱紙反光會車 | 天候與日夜 (official) | `heavy_downpour` / `night_glare` | `asymmetric_alley_pole_310` / 3.1 | 0.35 | `opponent_modes=[yielding,non_yielding]`, `hazards=[creep_and_peek]` |
| S07 | 長隧道出入口明暗驟變與主線慢車安全變道 | 天候與日夜 (official) | `humid_haze` / `tunnel_transition` | `freeway_tunnel_portal` / 7.3 | 0.05 | 隧道專屬鏡頭預設 `tunnel`（厚壁剖面） |
| S08 | 黃昏暮色低對比暗衣行人穿越 | 天候與日夜 (official) | `humid_haze` / `dusk_rush` | `dusk_twilight_crosswalk` / 8.7 | 0.20 | `signals=[flashing_ped_signal]`, `markings=1` |
| S09 | 無號誌十字窄巷四車循環會車 | 複雜路口與路線 (official) | `clear_dry` / `noon_harsh` | `narrow_alley_4way_270` / 2.7 | 0.20 | `opponent_modes=[yielding,non_yielding]` |
| S10 | 多岔五叉／六叉複雜路口匯流 | 複雜路口與路線 (official) | `clear_dry` / `dusk_rush` | `multi_leg_6way_plaza` / 13.0 | 0.20 | `signals=[leading_ped_interval]`, `markings=4` |
| S11 | 不對稱偏移十字路口交錯通過 | 複雜路口與路線 (official) | `humid_haze` / `dusk_rush` | `skewed_offset_66deg` / 6.5 | 0.20 | `markings=2`（66° 偏移路口） |
| S12 | 無左轉專用道對向待轉交織 | 複雜路口與路線 (official) | `humid_haze` / `noon_harsh` | `multi_leg_5way_urban` / 13.0 | 0.20 | `markings=4`（靜止左轉待行亮左燈＋煞車燈） |
| S13 | 畸零圓環無標線匯入與禮讓 | 複雜路口與路線 (official) | `humid_haze` / `dawn_low_sun` | `asymmetric_roundabout_tw` / 6.0 | 0.20 | 單圓環逆時針切線匯入 |
| S14 | 匝道交維切換與儀控匯流（導流錐改道與綠燈釋放節奏） | 複雜路口與路線 (official) | `windy_gust` / `dusk_rush` | `ramp_metering_workzone_merge` / 7.3 | 0.05 | `highway_subcategory=ramp_metering_merge`, 國道鏡頭／密度／對方態度 |
| S15 | 下交流道排隊回堵（鳳山／台 88 風格主線溢流與防插隊） | 複雜路口與路線 (official) | `heavy_downpour` / `dusk_rush` | `fengshan_exit_queue_spillback` / 10.95 | 0.05 | `highway_subcategory=exit_queue_spillback`, `hazards=[off_tracking_blindspot]`, 3.00m 路肩 |
| S16 | 山坡 8% 縱坡斜交路口盲區匯入與重煞會車 | 複雜路口與路線 (official) | `dense_fog` / `dawn_low_sun` | `hillside_8pct_skew_junction` / 7.4 | 0.20 | `markings=1`, `hazards=[creep_and_peek]`（8% 縱坡高程） |
| S17 | 無實體人行道社區單線巷弄 | 複雜路口與路線 (official) | `light_rain` / `dusk_rush` | `community_shared_lane` / 5.8 | 0.20 | `signals=[rail_crossing]`, `markings=3`（平交道防堵） |
| S18 | 無標線Ｔ字巷口盲區轉出 | 複雜路口與路線 (official) | `light_rain` / `dawn_low_sun` | `t_junction_blind_alley` / 5.4 | 0.20 | `hazards=[creep_and_peek]`, 對方態度矩陣 |
| S19 | 汽機車高密度併行混流 | 混流與施工干擾 (official) | `clear_dry` / `dusk_rush` | `scooter_arterial_3lane` / 17.8 | 0.20 | `markings=5`, `hazards=[micro_ebike,divider_gap_cutin]`, 密度矩陣 |
| S20 | 國道三線塞車走走停停連鎖煞車波浪與出口插隊 | 混流與施工干擾 (official) | `humid_haze` / `noon_harsh` | `freeway_stop_and_go_jam` / 10.95 | 0.20 | `density_modes=[low,high]`, `highway_subcategory=stop_and_go_wave`, 3.00m 路肩 |
| S21 | 機車待轉區溢流與突然切入 | 混流與施工干擾 (official) | `light_rain` / `dusk_rush` | `scooter_waiting_box_junction` / 17.8 | 0.35 | `markings=3`, 密度矩陣 |
| S22 | 行人密集商圈斑馬線連續停讓 | 混流與施工干擾 (official) | `light_rain` / `night_urban` | `commercial_zebra_plaza` / 9.9 | 0.20 | `signals=[flashing_ped_signal,exclusive_ped_phase]`, `markings=1` |
| S23 | 學校周邊上下學接送臨停混亂區 | 混流與施工干擾 (official) | `light_rain` / `dawn_low_sun` | `school_zone_dropoff` / 13.0 | 0.20 | `signals=[leading_ped_interval]`, `markings=2`, `hazards=[dooring_event]` |
| S24 | 道路施工圍籬縮減為單線輪放 | 混流與施工干擾 (official) | `clear_dry` / `night_urban` | `workzone_taper_flagger` / 3.75 | 0.20 | `hazards=[off_tracking_blindspot]`, 工區規模矩陣 |
| S25 | 道路車禍事故雙閃靜止車、三角警示牌與交管借道繞行 | 混流與施工干擾 (official) | `light_rain` / `night_glare` | `road_crash_incident_bypass` / 3.75 | 0.35 | `crash_severities=[minor,moderate,severe]`, `hazards=[double_parking_bypass]` |
| S26 | 公車靠站切出與乘客下車遮擋盲區 | 混流與施工干擾 (official) | `light_rain` / `dusk_rush` | `bus_stop_curb_pocket` / 13.0 | 0.20 | `hazards=[off_tracking_blindspot]`, 工區規模矩陣 |
| S27 | 違規併排臨停迫使跨越中線會車 | 混流與施工干擾 (official) | `clear_dry` / `noon_harsh` | `double_parked_arterial` / 17.8 | 0.20 | `hazards=[double_parking_bypass,micro_ebike,dooring_event]`, 工區規模矩陣 |
| S28 | 騎樓外送機車逆向竄出與違停卸貨開門盲區 | 混流與施工干擾 (official) | `heavy_downpour` / `night_urban` | `arcade_counterflow_curb_28` / 17.8 | 0.35 | `markings=3`, `hazards=[double_parking_bypass]`, 工區規模矩陣 |
| S29 | 閃光黃紅燈不對稱路口閃燈禮讓／催促語意歧義 | 混流與施工干擾 (official) | `windy_gust` / `dusk_rush` | `asymmetric_flash_junction_tw` / 8.4 | 0.35 | `signals=[flashing_yellow_red]`, `markings=1`, 對方態度矩陣 |
| S30 | 救護車／緊急車輛鳴笛避讓 | 混流與施工干擾 (official) | `clear_dry` / `dusk_rush` | `emergency_boulevard_wide` / 17.8 | 0.05 | `markings=1`（合法靠右亮右燈讓道、零壓庇護島） |
| S31 | 傳統早市／觀光夜市超高密度人車混流（時段可切換） | 研究延伸場景 (extended) | `humid_haze` / `dawn_low_sun` | `peak_wet_market_420` / 4.2 | 0.20 | `market_periods=[morning,night]`, `hazards=[micro_ebike]`, 密度矩陣 |
| S32 | 管制型封街徒步區拒馬阻斷與周邊巷道臨停下客 | 研究延伸場景 (extended) | `clear_dry` / `night_urban` | `night_market_barricade_dropoff` / 7.6 | 0.20 | 市集時段／工區規模矩陣 |
| S33 | 旋轉式立體停車場連續螺旋斜坡與盲角會車（汽機車分離） | 研究延伸場景 (extended) | `clear_dry` / `dawn_low_sun` | `spiral_parking_ramp_3d` / 7.2 | 0.35 | `parking_spiral` 專屬鏡頭（3D 螺旋坡道 `dz=3.69m`、禁號誌） |
| S34 | 國道事故占用回堵與封道改道（防撞箭頭車與強制分流） | 研究延伸場景 (extended) | `humid_haze` / `dusk_rush` | `freeway_crash_closure_diversion` / 10.95 | 0.35 | `crash_severities=[minor,moderate,severe]`, `highway_subcategory=crash_lane_closure`, `hazards=[off_tracking_blindspot]` |
| S35 | 社區地下單線坡道停車場會車退讓 | 研究延伸場景 (extended) | `clear_dry` / `tunnel_transition` | `underground_garage_ramp` / 4.2 | 0.20 | 連續擋土牆、車道橫樑、柵欄機連動（禁號誌） |
| S36 | 窄巷超商卸貨貨車佔道雙向僵持 | 研究延伸場景 (extended) | `clear_dry` / `night_urban` | `alley_delivery_bottleneck` / 3.3 | 0.20 | `hazards=[double_parking_bypass]`, 對方態度／工區規模矩陣 |
| S37 | 傳統廟會陣頭繞境臨時封路與人潮 | 研究延伸場景 (extended) | `windy_gust` / `dusk_rush` | `temple_procession_corridor` / 4.6 | 0.35 | 市集時段矩陣 |
| S38 | 醫院急診與復康巴士臨停區混流 | 研究延伸場景 (extended) | `light_rain` / `night_urban` | `hospital_er_dropoff` / 17.8 | 0.20 | `markings=2`, 工區規模矩陣 |
| S39 | 平面停車場通道尋位、鄰車倒車出庫盲區與購物行人突穿 | 研究延伸場景 (extended) | `clear_dry` / `noon_harsh` | `surface_parking_lot_250` / 6.8 | 0.20 | `density_modes=[low,high]`（禁號誌） |
| S40 | 鄉間極窄農路（3.05m 單車寬無避車彎）退讓與拒讓倒車破局 | 研究延伸場景 (extended) | `dense_fog` / `dawn_low_sun` | `rural_ultra_narrow_farm_300` / 3.05 | 0.20 | `opponent_modes=[yielding,non_yielding]`, `narrow_farm` 專屬鏡頭（禁號誌） |

---

## 4. 模擬器與 3D 核心地圖

| 檔案 | 行數 | 核心職責 |
|---|---|---|
| `src/components/SimulationStage.tsx` | 3343L | 模擬主控台：軌跡載入、RAF 時間軸推進（`progress: 0 -> 1`）、衝突慢播、5 軸參數矩陣、號誌/交規即時演算、右側遙測面板、雙層播放控制塢、邊界翻轉 Hover Tooltip |
| `src/components/SceneCanvas.tsx` | 973L | R3F `<Canvas>` 容器、3 種視角（`2D / 2.5D / FSD`）與 6 種情境鏡頭預設、`maath` 阻尼運鏡＋指標/滾輪即時接管、GLB 進度條 |
| `src/components/ScenarioPreviewCanvas.tsx` | 564L | 首頁與探索器用輕量 2D Canvas 1:1 Shapely 幾何預覽（含動態車流點與比例尺） |
| `src/scene/SafeAreaHudOverlay.tsx` | 480L | 3D 世界座標投影至螢幕安全區的公尺標註卡（防重疊、防切邊 `size.w - item.x - safeInset`） |
| `src/scene/LookDevRig.tsx` | 239L | ACESFilmic ToneMapping、程序式 4-Lightformer IBL（零外部 HDR）、N8AO + 主題分級 Bloom（Light `1.65` / Dark `1.25`）與 SwiftShader 安全旁路 |
| `src/scene/WeatherClimateRig.tsx` | 1019L | 6 種天氣 × 6 種時段光照、雨絲 `InstancedMesh`、路面濕滑反光、霧氣、對向遠光眩光錐 |
| `src/scene/TaiwanSignalsRig.tsx` | 1318L | 台灣 3–5 燈懸臂號誌、小綠人、平交道與號誌禁設白名單（讀取 `signalPhaseController`） |
| `src/scene/models/VehicleModels.tsx` | 720L | 2025 Model Y 與全車隊 GLB 實例化、零 GC 淡出、頭尾燈／方向燈／煞車燈／倒車燈渲染（讀取 `vehicleLights`） |
| `src/scene/themePalette.ts` | 436L | 深淺雙主題 3D 場景全色票（含柏油、人行道、標線、照明、導引帶與物件色彩） |
| `src/store/simStore.ts` | 299L | Zustand 全域狀態；區分 React 狀態與 `getState()` 原地突變（`liveFrame`、`liveSignalPhase` 零重繪供 `useFrame` 讀取） |

---

## 5. 交規與物理保護名單（不可破壞契約）

- **`web/src/scene/signalPhaseController.ts` (1205L)**：
  - 被 `SimulationStage.tsx` 與 `TaiwanSignalsRig.tsx` 呼叫；內部依賴 `taiwanTrafficRules.ts`。
  - 提供全 15 個號誌化路口零衝突相位狀態機（主軸／橫軸綠黃全紅與停止線停等基準）。
- **`web/src/scene/taiwanTrafficRules.ts` (692L)**：
  - 被 `SimulationStage.tsx`、`signalPhaseController.ts`、`StreetPropsInstanced.tsx` 呼叫。
  - 負責 `ego / scripted_hazard / ambient_traffic / vru` 語意分界、機車慢車道紀律、行穿線 VRU 優先、國道右側 `3.00m` 路肩與 2D SAT OBB 防穿模保護。
- **`web/src/scene/vehicleLights.ts` (476L)**：
  - 被 `SceneCanvas.tsx`、`VehicleModels.tsx`、`StreetPropsInstanced.tsx` 呼叫。
  - 定義右手座標局部左右向量、1.5Hz 全域閃爍相位、左右方向燈正確性、雙黃警示燈與獨立煞車／倒車燈。
- **Model Y GLB & Draco 絕對路徑契約（`web/src/scene/ModelLoader.tsx`）**：
  - `MODELS_BASE_URL = "${normalizedBase}models/"`（預載 `/models/ego_sedan.glb`，185,440 B，2025 Model Y `4.79m × 1.92m × 1.62m`；另含 22 支車隊／行人／街景 GLB，合計 23 檔）。
  - `DRACO_DECODER_PATH = "${normalizedBase}draco/"`（自託管 `draco_decoder.js`、`draco_decoder.wasm`、`draco_wasm_wrapper.js`）。

---

## 6. 深淺色切換機制與硬編碼掃描

- **切換機制（`web/src/hooks/useThemeTransition.ts`）**：
  - 透過 `document.documentElement.setAttribute('data-theme', next)` 同步切換 `.dark` / `.light` class，持久化於 `localStorage('tad-theme')`（並由 `web/index.html` 內嵌腳本防首屏閃爍）。
  - 支援 View Transitions API `520ms` 圓形展開切換，若使用者啟用 `prefers-reduced-motion: reduce` 則自動即時切換。
- **硬編碼 `#FFFFFF` / `#000000` / 藍色選中態掃描結果**：
  - **UI 元件層（`web/src/components/`、`web/src/index.css`）**：**`0` 處實際硬編碼 `#FFFFFF`、`#000000`、`bg-white`、`bg-black` 或舊版藍色選中態**（僅 `index.css:17,85` 註解文字提及 `Zero #000000` / `Zero #FFFFFF`）。
  - **3D 場景層（`web/src/scene/`）**：共 21 處 `#FFFFFF` / `#000000`，均屬 3D PBR 材質底色（乘以貼圖或遮影用）：`ModelLoader.tsx:241`、`StreetPropsInstanced.tsx:193,1262`、`VehicleModels.tsx:152,630`、`VruModels.tsx:215,448`、`RoadNoiseLayer.tsx:226`、`RoadSurfaceMesh.tsx:1287`、`SpiralParkingStructure.tsx:72,559`、`TaiwanMarkingsLayer.tsx:62,154`、`TaiwanSignalsRig.tsx:356,553,848`、`TaiwanStructuresRig.tsx:86,217`、`themePalette.ts:337,346,365`。

---

## 7. TAD 助理與 Serverless API 介面

- **`web/api/tad-ask.ts` (1054L — 嚴禁改動)**：
  - 4 層自動路由：`[1]` 前端 `colabUrl` 覆寫 → `[2]` 伺服器 `COLAB_AI_ENDPOINT` → `[3]` `GEMINI_API_KEY`（優先 `gemini-3.8-flash`，fallback `gemini-3.5-flash-lite`）→ `[4]` 本機離線知識庫（絕不回 HTTP 500）。
- **`web/api/tad-news.ts` (259L)**：
  - 零金鑰 Google News Taiwan RSS 聚合端點（`GET /api/tad-news?locale=zh-TW|en`，3 組查詢、`4500ms` 逾時、`Cache-Control: public, s-maxage=1800, stale-while-revalidate=86400`，失敗誠實降級回傳空陣列）。
- **`web/src/components/TadAiWidget.tsx` (1179L) 外部互動介面**：
  - **已具備外部開啟＋預填自動送出介面**：props `externalPrompt?: { id: number; text: string } | null` 與 `onConsumeExternalPrompt?: () => void`（透過 `App.tsx` 的 `queuedAiPrompt` 驅動，`TrafficIntelligenceSection` 的 `問 TAD 助理` 已完整串接）。
  - **反饋控制模擬器介面**：`onApplyPreset`、`onExecuteUiAction`、`onScrollToSection`，並配合 `useSimStore.requestScenarioPreset(preset)` 原子切換情境與 5 軸參數矩陣。

---

## 8. 靜態材質資產檢查

- **`web/public/`**：**無任何石材／大理石貼圖**（僅包含 `data/`、`draco/`、`models/`、`favicon.svg`）。
- **`web/src/assets/`**：**已存在兩張本地程序化生成的 WebP 大理石紋理**（由 Vite 直接打包進 `/assets/`）：
  - `web/src/assets/marble_portoro_dark.webp`（`19,504 B`，深色 Portoro 黑金花）
  - `web/src/assets/marble_calacatta_light.webp`（`13,182 B`，淺色 Calacatta Oro 米白金紋）
  - 目前已在 `web/src/index.css` 以 `--marble-slab-img` 綁定。

---

## 9. 表單無障礙現況（`<input>` / `<select>` / `<textarea>` 全掃描）

全站 `web/src/` 共掃描到 **10 個表單欄位**，目前 **10/10 皆已具備 `id`、`name` 以及 `aria-label` 或 `<label htmlFor>`（缺漏數 = `0`）**：
1. `CommandPalette.tsx:59` `<Command.Input id="cmdk-scenario-search" name="cmdk-scenario-search" aria-label=...>`
2. `OpenDataSection.tsx:313` `<input id="opendata-table-search" name="opendata-table-search" aria-label=...>`
3. `OpenDataSection.tsx:484` `<input id="opendata-evidence-csv" name="evidenceCsv" aria-label=...>`
4. `ScenarioIndex.tsx:298` `<input id="index-scenario-search" name="scenarioSearch" aria-label=...>`
5. `SimulationStage.tsx:2139` `<input id="sim-detect-rate" name="detectRate" aria-label=...>`
6. `SimulationStage.tsx:2174` `<input id="sim-misread-rate" name="misreadRate" aria-label=...>`
7. `SimulationStage.tsx:2870` `<input id="sim-timeline-scrubber" name="playheadSec" aria-label=...>`
8. `TadAiWidget.tsx:877` `<input id="tad-ai-colab-url" name="colabUrl">`（配 `<label htmlFor="tad-ai-colab-url">`）
9. `TadAiWidget.tsx:893` `<input id="tad-ai-colab-token" name="colabToken">`（配 `<label htmlFor="tad-ai-colab-token">`）
10. `TadAiWidget.tsx:1126` `<input id="tad-ai-question-input" name="question" aria-label=...>`

---

## 10. 風險清單（重構 `SimulationStage` 與 3D 主題切換最易踩的坑）

1. **`useSimStore` 零重繪原地突變陷阱**：`liveFrame`、`liveActors`、`liveSignalPhase` 刻意透過 `get()` 原地寫入而不呼叫 `set()`，讓 `useFrame` 60fps 零重繪讀取；切勿改成 React `setState`，否則 3D 幀率會暴跌。
2. **`SimulationStage.tsx` (3343L) 時間軸獨立性**：主 RAF 迴圈驅動 `progress`（`0 -> 1`）與事件／號誌同步，任何樣式或面板重構都不可改變 RAF 依賴陣列或讓紅燈停等反向卡死主時間軸。
3. **後端靜態回歸門檻（`scripts/verify_all_40.py` 44 項 Ledger Gate）**：
   - `REG-023`：強制檢查 `themePalette.ts` 檔案內容須包含字串 `#C2C8D2`（目前保留於 Light Mode 基準註解中，改色時不可刪掉該註解）。
   - `REG-036`：強制禁止 `index.css` 出現 `line-height: 1.08`，並要求 `SafeAreaHudOverlay.tsx` 保留 `size.w - item.x - safeInset` 右緣防切邊夾持。
4. **3D 淺色模式 Bloom 過曝與 IBL 重建**：`LookDevRig.tsx` 中淺色模式 `bloomThreshold` 須維持高門檻（`1.65`，深色 `1.25`），否則白色 Model Y 車漆與淺色地面會發白過曝；同時保持 SwiftShader 旁路以避免無頭瀏覽器 WebGL 報錯。
5. **`vercel.json` 靜態路徑攔截陷阱**：SPA Rewrite 僅放行 `api|data|assets|models|draco|favicon.svg`。未來新增任何靜態貼圖若放進 `web/public/textures/` 會被導向 `index.html` 造成破圖；應優先放 `web/src/assets/` 交由 Vite 打包進 `/assets/`，或同步更新 `vercel.json`。
6. **`Lenis` 平滑捲動與 3D 滾輪縮放衝突**：所有 3D 畫布外框（`stage-canvas-wrap`）、右側可捲動抽屜、`CommandPalette` 與 `TadAiWidget` 面板必須保留 `data-lenis-prevent` 屬性。
7. **View Transitions 主題切換競態**：`stage-canvas-wrap` 不可掛上與 `520ms` View Transition 互相打架的 CSS `transition-colors`。

---

## 11. 改版前基準驗證結果（2026-12-30 實測）

- **`npx tsc --noEmit`（於 `web/`）**：`EXIT 0`（0 錯誤）
- **`npm run build`（於 `web/`）**：`EXIT 0`（`vite v8.4.6`，`3359 modules transformed`，`built in 607ms`）
  - `dist/index.html`: `3.29 kB`
  - `dist/assets/marble_calacatta_light-DiZGKAST.webp`: `13.18 kB`
  - `dist/assets/marble_portoro_dark-C7Jimbf8.webp`: `19.50 kB`
  - `dist/assets/index-BiDGYKRU.css`: `56.67 kB` (gzip `11.23 kB`)
  - `dist/assets/index-DXxGULD9.js`: `733.25 kB` (gzip `227.01 kB`)
  - `dist/assets/vendor-three-u25iro6C.js`: `741.50 kB` (gzip `186.58 kB`)
- **`git status --short`（於 `d:\TAD`）**：僅根目錄原本即存在的未追蹤資料夾 `?? tad/`、`?? taiwan-tad-40-simulator/`，加上本輪新增的 `?? _RUN0_AUDIT.md`；`web/` 內零未提交異動。
