# Current 40-Scenario Baseline Audit (`docs/CURRENT_40_AUDIT.md`)

> **Audit Scope**: Read-only baseline health check executed on branch `feat/polish-sprint-1-4` (base commit `6b35ab9`) immediately after establishing the closed-loop QA governance (`AGENTS.md`, `docs/QA_REGRESSION_LEDGER.md`, `D:\Antigravity skills\tw-qa-autoloop\SKILL.md`) and verification pipeline (`scripts/verify_all_40.py`, `web/scripts/qa_all_40_autoloop.mjs`, `scripts/make_contact_sheets.py`). **No 3D scene, physics trajectory, or frontend UI files were modified during this baseline audit.**

---

## 1. Executive Summary

| Gate / Pipeline Stage | Result | Key Measured Evidence |
| --- | --- | --- |
| **Physics & Road Hard Gate** (`scripts/verify_all_40.py`) | **40/40 PASS** | `overlap_count=0`, `off_road=0`, `occlusion_err=0`, `clearance_err=0`, `unique_fingerprints=40/40`, `en_cjk=0` |
| **Regression Ledger (`REG-001` – `REG-026`)** | **14 PASS / 5 WARN / 7 FAIL** | Written honestly to [`reports/verify_all_40.json`](../reports/verify_all_40.json) (zero faked fields) |
| **Playwright 4-Viewport DOM Zero-Clip** (`qa_all_40_autoloop.mjs`) | **4/4 PASS** | `1280×720`, `1366×768`, `1440×900`, `390×844` all `scrollWidth === innerWidth`, `offenders = 0` |
| **Playwright 40-Scenario Sweep & Interactions** | **39/40 Checks PASS · 1 Global FAIL** | `consoleErrors=0`, `pageErrors=0`, `httpErrors=0`, `EN CJK=0`, `FSD clearance=50.1px`, `speed delta=0.00`, `signalCount=0` on all 9 forbidden scenes; **FAIL**: completion pill gap `7px < 14px` (`REG-022`) |
| **5 × `4×2` Contact Sheets** (`make_contact_sheets.py`) | **5/5 Generated & Visually Audited** | `reports/contact_sheets/sheet_01_S01_S08.jpg` .. `sheet_05_S33_S40.jpg` (all 80 `mid`+`end` frames inspected) |

---

## 2. Regression Ledger Baseline (`REG-001` – `REG-026`)

| ID | Status | Summary / Measured Evidence |
| --- | :---: | --- |
| `REG-001` | **PASS** | `ego_sedan.glb` origin/min_y valid, 0 GLBs use `KHR_materials_transmission`, 0 `material.clone()` inside `useFrame`, Model Y `4.79×1.92×1.62m` anchored. |
| `REG-002` | **PASS** | `turn` signal field present in `40/40` trajectories; shell-mount check passed. |
| `REG-003` | **PASS** | Standard junction 4-corner `two_stage_turn_box` alignment & `>= 1.5x` wide-front aspect ratio valid (`S01=4`). |
| `REG-004` | **PASS** | Stop-line → `2.80m` scooter stop box → crosswalk order valid (`S01=4` boxes). |
| `REG-005` | **PASS** | `marking_overlaps_lane_divider_count = 0` across all 40 scenarios. |
| `REG-006` | **WARN** | Explicit `lane_arrows` contract field not yet populated in `road_geometries.json` (`0/40`). |
| `REG-007` | **FAIL** | Unified `road_width_spec` SSoT field missing in `40/40` scenarios (currently split across `road_spec`, `road_blueprint`, and `metadata`). |
| `REG-008` | **PASS** | `crosswalk_center_island_count = 0`, `static_island_collision_count = 0`. |
| `REG-009` | **PASS** | `building_blocking_road_exit_count = 0`, `ROAD_END_EXCLUSION_LEN_M >= 25.0m` enforced. |
| `REG-010` | **PASS** | `symmetrical_four_leg_parked_car_count = 0`; standard junction legs `>= 15m`. |
| `REG-011` | **PASS** | 3–5 aspect horizontal cantilever signal rig present in `TaiwanSignalsRig.tsx`. |
| `REG-012` | **WARN** | Live 3D scene `signalCount = 0` on all 9 forbidden scenarios (`S02, S07, S14, S15, S20, S33, S35, S39, S40`); however `S09` and `S29` titles say `無號誌` while still declaring `flashing_yellow_red` in metadata. |
| `REG-013` | **PASS** | `S02` Liling Bridge renders 2 car lanes + 1 outer white-line scooter lane, zero physical scooter barrier, zero signals (`sig=0`). |
| `REG-014` | **FAIL** | `S07` still mixes `L_RAMP_MERGE` (`accel_ramp`) immediately outside the tunnel portal instead of being a pure cutaway tunnel separated from highway ramp merge. (`short_fake_tunnel_count=0`, `highway_onramp_is_on_driver_right=True`, `highway_gore_is_white=True`.) |
| `REG-015` | **FAIL** | `S13` single roundabout (`double_roundabout_count=0`), but EGO entry shows `radial_inward = 0.94 > 0.72` (steep non-tangent T-bone entry posture). |
| `REG-016` | **WARN** | `S33` true 3D helical ramp (`dz = 4.17m >= 3.20m`, `sig=0`), but scooters appear without explicit car/scooter lane separation. |
| `REG-017` | **FAIL** | **Caught via `sheet_05` visual audit + tightened check**: `S35` `UndergroundGarage` lacks solid side retaining walls, overhead ceiling beams with mounted fluorescent tubes, and wall-flushed enclosed entry gate frame. |
| `REG-018` | **FAIL** | `S40` road width strictly uniform `3.04m <= 3.25m`, `s40_has_passing_bay_bulge=False`, `fogVeilCount=0`, `hasFogExp2=True`, trees `>= 0.6m` off curb; **missing** `opponent_mode: "non_yielding"` reverse-yield branch. |
| `REG-019` | **PASS** | `unfinished_mid_road_ego_count=0`, `despawn_before_road_end_count=0`, `truncated_mid_conflict_count=0`; `S01`/`S35`/`S39` replay reset verified `PASS`. |
| `REG-020` | **FAIL** | `WeatherClimateRig.tsx` `rainOpacity` `[0.34..0.58] > 0.24`, ripple opacity `[0.22..0.34] > 0.18`, and `VehicleModels.tsx` `baseBeamOpacity` `[0.24, 0.50] > 0.14` (confirmed visually on `S02`, `S05`, `S06`, `S14`, `S15`, `S24`, `S28`, `S36`). |
| `REG-021` | **WARN** | `clear_dry` has `rain_intensity = 0`, **but** Dark UI still renders daytime `noon_harsh` / `dawn_low_sun` scenes (`S01`, `S04`, `S09`, `S20`, `S39`) against dark `#0B0A10` sky/ground lighting, and `S39` (`noon_harsh / windy_gust`) shows visible rain streaks (`rain_intensity=0.14`). |
| `REG-022` | **FAIL** | 4-viewport & 40-scenario horizontal overflow `0` offenders, **but** completion status pill (`sim-complete-badge`) uses `mb-2`, measuring **`7px` < required `>= 14px`** above the playback dock across all 40 scenarios. |
| `REG-023` | **PASS** | Hover tooltip default-off (`true`), edge-flip inside canvas (`right=1059 <= 1087`), FSD rear bumper clearance **`50.1px`** (`>= 20px`), Light asphalt `#C2C8D2`. |
| `REG-024` | **PASS** | `EN` mode CJK count `0`, `S01` hover vs rail EGO speed `0.00 m/s (0.0 km/h)` (`delta=0.00`), `consoleErrors=0`, `pageErrors=0`, `httpErrors=0`. |
| `REG-025` | **WARN** | `S21` & `S28` share duplicate blueprint `scooter_waiting_box_junction`, and market corridors occupy 3 separate slots (`S31`, `S32`, `S34`) rather than consolidating early/night market via time-of-day parameters. |
| `REG-026` | **PASS** | All 6 emergency/incident classes present (`S25` crash bypass, `S24` workzone, `S23`/`S27` dooring, `S30` ambulance yield, `S17` rail crossing, `S15`/`S24`/`S26` off-tracking) with zero collisions. |

---

## 3. Visual Audit of 5 × `4×2` Contact Sheets

All 5 generated contact sheets (located locally under `reports/contact_sheets/`, gitignored binary outputs) were inspected cell-by-cell (`mid` top, `end` bottom):

1. **`reports/contact_sheets/sheet_01_S01_S08.jpg`** (`S01`–`S08`):
   - `S01`: Crisp 4-way markings, 4 turn boxes, 4 stop boxes, clean exit; daytime `noon_harsh` too dark under Dark UI (`REG-021`).
   - `S02`: Clean Liling Bridge (`sig=0`, white-line scooter lane), rain streaks too bright/dense (`REG-020`).
   - `S03`, `S04`, `S08`: Smooth drive-out; `S04` dawn lighting dim under Dark UI (`REG-021`).
   - `S05`, `S06`: Headlight cones overly bright (`REG-020`), `S06` heavy rain streaks dense (`REG-020`).
   - `S07`: Cutaway tunnel portal visible, **confirmed `L_RAMP_MERGE` ramp attached right outside tunnel mouth** (`REG-014`).
2. **`reports/contact_sheets/sheet_02_S09_S16.jpg`** (`S09`–`S16`):
   - `S09`–`S12`: Clean geometry & drive-out; `S09` title/flashing-signal mismatch (`REG-012 WARN`), `S09`/`S12` noon dimness (`REG-021`).
   - `S13`: Single roundabout visually clean, physics audit flags non-tangent entry (`REG-015`).
   - `S14`, `S15`: Right-side merge + white chevron gore + green gantry clean (`sig=0`), rain streaks bright (`REG-020`).
   - `S16`: Dense fog & clean drive-out (`sig=0`).
3. **`reports/contact_sheets/sheet_03_S17_S24.jpg`** (`S17`–`S24`):
   - `S17`–`S24`: All 8 clear cleanly at `end` frame (`sig=0` on `S17, S18, S20, S24`). `S20` noon lighting dim (`REG-021`); `S21` duplicates blueprint of `S28` (`REG-025`); `S24` night headlight cone bright (`REG-020`).
4. **`reports/contact_sheets/sheet_04_S25_S32.jpg`** (`S25`–`S32`):
   - `S25`–`S32`: Crash bypass, bus pocket, double-parking, ambulance yield, peak wet market, and barricade night-market drop-off (`parked_complete`) all visually intact; `S28` heavy rain streaks dense (`REG-020`); `S29` title vs flashing signal (`REG-012 WARN`).
5. **`reports/contact_sheets/sheet_05_S33_S40.jpg`** (`S33`–`S40`):
   - `S33`: True 3D helical ramp (`dz=4.17m`, `sig=0`) renders clearly.
   - `S35`: **Visual catch (`REG-017`)** — underground ramp lacks solid retaining sidewalls, ceiling beams/fluorescent tubes, and wall-flushed enclosed entry portal.
   - `S39`: Surface parking bays & `parked_complete` clean (`sig=0`), but `windy_gust` shows rain streaks under `noon_harsh` (`REG-021`).
   - `S40`: Uniform `3.05m` farm road, clean `FogExp2` (`fogVeilCount=0`), trees clear of curb, `sig=0`; needs `opponent_mode: "non_yielding"` branch (`REG-018`).

---

## 4. Recommended Next Repair Queue (For Subsequent Fix Sprint)

1. **P0 — Hard `FAIL` Remediation (`7` items)**:
   - `REG-007`: Populate unified `road_width_spec` SSoT across all 40 scenarios and bind 3D rulers + inspector rail to it.
   - `REG-014`: Remove `L_RAMP_MERGE` from `S07` so `S07` is a pure thick-wall cutaway tunnel portal.
   - `REG-015`: Smooth `S13` roundabout entry path so EGO decelerates before yield line and merges tangentially CCW (`radial_inward <= 0.72`).
   - `REG-017`: Upgrade `S35` `UndergroundGarage` with solid retaining sidewalls, overhead ceiling beams + mounted fluorescent tubes, and wall-flushed enclosed gate portal.
   - `REG-018`: Add `opponent_mode: "non_yielding"` reverse-yield breakout branch to `S40`.
   - `REG-020`: Clamp `rainOpacity <= 0.24`, ripple opacity `<= 0.18`, and `baseBeamOpacity <= 0.14`.
   - `REG-022`: Increase `sim-complete-badge` bottom margin from `mb-2` (`8px`) to `mb-4` (`16px >= 14px`).
2. **P1 — `WARN` Hardening (`5` items)**:
   - `REG-006`: Emit explicit `lane_arrows` contract (compound arrows or `none` on mixed lanes).
   - `REG-012`: Align `S09` / `S29` titles and `flashing_yellow_red` signal metadata.
   - `REG-016`: Clarify `S33` spiral parking car/scooter separation.
   - `REG-021`: Decouple daytime (`noon_harsh` / `dawn_low_sun` / `dusk_rush`) 3D ambient/sky brightness from Dark UI theme and remove rain streaks from sunny `S39`.
   - `REG-025`: Deduplicate `S21`/`S28` and consolidate morning/night market slots via time-of-day parameters to free slots for additional high-frequency incident stress tests.
