import { ArrowRight, ArrowUpRight, Database } from 'lucide-react';
import { useT } from '../i18n/dict';

export interface HowItWorksSectionProps {
  onStartSimulator: () => void;
  onOpenDataToggle: () => void;
}

/**
 * 05. HOW IT WORKS — Pure Swiss Typographic 4-Step Workflow Rail
 * 選擇情境 → 調整條件 → 執行模擬 → 觀察結果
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
          title: 'Select Scenario',
          body: 'Choose from curated Taiwan conflicts or search all 40 road scenarios via ⌘K.',
        },
        {
          step: '02',
          title: 'Adjust Conditions',
          body: 'Set weather, detection/misread rates, eHMI override, crash severity, or opponent yield.',
        },
        {
          step: '03',
          title: 'Run Simulation',
          body: 'Play, scrub, or activate automatic conflict slow-motion across 2D, 2.5D, and 3D FSD views.',
        },
        {
          step: '04',
          title: 'Observe Results',
          body: 'Read live minimum TTC, safety clearance, synchronized signals, or ask TAD AI.',
        },
      ]
    : [
        {
          step: '01',
          title: '選擇情境',
          body: '從精選台灣代表路況開始，或展開 40 種完整目錄與 ⌘K 快速檢索目標場域。',
        },
        {
          step: '02',
          title: '調整條件',
          body: '在右側控制欄設定天候、偵測率、誤讀率、eHMI 訊號、事故等級或對方禮讓態度。',
        },
        {
          step: '03',
          title: '執行模擬',
          body: '透過時間軸播放、拖曳或衝突自動慢播，在 2D、2.5D 與 3D FSD 視角間切換檢視。',
        },
        {
          step: '04',
          title: '觀察結果',
          body: '即時比對最小 TTC、安全淨距與號誌方向燈變化，也能直接向 TAD 助理白話提問。',
        },
      ];

  return (
    <section
      id="how-it-works"
      data-testid="how-it-works-section"
      className="bg-[var(--color-bg)] py-24 lg:py-32 border-b border-[var(--color-border)] scroll-mt-[68px]"
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10">
        <div className="max-w-[660px]">
          <div className="font-mono-tech text-[11.5px] tracking-[0.2em] uppercase text-[var(--color-gold)]">
            {isEn ? '05 · HOW IT WORKS' : '05 · 使用指南'}
          </div>
          <h2
            className={`mt-4 font-display ${
              isEn ? 'font-medium' : 'font-normal'
            } text-[clamp(1.85rem,3vw,2.65rem)] text-[var(--color-text-primary)] leading-[1.24] tracking-[-0.02em]`}
          >
            {isEn ? (
              <>
                Four clear steps,
                <br className="hidden sm:inline" /> from road conflict to physical insight.
              </>
            ) : (
              <>
                四個步驟，
                <br className="hidden sm:inline" />
                完成一次台灣路況物理驗證。
              </>
            )}
          </h2>
        </div>

        {/* Open 4-Step Connected Horizontal Process Flow (Zero Card Containers) */}
        <ol className="mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 lg:gap-8">
          {steps.map((item, idx) => (
            <li
              key={item.step}
              className="relative pt-6 border-t border-[var(--color-border)] min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[40px] font-normal leading-none tracking-[-0.03em] text-[var(--color-gold)] tabular-nums">
                  {item.step}
                </span>
                {idx < steps.length - 1 && (
                  <ArrowRight
                    aria-hidden="true"
                    className="hidden lg:block w-4 h-4 text-[var(--color-text-muted)]/60"
                  />
                )}
              </div>
              <h3 className="mt-5 text-[18px] font-medium text-[var(--color-text-primary)]">
                {item.title}
              </h3>
              <p className="mt-2.5 text-[14px] font-normal text-[var(--color-text-secondary)] leading-[1.8]">
                {item.body}
              </p>
            </li>
          ))}
        </ol>

        {/* Clean Action Strip */}
        <div className="mt-16 pt-10 border-t border-[var(--color-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <p className="text-[14.5px] font-normal text-[var(--color-text-secondary)] max-w-[54ch]">
            {isEn
              ? 'Launch the 1:1 3D simulation workbench or inspect the open 160-run benchmark dataset.'
              : '立即開啟 1:1 3D 模擬工作台，或檢視 160 組可重現公開研究基準數據。'}
          </p>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenDataToggle}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-[3px] border border-[var(--color-border-strong)] text-[13.5px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4 text-[var(--color-text-secondary)]" />
              <span>{isEn ? 'Open Benchmark Data' : '查看公開研究數據'}</span>
            </button>

            <button
              type="button"
              onClick={onStartSimulator}
              className="inline-flex items-center gap-2 h-11 px-6 rounded-[3px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[14px] font-medium active:scale-[0.985] transition-colors cursor-pointer"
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
