# Current 40-Scenario Final Audit Report (`docs/CURRENT_40_AUDIT.md`)

> **Audit Scope**: Floating Circular TAD AI Assistant Bubble (`TadAiWidget.tsx`, 3-tier engine with deep-link scenario/preset jumps, serverless `/api/tad-ask` with env-var key lookup + deterministic fallback & `unmapped_questions` backlog logging) + 5-Axis Expandable Scenario Parameter Matrix (while maintaining `unique_fingerprints == 40/40`) on branch `feat/polish-sprint-1-4` (`main` untouched at `8e001f7`). Executed per `AGENTS.md`, `tw-qa-autoloop`, `docs/TW_ROAD_ENGINEERING_SPEC.md`, and `docs/QA_REGRESSION_LEDGER.md` (`REG-001`–`REG-040`).

---

## 1. Executive Summary

| Gate / Pipeline Stage | Result | Key Measured Evidence |
| --- | :---: | --- |
| **Physics & Road Hard Gate** (`scripts/verify_all_40.py --strict-ledger`) | **`40/40 PASS`** | `overlap=0`, `off_road=0`, `occlusion_err=0`, `clearance_err=0`, `unique_fingerprints=40/40`, `unique_blueprints=40/40`, `scenarios_index.json=78.00 KB < 80 KB`, `en_cjk=0` (`1,657` fields), zero hardcoded API keys in `web/src` & `web/api` |
| **Regression Ledger** (`REG-001` – `REG-040`) | **`40 PASS / 0 WARN / 0 FAIL`** | Append-only **`REG-039`–`REG-040`** added & programmatically gated (zero overwrites to `REG-001`–`REG-038`) |
| **Frontend TypeScript & Build** (`tsc --noEmit` + `vite build`) | **PASS** | `0` TypeScript errors, production bundle built cleanly in `743ms` |
| **Playwright 4-Viewport DOM Zero-Clip & AI FAB Non-Overlap** | **`4/4 PASS`** | `1280×720`, `1366×768`, `1440×900`, `390×844` all `scrollWidth === innerWidth`, `offenders=0` (AI FAB circular `46×46px`, zero overlap with playback dock, right sidebar, or mobile bottom sheet; `21px` mobile dock clearance) |
| **Playwright 40-Scenario Autoloop** (`--strict`) | **`40/40 PASS`** | `failures=0`, `warnings=0`, `consoleErrors=0`, `pageErrors=0`, `httpErrors=0`, `badgeGap=15px >= 14px`, AI Tier 1 S25-severe deep-link jump + Tier 3 unlisted `tad_unmapped_questions` log + 5-axis matrix + EN zero-CJK live-verified |
| **5 × `4×2` Contact Sheets + 4 AI/Matrix Visual Captures** | **All Inspected** | 80 (`mid`+`end`) frames + 4 dedicated `1280×720` / `390×844` AI & Parameter Matrix screenshots (`renders/ai_matrix_qa/01..04.png`) visually verified spotless |

---

## 2. Key Upgrades Delivered (`REG-039` – `REG-040`)

1. **Floating Circular TAD AI Assistant Bubble & 3-Tier Engine (`REG-039`)**:
   - Implemented `web/src/components/TadAiWidget.tsx` (`46×46px` minimalist circular FAB anchored bottom-right, `md:bottom-5 md:right-5` desktop / `bottom-[272px] right-3` mobile for `21px` clean clearance above the mobile two-tier playback dock and collapsed bottom sheet).
   - Implemented `web/src/utils/tadAiEngine.ts` + `web/src/store/simStore.ts` (`requestScenarioPreset`) supporting:
     - **Tier 1 (40-Scenario Direct Match)**: Concise expert reply + 1-click jump buttons that switch scenario AND atomically apply parameter overrides (verified: `"前方車禍很嚴重怎麼辦？"` -> jumps directly to `S25` + `severity-severe`).
     - **Tier 2 (Composite Variants)**: Explicitly states non-standalone status, gives risk/driving guidance, and offers 1–2 closest proxy jump presets.
     - **Tier 3 (Unlisted Hazards / General TAD Knowledge)**: Calls `POST /api/tad-ask` (reads `GEMINI_API_KEY` / `AI_GATEWAY_API_KEY` / `OPENAI_API_KEY` strictly from server `process.env`, zero hardcoded keys; `web/vercel.json` excludes `api/` from SPA rewrite) with deterministic offline fallback and logs unmapped queries to `unmapped_questions` (server structured log + client `localStorage['tad_unmapped_questions']`).
2. **5-Axis Expandable Scenario Parameter Matrix (`REG-040`)**:
   - Maintained official 40 core scenarios (`unique_fingerprints == 40/40`) while exposing unified bilingual right-rail segmented controls in `web/src/components/SimulationStage.tsx`:
     1. **Market & Weather Override**: `清晨早市 / 黃昏夜市` + `預設 / 晴朗 / 暴雨 / 濃霧` (live 3D lighting/weather/KPI sync).
     2. **Crash Severity**: `輕微（擦撞／故障靠右）` / `中度（雙車佔道＋三角錐）` / `重大（連環＋救護／警消封閉）`.
     3. **Traffic & Parking Density**: `離峰（車很少）` / `尖峰（車很多）`.
     4. **Opponent Attitude**: `對方配合` / `對方拒讓（死鎖／倒車）`.
     5. **Workzone & Obstacle Scale**: `單側縮減（可借道）` / `佔道嚴重（需停等／交管）`.
   - Full EN localization verified with `0` CJK characters across both the open AI widget chrome and all 5 parameter-matrix axes.

---

## 3. Visual Verification Evidence
- **5 × `4×2` Contact Sheets** (`reports/contact_sheets/sheet_01_S01_S08.jpg` .. `sheet_05_S33_S40.jpg`): All 40/40 (`mid`+`end`) visually verified PASS.
- **4 Dedicated AI & Parameter Matrix Captures** (`renders/ai_matrix_qa/`, gitignored):
  1. `01_ai_fab_and_panel_1280.png`: `1280×720` circular FAB + open panel showing 4 quick pills, `"前方車禍很嚴重怎麼辦？"` Tier 1 reply & S25/S34 jump buttons, clear of playback dock.
  2. `02_ai_jump_s25_severe.png`: `1280×720` post-jump state with `S25` active, `● 重大（連環＋救護／警消封閉）` selected, 3D ambulance + fire truck + pileup rendered, weather override matrix visible.
  3. `03_ai_tier3_unlisted.png`: `1280×720` Tier 3 reply for `"遇到路面天坑或野生動物突然衝出"`, `unmapped_questions` log badge, and closest proxy jump buttons (`S25`, `S03`).
  4. `04_mobile_390_ai_fab.png`: `390×844` mobile layout showing circular AI FAB cleanly positioned `21px` above the mobile two-tier playback dock with zero overlap or horizontal overflow.

---

## 4. Honest Clearance Note (Tight-Corridor Speed-Gated Exceptions)
All 35 general scenarios satisfy `min_veh_veh >= 0.65m` (actual `0.690m`) and `min_veh_vru >= 1.00m` (actual `1.021m`). Five physically constrained corridors (`S05`, `S06`, `S09`, `S31`, `S36`) operate under speed-gated tight-corridor clearance bounds (`<= 1.80 m/s`, floor `0.45m` VV / `0.65m` VR; measured minimums `0.500m` VV and `0.681m` VR, zero overlaps).
