# Current 40-Scenario Final Audit Report (`docs/CURRENT_40_AUDIT.md`)

> **Audit Scope**: Bounded Closed-Loop QA Repair Campaign (**2 of max 3 rounds executed**) on branch `feat/polish-sprint-1-4` (with `main` completely untouched at `8e001f7`). Executed per `AGENTS.md`, `tw-qa-autoloop`, `docs/TW_ROAD_ENGINEERING_SPEC.md`, and `docs/QA_REGRESSION_LEDGER.md` (`REG-001`–`REG-028`).

---

## 1. Executive Summary (Baseline → Round 1 → Round 2)

| Gate / Pipeline Stage | Baseline (`1d1dd2d`) | Round 1 (`8e72fa6`) | Round 2 (Final) | Key Measured Evidence |
| --- | :---: | :---: | :---: | --- |
| **Physics & Road Hard Gate** (`scripts/verify_all_40.py`) | `40/40 PASS` | `40/40 PASS` | **`40/40 PASS`** | `overlap=0`, `off_road=0`, `occlusion_err=0`, `clearance_err=0`, `unique_fingerprints=40/40`, `unique_blueprints=40/40`, `en_cjk=0` |
| **Regression Ledger** (`REG-001` – `REG-028`) | `14 PASS / 5 WARN / 7 FAIL` (`REG-001..026`) | `26 PASS / 0 WARN / 0 FAIL` (`REG-001..026`) | **`28 PASS / 0 WARN / 0 FAIL`** (`REG-001..028`) | Self-learned **`REG-027`** (seamless S35 curved retaining walls) & **`REG-028`** (`--only` report isolation) added + programmatically gated |
| **Frontend TypeScript & Build** (`tsc` + `vite build`) | PASS | PASS | **PASS** | `0` TypeScript errors, production bundle built cleanly in `3.26s` |
| **Playwright 4-Viewport DOM Zero-Clip** | `4/4 PASS` | `4/4 PASS` | **`4/4 PASS`** | `1280×720`, `1366×768`, `1440×900`, `390×844` all `scrollWidth === innerWidth`, `offenders = 0` |
| **Playwright 40-Scenario Autoloop** (`--strict`) | `39/40` · `1 Global FAIL` (`badgeGap=7px`) | `40/40 PASS` (`0 fail / 0 warn`) | **`40/40 PASS`** (`0 fail / 0 warn`) | `consoleErrors=0`, `pageErrors=0`, `httpErrors=0`, `badgeGap=15px >= 14px`, `FSD clearance=50.1px`, `EN CJK=0`, `speed delta=0.00`, `S31` & `S40` toggles verified |
| **5 × `4×2` Contact Sheets + Hi-Res Close-Ups** | 5 sheets inspected | 5 sheets + 5 hi-res (`S07,S13,S31,S35,S40`) | **5 sheets + `S35` hi-res verified** | Zero visual defects remaining across all 80 (`mid`+`end`) frames |

---

## 2. Closed-Loop Repair Summary

### Round 1 (`8e72fa6` — Batch A + B + C Remediation)
- **Batch A (40-Scenario Deduplication, Taiwan Incidents & Metric SSoT)**:
  - Consolidated early/night wet market into toggleable **`S31`** (`peak_wet_market_420` + `market_periods: ["morning", "night"]`), repurposed **`S34`** into **`mobile_workzone_arrow_truck`** (3-lane mobile crash-attenuator work truck + dynamic left lane-drop bypass), and deduplicated **`S28`** into **`arcade_counterflow_curb_28`** → **`40/40` unique blueprints** (zero duplicates) while maintaining `scenarios_index.json` at `79,290 B` (`77.43 KB < 80 KB`).
  - Separated **`S07`** into a pure `58m` thick-wall cutaway tunnel portal (`2 × 3.65m` mainline + outside shoulder beginning cleanly after tunnel mouth `x >= -9.5m`, zero ramp/gore merge).
  - Aligned signal metadata vs titles: **`S09`** converted to pure unsignalized narrow 4-way alley (`flashing_yellow_red` removed); **`S29`** title aligned with flashing signal behavior.
  - Fixed **`S12`** curb shelter offset (`(-24.5, -10.2)`) & `clear_width_m = 13.0`; fixed **`S13`** roundabout approach for smooth tangential CCW merge (`radial_inward <= 0.55`); enforced **`S33`** car/scooter separation (`cars-only`, `car_scooter_separated: true`); set **`S39`** to crisp daytime `noon_harsh / clear_dry`.
  - Added Shapely-verified **`S40`** `opponent_modes.non_yielding` reverse-yield breakout trajectory (`reverse=true` retreat out west mouth on uniform `3.05m` farm road).
  - Emitted unified **`road_width_spec`** SSoT (`40/40`), explicit mixed-lane **`lane_arrows`** (`40/40`), and corrected `left = up × forward` turn signal polarity.
- **Batch B (3D Structures, Markings & Weather FX)**:
  - Clamped `WeatherClimateRig.tsx` rain opacity `<= 0.23`, ripple opacity `<= 0.17`, dry `windy_gust` zero-rain, and `VehicleModels.tsx` headlight cone `<= 0.13` with flush shell-mounted turn signals.
  - Decoupled daytime (`noon_harsh`, `dawn_low_sun`, `dusk_rush`) 3D ambient/sky brightness from Dark UI theme.
  - Upgraded **`S33`** outer-wall convex mirrors, **`S07`** pure cutaway `<LongTunnelStructure />`, and **`S35`** solid retaining walls, overhead ceiling beams with mounted fluorescent light tubes, and wall-flushed entry gate portal.
- **Batch C (UI & Controls)**:
  - Raised `sim-complete-badge` gap from `7px` (`mb-2`) to **`15px`** (`mb-4 >= 14px`).
  - Wired **`S31`** `[ 清晨早市 | 黃昏夜市 ]` live climate switch, **`S40`** `[ 對方配合 | 對方拒讓 ]` live trajectory switch, and unified `road_width_spec` HUD readout.

### Round 2 (Self-Learned Visual & Tooling Catch — `REG-027` & `REG-028`)
- **Hi-Res Visual Catch (`S35_mid.png` → `REG-027`)**:
  - Discrete straight `boxGeometry` wall segments along the curved S-ramp in `UndergroundGarageStructure` opened slight vertical slits on outer curve bends.
  - **Root-Cause Fix**: Replaced discrete segments in `web/src/scene/TaiwanStructuresRig.tsx` with `buildCurvedRetainingWallGeometry(...)`, extruding continuous seamless curved concrete retaining walls and continuous curved yellow-black safety dado strips (`BufferGeometry`) along averaged vertex normals, with wall-flushed portal gate anchoring.
- **Tooling Hygiene Catch (`REG-028`)**:
  - Running `qa_all_40_autoloop.mjs --only=SXX --hires` previously overwrote `reports/qa_all_40_dom.json` with a partial subset report.
  - **Root-Cause Fix**: Split targeted `--only` runs to emit `reports/qa_targeted_dom.json` (gitignored) so `reports/qa_all_40_dom.json` always preserves the authoritative 40-scenario full sweep.
- **Permanent Encoding**: Appended `REG-027` and `REG-028` to [`docs/QA_REGRESSION_LEDGER.md`](./QA_REGRESSION_LEDGER.md) and added programmatic assertions to `scripts/verify_all_40.py`.

---

## 3. Regression Ledger Final Status (`REG-001` – `REG-028`: `28/28 PASS`)

| ID | Status | Verified Measurement / Invariant |
| --- | :---: | --- |
| `REG-001` | **PASS** | `ego_sedan.glb` origin/min_y valid, 0 `KHR_materials_transmission`, 0 `material.clone()` in `useFrame`, Model Y `4.79×1.92×1.62m` anchored. |
| `REG-002` | **PASS** | `turn` signal coverage `40/40`, right-hand `left = up × forward` polarity, shell-mounted turn lamps. |
| `REG-003` | **PASS** | Standard junction 4-corner turn boxes (`S01=4`, NW/SE horizontal, NE/SW vertical, `>= 1.5x` aspect ratio). |
| `REG-004` | **PASS** | Stop-line → `2.80m` scooter stop box → uniform white crosswalk (`S01=4` boxes). |
| `REG-005` | **PASS** | `marking_overlaps_lane_divider_count = 0` across all 40 scenarios. |
| `REG-006` | **PASS** | Explicit `lane_arrows` validated `40/40` (compound arrows or `none` on mixed lanes). |
| `REG-007` | **PASS** | Unified `road_width_spec` SSoT present across `40/40` scenarios and bound to 3D rulers + inspector rail. |
| `REG-008` | **PASS** | `crosswalk_center_island_count = 0`, `static_island_collision_count = 0` (including ambulance). |
| `REG-009` | **PASS** | `building_blocking_road_exit_count = 0`, `ROAD_END_EXCLUSION_LEN_M >= 25.0m`, `S12` unobstructed curb. |
| `REG-010` | **PASS** | `symmetrical_four_leg_parked_car_count = 0`, junction leg reach `>= 15m`. |
| `REG-011` | **PASS** | 3–5 aspect horizontal cantilever signal & `+Y` visor rig verified in `TaiwanSignalsRig.tsx`. |
| `REG-012` | **PASS** | `signalCount = 0` on all forbidden scenes (`S02, S07, S09, S14, S15, S20, S33, S35, S39, S40`); titles aligned with signals. |
| `REG-013` | **PASS** | `S02` Liling Bridge: 2 car lanes + 1 outer white-line scooter lane, zero physical scooter barrier, zero left pullout, `sig=0`. |
| `REG-014` | **PASS** | `S07` pure `58m` cutaway tunnel (`short_fake_tunnel_count=0`, zero ramp/gore); highway merges right-side with white chevron gore. |
| `REG-015` | **PASS** | `S13` single roundabout (`double_roundabout_count=0`) with smooth tangential CCW entry. |
| `REG-016` | **PASS** | `S33` true 3D helical ramp (`dz=3.69m >= 3.20m`), cars-only separation, outer-wall convex mirrors, `sig=0`. |
| `REG-017` | **PASS** | `S35` solid retaining walls, overhead ceiling beams with mounted fluorescent tubes, wall-flushed entry gate, `sig=0`. |
| `REG-018` | **PASS** | `S40` uniform `3.05m` farm road, no passing bay, tree setback `>= 0.6m`, `FogExp2` (`fogVeilCount=0`), `opponent_modes.non_yielding` verified live. |
| `REG-019` | **PASS** | `unfinished_mid_road_ego_count=0`, `despawn_before_road_end_count=0`, `truncated_mid_conflict_count=0`, replay resets verified. |
| `REG-020` | **PASS** | `rainOpacity <= 0.23`, ripple opacity `<= 0.17`, headlight cone `<= 0.13`. |
| `REG-021` | **PASS** | Daytime (`noon_harsh`/`dawn_low_sun`/`dusk_rush`) 3D scene brightness decoupled from Dark UI; `clear_dry` / dry `windy_gust` zero rain. |
| `REG-022` | **PASS** | 4 viewports + 40 scenarios `0` horizontal overflow offenders; completion pill gap `15px >= 14px`. |
| `REG-023` | **PASS** | Hover default-off (`true`), edge-flip inside canvas (`right=1059 <= 1087`), FSD rear bumper clearance `50.1px >= 20px`, Light asphalt `#C2C8D2`. |
| `REG-024` | **PASS** | `EN` mode CJK `0` violations across `1,569` fields + live DOM; EGO speed hover vs rail `0.00 m/s (0.0 km/h)` (`delta=0.00`). |
| `REG-025` | **PASS** | `40/40` unique blueprints (`S31` morning/night market consolidated, `S28`/`S34` deduplicated). |
| `REG-026` | **PASS** | All 6 emergency/incident classes covered (`6/6`) with zero collisions. |
| `REG-027` | **PASS** | *(Self-Learned)* `S35` continuous seamless curved concrete retaining walls & dado (`buildCurvedRetainingWallGeometry`) — verified via `1600×900` close-up. |
| `REG-028` | **PASS** | *(Self-Learned)* `qa_all_40_autoloop.mjs --only` writes `reports/qa_targeted_dom.json` without clobbering `reports/qa_all_40_dom.json`. |

---

## 4. Visual Audit of All 5 × `4×2` Contact Sheets + Hi-Res Close-Up

All 5 regenerated Round 2 contact sheets (stored locally under `reports/contact_sheets/`, gitignored binary outputs) and the `1600×900` `S35` close-ups (`renders/autoloop_40/hires/S35_mid.png` & `S35_end.png`) were visually inspected cell-by-cell:

1. `reports/contact_sheets/sheet_01_S01_S08.jpg` (`S01`–`S08`): **8/8 PASS** — `S01` crisp daytime 4-corner turn boxes & stop boxes; `S02` Liling Bridge clean 2+1 white-line scooter lane; `S07` pure thick-wall cutaway tunnel with zero ramp/gore merge; fine rain & soft cones on `S05`/`S06`.
2. `reports/contact_sheets/sheet_02_S09_S16.jpg` (`S09`–`S16`): **8/8 PASS** — `S09` bright daytime pure unsignalized alley (`sig=0`); `S12` clean unobstructed curb; `S13` smooth tangential CCW roundabout; `S14`/`S15` right-side merges with white chevron gores (`sig=0`).
3. `reports/contact_sheets/sheet_03_S17_S24.jpg` (`S17`–`S24`): **8/8 PASS** — clean drive-to-exit across all 8 cells; bright daytime `S20` freeway jam (`sig=0`); crisp `S23` wide school boulevard green crosswalk & refuge island.
4. `reports/contact_sheets/sheet_04_S25_S32.jpg` (`S25`–`S32`): **8/8 PASS** — `S25` crash bypass, `S28` deduplicated arcade counterflow curb, `S30` emergency ambulance yield, `S31` consolidated market with `[ 清晨早市 | 黃昏夜市 ]` toggle, `S32` barricade drop-off (`parked_complete`).
5. `reports/contact_sheets/sheet_05_S33_S40.jpg` (`S33`–`S40`): **8/8 PASS** — `S33` 3D helical car-only ramp with outer-wall mirrors; `S34` mobile arrow-truck workzone; `S35` seamless curved concrete retaining walls + ceiling beams/lights + flush gate (`S35_mid.png`/`S35_end.png` verified zero slits); `S39` crisp noon dry surface parking (`parked_complete`); `S40` uniform `3.05m` farm road with `[ 對方配合 | 對方拒讓 ]` toggle.

---

## 5. Honest Clearance Note (Tight-Corridor Speed-Gated Exceptions)
All 35 general scenarios satisfy `min_veh_veh >= 0.65m` (actual `0.690m`) and `min_veh_vru >= 1.00m` (actual `1.021m`). Five physically constrained corridors (`S05`, `S06`, `S09`, `S31`, `S36`) operate under speed-gated tight-corridor clearance bounds (`<= 1.80 m/s`, floor `0.45m` VV / `0.65m` VR; measured minimums `0.500m` VV and `0.681m` VR, zero overlaps).
