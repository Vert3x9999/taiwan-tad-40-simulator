import { ExternalLink } from 'lucide-react';
import { OFFICIAL_BASELINES } from '../data/trafficIntelligence';
import { useT } from '../i18n/dict';
import type { NavSectionId } from './TopNav';

export interface FooterSectionProps {
  onNavigateSection: (section: NavSectionId) => void;
  onEnterSimulator: () => void;
  onJumpOpenData: () => void;
}

export function FooterSection({
  onNavigateSection,
  onEnterSimulator,
  onJumpOpenData,
}: FooterSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';

  return (
    <footer
      data-testid="site-footer"
      className="tad-marble-panel tad-specular-top border-x-0 border-b-0"
    >
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
          {/* Brand & Mission */}
          <div className="md:col-span-5 space-y-3 min-w-0">
            <div className="inline-flex items-center gap-2.5 text-[15px] font-semibold text-[var(--text-primary)]">
              <span className="w-2 h-2 rounded-full bg-[var(--accent-primary)]" />
              <span>TAD Taiwan</span>
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] leading-[1.75] max-w-[44ch]">
              {isEn
                ? 'Taiwan 40-Scenario Metric Physics & Road-Safety Interactive Research Workbench. Built around 1:1 2025 Model Y dimensions and authentic Taiwan urban, rural, and highway traffic rules.'
                : '台灣 40 情境道路物理模擬與輔助駕駛風險教育平台。以 2025 Model Y 實車 1:1 尺度與台灣在地交通規則打造，協助大眾與研究者直覺檢視 Level 2 輔助駕駛邊界。'}
            </p>
          </div>

          {/* Navigation Links */}
          <div className="md:col-span-3 space-y-2.5 min-w-0">
            <div className="font-mono-tech text-[10.5px] tracking-[0.14em] uppercase text-[var(--text-muted)]">
              {isEn ? 'Navigation' : '網站導覽'}
            </div>
            <ul className="space-y-2 text-[13px] text-[var(--text-secondary)]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('hero')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Home' : '首頁'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('about')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'About Platform' : '認識平台'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('scenarios')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? '40 Scenarios Explorer' : '40 情境探索'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('intelligence')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Safety & Legal Updates' : '道路安全資訊'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('how-it-works')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'How It Works' : '使用指南'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateSection('social-pulse')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'TAD Social Pulse' : '社群觀點'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onEnterSimulator}
                  className="text-[var(--accent-primary)] font-medium hover:brightness-110 transition-all cursor-pointer"
                >
                  {isEn ? '3D Simulation Workbench ↗' : '進入 3D 模擬工作台 ↗'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onJumpOpenData}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {isEn ? 'Open Research Data (160 Runs)' : '公開研究數據（160 組）'}
                </button>
              </li>
            </ul>
          </div>

          {/* Official References */}
          <div className="md:col-span-4 space-y-2.5 min-w-0">
            <div className="font-mono-tech text-[10.5px] tracking-[0.14em] uppercase text-[var(--text-muted)]">
              {isEn ? 'Official References' : '官方參考與授權來源'}
            </div>
            <ul className="space-y-2 text-[12.5px] text-[var(--text-secondary)]">
              {OFFICIAL_BASELINES.map((ref) => (
                <li key={ref.id}>
                  <a
                    href={ref.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors"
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
                  className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors"
                >
                  <span>{isEn ? '3D Asset & Model Licenses' : '3D 車隊與場景模型授權清單'}</span>
                  <ExternalLink className="w-3 h-3 shrink-0 opacity-65" />
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Legal & Educational Disclaimer Bar */}
        <div className="mt-10 pt-6 border-t border-[var(--border-subtle)] flex flex-col md:flex-row md:items-center justify-between gap-4 text-[11.5px] text-[var(--text-muted)] leading-relaxed">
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
