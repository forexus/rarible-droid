"""
Rarible Royale - turn a high-poly car OBJ into a game-ready, drivable glTF (Blender 5.2).

  blender -b -P tools/royale/blender_vehicle.py -- <car.obj> <out.glb> [length_m] [body_tris] [tex_px]

Example (the Maserati MC20 you added):
  blender -b -P tools/royale/blender_vehicle.py -- "Maserati_MC20_2021_obj/Maserati_MC20_2021.obj" public/royale/vehicles/maserati.glb 4.67 30000 512

What it does:
  * imports the OBJ (Z-up), scales it to the real car length, faces it down -Z for the game,
    puts the ground contact at y = 0 and the centre between the axles at the origin
  * finds the four wheels from the tyre parts, gathers rims/brakes around each, and exports them
    as separate nodes named wheel_FL / wheel_FR / wheel_RL / wheel_RR (pivot at the hub) so the
    game can spin and steer them
  * decimates the body to the triangle budget, shrinks textures, exports one binary .glb
  * the paint material is renamed "paint" so the game can recolour each spawned car
"""
import bpy
import math
import os
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SRC = argv[0]
OUT = os.path.abspath(argv[1])
LENGTH = float(argv[2]) if len(argv) > 2 else 4.6
BODY_TRIS = int(argv[3]) if len(argv) > 3 else 30000
TEX = int(argv[4]) if len(argv) > 4 else 512
WHEEL_TRIS = 2500
PAINT_NAMES = ("body", "paint", "carpaint", "car_paint")

bpy.ops.wm.read_factory_settings(use_empty=True)
if os.environ.get("VEH_UP", "Z") == "Y":
    bpy.ops.wm.obj_import(filepath=SRC, use_split_groups=True)
else:
    bpy.ops.wm.obj_import(filepath=SRC, up_axis="Z", forward_axis="Y", use_split_groups=True)
objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
# optional clean-up: drop badge/wordmark parts, split all-in-one wheel parts into the four corners
for o in list(objs):
    if o.name.split(".")[0] in [n for n in os.environ.get("VEH_DROP", "").split(",") if n]:
        bpy.data.objects.remove(o)
objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in list(objs):
    if o.name.split(".")[0] not in [n for n in os.environ.get("VEH_SPLIT", "").split(",") if n]:
        continue
    import bmesh
    mw = o.matrix_world
    cx = sum((mw @ v.co).x for v in o.data.vertices) / len(o.data.vertices)
    cy = sum((mw @ v.co).y for v in o.data.vertices) / len(o.data.vertices)
    for fy in (0, 1):
        for fx in (0, 1):
            dup = o.copy()
            dup.data = o.data.copy()
            dup.name = f"{o.name}_q{fy}{fx}"
            bpy.context.scene.collection.objects.link(dup)
            bm = bmesh.new()
            bm.from_mesh(dup.data)
            dead = []
            for f in bm.faces:
                c = mw @ f.calc_center_median()
                if (c.y > cy) != bool(fy) or (c.x > cx) != bool(fx):
                    dead.append(f)
            bmesh.ops.delete(bm, geom=dead, context="FACES")
            bm.to_mesh(dup.data)
            bm.free()
            dup.data.update()
    bpy.data.objects.remove(o)
bpy.context.view_layer.update()
objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and len(o.data.polygons)]
FRONT_NEG_Y = os.environ.get("VEH_FRONT", "-y") == "-y"
print(f"[vehicle] {len(objs)} parts")


def world_bbox(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


# --- overall bounds, scale to real length, length along Y ---
lo = Vector((1e9, 1e9, 1e9))
hi = Vector((-1e9, -1e9, -1e9))
for o in objs:
    a, b = world_bbox(o)
    lo = Vector(map(min, lo, a))
    hi = Vector(map(max, hi, b))
size = hi - lo
length_axis = "y" if size.y >= size.x else "x"
s = LENGTH / (size.y if length_axis == "y" else size.x)

# --- wheels: tyre parts, clustered into four corners ---
for o in objs:
    if o.name.startswith(("Headlights", "Taillights")):
        a, b = world_bbox(o); print("[vehicle] lights", o.name, tuple(round(v, 1) for v in (a + b) / 2))
tyres = [o for o in objs if "tire" in o.name.lower() or "tyre" in o.name.lower() or ("wheel" in o.name.lower() and "base" not in o.name.lower())]
centres = []
for t in tyres:
    a, b = world_bbox(t)
    centres.append(((a + b) / 2, (b - a)))
corners = {}
for c, dim in centres:
    key = ("F" if (c.y < (lo.y + hi.y) / 2) == FRONT_NEG_Y else "R") + ("L" if c.x < (lo.x + hi.x) / 2 else "R")
    corners.setdefault(key, []).append((c, dim))
wheels = {}
for key, lst in corners.items():
    cen = sum((c for c, _ in lst), Vector()) / len(lst)
    rad = max(max(d.y, d.z) for _, d in lst) / 2
    wheels[key] = (cen, rad)
print("[vehicle] wheels:", {k: (tuple(round(x, 1) for x in v[0]), round(v[1], 1)) for k, v in wheels.items()})

groups = {k: [] for k in wheels}
body = []
for o in objs:
    a, b = world_bbox(o)
    c = (a + b) / 2
    d = b - a
    home = None
    for k, (wc, wr) in wheels.items():
        if (c - wc).length < wr * 0.9 and max(d.y, d.z) <= wr * 2.3:
            home = k
            break
    (groups[home] if home else body).append(o)


def join(lst, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in lst:
        o.select_set(True)
    bpy.context.view_layer.objects.active = lst[0]
    if len(lst) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    return ob


def decimate(ob, budget):
    tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if tris > budget:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = max(0.01, budget / tris)
        m.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=m.name)
    return sum(len(p.vertices) - 2 for p in ob.data.polygons), tris


body_ob = join(body, "body")
wheel_obs = {k: join(v, f"wheel_{k}") for k, v in groups.items() if v}

# axle centre -> origin, ground -> 0
axle_mid = sum((w[0] for w in wheels.values()), Vector()) / max(1, len(wheels))
ground = lo.z
for ob in [body_ob, *wheel_obs.values()]:
    ob.location -= Vector((axle_mid.x, axle_mid.y, ground))
for k, ob in wheel_obs.items():
    wc = wheels[k][0] - Vector((axle_mid.x, axle_mid.y, ground))
    # pivot each wheel at its hub
    bpy.context.scene.cursor.location = wc
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")

root = bpy.data.objects.new("car", None)
bpy.context.scene.collection.objects.link(root)
for ob in [body_ob, *wheel_obs.values()]:
    ob.parent = root
# front of the source car is -Y here; rotate so it ends up facing -Z in glTF
front_is_neg_y = FRONT_NEG_Y
root.rotation_euler = (0, 0, math.pi if front_is_neg_y else 0)
root.scale = (s, s, s)

b_after, b_before = decimate(body_ob, BODY_TRIS)
for ob in wheel_obs.values():
    decimate(ob, WHEEL_TRIS)
print(f"[vehicle] body {b_before} -> {b_after} tris, scale {s:.5f}")

# materials: paint slot renamed, textures shrunk
for mat in bpy.data.materials:
    if mat.name.split(".")[0].lower() in PAINT_NAMES:
        mat.name = "paint"
    if mat.node_tree:
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > TEX:
                w, h = n.image.size
                n.image.scale(TEX, max(1, int(TEX * h / w)))
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_image_format="JPEG",
    export_cameras=False,
    export_lights=False,
    export_animations=False,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
)
print(f"[vehicle] wrote {OUT} ({os.path.getsize(OUT) / 1e6:.1f} MB)")
