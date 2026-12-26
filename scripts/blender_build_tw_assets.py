"""
Blender 5.1 Headless Subdivision-Surface Studio Asset Builder for Taiwan TAD-40 Simulator.

Generates all 23 raw multi-object glTF 2.0 (.glb) assets into d:/TAD/assets_raw/tw_sculpted/
strictly aligned to d:/TAD/constants/dimensions.json (1:1 meters) and target triangle budgets.

Coordinate convention:
  - In Blender: +Z up, -Y forward (nose at -L/2, tail at +L/2), min_z = 0.000m.
  - Exported with export_yup=True -> glTF 2.0 standard: +Y up, +Z forward, min_y = 0.000m.

Semantic material & submesh names (contract with blender_asset_factory.py):
  Materials:
    body_ego, body_traffic, body_taxi, body_ambulance, body_fire, body_heavy,
    body_accent, body_accent_alt, glass, trim, rim,
    mesh_headlight, mesh_brakelight, mesh_ehmi, mesh_siren_red, mesh_siren_blue, mesh_baton
  Independent emissive object names:
    mesh_headlight, mesh_brakelight, mesh_ehmi, mesh_siren_red, mesh_siren_blue, mesh_baton
"""

import bpy
import bmesh
import math
import os
import json
from mathutils import Vector, Matrix

ROOT_DIR = r"d:\TAD"
DIMS_PATH = os.path.join(ROOT_DIR, "constants", "dimensions.json")
OUT_DIR = os.path.join(ROOT_DIR, "assets_raw", "tw_sculpted")

with open(DIMS_PATH, "r", encoding="utf-8") as f:
    DIMS = json.load(f)["entities"]


# ---------------------------------------------------------------------------
# Scene & Material Helpers
# ---------------------------------------------------------------------------

MAT_SPECS = {
    "body_ego":        ((0.92, 0.94, 0.96, 1.0), 0.36, 0.05, 0.45, 0.0),
    "body_traffic":    ((0.72, 0.75, 0.80, 1.0), 0.52, 0.06, 0.20, 0.0),
    "body_taxi":       ((0.83, 0.71, 0.35, 1.0), 0.46, 0.05, 0.25, 0.0),
    "body_ambulance":  ((0.93, 0.95, 0.97, 1.0), 0.40, 0.05, 0.35, 0.0),
    "body_fire":       ((0.72, 0.23, 0.21, 1.0), 0.42, 0.06, 0.35, 0.0),
    "body_heavy":      ((0.62, 0.66, 0.71, 1.0), 0.56, 0.06, 0.16, 0.0),
    "body_accent":     ((0.78, 0.46, 0.34, 1.0), 0.58, 0.04, 0.12, 0.0),
    "body_accent_alt": ((0.88, 0.86, 0.82, 1.0), 0.54, 0.04, 0.14, 0.0),
    "glass":           ((0.08, 0.10, 0.13, 1.0), 0.08, 0.15, 0.80, 0.0),
    "trim":            ((0.10, 0.11, 0.13, 1.0), 0.84, 0.02, 0.00, 0.0),
    "rim":             ((0.30, 0.33, 0.38, 1.0), 0.30, 0.78, 0.20, 0.0),
    "mesh_headlight":  ((0.98, 0.99, 1.00, 1.0), 0.12, 0.00, 0.40, 2.0),
    "mesh_brakelight": ((0.95, 0.14, 0.12, 1.0), 0.18, 0.00, 0.40, 2.0),
    "mesh_ehmi":       ((0.96, 0.65, 0.23, 1.0), 0.16, 0.00, 0.30, 2.2),
    "mesh_siren_red":  ((0.98, 0.12, 0.12, 1.0), 0.14, 0.00, 0.50, 2.5),
    "mesh_siren_blue": ((0.14, 0.44, 0.98, 1.0), 0.14, 0.00, 0.50, 2.5),
    "mesh_baton":      ((0.98, 0.28, 0.16, 1.0), 0.25, 0.00, 0.20, 2.2),
}


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = {}
    for name, (rgba, rough, metal, coat, emit) in MAT_SPECS.items():
        m = bpy.data.materials.new(name=name)
        bsdf = m.node_tree.nodes.get("Principled BSDF") if m.node_tree else None
        if bsdf is None:
            m.use_nodes = True
            bsdf = m.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = rgba
            bsdf.inputs["Roughness"].default_value = rough
            bsdf.inputs["Metallic"].default_value = metal
            if "Coat Weight" in bsdf.inputs:
                bsdf.inputs["Coat Weight"].default_value = coat
            if emit > 0.0 and "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = rgba
                bsdf.inputs["Emission Strength"].default_value = emit
        mats[name] = m
    return mats


def get_mat(name):
    return bpy.data.materials[name]


def link_obj(obj):
    bpy.context.collection.objects.link(obj)
    return obj


def make_mesh_obj(name, bm, mat_names, subsurf_levels=0, mirror_x=False, smooth_angle=35.0, bevel_width=0.0, bevel_segments=2):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj)

    if isinstance(mat_names, str):
        mat_names = [mat_names]
    for mn in mat_names:
        obj.data.materials.append(get_mat(mn))

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    if mirror_x:
        m = obj.modifiers.new("Mirror", "MIRROR")
        m.use_axis = (True, False, False)
        m.use_clip = True
        m.merge_threshold = 0.002
        bpy.ops.object.modifier_apply(modifier=m.name)

    if bevel_width > 0.0:
        bv = obj.modifiers.new("Bevel", "BEVEL")
        bv.width = bevel_width
        bv.segments = bevel_segments
        bv.limit_method = "ANGLE"
        bv.angle_limit = math.radians(32.0)
        bpy.ops.object.modifier_apply(modifier=bv.name)

    if subsurf_levels > 0:
        ss = obj.modifiers.new("Subsurf", "SUBSURF")
        ss.levels = subsurf_levels
        ss.render_levels = subsurf_levels
        bpy.ops.object.modifier_apply(modifier=ss.name)

    apply_studio_normals(obj, smooth_angle)
    return obj


def apply_studio_normals(obj, angle_deg=35.0):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle_deg))
    wn = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
    wn.keep_sharp = True
    bpy.ops.object.modifier_apply(modifier=wn.name)


def finalize_and_export(asset_name, target_ground_z=0.0):
    """Apply transforms, ground min_z precisely to 0.000, center X=0, Y=0, export GLB."""
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not objs:
        raise RuntimeError(f"No mesh objects for {asset_name}")

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    for o in objs:
        for v in o.data.vertices:
            co = v.co
            if co.x < min_x: min_x = co.x
            if co.x > max_x: max_x = co.x
            if co.y < min_y: min_y = co.y
            if co.y > max_y: max_y = co.y
            if co.z < min_z: min_z = co.z
            if co.z > max_z: max_z = co.z

    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)
    dz = target_ground_z - min_z

    shift = Vector((-cx, -cy, dz))
    for o in objs:
        for v in o.data.vertices:
            v.co += shift
        o.data.update()

    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{asset_name}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=False,
    )

    tris = 0
    for o in objs:
        o.data.calc_loop_triangles()
        tris += len(o.data.loop_triangles)
    w = max_x - min_x
    l = max_y - min_y
    h = max_z - min_z
    print(f"[BUILT] {asset_name:18s} | W={w:.3f} L={l:.3f} H={h:.3f} | tris={tris:5d} | objs={len(objs)}")


# ---------------------------------------------------------------------------
# Primitive Sculpting Building Blocks
# ---------------------------------------------------------------------------

def add_beveled_box(bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0)):
    sx, sy, sz = size
    mat = Matrix.Translation(Vector(center))
    if any(abs(a) > 1e-6 for a in rot_euler):
        mat = mat @ Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(rot_euler[1], 4, "Y") @ Matrix.Rotation(rot_euler[0], 4, "X")
    mat = mat @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    vset = set(ret["verts"])
    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_idx
    return ret["verts"]


def add_cylinder_between(bm, p1, p2, r1, r2=None, segs=10, mat_idx=0, cap_ends=True):
    if r2 is None:
        r2 = r1
    p1 = Vector(p1)
    p2 = Vector(p2)
    diff = p2 - p1
    length = diff.length
    if length < 1e-5:
        return []
    mid = 0.5 * (p1 + p2)
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=length,
        matrix=mat,
    )
    vset = set(ret["verts"])
    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_idx
    return ret["verts"]


def add_ellipsoid(bm, center, radii, u_segs=10, v_segs=7, mat_idx=0, rot_euler=(0.0, 0.0, 0.0)):
    rx, ry, rz = radii
    mat = Matrix.Translation(Vector(center))
    if any(abs(a) > 1e-6 for a in rot_euler):
        mat = mat @ Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(rot_euler[1], 4, "Y") @ Matrix.Rotation(rot_euler[0], 4, "X")
    mat = mat @ Matrix.Diagonal((rx, ry, rz, 1.0))
    ret = bmesh.ops.create_uvsphere(bm, u_segments=u_segs, v_segments=v_segs, radius=1.0, matrix=mat)
    vset = set(ret["verts"])
    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_idx
    return ret["verts"]


def add_lofted_tube(bm, rings, mat_idx=0, cap_start=True, cap_end=True):
    n_seg = len(rings[0])
    vert_rings = [[bm.verts.new(p) for p in ring] for ring in rings]
    for i in range(len(vert_rings) - 1):
        r0 = vert_rings[i]
        r1 = vert_rings[i + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                f.material_index = mat_idx
            except ValueError:
                pass
    if cap_start and len(vert_rings[0]) >= 3:
        try:
            f = bm.faces.new(list(reversed(vert_rings[0])))
            f.material_index = mat_idx
        except ValueError:
            pass
    if cap_end and len(vert_rings[-1]) >= 3:
        try:
            f = bm.faces.new(vert_rings[-1])
            f.material_index = mat_idx
        except ValueError:
            pass
    return vert_rings


def make_ellipse_ring(center, rx, ry, n_seg=10, axis_z=Vector((0, 0, 1)), rot_z=0.0):
    c = Vector(center)
    quat = Vector((0, 0, 1)).rotation_difference(axis_z.normalized())
    rotm = quat.to_matrix() @ Matrix.Rotation(rot_z, 3, "Z")
    pts = []
    for i in range(n_seg):
        a = 2.0 * math.pi * i / n_seg
        local = Vector((math.cos(a) * rx, math.sin(a) * ry, 0.0))
        pts.append(c + rotm @ local)
    return pts


# ---------------------------------------------------------------------------
# Sculpted 24-Segment Automotive Wheel + Recessed 5-Spoke Alloy Rim
# ---------------------------------------------------------------------------

def build_wheel_assembly(name_prefix, x_pos, y_pos, radius, width, tire_segs=24, spoke_count=5, add_inner_well=True):
    """
    Build one round wheel at (x_pos, y_pos, z=radius), wheel axis along X.
    Wheel aspect ratio in Y-Z is mathematically 1.000, bottom touches z=0.000.
    Clean tri-budgeted 6-point rounded tire profile + 5-spoke recessed rim.
    """
    sign = 1.0 if x_pos >= 0 else -1.0
    r_outer = radius
    r_rim = radius * 0.62
    r_inner = radius * 0.56
    hw = width * 0.5

    # 1. Revolved rounded tire profile (6 profile verts -> smooth sidewalls, tight tri budget)
    bm_tire = bmesh.new()
    profile = [
        (-hw * 0.90, r_inner),
        (-hw * 1.00, r_rim + (r_outer - r_rim) * 0.45),
        (-hw * 0.78, r_outer),
        ( hw * 0.78, r_outer),
        ( hw * 1.00, r_rim + (r_outer - r_rim) * 0.45),
        ( hw * 0.90, r_inner),
    ]
    rings = []
    for k in range(tire_segs):
        ang = 2.0 * math.pi * k / tire_segs
        ca, sa = math.cos(ang), math.sin(ang)
        rings.append([bm_tire.verts.new((x_pos + ax, y_pos + rad * ca, radius + rad * sa)) for ax, rad in profile])

    n_p = len(profile)
    for k in range(tire_segs):
        kn = (k + 1) % tire_segs
        for p in range(n_p):
            pn = (p + 1) % n_p
            bm_tire.faces.new((rings[k][p], rings[kn][p], rings[kn][pn], rings[k][pn]))

    # Recessed dark brake rotor/barrel drum inside tire
    add_cylinder_between(
        bm_tire,
        (x_pos - sign * hw * 0.60, y_pos, radius),
        (x_pos + sign * hw * 0.16, y_pos, radius),
        r_inner * 1.01,
        r_inner * 1.01,
        segs=max(10, tire_segs // 2),
        mat_idx=0,
    )
    tire_obj = make_mesh_obj(f"{name_prefix}_tire", bm_tire, ["trim"], smooth_angle=50.0)

    # 2. Recessed 5-spoke alloy rim
    bm_rim = bmesh.new()
    outer_face_x = x_pos + sign * hw * 0.78
    dish_x = x_pos + sign * hw * 0.44
    hub_x = x_pos + sign * hw * 0.70

    lip_segs = max(12, tire_segs)
    lip_profile = [
        (outer_face_x - sign * 0.020, r_rim * 1.01),
        (outer_face_x + sign * 0.008, r_rim * 1.01),
        (outer_face_x + sign * 0.008, r_rim * 0.87),
        (dish_x, r_rim * 0.85),
    ]
    lip_rings = []
    for k in range(lip_segs):
        ang = 2.0 * math.pi * k / lip_segs
        ca, sa = math.cos(ang), math.sin(ang)
        lip_rings.append([bm_rim.verts.new((ax, y_pos + rad * ca, radius + rad * sa)) for ax, rad in lip_profile])
    n_lp = len(lip_profile)
    for k in range(lip_segs):
        kn = (k + 1) % lip_segs
        for p in range(n_lp):
            pn = (p + 1) % n_lp
            bm_rim.faces.new((lip_rings[k][p], lip_rings[kn][p], lip_rings[kn][pn], lip_rings[k][pn]))

    # Center hub cap
    add_cylinder_between(
        bm_rim,
        (dish_x, y_pos, radius),
        (hub_x + sign * 0.014, y_pos, radius),
        r_rim * 0.24,
        r_rim * 0.19,
        segs=10,
        mat_idx=0,
    )

    # Tapered radial spokes
    for s in range(spoke_count):
        ang = 2.0 * math.pi * s / spoke_count
        cy_dir, cz_dir = math.cos(ang), math.sin(ang)
        p_in = Vector((hub_x, y_pos + cy_dir * r_rim * 0.18, radius + cz_dir * r_rim * 0.18))
        p_out = Vector((outer_face_x - sign * 0.012, y_pos + cy_dir * r_rim * 0.90, radius + cz_dir * r_rim * 0.90))
        add_cylinder_between(bm_rim, p_in, p_out, r_rim * 0.095, r_rim * 0.065, segs=5, mat_idx=0)

    rim_obj = make_mesh_obj(f"{name_prefix}_rim", bm_rim, ["rim"], smooth_angle=45.0)

    # 3. Inner dark wheel-well liner arch (kept tucked safely inside body)
    well_obj = None
    if add_inner_well:
        bm_well = bmesh.new()
        r_well = radius * 1.09
        w_in = x_pos - sign * (hw + 0.08)
        w_out = x_pos + sign * (hw * 0.25)
        well_segs = 10
        ring_in, ring_out = [], []
        for k in range(well_segs + 1):
            ang = math.pi * k / well_segs
            cy_p = y_pos + math.cos(ang) * r_well
            cz_p = max(0.06, radius + math.sin(ang) * r_well)
            ring_in.append(bm_well.verts.new((w_in, cy_p, cz_p)))
            ring_out.append(bm_well.verts.new((w_out, cy_p, cz_p)))
        for k in range(well_segs):
            bm_well.faces.new((ring_in[k], ring_in[k + 1], ring_out[k + 1], ring_out[k]))
        center_v = bm_well.verts.new((w_in, y_pos, radius))
        for k in range(well_segs):
            bm_well.faces.new((center_v, ring_in[k + 1], ring_in[k]))
        well_obj = make_mesh_obj(f"{name_prefix}_well", bm_well, ["trim"], smooth_angle=50.0)

    return tire_obj, rim_obj, well_obj


def add_wheel_axle(prefix, x_track_half, y_pos, radius, width, tire_segs=24, spoke_count=5, add_inner_well=True):
    objs = []
    for side, sgn in (("R", 1.0), ("L", -1.0)):
        t, r, w = build_wheel_assembly(
            f"{prefix}_{side}",
            sgn * x_track_half,
            y_pos,
            radius,
            width,
            tire_segs=tire_segs,
            spoke_count=spoke_count,
            add_inner_well=add_inner_well,
        )
        objs.extend([o for o in (t, r, w) if o is not None])
    return objs


# ---------------------------------------------------------------------------
# Unified Parametric Multi-Station Automotive SubSurf Shell Builder
# ---------------------------------------------------------------------------

def build_sculpted_car_shell(
    name,
    stations,
    body_mat="body_traffic",
    windshield_range=(2, 4),
    side_window_range=(3, 7),
    rear_window_range=(7, 9),
    panoramic_roof_range=None,
    front_cap_glass=False,
    wheel_arches=None,
    subsurf_levels=2,
):
    """
    Build a smooth, manifold half-shell from longitudinal stations, inset flush curved
    glazing with dark trim gasket, mirror across X=0, and apply Catmull-Clark SubSurf.
    Clean 7-point half-profile per station keeps SubSurf Level 2 crisp & well within budget!
    """
    bm = bmesh.new()
    crease_layer = bm.edges.layers.float.new("crease_edge")
    mat_list = [body_mat, "glass", "trim"]

    def arch_mod(y_val, z_sill, w_sill, z_hip, w_hip):
        if not wheel_arches:
            return z_sill, w_sill, z_hip, w_hip, False
        for y_w, r_arch, z_ax, inset_x in wheel_arches:
            dy = abs(y_val - y_w)
            if dy < r_arch * 0.995:
                arch_z = z_ax + math.sqrt(max(0.0, r_arch * r_arch - dy * dy))
                blend = 1.0 - (dy / r_arch) ** 2
                new_z_sill = max(z_sill, arch_z)
                new_w_sill = max(0.20, w_sill - inset_x * (0.55 + 0.45 * blend))
                # Gentle flush automotive fender lip without over-bulging hood!
                new_w_hip = w_hip + 0.012 * blend
                new_z_hip = max(z_hip, new_z_sill + 0.05)
                return new_z_sill, new_w_sill, new_z_hip, new_w_hip, True
        return z_sill, w_sill, z_hip, w_hip, False

    # Clean 7-point half-profile per station:
    # 0: bottom center (0, z_bot)
    # 1: bottom outer (w_bot, z_bot)
    # 2: lower rocker / arch edge (w_sill, z_sill)
    # 3: fender hip (w_hip, z_hip)
    # 4: beltline (w_belt, z_belt)
    # 5: roof shoulder (w_roof, z_roof)
    # 6: roof centerline crown (0, z_crown)
    rings = []
    arch_flags = []
    for st in stations:
        y = st["y"]
        z_bot = st["z_bot"]
        z_sill, w_sill, z_hip, w_hip, is_arch = arch_mod(
            y, st["z_sill"], st["w_sill"], st["z_hip"], st["w_hip"]
        )
        z_belt = max(st["z_belt"], z_hip + 0.04)
        z_roof = max(st["z_roof"], z_belt + 0.015)
        z_crown = max(st["z_crown"], z_roof)
        w_bot = min(st["w_bot"], w_sill * 0.92)
        w_belt = st["w_belt"]
        w_roof = st["w_roof"]

        pts = [
            (0.0,    y, z_bot),
            (w_bot,  y, z_bot),
            (w_sill, y, z_sill),
            (w_hip,  y, z_hip),
            (w_belt, y, z_belt),
            (w_roof, y, z_roof),
            (0.0,    y, z_crown),
        ]
        rings.append([bm.verts.new(p) for p in pts])
        arch_flags.append(is_arch)

    n_st = len(rings)
    n_p = 7

    grid_faces = {}
    for i in range(n_st - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n_p - 1):
            f = bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
            f.material_index = 0
            grid_faces[(i, j)] = f

    front_cap_faces = []
    def close_end_cap(ring, flip=False, collect_upper=False):
        y_val = ring[0].co.y
        c0 = ring[0]
        c1 = bm.verts.new((0.0, y_val, 0.5 * (ring[1].co.z + ring[2].co.z)))
        c2 = bm.verts.new((0.0, y_val, ring[3].co.z))
        c3 = bm.verts.new((0.0, y_val, ring[4].co.z))
        c4 = ring[6]
        quads = [
            (c0, c1, ring[2], ring[1]),
            (c1, c2, ring[3], ring[2]),
            (c2, c3, ring[4], ring[3]),
            (c3, c4, ring[5], ring[4]),
        ]
        for idx, q in enumerate(quads):
            verts = list(reversed(q)) if flip else list(q)
            try:
                f = bm.faces.new(verts)
                f.material_index = 0
                if collect_upper and idx == 3:
                    front_cap_faces.append(f)
            except ValueError:
                pass

    close_end_cap(rings[0], flip=False, collect_upper=front_cap_glass)
    close_end_cap(rings[-1], flip=True, collect_upper=False)

    # Edge creases for crisp automotive character lines
    for i in range(n_st - 1):
        if arch_flags[i] or arch_flags[i + 1]:
            e = bm.edges.get((rings[i][2], rings[i + 1][2]))
            if e:
                e[crease_layer] = 0.55
        e_belt = bm.edges.get((rings[i][4], rings[i + 1][4]))
        if e_belt:
            e_belt[crease_layer] = stations[i].get("crease_belt", 0.24)
        e_bot = bm.edges.get((rings[i][1], rings[i + 1][1]))
        if e_bot:
            e_bot[crease_layer] = 0.45

    def inset_glass_region(face_list, thickness=0.022, depth=-0.008, use_boundary=True):
        valid = [f for f in face_list if f.is_valid]
        if not valid:
            return
        res = bmesh.ops.inset_region(
            bm,
            faces=valid,
            thickness=thickness,
            depth=depth,
            use_boundary=use_boundary,
            use_even_offset=True,
            use_relative_offset=False,
        )
        for bf in res["faces"]:
            bf.material_index = 2
            for e in bf.edges:
                e[crease_layer] = max(e[crease_layer], 0.50)
        for inf in valid:
            inf.material_index = 1

    # Windshield (j=5 is smooth full-width front glass crown; eliminates A-pillar L-notch pinch!)
    ws_faces = []
    if windshield_range:
        i0, i1 = windshield_range
        for i in range(i0, i1):
            if (i, 5) in grid_faces:
                ws_faces.append(grid_faces[(i, 5)])

    side_faces = []
    if side_window_range:
        i0, i1 = side_window_range
        for i in range(i0, i1):
            if (i, 4) in grid_faces:
                side_faces.append(grid_faces[(i, 4)])

    rear_faces = []
    if rear_window_range:
        i0, i1 = rear_window_range
        for i in range(i0, i1):
            if (i, 5) in grid_faces:
                rear_faces.append(grid_faces[(i, 5)])

    pano_faces = []
    if panoramic_roof_range:
        i0, i1 = panoramic_roof_range
        for i in range(i0, i1):
            if (i, 5) in grid_faces:
                pano_faces.append(grid_faces[(i, 5)])

    inset_glass_region(side_faces, thickness=0.025, depth=-0.008, use_boundary=True)

    if panoramic_roof_range:
        inset_glass_region(ws_faces + pano_faces + rear_faces, thickness=0.022, depth=-0.007, use_boundary=False)
    else:
        inset_glass_region(ws_faces, thickness=0.022, depth=-0.007, use_boundary=False)
        inset_glass_region(rear_faces, thickness=0.022, depth=-0.007, use_boundary=False)

    # Flush native front-cap windshield for flat-nose cab-over buses & trucks (ZERO ears, ZERO poke-through!)
    if front_cap_glass and front_cap_faces:
        valid_fc = [f for f in front_cap_faces if f.is_valid]
        if valid_fc:
            res_fc = bmesh.ops.inset_region(
                bm,
                faces=valid_fc,
                thickness=0.048,
                depth=-0.006,
                use_boundary=False,
                use_even_offset=True,
                use_relative_offset=False,
            )
            for bf in res_fc["faces"]:
                bf.material_index = 2
                for e in bf.edges:
                    e[crease_layer] = max(e[crease_layer], 0.22)
            for inf in valid_fc:
                inf.material_index = 1

    return make_mesh_obj(
        name,
        bm,
        mat_list,
        subsurf_levels=subsurf_levels,
        mirror_x=True,
        smooth_angle=35.0,
    )


def add_side_mirrors(prefix, x_door, y_pos, z_pos, body_mat="body_traffic", scale=1.0):
    """Sleek aerodynamic teardrop side mirrors tucked cleanly within width budget."""
    bm_body = bmesh.new()
    bm_trim = bmesh.new()
    for sgn in (1.0, -1.0):
        p0 = (sgn * (x_door - 0.03), y_pos, z_pos - 0.015 * scale)
        p1 = (sgn * (x_door + 0.035 * scale), y_pos + 0.015 * scale, z_pos + 0.010 * scale)
        add_cylinder_between(bm_trim, p0, p1, 0.015 * scale, 0.012 * scale, segs=6, mat_idx=0)
        add_ellipsoid(
            bm_body,
            (sgn * (x_door + 0.055 * scale), y_pos + 0.022 * scale, z_pos + 0.018 * scale),
            (0.050 * scale, 0.038 * scale, 0.030 * scale),
            u_segs=8,
            v_segs=6,
            mat_idx=0,
        )
    o1 = make_mesh_obj(f"{prefix}_mirror_cap", bm_body, [body_mat], smooth_angle=45.0)
    o2 = make_mesh_obj(f"{prefix}_mirror_stalk", bm_trim, ["trim"], smooth_angle=45.0)
    return [o1, o2]


def conform_lightbar_to_body(light_obj, body_obj, is_rear=False, proud_offset=0.009, back_embed=0.022):
    """
    Raycast-conform a lightbar mesh directly onto the subdivided vehicle body shell so it
    hugs the exact 3D curved bumper/fender surface flush-proud (+9mm) with ZERO sticking-out
    planks and ZERO buried hidden lights!
    """
    if light_obj is None or body_obj is None:
        return
    # Compute mesh bounding center Y to distinguish front-facing vs back-facing vertices
    ys = [v.co.y for v in light_obj.data.vertices]
    y_mid = 0.5 * (min(ys) + max(ys))
    ray_dir = Vector((0.0, -1.0, 0.0)) if is_rear else Vector((0.0, 1.0, 0.0))
    ray_start_y = 20.0 if is_rear else -20.0

    # Group vertices by (round(x,4), round(z,4)) so front/back vertex pairs share the exact same hit
    hit_cache = {}
    for v in light_obj.data.vertices:
        key = (round(v.co.x, 4), round(v.co.z, 4))
        if key not in hit_cache:
            origin = Vector((v.co.x, ray_start_y, v.co.z))
            ok, loc, norm, _ = body_obj.ray_cast(origin, ray_dir)
            if not ok:
                # Fallback: closest point on body mesh
                ok2, loc2, norm2, _ = body_obj.closest_point_on_mesh(v.co)
                hit_cache[key] = (loc2, norm2) if ok2 else (v.co.copy(), -ray_dir)
            else:
                hit_cache[key] = (loc, norm)

    for v in light_obj.data.vertices:
        key = (round(v.co.x, 4), round(v.co.z, 4))
        loc, norm = hit_cache[key]
        is_outer = (v.co.y > y_mid) if is_rear else (v.co.y < y_mid)
        if is_outer:
            v.co = loc + norm * proud_offset
        else:
            v.co = loc - norm * back_embed
    light_obj.data.update()
    apply_studio_normals(light_obj, 50.0)


def add_curved_lightbar(
    name,
    mat_name,
    y_front,
    x_span,
    z_pos,
    height=0.052,
    depth=0.055,
    curve_back=0.06,
    split_gap=0.0,
    taper_ends=True,
):
    """Build sleek flush-conformed curved LED headlight, brakelight, or eHMI strip with tapered tips."""
    bm = bmesh.new()

    def build_strip(x0, x1):
        segs = 8
        pts_top_f, pts_bot_f, pts_top_b, pts_bot_b = [], [], [], []
        for k in range(segs + 1):
            t = k / segs
            x = x0 + (x1 - x0) * t
            xn = abs(x) / max(x_span, 1e-4)
            # Smooth cubic/quadratic wraparound matching rounded automotive bumper plan-view
            y_off = curve_back * (0.35 * (xn ** 2) + 0.65 * (xn ** 3))
            sgn_y = -1.0 if y_front > 0 else 1.0
            # Taper outer & inner ends smoothly into the bodywork (ZERO rigid rectangular planks!)
            edge_t = min(t, 1.0 - t) * 2.0  # 0 at ends, 1 in middle
            h_scale = (0.38 + 0.62 * math.sin(min(1.0, edge_t * 1.4) * math.pi * 0.5)) if taper_ends else 1.0
            protrude_taper = (0.016 * (1.0 - min(1.0, edge_t * 1.8))) if taper_ends else 0.0
            yf = y_front + sgn_y * (y_off + protrude_taper)
            yb = yf + sgn_y * depth
            hh = height * 0.5 * h_scale
            pts_top_f.append(bm.verts.new((x, yf, z_pos + hh)))
            pts_bot_f.append(bm.verts.new((x, yf, z_pos - hh)))
            pts_top_b.append(bm.verts.new((x, yb, z_pos + hh)))
            pts_bot_b.append(bm.verts.new((x, yb, z_pos - hh)))
        for k in range(segs):
            bm.faces.new((pts_bot_f[k], pts_bot_f[k + 1], pts_top_f[k + 1], pts_top_f[k]))
            bm.faces.new((pts_top_f[k], pts_top_f[k + 1], pts_top_b[k + 1], pts_top_b[k]))
            bm.faces.new((pts_bot_b[k], pts_bot_b[k + 1], pts_bot_f[k + 1], pts_bot_f[k]))
            bm.faces.new((pts_top_b[k], pts_top_b[k + 1], pts_bot_b[k + 1], pts_bot_b[k]))
        bm.faces.new((pts_bot_b[0], pts_bot_f[0], pts_top_f[0], pts_top_b[0]))
        bm.faces.new((pts_bot_f[-1], pts_bot_b[-1], pts_top_b[-1], pts_top_f[-1]))

    if split_gap > 0.0:
        build_strip(split_gap, x_span)
        build_strip(-x_span, -split_gap)
    else:
        build_strip(-x_span, x_span)

    return make_mesh_obj(name, bm, [mat_name], bevel_width=0.005, bevel_segments=1, smooth_angle=50.0)


def add_siren_lightbar(y_pos, z_roof, width=1.18, height=0.11):
    bm_m = bmesh.new()
    add_beveled_box(bm_m, (0.0, y_pos, z_roof + height * 0.28), (width * 0.96, 0.24, height * 0.44), mat_idx=0)
    add_beveled_box(bm_m, (0.0, y_pos, z_roof + height * 0.58), (width * 0.22, 0.26, height * 0.85), mat_idx=0)
    mount_obj = make_mesh_obj("siren_mount", bm_m, ["trim"], bevel_width=0.010, bevel_segments=1)

    bm_r = bmesh.new()
    add_beveled_box(bm_r, (-width * 0.30, y_pos, z_roof + height * 0.62), (width * 0.38, 0.25, height * 0.84), mat_idx=0)
    red_obj = make_mesh_obj("mesh_siren_red", bm_r, ["mesh_siren_red"], bevel_width=0.015, bevel_segments=1)

    bm_b = bmesh.new()
    add_beveled_box(bm_b, (width * 0.30, y_pos, z_roof + height * 0.62), (width * 0.38, 0.25, height * 0.84), mat_idx=0)
    blue_obj = make_mesh_obj("mesh_siren_blue", bm_b, ["mesh_siren_blue"], bevel_width=0.015, bevel_segments=1)

    return [mount_obj, red_obj, blue_obj]


def insert_arch_stations(base_stations, wheel_arches):
    def interp_station(y_target):
        for i in range(len(base_stations) - 1):
            s0, s1 = base_stations[i], base_stations[i + 1]
            if s0["y"] <= y_target <= s1["y"]:
                span = max(1e-6, s1["y"] - s0["y"])
                t = (y_target - s0["y"]) / span
                out = {"y": y_target}
                all_keys = set(s0.keys()) | set(s1.keys())
                for k in all_keys:
                    if k != "y":
                        v0 = s0.get(k, 0.24 if k == "crease_belt" else s1[k])
                        v1 = s1.get(k, 0.24 if k == "crease_belt" else s0[k])
                        out[k] = v0 * (1.0 - t) + v1 * t
                return out
        return dict(base_stations[0] if y_target < base_stations[0]["y"] else base_stations[-1], y=y_target)

    extra_ys = []
    for y_w, r_arch, _, _ in wheel_arches:
        # 5 crisp circular arch stations -> smooth arch with 35% fewer tris!
        for frac in (-1.00, -0.58, 0.0, 0.58, 1.00):
            extra_ys.append(y_w + frac * r_arch)

    merged = list(base_stations)
    for ey in extra_ys:
        if all(abs(ey - s["y"]) > 0.055 for s in merged):
            merged.append(interp_station(ey))
    merged.sort(key=lambda s: s["y"])
    return merged


def find_station_range(stations, y_start, y_end):
    i0 = 0
    i1 = len(stations) - 1
    for i, s in enumerate(stations):
        if s["y"] <= y_start + 0.02:
            i0 = i
        if s["y"] <= y_end + 0.02:
            i1 = i
    if i1 <= i0:
        i1 = min(len(stations) - 1, i0 + 1)
    return (i0, i1)


# ---------------------------------------------------------------------------
# 1-4. Passenger Vehicles: ego_sedan, sedan, suv, taxi_tw
# ---------------------------------------------------------------------------

def build_passenger_car(
    asset_name,
    dim_key,
    body_mat="body_traffic",
    style="sedan",
    has_ehmi=False,
    has_taxi_sign=False,
    has_roof_rails=False,
    panoramic_roof=False,
    subsurf_levels=2,
):
    reset_scene()
    d = DIMS[dim_key]
    L = d["length"]
    W = d["width"]
    H = d["height"]
    WB = d.get("wheelbase", L * 0.60)
    hw = W * 0.49  # keeps total mirror width well within +4% of dimensions.json!

    # For taxi_tw, reserve 0.11m for roof TAXI lantern so total height == 1.52m exact!
    H_roof = H - 0.105 if has_taxi_sign else H

    if style == "suv":
        r_wheel, w_wheel, z_ground = 0.375, 0.240, 0.205
        y_wf, y_wr = -WB * 0.50 - 0.04, WB * 0.50 - 0.04
    elif style == "ego":
        r_wheel, w_wheel, z_ground = 0.345, 0.230, 0.145
        y_wf, y_wr = -WB * 0.50 - 0.05, WB * 0.50 - 0.05
    else:
        r_wheel, w_wheel, z_ground = 0.335, 0.215, 0.155
        y_wf, y_wr = -WB * 0.50 - 0.05, WB * 0.50 - 0.05

    r_arch = r_wheel * 1.15
    wheel_arches = [
        (y_wf, r_arch, r_wheel, 0.13),
        (y_wr, r_arch, r_wheel, 0.13),
    ]

    if style == "ego":
        # Sleek Model 3 / Y organic fastback silhouette with smooth multi-station windshield-to-roof brow
        base = [
            {"y": -L*0.500, "z_bot": z_ground+0.05, "z_sill": z_ground+0.12, "z_hip": 0.42, "z_belt": 0.56, "z_roof": 0.58, "z_crown": 0.60, "w_bot": hw*0.56, "w_sill": hw*0.72, "w_hip": hw*0.80, "w_belt": hw*0.75, "w_roof": hw*0.56},
            {"y": -L*0.445, "z_bot": z_ground+0.01, "z_sill": z_ground+0.04, "z_hip": 0.50, "z_belt": 0.68, "z_roof": 0.71, "z_crown": 0.74, "w_bot": hw*0.74, "w_sill": hw*0.89, "w_hip": hw*0.95, "w_belt": hw*0.89, "w_roof": hw*0.72},
            {"y": -L*0.320, "z_bot": z_ground,      "z_sill": z_ground+0.02, "z_hip": 0.56, "z_belt": 0.79, "z_roof": 0.82, "z_crown": 0.85, "w_bot": hw*0.82, "w_sill": hw*0.94, "w_hip": hw*1.00, "w_belt": hw*0.94, "w_roof": hw*0.78},
            {"y": -L*0.180, "z_bot": z_ground,      "z_sill": z_ground+0.01, "z_hip": 0.60, "z_belt": 0.86, "z_roof": 0.90, "z_crown": 0.93, "w_bot": hw*0.84, "w_sill": hw*0.95, "w_hip": hw*0.99, "w_belt": hw*0.93, "w_roof": hw*0.79, "crease_belt": 0.16},
            # Smooth intermediate windshield brow station -> liquid-smooth Model 3/Y panoramic glass curve!
            {"y": -L*0.095, "z_bot": z_ground,      "z_sill": z_ground+0.01, "z_hip": 0.61, "z_belt": 0.89, "z_roof": H_roof*0.86, "z_crown": H_roof*0.90, "w_bot": hw*0.84, "w_sill": hw*0.95, "w_hip": hw*0.99, "w_belt": hw*0.93, "w_roof": hw*0.76, "crease_belt": 0.14},
            {"y": -L*0.020, "z_bot": z_ground,      "z_sill": z_ground+0.01, "z_hip": 0.62, "z_belt": 0.92, "z_roof": H_roof*0.95, "z_crown": H_roof*0.99, "w_bot": hw*0.84, "w_sill": hw*0.95, "w_hip": hw*0.98, "w_belt": hw*0.92, "w_roof": hw*0.74, "crease_belt": 0.14},
            {"y":  L*0.105, "z_bot": z_ground,      "z_sill": z_ground+0.01, "z_hip": 0.64, "z_belt": 0.95, "z_roof": H_roof*0.96, "z_crown": H_roof*1.00, "w_bot": hw*0.84, "w_sill": hw*0.95, "w_hip": hw*0.99, "w_belt": hw*0.92, "w_roof": hw*0.73, "crease_belt": 0.14},
            {"y":  L*0.240, "z_bot": z_ground,      "z_sill": z_ground+0.02, "z_hip": 0.66, "z_belt": 0.98, "z_roof": H_roof*0.87, "z_crown": H_roof*0.91, "w_bot": hw*0.82, "w_sill": hw*0.94, "w_hip": hw*1.00, "w_belt": hw*0.93, "w_roof": hw*0.71},
            {"y":  L*0.375, "z_bot": z_ground+0.02, "z_sill": z_ground+0.06, "z_hip": 0.68, "z_belt": 1.00, "z_roof": 1.05, "z_crown": 1.08, "w_bot": hw*0.78, "w_sill": hw*0.90, "w_hip": hw*0.97, "w_belt": hw*0.90, "w_roof": hw*0.70},
            {"y":  L*0.460, "z_bot": z_ground+0.07, "z_sill": z_ground+0.15, "z_hip": 0.68, "z_belt": 0.96, "z_roof": 1.00, "z_crown": 1.02, "w_bot": hw*0.68, "w_sill": hw*0.82, "w_hip": hw*0.89, "w_belt": hw*0.83, "w_roof": hw*0.64},
            {"y":  L*0.500, "z_bot": z_ground+0.11, "z_sill": z_ground+0.20, "z_hip": 0.62, "z_belt": 0.88, "z_roof": 0.91, "z_crown": 0.93, "w_bot": hw*0.54, "w_sill": hw*0.68, "w_hip": hw*0.76, "w_belt": hw*0.70, "w_roof": hw*0.52},
        ]
        ws_y = (-L*0.18, -L*0.02)
        sw_y = (-L*0.15,  L*0.26)
        rw_y = ( L*0.24,  L*0.38)
        pr_y = (-L*0.02,  L*0.24) if panoramic_roof else None
    elif style == "suv":
        base = [
            {"y": -L*0.500, "z_bot": z_ground+0.05, "z_sill": z_ground+0.14, "z_hip": 0.56, "z_belt": 0.78, "z_roof": 0.81, "z_crown": 0.83, "w_bot": hw*0.60, "w_sill": hw*0.76, "w_hip": hw*0.83, "w_belt": hw*0.78, "w_roof": hw*0.60},
            {"y": -L*0.440, "z_bot": z_ground+0.01, "z_sill": z_ground+0.04, "z_hip": 0.64, "z_belt": 0.92, "z_roof": 0.95, "z_crown": 0.98, "w_bot": hw*0.78, "w_sill": hw*0.92, "w_hip": hw*0.97, "w_belt": hw*0.92, "w_roof": hw*0.76},
            {"y": -L*0.240, "z_bot": z_ground,      "z_sill": z_ground+0.02, "z_hip": 0.68, "z_belt": 1.01, "z_roof": 1.05, "z_crown": 1.08, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*1.00, "w_belt": hw*0.95, "w_roof": hw*0.81},
            {"y": -L*0.080, "z_bot": z_ground,      "z_sill": z_ground+0.01, "z_hip": 0.70, "z_belt": 1.05, "z_roof": H_roof*0.95, "z_crown": H_roof*0.99, "w_bot": hw*0.85, "w_sill": hw*0.96, "w_hip": hw*0.99, "w_belt": hw*0.94, "w_roof": hw*0.76},
            {"y":  L*0.180, "z_bot": z_ground,      "z_sill": z_ground+0.01, "z_hip": 0.72, "z_belt": 1.08, "z_roof": H_roof*0.96, "z_crown": H_roof*1.00, "w_bot": hw*0.85, "w_sill": hw*0.96, "w_hip": hw*1.00, "w_belt": hw*0.94, "w_roof": hw*0.76},
            {"y":  L*0.350, "z_bot": z_ground+0.01, "z_sill": z_ground+0.03, "z_hip": 0.74, "z_belt": 1.11, "z_roof": H_roof*0.93, "z_crown": H_roof*0.96, "w_bot": hw*0.82, "w_sill": hw*0.94, "w_hip": hw*0.98, "w_belt": hw*0.92, "w_roof": hw*0.73},
            {"y":  L*0.455, "z_bot": z_ground+0.06, "z_sill": z_ground+0.13, "z_hip": 0.74, "z_belt": 1.10, "z_roof": 1.24, "z_crown": 1.27, "w_bot": hw*0.72, "w_sill": hw*0.86, "w_hip": hw*0.92, "w_belt": hw*0.86, "w_roof": hw*0.68},
            {"y":  L*0.500, "z_bot": z_ground+0.11, "z_sill": z_ground+0.19, "z_hip": 0.68, "z_belt": 1.00, "z_roof": 1.06, "z_crown": 1.08, "w_bot": hw*0.58, "w_sill": hw*0.72, "w_hip": hw*0.80, "w_belt": hw*0.74, "w_roof": hw*0.56},
        ]
        ws_y = (-L*0.24, -L*0.08)
        sw_y = (-L*0.10,  L*0.36)
        rw_y = ( L*0.35,  L*0.46)
        pr_y = None
    else:
        base = [
            {"y": -L*0.500, "z_bot": z_ground+0.05, "z_sill": z_ground+0.12, "z_hip": 0.44, "z_belt": 0.62, "z_roof": 0.64, "z_crown": 0.66, "w_bot": hw*0.58, "w_sill": hw*0.74, "w_hip": hw*0.82, "w_belt": hw*0.77, "w_roof": hw*0.58},
            {"y": -L*0.445, "z_bot": z_ground+0.01, "z_sill": z_ground+0.04, "z_hip": 0.52, "z_belt": 0.75, "z_roof": 0.78, "z_crown": 0.81, "w_bot": hw*0.76, "w_sill": hw*0.90, "w_hip": hw*0.96, "w_belt": hw*0.90, "w_roof": hw*0.74},
            {"y": -L*0.220, "z_bot": z_ground,      "z_sill": z_ground+0.02, "z_hip": 0.59, "z_belt": 0.88, "z_roof": 0.91, "z_crown": 0.94, "w_bot": hw*0.84, "w_sill": hw*0.95, "w_hip": hw*1.00, "w_belt": hw*0.94, "w_roof": hw*0.80},
            {"y": -L*0.060, "z_bot": z_ground,      "z_sill": z_ground+0.01, "z_hip": 0.61, "z_belt": 0.92, "z_roof": H_roof*0.95, "z_crown": H_roof*0.99, "w_bot": hw*0.85, "w_sill": hw*0.95, "w_hip": hw*0.99, "w_belt": hw*0.93, "w_roof": hw*0.75},
            {"y":  L*0.160, "z_bot": z_ground,      "z_sill": z_ground+0.01, "z_hip": 0.63, "z_belt": 0.95, "z_roof": H_roof*0.96, "z_crown": H_roof*1.00, "w_bot": hw*0.85, "w_sill": hw*0.95, "w_hip": hw*0.99, "w_belt": hw*0.93, "w_roof": hw*0.74},
            {"y":  L*0.320, "z_bot": z_ground+0.01, "z_sill": z_ground+0.03, "z_hip": 0.65, "z_belt": 0.97, "z_roof": 1.03, "z_crown": 1.06, "w_bot": hw*0.81, "w_sill": hw*0.93, "w_hip": hw*0.98, "w_belt": hw*0.91, "w_roof": hw*0.73},
            {"y":  L*0.455, "z_bot": z_ground+0.06, "z_sill": z_ground+0.14, "z_hip": 0.66, "z_belt": 0.97, "z_roof": 1.01, "z_crown": 1.03, "w_bot": hw*0.70, "w_sill": hw*0.84, "w_hip": hw*0.90, "w_belt": hw*0.84, "w_roof": hw*0.66},
            {"y":  L*0.500, "z_bot": z_ground+0.11, "z_sill": z_ground+0.20, "z_hip": 0.60, "z_belt": 0.88, "z_roof": 0.91, "z_crown": 0.93, "w_bot": hw*0.56, "w_sill": hw*0.70, "w_hip": hw*0.77, "w_belt": hw*0.72, "w_roof": hw*0.54},
        ]
        ws_y = (-L*0.22, -L*0.06)
        sw_y = (-L*0.08,  L*0.24)
        rw_y = ( L*0.16,  L*0.32)
        pr_y = None

    stations = insert_arch_stations(base, wheel_arches)
    ws_r = find_station_range(stations, ws_y[0], ws_y[1])
    sw_r = find_station_range(stations, sw_y[0], sw_y[1])
    rw_r = find_station_range(stations, rw_y[0], rw_y[1])
    pr_r = find_station_range(stations, pr_y[0], pr_y[1]) if pr_y else None

    body_obj = build_sculpted_car_shell(
        f"{asset_name}_body",
        stations,
        body_mat=body_mat,
        windshield_range=ws_r,
        side_window_range=sw_r,
        rear_window_range=rw_r,
        panoramic_roof_range=pr_r,
        wheel_arches=wheel_arches,
        subsurf_levels=subsurf_levels,
    )

    # Round tires touching z = 0.000 (flush automotive stance)
    track_half = hw - w_wheel * 0.45
    tire_segs = 22 if style == "ego" else 20
    add_wheel_axle(f"{asset_name}_wf", track_half, y_wf, r_wheel, w_wheel, tire_segs=tire_segs, spoke_count=5)
    add_wheel_axle(f"{asset_name}_wr", track_half, y_wr, r_wheel, w_wheel, tire_segs=tire_segs, spoke_count=5)

    # Subtle lower front bumper intake & rear diffuser trim (cleanly flush-proud!)
    bm_trim = bmesh.new()
    add_beveled_box(bm_trim, (0.0, -L*0.494, z_ground + 0.13), (W*0.48, 0.06, 0.085), mat_idx=0)
    add_beveled_box(bm_trim, (0.0,  L*0.494, z_ground + 0.15), (W*0.54, 0.06, 0.090), mat_idx=0)
    make_mesh_obj(f"{asset_name}_bumper_trim", bm_trim, ["trim"], bevel_width=0.012, bevel_segments=1)

    # Aerodynamic teardrop side mirrors
    add_side_mirrors(asset_name, hw * 0.90, -L * 0.14, 0.88 if style != "suv" else 1.04, body_mat=body_mat)

    if has_roof_rails:
        bm_rail = bmesh.new()
        for sgn in (1.0, -1.0):
            add_cylinder_between(
                bm_rail,
                (sgn * hw * 0.64, -L * 0.02, H_roof * 0.972),
                (sgn * hw * 0.64,  L * 0.31, H_roof * 0.958),
                0.018, 0.018, segs=6, mat_idx=0,
            )
            for y_post in (-L * 0.01, L * 0.15, L * 0.30):
                add_cylinder_between(
                    bm_rail,
                    (sgn * hw * 0.64, y_post, H_roof * 0.92),
                    (sgn * hw * 0.64, y_post, H_roof * 0.968),
                    0.014, 0.014, segs=5, mat_idx=0,
                )
        make_mesh_obj(f"{asset_name}_roof_rails", bm_rail, ["trim"])

    if has_taxi_sign:
        bm_sign_base = bmesh.new()
        add_beveled_box(bm_sign_base, (0.0, -L * 0.01, H_roof + 0.005), (0.40, 0.17, 0.026), mat_idx=0)
        make_mesh_obj("taxi_sign_base", bm_sign_base, ["trim"], bevel_width=0.005, bevel_segments=1)

        bm_sign = bmesh.new()
        add_beveled_box(bm_sign, (0.0, -L * 0.01, H_roof + 0.060), (0.36, 0.14, 0.095), mat_idx=0)
        make_mesh_obj("taxi_sign_dome", bm_sign, ["body_accent_alt"], bevel_width=0.024, bevel_segments=2)

    # Mathematically flush-conformed LED headlights, brakelights, and eHMI (raycast-snapped to SubSurf body!)
    hl_z = 0.56 if style == "ego" else (0.76 if style == "suv" else 0.62)
    bl_z = 0.85 if style == "ego" else (0.98 if style == "suv" else 0.86)
    hl_obj = add_curved_lightbar(
        "mesh_headlight", "mesh_headlight",
        y_front=-L * 0.495,
        x_span=hw * 0.76, z_pos=hl_z,
        height=0.052 if style == "ego" else 0.064,
        depth=0.06,
        curve_back=0.08,
        split_gap=hw * 0.36,
        taper_ends=True,
    )
    conform_lightbar_to_body(hl_obj, body_obj, is_rear=False, proud_offset=0.008, back_embed=0.025)

    bl_obj = add_curved_lightbar(
        "mesh_brakelight", "mesh_brakelight",
        y_front=L * 0.495,
        x_span=hw * 0.78, z_pos=bl_z,
        height=0.046 if style == "ego" else 0.058,
        depth=0.06,
        curve_back=0.08,
        split_gap=0.0 if style == "ego" else hw * 0.34,
        taper_ends=True,
    )
    conform_lightbar_to_body(bl_obj, body_obj, is_rear=True, proud_offset=0.008, back_embed=0.025)

    if has_ehmi:
        # Flush, ultra-sleek curved amber eHMI lightbar raycast-conformed directly onto front nose
        ehmi_obj = add_curved_lightbar(
            "mesh_ehmi", "mesh_ehmi",
            y_front=-L * 0.498, x_span=hw * 0.48, z_pos=0.455,
            height=0.028, depth=0.05, curve_back=0.05,
            split_gap=0.0,
            taper_ends=True,
        )
        conform_lightbar_to_body(ehmi_obj, body_obj, is_rear=False, proud_offset=0.007, back_embed=0.022)

    finalize_and_export(asset_name)


# ---------------------------------------------------------------------------
# 5. Ambulance (Taiwan EMS High-Roof Van)
# ---------------------------------------------------------------------------

def build_ambulance():
    reset_scene()
    d = DIMS["ambulance"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    hw = W * 0.485
    r_wheel, w_wheel, z_g = 0.37, 0.24, 0.22
    y_wf, y_wr = -WB * 0.52, WB * 0.48
    wheel_arches = [(y_wf, r_wheel * 1.15, r_wheel, 0.13), (y_wr, r_wheel * 1.15, r_wheel, 0.13)]

    base = [
        {"y": -L*0.500, "z_bot": z_g+0.06, "z_sill": z_g+0.14, "z_hip": 0.65, "z_belt": 1.02, "z_roof": 1.06, "z_crown": 1.08, "w_bot": hw*0.66, "w_sill": hw*0.84, "w_hip": hw*0.90, "w_belt": hw*0.85, "w_roof": hw*0.72},
        {"y": -L*0.440, "z_bot": z_g+0.01, "z_sill": z_g+0.04, "z_hip": 0.72, "z_belt": 1.18, "z_roof": 1.22, "z_crown": 1.25, "w_bot": hw*0.82, "w_sill": hw*0.95, "w_hip": hw*0.99, "w_belt": hw*0.94, "w_roof": hw*0.82},
        {"y": -L*0.330, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.75, "z_belt": 1.26, "z_roof": 1.32, "z_crown": 1.35, "w_bot": hw*0.85, "w_sill": hw*0.97, "w_hip": hw*1.00, "w_belt": hw*0.96, "w_roof": hw*0.86},
        {"y": -L*0.180, "z_bot": z_g,      "z_sill": z_g+0.01, "z_hip": 0.78, "z_belt": 1.30, "z_roof": H*0.86, "z_crown": H*0.89, "w_bot": hw*0.86, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.96, "w_roof": hw*0.84},
        {"y": -L*0.100, "z_bot": z_g,      "z_sill": z_g+0.01, "z_hip": 0.78, "z_belt": 1.34, "z_roof": H*0.94, "z_crown": H*0.96, "w_bot": hw*0.86, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.98, "w_roof": hw*0.91},
        {"y":  L*0.440, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.78, "z_belt": 1.36, "z_roof": H*0.94, "z_crown": H*0.96, "w_bot": hw*0.86, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.98, "w_roof": hw*0.91},
        {"y":  L*0.495, "z_bot": z_g+0.06, "z_sill": z_g+0.12, "z_hip": 0.78, "z_belt": 1.36, "z_roof": H*0.90, "z_crown": H*0.93, "w_bot": hw*0.76, "w_sill": hw*0.88, "w_hip": hw*0.92, "w_belt": hw*0.90, "w_roof": hw*0.83},
    ]
    stations = insert_arch_stations(base, wheel_arches)
    ws_r = find_station_range(stations, -L*0.33, -L*0.18)
    sw_r = find_station_range(stations, -L*0.24, -L*0.10)
    amb_body = build_sculpted_car_shell(
        "ambulance_body", stations, body_mat="body_ambulance",
        windshield_range=ws_r, side_window_range=sw_r, rear_window_range=None,
        wheel_arches=wheel_arches, subsurf_levels=1,
    )

    bm_stripe = bmesh.new()
    for sgn in (1.0, -1.0):
        add_beveled_box(bm_stripe, (sgn * (hw * 0.995), L * 0.14, 1.15), (0.025, L * 0.62, 0.14), mat_idx=0)
    make_mesh_obj("ambulance_stripe", bm_stripe, ["body_fire"], bevel_width=0.005, bevel_segments=1)

    bm_side_glass = bmesh.new()
    for sgn in (1.0, -1.0):
        add_beveled_box(bm_side_glass, (sgn * (hw * 0.965), L * 0.12, 1.66), (0.025, 1.10, 0.42), mat_idx=0)
    add_beveled_box(bm_side_glass, (-0.34, L * 0.495, 1.72), (0.50, 0.04, 0.48), mat_idx=0)
    add_beveled_box(bm_side_glass, ( 0.34, L * 0.495, 1.72), (0.50, 0.04, 0.48), mat_idx=0)
    make_mesh_obj("ambulance_rear_glass", bm_side_glass, ["glass"], bevel_width=0.008, bevel_segments=1)

    bm_trim = bmesh.new()
    add_beveled_box(bm_trim, (0.0, L * 0.500, 0.38), (W * 0.84, 0.10, 0.10), mat_idx=0)
    add_beveled_box(bm_trim, (0.0, -L * 0.498, 0.68), (W * 0.54, 0.05, 0.22), mat_idx=0)
    make_mesh_obj("ambulance_trim", bm_trim, ["trim"], bevel_width=0.012, bevel_segments=1)

    add_side_mirrors("ambulance", hw * 0.94, -L * 0.24, 1.38, body_mat="body_ambulance", scale=1.0)
    add_wheel_axle("ambulance_wf", hw - w_wheel * 0.48, y_wf, r_wheel, w_wheel, tire_segs=20)
    add_wheel_axle("ambulance_wr", hw - w_wheel * 0.48, y_wr, r_wheel, w_wheel, tire_segs=20)

    add_siren_lightbar(-L * 0.12, H * 0.945, width=1.18, height=0.10)
    amb_hl = add_curved_lightbar("mesh_headlight", "mesh_headlight", -L * 0.500, hw * 0.76, 0.84, height=0.095, depth=0.06, curve_back=0.05, split_gap=hw * 0.42)
    conform_lightbar_to_body(amb_hl, amb_body, is_rear=False, proud_offset=0.008, back_embed=0.025)
    amb_bl = add_curved_lightbar("mesh_brakelight", "mesh_brakelight", L * 0.498, hw * 0.84, 0.88, height=0.14, depth=0.05, curve_back=0.02, split_gap=hw * 0.60)
    conform_lightbar_to_body(amb_bl, amb_body, is_rear=True, proud_offset=0.008, back_embed=0.025)

    finalize_and_export("ambulance_tw")


# ---------------------------------------------------------------------------
# 6. Fire Truck (Taiwan Fire Apparatus with Shutter Bays + Ladder)
# ---------------------------------------------------------------------------

def build_fire_truck():
    reset_scene()
    d = DIMS["fire_truck"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    hw = W * 0.485
    r_wheel, w_wheel, z_g = 0.50, 0.30, 0.32
    y_wf, y_wr = -L * 0.32, L * 0.24
    wheel_arches = [(y_wf, r_wheel * 1.15, r_wheel, 0.16), (y_wr, r_wheel * 1.15, r_wheel, 0.16)]

    cab_base = [
        {"y": -L*0.500, "z_bot": z_g+0.04, "z_sill": z_g+0.10, "z_hip": 0.92, "z_belt": 1.54, "z_roof": 2.42, "z_crown": 2.48, "w_bot": hw*0.78, "w_sill": hw*0.92, "w_hip": hw*0.96, "w_belt": hw*0.94, "w_roof": hw*0.84},
        {"y": -L*0.472, "z_bot": z_g+0.01, "z_sill": z_g+0.05, "z_hip": 0.94, "z_belt": 1.57, "z_roof": 2.60, "z_crown": 2.66, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*0.99, "w_belt": hw*0.96, "w_roof": hw*0.88},
        {"y": -L*0.435, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.95, "z_belt": 1.58, "z_roof": 2.68, "z_crown": 2.74, "w_bot": hw*0.86, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.97, "w_roof": hw*0.90},
        {"y": -L*0.200, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.95, "z_belt": 1.58, "z_roof": 2.72, "z_crown": 2.78, "w_bot": hw*0.86, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.97, "w_roof": hw*0.90},
        {"y": -L*0.140, "z_bot": z_g,      "z_sill": z_g+0.04, "z_hip": 0.95, "z_belt": 1.58, "z_roof": 2.68, "z_crown": 2.74, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*0.98, "w_belt": hw*0.95, "w_roof": hw*0.88},
    ]
    cab_st = insert_arch_stations(cab_base, [wheel_arches[0]])
    sw_r = find_station_range(cab_st, -L*0.44, -L*0.20)
    build_sculpted_car_shell(
        "fire_cab", cab_st, body_mat="body_fire",
        windshield_range=None, side_window_range=sw_r, rear_window_range=None,
        front_cap_glass=True,
        wheel_arches=[wheel_arches[0]], subsurf_levels=1,
    )

    body_base = [
        {"y": -L*0.130, "z_bot": z_g+0.04, "z_sill": z_g+0.06, "z_hip": 1.00, "z_belt": 1.75, "z_roof": 2.76, "z_crown": 2.80, "w_bot": hw*0.88, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.99, "w_roof": hw*0.94},
        {"y":  L*0.460, "z_bot": z_g+0.04, "z_sill": z_g+0.06, "z_hip": 1.00, "z_belt": 1.75, "z_roof": 2.76, "z_crown": 2.80, "w_bot": hw*0.88, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.99, "w_roof": hw*0.94},
        {"y":  L*0.498, "z_bot": z_g+0.08, "z_sill": z_g+0.12, "z_hip": 1.00, "z_belt": 1.75, "z_roof": 2.72, "z_crown": 2.76, "w_bot": hw*0.82, "w_sill": hw*0.92, "w_hip": hw*0.95, "w_belt": hw*0.94, "w_roof": hw*0.89},
    ]
    body_st = insert_arch_stations(body_base, [wheel_arches[1]])
    build_sculpted_car_shell(
        "fire_apparatus_body", body_st, body_mat="body_fire",
        windshield_range=None, side_window_range=None, rear_window_range=None,
        wheel_arches=[wheel_arches[1]], subsurf_levels=1,
    )

    bm_rim = bmesh.new()
    for sgn in (1.0, -1.0):
        for y_bay, bay_l, bay_z, bay_h in (
            (-L*0.02, 1.15, 1.55, 1.45),
            ( L*0.24, 1.25, 1.85, 0.95),
            ( L*0.40, 1.05, 1.55, 1.45),
        ):
            add_beveled_box(bm_rim, (sgn * (hw * 0.995), y_bay, bay_z), (0.04, bay_l, bay_h), mat_idx=0)
    lad_z = H - 0.12
    for lx in (-0.32, 0.32):
        add_beveled_box(bm_rim, (lx, L * 0.16, lad_z), (0.07, L * 0.64, 0.14), mat_idx=0)
    for k in range(10):
        ry = -L * 0.12 + k * (L * 0.56 / 9.0)
        add_cylinder_between(bm_rim, (-0.30, ry, lad_z), (0.30, ry, lad_z), 0.022, 0.022, segs=6, mat_idx=0)
    make_mesh_obj("fire_shutters_ladder", bm_rim, ["rim"], bevel_width=0.008, bevel_segments=1)

    bm_trim = bmesh.new()
    add_beveled_box(bm_trim, (0.0, -L*0.502, 0.54), (W*0.94, 0.14, 0.24), mat_idx=0)
    add_beveled_box(bm_trim, (0.0, -L*0.496, 1.18), (W*0.64, 0.05, 0.40), mat_idx=0)
    add_beveled_box(bm_trim, (0.0,  L*0.500, 0.52), (W*0.90, 0.12, 0.16), mat_idx=0)
    make_mesh_obj("fire_trim", bm_trim, ["trim"], bevel_width=0.012, bevel_segments=1)

    add_side_mirrors("fire", hw * 0.94, -L * 0.42, 1.95, body_mat="body_fire", scale=1.05)
    add_wheel_axle("fire_wf", hw - w_wheel * 0.48, y_wf, r_wheel, w_wheel, tire_segs=20)
    add_wheel_axle("fire_wr", hw - w_wheel * 0.48, y_wr, r_wheel, w_wheel, tire_segs=20)

    add_siren_lightbar(-L * 0.36, 2.77, width=1.60, height=0.14)
    add_curved_lightbar("mesh_headlight", "mesh_headlight", -L * 0.504, hw * 0.86, 0.86, height=0.12, depth=0.06, curve_back=0.03, split_gap=hw * 0.54)
    add_curved_lightbar("mesh_brakelight", "mesh_brakelight", L * 0.502, hw * 0.88, 0.92, height=0.16, depth=0.05, curve_back=0.02, split_gap=hw * 0.66)

    finalize_and_export("fire_truck")


# ---------------------------------------------------------------------------
# 7. City Bus (Taiwan Low-Floor Panoramic Bus — Native Flush Front Glass!)
# ---------------------------------------------------------------------------

def build_bus_city():
    reset_scene()
    d = DIMS["bus"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    hw = W * 0.485
    r_wheel, w_wheel, z_g = 0.48, 0.28, 0.26
    y_wf, y_wr = -WB * 0.52, WB * 0.48
    wheel_arches = [(y_wf, r_wheel * 1.15, r_wheel, 0.15), (y_wr, r_wheel * 1.15, r_wheel, 0.15)]

    base = [
        {"y": -L*0.500, "z_bot": z_g+0.04, "z_sill": z_g+0.12, "z_hip": 0.92, "z_belt": 1.14, "z_roof": H*0.86, "z_crown": H*0.89, "w_bot": hw*0.76, "w_sill": hw*0.90, "w_hip": hw*0.94, "w_belt": hw*0.92, "w_roof": hw*0.82},
        {"y": -L*0.478, "z_bot": z_g+0.01, "z_sill": z_g+0.05, "z_hip": 0.95, "z_belt": 1.17, "z_roof": H*0.91, "z_crown": H*0.93, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*0.99, "w_belt": hw*0.97, "w_roof": hw*0.88},
        {"y": -L*0.440, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.96, "z_belt": 1.18, "z_roof": H*0.93, "z_crown": H*0.95, "w_bot": hw*0.86, "w_sill": hw*0.97, "w_hip": hw*1.00, "w_belt": hw*0.98, "w_roof": hw*0.90},
        {"y": -L*0.300, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.96, "z_belt": 1.18, "z_roof": H*0.93, "z_crown": H*0.95, "w_bot": hw*0.88, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.98, "w_roof": hw*0.91},
        {"y":  L*0.000, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.96, "z_belt": 1.18, "z_roof": H*0.93, "z_crown": H*0.95, "w_bot": hw*0.88, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.98, "w_roof": hw*0.91},
        {"y":  L*0.320, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.96, "z_belt": 1.18, "z_roof": H*0.93, "z_crown": H*0.95, "w_bot": hw*0.88, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.98, "w_roof": hw*0.91},
        {"y":  L*0.465, "z_bot": z_g,      "z_sill": z_g+0.03, "z_hip": 0.96, "z_belt": 1.22, "z_roof": H*0.92, "z_crown": H*0.94, "w_bot": hw*0.86, "w_sill": hw*0.97, "w_hip": hw*0.99, "w_belt": hw*0.97, "w_roof": hw*0.89},
        {"y":  L*0.500, "z_bot": z_g+0.06, "z_sill": z_g+0.12, "z_hip": 0.94, "z_belt": 1.24, "z_roof": H*0.87, "z_crown": H*0.90, "w_bot": hw*0.76, "w_sill": hw*0.88, "w_hip": hw*0.92, "w_belt": hw*0.90, "w_roof": hw*0.82},
    ]
    stations = insert_arch_stations(base, wheel_arches)
    sw_r = find_station_range(stations, -L*0.44, L*0.44)
    # front_cap_glass=True creates a 100% flush native curved panoramic front windshield!
    build_sculpted_car_shell(
        "bus_body", stations, body_mat="body_traffic",
        windshield_range=None, side_window_range=sw_r, rear_window_range=None,
        front_cap_glass=True,
        wheel_arches=wheel_arches, subsurf_levels=1,
    )

    # Rear glass cleanly proud of rear face
    bm_gl = bmesh.new()
    add_beveled_box(bm_gl, (0.0, L*0.500, 2.15), (W*0.74, 0.04, 0.72), mat_idx=0)
    make_mesh_obj("bus_rear_glass", bm_gl, ["glass"], bevel_width=0.015, bevel_segments=1)

    # Low-profile aerodynamic roof HVAC pod (shares body_traffic slot -> <= 4 static slots!)
    bm_ac = bmesh.new()
    add_beveled_box(bm_ac, (0.0, -L*0.04, H*0.968), (W*0.64, L*0.40, 0.22), mat_idx=0)
    make_mesh_obj("bus_hvac_pod", bm_ac, ["body_traffic"], bevel_width=0.06, bevel_segments=2)

    # Window mullions & compact aerodynamic bus mirrors (tucked within +4% width!)
    bm_tr = bmesh.new()
    for sgn in (1.0, -1.0):
        for y_m in (-L*0.32, -L*0.12, L*0.08, L*0.28):
            add_beveled_box(bm_tr, (sgn * (hw * 0.96), y_m, 1.95), (0.03, 0.07, 1.38), mat_idx=0)
        add_cylinder_between(bm_tr, (sgn*hw*0.92, -L*0.46, 2.25), (sgn*(hw + 0.08), -L*0.49, 2.22), 0.018, 0.018, segs=6, mat_idx=0)
        add_beveled_box(bm_tr, (sgn*(hw + 0.08), -L*0.49, 2.02), (0.06, 0.12, 0.34), mat_idx=0)
    make_mesh_obj("bus_trim_mirrors", bm_tr, ["trim"], bevel_width=0.01, bevel_segments=1)

    add_wheel_axle("bus_wf", hw - w_wheel * 0.48, y_wf, r_wheel, w_wheel, tire_segs=20)
    add_wheel_axle("bus_wr", hw - w_wheel * 0.48, y_wr, r_wheel, w_wheel, tire_segs=20)

    add_curved_lightbar("mesh_headlight", "mesh_headlight", -L * 0.502, hw * 0.84, 0.78, height=0.11, depth=0.06, curve_back=0.06, split_gap=hw * 0.52)
    add_curved_lightbar("mesh_brakelight", "mesh_brakelight", L * 0.502, hw * 0.86, 0.96, height=0.14, depth=0.05, curve_back=0.04, split_gap=hw * 0.62)

    finalize_and_export("bus_city")


# ---------------------------------------------------------------------------
# 8. Garbage Truck (Taiwan Rear-Loader Compactor)
# ---------------------------------------------------------------------------

def build_garbage_truck():
    reset_scene()
    d = DIMS["garbage_truck"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    hw = W * 0.485
    r_wheel, w_wheel, z_g = 0.46, 0.27, 0.30
    y_wf, y_wr = -L * 0.30, L * 0.24
    wheel_arches = [(y_wf, r_wheel * 1.15, r_wheel, 0.15), (y_wr, r_wheel * 1.15, r_wheel, 0.15)]

    cab_base = [
        {"y": -L*0.500, "z_bot": z_g+0.04, "z_sill": z_g+0.12, "z_hip": 0.90, "z_belt": 1.48, "z_roof": 2.28, "z_crown": 2.34, "w_bot": hw*0.76, "w_sill": hw*0.90, "w_hip": hw*0.95, "w_belt": hw*0.92, "w_roof": hw*0.80},
        {"y": -L*0.468, "z_bot": z_g+0.01, "z_sill": z_g+0.05, "z_hip": 0.93, "z_belt": 1.53, "z_roof": 2.48, "z_crown": 2.54, "w_bot": hw*0.82, "w_sill": hw*0.95, "w_hip": hw*0.98, "w_belt": hw*0.95, "w_roof": hw*0.85},
        {"y": -L*0.425, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.95, "z_belt": 1.56, "z_roof": 2.58, "z_crown": 2.64, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*0.99, "w_belt": hw*0.96, "w_roof": hw*0.86},
        {"y": -L*0.210, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.95, "z_belt": 1.56, "z_roof": 2.60, "z_crown": 2.66, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*0.99, "w_belt": hw*0.96, "w_roof": hw*0.86},
        {"y": -L*0.165, "z_bot": z_g,      "z_sill": z_g+0.04, "z_hip": 0.95, "z_belt": 1.56, "z_roof": 2.56, "z_crown": 2.62, "w_bot": hw*0.82, "w_sill": hw*0.94, "w_hip": hw*0.97, "w_belt": hw*0.94, "w_roof": hw*0.84},
    ]
    cab_st = insert_arch_stations(cab_base, [wheel_arches[0]])
    sw_r = find_station_range(cab_st, -L*0.43, -L*0.21)
    build_sculpted_car_shell(
        "garbage_cab", cab_st, body_mat="body_taxi",
        windshield_range=None, side_window_range=sw_r, rear_window_range=None,
        front_cap_glass=True,
        wheel_arches=[wheel_arches[0]], subsurf_levels=1,
    )

    comp_base = [
        {"y": -L*0.145, "z_bot": 0.72, "z_sill": 0.78, "z_hip": 1.25, "z_belt": 1.95, "z_roof": H*0.96, "z_crown": H*1.00, "w_bot": hw*0.88, "w_sill": hw*0.96, "w_hip": hw*1.00, "w_belt": hw*0.98, "w_roof": hw*0.86},
        {"y":  L*0.260, "z_bot": 0.72, "z_sill": 0.78, "z_hip": 1.25, "z_belt": 1.95, "z_roof": H*0.96, "z_crown": H*1.00, "w_bot": hw*0.88, "w_sill": hw*0.96, "w_hip": hw*1.00, "w_belt": hw*0.98, "w_roof": hw*0.86},
        {"y":  L*0.380, "z_bot": 0.64, "z_sill": 0.72, "z_hip": 1.15, "z_belt": 1.85, "z_roof": H*0.88, "z_crown": H*0.91, "w_bot": hw*0.84, "w_sill": hw*0.93, "w_hip": hw*0.97, "w_belt": hw*0.95, "w_roof": hw*0.82},
        {"y":  L*0.498, "z_bot": 0.56, "z_sill": 0.64, "z_hip": 1.00, "z_belt": 1.40, "z_roof": 1.65,   "z_crown": 1.68,   "w_bot": hw*0.76, "w_sill": hw*0.86, "w_hip": hw*0.90, "w_belt": hw*0.88, "w_roof": hw*0.78},
    ]
    build_sculpted_car_shell(
        "garbage_compactor", comp_base, body_mat="body_taxi",
        windshield_range=None, side_window_range=None, rear_window_range=None,
        wheel_arches=None, subsurf_levels=1,
    )

    bm_tr = bmesh.new()
    add_beveled_box(bm_tr, (0.0, L*0.08, 0.58), (W*0.70, L*0.66, 0.24), mat_idx=0)
    add_beveled_box(bm_tr, (0.0, -L*0.502, 0.52), (W*0.92, 0.14, 0.22), mat_idx=0)
    add_beveled_box(bm_tr, (0.0, -L*0.496, 1.12), (W*0.60, 0.05, 0.36), mat_idx=0)
    add_beveled_box(bm_tr, (0.0,  L*0.494, 1.12), (W*0.70, 0.08, 0.56), mat_idx=0)
    make_mesh_obj("garbage_chassis_trim", bm_tr, ["trim"], bevel_width=0.012, bevel_segments=1)

    add_side_mirrors("garbage", hw * 0.94, -L * 0.42, 1.85, body_mat="body_taxi", scale=1.0)
    add_wheel_axle("garbage_wf", hw - w_wheel * 0.48, y_wf, r_wheel, w_wheel, tire_segs=20)
    add_wheel_axle("garbage_wr", hw - w_wheel * 0.48, y_wr, r_wheel, w_wheel, tire_segs=20)

    add_curved_lightbar("mesh_headlight", "mesh_headlight", -L * 0.504, hw * 0.84, 0.82, height=0.11, depth=0.06, curve_back=0.04, split_gap=hw * 0.52)
    add_curved_lightbar("mesh_brakelight", "mesh_brakelight", L * 0.500, hw * 0.84, 0.72, height=0.10, depth=0.05, curve_back=0.02, split_gap=hw * 0.62)

    finalize_and_export("garbage_truck")


# ---------------------------------------------------------------------------
# 9. Work Truck (Taiwan 3.5T Flatbed Utility Truck "發財車")
# ---------------------------------------------------------------------------

def build_work_truck():
    reset_scene()
    d = DIMS["work_truck"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    hw = W * 0.485
    r_wheel, w_wheel, z_g = 0.38, 0.23, 0.24
    y_wf, y_wr = -L * 0.29, L * 0.28
    wheel_arches = [(y_wf, r_wheel * 1.15, r_wheel, 0.13)]

    cab_base = [
        {"y": -L*0.500, "z_bot": z_g+0.04, "z_sill": z_g+0.12, "z_hip": 0.78, "z_belt": 1.24, "z_roof": H*0.85, "z_crown": H*0.89, "w_bot": hw*0.74, "w_sill": hw*0.88, "w_hip": hw*0.93, "w_belt": hw*0.89, "w_roof": hw*0.76},
        {"y": -L*0.464, "z_bot": z_g+0.01, "z_sill": z_g+0.05, "z_hip": 0.82, "z_belt": 1.29, "z_roof": H*0.93, "z_crown": H*0.97, "w_bot": hw*0.81, "w_sill": hw*0.94, "w_hip": hw*0.98, "w_belt": hw*0.93, "w_roof": hw*0.81},
        {"y": -L*0.415, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.84, "z_belt": 1.32, "z_roof": H*0.96, "z_crown": H*1.00, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*0.99, "w_belt": hw*0.94, "w_roof": hw*0.82},
        {"y": -L*0.180, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 0.84, "z_belt": 1.32, "z_roof": H*0.96, "z_crown": H*1.00, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*0.99, "w_belt": hw*0.94, "w_roof": hw*0.82},
        {"y": -L*0.130, "z_bot": z_g,      "z_sill": z_g+0.04, "z_hip": 0.84, "z_belt": 1.32, "z_roof": H*0.93, "z_crown": H*0.96, "w_bot": hw*0.82, "w_sill": hw*0.94, "w_hip": hw*0.97, "w_belt": hw*0.92, "w_roof": hw*0.80},
    ]
    cab_st = insert_arch_stations(cab_base, wheel_arches)
    sw_r = find_station_range(cab_st, -L*0.42, -L*0.18)
    build_sculpted_car_shell(
        "work_cab", cab_st, body_mat="body_traffic",
        windshield_range=None, side_window_range=sw_r, rear_window_range=None,
        front_cap_glass=True,
        wheel_arches=wheel_arches, subsurf_levels=1,
    )

    bm_bed = bmesh.new()
    bed_y0, bed_y1 = -L * 0.11, L * 0.495
    bed_l = bed_y1 - bed_y0
    bed_yc = 0.5 * (bed_y0 + bed_y1)
    add_beveled_box(bm_bed, (0.0, bed_yc, 0.86), (W * 0.96, bed_l, 0.12), mat_idx=0)
    add_beveled_box(bm_bed, (-hw * 0.96, bed_yc, 1.10), (0.07, bed_l, 0.40), mat_idx=0)
    add_beveled_box(bm_bed, ( hw * 0.96, bed_yc, 1.10), (0.07, bed_l, 0.40), mat_idx=0)
    add_beveled_box(bm_bed, (0.0, bed_y1 - 0.035, 1.10), (W * 0.96, 0.07, 0.40), mat_idx=0)
    make_mesh_obj("work_flatbed", bm_bed, ["body_traffic"], bevel_width=0.012, bevel_segments=1)

    bm_tr = bmesh.new()
    add_beveled_box(bm_tr, (0.0, bed_yc, 0.56), (W * 0.60, bed_l * 0.92, 0.22), mat_idx=0)
    add_beveled_box(bm_tr, (0.0, -L * 0.502, 0.46), (W * 0.92, 0.12, 0.18), mat_idx=0)
    for sx in (-hw * 0.86, 0.0, hw * 0.86):
        add_cylinder_between(bm_tr, (sx, bed_y0 + 0.05, 0.92), (sx, bed_y0 + 0.05, H * 0.94), 0.025, 0.025, segs=6, mat_idx=0)
    add_cylinder_between(bm_tr, (-hw * 0.86, bed_y0 + 0.05, H * 0.94), (hw * 0.86, bed_y0 + 0.05, H * 0.94), 0.026, 0.026, segs=6, mat_idx=0)
    add_cylinder_between(bm_tr, (-hw * 0.86, bed_y0 + 0.05, 1.56), (hw * 0.86, bed_y0 + 0.05, 1.56), 0.022, 0.022, segs=6, mat_idx=0)
    make_mesh_obj("work_trim", bm_tr, ["trim"], bevel_width=0.01, bevel_segments=1)

    bm_cargo = bmesh.new()
    add_beveled_box(bm_cargo, (-0.34, bed_yc - 0.55, 1.24), (0.74, 0.95, 0.64), mat_idx=0)
    add_beveled_box(bm_cargo, ( 0.34, bed_yc - 0.35, 1.18), (0.66, 1.15, 0.52), mat_idx=0)
    make_mesh_obj("work_cargo", bm_cargo, ["body_traffic"], bevel_width=0.022, bevel_segments=1)

    add_side_mirrors("work", hw * 0.94, -L * 0.40, 1.54, body_mat="body_traffic", scale=0.95)
    add_wheel_axle("work_wf", hw - w_wheel * 0.50, y_wf, r_wheel, w_wheel, tire_segs=20)
    add_wheel_axle("work_wr", hw - w_wheel * 0.50, y_wr, r_wheel, w_wheel, tire_segs=20)

    add_curved_lightbar("mesh_headlight", "mesh_headlight", -L * 0.502, hw * 0.82, 0.72, height=0.10, depth=0.05, curve_back=0.04, split_gap=hw * 0.50)
    add_curved_lightbar("mesh_brakelight", "mesh_brakelight", L * 0.500, hw * 0.82, 0.78, height=0.09, depth=0.04, curve_back=0.01, split_gap=hw * 0.54)

    finalize_and_export("work_truck")


# ---------------------------------------------------------------------------
# 10. Heavy Truck (Cab-Over Box Cargo Truck)
# ---------------------------------------------------------------------------

def build_heavy_truck():
    reset_scene()
    d = DIMS["heavy_truck"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    hw = W * 0.485
    r_wheel, w_wheel, z_g = 0.50, 0.29, 0.32
    y_wf, y_wr1, y_wr2 = -L * 0.33, L * 0.18, L * 0.33
    wheel_arches = [(y_wf, r_wheel * 1.15, r_wheel, 0.16)]

    cab_base = [
        {"y": -L*0.500, "z_bot": z_g+0.04, "z_sill": z_g+0.12, "z_hip": 0.95, "z_belt": 1.54, "z_roof": 2.46, "z_crown": 2.52, "w_bot": hw*0.76, "w_sill": hw*0.90, "w_hip": hw*0.95, "w_belt": hw*0.92, "w_roof": hw*0.80},
        {"y": -L*0.472, "z_bot": z_g+0.01, "z_sill": z_g+0.05, "z_hip": 0.98, "z_belt": 1.59, "z_roof": 2.74, "z_crown": 2.80, "w_bot": hw*0.83, "w_sill": hw*0.95, "w_hip": hw*0.99, "w_belt": hw*0.95, "w_roof": hw*0.85},
        {"y": -L*0.435, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 1.00, "z_belt": 1.62, "z_roof": 2.86, "z_crown": 2.92, "w_bot": hw*0.86, "w_sill": hw*0.97, "w_hip": hw*1.00, "w_belt": hw*0.96, "w_roof": hw*0.86},
        {"y": -L*0.240, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 1.00, "z_belt": 1.62, "z_roof": H*0.96, "z_crown": H*0.99, "w_bot": hw*0.86, "w_sill": hw*0.97, "w_hip": hw*1.00, "w_belt": hw*0.96, "w_roof": hw*0.88},
        {"y": -L*0.200, "z_bot": z_g,      "z_sill": z_g+0.04, "z_hip": 1.00, "z_belt": 1.62, "z_roof": H*0.95, "z_crown": H*0.98, "w_bot": hw*0.84, "w_sill": hw*0.95, "w_hip": hw*0.98, "w_belt": hw*0.95, "w_roof": hw*0.86},
    ]
    cab_st = insert_arch_stations(cab_base, wheel_arches)
    sw_r = find_station_range(cab_st, -L*0.44, -L*0.24)
    build_sculpted_car_shell(
        "heavy_cab", cab_st, body_mat="body_heavy",
        windshield_range=None, side_window_range=sw_r, rear_window_range=None,
        front_cap_glass=True,
        wheel_arches=wheel_arches, subsurf_levels=1,
    )

    bm_box = bmesh.new()
    box_y0, box_y1 = -L * 0.18, L * 0.498
    add_beveled_box(bm_box, (0.0, 0.5 * (box_y0 + box_y1), 2.10), (W * 0.98, box_y1 - box_y0, H - 1.00), mat_idx=0)
    make_mesh_obj("heavy_cargo_box", bm_box, ["body_heavy"], bevel_width=0.08, bevel_segments=2)

    bm_tr = bmesh.new()
    add_beveled_box(bm_tr, (0.0, 0.5*(box_y0+box_y1), 0.78), (W*0.64, (box_y1-box_y0)*0.94, 0.34), mat_idx=0)
    add_beveled_box(bm_tr, (0.0, -L*0.502, 0.54), (W*0.94, 0.14, 0.24), mat_idx=0)
    add_beveled_box(bm_tr, (0.0, -L*0.496, 1.18), (W*0.64, 0.05, 0.40), mat_idx=0)
    for sgn in (1.0, -1.0):
        add_beveled_box(bm_tr, (sgn*hw*0.92, -L*0.04, 0.58), (0.06, 2.10, 0.12), mat_idx=0)
        add_beveled_box(bm_tr, (sgn*hw*0.92, -L*0.04, 0.80), (0.06, 2.10, 0.12), mat_idx=0)
    make_mesh_obj("heavy_trim", bm_tr, ["trim"], bevel_width=0.012, bevel_segments=1)

    add_side_mirrors("heavy", hw * 0.94, -L * 0.43, 1.98, body_mat="body_heavy", scale=1.05)
    add_wheel_axle("heavy_wf", hw - w_wheel * 0.48, y_wf, r_wheel, w_wheel, tire_segs=20)
    add_wheel_axle("heavy_wr1", hw - w_wheel * 0.48, y_wr1, r_wheel, w_wheel, tire_segs=20)
    add_wheel_axle("heavy_wr2", hw - w_wheel * 0.48, y_wr2, r_wheel, w_wheel, tire_segs=20)

    add_curved_lightbar("mesh_headlight", "mesh_headlight", -L * 0.504, hw * 0.86, 0.86, height=0.12, depth=0.06, curve_back=0.04, split_gap=hw * 0.54)
    add_curved_lightbar("mesh_brakelight", "mesh_brakelight", L * 0.500, hw * 0.88, 0.92, height=0.14, depth=0.05, curve_back=0.02, split_gap=hw * 0.64)

    finalize_and_export("heavy_truck")


# ---------------------------------------------------------------------------
# 11. Semi Truck (Aero Tractor + Chamfered Semi-Trailer)
# ---------------------------------------------------------------------------

def build_semi_truck():
    reset_scene()
    d = DIMS["semi_truck"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    hw = W * 0.485
    r_wheel, w_wheel, z_g = 0.52, 0.30, 0.34
    y_wf, y_wd1, y_wd2, y_wt1, y_wt2 = -L * 0.415, -L * 0.185, -L * 0.085, L * 0.305, L * 0.405
    wheel_arches = [(y_wf, r_wheel * 1.15, r_wheel, 0.16)]

    cab_base = [
        {"y": -L*0.500, "z_bot": z_g+0.06, "z_sill": z_g+0.14, "z_hip": 0.95, "z_belt": 1.38, "z_roof": 1.44, "z_crown": 1.48, "w_bot": hw*0.72, "w_sill": hw*0.86, "w_hip": hw*0.92, "w_belt": hw*0.86, "w_roof": hw*0.70},
        {"y": -L*0.440, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 1.04, "z_belt": 1.62, "z_roof": 1.70, "z_crown": 1.75, "w_bot": hw*0.84, "w_sill": hw*0.96, "w_hip": hw*1.00, "w_belt": hw*0.94, "w_roof": hw*0.80},
        {"y": -L*0.365, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 1.06, "z_belt": 1.72, "z_roof": 1.82, "z_crown": 1.88, "w_bot": hw*0.86, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.96, "w_roof": hw*0.84},
        {"y": -L*0.295, "z_bot": z_g,      "z_sill": z_g+0.02, "z_hip": 1.08, "z_belt": 1.76, "z_roof": 2.95, "z_crown": 3.04, "w_bot": hw*0.86, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.96, "w_roof": hw*0.84},
        {"y": -L*0.170, "z_bot": z_g+0.02, "z_sill": z_g+0.05, "z_hip": 1.10, "z_belt": 1.78, "z_roof": H*0.96, "z_crown": H*0.99, "w_bot": hw*0.86, "w_sill": hw*0.98, "w_hip": hw*1.00, "w_belt": hw*0.97, "w_roof": hw*0.90},
        {"y": -L*0.145, "z_bot": z_g+0.06, "z_sill": z_g+0.10, "z_hip": 1.10, "z_belt": 1.78, "z_roof": H*0.95, "z_crown": H*0.98, "w_bot": hw*0.82, "w_sill": hw*0.94, "w_hip": hw*0.97, "w_belt": hw*0.95, "w_roof": hw*0.88},
    ]
    cab_st = insert_arch_stations(cab_base, wheel_arches)
    ws_r = find_station_range(cab_st, -L*0.365, -L*0.295)
    sw_r = find_station_range(cab_st, -L*0.30, -L*0.20)
    build_sculpted_car_shell(
        "semi_tractor", cab_st, body_mat="body_heavy",
        windshield_range=ws_r, side_window_range=sw_r, rear_window_range=None,
        wheel_arches=wheel_arches, subsurf_levels=1,
    )

    bm_tr_box = bmesh.new()
    tr_y0, tr_y1 = -L * 0.125, L * 0.498
    add_beveled_box(bm_tr_box, (0.0, 0.5 * (tr_y0 + tr_y1), 2.38), (W * 0.98, tr_y1 - tr_y0, H - 1.22), mat_idx=0)
    make_mesh_obj("semi_trailer", bm_tr_box, ["body_heavy"], bevel_width=0.10, bevel_segments=2)

    bm_trim = bmesh.new()
    add_beveled_box(bm_trim, (0.0, -L * 0.14, 0.88), (W * 0.62, 2.60, 0.34), mat_idx=0)
    add_beveled_box(bm_trim, (0.0, 0.5 * (tr_y0 + tr_y1), 1.06), (W * 0.64, (tr_y1 - tr_y0) * 0.94, 0.28), mat_idx=0)
    for sgn in (1.0, -1.0):
        add_beveled_box(bm_trim, (sgn * hw * 0.94, L * 0.08, 0.72), (0.06, L * 0.30, 0.48), mat_idx=0)
    add_beveled_box(bm_trim, (0.0, -L * 0.502, 0.54), (W * 0.92, 0.16, 0.24), mat_idx=0)
    add_beveled_box(bm_trim, (0.0, -L * 0.496, 1.05), (W * 0.54, 0.06, 0.44), mat_idx=0)
    make_mesh_obj("semi_trim", bm_trim, ["trim"], bevel_width=0.012, bevel_segments=1)

    add_side_mirrors("semi", hw * 0.94, -L * 0.32, 2.15, body_mat="body_heavy", scale=1.05)
    for tag, yw in (("wf", y_wf), ("wd1", y_wd1), ("wd2", y_wd2), ("wt1", y_wt1), ("wt2", y_wt2)):
        add_wheel_axle(f"semi_{tag}", hw - w_wheel * 0.48, yw, r_wheel, w_wheel, tire_segs=18, spoke_count=5, add_inner_well=(tag == "wf"))

    add_curved_lightbar("mesh_headlight", "mesh_headlight", -L * 0.504, hw * 0.84, 0.88, height=0.12, depth=0.06, curve_back=0.07, split_gap=hw * 0.48)
    add_curved_lightbar("mesh_brakelight", "mesh_brakelight", L * 0.500, hw * 0.88, 1.06, height=0.14, depth=0.05, curve_back=0.02, split_gap=hw * 0.64)

    finalize_and_export("semi_truck")


# ---------------------------------------------------------------------------
# Sculpted Organic Human Builder (Anatomical Lofting — < 1,300 tris, Smooth!)
# ---------------------------------------------------------------------------

def build_sculpted_human(
    name_prefix,
    pose="walk",
    base_z=0.0,
    offset_y=0.0,
    torso_mat="body_traffic",
    pants_mat="body_heavy",
    head_mat="body_accent_alt",
    has_helmet=False,
    helmet_mat="body_accent_alt",
    has_visor=False,
    has_cap=False,
    subsurf_levels=0,
):
    """
    Build an organic, sculpted, anatomical clay human using smooth lofted cross-sections
    with continuous deltoid/hip blending (NEVER sphere+stick!). Stays ~1,000-1,300 tris!
    """
    objs = []

    if pose == "walk":
        pelvis_z = base_z + 0.90
        torso_lean = 0.05
        l_hip, l_knee, l_ankle = (-0.092, offset_y - 0.01, pelvis_z), (-0.095, offset_y - 0.12, base_z + 0.48), (-0.095, offset_y - 0.16, base_z + 0.065)
        r_hip, r_knee, r_ankle = ( 0.092, offset_y + 0.01, pelvis_z), ( 0.095, offset_y + 0.08, base_z + 0.47), ( 0.095, offset_y + 0.17, base_z + 0.070)
        l_sh, l_elb, l_hand = (-0.19, offset_y - 0.02, pelvis_z + 0.46), (-0.23, offset_y + 0.04, pelvis_z + 0.22), (-0.21, offset_y + 0.12, pelvis_z - 0.01)
        r_sh, r_elb, r_hand = ( 0.19, offset_y - 0.02, pelvis_z + 0.46), ( 0.23, offset_y - 0.08, pelvis_z + 0.22), ( 0.21, offset_y - 0.17, pelvis_z + 0.01)
    elif pose == "push_stroller":
        pelvis_z = base_z + 0.89
        torso_lean = 0.09
        l_hip, l_knee, l_ankle = (-0.092, offset_y - 0.01, pelvis_z), (-0.095, offset_y - 0.11, base_z + 0.47), (-0.095, offset_y - 0.14, base_z + 0.065)
        r_hip, r_knee, r_ankle = ( 0.092, offset_y + 0.01, pelvis_z), ( 0.095, offset_y + 0.08, base_z + 0.47), ( 0.095, offset_y + 0.16, base_z + 0.065)
        l_sh, l_elb, l_hand = (-0.19, offset_y - 0.04, pelvis_z + 0.45), (-0.20, offset_y - 0.23, pelvis_z + 0.24), (-0.19, offset_y - 0.44, pelvis_z + 0.12)
        r_sh, r_elb, r_hand = ( 0.19, offset_y - 0.04, pelvis_z + 0.45), ( 0.20, offset_y - 0.23, pelvis_z + 0.24), ( 0.19, offset_y - 0.44, pelvis_z + 0.12)
    elif pose == "wheelchair":
        pelvis_z = base_z + 0.54
        torso_lean = 0.02
        l_hip, l_knee, l_ankle = (-0.105, offset_y + 0.02, pelvis_z), (-0.115, offset_y - 0.33, pelvis_z - 0.02), (-0.115, offset_y - 0.37, base_z + 0.15)
        r_hip, r_knee, r_ankle = ( 0.105, offset_y + 0.02, pelvis_z), ( 0.115, offset_y - 0.33, pelvis_z - 0.02), ( 0.115, offset_y - 0.37, base_z + 0.15)
        l_sh, l_elb, l_hand = (-0.19, offset_y + 0.05, pelvis_z + 0.44), (-0.24, offset_y + 0.03, pelvis_z + 0.20), (-0.25, offset_y - 0.14, pelvis_z + 0.12)
        r_sh, r_elb, r_hand = ( 0.19, offset_y + 0.05, pelvis_z + 0.44), ( 0.24, offset_y + 0.03, pelvis_z + 0.20), ( 0.25, offset_y - 0.14, pelvis_z + 0.12)
    elif pose == "scooter":
        # Compact natural scooter commuter posture (total height ~1.45m!)
        pelvis_z = base_z + 0.72
        torso_lean = 0.13
        l_hip, l_knee, l_ankle = (-0.11, offset_y + 0.04, pelvis_z), (-0.14, offset_y - 0.26, base_z + 0.54), (-0.12, offset_y - 0.28, base_z + 0.23)
        r_hip, r_knee, r_ankle = ( 0.11, offset_y + 0.04, pelvis_z), ( 0.14, offset_y - 0.26, base_z + 0.54), ( 0.12, offset_y - 0.28, base_z + 0.23)
        l_sh, l_elb, l_hand = (-0.19, offset_y - 0.07, pelvis_z + 0.38), (-0.23, offset_y - 0.25, pelvis_z + 0.23), (-0.24, offset_y - 0.45, base_z + 0.96)
        r_sh, r_elb, r_hand = ( 0.19, offset_y - 0.07, pelvis_z + 0.38), ( 0.23, offset_y - 0.25, pelvis_z + 0.23), ( 0.24, offset_y - 0.45, base_z + 0.96)
    elif pose == "bicycle":
        # Natural forward-leaning YouBike commuter posture (total height ~1.38m!)
        pelvis_z = base_z + 0.76
        torso_lean = 0.28
        l_hip, l_knee, l_ankle = (-0.095, offset_y + 0.05, pelvis_z), (-0.11, offset_y - 0.17, base_z + 0.50), (-0.10, offset_y - 0.08, base_z + 0.22)
        r_hip, r_knee, r_ankle = ( 0.095, offset_y + 0.05, pelvis_z), ( 0.11, offset_y - 0.22, base_z + 0.58), ( 0.10, offset_y - 0.14, base_z + 0.34)
        l_sh, l_elb, l_hand = (-0.18, offset_y - 0.20, pelvis_z + 0.31), (-0.21, offset_y - 0.35, pelvis_z + 0.18), (-0.22, offset_y - 0.49, base_z + 0.92)
        r_sh, r_elb, r_hand = ( 0.18, offset_y - 0.20, pelvis_z + 0.31), ( 0.21, offset_y - 0.35, pelvis_z + 0.18), ( 0.22, offset_y - 0.49, base_z + 0.92)
    elif pose == "flagger":
        pelvis_z = base_z + 0.90
        torso_lean = 0.02
        l_hip, l_knee, l_ankle = (-0.095, offset_y, pelvis_z), (-0.10, offset_y - 0.03, base_z + 0.48), (-0.10, offset_y - 0.03, base_z + 0.065)
        r_hip, r_knee, r_ankle = ( 0.095, offset_y, pelvis_z), ( 0.10, offset_y + 0.03, base_z + 0.48), ( 0.10, offset_y + 0.03, base_z + 0.065)
        l_sh, l_elb, l_hand = (-0.19, offset_y - 0.01, pelvis_z + 0.46), (-0.22, offset_y + 0.02, pelvis_z + 0.22), (-0.20, offset_y - 0.02, pelvis_z + 0.02)
        # Shoulder/chest-height traffic marshaling gesture (keeps total height <= 1.72m!)
        r_sh, r_elb, r_hand = ( 0.19, offset_y - 0.01, pelvis_z + 0.46), ( 0.26, offset_y - 0.14, pelvis_z + 0.34), ( 0.24, offset_y - 0.32, pelvis_z + 0.42)
    else:  # crossing_guard
        pelvis_z = base_z + 0.90
        torso_lean = 0.02
        l_hip, l_knee, l_ankle = (-0.095, offset_y, pelvis_z), (-0.10, offset_y - 0.03, base_z + 0.48), (-0.10, offset_y - 0.03, base_z + 0.065)
        r_hip, r_knee, r_ankle = ( 0.095, offset_y, pelvis_z), ( 0.10, offset_y + 0.03, base_z + 0.48), ( 0.10, offset_y + 0.03, base_z + 0.065)
        l_sh, l_elb, l_hand = (-0.19, offset_y - 0.01, pelvis_z + 0.46), (-0.24, offset_y - 0.12, pelvis_z + 0.30), (-0.23, offset_y - 0.28, pelvis_z + 0.34)
        r_sh, r_elb, r_hand = ( 0.19, offset_y - 0.01, pelvis_z + 0.46), ( 0.24, offset_y - 0.16, pelvis_z + 0.34), ( 0.22, offset_y - 0.34, pelvis_z + 0.40)

    # Torso height slightly shorter on leaning scooter/bike poses to match 1.45m / 1.35m exact!
    t_h = 0.46 if pose in ("scooter", "bicycle") else 0.54
    head_offset_z = 0.57 if pose in ("scooter", "bicycle") else 0.67

    # Use >=12 radial segments everywhere so dihedral angle (30 deg) < 35 deg shade_smooth_by_angle!
    bm_torso = bmesh.new()
    torso_rings = [
        make_ellipse_ring((0.0, offset_y + 0.01,               pelvis_z - 0.06), 0.168, 0.118, 12),
        make_ellipse_ring((0.0, offset_y - torso_lean * 0.20,  pelvis_z + t_h * 0.20), 0.154, 0.106, 12),
        make_ellipse_ring((0.0, offset_y - torso_lean * 0.52,  pelvis_z + t_h * 0.52), 0.180, 0.118, 12),
        make_ellipse_ring((0.0, offset_y - torso_lean * 0.80,  pelvis_z + t_h * 0.80), 0.208, 0.116, 12),
        make_ellipse_ring((0.0, offset_y - torso_lean * 0.95,  pelvis_z + t_h * 0.94), 0.140, 0.088, 12),
        make_ellipse_ring((0.0, offset_y - torso_lean * 1.00,  pelvis_z + t_h * 1.02), 0.066, 0.064, 12),
    ]
    add_lofted_tube(bm_torso, torso_rings, mat_idx=0)

    def add_organic_limb(bm_target, p_start, p_mid, p_end, r_s, r_m, r_e, n_seg=12):
        """Smooth 12-segment organic capsule limb with gently curved elbow/knee bend (ZERO sharp creases!)."""
        p0, p1, p2 = Vector(p_start), Vector(p_mid), Vector(p_end)
        v01 = p1 - p0
        v12 = p2 - p1
        d01 = v01.normalized()
        d12 = v12.normalized()
        d_mid = (d01 + d12).normalized()
        # Smoothly round the bend corner using quadratic Bezier points around p1
        p_b0 = p1 - d01 * min(0.065, v01.length * 0.28)
        p_b2 = p1 + d12 * min(0.065, v12.length * 0.28)
        p_b1 = 0.25 * p_b0 + 0.50 * p1 + 0.25 * p_b2
        d_b0 = (p_b1 - p_b0).normalized()
        d_b2 = (p_b2 - p_b1).normalized()
        rings_l = [
            make_ellipse_ring(p0,   r_s,        r_s * 0.96, n_seg, axis_z=d01),
            make_ellipse_ring(p_b0, r_m * 1.02, r_m * 0.98, n_seg, axis_z=(d01 + d_b0).normalized()),
            make_ellipse_ring(p_b1, r_m * 0.98, r_m * 0.96, n_seg, axis_z=d_mid),
            make_ellipse_ring(p_b2, r_m * 0.95, r_m * 0.93, n_seg, axis_z=(d_b2 + d12).normalized()),
            make_ellipse_ring(p2,   r_e,        r_e * 0.92, n_seg, axis_z=d12),
        ]
        add_lofted_tube(bm_target, rings_l, mat_idx=0)

    # Pull arm roots slightly inward into torso shoulder envelope so there are ZERO detached ball shoulders!
    l_sh_in = Vector(l_sh) + Vector(( 0.032, 0.0, -0.01))
    r_sh_in = Vector(r_sh) + Vector((-0.032, 0.0, -0.01))
    add_organic_limb(bm_torso, l_sh_in, l_elb, l_hand, 0.068, 0.048, 0.035, n_seg=12)
    add_organic_limb(bm_torso, r_sh_in, r_elb, r_hand, 0.068, 0.048, 0.035, n_seg=12)
    add_ellipsoid(bm_torso, l_hand, (0.034, 0.042, 0.032), u_segs=12, v_segs=6, mat_idx=0)
    add_ellipsoid(bm_torso, r_hand, (0.034, 0.042, 0.032), u_segs=12, v_segs=6, mat_idx=0)
    objs.append(make_mesh_obj(f"{name_prefix}_torso", bm_torso, [torso_mat], subsurf_levels=subsurf_levels, smooth_angle=60.0))

    bm_legs = bmesh.new()
    add_ellipsoid(bm_legs, (0.0, offset_y, pelvis_z - 0.01), (0.162, 0.112, 0.112), u_segs=12, v_segs=8, mat_idx=0)
    add_organic_limb(bm_legs, l_hip, l_knee, l_ankle, 0.084, 0.060, 0.044, n_seg=12)
    add_organic_limb(bm_legs, r_hip, r_knee, r_ankle, 0.084, 0.060, 0.044, n_seg=12)
    for ank in (l_ankle, r_ankle):
        shoe_z = ank[2] - 0.032 if pose in ("walk", "push_stroller", "flagger", "crossing_guard") else ank[2] - 0.022
        add_ellipsoid(bm_legs, (ank[0], ank[1] - 0.045, shoe_z), (0.048, 0.102, 0.038), u_segs=12, v_segs=6, mat_idx=0)
    objs.append(make_mesh_obj(f"{name_prefix}_legs", bm_legs, [pants_mat], subsurf_levels=subsurf_levels, smooth_angle=60.0))

    head_y = offset_y - torso_lean * 1.05
    head_z = pelvis_z + head_offset_z
    bm_head = bmesh.new()
    add_cylinder_between(bm_head, (0.0, head_y + 0.01, pelvis_z + t_h * 0.90), (0.0, head_y, head_z - 0.05), 0.056, 0.050, segs=12, mat_idx=0)
    head_rings = [
        make_ellipse_ring((0.0, head_y - 0.015, head_z - 0.092), 0.048, 0.062, 12),
        make_ellipse_ring((0.0, head_y - 0.010, head_z - 0.042), 0.072, 0.088, 12),
        make_ellipse_ring((0.0, head_y,         head_z + 0.015), 0.084, 0.098, 12),
        make_ellipse_ring((0.0, head_y + 0.008, head_z + 0.075), 0.076, 0.090, 12),
        make_ellipse_ring((0.0, head_y + 0.005, head_z + 0.112), 0.042, 0.050, 12),
    ]
    add_lofted_tube(bm_head, head_rings, mat_idx=0)
    objs.append(make_mesh_obj(f"{name_prefix}_head", bm_head, [head_mat], subsurf_levels=subsurf_levels, smooth_angle=60.0))

    if has_helmet:
        bm_helm = bmesh.new()
        helm_rings = [
            make_ellipse_ring((0.0, head_y + 0.006, head_z - 0.036), 0.102, 0.116, 16),
            make_ellipse_ring((0.0, head_y + 0.004, head_z + 0.018), 0.114, 0.128, 16),
            make_ellipse_ring((0.0, head_y + 0.005, head_z + 0.074), 0.104, 0.116, 16),
            make_ellipse_ring((0.0, head_y + 0.005, head_z + 0.116), 0.072, 0.080, 16),
            make_ellipse_ring((0.0, head_y + 0.005, head_z + 0.132), 0.032, 0.036, 16),
        ]
        add_lofted_tube(bm_helm, helm_rings, mat_idx=0)
        objs.append(make_mesh_obj(f"{name_prefix}_helmet", bm_helm, [helmet_mat], smooth_angle=60.0))
        if has_visor:
            # Flush curved spherical visor band nested cleanly inside the helmet opening!
            bm_vis = bmesh.new()
            v_segs = 10
            z_rows = [
                (head_z - 0.022, 0.105, 0.118),
                (head_z + 0.012, 0.113, 0.127),
                (head_z + 0.044, 0.110, 0.123),
            ]
            v_rings = []
            for zp, rxv, ryv in z_rows:
                row = []
                for k in range(v_segs + 1):
                    # Sweep across front face (-Y): angle centered at -pi/2 (-52 deg to +52 deg)
                    a = -math.pi * 0.5 + math.radians(-52.0 + 104.0 * k / v_segs)
                    row.append(bm_vis.verts.new((math.cos(a) * rxv, head_y + 0.003 + math.sin(a) * ryv, zp)))
                v_rings.append(row)
            for ri in range(len(v_rings) - 1):
                for k in range(v_segs):
                    bm_vis.faces.new((v_rings[ri][k], v_rings[ri][k + 1], v_rings[ri + 1][k + 1], v_rings[ri + 1][k]))
            vis_obj = make_mesh_obj(f"{name_prefix}_visor", bm_vis, ["glass"], smooth_angle=60.0)
            bpy.context.view_layer.objects.active = vis_obj
            sol = vis_obj.modifiers.new("Solidify", "SOLIDIFY")
            sol.thickness = 0.007
            sol.offset = 0.0
            bpy.ops.object.modifier_apply(modifier=sol.name)
            apply_studio_normals(vis_obj, 60.0)
            objs.append(vis_obj)

    if has_cap:
        bm_cap = bmesh.new()
        add_ellipsoid(bm_cap, (0.0, head_y + 0.005, head_z + 0.072), (0.094, 0.106, 0.062), u_segs=14, v_segs=7, mat_idx=0)
        add_beveled_box(bm_cap, (0.0, head_y - 0.095, head_z + 0.052), (0.14, 0.095, 0.016), mat_idx=0, rot_euler=(math.radians(8), 0, 0))
        objs.append(make_mesh_obj(f"{name_prefix}_cap", bm_cap, [helmet_mat], bevel_width=0.005, bevel_segments=1))

    return objs, {"r_hand": Vector(r_hand), "l_hand": Vector(l_hand), "head_z": head_z}


# ---------------------------------------------------------------------------
# 12. Scooter + Sculpted Helmeted Rider (Taiwan Gogoro/SYM Style)
# ---------------------------------------------------------------------------

def build_scooter_rider():
    reset_scene()
    d = DIMS["scooter"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    r_w, w_w = 0.24, 0.115
    y_wf, y_wr = -WB * 0.50, WB * 0.50

    for tag, yw in (("wf", y_wf), ("wr", y_wr)):
        build_wheel_assembly(f"scooter_{tag}", 0.0, yw, r_w, w_w, tire_segs=18, spoke_count=5, add_inner_well=False)

    bm_body = bmesh.new()
    apron_rings = [
        make_ellipse_ring((0.0, -0.44, 0.24), 0.19, 0.11, 12),
        make_ellipse_ring((0.0, -0.56, 0.46), 0.22, 0.13, 12),
        make_ellipse_ring((0.0, -0.58, 0.72), 0.21, 0.13, 12),
        make_ellipse_ring((0.0, -0.52, 0.92), 0.16, 0.10, 12),
    ]
    add_lofted_tube(bm_body, apron_rings, mat_idx=0)

    rear_rings = [
        make_ellipse_ring((0.0, -0.18, 0.24), 0.18, 0.08, 12, axis_z=Vector((0, 1, 0.15))),
        make_ellipse_ring((0.0,  0.12, 0.36), 0.22, 0.16, 12, axis_z=Vector((0, 1, 0.25))),
        make_ellipse_ring((0.0,  0.46, 0.52), 0.24, 0.19, 12, axis_z=Vector((0, 1, 0.20))),
        make_ellipse_ring((0.0,  0.76, 0.64), 0.19, 0.15, 12, axis_z=Vector((0, 1, 0.15))),
        make_ellipse_ring((0.0,  0.90, 0.68), 0.10, 0.08, 12, axis_z=Vector((0, 1, 0.10))),
    ]
    add_lofted_tube(bm_body, rear_rings, mat_idx=0)

    add_ellipsoid(bm_body, (0.0, y_wf - 0.02, r_w + 0.15), (0.085, 0.21, 0.075), u_segs=10, v_segs=6, mat_idx=0)
    add_ellipsoid(bm_body, (0.0, -0.50, 0.96), (0.18, 0.11, 0.072), u_segs=10, v_segs=6, mat_idx=0)
    make_mesh_obj("scooter_body", bm_body, ["body_traffic"], subsurf_levels=0, smooth_angle=55.0)

    bm_tr = bmesh.new()
    add_beveled_box(bm_tr, (0.0, -0.18, 0.21), (0.38, 0.56, 0.07), mat_idx=0)
    for sx in (-0.075, 0.075):
        add_cylinder_between(bm_tr, (sx, y_wf, r_w), (sx, -0.52, 0.86), 0.022, 0.022, segs=6, mat_idx=0)
    seat_rings = [
        make_ellipse_ring((0.0, 0.02, 0.70), 0.14, 0.055, 8, axis_z=Vector((0, 1, 0.05))),
        make_ellipse_ring((0.0, 0.30, 0.73), 0.17, 0.065, 8, axis_z=Vector((0, 1, 0.05))),
        make_ellipse_ring((0.0, 0.64, 0.76), 0.16, 0.065, 8, axis_z=Vector((0, 1, 0.0))),
        make_ellipse_ring((0.0, 0.80, 0.74), 0.11, 0.045, 8, axis_z=Vector((0, 1, 0.0))),
    ]
    add_lofted_tube(bm_tr, seat_rings, mat_idx=0)
    add_cylinder_between(bm_tr, (-0.33, -0.44, 0.96), (0.33, -0.44, 0.96), 0.018, 0.018, segs=6, mat_idx=0)
    for sx in (-0.21, 0.21):
        add_cylinder_between(bm_tr, (sx, -0.48, 0.97), (sx * 1.28, -0.50, 1.13), 0.008, 0.008, segs=5, mat_idx=0)
        add_ellipsoid(bm_tr, (sx * 1.32, -0.50, 1.15), (0.050, 0.022, 0.038), u_segs=8, v_segs=5, mat_idx=0)
    add_cylinder_between(bm_tr, (0.15, 0.34, 0.26), (0.16, 0.76, 0.36), 0.046, 0.040, segs=6, mat_idx=0)
    make_mesh_obj("scooter_trim", bm_tr, ["trim"], bevel_width=0.010, bevel_segments=1)

    # Clean smooth Gogoro-style rounded-oval LED headlamp recessed into a thin dark bezel on the curved front apron
    bm_hl_bez = bmesh.new()
    add_ellipsoid(bm_hl_bez, (0.0, -0.688, 0.725), (0.088, 0.036, 0.054), u_segs=14, v_segs=6, mat_idx=0)
    make_mesh_obj("scooter_headlight_bezel", bm_hl_bez, ["trim"], smooth_angle=60.0)

    bm_hl = bmesh.new()
    add_ellipsoid(bm_hl, (0.0, -0.706, 0.725), (0.074, 0.028, 0.042), u_segs=14, v_segs=6, mat_idx=0)
    make_mesh_obj("mesh_headlight", bm_hl, ["mesh_headlight"], smooth_angle=60.0)

    bm_bl = bmesh.new()
    add_ellipsoid(bm_bl, (0.0, 0.910, 0.685), (0.082, 0.030, 0.036), u_segs=12, v_segs=6, mat_idx=0)
    make_mesh_obj("mesh_brakelight", bm_bl, ["mesh_brakelight"], smooth_angle=60.0)

    build_sculpted_human(
        "scooter_rider_human",
        pose="scooter",
        base_z=0.0,
        offset_y=0.06,
        torso_mat="body_accent",
        pants_mat="body_heavy",
        head_mat="body_accent_alt",
        has_helmet=True,
        helmet_mat="body_accent_alt",
        has_visor=True,
        subsurf_levels=0,
    )

    finalize_and_export("scooter_rider")


# ---------------------------------------------------------------------------
# 13. Bicycle + Sculpted Cyclist (Taiwan YouBike Commuter Style)
# ---------------------------------------------------------------------------

def build_bicycle_rider():
    reset_scene()
    d = DIMS["bicycle"]
    L, W, H, WB = d["length"], d["width"], d["height"], d["wheelbase"]
    r_w, w_w = 0.31, 0.048
    y_wf, y_wr = -WB * 0.50, WB * 0.50

    for tag, yw in (("wf", y_wf), ("wr", y_wr)):
        build_wheel_assembly(f"bike_{tag}", 0.0, yw, r_w, w_w, tire_segs=20, spoke_count=6, add_inner_well=False)

    bm_fr = bmesh.new()
    p_head_top = Vector((0.0, y_wf + 0.11, 0.76))
    p_head_bot = Vector((0.0, y_wf + 0.08, 0.58))
    p_bb       = Vector((0.0, 0.06, 0.27))
    p_seat_top = Vector((0.0, 0.19, 0.74))
    p_rear_ax  = Vector((0.0, y_wr, r_w))
    p_front_ax = Vector((0.0, y_wf, r_w))
    p_stem     = Vector((0.0, y_wf + 0.14, 0.92))

    add_cylinder_between(bm_fr, p_head_bot, p_head_top, 0.022, 0.022, segs=6, mat_idx=0)
    add_cylinder_between(bm_fr, p_head_bot, p_bb, 0.024, 0.024, segs=6, mat_idx=0)
    add_cylinder_between(bm_fr, p_bb, p_seat_top, 0.020, 0.020, segs=6, mat_idx=0)
    for sx in (-0.045, 0.045):
        add_cylinder_between(bm_fr, p_bb + Vector((sx*0.5, 0, 0)), p_rear_ax + Vector((sx, 0, 0)), 0.013, 0.011, segs=5, mat_idx=0)
        add_cylinder_between(bm_fr, p_seat_top + Vector((sx*0.4, 0, -0.06)), p_rear_ax + Vector((sx, 0, 0)), 0.012, 0.010, segs=5, mat_idx=0)
        add_cylinder_between(bm_fr, p_head_bot + Vector((sx*0.5, 0, 0)), p_front_ax + Vector((sx, 0, 0)), 0.015, 0.012, segs=5, mat_idx=0)
    make_mesh_obj("bike_frame", bm_fr, ["body_accent"], smooth_angle=45.0)

    bm_tr = bmesh.new()
    add_cylinder_between(bm_tr, p_head_top, p_stem, 0.016, 0.016, segs=6, mat_idx=0)
    add_cylinder_between(bm_tr, (-0.26, y_wf + 0.17, 0.92), (0.26, y_wf + 0.17, 0.92), 0.015, 0.015, segs=6, mat_idx=0)
    add_beveled_box(bm_tr, (0.0, y_wf - 0.04, 0.74), (0.29, 0.23, 0.19), mat_idx=0)
    add_ellipsoid(bm_tr, (0.0, 0.21, 0.78), (0.085, 0.130, 0.032), u_segs=8, v_segs=5, mat_idx=0)
    add_cylinder_between(bm_tr, (-0.11, 0.06, 0.27), (0.11, 0.06, 0.27), 0.014, 0.014, segs=6, mat_idx=0)
    make_mesh_obj("bike_trim", bm_tr, ["trim"], bevel_width=0.008, bevel_segments=1)

    add_curved_lightbar("mesh_headlight", "mesh_headlight", y_wf - 0.165, 0.045, 0.67, height=0.045, depth=0.04, curve_back=0.01)

    build_sculpted_human(
        "bike_rider_human",
        pose="bicycle",
        base_z=0.0,
        offset_y=0.14,
        torso_mat="body_traffic",
        pants_mat="body_heavy",
        head_mat="body_accent_alt",
        has_helmet=False,
        subsurf_levels=0,
    )

    finalize_and_export("bicycle_rider")


# ---------------------------------------------------------------------------
# 14-18. Sculpted VRUs (ALL < 2,400 tris, Smooth Organic Clay!)
# ---------------------------------------------------------------------------

def build_pedestrian():
    reset_scene()
    build_sculpted_human(
        "pedestrian",
        pose="walk",
        base_z=0.0,
        offset_y=0.0,
        torso_mat="body_traffic",
        pants_mat="body_heavy",
        head_mat="body_accent_alt",
        subsurf_levels=0,
    )
    finalize_and_export("pedestrian")


def build_stroller_ped():
    reset_scene()
    build_sculpted_human(
        "stroller_adult",
        pose="push_stroller",
        base_z=0.0,
        offset_y=0.33,
        torso_mat="body_traffic",
        pants_mat="body_heavy",
        head_mat="body_accent_alt",
        subsurf_levels=0,
    )

    # 4 clean round stroller caster wheels + hubs touching z = 0 (tight tri budget!)
    r_sw, w_sw = 0.095, 0.036
    bm_sw_t, bm_sw_r = bmesh.new(), bmesh.new()
    for yw in (-0.50, -0.12):
        for sgn in (-1.0, 1.0):
            x = sgn * 0.23
            add_cylinder_between(bm_sw_t, (x - w_sw*0.5, yw, r_sw), (x + w_sw*0.5, yw, r_sw), r_sw, r_sw, segs=16, mat_idx=0)
            add_cylinder_between(bm_sw_r, (x - w_sw*0.56, yw, r_sw), (x + w_sw*0.56, yw, r_sw), r_sw*0.55, r_sw*0.55, segs=12, mat_idx=0)
    make_mesh_obj("stroller_wheels", bm_sw_t, ["trim"], smooth_angle=45.0)
    make_mesh_obj("stroller_hubs", bm_sw_r, ["rim"], smooth_angle=45.0)

    bm_fr = bmesh.new()
    for sgn in (-1.0, 1.0):
        x = sgn * 0.21
        add_cylinder_between(bm_fr, (x, -0.50, r_sw), (x, -0.12, 0.99), 0.014, 0.014, segs=6, mat_idx=0)
        add_cylinder_between(bm_fr, (x, -0.12, r_sw), (x, -0.32, 0.52), 0.014, 0.014, segs=6, mat_idx=0)
        add_cylinder_between(bm_fr, (x, -0.50, r_sw), (x, -0.12, r_sw), 0.013, 0.013, segs=6, mat_idx=0)
    add_cylinder_between(bm_fr, (-0.21, -0.12, 0.99), (0.21, -0.12, 0.99), 0.017, 0.017, segs=6, mat_idx=0)
    add_beveled_box(bm_fr, (0.0, -0.31, 0.20), (0.35, 0.32, 0.11), mat_idx=0)
    make_mesh_obj("stroller_frame", bm_fr, ["trim"], bevel_width=0.008, bevel_segments=1)

    # Reclined stroller seat + open-front curved sun canopy arch (body_accent)
    bm_can = bmesh.new()
    add_beveled_box(bm_can, (0.0, -0.34, 0.55), (0.40, 0.48, 0.20), mat_idx=0)
    # Build open-front quarter-dome canopy hood (4 rib arcs)
    n_arc = 7
    ribs = []
    for y_r, z_r, r_x, r_z in (
        (-0.14, 0.66, 0.21, 0.22),
        (-0.24, 0.72, 0.21, 0.24),
        (-0.36, 0.72, 0.21, 0.21),
        (-0.46, 0.66, 0.20, 0.14),
    ):
        ring = []
        for k in range(n_arc):
            ang = math.pi * k / (n_arc - 1)  # 0 (+X) -> pi (-X) over top
            ring.append(bm_can.verts.new((math.cos(ang) * r_x, y_r, z_r + math.sin(ang) * r_z)))
        ribs.append(ring)
    for i in range(len(ribs) - 1):
        for k in range(n_arc - 1):
            bm_can.faces.new((ribs[i][k], ribs[i][k + 1], ribs[i + 1][k + 1], ribs[i + 1][k]))
    can_obj = make_mesh_obj("stroller_canopy", bm_can, ["body_accent"], smooth_angle=50.0)
    bpy.context.view_layer.objects.active = can_obj
    sol = can_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.020
    bpy.ops.object.modifier_apply(modifier=sol.name)
    apply_studio_normals(can_obj, 50.0)

    finalize_and_export("stroller_ped")


def build_wheelchair_user():
    reset_scene()
    build_sculpted_human(
        "wheelchair_human",
        pose="wheelchair",
        base_z=0.0,
        offset_y=0.06,
        torso_mat="body_traffic",
        pants_mat="body_heavy",
        head_mat="body_accent_alt",
        subsurf_levels=0,
    )

    r_big, r_cast = 0.31, 0.085
    # Slim authentic spoked rear wheelchair wheels + push-rims + compact front casters (< 2,200 tris!)
    bm_wc_t, bm_wc_r = bmesh.new(), bmesh.new()
    for sgn in (-1.0, 1.0):
        x = sgn * 0.30
        # Slim 18-segment rear tire (4-pt diamond/rounded tube)
        segs_w = 18
        prof_w = [
            (-0.018, r_big - 0.022),
            ( 0.000, r_big),
            ( 0.018, r_big - 0.022),
            ( 0.000, r_big - 0.044),
        ]
        t_rings = []
        for k in range(segs_w):
            a = 2.0 * math.pi * k / segs_w
            ca, sa = math.cos(a), math.sin(a)
            t_rings.append([bm_wc_t.verts.new((x + ax, 0.10 + rad * ca, r_big + rad * sa)) for ax, rad in prof_w])
        for k in range(segs_w):
            kn = (k + 1) % segs_w
            for p in range(4):
                pn = (p + 1) % 4
                bm_wc_t.faces.new((t_rings[k][p], t_rings[kn][p], t_rings[kn][pn], t_rings[k][pn]))
        # Metallic hub + 6 radial spokes + outer push-rim hoop
        add_cylinder_between(bm_wc_r, (x - 0.022, 0.10, r_big), (x + 0.022, 0.10, r_big), 0.036, 0.036, segs=10, mat_idx=0)
        for s in range(6):
            a = 2.0 * math.pi * s / 6.0
            add_cylinder_between(
                bm_wc_r,
                (x, 0.10, r_big),
                (x, 0.10 + math.cos(a) * (r_big - 0.03), r_big + math.sin(a) * (r_big - 0.03)),
                0.007, 0.006, segs=4, mat_idx=0,
            )
        # Front caster
        xc = sgn * 0.24
        add_cylinder_between(bm_wc_t, (xc - 0.015, -0.34, r_cast), (xc + 0.015, -0.34, r_cast), r_cast, r_cast, segs=12, mat_idx=0)
        add_cylinder_between(bm_wc_r, (xc - 0.017, -0.34, r_cast), (xc + 0.017, -0.34, r_cast), r_cast*0.55, r_cast*0.55, segs=8, mat_idx=0)
    make_mesh_obj("wc_wheels_tire", bm_wc_t, ["trim"], smooth_angle=50.0)
    make_mesh_obj("wc_wheels_rim", bm_wc_r, ["rim"], smooth_angle=45.0)

    bm_fr = bmesh.new()
    for sgn in (-1.0, 1.0):
        x = sgn * 0.24
        add_cylinder_between(bm_fr, (x, 0.14, 0.46), (x, 0.18, 0.94), 0.015, 0.015, segs=6, mat_idx=0)
        add_cylinder_between(bm_fr, (x, 0.18, 0.94), (x, 0.30, 0.94), 0.015, 0.015, segs=6, mat_idx=0)
        add_cylinder_between(bm_fr, (x, -0.34, r_cast), (x, -0.28, 0.46), 0.014, 0.014, segs=6, mat_idx=0)
        add_cylinder_between(bm_fr, (x, -0.28, 0.46), (x, 0.14, 0.46), 0.014, 0.014, segs=6, mat_idx=0)
        add_beveled_box(bm_fr, (x, -0.06, 0.67), (0.045, 0.36, 0.036), mat_idx=0)
        add_cylinder_between(bm_fr, (x, -0.28, 0.46), (x * 0.72, -0.40, 0.14), 0.013, 0.013, segs=5, mat_idx=0)
        add_beveled_box(bm_fr, (x * 0.60, -0.44, 0.12), (0.14, 0.16, 0.020), mat_idx=0)
    make_mesh_obj("wc_frame", bm_fr, ["trim"], bevel_width=0.0)

    bm_seat = bmesh.new()
    add_beveled_box(bm_seat, (0.0, -0.06, 0.47), (0.45, 0.44, 0.062), mat_idx=0)
    add_beveled_box(bm_seat, (0.0,  0.16, 0.72), (0.45, 0.062, 0.44), mat_idx=0)
    make_mesh_obj("wc_seat", bm_seat, ["body_accent"], bevel_width=0.014, bevel_segments=1)

    finalize_and_export("wheelchair_user")


def build_flagger():
    reset_scene()
    _, joints = build_sculpted_human(
        "flagger",
        pose="flagger",
        base_z=0.0,
        offset_y=0.0,
        torso_mat="body_accent",
        pants_mat="body_heavy",
        head_mat="body_accent_alt",
        has_helmet=True,
        helmet_mat="body_taxi",
        has_visor=False,
        subsurf_levels=0,
    )
    rh = joints["r_hand"]
    bm_bat = bmesh.new()
    # Held forward-upward cleanly within 1.70m height envelope
    add_cylinder_between(bm_bat, rh + Vector((0.0, 0.0, -0.03)), rh + Vector((0.04, -0.22, 0.32)), 0.022, 0.018, segs=8, mat_idx=0)
    make_mesh_obj("mesh_baton", bm_bat, ["mesh_baton"], smooth_angle=45.0)

    finalize_and_export("flagger")


def build_crossing_guard():
    reset_scene()
    _, joints = build_sculpted_human(
        "crossing_guard",
        pose="crossing_guard",
        base_z=0.0,
        offset_y=0.0,
        torso_mat="body_accent",
        pants_mat="body_heavy",
        head_mat="body_accent_alt",
        has_cap=True,
        helmet_mat="body_taxi",
        subsurf_levels=0,
    )
    rh = joints["r_hand"]
    bm_wand = bmesh.new()
    add_cylinder_between(bm_wand, rh + Vector((0.0, 0.0, -0.05)), rh + Vector((0.0, -0.04, 0.20)), 0.016, 0.016, segs=8, mat_idx=0)
    add_cylinder_between(bm_wand, rh + Vector((0.0, -0.065, 0.31)), rh + Vector((0.0, -0.025, 0.31)), 0.135, 0.135, segs=8, mat_idx=0)
    make_mesh_obj("mesh_baton", bm_wand, ["mesh_baton"], smooth_angle=35.0)

    finalize_and_export("crossing_guard")


# ---------------------------------------------------------------------------
# 19-23. Taiwan Signature Street Props
# ---------------------------------------------------------------------------

def build_market_stall():
    reset_scene()
    d = DIMS["stall"]
    W = d.get("width", 1.40)
    L = d.get("length", 2.50)

    bm_tbl = bmesh.new()
    add_beveled_box(bm_tbl, (0.0, 0.0, 0.78), (W * 0.96, L * 0.98, 0.07), mat_idx=0)
    for sx in (-W * 0.44, W * 0.44):
        for sy in (-L * 0.45, L * 0.45):
            add_beveled_box(bm_tbl, (sx, sy, 0.38), (0.065, 0.065, 0.76), mat_idx=0)
    make_mesh_obj("stall_table", bm_tbl, ["body_heavy"], bevel_width=0.012, bevel_segments=1)

    bm_apron = bmesh.new()
    add_beveled_box(bm_apron, (-W * 0.47, 0.0, 0.42), (0.04, L * 0.96, 0.66), mat_idx=0)
    add_beveled_box(bm_apron, (0.0, -L * 0.475, 0.42), (W * 0.94, 0.04, 0.66), mat_idx=0)
    add_beveled_box(bm_apron, (0.0,  L * 0.475, 0.42), (W * 0.94, 0.04, 0.66), mat_idx=0)
    make_mesh_obj("stall_skirt", bm_apron, ["body_accent"], bevel_width=0.012, bevel_segments=1)

    bm_crates = bmesh.new()
    bm_prod = bmesh.new()
    for cy in (-0.82, -0.27, 0.27, 0.82):
        for ix, cx in enumerate((-0.30, 0.28)):
            z_base = 0.92 if ix == 0 else 0.96
            tilt = math.radians(-10 if ix == 0 else -14)
            add_beveled_box(bm_crates, (cx, cy, z_base), (0.48, 0.48, 0.20), mat_idx=0, rot_euler=(0.0, tilt, 0.0))
            add_ellipsoid(bm_prod, (cx, cy, z_base + 0.085), (0.19, 0.19, 0.072), u_segs=8, v_segs=5, mat_idx=0)
    make_mesh_obj("stall_crates", bm_crates, ["body_accent_alt"], bevel_width=0.016, bevel_segments=1)
    make_mesh_obj("stall_produce", bm_prod, ["body_accent"], smooth_angle=50.0)

    finalize_and_export("market_stall")


def build_market_umbrella():
    reset_scene()
    d = DIMS["umbrella"]
    R = d.get("radius", 1.20)
    H = d.get("height", 2.45)
    r_pole = d.get("pole_radius", 0.042)

    bm_pole = bmesh.new()
    add_cylinder_between(bm_pole, (0.0, 0.0, 0.0), (0.0, 0.0, 0.14), 0.26, 0.22, segs=12, mat_idx=0)
    add_cylinder_between(bm_pole, (0.0, 0.0, 0.12), (0.0, 0.0, H - 0.04), r_pole, r_pole * 0.85, segs=10, mat_idx=0)
    for k in range(8):
        ang = 2.0 * math.pi * k / 8.0
        add_cylinder_between(
            bm_pole,
            (0.0, 0.0, H - 0.48),
            (math.cos(ang) * R * 0.96, math.sin(ang) * R * 0.96, H - 0.36),
            0.012, 0.010, segs=5, mat_idx=0,
        )
    make_mesh_obj("umbrella_pole_ribs", bm_pole, ["trim"], smooth_angle=45.0)

    bm_can = bmesh.new()
    n_sides = 8
    prof = [
        (0.00,   H),
        (R*0.28, H - 0.06),
        (R*0.60, H - 0.18),
        (R*0.88, H - 0.33),
        (R*1.00, H - 0.42),
        (R*1.00, H - 0.56),
    ]
    apex = bm_can.verts.new((0.0, 0.0, prof[0][1]))
    rings_u = []
    for rad, z_p in prof[1:]:
        ring = []
        for k in range(n_sides):
            ang = 2.0 * math.pi * k / n_sides
            ring.append(bm_can.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z_p)))
            ang_m = 2.0 * math.pi * (k + 0.5) / n_sides
            sag = 0.025 if rad > R * 0.5 else 0.008
            ring.append(bm_can.verts.new((math.cos(ang_m) * rad * 0.97, math.sin(ang_m) * rad * 0.97, z_p - sag)))
        rings_u.append(ring)

    n_ring = len(rings_u[0])
    for j in range(n_ring):
        jn = (j + 1) % n_ring
        f = bm_can.faces.new((apex, rings_u[0][j], rings_u[0][jn]))
        f.material_index = (j // 2) % 2
    for ri in range(len(rings_u) - 1):
        for j in range(n_ring):
            jn = (j + 1) % n_ring
            f = bm_can.faces.new((rings_u[ri][j], rings_u[ri + 1][j], rings_u[ri + 1][jn], rings_u[ri][jn]))
            f.material_index = (j // 2) % 2

    can_obj = make_mesh_obj("umbrella_canopy", bm_can, ["body_accent", "body_accent_alt"], subsurf_levels=1, smooth_angle=40.0)
    bpy.context.view_layer.objects.active = can_obj
    sol = can_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.018
    bpy.ops.object.modifier_apply(modifier=sol.name)
    apply_studio_normals(can_obj, 40.0)

    finalize_and_export("market_umbrella")


def build_night_stall():
    reset_scene()
    d = DIMS["night_stall"]
    W = d.get("width", 1.45)
    L = d.get("length", 2.60)
    H = d.get("height", 2.35)

    bm_cart = bmesh.new()
    add_beveled_box(bm_cart, (0.0, 0.0, 0.54), (W * 0.88, L * 0.92, 0.82), mat_idx=0)
    add_beveled_box(bm_cart, (0.0, 0.0, 0.98), (W * 0.96, L * 0.98, 0.08), mat_idx=0)
    add_beveled_box(bm_cart, (0.10, -0.55, 1.12), (0.62, 0.72, 0.22), mat_idx=0)
    add_cylinder_between(bm_cart, (0.08, 0.45, 1.02), (0.08, 0.45, 1.24), 0.24, 0.22, segs=12, mat_idx=0)
    make_mesh_obj("night_stall_counter", bm_cart, ["body_heavy"], bevel_width=0.016, bevel_segments=1)

    bm_fr = bmesh.new()
    for sx in (-W * 0.44, W * 0.44):
        for sy in (-L * 0.45, L * 0.45):
            add_cylinder_between(bm_fr, (sx, sy, 0.0), (sx, sy, H - 0.34), 0.022, 0.022, segs=6, mat_idx=0)
    add_cylinder_between(bm_fr, (-W * 0.44, -L * 0.45, H - 0.34), (-W * 0.44, L * 0.45, H - 0.34), 0.018, 0.018, segs=6, mat_idx=0)
    add_cylinder_between(bm_fr, ( W * 0.44, -L * 0.45, H - 0.34), ( W * 0.44, L * 0.45, H - 0.34), 0.018, 0.018, segs=6, mat_idx=0)
    make_mesh_obj("night_stall_frame", bm_fr, ["trim"], smooth_angle=45.0)

    bm_roof = bmesh.new()
    roof_y = [-L * 0.50, -L * 0.25, 0.0, L * 0.25, L * 0.50]
    r_rings = []
    for yv in roof_y:
        pts = [
            (-W * 0.50, yv, H - 0.46),
            (-W * 0.50, yv, H - 0.30),
            (-W * 0.26, yv, H - 0.14),
            ( 0.0,      yv, H),
            ( W * 0.26, yv, H - 0.14),
            ( W * 0.50, yv, H - 0.30),
            ( W * 0.50, yv, H - 0.46),
        ]
        r_rings.append([bm_roof.verts.new(p) for p in pts])
    for i in range(len(r_rings) - 1):
        for j in range(len(r_rings[0]) - 1):
            bm_roof.faces.new((r_rings[i][j], r_rings[i][j + 1], r_rings[i + 1][j + 1], r_rings[i + 1][j]))
    roof_obj = make_mesh_obj("night_stall_canopy", bm_roof, ["body_accent"], subsurf_levels=1, smooth_angle=45.0)
    bpy.context.view_layer.objects.active = roof_obj
    sol = roof_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.024
    bpy.ops.object.modifier_apply(modifier=sol.name)
    apply_studio_normals(roof_obj, 45.0)

    bm_lan = bmesh.new()
    for ly in (-0.75, 0.0, 0.75):
        add_ellipsoid(bm_lan, (-W * 0.44, ly, H - 0.56), (0.095, 0.095, 0.125), u_segs=10, v_segs=7, mat_idx=0)
    make_mesh_obj("night_stall_lanterns", bm_lan, ["body_accent_alt"], smooth_angle=55.0)

    finalize_and_export("night_stall")


def build_traffic_cone():
    reset_scene()
    d = DIMS["cone"]
    W, H = d["width"], d["height"]

    bm_base = bmesh.new()
    add_beveled_box(bm_base, (0.0, 0.0, 0.026), (W, W, 0.052), mat_idx=0)
    make_mesh_obj("cone_base", bm_base, ["trim"], bevel_width=0.012, bevel_segments=2)

    bm_cone = bmesh.new()
    segs = 20
    z_levels = [
        (0.048, 0.145, 0),
        (0.240, 0.106, 1),
        (0.244, 0.103, 1),
        (0.350, 0.084, 0),
        (0.354, 0.086, 0),
        (0.435, 0.070, 1),
        (0.439, 0.068, 1),
        (0.555, 0.048, 0),
        (0.559, 0.050, 0),
        (H - 0.015, 0.028, 0),
        (H, 0.022, 0),
    ]
    rings_c = []
    for z, rad, _ in z_levels:
        rings_c.append([bm_cone.verts.new((math.cos(2*math.pi*k/segs)*rad, math.sin(2*math.pi*k/segs)*rad, z)) for k in range(segs)])
    for i in range(len(rings_c) - 1):
        mat_i = z_levels[i][2]
        for k in range(segs):
            kn = (k + 1) % segs
            f = bm_cone.faces.new((rings_c[i][k], rings_c[i][kn], rings_c[i + 1][kn], rings_c[i + 1][k]))
            f.material_index = mat_i
    f_top = bm_cone.faces.new(rings_c[-1])
    f_top.material_index = 0
    make_mesh_obj("cone_body", bm_cone, ["body_accent", "body_accent_alt"], smooth_angle=45.0)

    finalize_and_export("traffic_cone")


def build_utility_pole_box():
    reset_scene()
    H = 4.80

    bm_pole = bmesh.new()
    add_cylinder_between(bm_pole, (0.0, 0.0, 0.0), (0.0, 0.0, H), 0.16, 0.105, segs=14, mat_idx=0)
    add_beveled_box(bm_pole, (0.28, 0.0, 3.25), (0.42, 0.46, 0.72), mat_idx=0)
    make_mesh_obj("pole_concrete_box", bm_pole, ["body_heavy"], bevel_width=0.024, bevel_segments=2)

    bm_warn = bmesh.new()
    add_cylinder_between(bm_warn, (0.0, 0.0, 0.75), (0.0, 0.0, 1.10), 0.156, 0.152, segs=14, mat_idx=0)
    add_cylinder_between(bm_warn, (0.0, 0.0, 1.45), (0.0, 0.0, 1.78), 0.148, 0.144, segs=14, mat_idx=0)
    make_mesh_obj("pole_hazard_yellow", bm_warn, ["body_taxi"], smooth_angle=45.0)

    bm_blk = bmesh.new()
    add_cylinder_between(bm_blk, (0.0, 0.0, 1.10), (0.0, 0.0, 1.45), 0.152, 0.148, segs=14, mat_idx=0)
    make_mesh_obj("pole_hazard_black", bm_blk, ["trim"], smooth_angle=45.0)

    bm_arm = bmesh.new()
    add_beveled_box(bm_arm, (0.12, 0.0, 3.52), (0.34, 0.12, 0.06), mat_idx=0)
    add_beveled_box(bm_arm, (0.12, 0.0, 2.98), (0.34, 0.12, 0.06), mat_idx=0)
    add_beveled_box(bm_arm, (0.0, 0.0, H - 0.36), (0.12, 1.25, 0.09), mat_idx=0)
    make_mesh_obj("pole_hardware", bm_arm, ["rim"], bevel_width=0.008, bevel_segments=1)

    bm_ins = bmesh.new()
    for iy in (-0.50, 0.0, 0.50):
        add_cylinder_between(bm_ins, (0.0, iy, H - 0.31), (0.0, iy, H - 0.16), 0.055, 0.036, segs=10, mat_idx=0)
    make_mesh_obj("pole_insulators", bm_ins, ["body_accent_alt"], smooth_angle=45.0)

    finalize_and_export("utility_pole_box")


# ---------------------------------------------------------------------------
# Master Build Runner
# ---------------------------------------------------------------------------

def build_all():
    print("=" * 74)
    print("Building 23 Taiwan TAD-40 Studio-Clay SubSurf Assets via Blender 5.1")
    print("=" * 74)

    # 1-4: Passenger Vehicles (hero ego_sedan at SubSurf L2; traffic sedans/SUV/taxi tuned to <= 6,000 tris!)
    build_passenger_car("ego_sedan", "ego", body_mat="body_ego", style="ego", has_ehmi=True, panoramic_roof=True, subsurf_levels=2)
    build_passenger_car("sedan", "sedan", body_mat="body_traffic", style="sedan", subsurf_levels=1)
    build_passenger_car("suv", "suv", body_mat="body_traffic", style="suv", has_roof_rails=True, subsurf_levels=1)
    build_passenger_car("taxi_tw", "taxi", body_mat="body_taxi", style="sedan", has_taxi_sign=True, subsurf_levels=1)

    # 5-11: Emergency, Transit, Utility, Heavy Vehicles
    build_ambulance()
    build_fire_truck()
    build_bus_city()
    build_garbage_truck()
    build_work_truck()
    build_heavy_truck()
    build_semi_truck()

    # 12-13: Two-Wheelers + Sculpted Riders
    build_scooter_rider()
    build_bicycle_rider()

    # 14-18: Sculpted Organic VRUs
    build_pedestrian()
    build_stroller_ped()
    build_wheelchair_user()
    build_flagger()
    build_crossing_guard()

    # 19-23: Taiwan Signature Street Props
    build_market_stall()
    build_market_umbrella()
    build_night_stall()
    build_traffic_cone()
    build_utility_pole_box()

    print("=" * 74)
    print("ALL 23 RAW STUDIO-CLAY GLB ASSETS BUILT SUCCESSFULLY!")
    print("=" * 74)


if __name__ == "__main__":
    build_all()
