# 3D Fleet Asset Provenance & Licenses (`web/public/models/`)

_Last generated: 2026-12-27 10:00 UTC by `scripts/fetch_sketchfab_fleet.py` + `scripts/build_unified_fleet.py`._

---

## 1. Hero Anchor Vehicle (1:1 Metric Anchor: `4.79m × 1.92m × 1.62m`)

- **Asset**: `ego_sedan.glb` (sourced from `assets_raw/ego_tesla.glb`)
- **Model**: **2025 Tesla Model Y**
- **Author**: **BloxBloger** (via Sketchfab)
- **License**: **CC-BY-NC-4.0** (`https://creativecommons.org/licenses/by-nc/4.0/`)
- **Modifications**: Normalized root transform to `(0, 0, 0)` with `min_y = 0.000m` and `+Z` forward, scaled uniformly to `4.790m`, preserved exterior body shell (`Material_2125765635`), selectively decimated wheels/rims/underbody trim, stripped `KHR_materials_transmission` and 765KB JPEG texture, split `mesh_headlight` / `mesh_brakelight` / `mesh_ehmi`, unified automotive PBR shaders, and Draco-compressed.

---

## 2. Sketchfab Downloaded Fleet Assets (`assets_raw/sketchfab/`)

- _No external Sketchfab downloads executed in this run (`SKETCHFAB_API_TOKEN` not configured in `.env.local`). All background fleet vehicles are sourced from local verified CC0 CAD/sculpted `.glb` meshes in `assets_raw/tw_sculpted/` and unified through the identical 6-slot Automotive PBR factory._

---

## 3. Project Original & CC0 Local Fleet Assets (`assets_raw/tw_sculpted/` & `assets_raw/cc0/`)

- **Taiwan Fleet & Streetscape Assets** (`sedan`, `suv`, `taxi_tw`, `ambulance_tw`, `fire_truck`, `bus_city`, `garbage_truck`, `work_truck`, `heavy_truck`, `semi_truck`, `scooter_rider`, `bicycle_rider`, `pedestrian`, `stroller_ped`, `wheelchair_user`, `flagger`, `crossing_guard`, `market_stall`, `market_umbrella`, `night_stall`, `traffic_cone`, `utility_pole_box`):
  - **License**: **CC0 1.0 Universal (Public Domain Dedication)** (`https://creativecommons.org/publicdomain/zero/1.0/`)
  - **Pipeline**: Refined via `scripts/build_unified_fleet.py` (Blender 5.1.1 hard-surface normal weighting + unified 6-layer Automotive PBR material constitution + self-hosted Draco compression).
- **Reference Pack**: Kenney Starter Kit Racing (`https://github.com/KenneyNL/Starter-Kit-Racing`) — **CC0 1.0 Universal**.

---

## 4. Recommended Optional High-Detail Drop-Ins (`assets_raw/`)

Drop any realistic CC-licensed `.glb` at these paths (or add `SKETCHFAB_API_TOKEN` to `.env.local`) and re-run `scripts/fetch_sketchfab_fleet.py` + `scripts/build_unified_fleet.py`:

- `assets_raw/sedan.glb` (`sedan`)
- `assets_raw/suv.glb` (`suv`)
- `assets_raw/scooter.glb` (`scooter`)
- `assets_raw/ambulance.glb` (`ambulance`)
- `assets_raw/bus.glb` (`bus`)
- `assets_raw/truck.glb` (`truck`)
- `assets_raw/pedestrian.glb` (`pedestrian`)
