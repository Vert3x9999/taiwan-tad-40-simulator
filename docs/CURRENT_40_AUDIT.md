# Current 40-Scenario Final Audit Report (`docs/CURRENT_40_AUDIT.md`)

> **Audit Scope**: Closed-Loop 7-Item Real-Screenshot Remediation, Interactive Tier Upgrades & Append-Only Self-Learning QA Campaign (**1 bounded visual repair iteration executed after initial sweep**) on branch `feat/polish-sprint-1-4` (with `main` completely untouched at `8e001f7`). Executed per `AGENTS.md`, `tw-qa-autoloop`, `docs/TW_ROAD_ENGINEERING_SPEC.md`, and `docs/QA_REGRESSION_LEDGER.md` (`REG-001`–`REG-035`).

---

## 1. Executive Summary (Baseline → Previous Campaign → Current Final)

| Gate / Pipeline Stage | Baseline (`1d1dd2d`) | Previous Audit (`4baf0a8`) | Current Final (`REG-001..035`) | Key Measured Evidence |
| --- | :---: | :---: | :---: | --- |
| **Physics & Road Hard Gate** (`scripts/verify_all_40.py --strict-ledger`) | `40/40 PASS` | `40/40 PASS` | **`40/40 PASS`** | `overlap=0`, `off_road=0`, `occlusion_err=0`, `clearance_err=0`, `unique_fingerprints=40/40`, `unique_blueprints=40/40`, `en_cjk=0` (`1,649` fields), `S16 slope max_err=0.0048m`, `gantry clearance=1.21m`, `S39` & `S25` all variants zero-collision |
| **Regression Ledger** (`REG-001` – `REG-035`) | `14 PASS / 5 WARN / 7 FAIL` (`REG-001..026`) | `28 PASS / 0 WARN / 0 FAIL` (`REG-001..028`) | **`35 PASS / 0 WARN / 0 FAIL`** (`REG-001..035`) | Append-only **`REG-029`–`REG-035`** added & programmatically gated (zero overwrites to `REG-001`–`REG-028`) |
| **Frontend TypeScript & Build** (`tsc --noEmit` + `vite build`) | PASS | PASS | **PASS** | `0` TypeScript errors, production bundle built cleanly in `703ms` |
| **Playwright 4-Viewport DOM Zero-Clip** | `4/4 PASS` | `4/4 PASS` | **`4/4 PASS`** | `1280×720`, `1366×768`, `1440×900`, `390×844` all `scrollWidth === innerWidth`, `offenders = 0` |
| **Playwright 40-Scenario Autoloop** (`--strict`) | `39/40` · `1 Global FAIL` | `40/40 PASS` (`0 fail / 0 warn`) | **`40/40 PASS`** (`0 fail / 0 warn`) | `consoleErrors=0`, `pageErrors=0`, `httpErrors=0`, `badgeGap=15px >= 14px`, `EN CJK=0` (incl. `S25` & `S39` toggles), `S25`/`S31`/`S39`/`S40` toggles live-verified |
| **5 × `4×2` Contact Sheets + 7 Hi-Res Close-Ups** | 5 sheets | 5 sheets + `S35` hi-res | **5 sheets + 7 hi-res (`01..07`) verified** | All 80 (`mid`+`end`) frames + 7 target shots visually confirmed clean |

---

## 2. Summary of 7-Item Remediation & Bounded Repair Iteration

### Core 7-Item Engineering & Interactive Landing
1. **Symmetric Lane Widths & Crosswalk/Yellow-Box Clipping (`REG-029`, `S26` & arterials)**:
   - Rebuilt `S26` (`bus_stop_curb_pocket`) as a strictly symmetric 4-lane arterial (`4 × 3.25m`, `center = 0`, synced to `road_width_spec`).
   - Upgraded `tw_road_standard.build_marking_exclusion_polygons()` (`pad = 0.15m`) to exclude both crosswalks and `yellow_box_junction`, and filtered redundant white `CrosswalkMesh` underneath `green_crosswalk_refuge` in `RoadSurfaceMesh.tsx` (zero seam/double-draw).
2. **Eliminate Long White Line/Arrows Piercing Stop Box / Crosswalk / Turn Box + Wet-Curb Noise (`REG-030`, `S19`/`S28`)**:
   - Added `clip_tw_markings_against_exclusions()` clipping `slow_vehicle_lane` & `reversible_lane` cleanly outside all stop boxes, crosswalks, turn boxes, and yellow boxes; filtered floor arrows strictly `>= 2.0m` clear in `TaiwanMarkingsLayer.tsx`.
   - Damped heavy-rain `asphaltNormalScale` (`<= 0.04`) and `RoadNoiseLayer.tsx` wet ghost reflection roughness/opacity, and skipped duplicate drain grates where `visual_noise` already places one.
3. **8.0% Hillside Slope Continuous Grounding (`REG-031`, `S16`)**:
   - Extended `S16` slope bounds (`x in [-34, +34]`) with single-truth elevation `tw_hillside_z` / `getRoadElevationPhys(x, y, roadGeometry)`.
   - Applied slope elevation across `RoadSurfaceMesh.tsx`, `TaiwanMarkingsLayer.tsx`, `VehicleModels.tsx` (with true slope pitch + cross-slope roll + tire Contact AO), `VruModels.tsx` (`PED_HILL`), `StreetPropsInstanced.tsx`, `BuildingMassing.tsx`, `PathRibbon.tsx`, `OcclusionLayer.tsx`, and `OverlayLayers.tsx` (`max_err = 0.0048m < 0.05m`).
4. **Surface Parking Lot (`S39`) Dual Density Toggle & Sidebar Zero-Clip (`REG-034`)**:
   - Built Shapely-verified `density_modes.low` (`6/24 = 25%` occupied bays) and `density_modes.high` (`18/24 = 75%` occupied bays + aisle vehicle + extra pedestrian) with right-sidebar segmented toggle `[ 車很少（離峰） ] / [ 車很多（尖峰） ]` (`EN: [ Low Density ] / [ High Density ]`).
   - Widened inspector rail (`288px` / `328px` + `px-3 pr-4` safe gutter + `min-w-0 max-w-full break-words`) eliminating all right-edge text clipping across all 40 scenarios & 4 viewports.
5. **Spiral Parking (`S33`) Upright Convex Mirrors (`REG-032`)**:
   - Fixed convex mirror orientation from flat sky-facing (`+Y`) to upright wall-mounted (`convex-mirror-upright-head`, `-Math.PI/2 - 10°` downward tilt toward oncoming curve traffic) at `z + 1.72m` with galvanized wall brackets.
6. **Road Crash Incident (`S25`) 3-Level Severity Toggle (`REG-035`)**:
   - Built Shapely-verified `minor` (`輕微（擦撞／故障）`), `moderate` (`中度（雙車佔道）`), and `severe` (`重大（連環封閉）` with `AMB_1` + `FIRE_1` emergency vehicles & 3-car pileup) variants synced across `road_geometries.json`, `trajectories/S25.json`, `SimulationStage.tsx`, and bilingual `dict.ts` (EN CJK = `0`).
7. **Highway Outer Right `3.00m` Shoulder & Gantry Setback (`REG-033`, `S20` & `S07`/`S14`/`S15`)**:
   - Removed mislocated left/north `3.00m` shoulder (`north median <= 0.65m`), placed authentic `3.00m` outer shoulder on driver's RIGHT (`-Y`) with right-side `3.00 m 外側路肩` ruler, enforced gantry post setback `>= 0.80m` (measured `1.21m`), and recessed `S20` exit-ramp gore crash attenuator cleanly inside the gore nose.

### Bounded Visual Repair Iteration 1 (Caught by Hi-Res Self-Review)
- **Visual Catch on `05_s33_mirror_upright.png`**: A 4th convex mirror at `th = 1.45π` sat inside the foreground South cutaway window where outer perimeter columns are omitted, showing its dark back shell over the lower deck.
  - **Fix**: Relocated `S33` convex mirrors strictly onto solid perimeter wall/column arcs (`0.12π`, `0.72π`, `1.05π`), leaving the South cutaway window completely clean and displaying two unmistakable upright orange-rimmed silver convex mirrors facing oncoming curve traffic.
- **Visual Catch on `02_no_stray_arrow_through_boxes.png`**: High-altitude `2D` CAD top-down mode attenuated dark rainy roads under full `FogExp2`.
  - **Fix**: Gently scaled `FogExp2` density by `0.22×` when `cameraMode === '2d'` in `WeatherClimateRig.tsx` so 2D CAD plan views remain legible while preserving `THREE.FogExp2` (`hasFogExp2 === true`).

---

## 3. Regression Ledger Final Status (`REG-001` – `REG-035`: `35/35 PASS`)

- **`REG-001` – `REG-028`**: All **`28/28 PASS`** (zero regressions).
- **`REG-029` [PASS]**: Symmetric arterial lanes (`S26`), crosswalk/yellow-box `0.15m` divider clipping & zero green-crosswalk duplicate seam.
- **`REG-030` [PASS]**: Zero stray `slow_vehicle_lane`/`reversible_lane` lines or arrows piercing stop/turn/crosswalk boxes & heavy-rain wet-curb normal damped (`<= 0.04`).
- **`REG-031` [PASS]**: `S16` 8% hillside slope continuous grounding across all vehicles & `PED_HILL` (`max_err = 0.0048m < 0.05m`).
- **`REG-032` [PASS]**: `S33` spiral parking convex mirrors upright on solid outer guardwall/columns (`z + 1.72m`, `-10°` downward facing oncoming curve).
- **`REG-033` [PASS]**: Highway `3.00m` outer right shoulder strictly on driver's RIGHT (`highway_shoulder_is_on_right = True`) & gantry post setback `1.21m >= 0.80m`.
- **`REG-034` [PASS]**: `S39` dual parking density modes (`low` 25% / `high` 75%, both Shapely zero-collision) & right sidebar zero-clipping verified live.
- **`REG-035` [PASS]**: `S25` 3-level crash severity (`minor`/`moderate`/`severe`, all Shapely zero-collision) & bilingual EN zero-CJK verified live.

---

## 4. Visual Verification Evidence (All Inspected)

### 5 × `4×2` Contact Sheets (`reports/contact_sheets/`, gitignored)
1. `sheet_01_S01_S08.jpg` (`S01`–`S08`): **8/8 PASS**
2. `sheet_02_S09_S16.jpg` (`S09`–`S16`): **8/8 PASS**
3. `sheet_03_S17_S24.jpg` (`S17`–`S24`): **8/8 PASS**
4. `sheet_04_S25_S32.jpg` (`S25`–`S32`): **8/8 PASS**
5. `sheet_05_S33_S40.jpg` (`S33`–`S40`): **8/8 PASS**

### 7 High-Resolution Confirmation Shots (`renders/fix_final_qa/`, gitignored)
1. `01_s_bus_lane_symmetry.png` (`S26`): Symmetric 4-lane bus corridor, clean crosswalk & intact right sidebar.
2. `02_no_stray_arrow_through_boxes.png` (`S28` + `S19`): Zero lines/arrows piercing scooter stop box, crosswalk, or turn box; clean wet curb.
3. `03_s_slope_8pct_grounded.png` (`S16` mid + late): Continuous 8% sloped roadway with grounded cars & `PED_HILL` through road end.
4. `04_s39_density_and_sidebar.png` (`S39` low + high): 25% vs 75% bay occupancy toggle + razor-sharp zero-clip right sidebar.
5. `05_s33_mirror_upright.png` (`S33`): Upright orange-rimmed convex mirrors on solid outer concrete guardwall, zero floating back-facing ring.
6. `06_crash_severity_3_levels.png` (`S25` minor + moderate + severe): All 3 severity states + Fire Truck (`FIRE_1`) & Ambulance (`AMB_1`) rescue scene.
7. `07_s20_highway_right_shoulder.png` (`S20`): `3.00 m 外側路肩` on driver's right, narrow north median, off-road gantry posts (`1.21m`), recessed gore crash cushion.

---

## 5. Honest Clearance Note (Tight-Corridor Speed-Gated Exceptions)
All 35 general scenarios satisfy `min_veh_veh >= 0.65m` (actual `0.690m`) and `min_veh_vru >= 1.00m` (actual `1.021m`). Five physically constrained corridors (`S05`, `S06`, `S09`, `S31`, `S36`) operate under speed-gated tight-corridor clearance bounds (`<= 1.80 m/s`, floor `0.45m` VV / `0.65m` VR; measured minimums `0.500m` VV and `0.681m` VR, zero overlaps).
