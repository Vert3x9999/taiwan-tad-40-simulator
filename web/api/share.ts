// Isolated Vercel Serverless Function: GET /api/share?s=S01
// Provides dynamic per-scenario Open Graph & Twitter Card HTML strictly for social link
// crawlers (LINE, Facebook, Threads, X/Twitterbot, Discord, Slack, Telegram, etc.), while
// issuing an instant 302 redirect to `/?scenario=SXX` for regular human browsers.
// Completely isolated from Vite SPA routing, /api/tad-ask, and /api/tad-news.

// Auto-generated read-only summary from web/public/data/scenarios_40.json for isolated OG preview endpoint (web/api/share.ts)
export interface ShareScenarioMeta { code: string; name: string; name_en: string; description: string; description_en: string; category_label: string; clear_width_m: number | null; }
export const SHARE_SCENARIO_MAP: Record<string, ShareScenarioMeta> = {
  "S01": {"code":"S01","name":"標準台灣多燈大十字路口待轉與左轉交織（正午強逆光）","name_en":"Standard Taiwan 3-5 Signal 4-Way Junction (Noon Glare)","description":"對標台北內湖／高雄左營 4 線等寬大十字路口（每道 3.25m），含 3–5 燈懸臂號誌、四向機車停等區領先起步、禁行機車道、偏心左轉與橫向斑馬線前 2.4×4.8m 待轉區交織。","description_en":"Neihu/Zuoying-standard symmetric 4-lane (3.25 m/lane) Taiwan intersection with 3-5 aspect cantilever signals, 4-way scooter stop boxes, two-stage turn boxes, and offset left-turn under harsh noon glare.","category_label":"天候與日夜","clear_width_m":13},
  "S02": {"code":"S02","name":"跨河長橋白實線機車道與強側風暴雨匯流（里嶺大橋型）","name_en":"Liling River Bridge White-Line Scooter Lane & Heavy Rain Crosswind","description":"里嶺大橋型跨河長橋面臨暴雨積水與強側風，同向採 2 條 3.25m 標準汽車道＋1 條 2.25m 最外側白實線機車道（無汽機車實體水泥分隔島與左側避車彎）。","description_en":"Liling-archetype long river bridge in heavy rain and crosswinds featuring two 3.25 m car lanes and one 2.25 m outermost white-line motorcycle lane with no physical scooter divider barrier.","category_label":"天候與日夜","clear_width_m":8.75},
  "S03": {"code":"S03","name":"濃霧低能見度路段會車","name_en":"Dense Fog Low-Visibility Mountain Pass","description":"山區或清晨濃霧大幅壓縮有效可視距離，對向車輛與無反光行人出現時間延遲，考驗減速餘裕與外部訊號清晰度。","description_en":"Morning dense fog compresses effective visibility to 12 m along a curving mountain lane, delaying detection of oncoming traffic and dark-clothed walkers.","category_label":"天候與日夜","clear_width_m":6.8},
  "S04": {"code":"S04","name":"晨間尖峰低角度斜陽逆光","name_en":"Dawn Rush Low-Sun Backlight Commuter Corridor","description":"早尖峰東西向窄巷面臨低角度逆光眩光與大量通勤機車交會，駕駛手勢與號誌對比度快速劣化。","description_en":"Low-angle eastbound sunrise blinds forward cameras during peak commuter scooter waves and crosswalk negotiation.","category_label":"天候與日夜","clear_width_m":8.7},
  "S05": {"code":"S05","name":"夜間市區招牌眩光與對向遠光燈","name_en":"Night Urban Neon Sign Glare & High-Beam Interference","description":"台灣市區高密度 LED 招牌與改裝頭燈疊加干擾，夜間幾乎無法判讀對向駕駛臉部點頭或車內招手動作。","description_en":"Dense roadside LED shop signs and oncoming high beams saturate camera dynamic range, preventing recognition of cabin nods or hand waves.","category_label":"天候與日夜","clear_width_m":2.9},
  "S06": {"code":"S06","name":"雨夜不對稱窄巷電線桿凸出與隔熱紙反光會車","name_en":"Rainy Night Asymmetric Narrow Alley Utility Pole & Windshield Glare","description":"台灣老舊街區不對稱窄巷結合單側盲區臨停車、路邊凸出電線桿變電箱與騎樓柱列，在暴雨夜間與深色隔熱紙反光下進行探頭盲匯與會車。","description_en":"Taiwan asymmetric narrow alley with single-side blind parked SUV, protruding utility pole transformer box, and arcade pillars under rainy-night windshield glare.","category_label":"天候與日夜","clear_width_m":3.1},
  "S07": {"code":"S07","name":"長隧道出入口明暗驟變與主線慢車安全變道","name_en":"Freeway Long Tunnel Portal Exposure Shift & Mainline Lead Pass","description":"純國道厚壁實心長隧道（無匯流匝道混雜）出洞口短暫曝光切換，考驗純視覺系統對洞口前方慢行大貨車之即時測距與平順變換車道。","description_en":"Pure solid-walled freeway tunnel exit (separated from interchange ramps) testing pure-vision luminance adaptation and safe mainline lane change around a slow truck.","category_label":"天候與日夜","clear_width_m":7.3},
  "S08": {"code":"S08","name":"黃昏暮色低對比暗衣行人穿越","name_en":"Dusk Low-Contrast Dark-Clothed Pedestrian Crossing","description":"日落前後路燈未全亮時段，深色衣物高齡行人與未開燈單車對比度極低，增加盲區突穿風險。","description_en":"During twilight before streetlights reach full output, dark-clothed seniors and unlit cyclists emerge with low contrast at an occluded crosswalk.","category_label":"天候與日夜","clear_width_m":8.7},
  "S09": {"code":"S09","name":"無號誌十字窄巷四車循環會車","name_en":"Unsignalized 2.70 m Narrow Alley 4-Way Cyclic Deadlock","description":"四向幾乎同時抵達單線無號誌窄巷，因建築轉角遮蔽與缺乏明確路權指示，極易陷入四車互等死鎖（Cyclic Wait）。","description_en":"Four vehicles arrive nearly simultaneously at a 2.70 m clear-width unsignalized alley junction with blind corners, triggering cyclic-wait deadlock.","category_label":"複雜路口與路線","clear_width_m":2.7},
  "S10": {"code":"S10","name":"多岔五叉／六叉複雜路口匯流","name_en":"Complex 6-Leg Radial Urban Junction","description":"多條非正交巷道交會導致衝突點重疊，車輛必須在多個潛在來車方向間動態協商優先順序。","description_en":"Six non-orthogonal urban approaches converge on an asymmetric plaza, requiring multi-directional priority negotiation with crossing scooters and buses.","category_label":"複雜路口與路線","clear_width_m":13},
  "S11": {"code":"S11","name":"不對稱偏移十字路口交錯通過","name_en":"66 deg Skewed Junction with 6.50 m Centerline Offset","description":"左右對向巷口未對齊形成 S 形偏移衝突區，直行與轉彎軌跡重疊使對向駕駛不易判斷自駕車行進意圖。","description_en":"Opposing approaches are skewed at 66.0 deg and horizontally offset by 6.50 m, creating an S-shaped conflict zone where turn intent is easily misread.","category_label":"複雜路口與路線","clear_width_m":6.5},
  "S12": {"code":"S12","name":"無左轉專用道對向待轉交織","name_en":"Unprotected Left-Turn Weave at 5-Leg Urban Junction","description":"市區無左轉保護時相路口，左轉車需在對向直行汽車與高速機慢車隙縫中安全判讀空檔。","description_en":"Without a protected left-turn phase, EGO must negotiate gaps across oncoming fast-lane sedans and dense mixed-lane scooters.","category_label":"複雜路口與路線","clear_width_m":13},
  "S13": {"code":"S13","name":"畸零圓環無標線匯入與禮讓","name_en":"Asymmetric Old-Town Single Roundabout Yield (R=7.50 m)","description":"缺乏清晰車道分隔線的舊城圓環，環內外汽機車穿插頻繁，需高度仰賴漸進退讓與外部意圖溝通。","description_en":"An unmarked Taiwan asymmetric 5-leg old-town single roundabout (7.50 m island, 6.00 m ring) mixes inner-ring vehicles and outer-ring scooters without lane lines.","category_label":"複雜路口與路線","clear_width_m":6},
  "S14": {"code":"S14","name":"匝道交維切換與儀控匯流（導流錐改道與綠燈釋放節奏）","name_en":"Ramp Work-Zone Reconfiguration & Metering Merge","description":"參考國道工程交維改道與匝道儀控實務：右側加速匝道布設導流錐縮減與儀控號誌節奏，EGO 依紅轉綠節拍起步並匹配主線錯落車流波浪安全匯入。","description_en":"Freeway ramp work-zone cone channelization and ramp-metering cadence: EGO releases on the green meter pulse and matches staggered mainline wave speeds along a 3.00 m right shoulder.","category_label":"複雜路口與路線","clear_width_m":7.3},
  "S15": {"code":"S15","name":"下交流道排隊回堵（鳳山／台 88 風格主線溢流與防插隊）","name_en":"Freeway Exit Queue Spillback (Fengshan / Prov. 88 Style)","description":"參考國道1號鳳山／台88系統下交流道尖峰回堵新聞：外側出口車陣溢流至主線並產生尾端連鎖煞車波，EGO 提早向左變道避開回堵同時防範鄰線強行插隊。","description_en":"Inspired by Freeway 1 Fengshan / Prov. 88 exit spillback: a slow outer-lane exit queue cascades brake waves upstream while EGO executes an early left lane change and guards against late cut-ins.","category_label":"複雜路口與路線","clear_width_m":10.95},
  "S16": {"code":"S16","name":"山坡 8% 縱坡斜交路口盲區匯入與重煞會車","name_en":"Hillside 8% Grade Skewed Junction Blind Merge & Uphill Yield","description":"山坡 8% 陡坡與 70° 非正交斜交路口伴隨清晨濃霧與楔型減速標線，考驗上坡起步、下坡制動與支道探頭盲匯禮讓。","description_en":"8% grade hillside 70 deg skewed junction in dense morning fog with optical speed bars, testing uphill launch, downhill braking, and blind side-leg creep-and-peek.","category_label":"複雜路口與路線","clear_width_m":7.4},
  "S17": {"code":"S17","name":"無實體人行道社區單線巷弄","name_en":"Sidewalk-Free Community Lane with Garbage Truck","description":"台灣住宅區常見未滿 6 米無實體人行道巷弄，行人沿路側行走並與雙向汽機車共享同一空間。","description_en":"In a 5.60 m residential lane without raised sidewalks, residents carrying trash share the asphalt with a slow musical garbage truck and scooters.","category_label":"複雜路口與路線","clear_width_m":5.8},
  "S18": {"code":"S18","name":"無標線Ｔ字巷口盲區轉出","name_en":"Unmarked Blind T-Junction Alley Creep-Out","description":"支道無號誌轉入幹道時受兩側建物與盆栽遮擋，需採兩段式探頭蠕動並即時避讓高速通過機車。","description_en":"Arcade pillars block cross-traffic sightlines at an unsignalized T-junction, requiring two-stage creep-out to avoid fast arterial scooters.","category_label":"複雜路口與路線","clear_width_m":5.4},
  "S19": {"code":"S19","name":"汽機車高密度併行混流","name_en":"High-Density Car-Scooter Parallel Arterial Flow","description":"台灣都會幹道大量機車與汽車左右併行，機車涉入全國傷亡事故比例逾 88%，考驗橫向安全間隔維持。","description_en":"Dense commuter scooters ride parallel alongside cars and buses across Taiwan's 3.25 m fast, 3.75 m mixed, and 1.90 m scooter lanes.","category_label":"混流與施工干擾","clear_width_m":17.8},
  "S20": {"code":"S20","name":"國道三線塞車走走停停連鎖煞車波浪與出口插隊","name_en":"3-Lane Freeway Stop-and-Go Brake Waves & Exit Cut-In","description":"國道三線主線各車道呈現錯落加減速 Stop-and-Go 煞車波浪，並配備最右側 3.00m 路肩，同時鄰線休旅車於交流道出口槽化線前強行向右插隊切入。","description_en":"Asynchronous stop-and-go shockwaves ripple brake lights across all 3 freeway lanes beside a 3.00 m right shoulder while an adjacent SUV executes a last-second exit cut-in.","category_label":"混流與施工干擾","clear_width_m":10.95},
  "S21": {"code":"S21","name":"機車待轉區溢流與突然切入","name_en":"Two-Stage Scooter Waiting Box Overflow & Cut-In","description":"尖峰時段機車待轉格滿溢至外側車道並於綠燈瞬間搶先斜切，造成車頭近距低 TTC 預警壓力。","description_en":"Peak-hour two-stage left-turn waiting boxes overflow into the outer lane, causing diagonal scooter cut-ins right after signal release.","category_label":"混流與施工干擾","clear_width_m":17.8},
  "S22": {"code":"S22","name":"行人密集商圈斑馬線連續停讓","name_en":"Commercial District Zebra Crosswalk Continuous Yield","description":"高雄與台北高人流商圈斑馬線連續湧入過街行人，系統須確實落實停讓規範同時避免後方車流回堵鎖死路口。","description_en":"Continuous pedestrian waves cross a busy Taipei/Kaohsiung retail crosswalk under light evening rain, balancing mandatory yield with queue clearance.","category_label":"混流與施工干擾","clear_width_m":9.9},
  "S23": {"code":"S23","name":"學校周邊上下學接送臨停混亂區","name_en":"School Zone Drop-Off Chaos & Crossing Guard","description":"接送家長機車臨停成排且孩童自車陣間突然跑出，形成高強度動態遮擋與不規則穿越考驗。","description_en":"Double-parked parent SUVs and scooters create severe visual occlusion while a crossing guard escorts children and strollers across the zebra.","category_label":"混流與施工干擾","clear_width_m":13},
  "S24": {"code":"S24","name":"道路施工圍籬縮減為單線輪放","name_en":"Night Road Workzone Barrier Single-Lane Shuttle","description":"管線或路面施工佔去單側車道迫使雙向輪流借道通過，若無明確讓行溝通容易於施工瓶頸口陷入對峙。","description_en":"Utility barriers and cones close one lane at night, funneling two-way urban traffic into an alternating 3.75 m shuttle lane.","category_label":"混流與施工干擾","clear_width_m":3.75},
  "S25": {"code":"S25","name":"道路車禍事故雙閃靜止車、三角警示牌與交管借道繞行","name_en":"Road Crash Incident Hazard-Flashing Wreckage, Warning Triangle & Guided Bypass","description":"前方發生兩車微偏斜事故靜止並開啟雙黃警示燈，現場擺設反光三角警示牌與漸變交通錐，由交管人員指揮 EGO 授權借道對向並於 3 秒內切回己方車道。","description_en":"Two skewed stationary crashed vehicles flash hazard lights behind a warning triangle and cone taper; a traffic officer guides EGO through an authorized opposing-lane bypass before returning right.","category_label":"混流與施工干擾","clear_width_m":3.75},
  "S26": {"code":"S26","name":"公車靠站切出與乘客下車遮擋盲區","name_en":"City Bus Curb Bay Occlusion & Alighting Pedestrian Dart","description":"大型公車車體形成巨大視覺遮擋扇區，乘客自車頭繞過穿越或後方機車強行內側超車皆具高碰撞風險。","description_en":"An 11.5 m city bus stopped at a curb shelter casts a deep visual shadow from which alighting passengers dart onto the crosswalk.","category_label":"混流與施工干擾","clear_width_m":13},
  "S27": {"code":"S27","name":"違規併排臨停迫使跨越中線會車","name_en":"Illegal Double-Parking Centerline Detour Negotiation","description":"路側併排臨停車輛壓縮車道淨寬，迫使自駕車借道對向車道並與迎面車流即時協商避讓。","description_en":"Curbside double-parked cars and a delivery van squeeze the outer lane, forcing EGO to borrow the centerline against oncoming traffic.","category_label":"混流與施工干擾","clear_width_m":17.8},
  "S28": {"code":"S28","name":"騎樓外送機車逆向竄出與違停卸貨開門盲區","name_en":"Arcade Delivery Scooter Counterflow & Curb Van Blind-Spot Cut-Out","description":"商圈騎樓斜坡與違停貨車旁外送機車短距逆向竄出並伴隨車門突開盲區，在暴雨夜間大幅壓縮反應 TTC。","description_en":"In heavy evening rain, delivery scooters cut out counterflow from storefront arcades beside a double-parked curb delivery van, compressing TTC.","category_label":"混流與施工干擾","clear_width_m":17.8},
  "S29": {"code":"S29","name":"閃光黃紅燈不對稱路口閃燈禮讓／催促語意歧義","name_en":"Flashing Yellow/Red Asymmetric Junction Headlight Flash Ambiguity","description":"台灣閃光黃紅燈支幹道路口，駕駛閃大燈同時可能代表「禮讓先過」或「警示催促」，誤判極易導致雙方同時起步或長時僵持。","description_en":"At a flashing yellow/red Taiwan asymmetric junction, oncoming drivers flash headlights that may mean either yield or proceed, inducing hesitation without eHMI.","category_label":"混流與施工干擾","clear_width_m":8.4},
  "S30": {"code":"S30","name":"救護車／緊急車輛鳴笛避讓","name_en":"Ambulance & Fire Truck Siren Emergency Corridor Yield","description":"窄巷或擁擠幹道遇執勤救護車逼近，系統需辨識警示燈與周遭車陣靠邊動態並配合讓出通行空間（駕駛仍負全程監督責任）。","description_en":"An approaching high-roof ambulance and fire engine with active sirens require EGO and adjacent arterial lanes to part smoothly and open a rescue corridor.","category_label":"混流與施工干擾","clear_width_m":17.8},
  "S31": {"code":"S31","name":"傳統早市／觀光夜市超高密度人車混流（時段可切換）","name_en":"Consolidated Wet / Night Market Ultra-Dense Crowd Mix (Day/Night Toggle)","description":"研究延伸極端壓測（合併早市／夜市時段切換）：10 座外推攤位、8 支遮陽傘、8 台機車、15 位行人（含嬰兒車與輪椅）共享 4.20m 淨寬通道，可一鍵切換清晨早市與黃昏夜市光照。","description_en":"Consolidated morning/night market stress test (toggleable time-of-day): 10 encroaching stalls, 8 umbrellas, 8 scooters, 15 VRUs incl. strollers & wheelchairs, and opposing cars share a 4.20 m corridor.","category_label":"研究延伸場景","clear_width_m":4.2},
  "S32": {"code":"S32","name":"管制型封街徒步區拒馬阻斷與周邊巷道臨停下客","name_en":"Pedestrianized Street Barricade & Perimeter Alley Curb Drop-Off","description":"研究延伸情境：前方徒步區封街並設置拒馬禁止車輛進入，EGO 辨識封閉後右轉進入周邊巷道、禮讓過街人潮並於 2.20×6.00m 路邊臨停格完成下客。","description_en":"Research extension: barricades close the pedestrianized street ahead, prompting EGO to turn onto the perimeter alley, yield to strolling families, and pull into a 2.20 x 6.00 m curbside drop-off bay.","category_label":"研究延伸場景","clear_width_m":7.6},
  "S33": {"code":"S33","name":"旋轉式立體停車場連續螺旋斜坡與盲角會車（汽機車分離）","name_en":"Multi-Story Spiral Parking Ramp Helical Elevation & Blind-Corner Pass (Cars Only)","description":"研究延伸情境：台灣常見汽機車分離式旋轉立體停車場具連續 3.5m 螺旋高程變化與車身俯仰角 Pitch，EGO 沿外環上坡於外牆凸面鏡盲角處與內環下坡休旅車平順會車。","description_en":"Research extension: car-only scooter-separated helical parking ramp with real z(s) elevation and pitch; ascending EGO passes a descending SUV using outer-wall convex mirrors.","category_label":"研究延伸場景","clear_width_m":7.2},
  "S34": {"code":"S34","name":"國道事故占用回堵與封道改道（防撞箭頭車與強制分流）","name_en":"Freeway Crash Lane Closure, Queue Spillback & Forced Diversion","description":"參考國道外側事故回堵新聞：雙事故車與防撞箭頭車搭配漸變導流錐封閉外側車道，含最右側 3.00m 路肩，迫使上游回堵車流提早打燈並強制分流切入中線。","description_en":"Inspired by Taiwan freeway crash queue closures: two crashed vehicles, an arrow attenuator truck, and taper cones close the outer lane beside a 3.00 m right shoulder, forcing upstream left diversion.","category_label":"研究延伸場景","clear_width_m":10.95},
  "S35": {"code":"S35","name":"社區地下單線坡道停車場會車退讓","name_en":"Underground Garage Curved Single-Lane Ramp Yield","description":"研究延伸情境：老舊社區地下室單線彎曲坡道照明昏暗且無號誌，雙方於轉角遭遇時必須協商倒車退回避車處。","description_en":"Research extension: dim concrete garage pillars and a blind convex-mirror curve force two opposing vehicles to negotiate a smooth reverse-yield.","category_label":"研究延伸場景","clear_width_m":4.2},
  "S36": {"code":"S36","name":"窄巷超商卸貨貨車佔道雙向僵持","name_en":"Convenience-Store Delivery Truck Alley Bottleneck","description":"研究延伸情境：巷弄物流貨車臨停卸貨形成長距離單線瓶頸，且貨櫃遮蔽對向來車視線造成連續死鎖。","description_en":"Research extension: a parked logistics truck narrows a neighborhood alley to a single 3.20 m channel while blocking oncoming sightlines.","category_label":"研究延伸場景","clear_width_m":3.3},
  "S37": {"code":"S37","name":"傳統廟會陣頭繞境臨時封路與人潮","name_en":"Traditional Temple Procession Temporary Crowd Encroachment","description":"研究延伸情境：無預警宗教繞境隊伍佔用半數以上路面且含不規則旗幟與人群駐足，需依賴外部讓行溝通與人工接管。","description_en":"Research extension: an unscheduled temple parade and roadside barricades occupy half the roadway, requiring low-speed yielding and clear eHMI cues.","category_label":"研究延伸場景","clear_width_m":4.6},
  "S38": {"code":"S38","name":"醫院急診與復康巴士臨停區混流","name_en":"Hospital ER & Rehab-Bus Drop-Off Curbside Mix","description":"研究延伸情境：輪椅推床、高齡行動緩慢者與計程車／復康巴士頻繁切入臨停，極度需要溫和明確的 eHMI 停讓提示。","description_en":"Research extension: wheelchair users, slow senior pedestrians, taxis, and emergency ambulances weave around a wet hospital drop-off shelter.","category_label":"研究延伸場景","clear_width_m":17.8},
  "S39": {"code":"S39","name":"平面停車場通道尋位、鄰車倒車出庫盲區與購物行人突穿","name_en":"Surface Parking Lot Aisle Search, Backing-Out Blind Spot & Shopper Dart","description":"研究延伸情境：平面停車場內設標準 2.50×5.50m 垂直車格與混凝土輪擋，EGO 沿通道尋位時閃避推嬰兒車購物行人突穿與鄰車倒車出庫盲區後平順停入空位。","description_en":"Research extension: Taiwan surface parking lot with 2.50 x 5.50 m perpendicular bays and wheel stops; EGO yields to a darting stroller shopper and backing-out SUV before parking cleanly.","category_label":"研究延伸場景","clear_width_m":6.8},
  "S40": {"code":"S40","name":"鄉間極窄農路（3.05m 單車寬無避車彎）退讓與拒讓倒車破局","name_en":"Ultra-Narrow Rural Farm Road (3.05 m, No Passing Bay) Yield / Non-Yielding Reverse","description":"研究延伸情境：台灣鄉間 3.05m 極窄農路僅容單車寬且無標準避車彎，支援「對方配合」與「對方拒讓（non_yielding）」雙分支，考驗正面對峙下 eHMI 協商與主動倒車退回農路口破局。","description_en":"Research extension: 3.05 m single-car Taiwan farm lane without a highway passing bay; supports both cooperative and non_yielding opponent branches testing active reverse-yield breakout.","category_label":"研究延伸場景","clear_width_m":3.05},
};


interface VercelReq {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  setHeader: (name: string, value: string) => void;
  send?: (body: string) => void;
  end?: (body?: string) => void;
}

const PRODUCTION_ORIGIN = 'https://taiwan-tad-40-simulator.vercel.app';
const SCENARIO_CODE_RE = /^S(0[1-9]|[1-3]\d|40)$/i;

const CRAWLER_UA_RE =
  /facebookexternalhit|facebot|line-poker|line\/|twitterbot|threads|instagram|discordbot|slackbot|telegrambot|whatsapp|linkedinbot|pinterest|googlebot|bingbot|applebot|embedly|vkshare|skypeuripreview|metainspector/i;

export function normalizeShareCode(raw: string | null | undefined): string {
  if (!raw) return 'S01';
  const up = raw.trim().toUpperCase();
  return SCENARIO_CODE_RE.test(up) ? up : 'S01';
}

export function isSocialCrawlerUserAgent(ua: string | undefined): boolean {
  if (!ua) return false;
  return CRAWLER_UA_RE.test(ua);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildScenarioOgHtml(code: string, origin = PRODUCTION_ORIGIN): string {
  const safeCode = normalizeShareCode(code);
  const meta = SHARE_SCENARIO_MAP[safeCode] ?? SHARE_SCENARIO_MAP['S01'];
  const baseOrigin = origin.replace(/\/$/, '');
  const canonicalUrl = `${baseOrigin}/?scenario=${safeCode}`;
  const shareUrl = `${baseOrigin}/api/share?s=${safeCode}`;
  const ogImage = `${baseOrigin}/og-cover.png`;

  const ogTitle = `${meta.code} ${meta.name} | TAD Taiwan`;
  const widthPrefix =
    typeof meta.clear_width_m === 'number'
      ? `通行淨寬 ${meta.clear_width_m.toFixed(2)}m｜`
      : '';
  const ogDesc = `${widthPrefix}${meta.description}（2025 Model Y 1:1 公制 3D 物理模擬｜台灣 40 情境）`;

  const t = escapeHtml(ogTitle);
  const d = escapeHtml(ogDesc);
  const c = escapeHtml(canonicalUrl);
  const s = escapeHtml(shareUrl);
  const img = escapeHtml(ogImage);

  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <title>${t}</title>
  <meta name="description" content="${d}" />
  <link rel="canonical" href="${c}" />
  <meta property="og:site_name" content="TAD Taiwan" />
  <meta property="og:locale" content="zh_TW" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${s}" />
  <meta property="og:title" content="${t}" />
  <meta property="og:description" content="${d}" />
  <meta property="og:image" content="${img}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="${t}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${t}" />
  <meta name="twitter:description" content="${d}" />
  <meta name="twitter:image" content="${img}" />
</head>
<body>
  <p>TAD Taiwan — ${t}</p>
  <p><a href="${c}">開啟 3D 模擬情境 ${escapeHtml(safeCode)}</a></p>
</body>
</html>`;
}

export default function handler(req: VercelReq, res: VercelRes): void {
  const rawS = Array.isArray(req.query?.s)
    ? req.query?.s[0]
    : req.query?.s ?? (Array.isArray(req.query?.scenario) ? req.query?.scenario[0] : req.query?.scenario);
  const safeCode = normalizeShareCode(rawS);

  const rawUa = req.headers?.['user-agent'] ?? req.headers?.['User-Agent'];
  const ua = Array.isArray(rawUa) ? rawUa[0] : rawUa;

  const rawPreview = Array.isArray(req.query?.preview) ? req.query?.preview[0] : req.query?.preview;
  const forceOgHtml = rawPreview === 'og';

  if (forceOgHtml || isSocialCrawlerUserAgent(ua)) {
    const html = buildScenarioOgHtml(safeCode, PRODUCTION_ORIGIN);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('Vary', 'User-Agent');
    res.status(200);
    if (res.send) {
      res.send(html);
    } else if (res.end) {
      res.end(html);
    }
    return;
  }

  // Regular human browser -> immediate 302 into direct SPA scenario URL
  res.setHeader('Location', `/?scenario=${safeCode}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'User-Agent');
  res.status(302);
  if (res.end) {
    res.end();
  } else if (res.send) {
    res.send('');
  }
}
