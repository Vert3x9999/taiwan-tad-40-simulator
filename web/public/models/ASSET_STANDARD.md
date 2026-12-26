# Tesla Clay `.glb` Asset Pipeline & Replacement Standard

## 1. Directory Layout
- `assets_raw/` — Unprocessed CC0 or external source 3D meshes (`.blend`, `.fbx`, `.obj`, `.glb`) before cleanup and decimation.
- `renders/` — Multi-angle Blender verification renders (front, 3/4, top, side contact sheets) inspected before promoting an asset.
- `web/public/models/` — Final production-ready, compressed satin-clay `.glb` assets loaded by Three.js / R3F at `${import.meta.env.BASE_URL}models/<name>.glb`.

## 2. Geometry & Coordinate Contract (1:1 Metric SSoT)
- **Scale**: Strictly `1 unit = 1.0 meter`, matching `constants/dimensions.json` bounding box (`length × width × height`) within `±2%`.
- **Orientation**: Forward nose aligned strictly to local **`+X`**, vertical up **`+Y`**, left-to-right width along **`Z`** (compatible with `physToThree(x, y) -> [x, 0, -y]` and `rotation.y = heading`).
- **Pivot / Origin**: Centered in `X` and `Z`, with lowest tire/base contact resting cleanly at **`Y = 0.000`**.
- **Clean Transforms**: All scale (`1, 1, 1`) and rotation (`0, 0, 0`) applied before export; normals recalculated outside; zero orphan empties/cameras/lights in exported `.glb`.

## 3. Material & Visual Craft (Tesla Matte-Clay Style)
- **Primary Body**: Satin clay PBR material (`roughness: 0.58–0.72`, `metalness: 0.05–0.15`, clean neutral alabaster/slate clay or role-coded muted accent).
- **Glazing**: Recessed dark tinted glass (`roughness: 0.12–0.18`, `metalness: 0.1`).
- **Emissives (Restrained)**: Only brake lights, headlamps, eHMI yield strip, and emergency beacons may emit (`> 1.15` luminance strictly on tiny emissive faces to trigger restrained Bloom without neon bleed).

## 4. Compression & Runtime Budget
- Compress every exported `.glb` via `@gltf-transform/cli` (`optimize` / `prune` / `dedup` / `weld` / quantization or Meshopt/Draco) targeting `< 120 KB` per hero vehicle and `< 40 KB` per street prop.
- All frontend loaders MUST gracefully fall back to existing procedural meshes if any `.glb` is missing or fails to load, ensuring zero runtime crashes or blank frames.
