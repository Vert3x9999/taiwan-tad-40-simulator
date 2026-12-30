import { ArrowUpRight, Database } from 'lucide-react';
import { useT } from '../i18n/dict';

export interface HowItWorksSectionProps {
  onStartSimulator: () => void;
  onOpenDataToggle: () => void;
}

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
          title: 'Pick a Scenario',
          body: 'Choose from 6 flagship conflicts or search all 40 Taiwan scenarios by junction geometry, freeway spillback, wet market, or rural farm lane (or press ⌘K anytime).',
        },
        {
          step: '02',
          title: 'Tune Real Conditions',
          body: 'Adjust detection rate, signal misread rate, eHMI intent lighting, weather, crash severity, OBB wireframes, and automatic conflict slow-motion directly in the workbench.',
        },
        {
          step: '03',
          title: 'Inspect Physics & Ask AI',
          body: 'Observe 1:1 Model Y trajectories, synchronized cantilever signals, turn indicators, and TTC metrics—or ask TAD AI in plain language to explain risks or adjust parameters for you.',
        },
      ]
    : [
        {
          step: '01',
          title: '選擇情境',
          body: '從 6 個代表情境切入，或展開全部 40 題依場域分類與關鍵字搜尋（隨時按 ⌘K 也能瞬間跨題切換）。',
        },
        {
          step: '02',
          title: '調整條件',
          body: '在 3D 工作台右側調整偵測率、誤讀率、eHMI 覆寫、天候、事故嚴重度、OBB 碰撞框與衝突慢播，對照不同策略差異。',
        },
        {
          step: '03',
          title: '觀察 3D 模擬與詢問助理',
          body: '切換 2D / 2.5D / 3D 視角觀察紅綠燈、方向燈與最小 TTC 變化，或直接點右下角 TAD 助理用白話追問與自動調參。',
        },
      ];

  return (
    <section
      id="how-it-works"
      data-testid="how-it-works-section"
      className="py-20 lg:py-24 border-b border-[var(--border-hairline)] scroll-mt-16"
    >
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-[54ch]">
          <div className="font-mono-tech text-[11px] tracking-[0.16em] uppercase text-[var(--accent-metallic)]">
            {isEn ? '04 // How It Works' : '04 // 使用指南'}
          </div>
          <h2 className="font-editorial-serif text-[clamp(1.65rem,2.7vw,2.15rem)] text-[var(--text-primary)] mt-3 leading-[1.26]">
            {isEn
              ? 'Three deliberate steps from overview to interactive analysis.'
              : '三步驟上手，從認識路況進入 3D 物理驗證。'}
          </h2>
        </div>

        {/* Clean 3-Step Editorial Horizontal Axis (Champagne Metallic Step Numerals + Axis Line) */}
        <ol className="relative mt-10 grid grid-cols-1 md:grid-cols-3 gap-8 lg:gap-10">
          {steps.map((item) => (
            <li
              key={item.step}
              className="relative pt-6 min-w-0"
              style={{ borderTop: '1px solid var(--color-gold-hairline)' }}
            >
              <span
                aria-hidden="true"
                className="absolute -top-[4px] left-0 w-2 h-2 rounded-full bg-[var(--color-gold)]"
              />
              <div className="font-mono-tech text-[13px] font-semibold text-[var(--color-gold)] tabular-nums">
                {item.step} / 03
              </div>
              <h3 className="mt-2.5 text-[17px] font-semibold text-[var(--color-text-primary)]">
                {item.title}
              </h3>
              <p className="mt-2 text-[13.5px] text-[var(--color-text-secondary)] leading-[1.78]">
                {item.body}
              </p>
            </li>
          ))}
        </ol>

        {/* Quiet Action Strip */}
        <div className="mt-12 pt-8 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4">
          <p className="text-[13.5px] text-[var(--text-secondary)] max-w-[52ch]">
            {isEn
              ? 'Ready to inspect live 1:1 traffic physics, or download the 160-run open benchmark dataset?'
              : '準備好直接操作 1:1 3D 物理模擬工作台，或檢視可重現的 160 組公開實驗數據？'}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenDataToggle}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.98] transition-all cursor-pointer"
            >
              <Database className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>{isEn ? 'Open Benchmark Data' : '查看公開研究數據'}</span>
            </button>

            <button
              type="button"
              onClick={onStartSimulator}
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded-[8px] bg-[var(--accent-functional)] hover:bg-[var(--accent-functional-hover)] text-[var(--accent-ink)] text-[13.5px] font-semibold active:scale-[0.98] transition-all cursor-pointer"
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
