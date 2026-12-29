import { useT } from '../i18n/dict';

/**
 * 1:1 Proportional CAD-Style Automotive Engineering Blueprint (SVG)
 * Exact metric ratios:
 * - Reference Ego Vehicle (2025 Model Y public dimension benchmark): 4.79 m × 1.92 m
 * - Taiwan Freeway Mainline Lane: 3.65 m
 * - Taiwan Freeway Rightmost Shoulder: 3.00 m
 * - Lateral Lane Margin: (3.65 - 1.92) / 2 = 0.865 m per side
 *
 * Strictly zero brand logos and explicitly labeled as a static 1:1 schematic reference.
 */
export function AutomotiveBlueprintSvg() {
  const { locale } = useT();
  const isEn = locale === 'en';

  // Scale factor: 1 meter = 32 SVG units
  // Mainline lane (3.65 m) = 116.8 u (y: 44 .. 160.8)
  // Right shoulder (3.00 m) = 96.0 u (y: 160.8 .. 256.8)
  // Vehicle length (4.79 m) = 153.28 u (x: 164 .. 317.28)
  // Vehicle width  (1.92 m) = 61.44 u  (centered in lane at y = 102.4 -> y: 71.68 .. 133.12)
  return (
    <div
      data-testid="automotive-blueprint-cad"
      className="bg-[var(--bg-surface-secondary)] border-b border-[var(--border-default)] px-4 sm:px-5 pt-4 pb-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <span className="font-mono-tech text-[10.5px] tracking-[0.14em] uppercase text-[var(--accent-metallic)]">
          {isEn ? 'CAD // 1:1 Vehicle & Shoulder Ratio' : 'CAD // 1:1 車身與國道路肩比例圖'}
        </span>
        <span className="font-mono-tech text-[10px] text-[var(--text-muted)] tabular-nums">
          4.79 × 1.92 m · 3.65 m / 3.00 m
        </span>
      </div>

      <svg
        viewBox="0 0 600 284"
        role="img"
        aria-label={
          isEn
            ? '1:1 metric CAD blueprint of a 4.79m by 1.92m reference vehicle inside a 3.65m highway lane beside a 3.00m right shoulder'
            : '1:1 公制工程比例圖：4.79 m × 1.92 m 基準車型行駛於 3.65 m 國道主線車道與右側 3.00 m 路肩對照'
        }
        className="w-full h-auto block select-none"
      >
        <defs>
          <pattern id="tad-cad-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="0.75"
            />
          </pattern>
          <linearGradient id="tad-fov-grad" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="var(--accent-metallic)" stopOpacity="0.24" />
            <stop offset="75%" stopColor="var(--accent-metallic)" stopOpacity="0.06" />
            <stop offset="100%" stopColor="var(--accent-metallic)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Architectural CAD Plate & 1m Grid */}
        <rect
          x="1"
          y="1"
          width="598"
          height="282"
          rx="8"
          fill="var(--bg-canvas)"
          stroke="var(--border-default)"
          strokeWidth="1"
        />
        <rect x="2" y="2" width="596" height="280" rx="7" fill="url(#tad-cad-grid)" />

        {/* Mainline Lane Surface (3.65m = 116.8u) */}
        <rect
          x="22"
          y="44"
          width="556"
          height="116.8"
          fill="var(--bg-surface)"
          fillOpacity="0.55"
        />

        {/* Rightmost Highway Shoulder Surface (3.00m = 96u) */}
        <rect
          x="22"
          y="160.8"
          width="556"
          height="96"
          fill="var(--bg-surface-secondary)"
          fillOpacity="0.45"
        />

        {/* Upper Dashed Lane Divider */}
        <line
          x1="22"
          y1="44"
          x2="578"
          y2="44"
          stroke="var(--text-muted)"
          strokeWidth="1.25"
          strokeDasharray="14 14"
        />

        {/* Solid White/Alabaster Shoulder Edge Line */}
        <line
          x1="22"
          y1="160.8"
          x2="578"
          y2="160.8"
          stroke="var(--text-primary)"
          strokeOpacity="0.72"
          strokeWidth="2"
        />

        {/* Outer Guardrail Boundary */}
        <line
          x1="22"
          y1="256.8"
          x2="578"
          y2="256.8"
          stroke="var(--border-strong)"
          strokeWidth="2"
        />

        {/* Subtle Centerline Guide */}
        <line
          x1="22"
          y1="102.4"
          x2="554"
          y2="102.4"
          stroke="var(--accent-metallic)"
          strokeOpacity="0.34"
          strokeWidth="0.9"
          strokeDasharray="4 6"
        />

        {/* Schematic Forward ADAS Sensor FOV Wedge */}
        <path
          d="M 317 102.4 L 548 50 L 548 154.8 Z"
          fill="url(#tad-fov-grad)"
        />
        <line
          x1="317"
          y1="102.4"
          x2="548"
          y2="50"
          stroke="var(--accent-metallic)"
          strokeOpacity="0.55"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <line
          x1="317"
          y1="102.4"
          x2="548"
          y2="154.8"
          stroke="var(--accent-metallic)"
          strokeOpacity="0.55"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <path
          d="M 412 80 A 98 98 0 0 1 412 124.8"
          fill="none"
          stroke="var(--accent-metallic)"
          strokeOpacity="0.48"
          strokeWidth="1"
        />
        <path
          d="M 476 66 A 162 162 0 0 1 476 138.8"
          fill="none"
          stroke="var(--accent-metallic)"
          strokeOpacity="0.32"
          strokeWidth="0.9"
          strokeDasharray="3 4"
        />

        {/* OBB Envelope Corner Brackets (4.79m × 1.92m) */}
        <g stroke="var(--accent-functional)" strokeWidth="1.5" fill="none">
          <path d="M 164 81 L 164 71.7 L 174 71.7" />
          <path d="M 307 71.7 L 317.3 71.7 L 317.3 81" />
          <path d="M 164 123.8 L 164 133.1 L 174 133.1" />
          <path d="M 307 133.1 L 317.3 133.1 L 317.3 123.8" />
        </g>

        {/* Top-Down Architectural CAD Silhouette (2025 Model Y 4.79m × 1.92m — zero logos) */}
        <g>
          {/* Outer Sculpted Body Shell */}
          <path
            d="M 176 74.2
               C 167 74.2 164.5 81 164.5 102.4
               C 164.5 123.8 167 130.6 176 130.6
               L 297 130.6
               C 310 130.6 316.8 122 316.8 102.4
               C 316.8 82.8 310 74.2 297 74.2
               Z"
            fill="var(--bg-surface-elevated)"
            stroke="var(--text-primary)"
            strokeWidth="1.5"
          />
          {/* Side Mirrors */}
          <path
            d="M 255 74.2 L 261 68.2 L 266 69.2 L 263 74.2 Z"
            fill="var(--bg-surface-elevated)"
            stroke="var(--text-primary)"
            strokeWidth="1.1"
          />
          <path
            d="M 255 130.6 L 261 136.6 L 266 135.6 L 263 130.6 Z"
            fill="var(--bg-surface-elevated)"
            stroke="var(--text-primary)"
            strokeWidth="1.1"
          />
          {/* Panoramic Glass Canopy / Tapered Greenhouse */}
          <path
            d="M 190 83.2
               L 271 82.2
               C 282 82.2 288 89 288 102.4
               C 288 115.8 282 122.6 271 122.6
               L 190 121.6
               C 182 121.6 179 114.5 179 102.4
               C 179 90.3 182 83.2 190 83.2 Z"
            fill="var(--bg-canvas)"
            stroke="var(--text-secondary)"
            strokeWidth="1.1"
          />
          {/* Windshield & Rear Glass Cross-Beams */}
          <line
            x1="254"
            y1="82.5"
            x2="254"
            y2="122.3"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          <line
            x1="204"
            y1="83.1"
            x2="204"
            y2="121.7"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          {/* Rear Full-Width Tail Bar Accent */}
          <line
            x1="166.5"
            y1="82"
            x2="166.5"
            y2="122.8"
            stroke="var(--status-danger)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* Front LED Light Bar + Functional Orange Indicator Marker */}
          <line
            x1="314.5"
            y1="83.5"
            x2="314.5"
            y2="121.3"
            stroke="var(--accent-functional)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </g>

        {/* Dimension Callout: Vehicle Length 4.79 m (Top) */}
        <g stroke="var(--accent-metallic)" strokeWidth="1" fill="var(--accent-metallic)">
          <line x1="164" y1="22" x2="164" y2="66" strokeOpacity="0.45" strokeDasharray="2 2" />
          <line x1="317.3" y1="22" x2="317.3" y2="66" strokeOpacity="0.45" strokeDasharray="2 2" />
          <line x1="164" y1="26" x2="317.3" y2="26" />
          <line x1="164" y1="22" x2="164" y2="30" />
          <line x1="317.3" y1="22" x2="317.3" y2="30" />
        </g>
        <text
          x="240.6"
          y="21"
          textAnchor="middle"
          fill="var(--text-primary)"
          fontSize="10.5"
          fontFamily="var(--font-mono-data)"
          fontWeight="600"
        >
          4.79 m
        </text>

        {/* Dimension Callout: Vehicle Width 1.92 m (Left of Vehicle) */}
        <g stroke="var(--accent-metallic)" strokeWidth="1">
          <line x1="138" y1="71.7" x2="159" y2="71.7" strokeOpacity="0.5" />
          <line x1="138" y1="133.1" x2="159" y2="133.1" strokeOpacity="0.5" />
          <line x1="142" y1="71.7" x2="142" y2="133.1" />
        </g>
        <text
          x="134"
          y="105.5"
          textAnchor="end"
          fill="var(--text-primary)"
          fontSize="10.5"
          fontFamily="var(--font-mono-data)"
          fontWeight="600"
        >
          1.92 m
        </text>

        {/* Dimension Callout: 3.65 m Mainline Lane (Left Margin) */}
        <g stroke="var(--text-muted)" strokeWidth="1">
          <line x1="48" y1="44" x2="48" y2="160.8" />
          <line x1="43" y1="44" x2="53" y2="44" />
          <line x1="43" y1="160.8" x2="53" y2="160.8" />
        </g>
        <text
          x="56"
          y="100"
          fill="var(--text-secondary)"
          fontSize="10"
          fontFamily="var(--font-mono-data)"
        >
          3.65 m
        </text>
        <text
          x="56"
          y="114"
          fill="var(--text-muted)"
          fontSize="9.5"
          fontFamily="var(--font-sans-zh)"
        >
          {isEn ? 'Mainline' : '國道主線'}
        </text>

        {/* Dimension Callout: 3.00 m Rightmost Shoulder */}
        <g stroke="var(--accent-metallic)" strokeWidth="1">
          <line x1="48" y1="160.8" x2="48" y2="256.8" />
          <line x1="43" y1="160.8" x2="53" y2="160.8" />
          <line x1="43" y1="256.8" x2="53" y2="256.8" />
        </g>
        <text
          x="56"
          y="206"
          fill="var(--accent-metallic)"
          fontSize="10.5"
          fontFamily="var(--font-mono-data)"
          fontWeight="600"
        >
          3.00 m
        </text>
        <text
          x="56"
          y="221"
          fill="var(--text-secondary)"
          fontSize="9.5"
          fontFamily="var(--font-sans-zh)"
        >
          {isEn ? 'Right Shoulder' : '右側路肩基準'}
        </text>

        {/* Schematic Callout Tags (Right Side) */}
        <text
          x="544"
          y="64"
          textAnchor="end"
          fill="var(--accent-metallic)"
          fontSize="9.5"
          fontFamily="var(--font-mono-data)"
        >
          {isEn ? 'SCHEMATIC FOV' : '感知視角示意'}
        </text>
        <text
          x="564"
          y="214"
          textAnchor="end"
          fill="var(--text-muted)"
          fontSize="10"
          fontFamily="var(--font-mono-data)"
        >
          {isEn ? 'OBB +0.86m LAT MARGIN' : '車道單側餘裕 0.86 m'}
        </text>

        {/* Bottom Honest Schematic Disclaimer Caption */}
        <text
          x="24"
          y="274"
          fill="var(--text-muted)"
          fontSize="9"
          fontFamily="var(--font-mono-data)"
        >
          {isEn
            ? '1:1 METRIC SCHEMATIC · LIVE OBB / TTC / EHMI COMPUTED IN 3D STAGE'
            : '1:1 公制工程比例示意 · 實時 OBB／TTC／eHMI 於 3D 舞台即時運算'}
        </text>
      </svg>
    </div>
  );
}
