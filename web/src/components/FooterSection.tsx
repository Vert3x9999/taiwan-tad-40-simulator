import { ExternalLink } from 'lucide-react';
import { OFFICIAL_BASELINES } from '../data/trafficIntelligence';
import { MARBLE_ACCENT_TEXTURES } from '../data/scenarioVisuals';
import { useT } from '../i18n/dict';
import { TadBrandMark } from './TadBrandMark';
import type { NavSectionId } from './TopNav';
import type { ThemeMode } from '../types/tad';

export interface FooterSectionProps {
  theme: ThemeMode;
  onNavigateSection: (section: NavSectionId) => void;
  onEnterSimulator: () => void;
  onJumpOpenData: () => void;
}

/**
 * 07. FOOTER — Clean Architectural Brand Colophon & Verified Sources
 */
export function FooterSection({
  theme,
  onNavigateSection,
  onEnterSimulator,
  onJumpOpenData,
}: FooterSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';
  const marbleTexture =
    theme === 'dark' ? MARBLE_ACCENT_TEXTURES.dark : MARBLE_ACCENT_TEXTURES.light;

  return (
    <footer
      data-testid="site-footer"
      className="bg-[var(--color-bg)] border-t border-[var(--color-border)]"
    >
      {/* Subtle 2px Localized Stone Accent Top Hairline */}
      <div
        aria-hidden="true"
        className="tad-marble-strip h-[2px] w-full opacity-45"
        style={{ backgroundImage: `url(${marbleTexture})` }}
      />

      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10 py-16">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
          {/* Brand & Mission */}
          <div className="md:col-span-5 space-y-3.5 min-w-0">
            <TadBrandMark variant="footer" />
            <p className="text-[13.5px] text-[var(--color-text-secondary)] leading-[1.8] max-w-[44ch]">
              {isEn
                ? 'Taiwan Road Scenarios & Physics Simulation Platform. Built on 1:1 2025 Model Y dimensions and authentic Taiwan urban, rural, and highway road engineering.'
                : '台灣道路情境與物理模擬平台。以 2025 Model Y 實車 1:1 尺度與台灣真實道路工程基準建置，協助大眾與研究者直覺檢視 Level 2 輔助駕駛邊界。'}
            </p>
          </div>

          {/* Navigation Links */}
          <div className="md:col-span-3 space-y-2.5 min-w-0">
            <div className="font-mono-tech text-[10.5px] tracking-[0.14em] uppercase text-[var(--color-text-muted)]">
              {isEn ? 'Navigation' : '網站導覽'}
            </div>
            <ul className="space-y-2 text-[13px] text-[var(--color-text-secondary)]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('hero')}
                  className="hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Home' : '首頁'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('about')}
                  className="hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Understanding TAD' : '認識平台'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('simulation')}
                  className="hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Simulation Experience' : '3D 模擬體驗'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('scenarios')}
                  className="hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? '40 Road Scenarios' : '情境探索'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('how-it-works')}
                  className="hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'How It Works' : '使用指南'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('intelligence')}
                  className="hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Road Intelligence' : '道路安全資訊'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('community')}
                  className="hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Community & Feedback' : '社群觀點與回饋'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onEnterSimulator}
                  className="text-[var(--color-brand-orange)] font-medium hover:text-[var(--color-brand-orange-hover)] transition-colors cursor-pointer"
                >
                  {isEn ? '3D Simulation Workbench ↗' : '進入 3D 模擬工作台 ↗'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onJumpOpenData}
                  className="hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Open Research Data (160 Runs)' : '公開研究數據（160 組）'}
                </button>
              </li>
            </ul>
          </div>

          {/* Official References */}
          <div className="md:col-span-4 space-y-2.5 min-w-0">
            <div className="font-mono-tech text-[10.5px] tracking-[0.14em] uppercase text-[var(--color-text-muted)]">
              {isEn ? 'Official References' : '官方參考與授權來源'}
            </div>
            <ul className="space-y-2 text-[12.5px] text-[var(--color-text-secondary)]">
              {OFFICIAL_BASELINES.map((ref) => (
                <li key={ref.id}>
                  <a
                    href={ref.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-[var(--color-text-primary)] transition-colors"
                  >
                    <span className="truncate">{isEn ? ref.titleEn : ref.titleZh}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 opacity-65" />
                  </a>
                </li>
              ))}
              <li>
                <a
                  href={`${import.meta.env.BASE_URL}models/LICENSES.md`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-[var(--color-text-primary)] transition-colors"
                >
                  <span>{isEn ? '3D Asset & Model Licenses' : '3D 車隊與場景模型授權清單'}</span>
                  <ExternalLink className="w-3 h-3 shrink-0 opacity-65" />
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/Vert3x9999/taiwan-tad-40-simulator/issues/new"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-[var(--color-brand-orange)] transition-colors"
                >
                  <span>{isEn ? 'Report an Issue / Suggest Scenario' : '問題回報與路況建議（GitHub）'}</span>
                  <ExternalLink className="w-3 h-3 shrink-0 opacity-65" />
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Legal & Educational Disclaimer Bar */}
        <div className="mt-10 pt-6 border-t border-[var(--color-border)] flex flex-col md:flex-row md:items-center justify-between gap-4 text-[12px] text-[var(--color-text-muted)] leading-relaxed pr-12">
          <p className="max-w-[82ch]">
            {isEn
              ? 'Disclaimer: TAD Taiwan is an independent spatial-physics & road-safety research platform and is not affiliated with Tesla, Inc. The 2025 Model Y (4.79 × 1.92 m) serves solely as a public physical dimension benchmark. All consumer ADAS systems in Taiwan remain SAE Level 2; drivers bear full legal responsibility.'
              : '聲明：TAD Taiwan 為獨立建置之空間物理研究與道路安全教育平台，非 Tesla 官方或附屬服務；2025 Model Y（4.79 × 1.92 m）僅作為公開物理尺寸基準車型。台灣現行市售輔助駕駛均屬 Level 2，駕駛人行車期間仍須全程監控路況並負完全法律責任。'}
          </p>
          <span className="font-mono-tech text-[11px] shrink-0 tabular-nums">
            © 2026 TAD Taiwan
          </span>
        </div>
      </div>
    </footer>
  );
}
