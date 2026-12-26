import { motion } from 'framer-motion';
import { HeroShader } from './HeroShader';
import type { ThemeMode } from '../types/tad';

interface HeroSectionProps {
  theme: ThemeMode;
  totalScenarios: number;
  officialCount: number;
  researchCount: number;
  onJumpIndex: () => void;
  onJumpStage: () => void;
  onOpenCommandPalette: () => void;
}

export function HeroSection({
  theme,
  totalScenarios,
  officialCount,
  researchCount,
  onJumpIndex,
  onJumpStage,
  onOpenCommandPalette,
}: HeroSectionProps) {
  return (
    <section
      id="hero"
      className="relative h-[100svh] max-h-[920px] min-h-[740px] flex flex-col justify-between pt-20 pb-8 overflow-hidden border-b border-[var(--border)]"
    >
      {/* Full-bleed WebGL Architectural LiDAR / Contours Shader */}
      <div className="absolute inset-0 z-0 pointer-events-auto">
        <HeroShader theme={theme} />
      </div>

      {/* Subtle editorial contrast veil (no box, no neon glow) */}
      <div
        className="absolute inset-0 z-[1] pointer-events-none"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(ellipse 72% 62% at 28% 48%, rgba(11,10,16,0.72) 0%, rgba(11,10,16,0.34) 60%, rgba(11,10,16,0.18) 100%)'
              : 'radial-gradient(ellipse 72% 62% at 28% 48%, rgba(247,246,242,0.78) 0%, rgba(247,246,242,0.38) 60%, rgba(247,246,242,0.16) 100%)',
        }}
      />

      {/* Editorial Centerpiece */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10 flex-1 flex flex-col justify-center py-6 lg:py-10 pointer-events-none">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-[980px] pointer-events-auto"
        >
          <div className="font-mono-tech text-[11px] tracking-[0.18em] uppercase text-[var(--text-muted)] mb-5 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>TAIWAN TAD BENCHMARK</span>
            <span className="opacity-40">/</span>
            <span>1:1 METRIC SPATIAL PHYSICS</span>
            <span className="opacity-40">/</span>
            <span>SHAPELY OBB ZERO-COLLISION</span>
          </div>

          <h1 className="font-display text-[clamp(2.5rem,4.35vw,4.15rem)] text-[var(--text)] tracking-[-0.03em] leading-[1.08]">
            Taiwan TAD <span className="whitespace-nowrap">40-Scenario</span>
            <br />
            Metric Physics Workbench
          </h1>

          <p className="mt-5 text-[15px] lg:text-[16px] text-[var(--text-muted)] max-w-[58ch] leading-[1.7] font-light">
            以 1:1 公尺級物理尺度重建台灣交通部與車安中心（VSCC）核定 TAD 路測之 40
            類在地情境。涵蓋 66° 偏移路口、傳統市場遮蔽混流、高頂救護車讓道與國道匝道匯入，實證非號誌死鎖與
            eHMI 意圖訊號之安全邊界。
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-6 font-mono-tech text-[12px]">
            <button
              type="button"
              onClick={onJumpStage}
              className="text-[var(--text)] pb-1 border-b border-[var(--text)] hover:opacity-70 transition-opacity cursor-pointer"
            >
              [ enter 1:1 stage ↗ ]
            </button>
            <button
              type="button"
              onClick={onJumpIndex}
              className="text-[var(--text-muted)] hover:text-[var(--text)] pb-1 border-b border-transparent hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              [ browse index // {totalScenarios} ↓ ]
            </button>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="text-[var(--text-muted)] hover:text-[var(--text)] pb-1 border-b border-transparent hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              [ ⌘K quick search ]
            </button>
          </div>
        </motion.div>
      </div>

      {/* Bottom 1:1 Metric Specification Strip + Scroll Cue */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 lg:px-10 shrink-0">
        <div className="pt-5 border-t border-[var(--border)] flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-8 gap-y-4 flex-1">
            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                SCALE // 1:1 METRIC
              </div>
              <div className="font-mono-tech text-[12px] text-[var(--text)] mt-1">
                4.75×1.92m EGO · 0.72m SCOOTER
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                GATE // SHAPELY SAT
              </div>
              <div className="font-mono-tech text-[12px] text-[var(--text)] mt-1">
                0 OVERLAPS · 0 OFF-ROAD · 10 HZ
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                SCOPE // {officialCount} + {researchCount}
              </div>
              <div className="font-mono-tech text-[12px] text-[var(--text)] mt-1">
                {officialCount} 官方核心 · {researchCount} 研究延伸
              </div>
            </div>

            <div>
              <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                BENCHMARK // MATRIX
              </div>
              <div className="font-mono-tech text-[12px] text-[var(--text)] mt-1">
                {totalScenarios} SCENARIOS × 4 POLICIES
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onJumpIndex}
            className="hidden lg:flex items-center gap-3 font-mono-tech text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer shrink-0"
          >
            <span>SCROLL TO INDEX</span>
            <span className="relative w-px h-7 bg-[var(--border-strong)] overflow-hidden">
              <motion.span
                className="absolute top-0 left-0 w-px h-3 bg-[var(--text)]"
                animate={{ y: [-12, 28] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
              />
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
