import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix

OUT_DIR = "/workspace/assets/models"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.45, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def finalize_mesh(obj, add_uv=True, add_ao=True):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    mesh = obj.data

    # Ensure UV layer exists
    if add_uv and not mesh.uv_layers:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for f in bm.faces:
            n = f.normal
            ax = abs(n.x)
            ay = abs(n.y)
            az = abs(n.z)
            for loop in f.loops:
                co = loop.vert.co
                if az >= ax and az >= ay:
                    loop[uv_layer].uv = (co.x * 0.5 + 0.5, co.y * 0.5 + 0.5)
                elif ax >= ay:
                    loop[uv_layer].uv = (co.y * 0.5 + 0.5, co.z * 0.5 + 0.5)
                else:
                    loop[uv_layer].uv = (co.x * 0.5 + 0.5, co.z * 0.5 + 0.5)
        bm.to_mesh(mesh)
        bm.free()

    # Bake height-based subtle AO into vertex color Col
    if add_ao:
        if "Col" not in mesh.color_attributes:
            mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
        col_attr = mesh.color_attributes["Col"]
        zs = [v.co.z for v in mesh.vertices]
        z_min = min(zs) if zs else 0.0
        z_max = max(zs) if zs else 1.0
        z_span = max(z_max - z_min, 0.001)
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                v = mesh.vertices[mesh.loops[li].vertex_index]
                h = (v.co.z - z_min) / z_span
                shade = 0.62 + 0.38 * math.sqrt(max(0.0, min(1.0, h)))
                col_attr.data[li].color = (shade, shade, shade, 1.0)

    obj.select_set(False)


def ground_scene_objects(objs, target_min_z=0.0):
    min_z = 1e9
    for obj in objs:
        if obj.type == "MESH":
            for v in obj.data.vertices:
                w = obj.matrix_world @ v.co
                if w.z < min_z:
                    min_z = w.z
    if min_z < 1e8:
        dz = target_min_z - min_z
        for obj in objs:
            if obj.parent is None:
                obj.location.z += dz


def add_box(name, size, loc, mat, bevel=0.02, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier="Bevel")
    obj.data.materials.append(mat)
    finalize_mesh(obj)
    return obj


def add_cyl(name, radius, depth, loc, mat, verts=20, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    finalize_mesh(obj)
    return obj


def add_cone(name, r1, r2, depth, loc, mat, verts=16, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    finalize_mesh(obj)
    return obj


def add_sphere(name, radius, loc, mat, scale=(1, 1, 1), segs=16, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.append(mat)
    finalize_mesh(obj)
    return obj


def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_lights=False,
        export_image_format="AUTO",
        export_image_quality=85,
        export_yup=True,
        export_vertex_color="ACTIVE",
    )
    print(f"Exported {path}")


# ---------------------------------------------------------------------------
# 1. 1950s Miniature Retro Sedan (facing -Y in Blender -> +Z in glTF, wait:
#    in Blender +Y is forward? Blender Y-up export maps Blender -Y to +Z and +Y to -Z.
#    We orient nose toward +Y in Blender -> -Z in Three.js (driving away from camera into the diorama!).
# ---------------------------------------------------------------------------
def build_retro_car():
    clear_scene()
    m_body = make_mat("CarBody", (0.86, 0.22, 0.14), roughness=0.22, metallic=0.15)
    m_roof = make_mat("CarRoof", (0.96, 0.91, 0.78), roughness=0.25, metallic=0.05)
    m_chrome = make_mat("Chrome", (0.88, 0.90, 0.92), roughness=0.14, metallic=0.92)
    m_glass = make_mat("Glass", (0.20, 0.34, 0.44), roughness=0.12, metallic=0.1)
    m_tire = make_mat("Tire", (0.10, 0.10, 0.11), roughness=0.82, metallic=0.0)
    m_headlight = make_mat("Headlight", (1.0, 0.95, 0.72), roughness=0.15, emission=(1.0, 0.92, 0.65), emission_strength=3.5)
    m_taillight = make_mat("Taillight", (0.95, 0.12, 0.08), roughness=0.2, emission=(1.0, 0.15, 0.08), emission_strength=2.4)

    objs = []
    # Lower body chassis (rounded 1950s pontoon fenders)
    objs.append(add_box("Chassis", (1.12, 2.25, 0.46), (0, 0, 0.42), m_body, bevel=0.12))
    # Hood slightly raised
    objs.append(add_box("Hood", (0.88, 0.90, 0.18), (0, 0.56, 0.65), m_body, bevel=0.07))
    # Rounded cabin greenhouse
    objs.append(add_box("Cabin", (0.92, 1.05, 0.44), (0, -0.15, 0.84), m_glass, bevel=0.09))
    # Two-tone cream roof cap
    objs.append(add_box("Roof", (0.96, 1.02, 0.14), (0, -0.15, 1.06), m_roof, bevel=0.06))
    # Chrome bumpers front & rear
    objs.append(add_box("FrontBumper", (1.18, 0.14, 0.13), (0, 1.16, 0.28), m_chrome, bevel=0.04))
    objs.append(add_box("RearBumper", (1.18, 0.14, 0.13), (0, -1.16, 0.28), m_chrome, bevel=0.04))
    # Front chrome grille
    objs.append(add_box("Grille", (0.62, 0.08, 0.20), (0, 1.12, 0.45), m_chrome, bevel=0.02))
    # Side chrome trim strips
    objs.append(add_box("TrimL", (0.04, 1.95, 0.05), (-0.57, 0, 0.46), m_chrome, bevel=0.01))
    objs.append(add_box("TrimR", (0.04, 1.95, 0.05), (0.57, 0, 0.46), m_chrome, bevel=0.01))
    # Round vintage headlights (front = +Y -> -Z in Three.js)
    for sx in (-0.38, 0.38):
        objs.append(add_cyl(f"HLBezel_{sx}", 0.13, 0.10, (sx, 1.10, 0.52), m_chrome, verts=16, rot=(math.pi / 2, 0, 0)))
        objs.append(add_cyl(f"HL_{sx}", 0.10, 0.06, (sx, 1.14, 0.52), m_headlight, verts=16, rot=(math.pi / 2, 0, 0)))
        # Taillights (rear = -Y -> +Z in Three.js, facing the player!)
        objs.append(add_cyl(f"TL_{sx}", 0.085, 0.08, (sx, -1.12, 0.50), m_taillight, verts=14, rot=(math.pi / 2, 0, 0)))
    # 4 Wheels + Chrome Hubcaps
    for sx in (-0.54, 0.54):
        for sy in (-0.66, 0.68):
            objs.append(add_cyl(f"Tire_{sx}_{sy}", 0.24, 0.16, (sx, sy, 0.24), m_tire, verts=18, rot=(0, math.pi / 2, 0)))
            objs.append(add_cyl(f"Hub_{sx}_{sy}", 0.13, 0.18, (sx, sy, 0.24), m_chrome, verts=16, rot=(0, math.pi / 2, 0)))

    ground_scene_objects(objs, 0.0)
    export_glb("retro_car.glb")


# ---------------------------------------------------------------------------
# 2. Physical 1950s Steering Wheel (centered at origin for smooth Z-axis rotation)
# ---------------------------------------------------------------------------
def build_steering_wheel():
    clear_scene()
    m_bakelite = make_mat("Bakelite", (0.94, 0.87, 0.72), roughness=0.18, metallic=0.05)
    m_chrome = make_mat("Chrome", (0.88, 0.90, 0.93), roughness=0.14, metallic=0.92)
    m_center = make_mat("HornCap", (0.84, 0.20, 0.12), roughness=0.22, metallic=0.12)

    objs = []
    # Outer rim torus in XY plane (rotates around local Z)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=1.0,
        minor_radius=0.11,
        major_segments=36,
        minor_segments=14,
        location=(0, 0, 0),
    )
    rim = bpy.context.active_object
    rim.name = "WheelRim"
    rim.data.materials.append(m_bakelite)
    finalize_mesh(rim)
    objs.append(rim)

    # Inner chrome horn ring
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.52,
        minor_radius=0.032,
        major_segments=28,
        minor_segments=10,
        location=(0, 0, 0.04),
    )
    ring = bpy.context.active_object
    ring.name = "HornRing"
    ring.data.materials.append(m_chrome)
    finalize_mesh(ring)
    objs.append(ring)

    # 3 chrome spokes
    for deg in (0, 120, 240):
        rad = math.radians(deg + 90)
        cx = math.cos(rad) * 0.48
        cy = math.sin(rad) * 0.48
        objs.append(add_box(f"Spoke_{deg}", (0.11, 0.92, 0.06), (cx, cy, -0.02), m_chrome, bevel=0.015, rot=(0, 0, rad - math.pi / 2)))

    # Center hub & red horn button
    objs.append(add_cyl("HubBase", 0.24, 0.24, (0, 0, -0.05), m_chrome, verts=22))
    objs.append(add_cyl("HornButton", 0.17, 0.12, (0, 0, 0.05), m_center, verts=20))

    export_glb("steering_wheel.glb")


# ---------------------------------------------------------------------------
# 3. General Miniature Town House (1950s diorama residential house)
# ---------------------------------------------------------------------------
def build_town_house():
    clear_scene()
    m_wall = make_mat("HouseWall", (0.93, 0.87, 0.74), roughness=0.58)
    m_base = make_mat("HouseFoundation", (0.58, 0.56, 0.52), roughness=0.78)
    m_roof = make_mat("HouseRoof", (0.76, 0.30, 0.18), roughness=0.42, metallic=0.05)
    m_trim = make_mat("WhiteTrim", (0.96, 0.95, 0.91), roughness=0.38)
    m_win = make_mat("WarmWindow", (1.0, 0.90, 0.58), roughness=0.25, emission=(1.0, 0.82, 0.42), emission_strength=1.35)
    m_door = make_mat("HouseDoor", (0.45, 0.25, 0.14), roughness=0.52)
    m_chimney = make_mat("ChimneyBrick", (0.62, 0.28, 0.20), roughness=0.72)

    objs = []
    # Foundation & main 2-story house box
    objs.append(add_box("Foundation", (2.35, 2.15, 0.26), (0, 0, 0.13), m_base, bevel=0.02))
    objs.append(add_box("MainBody", (2.22, 2.02, 2.10), (0, 0, 1.31), m_wall, bevel=0.04))
    # Gable pitched roof slabs + white fascia ridge
    objs.append(add_box("RoofL", (2.58, 1.46, 0.16), (0, -0.56, 2.74), m_roof, bevel=0.03, rot=(0.48, 0, 0)))
    objs.append(add_box("RoofR", (2.58, 1.46, 0.16), (0, 0.56, 2.74), m_roof, bevel=0.03, rot=(-0.48, 0, 0)))
    objs.append(add_box("RoofRidge", (2.62, 0.22, 0.18), (0, 0, 3.10), m_trim, bevel=0.02))
    # Cute miniature chimney
    objs.append(add_box("Chimney", (0.36, 0.36, 0.85), (0.62, -0.45, 3.05), m_chimney, bevel=0.02))
    objs.append(add_box("ChimneyCap", (0.44, 0.44, 0.10), (0.62, -0.45, 3.48), m_base, bevel=0.015))
    # Symmetrical street-facing doors & framed windows on both -X and +X faces
    for sx in (-1.12, 1.12):
        # Front door & small porch step
        objs.append(add_box(f"DoorFrame_{sx}", (0.10, 0.58, 0.94), (sx, -0.46, 0.72), m_trim, bevel=0.01))
        objs.append(add_box(f"Door_{sx}", (0.12, 0.46, 0.86), (sx * 1.01, -0.46, 0.70), m_door, bevel=0.01))
        objs.append(add_box(f"Porch_{sx}", (0.34, 0.76, 0.14), (sx * 1.12, -0.46, 0.14), m_base, bevel=0.015))
        # Ground floor window
        objs.append(add_box(f"Win1Frame_{sx}", (0.10, 0.72, 0.64), (sx, 0.42, 0.94), m_trim, bevel=0.01))
        objs.append(add_box(f"Win1Glow_{sx}", (0.12, 0.58, 0.50), (sx * 1.01, 0.42, 0.94), m_win, bevel=0.01))
        # Second floor pair of windows
        for sy in (-0.46, 0.44):
            objs.append(add_box(f"Win2Frame_{sx}_{sy}", (0.10, 0.58, 0.56), (sx, sy, 1.84), m_trim, bevel=0.01))
            objs.append(add_box(f"Win2Glow_{sx}_{sy}", (0.12, 0.46, 0.44), (sx * 1.01, sy, 1.84), m_win, bevel=0.01))

    ground_scene_objects(objs, 0.0)
    export_glb("town_house.glb")


# ---------------------------------------------------------------------------
# 4. General Miniature Town Shop / Small Commercial Building
# ---------------------------------------------------------------------------
def build_town_shop():
    clear_scene()
    m_stucco = make_mat("ShopStucco", (0.72, 0.83, 0.86), roughness=0.48)
    m_lower = make_mat("ShopBase", (0.94, 0.90, 0.80), roughness=0.52)
    m_roof = make_mat("ShopRoof", (0.42, 0.44, 0.46), roughness=0.68)
    m_trim = make_mat("ShopTrim", (0.96, 0.94, 0.88), roughness=0.35)
    m_awning_a = make_mat("AwningOrange", (0.90, 0.36, 0.16), roughness=0.45)
    m_awning_b = make_mat("AwningCream", (0.97, 0.94, 0.84), roughness=0.45)
    m_win = make_mat("ShopWindow", (1.0, 0.92, 0.66), roughness=0.2, emission=(1.0, 0.85, 0.48), emission_strength=1.45)
    m_sign = make_mat("ShopSign", (0.96, 0.78, 0.24), roughness=0.32, emission=(0.98, 0.78, 0.24), emission_strength=0.65)

    objs = []
    # Lower storefront & upper floor
    objs.append(add_box("LowerStore", (2.35, 2.30, 1.35), (0, 0, 0.675), m_lower, bevel=0.03))
    objs.append(add_box("UpperStore", (2.30, 2.25, 1.50), (0, 0, 2.10), m_stucco, bevel=0.03))
    # Mid cornice & flat rooftop parapet
    objs.append(add_box("MidCornice", (2.48, 2.42, 0.14), (0, 0, 1.38), m_trim, bevel=0.02))
    objs.append(add_box("RoofParapet", (2.46, 2.40, 0.26), (0, 0, 2.94), m_trim, bevel=0.02))
    objs.append(add_box("RoofDeck", (2.20, 2.14, 0.12), (0, 0, 2.90), m_roof, bevel=0.01))
    # Retro rooftop sign box
    objs.append(add_box("SignFrame", (0.28, 1.55, 0.48), (0, 0, 3.30), m_trim, bevel=0.02))
    objs.append(add_box("SignPanel", (0.32, 1.38, 0.34), (0, 0, 3.30), m_sign, bevel=0.01))

    # Symmetrical street-facing shop windows, striped awnings & upper windows on both -X and +X
    for sx in (-1.18, 1.18):
        # Large display window
        objs.append(add_box(f"ShopWinFrame_{sx}", (0.10, 1.72, 0.88), (sx, 0, 0.64), m_trim, bevel=0.01))
        objs.append(add_box(f"ShopWin_{sx}", (0.12, 1.56, 0.74), (sx * 1.01, 0, 0.64), m_win, bevel=0.01))
        # Striped awning panels
        aw_rot_y = 0.32 if sx > 0 else -0.32
        for i in range(5):
            sy = -0.76 + i * 0.38
            mat = m_awning_a if i % 2 == 0 else m_awning_b
            objs.append(
                add_box(
                    f"Awning_{sx}_{i}",
                    (0.56, 0.38, 0.08),
                    (sx * 1.18, sy, 1.24),
                    mat,
                    bevel=0.01,
                    rot=(0, aw_rot_y, 0),
                )
            )
        # Upper floor windows (3 neat panes)
        for sy in (-0.64, 0.0, 0.64):
            objs.append(add_box(f"UpWinF_{sx}_{sy}", (0.10, 0.46, 0.64), (sx * 0.98, sy, 2.14), m_trim, bevel=0.01))
            objs.append(add_box(f"UpWinG_{sx}_{sy}", (0.12, 0.36, 0.52), (sx * 0.99, sy, 2.14), m_win, bevel=0.01))

    ground_scene_objects(objs, 0.0)
    export_glb("town_shop.glb")


# ---------------------------------------------------------------------------
# 5. Obstacles: Roadblock Barrier, Wooden Cart, Vintage Oil Barrels (kept intact)
# ---------------------------------------------------------------------------
def build_obstacle_barrier():
    clear_scene()
    m_red = make_mat("WarnRed", (0.92, 0.18, 0.12), roughness=0.35)
    m_white = make_mat("WarnWhite", (0.96, 0.94, 0.88), roughness=0.35)
    m_dark = make_mat("MetalDark", (0.20, 0.21, 0.23), roughness=0.45, metallic=0.6)
    m_lamp = make_mat("AmberLamp", (1.0, 0.72, 0.12), roughness=0.2, emission=(1.0, 0.65, 0.1), emission_strength=2.5)

    objs = []
    # A-frame legs
    for sx in (-0.68, 0.68):
        objs.append(add_box(f"LegA_{sx}", (0.12, 0.14, 0.95), (sx, -0.18, 0.45), m_dark, bevel=0.015, rot=(0.24, 0, 0)))
        objs.append(add_box(f"LegB_{sx}", (0.12, 0.14, 0.95), (sx, 0.18, 0.45), m_dark, bevel=0.015, rot=(-0.24, 0, 0)))
    # Striped barricade board (3 alternating segments)
    objs.append(add_box("BoardL", (0.56, 0.14, 0.34), (-0.56, 0, 0.68), m_red, bevel=0.02))
    objs.append(add_box("BoardM", (0.56, 0.14, 0.34), (0.0, 0, 0.68), m_white, bevel=0.02))
    objs.append(add_box("BoardR", (0.56, 0.14, 0.34), (0.56, 0, 0.68), m_red, bevel=0.02))
    # Top warning beacon
    objs.append(add_cyl("Beacon", 0.12, 0.18, (0, 0, 0.96), m_lamp, verts=14))

    ground_scene_objects(objs, 0.0)
    export_glb("obs_barrier.glb")


def build_obstacle_cart():
    clear_scene()
    m_wood = make_mat("CartWood", (0.56, 0.35, 0.18), roughness=0.68)
    m_dark = make_mat("CartIron", (0.18, 0.18, 0.20), roughness=0.5, metallic=0.6)
    m_cloth = make_mat("CartCloth", (0.18, 0.46, 0.36), roughness=0.75)
    m_lantern = make_mat("CartLantern", (1.0, 0.82, 0.45), roughness=0.35, emission=(1.0, 0.72, 0.30), emission_strength=2.2)

    objs = []
    # Cart bed & side rails
    objs.append(add_box("Bed", (1.15, 1.65, 0.22), (0, 0, 0.48), m_wood, bevel=0.02))
    objs.append(add_box("Crate", (0.92, 1.15, 0.56), (0, -0.1, 0.85), m_cloth, bevel=0.05))
    # Two large spoked-look wooden wheels
    for sx in (-0.66, 0.66):
        objs.append(add_cyl(f"Wheel_{sx}", 0.42, 0.12, (sx, 0, 0.42), m_dark, verts=18, rot=(0, math.pi / 2, 0)))
        objs.append(add_cyl(f"WheelIn_{sx}", 0.32, 0.14, (sx, 0, 0.42), m_wood, verts=16, rot=(0, math.pi / 2, 0)))
    # Pull handles
    for sx in (-0.42, 0.42):
        objs.append(add_box(f"Handle_{sx}", (0.09, 0.72, 0.09), (sx, 1.05, 0.52), m_wood, bevel=0.01))
    # Hanging paper lantern on top
    objs.append(add_cyl("Pole", 0.05, 0.75, (0.42, -0.58, 0.95), m_wood, verts=10))
    objs.append(add_sphere("Lantern", 0.18, (0.42, -0.58, 1.38), m_lantern, scale=(1.0, 1.0, 1.25), segs=12, rings=8))

    ground_scene_objects(objs, 0.0)
    export_glb("obs_cart.glb")


def build_obstacle_barrel():
    clear_scene()
    m_drum = make_mat("DrumBlue", (0.16, 0.36, 0.58), roughness=0.42, metallic=0.45)
    m_stripe = make_mat("DrumYellow", (0.94, 0.74, 0.14), roughness=0.35, metallic=0.25)
    m_cone = make_mat("ConeOrange", (0.96, 0.36, 0.08), roughness=0.35)
    m_white = make_mat("ConeWhite", (0.96, 0.95, 0.90), roughness=0.35)

    objs = []
    # Main oil barrel + yellow center band
    objs.append(add_cyl("DrumMain", 0.42, 1.05, (-0.28, 0, 0.525), m_drum, verts=18))
    objs.append(add_cyl("DrumBand", 0.44, 0.28, (-0.28, 0, 0.525), m_stripe, verts=18))
    # Paired traffic cone next to barrel
    objs.append(add_box("ConeBase", (0.52, 0.52, 0.08), (0.42, 0.12, 0.04), m_cone, bevel=0.015))
    objs.append(add_cone("ConeBody", 0.22, 0.05, 0.76, (0.42, 0.12, 0.46), m_cone, verts=16))
    objs.append(add_cone("ConeStripe", 0.16, 0.11, 0.18, (0.42, 0.12, 0.52), m_white, verts=16))

    ground_scene_objects(objs, 0.0)
    export_glb("obs_barrel.glb")


# ---------------------------------------------------------------------------
# 6. General Town Roadside Props: Green Street Tree & Regular Street Lamp
# ---------------------------------------------------------------------------
def build_street_tree():
    clear_scene()
    m_planter = make_mat("PlanterConcrete", (0.64, 0.63, 0.59), roughness=0.78)
    m_trunk = make_mat("TreeBark", (0.36, 0.24, 0.14), roughness=0.78)
    m_leaf_main = make_mat("LeafGreen", (0.20, 0.54, 0.24), roughness=0.52)
    m_leaf_hi = make_mat("LeafLight", (0.34, 0.68, 0.28), roughness=0.48)

    objs = []
    # Neat sidewalk planter curb
    objs.append(add_box("Planter", (0.86, 0.86, 0.20), (0, 0, 0.10), m_planter, bevel=0.02))
    # Clean cylindrical trunk
    objs.append(add_cyl("Trunk", 0.18, 1.55, (0, 0, 0.92), m_trunk, verts=12))
    # Lush rounded miniature toy-diorama green foliage puffs
    objs.append(add_sphere("CanopyMain", 0.98, (0, 0, 2.22), m_leaf_main, scale=(1.05, 1.05, 0.92)))
    objs.append(add_sphere("CanopySideL", 0.70, (-0.56, 0.24, 1.98), m_leaf_hi, scale=(1.0, 1.0, 0.86)))
    objs.append(add_sphere("CanopySideR", 0.72, (0.54, -0.22, 2.02), m_leaf_main, scale=(1.0, 1.0, 0.86)))
    objs.append(add_sphere("CanopyTop", 0.62, (0.04, 0.06, 2.82), m_leaf_hi, scale=(1.0, 1.0, 0.82)))

    ground_scene_objects(objs, 0.0)
    export_glb("street_tree.glb")


def build_street_lamp():
    clear_scene()
    m_pole = make_mat("LampMetal", (0.22, 0.28, 0.26), roughness=0.35, metallic=0.72)
    m_chrome = make_mat("LampChrome", (0.84, 0.87, 0.90), roughness=0.18, metallic=0.88)
    m_bulb = make_mat("LampBulb", (1.0, 0.94, 0.74), roughness=0.18, emission=(1.0, 0.88, 0.56), emission_strength=3.2)

    objs = []
    # Cast-iron stepped pedestal base
    objs.append(add_cyl("BaseLower", 0.28, 0.22, (0, 0, 0.11), m_pole, verts=14))
    objs.append(add_cyl("BaseUpper", 0.18, 0.34, (0, 0, 0.36), m_pole, verts=14))
    # Slender metal street lamp pole
    objs.append(add_cyl("Pole", 0.085, 2.45, (0, 0, 1.72), m_pole, verts=14))
    # Chrome collar ring near top
    objs.append(add_cyl("Collar", 0.13, 0.10, (0, 0, 2.86), m_chrome, verts=14))
    # Classic 1950s frosted globe lamp & metal dome shade
    objs.append(add_sphere("LampGlobe", 0.26, (0, 0, 3.12), m_bulb, scale=(1.0, 1.0, 1.08), segs=16, rings=10))
    objs.append(add_cone("LampCap", 0.38, 0.12, 0.18, (0, 0, 3.38), m_pole, verts=16))
    objs.append(add_sphere("LampFinial", 0.07, (0, 0, 3.50), m_chrome, segs=10, rings=8))

    ground_scene_objects(objs, 0.0)
    export_glb("street_lamp.glb")


if __name__ == "__main__":
    build_retro_car()
    build_steering_wheel()
    build_town_house()
    build_town_shop()
    build_obstacle_barrier()
    build_obstacle_cart()
    build_obstacle_barrel()
    build_street_tree()
    build_street_lamp()
    print("All models built successfully.")
