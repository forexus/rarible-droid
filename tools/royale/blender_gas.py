#!/usr/bin/env python3
"""
Rarible Royale - the Rarible gas station, modelled in Blender (python3 tools/royale/blender_gas.py [preview.png]).

Matches the brand reference: a rounded yellow canopy with a big black "R" on every side, black underside with
downlights and a yellow LED edge, three black pillars with an "R" panel and hazard stripes, two black pumps with
yellow keypads and hoses, on a rounded concrete island.

Writes public/royale/planet/kit_gas.glb: one object "gas_station", metres, centred, base at y = 0,
x = along the road (16 m canopy), z = across (10 m). Colliders in globe3d.py follow GAS_COLLIDERS below.
"""
import math, os, sys
import bpy, bmesh

ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale", "planet"))

# x, y, z centre and size (Blender: x along, y across, z up) - also used by the game's colliders
PILLARS = [(-5.4, -1.3), (0.4, 1.6), (5.4, 1.3)]
PUMPS = [(-2.7, -0.5), (2.9, 0.4)]
CANOPY = dict(w=16.0, d=10.0, y0=6.0, h=1.5)
ISLAND = dict(w=14.4, d=6.4, h=0.3)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def mat(name, col, rough=0.5, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m


def srgb(h):
    h = h.lstrip("#")
    return tuple(((int(h[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (0, 2, 4))


YELLOW = mat("rr_yellow", srgb("#ffe100"), 0.32, 0.0, srgb("#ffd400"), 0.35)
BLACK = mat("rr_black", srgb("#1a1a1c"), 0.45)
SATIN = mat("rr_satin", srgb("#2a2a2e"), 0.3, 0.2)
CONCRETE = mat("rr_concrete", srgb("#4a4a4c"), 0.85)
CURB = mat("rr_curb", srgb("#5c5c5e"), 0.8)
LED = mat("rr_led", srgb("#ffd60a"), 0.3, 0.0, srgb("#ffe040"), 4.0)
LIGHT = mat("rr_light", srgb("#fff4d6"), 0.3, 0.0, srgb("#fff4d6"), 6.0)
SCREEN = mat("rr_screen", srgb("#ffe14d"), 0.3, 0.0, srgb("#ffe14d"), 1.5)
CHROME = mat("rr_chrome", srgb("#c8c8cc"), 0.15, 1.0)
LCD = mat("rr_lcd", srgb("#2d3436"), 0.2, 0.0, srgb("#6c7a80"), 0.3)

# hazard stripe texture
img = bpy.data.images.new("hazard", 96, 64)
px = []
for y in range(64):
    for x in range(96):
        on = ((x + y) // 32) % 2 == 0
        c = (1.0, 0.86, 0.04) if on else (0.08, 0.08, 0.08)  # image pixels are sRGB already
        px += [*c, 1.0]
img.pixels = px
img.pack()
HAZARD = bpy.data.materials.new("rr_hazard")
HAZARD.use_nodes = True
t = HAZARD.node_tree.nodes.new("ShaderNodeTexImage")
t.image = img
HAZARD.node_tree.links.new(t.outputs["Color"], HAZARD.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
HAZARD.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.5

objs = []


def box(name, cx, cy, cz, sx, sy, sz, m, bevel=0.0, segs=3):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, cz))
    o = bpy.context.object
    o.name = name
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        b = o.modifiers.new("b", "BEVEL")
        b.width = bevel
        b.segments = segs
        b.limit_method = "ANGLE"
    o.data.materials.append(m)
    objs.append(o)
    return o


def rounded_slab(name, w, d, h, r, z0, m, top=None, side=None, bottom=None):
    """a rounded-corner slab; separate materials for top / sides / bottom"""
    bm = bmesh.new()
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for k in range(7):
            a = math.radians(a0 + k * 15)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    bot = [bm.verts.new((x, y, z0)) for x, y in pts]
    tp = [bm.verts.new((x, y, z0 + h)) for x, y in pts]
    fb = bm.faces.new(bot[::-1])
    ft = bm.faces.new(tp)
    sides = []
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        sides.append(bm.faces.new((bot[i], bot[j], tp[j], tp[i])))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    mats = [m, top or m, side or m, bottom or m]
    for mm in mats:
        o.data.materials.append(mm)
    n = len(pts)
    for i, p in enumerate(o.data.polygons):
        p.material_index = 3 if i == 0 else 1 if i == 1 else 2
    objs.append(o)
    return o


def letter_r(name, size, loc, rot, depth=0.06):
    bpy.ops.object.text_add(location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.body = "R"
    o.data.size = size
    o.data.extrude = depth
    o.data.offset = size * 0.07  # makes the stroke heavier, like the brand mark
    o.data.align_x = "CENTER"
    o.data.align_y = "CENTER"
    bpy.ops.object.convert(target="MESH")
    o.data.materials.clear()
    o.data.materials.append(BLACK)
    objs.append(o)
    return o


def stripe(c, t, n, w=0.13, L=0.5, th=0.012):
    """a slanted yellow stripe lying on a face: centre c, face tangent t, outward normal n"""
    import mathutils as mu
    c, t, n = mu.Vector(c), mu.Vector(t), mu.Vector(n)
    up = mu.Vector((0, 0, 1))
    a = (t + up).normalized()  # 45 degrees
    b = n.cross(a).normalized()
    vs = []
    for dn in (0, th):
        for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            vs.append(c + a * sa * L / 2 + b * sb * w / 2 + n * dn)
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    me = bpy.data.meshes.new("stripe")
    me.from_pydata([tuple(v) for v in vs], [], faces)
    me.materials.append(YELLOW)
    o = bpy.data.objects.new("stripe", me)
    sc.collection.objects.link(o)
    objs.append(o)


# ---------------------------------------------------------------- island
rounded_slab("island", ISLAND["w"], ISLAND["d"], ISLAND["h"], 0.9, 0.0, CONCRETE, top=CONCRETE, side=CURB, bottom=CURB)
# seams on the island top
for x in (-4.8, -1.6, 1.6, 4.8):
    box("seam", x, 0, ISLAND["h"] + 0.002, 0.03, ISLAND["d"] - 0.6, 0.004, BLACK)

# ---------------------------------------------------------------- canopy
C = CANOPY
rounded_slab("canopy", C["w"], C["d"], C["h"], 1.2, C["y0"], YELLOW, top=YELLOW, side=YELLOW, bottom=BLACK)
# yellow LED strip just under the edge and the black underside lip
rounded_slab("lip", C["w"] - 0.3, C["d"] - 0.3, 0.12, 1.05, C["y0"] - 0.12, BLACK, top=BLACK, side=LED, bottom=BLACK)
rounded_slab("soffit", C["w"] - 1.2, C["d"] - 1.2, 0.18, 0.7, C["y0"] - 0.3, BLACK, top=BLACK, side=SATIN, bottom=SATIN)
for x in (-4.6, -1.5, 1.5, 4.6):
    for y in (-2.2, 2.2):
        box("downlight", x, y, C["y0"] - 0.31, 0.7, 0.7, 0.02, LIGHT)
# the brand mark on all four sides of the canopy
zc = C["y0"] + C["h"] / 2
letter_r("R_front", 1.45, (0, -C["d"] / 2 - 0.005, zc), (math.pi / 2, 0, 0))
letter_r("R_back", 1.45, (0, C["d"] / 2 + 0.005, zc), (math.pi / 2, 0, math.pi))
letter_r("R_left", 1.3, (-C["w"] / 2 - 0.005, 0, zc), (math.pi / 2, 0, -math.pi / 2))
letter_r("R_right", 1.3, (C["w"] / 2 + 0.005, 0, zc), (math.pi / 2, 0, math.pi / 2))
# a thin yellow line under the canopy band
rounded_slab("band", C["w"] + 0.04, C["d"] + 0.04, 0.06, 1.22, C["y0"] + 0.18, YELLOW, top=YELLOW, side=LED, bottom=YELLOW)

# ---------------------------------------------------------------- pillars
H0 = ISLAND["h"]
for i, (px_, py_) in enumerate(PILLARS):
    box("pillar_base", px_, py_, H0 + 0.1, 1.3, 1.3, 0.2, SATIN, bevel=0.03)
    box("pillar", px_, py_, H0 + (C["y0"] - 0.3 - H0) / 2, 0.9, 0.9, C["y0"] - 0.3 - H0, BLACK, bevel=0.08)
    # flared head where the pillar meets the canopy
    box("pillar_head", px_, py_, C["y0"] - 0.65, 1.2, 1.2, 0.7, BLACK, bevel=0.15)
    # hazard band
    # hazard band: black ring with slanted yellow stripes on every face
    box("hazard", px_, py_, H0 + 0.8, 0.93, 0.93, 0.6, BLACK)
    for k in (-0.3, 0.0, 0.3):
        for sgn in (-1, 1):
            stripe((px_ + k, py_ + sgn * 0.468, H0 + 0.8), (1, 0, 0), (0, sgn, 0))
            stripe((px_ + sgn * 0.468, py_ + k, H0 + 0.8), (0, 1, 0), (sgn, 0, 0))
    # R panel facing the road (both sides)
    for sgn in (-1, 1):
        box("panel", px_, py_ + sgn * 0.47, H0 + 2.6, 0.56, 0.03, 1.2, SATIN, bevel=0.04)
        letter_r("R_pillar", 0.5, (px_, py_ + sgn * 0.49, H0 + 2.6), (math.pi / 2, 0, 0 if sgn < 0 else math.pi), depth=0.015)

# ---------------------------------------------------------------- pumps
for i, (px_, py_) in enumerate(PUMPS):
    z = H0
    box("pump_plinth", px_, py_, z + 0.08, 1.5, 0.95, 0.16, SATIN, bevel=0.03)
    for sx in (-0.55, 0.55):
        box("pump_post", px_ + sx, py_, z + 1.25, 0.22, 0.6, 2.2, BLACK, bevel=0.03)
    box("pump_head", px_, py_, z + 2.42, 1.42, 0.78, 0.26, BLACK, bevel=0.05)
    box("pump_body", px_, py_, z + 0.95, 0.88, 0.55, 1.6, BLACK, bevel=0.03)
    for sgn in (-1, 1):
        f = py_ + sgn * 0.28
        box("screen", px_ - 0.05, f + sgn * 0.005, z + 1.55, 0.42, 0.02, 0.16, SCREEN)
        box("lcd", px_ - 0.05, f + sgn * 0.005, z + 1.32, 0.42, 0.02, 0.18, LCD)
        box("keypad", px_ - 0.05, f + sgn * 0.006, z + 0.98, 0.5, 0.02, 0.36, YELLOW)
        for kx in (-0.13, 0.0, 0.13):
            for kz in (0.06, -0.08):
                box("key", px_ - 0.05 + kx, f + sgn * 0.02, z + 0.98 + kz, 0.08, 0.02, 0.08, BLACK)
        letter_r("R_pump", 0.34, (px_ - 0.05, f + sgn * 0.012, z + 0.45), (math.pi / 2, 0, 0 if sgn < 0 else math.pi), depth=0.01)
        # nozzle holster and hose
        box("holster", px_ + 0.36, f + sgn * 0.04, z + 1.1, 0.12, 0.1, 0.3, SATIN)
        bpy.ops.curve.primitive_bezier_curve_add(location=(0, 0, 0))
        cu = bpy.context.object
        sp = cu.data.splines[0]
        sp.bezier_points[0].co = (px_ + 0.55, f + sgn * 0.05, z + 2.25)
        sp.bezier_points[0].handle_right = (px_ + 0.85, f + sgn * 0.15, z + 1.4)
        sp.bezier_points[0].handle_left = (px_ + 0.55, f, z + 2.5)
        sp.bezier_points[1].co = (px_ + 0.38, f + sgn * 0.09, z + 1.15)
        sp.bezier_points[1].handle_left = (px_ + 0.9, f + sgn * 0.2, z + 0.3)
        sp.bezier_points[1].handle_right = (px_ + 0.3, f, z + 1.4)
        cu.data.bevel_depth = 0.028
        cu.data.bevel_resolution = 2
        cu.data.resolution_u = 10
        cu.data.materials.append(BLACK)
        bpy.ops.object.convert(target="MESH")
        objs.append(cu)
        box("nozzle", px_ + 0.38, f + sgn * 0.08, z + 1.25, 0.06, 0.08, 0.22, CHROME)

# ---------------------------------------------------------------- join, orient for the game, export
for o in objs:
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
for o in objs:
    for m in list(o.modifiers):
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=m.name)
bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
gs = bpy.context.object
gs.name = "gas_station"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
tris = sum(len(p.vertices) - 2 for p in gs.data.polygons)

if len(sys.argv) > 1 and sys.argv[-1].endswith(".png"):
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = (13, -17, 7.5)
    cam.rotation_euler = (math.radians(78), 0, math.radians(37))
    cam.data.lens = 32
    sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN"))
    sc.collection.objects.link(sun)
    sun.rotation_euler = (0.7, 0.3, 0.6)
    sun.data.energy = 3
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.25, 0.25, 0.27, 1)
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
    sc.view_settings.view_transform = "Standard"
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 24
    sc.render.resolution_x, sc.render.resolution_y = 1000, 800
    sc.render.filepath = sys.argv[-1]
    bpy.ops.render.render(write_still=True)

out = os.path.join(PUB, "kit_gas.glb")
bpy.ops.object.select_all(action="DESELECT")
gs.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_yup=True, export_image_format="AUTO")
sys.path.insert(0, ROOT)
from blender_city import compress  # noqa: E402
compress(out, 14)
print(f"gas station: {tris} triangles -> {os.path.getsize(out) / 1e6:.2f} MB")
