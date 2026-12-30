import type { Locale } from '../types/tad';

export type SocialPlatform =
  | 'x'
  | 'threads'
  | 'youtube'
  | 'facebook'
  | 'instagram'
  | 'ptt'
  | 'blog';

export type SocialPulseCategory = 'tad_taiwan' | 'adas_tesla' | 'road_safety';

/**
 * Canonical data contract for TAD Social Pulse entries.
 * Strict editorial policy: ONLY verified, publicly accessible real posts may be added
 * to `VERIFIED_SOCIAL_POSTS`. Fabricated handles, synthetic excerpts, or fake engagement
 * metrics are strictly prohibited.
 */
export interface SocialPulsePost {
  id: string;
  platform: SocialPlatform;
  author: string;
  originalUrl: string;
  publishedAt: string;
  category: SocialPulseCategory;
  excerpt: string;
  excerptEn?: string;
  thumbnail?: string | null;
  isOfficial: boolean;
  isTadRelated: boolean;
}

export interface SocialPulseTrackMeta {
  id: SocialPulseCategory;
  num: string;
  labelZh: string;
  labelEn: string;
  scopeZh: string;
  scopeEn: string;
  portalNameZh: string;
  portalNameEn: string;
  portalUrl: string;
}

export const SOCIAL_PULSE_TRACKS: readonly SocialPulseTrackMeta[] = [
  {
    id: 'tad_taiwan',
    num: '01',
    labelZh: 'TAD Taiwan 相關',
    labelEn: 'TAD Taiwan Related',
    scopeZh: '收錄經核實之台灣 TAD 路測討論、模擬驗證回饋與空間物理研究筆記。',
    scopeEn: 'Verified Taiwan TAD road-test commentary, simulation verification notes, and spatial research feedback.',
    portalNameZh: '財團法人車輛安全審驗中心（VSCC）',
    portalNameEn: 'Vehicle Safety Certification Center (VSCC)',
    portalUrl: 'https://www.vscc.org.tw/',
  },
  {
    id: 'adas_tesla',
    num: '02',
    labelZh: '輔助駕駛與 Tesla',
    labelEn: 'ADAS & Tesla',
    scopeZh: '追蹤台灣車主與工程界對 Level 2 輔助駕駛表現、邊界接管與系統更新之公開觀點。',
    scopeEn: 'Public driver & engineering perspectives on Level 2 ADAS behavior, takeover boundaries, and software updates in Taiwan.',
    portalNameZh: '全國法規資料庫（道路交通管理處罰條例）',
    portalNameEn: 'ROC Laws Database (Road Traffic Penalty Act)',
    portalUrl: 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=K0040012',
  },
  {
    id: 'road_safety',
    num: '03',
    labelZh: '道路安全與交通議題',
    labelEn: 'Road Safety & Mobility',
    scopeZh: '彙整台灣路口工程改善、行人優先、機車待轉與國道施工緩衝車等公共道安討論。',
    scopeEn: 'Public Taiwan road-safety discussions on junction engineering, pedestrian priority, two-stage scooter turns, and workzone safety.',
    portalNameZh: '交通部道安總動員官方入口網',
    portalNameEn: 'MOTC Road Safety Portal (Taiwan)',
    portalUrl: 'https://roadsafety.tw/',
  },
];

/**
 * Verified public social posts registry.
 * Currently empty by strict anti-fabrication policy until real, audited public posts
 * are explicitly curated and approved for display.
 */
export const VERIFIED_SOCIAL_POSTS: readonly SocialPulsePost[] = [];

export function selectHomepageSocialPosts(
  posts: readonly SocialPulsePost[],
  category: 'all' | SocialPulseCategory,
  limit = 3
): SocialPulsePost[] {
  const filtered =
    category === 'all' ? posts : posts.filter((post) => post.category === category);
  return filtered.slice(0, Math.max(0, limit));
}

export function buildSocialPulseAiPrompt(
  track: SocialPulseTrackMeta | null,
  locale: Locale
): string {
  if (locale === 'en') {
    const label = track ? track.labelEn : 'Taiwan ADAS & Road Safety Community Discussions';
    return `Summarize the key real-world engineering and Level 2 safety discussion points around "${label}" in Taiwan, and suggest which scenarios among S01–S40 best illustrate these debates.`;
  }
  const label = track ? track.labelZh : '台灣輔助駕駛與道路安全社群討論';
  return `請從台灣真實路況與 Level 2 輔助駕駛責任邊界出發，整理「${label}」最常見的關鍵爭議與風險盲點，並推薦對應的模擬情境（S01–S40）。`;
}
