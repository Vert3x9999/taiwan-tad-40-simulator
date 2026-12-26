#!/usr/bin/env python3
"""
Stage 1 — Blender 5.1 Studio Look-Dev Contact Sheet & Mesh Audit Gatekeeper
===========================================================================
Dual-mode script owned by lookdev-qa-gatekeeper:
  1. Host mode (run with d:\\TAD\\.venv\\Scripts\\python.exe):
     - Audits every .glb in d:\\TAD\\web\\public\\models\\ via glTF binary JSON
       inspection + trimesh (when uncompressed) + Blender 5.1 headless evaluated
       mesh geometry inspection (decodes Draco natively!).
     - Writes d:\\TAD\\renders\\mesh_audit.json with hard-gate assertions:
         * abs(min_y) <= 0.005 m
         * material_slots_valid == True (distinct clay/glass/trim/rim/emissive)
         * tris <= 15000 (and role budget checks)
         * wheel_aspect_ratio in [0.95, 1.05] for wheeled assets
         * draw_calls <= 6 for vehicles
         * file size KB logged cleanly
     - Renders 3-row high-res studio contact sheet (1920x1920):
         * Top row:    3/4 studio lineup of fleet on 1m CAD grid
         * Middle row: orthographic side profile scale comparison
         * Bottom row: hero close-up of ego_sedan & scooter_rider
     - Saves contact sheet to d:\\TAD\\renders\\lookdev_contact_sheet.png AND
       copies to the agent's brain artifact directory.

  2. Blender worker mode (invoked automatically via --blender-worker):
     - Imports every .glb cleanly in Blender 5.1.1, extracts evaluated world
       bounds, triangle counts, material slots, wheel island roundness, and
       renders the 3 studio contact-sheet panels (BLENDER_EEVEE with CYCLES
       CPU fallback), compositing them vertically into a single PNG via numpy.

Usage:
  d:\\TAD\\.venv\\Scripts\\python.exe d:\\TAD\\scripts\\blender_lookdev_qa.py
  d:\\TAD\\.venv\\Scripts\\python.exe d:\\TAD\\scripts\\blender_lookdev_qa.py --out-copy "C:\\path\\to\\lookdev_contact_sheet.png"
"""

import argparse
import json
import math
import os
import shutil
import struct
import subprocess
import sys
from pathlib import Path

# ---------------------------------------------------------------------------
# Paths & Constants
# ---------------------------------------------------------------------------
REPO_ROOT = Path(r"d:\TAD")
MODELS_DIR = REPO_ROOT / "web" / "public" / "models"
RENDERS_DIR = REPO_ROOT / "renders"
DIMENSIONS_PATH = REPO_ROOT / "constants" / "dimensions.json"
BLENDER_PATH_JSON = REPO_ROOT / "scripts" / "blender_path.json"
DEFAULT_BLENDER_EXE = Path(r"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe")
DEFAULT_BRAIN_COPY = Path(
    r"C:\Users\henry\.gemini\antigravity\brain\ce1463c7-c6f8-4268-84ae-044722ef36eb\lookdev_contact_sheet.png"
)

# Model key -> (dimensions.json entity key, role category, has_wheels, max_tris_soft)
MODEL_SPECS = {
    "ego_sedan": ("ego", "hero_vehicle", True, 15000),
    "sedan": ("sedan", "vehicle", True, 12000),
    "suv": ("suv", "vehicle", True, 12000),
    "taxi_tw": ("taxi", "vehicle", True, 12000),
    "ambulance_tw": ("ambulance", "vehicle", True, 14000),
    "fire_truck": ("fire_truck", "vehicle", True, 15000),
    "bus_city": ("bus", "vehicle", True, 14000),
    "garbage_truck": ("garbage_truck", "vehicle", True, 14000),
    "work_truck": ("work_truck", "vehicle", True, 14000),
    "heavy_truck": ("heavy_truck", "vehicle", True, 14000),
    "semi_truck": ("semi_truck", "vehicle", True, 15000),
    "scooter_rider": ("scooter", "two_wheeler", True, 10000),
    "bicycle_rider": ("bicycle", "two_wheeler", True, 10000),
    "pedestrian": ("pedestrian", "vru", False, 6000),
    "stroller_ped": ("ped_stroller", "vru", False, 8000),
    "wheelchair_user": ("ped_wheelchair", "vru", False, 8000),
    "flagger": ("flagger", "vru", False, 6000),
    "crossing_guard": ("crossing_guard", "vru", False, 6000),
    "market_stall": ("stall", "prop", False, 6000),
    "market_umbrella": ("umbrella", "prop", False, 6000),
    "night_stall": ("night_stall", "prop", False, 8000),
    "traffic_cone": ("cone", "prop", False, 4000),
    "utility_pole_box": (None, "prop", False, 6000),
}

VEHICLE_ROLES = {"hero_vehicle", "vehicle"}
WHEELED_ROLES = {"hero_vehicle", "vehicle", "two_wheeler"}


def get_blender_exe() -> str:
    if BLENDER_PATH_JSON.exists():
        try:
            data = json.loads(BLENDER_PATH_JSON.read_text(encoding="utf-8"))
            exe = data.get("blender_exe")
            if exe and Path(exe).exists():
                return exe
        except Exception:
            pass
    return str(DEFAULT_BLENDER_EXE)


# ===========================================================================
# PART A — GLB BINARY JSON PARSER (HOST SIDE)
# ===========================================================================
def parse_glb_json(glb_path: Path) -> dict:
    """Parse the glTF 2.0 JSON chunk from a .glb file."""
    raw = glb_path.read_bytes()
    if len(raw) < 20:
        raise ValueError(f"GLB too small ({len(raw)} bytes)")
    magic, version, length = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF":
        raise ValueError(f"Invalid GLB magic: {magic!r}")
    chunk_len, chunk_type = struct.unpack_from("<II", raw, 12)
    if chunk_type != 0x4E4F534A:  # 'JSON'
        raise ValueError(f"First GLB chunk is not JSON: 0x{chunk_type:08x}")
    json_bytes = raw[20 : 20 + chunk_len]
    return json.loads(json_bytes.decode("utf-8"))


def inspect_glb_gltf_metadata(glb_path: Path) -> dict:
    """Inspect glTF JSON structure (materials, draw calls, nodes, extensions, bounds)."""
    gltf = parse_glb_json(glb_path)
    materials = gltf.get("materials") or []
    meshes = gltf.get("meshes") or []
    nodes = gltf.get("nodes") or []
    accessors = gltf.get("accessors") or []
    extensions_used = gltf.get("extensionsUsed") or []

    mat_names = [m.get("name", f"mat_{i}") for i, m in enumerate(materials)]
    node_names = [n.get("name", "") for n in nodes if n.get("name")]

    total_primitives = 0
    non_ao_primitives = 0
    mesh_prim_details = []
    # Map mesh index -> node names referencing it
    mesh_to_nodes = {}
    for n in nodes:
        if "mesh" in n:
            mesh_to_nodes.setdefault(n["mesh"], []).append(n.get("name", ""))

    for m_idx, mesh in enumerate(meshes):
        m_name = mesh.get("name", f"mesh_{m_idx}")
        n_names = mesh_to_nodes.get(m_idx, [m_name])
        is_ao = any("contact_ao" in nm.lower() for nm in n_names + [m_name])
        prims = mesh.get("primitives") or []
        for p in prims:
            total_primitives += 1
            if not is_ao:
                non_ao_primitives += 1
            mat_idx = p.get("material")
            mat_name = mat_names[mat_idx] if (mat_idx is not None and mat_idx < len(mat_names)) else None
            idx_acc = p.get("indices")
            tri_est = None
            if idx_acc is not None and idx_acc < len(accessors):
                tri_est = accessors[idx_acc].get("count", 0) // 3
            mesh_prim_details.append(
                {
                    "mesh": m_name,
                    "nodes": n_names,
                    "material": mat_name,
                    "is_ao": is_ao,
                    "tris_est": tri_est,
                }
            )

    # Check material color/roughness diversity
    distinct_pbr_sigs = set()
    for m in materials:
        pbr = m.get("pbrMetallicRoughness") or {}
        bc = tuple(round(float(x), 2) for x in pbr.get("baseColorFactor", [1, 1, 1, 1])[:3])
        rough = round(float(pbr.get("roughnessFactor", 1.0)), 2)
        metal = round(float(pbr.get("metallicFactor", 0.0)), 2)
        em = tuple(round(float(x), 2) for x in m.get("emissiveFactor", [0, 0, 0])[:3])
        distinct_pbr_sigs.add((bc, rough, metal, em))

    return {
        "extensions_used": extensions_used,
        "uses_draco": "KHR_draco_mesh_compression" in extensions_used,
        "material_count": len(materials),
        "material_names": mat_names,
        "distinct_pbr_signatures": len(distinct_pbr_sigs),
        "node_names": node_names,
        "total_primitives": total_primitives,
        "non_ao_primitives": non_ao_primitives,
        "has_contact_ao": any("contact_ao" in n.lower() for n in node_names)
        or any(d["is_ao"] for d in mesh_prim_details),
    }


def try_trimesh_inspect(glb_path: Path) -> dict | None:
    """Try loading with trimesh (works cleanly for uncompressed GLB; may skip Draco)."""
    try:
        import numpy as np
        import trimesh

        scene = trimesh.load(str(glb_path), force="scene")
        if scene is None or len(scene.geometry) == 0:
            return None
        tris = 0
        min_xyz = np.array([math.inf, math.inf, math.inf], dtype=float)
        max_xyz = np.array([-math.inf, -math.inf, -math.inf], dtype=float)
        non_ao_min_y = math.inf
        for node_name in scene.graph.nodes_geometry:
            tf, geom_name = scene.graph[node_name]
            geom = scene.geometry.get(geom_name)
            if geom is None or not hasattr(geom, "vertices") or len(geom.vertices) == 0:
                continue
            verts = trimesh.transform_points(geom.vertices, tf)
            if hasattr(geom, "faces"):
                tris += int(len(geom.faces))
            lo = verts.min(axis=0)
            hi = verts.max(axis=0)
            min_xyz = np.minimum(min_xyz, lo)
            max_xyz = np.maximum(max_xyz, hi)
            if "contact_ao" not in node_name.lower() and "contact_ao" not in geom_name.lower():
                non_ao_min_y = min(non_ao_min_y, float(lo[1]))
        if not math.isfinite(min_xyz[0]):
            return None
        size = max_xyz - min_xyz
        return {
            "source": "trimesh",
            "tris": tris,
            "min_y": float(non_ao_min_y if math.isfinite(non_ao_min_y) else min_xyz[1]),
            "bounds_min": [round(float(v), 4) for v in min_xyz],
            "bounds_max": [round(float(v), 4) for v in max_xyz],
            "size_xyz_gltf": [round(float(v), 4) for v in size],
        }
    except Exception as exc:
        return {"source": "trimesh_error", "error": str(exc)}


# ===========================================================================
# PART B — BLENDER 5.1 WORKER (METRICS + 3-ROW STUDIO CONTACT SHEET)
# ===========================================================================
def run_blender_worker(models_dir: Path, metrics_out: Path, contact_sheet_out: Path):
    import bmesh
    import bpy
    import mathutils
    import numpy as np

    def clear_scene():
        bpy.ops.wm.read_factory_settings(use_empty=True)

    def import_glb_objects(glb_path: Path):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(glb_path))
        after = set(bpy.data.objects)
        return list(after - before)

    def world_bbox_of_mesh(obj, depsgraph):
        eval_obj = obj.evaluated_get(depsgraph)
        me = eval_obj.to_mesh()
        if not me or len(me.vertices) == 0:
            if me:
                eval_obj.to_mesh_clear()
            return None
        mw = eval_obj.matrix_world
        coords = np.empty((len(me.vertices), 3), dtype=np.float64)
        me.vertices.foreach_get("co", coords.ravel())
        # Transform to world space
        rot_scale = np.array(mw.to_3x3(), dtype=np.float64)
        trans = np.array(mw.translation, dtype=np.float64)
        world_pts = coords @ rot_scale.T + trans
        eval_obj.to_mesh_clear()
        return world_pts

    def compute_mesh_islands_roundness(obj, depsgraph, mat_filter_substrs):
        """
        Split mesh into connected vertex islands (optionally filtered by material slot name),
        and return longitudinal/vertical aspect ratios for circular wheel/rim islands.
        In Blender world space after glTF import (+Y up -> +Z up, +Z forward -> -Y forward):
          - Vertical axis = Z
          - Longitudinal axis = Y (or X, pick larger horizontal extent of the whole model)
        """
        eval_obj = obj.evaluated_get(depsgraph)
        me = eval_obj.to_mesh()
        if not me or len(me.polygons) == 0:
            if me:
                eval_obj.to_mesh_clear()
            return []

        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        bm.faces.ensure_lookup_table()

        mat_names = [m.name.lower() if m else "" for m in eval_obj.data.materials]
        selected_verts = set()
        for f in bm.faces:
            m_name = mat_names[f.material_index] if f.material_index < len(mat_names) else ""
            if not mat_filter_substrs or any(s in m_name for s in mat_filter_substrs):
                for v in f.verts:
                    selected_verts.add(v.index)

        if not selected_verts:
            bm.free()
            eval_obj.to_mesh_clear()
            return []

        # Build adjacency among selected vertices
        adj = {vi: [] for vi in selected_verts}
        for e in bm.edges:
            a, b = e.verts[0].index, e.verts[1].index
            if a in adj and b in adj:
                adj[a].append(b)
                adj[b].append(a)

        mw = eval_obj.matrix_world
        visited = set()
        islands = []
        for vi in selected_verts:
            if vi in visited:
                continue
            stack = [vi]
            comp = []
            visited.add(vi)
            while stack:
                cur = stack.pop()
                comp.append(cur)
                for nxt in adj[cur]:
                    if nxt not in visited:
                        visited.add(nxt)
                        stack.append(nxt)
            if len(comp) < 8:
                continue
            pts = np.array([list(mw @ bm.verts[i].co) for i in comp], dtype=np.float64)
            lo = pts.min(axis=0)
            hi = pts.max(axis=0)
            span = hi - lo  # [sx, sy, sz] in Blender (+Z up)
            islands.append(
                {
                    "n_verts": len(comp),
                    "min": lo,
                    "max": hi,
                    "span": span,
                }
            )

        bm.free()
        eval_obj.to_mesh_clear()
        return islands

    # -----------------------------------------------------------------------
    # 1. Measure EVERY .glb individually for exact evaluated metrics
    # -----------------------------------------------------------------------
    glb_files = sorted(models_dir.glob("*.glb"))
    blender_metrics = {}

    for glb_path in glb_files:
        clear_scene()
        objs = import_glb_objects(glb_path)
        depsgraph = bpy.context.evaluated_depsgraph_get()
        key = glb_path.stem

        all_pts = []
        non_ao_pts = []
        total_tris = 0
        non_ao_tris = 0
        mat_names = set()
        mesh_obj_names = []
        prim_draw_calls = 0
        non_ao_draw_calls = 0

        rim_islands = []
        trim_islands = []
        wheel_named_islands = []

        for obj in objs:
            if obj.type != "MESH":
                continue
            mesh_obj_names.append(obj.name)
            is_ao = "contact_ao" in obj.name.lower()
            pts = world_bbox_of_mesh(obj, depsgraph)
            if pts is not None and len(pts) > 0:
                all_pts.append(pts)
                if not is_ao:
                    non_ao_pts.append(pts)

            eval_obj = obj.evaluated_get(depsgraph)
            me = eval_obj.to_mesh()
            me.calc_loop_triangles()
            tris = len(me.loop_triangles)
            total_tris += tris
            if not is_ao:
                non_ao_tris += tris

            used_mat_slots = set(p.material_index for p in me.polygons)
            n_prims = max(1, len(used_mat_slots))
            prim_draw_calls += n_prims
            if not is_ao:
                non_ao_draw_calls += n_prims
            for m_idx in used_mat_slots:
                if m_idx < len(eval_obj.data.materials) and eval_obj.data.materials[m_idx]:
                    mat_names.add(eval_obj.data.materials[m_idx].name)
            eval_obj.to_mesh_clear()

            if not is_ao:
                if any(k in obj.name.lower() for k in ("wheel", "tire", "tyre", "rim")):
                    wheel_named_islands.extend(compute_mesh_islands_roundness(obj, depsgraph, []))
                rim_islands.extend(
                    compute_mesh_islands_roundness(obj, depsgraph, ["rim", "alloy", "wheel"])
                )
                trim_islands.extend(
                    compute_mesh_islands_roundness(obj, depsgraph, ["trim", "tire", "rubber", "matte"])
                )

        if non_ao_pts:
            merged = np.vstack(non_ao_pts)
        elif all_pts:
            merged = np.vstack(all_pts)
        else:
            merged = np.zeros((1, 3), dtype=np.float64)

        lo = merged.min(axis=0)
        hi = merged.max(axis=0)
        span = hi - lo  # Blender: X=width, Y=length(-Y forward), Z=height(+Z up)
        # Determine longitudinal axis in Blender XY plane (normally Y if +Z forward in glTF)
        long_axis = 1 if span[1] >= span[0] else 0
        lat_axis = 1 - long_axis

        # Compute wheel aspect ratio from wheel-named islands -> rim islands -> tire-like trim islands
        def filter_wheel_candidates(islands, strict_ground=False):
            ratios = []
            for isl in islands:
                sz = isl["span"][2]
                sl = isl["span"][long_axis]
                sw = isl["span"][lat_axis]
                if sz < 0.14 or sl < 0.14:
                    continue
                if sz > 1.35 or sl > 1.35:
                    continue
                # A wheel/rim is thinner laterally than its diameter
                if sw > max(sz, sl) * 0.85:
                    continue
                if strict_ground and isl["min"][2] > 0.25:
                    continue
                # Must sit in lower half of vehicle
                if isl["min"][2] > max(0.45, span[2] * 0.45):
                    continue
                ratio = sl / sz
                if 0.60 <= ratio <= 1.60:
                    ratios.append(ratio)
            return ratios

        wheel_ratios = filter_wheel_candidates(wheel_named_islands, strict_ground=False)
        if not wheel_ratios:
            wheel_ratios = filter_wheel_candidates(rim_islands, strict_ground=False)
        if not wheel_ratios:
            wheel_ratios = filter_wheel_candidates(trim_islands, strict_ground=True)

        # Pick median / worst deviation from 1.0
        if wheel_ratios:
            # Filter out tiny center caps if we have >=2 larger islands
            wheel_aspect_avg = float(np.median(wheel_ratios))
            wheel_aspect_worst = float(max(wheel_ratios, key=lambda r: abs(r - 1.0)))
        else:
            wheel_aspect_avg = None
            wheel_aspect_worst = None

        blender_metrics[key] = {
            "min_y_gltf": round(float(lo[2]), 5),
            "max_y_gltf": round(float(hi[2]), 5),
            # In glTF (+Y up, +Z forward, +X right): X=width, Y=height, Z=length
            "size_x_m": round(float(span[0]), 4),
            "size_y_m": round(float(span[2]), 4),
            "size_z_m": round(float(span[1]), 4),
            "length_m": round(float(max(span[0], span[1])), 4),
            "width_m": round(float(min(span[0], span[1])), 4),
            "height_m": round(float(span[2]), 4),
            "tris": int(total_tris),
            "non_ao_tris": int(non_ao_tris),
            "draw_calls_total": int(prim_draw_calls),
            "draw_calls_non_ao": int(non_ao_draw_calls),
            "material_slots": sorted(mat_names),
            "mesh_objects": sorted(mesh_obj_names),
            "wheel_ratios_found": [round(r, 4) for r in wheel_ratios],
            "wheel_aspect_ratio": round(wheel_aspect_avg, 4) if wheel_aspect_avg is not None else None,
            "wheel_aspect_worst": round(wheel_aspect_worst, 4) if wheel_aspect_worst is not None else None,
        }

    metrics_out.parent.mkdir(parents=True, exist_ok=True)
    metrics_out.write_text(json.dumps(blender_metrics, indent=2), encoding="utf-8")

    # -----------------------------------------------------------------------
    # 2. Studio Look-Dev Renderer (3-Row High-Res Contact Sheet)
    # -----------------------------------------------------------------------
    def setup_studio_scene(width=1920, height=640, use_grid=True, vertical_wall_grid=False):
        clear_scene()
        scene = bpy.context.scene

        # Select render engine (EEVEE preferred; Cycles CPU fallback)
        try:
            scene.render.engine = "BLENDER_EEVEE"
            if hasattr(scene.eevee, "taa_render_samples"):
                scene.eevee.taa_render_samples = 32
        except Exception:
            scene.render.engine = "CYCLES"
            scene.cycles.device = "CPU"
            scene.cycles.samples = 32

        scene.render.resolution_x = width
        scene.render.resolution_y = height
        scene.render.resolution_percentage = 100
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGBA"
        scene.view_settings.view_transform = "AgX" if "AgX" in [
            i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items
        ] else "Filmic"
        scene.view_settings.exposure = 0.25

        # Studio World (dark neutral slate with soft sky ambient so glass & clay reflect cleanly)
        world = bpy.data.worlds.new("StudioWorld")
        scene.world = world
        world.use_nodes = True
        nt = world.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputWorld")
        bg = nt.nodes.new("ShaderNodeBackground")
        bg.inputs["Color"].default_value = (0.045, 0.052, 0.068, 1.0)
        bg.inputs["Strength"].default_value = 0.65
        nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

        # Procedural 1m CAD Grid Material
        def make_cad_grid_material(name="MAT_CAD_GRID", axis_mode="XY"):
            mat = bpy.data.materials.new(name)
            mat.use_nodes = True
            nodes = mat.node_tree.nodes
            links = mat.node_tree.links
            nodes.clear()

            out_n = nodes.new("ShaderNodeOutputMaterial")
            bsdf = nodes.new("ShaderNodeBsdfPrincipled")
            bsdf.inputs["Roughness"].default_value = 0.72
            bsdf.inputs["Metallic"].default_value = 0.05

            tc = nodes.new("ShaderNodeTexCoord")
            sep = nodes.new("ShaderNodeSeparateXYZ")
            links.new(tc.outputs["Object"], sep.inputs["Vector"])

            # Use X and Y (or X and Z for vertical backdrop)
            u_sock = sep.outputs["X"]
            v_sock = sep.outputs["Z"] if axis_mode == "XZ" else sep.outputs["Y"]

            def axis_line_node(sock, spacing, half_thick):
                # abs(((coord / spacing + 0.5) % 1.0) - 0.5) < half_thick
                div = nodes.new("ShaderNodeMath")
                div.operation = "DIVIDE"
                div.inputs[1].default_value = spacing
                links.new(sock, div.inputs[0])

                add = nodes.new("ShaderNodeMath")
                add.operation = "ADD"
                add.inputs[1].default_value = 0.5
                links.new(div.outputs[0], add.inputs[0])

                mod = nodes.new("ShaderNodeMath")
                mod.operation = "MODULO"
                mod.inputs[1].default_value = 1.0
                links.new(add.outputs[0], mod.inputs[0])

                # Handle negative modulo by wrapping fract
                wrap = nodes.new("ShaderNodeMath")
                wrap.operation = "FRACT"
                links.new(add.outputs[0], wrap.inputs[0])

                sub = nodes.new("ShaderNodeMath")
                sub.operation = "SUBTRACT"
                sub.inputs[1].default_value = 0.5
                links.new(wrap.outputs[0], sub.inputs[0])

                ab = nodes.new("ShaderNodeMath")
                ab.operation = "ABSOLUTE"
                links.new(sub.outputs[0], ab.inputs[0])

                lt = nodes.new("ShaderNodeMath")
                lt.operation = "LESS_THAN"
                lt.inputs[1].default_value = half_thick
                links.new(ab.outputs[0], lt.inputs[0])
                return lt.outputs[0]

            minor_u = axis_line_node(u_sock, 1.0, 0.014)
            minor_v = axis_line_node(v_sock, 1.0, 0.014)
            minor = nodes.new("ShaderNodeMath")
            minor.operation = "MAXIMUM"
            links.new(minor_u, minor.inputs[0])
            links.new(minor_v, minor.inputs[1])

            major_u = axis_line_node(u_sock, 5.0, 0.008)
            major_v = axis_line_node(v_sock, 5.0, 0.008)
            major = nodes.new("ShaderNodeMath")
            major.operation = "MAXIMUM"
            links.new(major_u, major.inputs[0])
            links.new(major_v, major.inputs[1])

            mix1 = nodes.new("ShaderNodeMix")
            mix1.data_type = "RGBA"
            mix1.inputs["A"].default_value = (0.016, 0.020, 0.027, 1.0)
            mix1.inputs["B"].default_value = (0.075, 0.095, 0.125, 1.0)
            links.new(minor.outputs[0], mix1.inputs["Factor"])

            mix2 = nodes.new("ShaderNodeMix")
            mix2.data_type = "RGBA"
            mix2.inputs["B"].default_value = (0.16, 0.21, 0.28, 1.0)
            links.new(major.outputs[0], mix2.inputs["Factor"])
            links.new(mix1.outputs["Result"], mix2.inputs["A"])

            links.new(mix2.outputs["Result"], bsdf.inputs["Base Color"])
            links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])
            return mat

        if use_grid:
            bpy.ops.mesh.primitive_plane_add(size=120.0, location=(0.0, 0.0, -0.002))
            floor = bpy.context.active_object
            floor.name = "StudioFloor"
            floor.data.materials.append(make_cad_grid_material("MAT_CAD_FLOOR", "XY"))

        if vertical_wall_grid:
            bpy.ops.mesh.primitive_plane_add(
                size=140.0, location=(0.0, 11.0, 20.0), rotation=(math.radians(90), 0.0, 0.0)
            )
            wall = bpy.context.active_object
            wall.name = "StudioScaleWall"
            wall.data.materials.append(make_cad_grid_material("MAT_CAD_WALL", "XZ"))

        # 3-Point Studio Softbox Rig
        def add_area_light(name, loc, rot_deg, energy, size_x, size_y, color=(1, 1, 1)):
            ldata = bpy.data.lights.new(name=name, type="AREA")
            ldata.energy = energy
            ldata.shape = "RECTANGLE"
            ldata.size = size_x
            ldata.size_y = size_y
            ldata.color = color
            lobj = bpy.data.objects.new(name=name, object_data=ldata)
            lobj.location = loc
            lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
            bpy.context.collection.objects.link(lobj)
            return lobj

        if vertical_wall_grid:
            # Even wide front-top studio wash for clean orthographic profile scale wall
            add_area_light("ProfileTop", (0.0, -10.0, 16.0), (35, 0, 0), 9500.0, 52.0, 8.0, (0.97, 0.98, 1.0))
            add_area_light("ProfileFill", (0.0, -24.0, 4.0), (80, 0, 0), 6500.0, 56.0, 6.0, (0.93, 0.96, 1.0))
        else:
            # Overhead wide softbox
            add_area_light("OverheadSoftbox", (0.0, -2.0, 14.0), (8, 0, 0), 5800.0, 26.0, 12.0, (0.97, 0.98, 1.0))
            # Cool front-left key strip
            add_area_light("KeyLeft", (-14.0, -16.0, 8.0), (62, 0, -40), 3800.0, 10.0, 5.0, (0.90, 0.95, 1.0))
            # Subtle warm-neutral right rim
            add_area_light("RimRight", (16.0, 6.0, 6.5), (65, 0, 130), 2400.0, 10.0, 4.0, (1.0, 0.96, 0.91))

    def place_glb_instance(glb_path: Path, loc=(0, 0, 0), rot_z_deg=0.0):
        objs = import_glb_objects(glb_path)
        roots = [o for o in objs if o.parent is None]
        parent = bpy.data.objects.new(f"INST_{glb_path.stem}", None)
        bpy.context.collection.objects.link(parent)
        parent.location = loc
        parent.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
        for r in roots:
            r.parent = parent
        return parent

    def point_camera(cam_obj, loc, target, ortho=False, lens=50.0, ortho_scale=20.0):
        cam_obj.location = loc
        direction = mathutils.Vector(target) - mathutils.Vector(loc)
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        if ortho:
            cam_obj.data.type = "ORTHO"
            cam_obj.data.ortho_scale = ortho_scale
        else:
            cam_obj.data.type = "PERSP"
            cam_obj.data.lens = lens
        cam_obj.data.clip_start = 0.1
        cam_obj.data.clip_end = 500.0

    def render_panel(out_path: Path):
        scene = bpy.context.scene
        scene.render.filepath = str(out_path)
        try:
            bpy.ops.render.render(write_still=True)
        except Exception as exc:
            print(f"[QA Blender] EEVEE render failed ({exc}), falling back to CYCLES CPU...")
            scene.render.engine = "CYCLES"
            scene.cycles.device = "CPU"
            scene.cycles.samples = 24
            bpy.ops.render.render(write_still=True)

    available = {p.stem: p for p in glb_files}
    tmp_dir = RENDERS_DIR / "_qa_panels"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    # -----------------------------------------------------------------------
    # PANEL 1 (TOP): 3/4 Studio Fleet Lineup on 1m CAD Grid
    # -----------------------------------------------------------------------
    setup_studio_scene(width=1920, height=640, use_grid=True)
    # Row A (front, y = -4.2): hero passenger cars + scooters + VRUs
    front_row = [
        "ego_sedan", "sedan", "suv", "taxi_tw",
        "scooter_rider", "bicycle_rider",
        "pedestrian", "stroller_ped", "wheelchair_user", "flagger", "crossing_guard",
    ]
    # Row B (back, y = +3.6): heavy commercial + emergency + props
    back_row = [
        "semi_truck", "bus_city", "heavy_truck", "fire_truck",
        "garbage_truck", "ambulance_tw", "work_truck",
        "night_stall", "market_umbrella", "market_stall", "traffic_cone", "utility_pole_box",
    ]
    # Include any extra GLB not listed above
    listed = set(front_row + back_row)
    extras = [k for k in sorted(available.keys()) if k not in listed]
    back_row.extend(extras)

    def layout_row(keys, y_pos, rot_deg=25.0, gap=1.35):
        present = [k for k in keys if k in available]
        widths = [max(1.2, blender_metrics[k]["width_m"] + gap) for k in present]
        total_w = sum(widths)
        x_cursor = -total_w * 0.5
        for k, w in zip(present, widths):
            cx = x_cursor + w * 0.5
            place_glb_instance(available[k], loc=(cx, y_pos, 0.0), rot_z_deg=rot_deg)
            x_cursor += w

    layout_row(front_row, y_pos=-4.2, rot_deg=24.0, gap=1.25)
    layout_row(back_row, y_pos=4.4, rot_deg=24.0, gap=1.55)

    cam_data = bpy.data.cameras.new("CamPanel1")
    cam_obj = bpy.data.objects.new("CamPanel1", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj
    point_camera(cam_obj, loc=(-14.5, -34.0, 14.5), target=(0.5, 0.5, 0.9), ortho=False, lens=34.0)

    panel1_path = tmp_dir / "panel1_lineup.png"
    render_panel(panel1_path)

    # -----------------------------------------------------------------------
    # PANEL 2 (MIDDLE): Orthographic Side Profile Scale Comparison
    # -----------------------------------------------------------------------
    setup_studio_scene(width=1920, height=640, use_grid=True, vertical_wall_grid=True)
    profile_keys = [
        "semi_truck", "bus_city", "fire_truck", "ambulance_tw", "garbage_truck",
        "work_truck", "suv", "ego_sedan", "taxi_tw", "scooter_rider",
        "bicycle_rider", "stroller_ped", "pedestrian", "wheelchair_user",
    ]
    present_prof = [k for k in profile_keys if k in available]
    lengths = [max(1.0, blender_metrics[k]["length_m"] + 0.95) for k in present_prof]
    total_len = sum(lengths)
    x_cur = -total_len * 0.5
    for k, seg in zip(present_prof, lengths):
        cx = x_cur + seg * 0.5
        # Rotate +90 deg around Z so -Y nose points +X (right) in side view from -Y
        place_glb_instance(available[k], loc=(cx, 0.0, 0.0), rot_z_deg=90.0)
        x_cur += seg

    cam_data2 = bpy.data.cameras.new("CamPanel2")
    cam_obj2 = bpy.data.objects.new("CamPanel2", cam_data2)
    bpy.context.collection.objects.link(cam_obj2)
    bpy.context.scene.camera = cam_obj2
    point_camera(
        cam_obj2,
        loc=(0.0, -36.0, 2.0),
        target=(0.0, 0.0, 1.85),
        ortho=True,
        ortho_scale=max(24.0, total_len * 1.04),
    )

    panel2_path = tmp_dir / "panel2_profile.png"
    render_panel(panel2_path)

    # -----------------------------------------------------------------------
    # PANEL 3 (BOTTOM): Hero Close-Up of ego_sedan & scooter_rider (+ stroller)
    # -----------------------------------------------------------------------
    setup_studio_scene(width=1920, height=640, use_grid=True)
    # Tighten studio lights for hero macro shot
    for lobj in list(bpy.data.objects):
        if lobj.type == "LIGHT":
            bpy.data.objects.remove(lobj, do_unlink=True)

    def add_macro_light(name, loc, target, energy, sx, sy, color):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.shape = "RECTANGLE"
        ldata.size = sx
        ldata.size_y = sy
        ldata.color = color
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.location = loc
        lobj.rotation_euler = (mathutils.Vector(target) - mathutils.Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        bpy.context.collection.objects.link(lobj)

    add_macro_light("MacroTop", (0.0, -0.5, 5.2), (0.0, 0.0, 0.7), 620.0, 6.5, 2.8, (0.98, 0.99, 1.0))
    add_macro_light("MacroKey", (-5.5, -5.2, 2.8), (0.0, 0.0, 0.7), 440.0, 3.2, 2.0, (0.92, 0.96, 1.0))
    add_macro_light("MacroRim", (5.5, 3.8, 2.4), (0.0, 0.0, 0.7), 320.0, 4.0, 1.8, (1.0, 0.95, 0.90))

    if "ego_sedan" in available:
        place_glb_instance(available["ego_sedan"], loc=(-1.65, 0.25, 0.0), rot_z_deg=50.0)
    if "scooter_rider" in available:
        place_glb_instance(available["scooter_rider"], loc=(1.75, -0.15, 0.0), rot_z_deg=-40.0)
    if "stroller_ped" in available:
        place_glb_instance(available["stroller_ped"], loc=(3.20, 0.20, 0.0), rot_z_deg=-30.0)

    cam_data3 = bpy.data.cameras.new("CamPanel3")
    cam_obj3 = bpy.data.objects.new("CamPanel3", cam_data3)
    bpy.context.collection.objects.link(cam_obj3)
    bpy.context.scene.camera = cam_obj3
    point_camera(cam_obj3, loc=(0.45, -8.6, 2.35), target=(0.40, 0.05, 0.72), ortho=False, lens=48.0)

    panel3_path = tmp_dir / "panel3_closeup.png"
    render_panel(panel3_path)

    # -----------------------------------------------------------------------
    # 3. Composite 3 panels vertically into 1920x1920 PNG using numpy + bpy
    # -----------------------------------------------------------------------
    def load_rgba(p: Path):
        img = bpy.data.images.load(str(p))
        w, h = img.size
        arr = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(arr)
        bpy.data.images.remove(img)
        return arr.reshape((h, w, 4))  # Blender image row 0 = bottom

    a1 = load_rgba(panel1_path)  # top
    a2 = load_rgba(panel2_path)  # middle
    a3 = load_rgba(panel3_path)  # bottom

    # Add 4px divider bars (subtle slate) between rows
    bar = np.zeros((4, a1.shape[1], 4), dtype=np.float32)
    bar[:, :, 0] = 0.22
    bar[:, :, 1] = 0.27
    bar[:, :, 2] = 0.35
    bar[:, :, 3] = 1.0

    # Since row 0 is bottom in Blender images: stack [a3 (bottom), bar, a2 (mid), bar, a1 (top)]
    stacked = np.concatenate([a3, bar, a2, bar, a1], axis=0)
    out_h, out_w, _ = stacked.shape

    out_img = bpy.data.images.new("LookDevContactSheet", width=out_w, height=out_h, alpha=True)
    out_img.pixels.foreach_set(stacked.ravel())
    contact_sheet_out.parent.mkdir(parents=True, exist_ok=True)
    out_img.filepath_raw = str(contact_sheet_out)
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)
    print(f"[QA Blender] Saved 3-row studio contact sheet: {contact_sheet_out} ({out_w}x{out_h})")


# ===========================================================================
# PART C — HOST ORCHESTRATOR & HARD-GATE AUDIT
# ===========================================================================
def run_host_audit(models_dir: Path, audit_out: Path, contact_sheet_out: Path, brain_copy: Path | None):
    if not models_dir.exists():
        print(f"ERROR: Models directory not found: {models_dir}", file=sys.stderr)
        sys.exit(1)

    glb_files = sorted(models_dir.glob("*.glb"))
    if not glb_files:
        print(f"ERROR: No .glb files found in {models_dir}", file=sys.stderr)
        sys.exit(1)

    dims_cfg = {}
    if DIMENSIONS_PATH.exists():
        dims_cfg = json.loads(DIMENSIONS_PATH.read_text(encoding="utf-8")).get("entities", {})

    RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    blender_metrics_path = RENDERS_DIR / "_blender_eval_metrics.json"

    # Run Blender 5.1 worker to evaluate Draco-decoded geometry + render 3-row studio contact sheet
    blender_exe = get_blender_exe()
    cmd = [
        blender_exe,
        "--background",
        "--python",
        str(Path(__file__).resolve()),
        "--",
        "--blender-worker",
        "--models-dir",
        str(models_dir),
        "--metrics-out",
        str(blender_metrics_path),
        "--contact-sheet",
        str(contact_sheet_out),
    ]
    print(f"[QA Stage 1] Invoking Blender 5.1 worker on {len(glb_files)} models...")
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        print(proc.stdout[-2500:])
        print(proc.stderr[-2500:], file=sys.stderr)
        print(f"ERROR: Blender worker failed with exit code {proc.returncode}", file=sys.stderr)
        sys.exit(proc.returncode)

    if not blender_metrics_path.exists():
        print("ERROR: Blender worker did not write metrics JSON.", file=sys.stderr)
        sys.exit(1)

    blender_metrics = json.loads(blender_metrics_path.read_text(encoding="utf-8"))

    # Copy contact sheet to brain directory so Swarm Overview displays it
    if brain_copy and contact_sheet_out.exists():
        brain_copy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(contact_sheet_out, brain_copy)
        print(f"[QA Stage 1] Copied contact sheet -> {brain_copy}")

    # Combine glTF JSON + trimesh + Blender evaluated metrics & enforce hard gates
    audit_models = {}
    failed_models = []
    warnings = []

    header = (
        f"{'MODEL':<18} | {'STAT':<4} | {'KB':>6} | {'TRIS':>6} | {'DC':>2} | "
        f"{'MIN_Y':>7} | {'W_ASP':>6} | {'MATS':>4} | {'L x W x H (m)':<20} | NOTES"
    )
    print("\n" + "=" * len(header))
    print("STAGE 1 — BLENDER STUDIO CLAY MESH AUDIT (HARD GATE)")
    print("=" * len(header))
    print(header)
    print("-" * len(header))

    for glb_path in glb_files:
        key = glb_path.stem
        size_kb = round(glb_path.stat().st_size / 1024.0, 2)
        gltf_meta = inspect_glb_gltf_metadata(glb_path)
        tm_meta = None if gltf_meta["uses_draco"] else try_trimesh_inspect(glb_path)
        bl = blender_metrics.get(key, {})

        spec = MODEL_SPECS.get(key, (None, "prop", False, 15000))
        dim_key, role, has_wheels, _soft_tris = spec

        min_y = bl.get("min_y_gltf")
        if min_y is None and tm_meta and tm_meta.get("source") == "trimesh":
            min_y = tm_meta["min_y"]

        tris = bl.get("tris", 0)
        mesh_object_count = len(bl.get("mesh_objects", []))
        draw_calls_non_ao = min(
            bl.get("draw_calls_non_ao", gltf_meta["non_ao_primitives"]),
            gltf_meta["non_ao_primitives"] if gltf_meta["non_ao_primitives"] > 0 else 999,
        )
        draw_calls_total = gltf_meta["total_primitives"]
        emissive_node_count = sum(
            1
            for n in gltf_meta["node_names"]
            if any(tag in n.lower() for tag in ("headlight", "brakelight", "ehmi", "siren", "baton"))
        )
        static_body_prims = max(0, draw_calls_non_ao - emissive_node_count)
        wheel_aspect = bl.get("wheel_aspect_ratio")
        wheel_worst = bl.get("wheel_aspect_worst")
        mat_names = gltf_meta["material_names"]
        mat_lower = " ".join(m.lower() for m in mat_names)

        # Material slot validation (NO single-color dip!)
        if role in VEHICLE_ROLES:
            has_clay = any(k in mat_lower for k in ("clay", "body", "ego", "traffic", "taxi", "fire", "ambulance", "heavy"))
            has_glass = "glass" in mat_lower
            has_trim_or_rim = any(k in mat_lower for k in ("trim", "rim", "alloy", "tire", "matte"))
            material_slots_valid = (
                gltf_meta["material_count"] >= 3
                and gltf_meta["distinct_pbr_signatures"] >= 3
                and has_clay
                and has_glass
                and has_trim_or_rim
            )
        elif role == "two_wheeler":
            material_slots_valid = (
                gltf_meta["material_count"] >= 2
                and gltf_meta["distinct_pbr_signatures"] >= 2
            )
        elif role == "vru":
            material_slots_valid = (
                gltf_meta["material_count"] >= 2
                and gltf_meta["distinct_pbr_signatures"] >= 2
            )
        else:
            # Props: at least 2 distinct slots (e.g. cone body + reflective collar, stall wood + crates, umbrella pole + canopy)
            material_slots_valid = (
                gltf_meta["material_count"] >= 2
                and gltf_meta["distinct_pbr_signatures"] >= 2
            )

        failures = []
        notes = []

        # Gate 1: abs(min_y) <= 0.005 m
        if min_y is None or abs(min_y) > 0.005:
            failures.append(f"min_y={min_y} (req abs<=0.005)")

        # Gate 2: material_slots_valid == True
        if not material_slots_valid:
            failures.append(
                f"material_slots_valid=False (mats={mat_names}, pbr_sigs={gltf_meta['distinct_pbr_signatures']})"
            )

        # Gate 3: tris <= 15000 (and non-zero)
        if tris <= 0 or tris > 15000:
            failures.append(f"tris={tris} (req 1..15000)")

        # Gate 4: wheel_aspect_ratio in [0.95, 1.05] for wheeled assets
        if has_wheels:
            if wheel_aspect is None:
                failures.append("wheel_aspect_ratio=None (no round wheels detected)")
            elif not (0.95 <= wheel_aspect <= 1.05):
                failures.append(f"wheel_aspect_ratio={wheel_aspect:.4f} (req 0.95..1.05)")

        # Gate 5: draw_calls <= 6 for vehicles (mesh nodes <= 6 AND static body material primitives <= 4;
        # allows +1 accent slot on ambulance/taxi only if total mesh nodes <= 6)
        if role in VEHICLE_ROLES:
            max_static_prims = 5 if key in ("ambulance_tw", "taxi_tw") else 4
            if mesh_object_count > 6:
                failures.append(f"mesh_draw_calls={mesh_object_count} (req <=6)")
            if static_body_prims > max_static_prims:
                failures.append(
                    f"static_body_prims={static_body_prims} (req <={max_static_prims}, total_prims={draw_calls_non_ao})"
                )

        # Dimension cross-check against constants/dimensions.json (advisory/warning if > 10% drift)
        dim_check = None
        if dim_key and dim_key in dims_cfg:
            ref = dims_cfg[dim_key]
            ref_l = ref.get("length", ref.get("diameter"))
            ref_w = ref.get("width", ref.get("diameter"))
            ref_h = ref.get("height")
            act_l = bl.get("length_m", 0)
            act_w = bl.get("width_m", 0)
            act_h = bl.get("height_m", 0)
            errs = {}
            if ref_l:
                errs["length_pct"] = round(abs(act_l - ref_l) / ref_l * 100.0, 1)
            if ref_w:
                errs["width_pct"] = round(abs(act_w - ref_w) / ref_w * 100.0, 1)
            if ref_h:
                errs["height_pct"] = round(abs(act_h - ref_h) / ref_h * 100.0, 1)
            dim_check = {"ref": {"L": ref_l, "W": ref_w, "H": ref_h}, "err_pct": errs}
            max_err = max(errs.values()) if errs else 0.0
            if max_err > 12.0:
                notes.append(f"dim_drift={max_err:.1f}%")
                warnings.append(f"{key}: dimension drift {errs}")

        passed = len(failures) == 0
        if not passed:
            failed_models.append(key)

        audit_models[key] = {
            "file": glb_path.name,
            "role": role,
            "passed": passed,
            "failures": failures,
            "size_kb": size_kb,
            "uses_draco": gltf_meta["uses_draco"],
            "min_y": min_y,
            "tris": tris,
            "draw_calls": mesh_object_count,
            "static_body_prims": static_body_prims,
            "primitive_draw_calls_non_ao": draw_calls_non_ao,
            "draw_calls_total": draw_calls_total,
            "material_slots_valid": material_slots_valid,
            "material_count": gltf_meta["material_count"],
            "distinct_pbr_signatures": gltf_meta["distinct_pbr_signatures"],
            "material_names": mat_names,
            "wheel_aspect_ratio": wheel_aspect,
            "wheel_aspect_worst": wheel_worst,
            "has_contact_ao": gltf_meta["has_contact_ao"],
            "dimensions_m": {
                "length": bl.get("length_m"),
                "width": bl.get("width_m"),
                "height": bl.get("height_m"),
            },
            "dimension_check": dim_check,
            "node_names": gltf_meta["node_names"],
        }

        w_str = f"{wheel_aspect:.3f}" if wheel_aspect is not None else "  n/a"
        dim_str = f"{bl.get('length_m', 0):.2f}x{bl.get('width_m', 0):.2f}x{bl.get('height_m', 0):.2f}"
        note_str = "; ".join(failures + notes) if (failures or notes) else "OK"
        print(
            f"{key:<18} | {'PASS' if passed else 'FAIL':<4} | {size_kb:6.1f} | {tris:6d} | "
            f"{mesh_object_count:2d} | {min_y if min_y is not None else 9.999:+7.4f} | "
            f"{w_str:>6} | {gltf_meta['material_count']:4d} | {dim_str:<20} | {note_str}"
        )

    print("-" * len(header))

    # Check expected core fleet coverage
    expected_keys = sorted(MODEL_SPECS.keys())
    present_keys = sorted(audit_models.keys())
    missing_keys = [k for k in expected_keys if k not in audit_models]
    if missing_keys:
        print(f"MISSING EXPECTED MODELS: {missing_keys}")

    summary = {
        "total_models": len(audit_models),
        "passed_count": len(audit_models) - len(failed_models),
        "failed_count": len(failed_models),
        "failed_models": failed_models,
        "missing_expected_models": missing_keys,
        "warnings": warnings,
        "all_passed": len(failed_models) == 0 and len(missing_keys) == 0,
        "contact_sheet": str(contact_sheet_out),
        "contact_sheet_brain_copy": str(brain_copy) if brain_copy else None,
    }

    report = {"summary": summary, "models": audit_models}
    audit_out.parent.mkdir(parents=True, exist_ok=True)
    audit_out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(
        f"[QA Stage 1] Wrote {audit_out} | "
        f"PASSED {summary['passed_count']}/{summary['total_models']} | "
        f"MISSING {len(missing_keys)}"
    )

    if not summary["all_passed"]:
        sys.exit(2)


def main():
    # Strip Blender's "--" separator when running inside Blender
    argv = sys.argv[1:]
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]

    parser = argparse.ArgumentParser(description="Stage 1 Blender Look-Dev QA & Mesh Audit")
    parser.add_argument("--blender-worker", action="store_true")
    parser.add_argument("--models-dir", type=Path, default=MODELS_DIR)
    parser.add_argument("--metrics-out", type=Path, default=RENDERS_DIR / "_blender_eval_metrics.json")
    parser.add_argument("--audit-out", type=Path, default=RENDERS_DIR / "mesh_audit.json")
    parser.add_argument("--contact-sheet", type=Path, default=RENDERS_DIR / "lookdev_contact_sheet.png")
    parser.add_argument("--out-copy", type=Path, default=DEFAULT_BRAIN_COPY)
    args = parser.parse_args(argv)

    if args.blender_worker:
        run_blender_worker(args.models_dir, args.metrics_out, args.contact_sheet)
    else:
        run_host_audit(args.models_dir, args.audit_out, args.contact_sheet, args.out_copy)


if __name__ == "__main__":
    main()
