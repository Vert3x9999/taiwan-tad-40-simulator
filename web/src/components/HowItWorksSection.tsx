import { ArrowUpRight, Database } from 'lucide-react';
import { useT } from '../i18n/dict';

export interface HowItWorksSectionProps {
  onStartSimulator: () => void;
  onOpenDataToggle: () => void;
}

/**
 * Storytelling Band 3 — Monumental Typographic Process Flow (Zero Card Containers)
 */
export function HowItWorksSection({
  onStartSimulator,
  onOpenDataToggle,
}: HowItWorksSectionProps) {
  const { locale } = useT();
  const isEn = locale === 'en';

  const steps = isEn
    ? [
        {
          step: '01',
          title: 'Select a Road Conflict',
          body: 'Start from 6 flagship Taiwan conflicts or search all 40 metric scenarios by junction, freeway spillback, wet market, or rural lane (⌘K anytime).',
        },
        {
          step: '02',
          title: 'Stress-Test Physical Parameters',
          body: 'Adjust detection rate, misread rate, eHMI intent lighting, weather, crash severity, and conflict slow-motion directly inside the 3D workbench.',
        },
        {
          step: '03',
          title: 'Inspect Boundaries & Ask AI',
          body: 'Switch 2D / 2.5D / 3D optics to inspect Model Y trajectories, synchronized signals, and TTC—or ask TAD AI in plain language to analyze or retune parameters.',
        },
      ]
    : [
        {
          step: '01',
          title: '選擇情境',
          body: '從六大代表路況切入，或展開完整 40 題目錄依場域與關鍵字檢索（隨時按 ⌘K 瞬間切換）。',
        },
        {
          step: '02',
          title: '調參壓力測試',
          body: '在 3D 工作台右側調整偵測率、誤讀率、eHMI 訊號、天候、事故等級與衝突慢播，即時觀察策略差異。',
        },
        {
          step: '03',
          title: '檢視物理極限與詢問助理',
          body: '切換 2D / 2.5D / 3D 視角驗證紅綠燈、方向燈與最小 TTC 變化，並可隨時向右下角 TAD 助理白話提問。',
        },
      ];

  return (
    <section
      id="how-it-works"
      data-testid="how-it-works-section"
      className="bg-[var(--color-bg)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-14"
    >
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8">
        <div className="max-w-[640px]">
          <div className="font-mono-tech text-[11px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
            {isEn ? '04 · WORKFLOW' : '04 · 操作流程'}
          </div>
          <h2 className="mt-4 font-display font-medium text-[clamp(1.85rem,3.3vw,2.75rem)] text-[var(--color-text-primary)] leading-[1.2] tracking-[-0.02em]">
            {isEn
              ? 'From scenario overview to interactive 3D verification.'
              : '三步驟，從路況認識進入 3D 物理驗證。'}
          </h2>
        </div>

        {/* Monumental Typographic 3-Column Flow (Oversized Light Numerals, Zero Cards) */}
        <ol className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-10 lg:gap-14">
          {steps.map((item) => (
            <li
              key={item.step}
              className="pt-6 border-t border-[var(--color-border)] min-w-0"
            >
              <div className="font-mono-tech text-[38px] font-normal leading-none tracking-[-0.03em] text-[var(--color-gold)] tabular-nums">
                {item.step}
              </div>
              <h3 className="mt-5 text-[18px] font-medium text-[var(--color-text-primary)]">
                {item.title}
              </h3>
              <p className="mt-3 text-[14px] font-normal text-[var(--color-text-secondary)] leading-[1.8]">
                {item.body}
              </p>
            </li>
          ))}
        </ol>

        {/* Clean Dual Action Footer Strip */}
        <div className="mt-16 pt-10 border-t border-[var(--color-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <p className="text-[14.5px] font-normal text-[var(--color-text-secondary)] max-w-[54ch]">
            {isEn
              ? 'Launch the 1:1 3D simulation workbench or inspect the open 160-run benchmark dataset.'
              : '立即開啟 1:1 3D 物理模擬工作台，或下載檢視 160 組可重現公開基準數據。'}
          </p>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenDataToggle}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-[4px] border border-[var(--color-border-strong)] text-[13.5px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4 text-[var(--color-text-secondary)]" />
              <span>{isEn ? 'Open Benchmark Data' : '查看公開研究數據'}</span>
            </button>

            <button
              type="button"
              onClick={onStartSimulator}
              className="inline-flex items-center gap-2 h-11 px-6 rounded-[4px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[14px] font-medium active:scale-[0.98] transition-colors cursor-pointer"
            >
              <span>{isEn ? 'Launch 3D Workbench' : '前往 3D 模擬工作台'}</span>
              <ArrowUpRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
