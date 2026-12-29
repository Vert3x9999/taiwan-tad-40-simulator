import type { Locale } from '../types/tad';

export type NewsCategory = 'policy' | 'adas' | 'highway';

export interface OfficialBaselineItem {
  id: string;
  tagZh: string;
  tagEn: string;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  sourceZh: string;
  sourceEn: string;
  href: string;
  relatedCodes: readonly string[];
}

export interface NewsArticleItem {
  id: string;
  title: string;
  link: string;
  pubDate: string;
  publishedAtMs: number;
  source: string;
  category: NewsCategory;
}

export interface TadNewsResponse {
  ok: boolean;
  degraded: boolean;
  locale: 'zh-TW' | 'en';
  fetchedAt: string;
  items: NewsArticleItem[];
  reason?: string;
}

export const OFFICIAL_BASELINES: readonly OfficialBaselineItem[] = [
  {
    id: 'tw-road-traffic-act',
    tagZh: '官方常設參考 · 法規責任',
    tagEn: 'Official Baseline · Legal Liability',
    titleZh: '道路交通管理處罰條例 — Level 2 輔助駕駛責任基準',
    titleEn: 'Road Traffic Management and Penalty Act — Level 2 Driver Responsibility',
    summaryZh:
      '台灣現行市售輔助駕駛（含 Tesla TAD / Autopilot）皆屬 SAE Level 2，駕駛人必須全程注視路況、雙手保持可即時接管狀態，並對所有行車決策負完全法律責任。',
    summaryEn:
      'All consumer driver-assistance systems in Taiwan (including Tesla TAD / Autopilot) are classified as SAE Level 2. Drivers must continuously monitor traffic, remain ready to take over immediately, and bear full legal responsibility.',
    sourceZh: '全國法規資料庫（交通部主管）',
    sourceEn: 'Laws & Regulations Database of the Republic of China (MOTC)',
    href: 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=K0040012',
    relatedCodes: ['S01', 'S15', 'S34'],
  },
  {
    id: 'tw-unmanned-vehicle-act',
    tagZh: '官方常設參考 · 路測法源',
    tagEn: 'Official Baseline · Testing Framework',
    titleZh: '無人載具科技創新實驗條例 — 高階自駕場域測試法源',
    titleEn: 'Unmanned Vehicles Technology Innovative Experimentation Act',
    summaryZh:
      '規範自動駕駛載具於台灣開放道路與特定場域進行實證測試之審查機制、保險要求、安全駕駛員配置與事件通報義務，為本平台 40 情境壓力測試設計之重要制度參照。',
    summaryEn:
      'Establishes Taiwan’s statutory approval, safety-driver, insurance, and incident-reporting framework for real-road autonomous vehicle experimentation, informing this workbench’s 40-scenario stress-test scope.',
    sourceZh: '全國法規資料庫（經濟部／交通部）',
    sourceEn: 'Laws & Regulations Database of the Republic of China (MOEA / MOTC)',
    href: 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=J0030143',
    relatedCodes: ['S07', 'S14', 'S30'],
  },
  {
    id: 'tw-motc-roadsafety-2026',
    tagZh: '官方常設參考 · 道安與現況',
    tagEn: 'Official Baseline · Road Safety & 2026 Status',
    titleZh: '交通部道安總動員 — 2026 台灣輔助駕駛與路口安全現況',
    titleEn: 'MOTC Road Safety Portal — 2026 Taiwan ADAS & Junction Safety Baseline',
    summaryZh:
      '整合交通部道安總動員與公路局官方宣導，強化路口停讓行人與國道緩衝車防撞意識。截至 2026 年基準，台灣市售 Tesla 全車系維持 Level 2 輔助駕駛（原 FSD 22.2 萬買斷制已停售），切勿誤信「可放手自駕」。',
    summaryEn:
      'Official MOTC Road Safety & Highway Bureau portal covering crosswalk yielding and freeway attenuator-truck awareness. As of 2026, consumer Tesla vehicles in Taiwan remain SAE Level 2 supervised ADAS (the NT$222,000 outright FSD purchase option has been discontinued).',
    sourceZh: '交通部道安總動員官方入口網',
    sourceEn: 'MOTC Road Safety Portal (Taiwan)',
    href: 'https://roadsafety.tw/',
    relatedCodes: ['S22', 'S24', 'S31'],
  },
];

export function buildNewsAiPrompt(
  title: string,
  categoryLabel: string,
  locale: Locale
): string {
  if (locale === 'en') {
    return `Please analyze "${title}" (${categoryLabel}) from the perspective of Taiwan Level 2 ADAS legal responsibility and the 40 TAD scenarios in this simulator, and recommend which scenario I should inspect next.`;
  }
  return `請從台灣 Level 2 輔助駕駛法規責任與本平台 40 情境的角度，白話剖析「${title}」（${categoryLabel}），並建議我對應切換哪一個模擬情境觀察風險。`;
}
