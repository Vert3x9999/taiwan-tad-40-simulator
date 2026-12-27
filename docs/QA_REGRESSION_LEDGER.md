# QA Regression Ledger (`REG-001` – `REG-026`+)

> **Single Source of Truth for Institutional Memory**: Every historical visual, geometric, physics, or UI defect discovered in the Taiwan TAD 40-Scenario Simulator is permanently recorded here as an invariant rule. Before editing any scene, physics, or UI file, read this ledger and [`docs/TW_ROAD_ENGINEERING_SPEC.md`](./TW_ROAD_ENGINEERING_SPEC.md). Every new bug caught during visual review or QA MUST be appended as `REG-027+` with a matching automated check.

---

## Core Invariant Ledger (`REG-001` – `REG-026`)

| ID | 領域 | 歷史錯誤症狀 | 根因 | 永久不變規則 | 自動驗證方式 | 狀態 |
| --- | --- | --- | --- | --- | --- | --- |
| `REG-001` | 3D 資產與材質 | 2025 Model Y 原點偏移／懸空、玻璃黑塊或淡出時掉幀卡頓 | `.glb` 座標未歸零、匯出殘留 `KHR_materials_transmission`、於 `useFrame` 內呼叫 `material.clone()` 造成 GC 抖動 | 2025 Model Y 必須原點歸零（`X/Z=0, min_y=0`）、全資產零 `KHR_materials_transmission`、車輛淡出預先快取獨立材質，嚴禁於 `useFrame` 內呼叫 `material.clone()` | `scripts/verify_all_40.py`（靜態掃描 `.glb` JSON chunk / `VehicleModels.tsx` 禁 `material.clone()` + 檢查 `dimensions.json` 錨點） | `ACTIVE` |
| `REG-002` | 車輛燈號微動態 | 方向燈浮空成方塊、左右閃錯邊 | 方向燈幾何未貼合車殼輪廓，或以錯誤座標軸推導左右向 | 方向燈須貼殼呈現（嚴禁浮空方塊），左右方向依右手座標 `left = up × forward` 與實際橫向位移／轉向符號衍生 | `scripts/verify_all_40.py`（驗證軌跡 `turn ∈ {-1,0,1}` 與橫向偏轉符號一致性 + 靜態掃描 `VehicleModels.tsx`） | `ACTIVE` |
| `REG-003` | 標準路口標線 | 待轉區錯位壓在直行車道、長短邊反轉、對比偏低被吃色 | 四象限座標寫死且未對齊橫向斑馬線 | 標準十字路口 4 角待轉區（NW/SE 橫長、NE/SW 直長），長邊平行緊貼後方斑馬線，長邊 `>= 1.5 ×` 短邊，純白高對比無壓切 | `scripts/verify_all_40.py`（`marking_alignment_valid` 檢查 `two_stage_turn_box` 長寬比 `>= 1.5` 與道路內含）＋ 5 張 `4×2` Contact Sheets 目視覆核 | `ACTIVE` |
| `REG-004` | 標準路口標線 | 汽車停入機車停等區、停等區跨雙黃線或文字旋轉 90°、同路口僅單側綠底斑馬線 | 僅單向補繪停等區且方向旋轉錯誤、跨路口混用白／綠斑馬線 | 進路口嚴格依序 `停止線 → 機車停等區（只跨順向右側、文字正向朝來車、不跨雙黃線）→ 斑馬線`，同一標準路口四向斑馬線風格一致 | `scripts/verify_all_40.py`（`scooter_stop_box` 深度 `2.80m`、位於斑馬線外側、跨路口斑馬線風格一致性檢查） | `ACTIVE` |
| `REG-005` | 標線拓樸衛生 | 雙黃線或車道虛線直接貫穿停等區／待轉區／斑馬線，或出現新舊重疊線 | 分隔線未於停止線前裁切 | 所有車道分隔線與雙黃線必須於停止線前 `0.15m` 乾淨截斷，嚴禁貫穿機車停等區、待轉區或斑馬線，禁新舊重疊標線 | `scripts/verify_all_40.py`（`marking_overlaps_lane_divider_count == 0` 幾何相交檢查） | `ACTIVE` |
| `REG-006` | 地板導引箭頭 | 混合車道畫出單一左轉或右轉專用箭頭，與直行車流動線矛盾 | 路口生成未依車道數／專用道屬性區分箭頭類型 | 混合車道或無專用道嚴禁繪製單一左／右轉專用箭頭，須改為複合箭頭（直+左 / 直+右 / 直+左+右）或留白（`none`） | `scripts/verify_all_40.py`（檢查混合車道 `lane_arrows` 欄位不得出現單向專用箭頭；缺標準欄位標 `WARN`/`FAIL`） | `ACTIVE` |
| `REG-007` | 路寬單一真相 | 3D 畫面路幅、公制標尺文字與右側欄顯示寬度三者互相打架 | 標尺與側欄各讀不同硬寫常數 | 建立單一真相來源 `road_width_spec`，確保 3D 路面幾何、公制標尺與右側欄數值 100% 一致 | `scripts/verify_all_40.py`（核對每題 `road_width_spec` 與 `drivable_polygon` 實測斷面寬度、標尺 `metadata.clear_width_m` 一致性） | `ACTIVE` |
| `REG-008` | 庇護島與剛體障礙 | 雙線窄路硬塞斑馬線中島，或救護車直接碾過庇護島／分隔島 | 庇護島未限縮寬幹道條件，且未註冊剛體碰撞多邊形 | 禁止在一般雙線道路／斑馬線硬塞中島；合法庇護島與分隔島須為剛體障礙物，嚴禁任何車輛（含救護車）壓過 | `scripts/verify_all_40.py`（`crosswalk_center_island_count == 0`、`static_island_collision_count == 0`） | `ACTIVE` |
| `REG-009` | 建築與街景擺放 | 路盡頭直接長出建築撞牆、公車亭／灰箱壓進車道標線框、路面孤立無功能方柱 | 建築未排除路端延伸走廊，街景道具未做路幅碰撞檢查 | 每條路端點往外延伸 `>= 25m`（左右各外擴 `3m`）為絕對禁建區；禁止錯位公車亭／灰箱壓框、禁止無功能孤立方柱 | `scripts/verify_all_40.py`（`building_blocking_road_exit_count == 0`＋`BuildingMassing.tsx` `ROAD_END_EXCLUSION_LEN_M >= 25`＋靜態道具重疊檢查） | `ACTIVE` |
| `REG-010` | 路口配置真實度 | 標準十字路口四向支道尾端對稱各放一台靜止門神車、支道過短或轉角直角僵硬 | 舊版通用迴圈對稱放置路邊車、路端長度不足 | 標準十字路口禁止四向對稱門神車；各支道延伸 `>= 15–18m`，路口轉角採平滑圓弧緣石 | `scripts/verify_all_40.py`（`symmetrical_four_leg_parked_car_count == 0`＋支道長度檢查） | `ACTIVE` |
| `REG-011` | 台灣紅綠燈硬體 | 紅綠燈遮光罩裝反背對來車、標準路口殘留單顆方塊燈 | 燈罩局部座標軸方向錯誤、舊版單燈未替換 | 紅綠燈遮光罩須包覆燈頭 `+Y`（上方）並朝來車方向伸出；一般路口一律橫式 3–5 燈懸臂，單燈僅限閃光紅／黃燈支道 | `scripts/verify_all_40.py`（靜態檢查 `TaiwanSignalsRig.tsx` 遮陽罩方向與 3–5 燈配置）＋ Contact Sheets 目視覆核 | `ACTIVE` |
| `REG-012` | 號誌禁設白名單 | 停車場、跨河橋、高速、農路或無號誌窄巷出現紅綠燈或「仁愛路」綠底路名牌，或標題與標籤矛盾 | 號誌元件未在入口白名單硬性攔截 | `parking_*`、`bridge`、`highway`、`narrow_farm`、純無號誌窄巷強制零紅綠燈與零路名牌，且情境標題、標籤與實際號誌一致 | `scripts/verify_all_40.py`（`parking_or_bridge_traffic_light_count == 0`＋無號誌題標題一致性）＋ `web/scripts/qa_all_40_autoloop.mjs`（`__TAD_SCENE_AUDIT__().signalCount === 0`） | `ACTIVE` |
| `REG-013` | 跨河長橋（里嶺大橋） | 橋面出現實體快慢分隔島（混淆高屏大橋）、左側出現不實避車彎、護欄斷裂或機車道白噪點 | 錯誤套用高屏大橋實體島與通用橋樑零件 | 里嶺大橋（S02）採同向「2 汽車道（各 `3.25m`）＋1 最外側白線機車道（`2.25m`）」，無實體快慢隔島、無左側避車彎、連續護欄＋伸縮縫、機車道無噪點 | `scripts/verify_all_40.py`（檢查 S02 零實體快慢島、零左側避車彎、零號誌、橋面結構存在）＋ Contact Sheet `sheet_01` 目視覆核 | `ACTIVE` |
| `REG-014` | 隧道與高速匯流 | 15m 玩具短隧道壓在交流道槽化區上、匝道從左側快車道匯入、紅色斜紋槽化區 | 隧道與交流道混寫於同模型且未遵循台灣右行規範 | 隧道與匯流徹底分離：S07 純進出厚壁實心剖面長隧道（`>= 45m`）；獨立交流道採駕駛右側匯入＋台灣標準白色實框白色斜線槽化區 | `scripts/verify_all_40.py`（`short_fake_tunnel_count == 0`、`highway_onramp_is_on_driver_right == True`、`highway_gore_is_white == True`＋檢查 S07 無匯流匝道混雜） | `ACTIVE` |
| `REG-015` | 多岔圓環（S13） | 圓環出現雙圓環或車輛在環口以 T 字直角衝撞姿態切入 | 未在讓路線前減速並計算切線入環軌跡 | S13 圓環維持單一真實圓環（零雙圓環），進環車須於讓路線前減速禮讓並沿切線方向逆時針平滑匯入，嚴禁 T 字衝撞姿態 | `scripts/verify_all_40.py`（`double_roundabout_count == 0`＋S13 入環夾角切線檢查） | `ACTIVE` |
| `REG-016` | 旋轉式立體停車場（S33） | 扁平 2D 圓環加 4 根孤立柱子、車輪懸空爬緣石、凸面鏡插進車道裡 | 未使用連續螺旋網格與高程／俯仰耦合 | S33 須為真 3D 螺旋斜坡（升程 `>= 3.2m`）、外上內下雙向分流＋汽機車分離、輪胎貼地無穿模、凸面鏡僅掛外側護牆上端或柱外 | `scripts/verify_all_40.py`（`spiral_parking_elevation_delta_m >= 3.20m`＋凸面鏡不可落入車道＋`SpiralParkingStructure.tsx` 檢查） | `ACTIVE` |
| `REG-017` | 地下室坡道（S35） | 坡道兩側懸空無牆、浮空燈管、柵欄機穿插柱體或入口門框缺口 | 簡化盒體未建構完整地下結構包覆 | S35 地下室坡道須具兩側實心擋土牆＋天花樑固定燈管＋貼牆完整封閉入口閘門（柵欄臂與車流聯動） | `scripts/verify_all_40.py`（靜態檢查 `TaiwanStructuresRig.tsx` 地下室擋土牆／天花樑燈管／閘門結構）＋ Contact Sheet `sheet_05` 目視覆核 | `ACTIVE` |
| `REG-018` | 極窄農路（S40） | 農路前段出現不實大避車彎凸出、出現硬邊三角霧片、樹木緊貼車道穿模、缺少對向不讓車倒車破局測試 | 套用山道避車彎幾何與舊霧片網格，缺少 `non_yielding` 分支 | S40 全段等寬 `3.05m`（`<= 3.25m`）無前段避車彎、改用 `FogExp2`（零硬邊三角霧片）、樹木退離路緣 `>= 0.6m`，且具備 `opponent_mode: "non_yielding"` 倒車破局分支 | `scripts/verify_all_40.py`（`s40_max_road_width_m <= 3.25`、`s40_has_passing_bay_bulge == False`、S40 樹距路緣 `>= 0.6m`、`opponent_mode: "non_yielding"` 欄位檢查）＋ `qa_all_40_autoloop.mjs`（`fogVeilCount === 0`） | `ACTIVE` |
| `REG-019` | 完整模擬週期 | 演到 12–14s 突然定格在路中央或卡死在停車場通道、重播時狀態殘留 | 求解器寫死短時長上限、未實作車道盡頭淡出與重播全狀態重置 | 廢除半途截斷；動態車輛須駛離盡頭 `exit_despawn_s` 並於最後 `4.0m` 線性淡出（`v: 1→0`），停車場須實際入格（`parked_complete`）或過柵欄離場，重播完整重置時間軸與門臂狀態 | `scripts/verify_all_40.py`（`unfinished_mid_road_ego_count == 0`、`despawn_before_road_end_count == 0`、`truncated_mid_conflict_count == 0`）＋ `qa_all_40_autoloop.mjs`（每題 `end` 幀驗證） | `ACTIVE` |
| `REG-020` | 雨天與頭燈光效 | 雨絲過粗白亮如雪條、雨滴漣漪溢到馬路外虛空、頭燈光錐刺眼發白過曝 | 粒子不透明度過高且未裁切於路面多邊形內 | 細雨絲透明度 `<= 0.24`、路面裁切小漣漪 `<= 0.18`、柔和頭燈光錐 `<= 0.14` | `scripts/verify_all_40.py`（靜態掃描 `WeatherClimateRig.tsx` 與 `VehicleModels.tsx` 相關 opacity 上限） | `ACTIVE` |
| `REG-021` | 天候與光照解耦 | Dark UI 下正午強光／黃昏／清晨場景一片死黑像半夜，或晴天卻在下雨 | 場景日照過度綁定 Dark UI 主題暗度或氣候開關條件寫錯 | UI 佈景主題（Dark/Light）與 3D 模擬日照解耦：Dark UI 下 `noon_harsh`、`dusk_rush`、`dawn_low_sun` 須呈現對應自然日照亮度，且 `clear_dry` 嚴禁下出雨絲／漣漪 | `scripts/verify_all_40.py`（檢核 `WeatherClimateRig.tsx` 晴天不掛雨絲＆日照係數）＋ Contact Sheets 亮暗目視核對 | `ACTIVE` |
| `REG-022` | 響應式零溢位佈局 | 1280px／手機版右側欄、標題或播放條超出視窗橫向裁切，完成膠囊貼死或壓到時間軸 | 外層缺少 `overflow-x-hidden`、手機版按鈕橫向捲動溢出 | 全 40 題在 `1280×720`、`1366×768`、`1440×900`、`390×844` 嚴格零橫向溢出與零文字裁切（`scrollWidth <= innerWidth`），完成膠囊底緣距播放塢頂緣 `>= 14px` | `web/scripts/qa_all_40_autoloop.mjs`（全 40 題 DOM 幾何斷言＋4 視口檢查＋完成膠囊間距 `dockTop - badgeBottom >= 14`） | `ACTIVE` |
| `REG-023` | 互動體驗與淺色對比 | Hover 卡片於右邊界被切半、FSD 視角車尾被播放塢遮住、Light mode 柏油過白融入背景 | Tooltip 固定角落未邊界翻轉、追尾鏡頭過近、淺色柏油明度過高 | Hover 預設關閉且具邊界自動翻轉（`16px` 安全邊距）；FSD 追尾視角 Model Y 後保桿距播放塢 `>= 20px`；Light mode 柏油鎖定 `#C2C8D2` | `web/scripts/qa_all_40_autoloop.mjs`（預設無 hover tooltip、邊界翻轉、`egoRearPy <= dockTop - 20`）＋ `scripts/verify_all_40.py`（檢查 `#C2C8D2`） | `ACTIVE` |
| `REG-024` | 雙語、遙測與執行健康 | 英文模式殘留中文字、Hover 與右側欄車速不同步、Console/Page/HTTP 報錯 | 遺漏 `_en` 翻譯鍵、多處獨立計算車速 | `en` 模式全文與彈出面板嚴格零中文字元；Hover 與右側欄共讀 `telemetrySnapshot`（車速差值 `0.00`）；全程零 `console.error`、`pageerror`、`HTTP >= 400` | `scripts/verify_all_40.py`（`cjk_violations == 0`）＋ `web/scripts/qa_all_40_autoloop.mjs`（`en` 模式 CJK=0、車速差 `0.00`、runtime error=0） | `ACTIVE` |
| `REG-025` | 40 題去重與時段合併 | 早市／夜市重複佔格或相近街區情境高度同質，排擠高頻突發事件名額 | 早期版本未合併同場域不同時段情境 | 相近重複街區與同場域日夜變體（如早市／夜市可參數化切換時段日照者）應去重合併，維持 40 題高覆蓋率以容納高頻突發事件 | `scripts/verify_all_40.py`（核對 `unique_fingerprints == 40`、`unique_blueprint_ids`、檢測重複 blueprint 或早／夜市未合併情形並如實回報 `WARN`/`FAIL`） | `ACTIVE` |
| `REG-026` | 突發事故與特種車應對 | 突發事故／施工／開門殺／救護車／平交道／內輪差僅靜態擺設，缺少明確避讓／變道／退讓軌跡 | 僅加入靜態道具而未驗證對應安全包絡與動態軌跡反應 | 前方車禍事故繞道、施工縮減／移動工程車、違停開門殺、救護車合法靠右禮讓、平交道防堵與大車內輪差皆須具備完整 6 類情境覆蓋與明確安全包絡＋退讓／變道軌跡 | `scripts/verify_all_40.py`（逐一驗證 6 類突發事故／特種車情境存在、對應事件與非零避讓／停等／變道軌跡存在且零碰撞） | `ACTIVE` |

---

## 新增回歸紀錄（Self-Learned）

> 每當自動迴圈或人工目視自審發現任何新缺陷時，**必須**立即於下表追加 `REG-027`、`REG-028`…，並同步於 `scripts/verify_all_40.py` 或 `web/scripts/qa_all_40_autoloop.mjs` 補上對應程式化斷言，防止同類問題再次回歸。

| ID | 領域 | 歷史錯誤症狀 | 根因 | 永久不變規則 | 自動驗證方式 | 狀態 |
| --- | --- | --- | --- | --- | --- | --- |
| `REG-027` | 地下室坡道曲面擋土牆（S35） | Round 1 `1600×900` 特寫檢出 `S35` 彎道擋土牆以離散直線方塊拼接，外弧接縫出現垂直裂隙 | 以離散 `boxGeometry` 沿 S 型彎道分段擺放，未依中心線法向量生成連續曲面網格 | 彎曲地下室坡道擋土牆與黃黑安全腰帶必須以單一連續 `BufferGeometry` 沿車道中心線法向掃掠生成（零接縫裂隙），閘門與票機貼齊右側內牆 | `scripts/verify_all_40.py`（檢查 `UndergroundGarageStructure` 使用 `buildCurvedRetainingWallGeometry` 連續網格而非離散箱體分段）＋ `--only=S35 --hires` 目視複核 | `ACTIVE` |
| `REG-028` | QA 報告完整度保護 | 執行 `qa_all_40_autoloop.mjs --only=SXX --hires` 時覆蓋了全 40 題的 `reports/qa_all_40_dom.json` | 定向特寫模式與全量模式共用同一個輸出檔名 | 帶 `--only` 參數執行定向特寫時必須寫入獨立 `reports/qa_targeted_dom.json`，絕不可覆蓋全 40 題之 `reports/qa_all_40_dom.json` | `scripts/verify_all_40.py`（靜態檢核 `qa_all_40_autoloop.mjs` 分流輸出 `qa_targeted_dom.json`） | `ACTIVE` |
