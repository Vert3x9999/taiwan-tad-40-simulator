import heroS01 from '../assets/hero_s01_3d.webp';
import simS01Telemetry from '../assets/sim_s01_telemetry_3d.webp';
import heroS15 from '../assets/hero_s15_3d.webp';
import heroS25 from '../assets/hero_s25_3d.webp';
import heroS30 from '../assets/hero_s30_3d.webp';
import heroS31 from '../assets/hero_s31_3d.webp';
import heroS33 from '../assets/hero_s33_3d.webp';
import heroS40 from '../assets/hero_s40_3d.webp';
import marbleDark from '../assets/marble_portoro_dark.webp';
import marbleLight from '../assets/marble_calacatta_light.webp';

export interface Scenario3DStill {
  src: string;
  altZh: string;
  altEn: string;
  captionZh: string;
  captionEn: string;
}

export const SCENARIO_3D_STILLS: Record<string, Scenario3DStill> = {
  S01: {
    src: heroS01,
    altZh: 'S01 標準台灣多燈大十字路口 3D 實車比例模擬畫面，含 2025 Model Y、枕木紋斑馬線與機車待轉區',
    altEn: 'S01 standard Taiwan 4-way intersection 3D simulation with 2025 Model Y, crosswalks, and signals',
    captionZh: 'S01 · 標準台灣多燈大十字路口（3.25 m 車道與機車停等區）',
    captionEn: 'S01 · Standard Taiwan 4-Way Junction (3.25 m lanes & scooter box)',
  },
  S15: {
    src: heroS15,
    altZh: 'S15 國道下交流道排隊回堵 3D 模擬畫面，含 3.65 m 主線車道與最右側 3.00 m 路肩',
    altEn: 'S15 Taiwan freeway exit queue spillback 3D simulation with 3.00 m right shoulder',
    captionZh: 'S15 · 國道下交流道排隊回堵（右側 3.00 m 路肩基準）',
    captionEn: 'S15 · Freeway Exit Queue Spillback (3.00 m right shoulder)',
  },
  S25: {
    src: heroS25,
    altZh: 'S25 前方車禍事故封道與繞行 3D 模擬畫面，含雙黃閃燈事故車與導流三角錐',
    altEn: 'S25 crash lane-closure bypass 3D simulation with hazard vehicles and safety cones',
    captionZh: 'S25 · 前方車禍封道與漸變三角錐繞行',
    captionEn: 'S25 · Crash Lane Closure & Cone-Taper Bypass',
  },
  S30: {
    src: heroS30,
    altZh: 'S30 救護車鳴笛後方接近與合法靠右避讓 3D 模擬畫面',
    altEn: 'S30 approaching emergency ambulance lawful right-yield 3D simulation',
    captionZh: 'S30 · 救護車鳴笛接近與合法靠右避讓',
    captionEn: 'S30 · Approaching Ambulance Lawful Right Yield',
  },
  S31: {
    src: heroS31,
    altZh: 'S31 台灣傳統市集混流 3D 模擬畫面，含攤棚遮陽傘、行人與機車動線',
    altEn: 'S31 Taiwan traditional market mixed-flow 3D simulation with stalls, pedestrians, and scooters',
    captionZh: 'S31 · 台灣傳統早市／夜市高密度混流與視線遮擋',
    captionEn: 'S31 · Taiwan Traditional Market Mixed Flow & Occlusion',
  },
  S33: {
    src: heroS33,
    altZh: 'S33 立體旋轉停車場坡道 3D 模擬畫面',
    altEn: 'S33 multi-level 3D spiral parking ramp simulation',
    captionZh: 'S33 · 立體旋轉停車場坡道與盲彎會車',
    captionEn: 'S33 · Multi-Level 3D Spiral Parking Ramp',
  },
  S40: {
    src: heroS40,
    altZh: 'S40 3.05 m 極窄鄉間農路正面會車 3D 模擬畫面',
    altEn: 'S40 3.05 m single-width Taiwan rural farm road head-on encounter 3D simulation',
    captionZh: 'S40 · 3.05 m 鄉間極窄農路無避車彎會車',
    captionEn: 'S40 · 3.05 m Rural Farm Lane Head-On Encounter',
  },
};

export const SIM_TELEMETRY_3D_STILL: Scenario3DStill = {
  src: simS01Telemetry,
  altZh: 'TAD 3D 物理工作台即時疊加導引路徑帶、OBB 安全包絡線與視線盲區圖層',
  altEn: 'TAD 3D physics workbench with trajectory guidance ribbon, OBB safety envelopes, and blind-spot cone',
  captionZh: '即時物理圖層 · 導引路徑帶 × OBB 安全包絡 × 視線盲區',
  captionEn: 'Live Physics Layers · Guidance Ribbon × OBB Bounds × Blind Spots',
};

export const MARBLE_ACCENT_TEXTURES = {
  dark: marbleDark,
  light: marbleLight,
} as const;
