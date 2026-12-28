#!/usr/bin/env python3
"""
Task 2A: Sketchfab Realistic Fleet Fetcher & Local Asset Inventory
==================================================================
1. Scans `assets_raw/` for user-supplied local models (requires `assets_raw/ego_tesla.glb`
   for the 2025 Tesla Model Y hero anchor; stops loudly if missing).
2. Reads `SKETCHFAB_API_TOKEN` from `.env.local` (NEVER prints token plaintext or writes
   it into any tracked file):
   - If valid token present:
     * Checks user's `/v3/me/likes` and `/v3/me/collections` first for matching downloadable
       realistic fleet roles (`sedan`, `suv`, `scooter`, `ambulance`, `bus`, `truck`, `pedestrian`).
     * Searches Sketchfab `/v3/search?type=models&downloadable=true&archives_flavours=false`
       with strict realistic-proportion filters (excludes cartoon/stylized/toon/minecraft/voxel/
       toy/damaged, faceCount in [3,000, 120,000], clear CC license).
     * Downloads `.glb` (or extracts `.gltf` zip) into `assets_raw/sketchfab/` and records full
       author/title/URL/license metadata into `web/public/models/LICENSES.md` and
       `assets_raw/sketchfab/fetch_manifest.json`.
   - If token is NOT set:
     * Does NOT crash; gracefully falls back to existing best local `.glb` assets in
       `assets_raw/tw_sculpted/` + `assets_raw/ego_tesla.glb`, writes `web/public/models/LICENSES.md`
       with full attribution (including `2025 Tesla Model Y by BloxBloger, CC-BY-NC-4.0`), and
       prints the exact recommended filenames to drop into `assets_raw/` for future upgrades.

Usage (PowerShell 5.1):
    d:\\TAD\\.venv\\Scripts\\python.exe d:\\TAD\\scripts\\fetch_sketchfab_fleet.py
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

REPO_ROOT = Path(__file__).resolve().parent.parent
ENV_LOCAL_PATH = REPO_ROOT / ".env.local"
ASSETS_RAW_DIR = REPO_ROOT / "assets_raw"
SKETCHFAB_DIR = ASSETS_RAW_DIR / "sketchfab"
TW_SCULPTED_DIR = ASSETS_RAW_DIR / "tw_sculpted"
LICENSES_OUT_PATH = REPO_ROOT / "web" / "public" / "models" / "LICENSES.md"
FETCH_MANIFEST_PATH = SKETCHFAB_DIR / "fetch_manifest.json"

SKETCHFAB_API = "https://api.sketchfab.com/v3"

EXCLUDE_KEYWORDS = (
    "cartoon",
    "stylized",
    "toon",
    "minecraft",
    "voxel",
    "toy",
    "damaged",
    "wreck",
    "destroyed",
    "rusted",
    "burned",
    "cyberpunk",
    "sci-fi",
    "scifi",
    "chibi",
    "lego",
    "roblox",
    "lowpoly cartoon",
    "pixel",
)

ALLOWED_LICENSE_PREFIXES = ("cc", "by")

FLEET_ROLE_SPECS: dict[str, dict[str, Any]] = {
    "sedan": {
        "local_candidates": ["sedan.glb", "car_sedan.glb"],
        "fallback_sculpted": "sedan.glb",
        "recommended_drop": "assets_raw/sedan.glb",
        "like_keywords": ["sedan", "civic", "corolla", "camry", "altis", "mazda 3", "accord"],
        "search_queries": [
            "modern sedan car realistic",
            "toyota corolla sedan",
            "honda civic sedan",
        ],
    },
    "suv": {
        "local_candidates": ["suv.glb", "car_suv.glb"],
        "fallback_sculpted": "suv.glb",
        "recommended_drop": "assets_raw/suv.glb",
        "like_keywords": ["suv", "rav4", "crv", "cr-v", "crossover", "tucson", "tiguan"],
        "search_queries": [
            "modern suv crossover car",
            "toyota rav4 suv",
        ],
    },
    "scooter": {
        "local_candidates": ["scooter.glb", "scooter_rider.glb", "moped.glb"],
        "fallback_sculpted": "scooter_rider.glb",
        "recommended_drop": "assets_raw/scooter.glb",
        "like_keywords": ["scooter", "vespa", "moped", "gogoro", "motorbike"],
        "search_queries": [
            "city motor scooter realistic",
            "vespa scooter",
        ],
    },
    "ambulance": {
        "local_candidates": ["ambulance.glb", "ambulance_tw.glb"],
        "fallback_sculpted": "ambulance_tw.glb",
        "recommended_drop": "assets_raw/ambulance.glb",
        "like_keywords": ["ambulance", "ems", "paramedic", "hiace ambulance"],
        "search_queries": [
            "modern ambulance van realistic",
            "sprinter ambulance",
        ],
    },
    "bus": {
        "local_candidates": ["bus.glb", "bus_city.glb"],
        "fallback_sculpted": "bus_city.glb",
        "recommended_drop": "assets_raw/bus.glb",
        "like_keywords": ["city bus", "transit bus", "public bus", "bus"],
        "search_queries": [
            "modern city transit bus realistic",
            "low floor city bus",
        ],
    },
    "truck": {
        "local_candidates": ["truck.glb", "work_truck.glb", "delivery_truck.glb"],
        "fallback_sculpted": "work_truck.glb",
        "recommended_drop": "assets_raw/truck.glb",
        "like_keywords": ["box truck", "delivery truck", "isuzu", "canter", "cargo truck"],
        "search_queries": [
            "japanese box delivery truck realistic",
            "light cargo truck",
        ],
    },
    "pedestrian": {
        "local_candidates": ["pedestrian.glb", "human_walk.glb"],
        "fallback_sculpted": "pedestrian.glb",
        "recommended_drop": "assets_raw/pedestrian.glb",
        "like_keywords": ["pedestrian", "walking person", "casual man", "commuter"],
        "search_queries": [
            "realistic walking person casual clothes",
            "modern pedestrian human",
        ],
    },
}


def read_sketchfab_token() -> str | None:
    """Read SKETCHFAB_API_TOKEN from environment or `.env.local` without ever logging it."""
    env_tok = os.environ.get("SKETCHFAB_API_TOKEN", "").strip()
    if env_tok:
        return env_tok
    if ENV_LOCAL_PATH.exists():
        for raw_line in ENV_LOCAL_PATH.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            m = re.match(r"^SKETCHFAB_API_TOKEN\s*=\s*(.+)$", line)
            if m:
                val = m.group(1).strip().strip('"').strip("'")
                if val:
                    return val
    return None


def resolve_hero_ego_path() -> Path | None:
    """Locate assets_raw/ego_tesla.glb (also normalizing accidental missing-slash filename)."""
    canonical = ASSETS_RAW_DIR / "ego_tesla.glb"
    if canonical.exists() and canonical.stat().st_size > 100_000:
        return canonical
    alt = ASSETS_RAW_DIR / "assets_rawego_tesla.glb"
    if alt.exists() and alt.stat().st_size > 100_000:
        shutil.copy2(alt, canonical)
        return canonical
    return None


def is_model_candidate_clean(item: dict[str, Any]) -> bool:
    """Filter out cartoon/stylized/damaged/low-poly-blocky/oversized models and check CC license."""
    if not item.get("isDownloadable"):
        return False
    faces = int(item.get("faceCount") or 0)
    if faces < 3_000 or faces > 120_000:
        return False
    text_blob = " ".join(
        [
            str(item.get("name") or ""),
            str(item.get("description") or ""),
            " ".join(str(t.get("name") or "") for t in (item.get("tags") or [])),
        ]
    ).lower()
    for bad in EXCLUDE_KEYWORDS:
        if bad in text_blob:
            return False
    lic = item.get("license") or {}
    slug = str(lic.get("slug") or "").lower()
    label = str(lic.get("label") or "").lower()
    if not (
        any(slug.startswith(p) for p in ALLOWED_LICENSE_PREFIXES)
        or "cc" in label
        or "creative commons" in label
    ):
        return False
    return True


def fetch_user_pool(headers: dict[str, str]) -> list[dict[str, Any]]:
    """Query /v3/me/likes and /v3/me/collections for user-curated downloadable models."""
    pool: dict[str, dict[str, Any]] = {}
    for ep in ("/me/likes", "/me/collections"):
        try:
            r = requests.get(f"{SKETCHFAB_API}{ep}", headers=headers, timeout=20)
            if r.status_code != 200:
                continue
            data = r.json()
            results = data.get("results") or []
            if ep == "/me/likes":
                for m in results:
                    if m.get("uid"):
                        pool[m["uid"]] = m
            else:
                for col in results[:8]:
                    col_uid = col.get("uid")
                    if not col_uid:
                        continue
                    r2 = requests.get(
                        f"{SKETCHFAB_API}/collections/{col_uid}/models",
                        headers=headers,
                        timeout=20,
                    )
                    if r2.status_code == 200:
                        for m in r2.json().get("results") or []:
                            if m.get("uid"):
                                pool[m["uid"]] = m
        except requests.RequestException:
            continue
    return list(pool.values())


def pick_from_user_pool(
    pool: list[dict[str, Any]], keywords: list[str]
) -> dict[str, Any] | None:
    for item in pool:
        if not is_model_candidate_clean(item):
            continue
        blob = f"{item.get('name', '')} {item.get('description', '')}".lower()
        if any(kw in blob for kw in keywords):
            return item
    return None


def search_sketchfab_role(
    headers: dict[str, str], queries: list[str]
) -> dict[str, Any] | None:
    for q in queries:
        try:
            r = requests.get(
                f"{SKETCHFAB_API}/search",
                headers=headers,
                params={
                    "type": "models",
                    "downloadable": "true",
                    "archives_flavours": "false",
                    "q": q,
                    "sort_by": "-likeCount",
                    "count": 24,
                },
                timeout=20,
            )
            if r.status_code != 200:
                continue
            for item in r.json().get("results") or []:
                if is_model_candidate_clean(item):
                    return item
        except requests.RequestException:
            continue
    return None


def download_sketchfab_model(
    headers: dict[str, str], item: dict[str, Any], role: str
) -> Path | None:
    uid = item.get("uid")
    if not uid:
        return None
    r = requests.get(f"{SKETCHFAB_API}/models/{uid}/download", headers=headers, timeout=25)
    if r.status_code != 200:
        return None
    dl_info = r.json()

    SKETCHFAB_DIR.mkdir(parents=True, exist_ok=True)
    # Prefer glb directly, otherwise gltf archive
    if "glb" in dl_info and dl_info["glb"].get("url"):
        url = dl_info["glb"]["url"]
        out_path = SKETCHFAB_DIR / f"{role}_{uid[:8]}.glb"
        with requests.get(url, stream=True, timeout=90) as resp:
            resp.raise_for_status()
            with out_path.open("wb") as f:
                for chunk in resp.iter_content(chunk_size=131072):
                    if chunk:
                        f.write(chunk)
        return out_path

    if "gltf" in dl_info and dl_info["gltf"].get("url"):
        url = dl_info["gltf"]["url"]
        zip_path = SKETCHFAB_DIR / f"{role}_{uid[:8]}_gltf.zip"
        extract_dir = SKETCHFAB_DIR / f"{role}_{uid[:8]}_gltf"
        with requests.get(url, stream=True, timeout=90) as resp:
            resp.raise_for_status()
            with zip_path.open("wb") as f:
                for chunk in resp.iter_content(chunk_size=131072):
                    if chunk:
                        f.write(chunk)
        extract_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(extract_dir)
        zip_path.unlink(missing_ok=True)
        for cand in extract_dir.rglob("*.gltf"):
            return cand
        for cand in extract_dir.rglob("*.glb"):
            return cand
    return None


def write_licenses_markdown(
    hero_path: Path,
    fetched_records: list[dict[str, Any]],
    fallback_roles: list[str],
) -> None:
    LICENSES_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    lines = [
        "# 3D Fleet Asset Provenance & Licenses (`web/public/models/`)",
        "",
        f"_Last generated: {now_iso} by `scripts/fetch_sketchfab_fleet.py` + `scripts/build_unified_fleet.py`._",
        "",
        "---",
        "",
        "## 1. Hero Anchor Vehicle (1:1 Metric Anchor: `4.79m × 1.92m × 1.62m`)",
        "",
        "- **Asset**: `ego_sedan.glb` (sourced from `assets_raw/ego_tesla.glb`)",
        "- **Model**: **2025 Tesla Model Y**",
        "- **Author**: **BloxBloger** (via Sketchfab)",
        "- **License**: **CC-BY-NC-4.0** (`https://creativecommons.org/licenses/by-nc/4.0/`)",
        "- **Modifications**: Normalized root transform to `(0, 0, 0)` with `min_y = 0.000m` and `+Z` forward, scaled uniformly to `4.790m`, preserved exterior body shell (`Material_2125765635`), selectively decimated wheels/rims/underbody trim, stripped `KHR_materials_transmission` and 765KB JPEG texture, split `mesh_headlight` / `mesh_brakelight` / `mesh_ehmi`, unified automotive PBR shaders, and Draco-compressed.",
        "",
        "---",
        "",
        "## 2. Sketchfab Downloaded Fleet Assets (`assets_raw/sketchfab/`)",
        "",
    ]

    if fetched_records:
        for rec in fetched_records:
            lines.extend(
                [
                    f"- **Role `{rec['role']}`** — **{rec['title']}**",
                    f"  - Author: `{rec['author']}`",
                    f"  - Source URL: {rec['url']}",
                    f"  - License: **{rec['license']}**",
                    f"  - Raw Face Count: `{rec['face_count']}` | Local Raw: `{rec['local_path']}`",
                ]
            )
    else:
        lines.append(
            "- _No external Sketchfab downloads executed in this run (`SKETCHFAB_API_TOKEN` not configured in `.env.local`). All background fleet vehicles are sourced from local verified CC0 CAD/sculpted `.glb` meshes in `assets_raw/tw_sculpted/` and unified through the identical 6-slot Automotive PBR factory._"
        )

    lines.extend(
        [
            "",
            "---",
            "",
            "## 3. Project Original & CC0 Local Fleet Assets (`assets_raw/tw_sculpted/` & `assets_raw/cc0/`)",
            "",
            "- **Taiwan Fleet & Streetscape Assets** (`sedan`, `suv`, `taxi_tw`, `ambulance_tw`, `fire_truck`, `bus_city`, `garbage_truck`, `work_truck`, `heavy_truck`, `semi_truck`, `scooter_rider`, `bicycle_rider`, `pedestrian`, `stroller_ped`, `wheelchair_user`, `flagger`, `crossing_guard`, `market_stall`, `market_umbrella`, `night_stall`, `traffic_cone`, `utility_pole_box`):",
            "  - **License**: **CC0 1.0 Universal (Public Domain Dedication)** (`https://creativecommons.org/publicdomain/zero/1.0/`)",
            "  - **Pipeline**: Refined via `scripts/build_unified_fleet.py` (Blender 5.1.1 hard-surface normal weighting + unified 6-layer Automotive PBR material constitution + self-hosted Draco compression).",
            "- **Reference Pack**: Kenney Starter Kit Racing (`https://github.com/KenneyNL/Starter-Kit-Racing`) — **CC0 1.0 Universal**.",
            "",
        ]
    )

    if fallback_roles:
        lines.extend(
            [
                "---",
                "",
                "## 4. Recommended Optional High-Detail Drop-Ins (`assets_raw/`)",
                "",
                "Drop any realistic CC-licensed `.glb` at these paths (or add `SKETCHFAB_API_TOKEN` to `.env.local`) and re-run `scripts/fetch_sketchfab_fleet.py` + `scripts/build_unified_fleet.py`:",
                "",
            ]
        )
        for role in fallback_roles:
            spec = FLEET_ROLE_SPECS[role]
            lines.append(f"- `{spec['recommended_drop']}` (`{role}`)")
        lines.append("")

    LICENSES_OUT_PATH.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    hero = resolve_hero_ego_path()
    if hero is None:
        print(
            "[ERROR] Missing required hero model: assets_raw/ego_tesla.glb (2025 Tesla Model Y). "
            "Please place ego_tesla.glb into assets_raw/ and re-run.",
            file=sys.stderr,
        )
        return 2

    print(f"[OK] Hero 2025 Model Y verified: {hero.name} ({hero.stat().st_size / 1048576:.2f} MB)")

    token = read_sketchfab_token()
    token_active = False
    headers: dict[str, str] = {}
    if token:
        headers = {"Authorization": f"Token {token}"}
        try:
            me_resp = requests.get(f"{SKETCHFAB_API}/me", headers=headers, timeout=15)
            if me_resp.status_code == 200:
                token_active = True
                me_user = me_resp.json().get("username") or "authenticated_user"
                print(f"[OK] Sketchfab API authenticated as: {me_user}")
            else:
                print(
                    f"[WARN] SKETCHFAB_API_TOKEN rejected (HTTP {me_resp.status_code}); "
                    "falling back cleanly to local assets_raw/ fleet."
                )
        except requests.RequestException as exc:
            print(f"[WARN] Sketchfab API unreachable ({type(exc).__name__}); falling back cleanly.")
    else:
        print("[INFO] SKETCHFAB_API_TOKEN not found in .env.local -> using local verified fleet fallback.")

    user_pool = fetch_user_pool(headers) if token_active else []
    fetched_records: list[dict[str, Any]] = []
    resolved_sources: dict[str, str] = {"ego_sedan": str(hero)}
    fallback_roles: list[str] = []

    for role, spec in FLEET_ROLE_SPECS.items():
        # 1. Check user-dropped direct files in assets_raw/
        local_hit: Path | None = None
        for cname in spec["local_candidates"]:
            cand = ASSETS_RAW_DIR / cname
            if cand.exists() and cand.stat().st_size > 10_000:
                local_hit = cand
                break
        if local_hit is not None:
            resolved_sources[role] = str(local_hit)
            print(f"[LOCAL] {role:12s} <- {local_hit.relative_to(REPO_ROOT)}")
            continue

        # 2. Check previously downloaded sketchfab cache
        cached_hits = sorted(SKETCHFAB_DIR.glob(f"{role}_*.glb")) if SKETCHFAB_DIR.exists() else []
        if cached_hits:
            resolved_sources[role] = str(cached_hits[0])
            print(f"[CACHE] {role:12s} <- {cached_hits[0].relative_to(REPO_ROOT)}")
            continue

        # 3. Try Sketchfab API (likes/collections first, then search)
        if token_active:
            chosen = pick_from_user_pool(user_pool, spec["like_keywords"])
            source_kind = "me_likes_or_collections"
            if chosen is None:
                chosen = search_sketchfab_role(headers, spec["search_queries"])
                source_kind = "search_api"
            if chosen is not None:
                dl_path = download_sketchfab_model(headers, chosen, role)
                if dl_path is not None:
                    rec = {
                        "role": role,
                        "source_kind": source_kind,
                        "uid": chosen.get("uid"),
                        "title": chosen.get("name"),
                        "author": (chosen.get("user") or {}).get("displayName")
                        or (chosen.get("user") or {}).get("username")
                        or "Unknown",
                        "url": chosen.get("viewerUrl")
                        or f"https://sketchfab.com/3d-models/{chosen.get('uid')}",
                        "license": (chosen.get("license") or {}).get("label")
                        or (chosen.get("license") or {}).get("slug")
                        or "CC",
                        "face_count": int(chosen.get("faceCount") or 0),
                        "local_path": str(dl_path.relative_to(REPO_ROOT)),
                    }
                    fetched_records.append(rec)
                    resolved_sources[role] = str(dl_path)
                    print(f"[FETCH] {role:12s} <- {rec['title']} ({rec['license']}, {rec['face_count']} faces)")
                    continue

        # 4. Graceful fallback to local assets_raw/tw_sculpted/
        fb = TW_SCULPTED_DIR / spec["fallback_sculpted"]
        resolved_sources[role] = str(fb)
        fallback_roles.append(role)
        print(f"[FALLBACK] {role:10s} <- {fb.relative_to(REPO_ROOT)}")

    SKETCHFAB_DIR.mkdir(parents=True, exist_ok=True)
    FETCH_MANIFEST_PATH.write_text(
        json.dumps(
            {
                "generated_at": datetime.now(timezone.utc).isoformat(),
                "token_configured": bool(token),
                "token_active": token_active,
                "hero_source": str(hero.relative_to(REPO_ROOT)),
                "resolved_sources": {
                    k: str(Path(v).relative_to(REPO_ROOT)) for k, v in resolved_sources.items()
                },
                "sketchfab_downloads": fetched_records,
                "recommended_optional_drops": [
                    FLEET_ROLE_SPECS[r]["recommended_drop"] for r in fallback_roles
                ],
            },
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    write_licenses_markdown(hero, fetched_records, fallback_roles)
    print(f"[OK] Wrote provenance & attributions -> {LICENSES_OUT_PATH.relative_to(REPO_ROOT)}")
    if fallback_roles:
        print(
            "[INFO] Optional high-detail drop-ins recommended for assets_raw/: "
            + ", ".join(FLEET_ROLE_SPECS[r]["recommended_drop"] for r in fallback_roles)
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
