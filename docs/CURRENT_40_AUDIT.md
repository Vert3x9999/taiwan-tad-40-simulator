# Current 40-Scenario Final Audit Report (`docs/CURRENT_40_AUDIT.md`)

> **Audit Scope**: Highway Deduplication (`S14`/`S15`/`S20`/`S34`), Taiwan News-Inspired Freeway Scenarios (Fengshan / Prov. 88 Exit Queue Spillback, Freeway Crash Lane Closure, Ramp Work-Zone Metering), 4 Dynamic Highway Sub-Categories, Asynchronous Wave Rhythm & UI Overlap / Ruler Clipping Fixes on branch `feat/polish-sprint-1-4` (`main` untouched at `8e001f7`). Executed per `AGENTS.md`, `tw-qa-autoloop`, `docs/TW_ROAD_ENGINEERING_SPEC.md`, and `docs/QA_REGRESSION_LEDGER.md` (`REG-001`–`REG-038`).

---

## 1. Executive Summary

| Gate / Pipeline Stage | Result | Key Measured Evidence |
| --- | :---: | --- |
| **Physics & Road Hard Gate** (`scripts/verify_all_40.py --strict-ledger`) | **`40/40 PASS`** | `overlap=0`, `off_road=0`, `occlusion_err=0`, `clearance_err=0`, `unique_fingerprints=40/40`, `unique_blueprints=40/40`, `scenarios_index.json=78.00 KB < 80 KB`, `en_cjk=0` (`1,657` fields), `highway_shoulder_is_on_right=True` (`S07/S14/S15/S20/S34`), `gantry_post_min_clearance_m=1.21m >= 0.80m` |
| **Regression Ledger** (`REG-001` – `REG-038`) | **`38 PASS / 0 WARN / 0 FAIL`** | Append-only **`REG-036`–`REG-038`** added & programmatically gated (zero overwrites to `REG-001`–`REG-035`) |
| **Frontend TypeScript & Build** (`tsc --noEmit` + `vite build`) | **PASS** | `0` TypeScript errors, production bundle built cleanly in `543ms` |
| **Playwright 4-Viewport DOM Zero-Clip & Row Anti-Overlap** | **`4/4 PASS`** | `1280×720`, `1366×768`, `1440×900`, `390×844` all `scrollWidth === innerWidth`, `offenders=0` (incl. `#index` row anti-overlap & all HUD meter rulers strictly inside canvas safe area) |
| **Playwright 40-Scenario Autoloop** (`--strict`) | **`40/40 PASS`** | `failures=0`, `warnings=0`, `consoleErrors=0`, `pageErrors=0`, `httpErrors=0`, `badgeGap=15px >= 14px`, all 4 highway subcategory buttons + `S25`/`S31`/`S39`/`S40` toggles & EN zero-CJK live-verified |
| **5 × `4×2` Contact Sheets + 5 Highway/Index Close-Ups** | **All Inspected** | 80 (`mid`+`end`) frames + 5 dedicated `1440×900` close-ups (`renders/highway_qa/01..05`) visually verified spotless |

---

## 2. Key Upgrades Delivered (`REG-036` – `REG-038`)

1. **List Overlap, Stage Title Clipping & HUD Ruler Right-Edge Guard (`REG-036`)**:
   - Added `min-w-0 flex-1 break-words leading-[1.45]` and `pr-2` safe gutters to `ScenarioIndex.tsx` rows & `CommandPalette.tsx` items, eliminating `S14`/`S15` row overlap across all 4 viewports.
   - Raised `.font-display` line-height from `1.08` to `1.22` (`index.css`) and added `scroll-mt-16` + `leading-[1.28]` on `#stage` header (`SimulationStage.tsx`), eliminating `S20` CJK title clipping.
   - Upgraded `SafeAreaHudOverlay.tsx` with conservative CJK width estimation, `safeRight = max(safeInset, 28)`, per-label `maxWidth: size.w - item.x - safeInset`, and `document.fonts.ready` re-measurement — eliminating right-edge clipping of `3.65 m 國道主線車道` and all other HUD rulers.
2. **Highway Deduplication & Taiwan News-Inspired Scenarios (`REG-037`)**:
   - **`S14` (`ramp_metering_workzone_merge`)**: Upgraded to Taiwan work-zone ramp reconfiguration & ramp-metering merge with channelizing cones, compact off-road red→green `匝道儀控燈` pole, `3.00 m` rightmost outer shoulder, and off-road gantry.
   - **`S15` (`fengshan_exit_queue_spillback`)**: Replaced redundant merge with Fengshan / Prov. 88 style exit queue spillback (`Q_EXIT_1..4` slow queue spilling onto mainline outer lane, early left lane change, anti-cut-in, `3.00 m` rightmost outer shoulder, off-road gantry).
   - **`S20` (`freeway_stop_and_go_jam`)**: Retained 3-lane stop-and-go congestion with `3.00 m` rightmost shoulder & upgraded asynchronous wave braking across all 3 lanes.
   - **`S34` (`freeway_crash_closure_diversion`)**: Upgraded to 3-lane National Freeway 3 outer-lane crash closure with 2 angled hazard-flashing crashed vehicles, rear crash-attenuator arrow truck, diagonal taper cones, `3.00 m` rightmost outer shoulder, and forced upstream left diversion.
   - Verified `highway_shoulder_is_on_right = True` and `gantry_post_min_clearance_m = 1.21 m (>= 0.80 m)` across ALL 5 freeway/expressway scenarios (`S07`, `S14`, `S15`, `S20`, `S34`).
3. **4 Dynamic Highway Sub-Categories & Staggered Wave Rhythm (`REG-038`)**:
   - Added bilingual `highway_subcategory` contract & live filter bar (`出口排隊回堵` / `事故封道變道` / `走走停停波浪` / `匝道儀控匯流`, EN: `Exit Queue Spillback` / `Crash Lane Closure` / `Stop-and-Go Waves` / `Ramp Metering Merge`) across `ScenarioIndex.tsx`, `CommandPalette.tsx`, and `SimulationStage.tsx`.
   - Added per-lane phase-staggered acceleration/deceleration shockwaves and cascading brake-light (`brake=True`) modulation across `S14`, `S15`, `S20`, and `S34`, eliminating rigid uniform highway convoys.

---

## 3. Visual Verification Evidence
- **5 × `4×2` Contact Sheets** (`reports/contact_sheets/sheet_01_S01_S08.jpg` .. `sheet_05_S33_S40.jpg`): All 40/40 (`mid`+`end`) visually verified PASS.
- **5 Dedicated Hi-Res Close-Ups** (`renders/highway_qa/`, gitignored):
  1. `01_index_list_and_subcats.png`: Zero list overlap on `S14`/`S15`/`S20`/`S34` + crisp 4 highway subcategory filter bar.
  2. `02_s14_ramp_metering.png`: Work-zone cones, off-road green ramp-metering pole, `3.00 m` right shoulder, off-road gantry.
  3. `03_s15_fengshan_exit_queue.png`: Fengshan / Prov. 88 exit queue spillback, early left lane change, `3.00 m` right shoulder.
  4. `04_s20_header_ruler_waves.png`: Unclipped `S20` title, unclipped HUD rulers (`3.65 m 國道主線車道`, `3.00 m 外側路肩`), staggered brake waves.
  5. `05_s34_crash_closure.png`: Freeway outer-lane crash closure, arrow truck, taper cones, `3.00 m` right shoulder, forced diversion.

---

## 4. Honest Clearance Note (Tight-Corridor Speed-Gated Exceptions)
All 35 general scenarios satisfy `min_veh_veh >= 0.65m` (actual `0.690m`) and `min_veh_vru >= 1.00m` (actual `1.021m`). Five physically constrained corridors (`S05`, `S06`, `S09`, `S31`, `S36`) operate under speed-gated tight-corridor clearance bounds (`<= 1.80 m/s`, floor `0.45m` VV / `0.65m` VR; measured minimums `0.500m` VV and `0.681m` VR, zero overlaps).
