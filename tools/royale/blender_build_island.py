"""
Rarible Royale - build the whole 12 x 12 km island in Blender 5.2 from the game's own map data.

  blender -b -P tools/royale/blender_build_island.py -- [step_m] [out.blend]
  (or open Blender > Scripting > Open this file > Run Script)

Reads public/royale/world.json + heightmap.bin (written by worldgen.py), so Blender and the game
always show the same island: terrain, roads, every building box and staircase, bridges, ships,
the carrier, the bunker, trees, rocks, loot/vehicle/boss markers and the sea.
Use it to art-direct: replace the procedural buildings with your own meshes, paint the terrain,
then export chunks as glTF for the game.
"""
import bpy
import bmesh
import json
import math
import os
import struct
import sys

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
PUB = os.path.join(ROOT, "public", "royale")
STEP = float(argv[0]) if len(argv) > 0 else 11.72  # metres per terrain vertex (5.86 = full res, heavy)
OUT_BLEND = argv[1] if len(argv) > 1 else os.path.join(ROOT, "tools", "royale", "out", "rarible_royale_island.blend")

world = json.load(open(os.path.join(PUB, "world.json")))
RES, SIZE, HMIN, HMAX = world["res"], world["size"], world["hmin"], world["hmax"]
with open(os.path.join(PUB, "heightmap.bin"), "rb") as f:
    raw = f.read()
H = struct.unpack(f"<{RES * RES}H", raw)


def height(ix, iz):
    return HMIN + H[iz * RES + ix] / 65535 * (HMAX - HMIN)


# game coords: x east, y up, z south  ->  Blender: x east, y north (= -z), z up
def B(x, y, z):
    return (x, -z, y)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"


def collection(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def material(name, color, rough=0.85, emit=0.0, alpha=1.0, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    r, g, bl = (int(color[i:i + 2], 16) / 255 for i in (1, 3, 5))
    b.inputs["Base Color"].default_value = (r ** 2.2, g ** 2.2, bl ** 2.2, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (r, g, bl, 1)
        b.inputs["Emission Strength"].default_value = emit
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        try:
            m.surface_render_method = "BLENDED"
        except AttributeError:
            m.blend_method = "BLEND"
    return m


def mesh_object(name, coll, build):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    build(bm)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


# ------------------------------------------------------------------------------------------------
def build_terrain(coll):
    step = max(1, round(STEP / (SIZE / (RES - 1))))
    cell = SIZE / (RES - 1)
    n = (RES - 1) // step + 1
    print(f"[island] terrain {n}x{n} vertices ({step * cell:.1f} m)")
    me = bpy.data.meshes.new("Terrain")
    verts = []
    for j in range(n):
        for i in range(n):
            ix, iz = min(RES - 1, i * step), min(RES - 1, j * step)
            verts.append(B(ix * cell - SIZE / 2, height(ix, iz), iz * cell - SIZE / 2))
    faces = []
    for j in range(n - 1):
        for i in range(n - 1):
            a = j * n + i
            faces.append((a, a + n, a + n + 1, a + 1))
    me.from_pydata(verts, [], faces)
    me.update()
    # biome vertex colours (sand / grass / jungle / rock / ash)
    col = me.color_attributes.new("biome", "BYTE_COLOR", "POINT")
    for k, v in enumerate(verts):
        y = v[2]
        c = (0.12, 0.33, 0.36) if y < -0.3 else (0.85, 0.75, 0.52) if y < 2.6 else (0.33, 0.55, 0.22) if y < 60 else (0.2, 0.4, 0.18) if y < 300 else (0.45, 0.42, 0.38) if y < 440 else (0.22, 0.2, 0.2)
        col.data[k].color = (*c, 1)
    ob = bpy.data.objects.new("Terrain", me)
    coll.objects.link(ob)
    m = material("Terrain", "#7aa94a", 0.95)
    nt = m.node_tree
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "biome"
    nt.links.new(attr.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True


def build_sea(coll):
    bpy.ops.mesh.primitive_plane_add(size=SIZE * 2.2, location=(0, 0, 0))
    ob = bpy.context.active_object
    ob.name = "Sea"
    for c in ob.users_collection:
        c.objects.unlink(ob)
    coll.objects.link(ob)
    m = material("Sea", "#2fb7b0", 0.05, alpha=0.75)
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Transmission Weight"].default_value = 0.6
    ob.data.materials.append(m)


def build_boxes(coll):
    pal = world["palette"]
    mats = [material(f"pal_{i:02d}", p["c"], 0.3 if p["k"] == 1 else 0.85, emit=4.0 if p["k"] == 2 else 0.0, alpha=0.8 if p["k"] == 3 else 1.0) for i, p in enumerate(pal)]
    boxes = world["boxes"]
    nb = len(boxes) // 7
    CH = 750.0
    chunks = {}
    for i in range(nb):
        cx, cy, cz, sx, sy, sz, c = boxes[i * 7:i * 7 + 7]
        k = (int((cx + SIZE / 2) // CH), int((cz + SIZE / 2) // CH))
        chunks.setdefault(k, []).append((cx, cy, cz, sx, sy, sz, int(c)))
    print(f"[island] {nb} boxes in {len(chunks)} chunks")
    for (kx, kz), lst in chunks.items():
        def build(bm, lst=lst):
            for cx, cy, cz, sx, sy, sz, c in lst:
                res = bmesh.ops.create_cube(bm, size=1.0)
                for v in res["verts"]:
                    x, y, z = v.co.x * sx + cx, v.co.z * sy + cy, -v.co.y * sz + cz
                    v.co = B(x, y, z)
                for f in {f for v in res["verts"] for f in v.link_faces}:
                    f.material_index = c
        ob = mesh_object(f"Buildings_{kx}_{kz}", coll, build)
        for m in mats:
            ob.data.materials.append(m)


def build_ramps(coll):
    r = world["ramps"]
    n = len(r) // 8
    m = material("Stairs", "#bdb5a7", 0.9)

    def build(bm):
        for i in range(n):
            ax, ay, az, bx, by, bz, w, _ = r[i * 8:i * 8 + 8]
            dx, dz = bx - ax, bz - az
            L = math.hypot(dx, dz) or 1
            px, pz = -dz / L * w / 2, dx / L * w / 2
            pts = [(ax + px, ay, az + pz), (ax - px, ay, az - pz), (bx - px, by, bz - pz), (bx + px, by, bz + pz)]
            vs = [bm.verts.new(B(*p)) for p in pts]
            bm.faces.new(vs)
    ob = mesh_object("Stairs_Bridges", coll, build)
    ob.data.materials.append(m)
    mod = ob.modifiers.new("thickness", "SOLIDIFY")
    mod.thickness = 0.25


def build_roads(coll):
    m = material("Asphalt", "#3a3c40", 0.9)
    for idx, road in enumerate(world["roads"]):
        pts = road["pts"]
        w = road["w"] / 2

        def build(bm, pts=pts, w=w):
            prev = None
            for i, p in enumerate(pts):
                a, b_ = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
                tx, tz = b_[0] - a[0], b_[2] - a[2]
                l = math.hypot(tx, tz) or 1
                nx, nz = -tz / l * w, tx / l * w
                v1 = bm.verts.new(B(p[0] + nx, p[1] + 0.1, p[2] + nz))
                v2 = bm.verts.new(B(p[0] - nx, p[1] + 0.1, p[2] - nz))
                if prev:
                    bm.faces.new((prev[0], prev[1], v2, v1))
                prev = (v1, v2)
        ob = mesh_object(f"Road_{idx:02d}", coll, build)
        ob.data.materials.append(m)


def build_vegetation(coll):
    palm_m = material("Palm", "#4f9e35", 0.8)
    tree_m = material("JungleTree", "#2f7027", 0.8)
    rock_m = material("Rock", "#8a8174", 0.95)
    protos = {}
    bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=3.0, depth=3.0, location=(0, 0, 9))
    protos[0] = bpy.context.active_object
    protos[0].data.materials.append(palm_m)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=3.2, location=(0, 0, 6.5))
    protos[1] = bpy.context.active_object
    protos[1].data.materials.append(tree_m)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1.2, location=(0, 0, 0.6))
    protos[2] = bpy.context.active_object
    protos[2].data.materials.append(tree_m)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1.2, location=(0, 0, 0.5))
    protos[3] = bpy.context.active_object
    protos[3].data.materials.append(rock_m)
    pc = collection("_tree_prototypes")
    for p in protos.values():
        for c in p.users_collection:
            c.objects.unlink(p)
        pc.objects.link(p)
    pc.hide_render = True
    t = world["trees"]
    n = len(t) // 5
    # one point cloud per type + geometry nodes "instance on points" keeps 50k trees light
    for ty, proto in protos.items():
        pts = [B(t[i * 5], t[i * 5 + 1], t[i * 5 + 2]) for i in range(n) if int(t[i * 5 + 3]) == ty]
        if not pts:
            continue
        me = bpy.data.meshes.new(f"trees_{ty}")
        me.from_pydata(pts, [], [])
        ob = bpy.data.objects.new(["Palms", "JungleTrees", "Plants", "Rocks"][ty], me)
        coll.objects.link(ob)
        gn = ob.modifiers.new("scatter", "NODES")
        tree = bpy.data.node_groups.new(f"scatter_{ty}", "GeometryNodeTree")
        tree.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
        tree.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
        gi = tree.nodes.new("NodeGroupInput")
        go = tree.nodes.new("NodeGroupOutput")
        inst = tree.nodes.new("GeometryNodeInstanceOnPoints")
        info = tree.nodes.new("GeometryNodeObjectInfo")
        info.inputs["Object"].default_value = proto
        rnd = tree.nodes.new("FunctionNodeRandomValue")
        rnd.data_type = "FLOAT_VECTOR"
        rnd.inputs["Min"].default_value = (0, 0, 0)
        rnd.inputs["Max"].default_value = (0, 0, 6.283)
        tree.links.new(gi.outputs[0], inst.inputs["Points"])
        tree.links.new(info.outputs["Geometry"], inst.inputs["Instance"])
        tree.links.new(rnd.outputs["Value"], inst.inputs["Rotation"])
        tree.links.new(inst.outputs["Instances"], go.inputs[0])
        gn.node_group = tree


def build_markers(coll):
    def marker(name, x, y, z, color, size=6):
        bpy.ops.object.empty_add(type="SPHERE", radius=size, location=B(x, y, z))
        e = bpy.context.active_object
        e.name = name
        for c in e.users_collection:
            c.objects.unlink(e)
        coll.objects.link(e)
        e.color = color
        return e
    for p in world["pois"]:
        bpy.ops.object.text_add(location=B(p["x"], 120, p["z"]))
        tx = bpy.context.active_object
        tx.data.body = p["name"]
        tx.scale = (60, 60, 60)
        tx.name = "POI_" + p["id"]
        for c in tx.users_collection:
            c.objects.unlink(tx)
        coll.objects.link(tx)
    for b in world["bosses"]:
        marker("BOSS_" + b["name"], b["x"], b["y"] + 3, b["z"], (1, 0, 0, 1), 8)
    bk = world["bunker"]
    marker("BUNKER_keycard", bk["x"], bk["y"] + 3, bk["z"], (1, 0.8, 0, 1), 8)
    for i, v in enumerate(world["vehicles"]):
        marker(f"VEH_{i:03d}_{v['type']}{'_locked' if v['locked'] else ''}", v["x"], v["y"], v["z"], (0.4, 0.8, 1, 1), 2.5)


def main():
    reset()
    build_terrain(collection("Terrain"))
    build_sea(collection("Sea"))
    build_boxes(collection("Buildings"))
    build_ramps(collection("Stairs & bridges"))
    build_roads(collection("Roads"))
    build_vegetation(collection("Vegetation"))
    build_markers(collection("Gameplay markers"))
    sun = bpy.data.lights.new("Golden hour sun", "SUN")
    sun.energy = 4
    sun.color = (1.0, 0.83, 0.63)
    so = bpy.data.objects.new("Sun", sun)
    so.rotation_euler = (math.radians(68), 0, math.radians(-50))
    bpy.context.scene.collection.objects.link(so)
    os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print(f"[island] saved {OUT_BLEND}")


main()
