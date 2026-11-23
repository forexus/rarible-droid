"""
Rarible Royale - convert the six sci-fi rifles and the grenade set into game weapons.

  python3 tools/royale/blender_guns.py <uploads_dir> <out_dir>

Each rifle is turned muzzle-forward (-Z in glTF, up +Y), its pistol grip put at the origin (that is
where the right hand holds it), and split into two nodes: "body" and "mag" (the magazine, animated
on reload). Parts get three materials by size: "polymer" (big shells), "metal" (mechanisms) and
"accent" (small details, recoloured by rarity in the game). The grip, support-hand, sight, muzzle
and stock points are written as glTF extras on the root, in metres relative to the grip.
"""
import bpy
import json
import math
import os
import sys
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

SRC, OUT = sys.argv[1], sys.argv[2]
ONLY = os.environ.get("GUN_ONLY", "")

# per rifle: file, grip (y, z), support hand, sight-line height, muzzle, butt, magazine box (y0, y1, z0, z1), all cm in the
# side view (y forward, z up)
GUNS = {
    "rifle1": dict(f="9a586b9c-Rifle_01.FBX", grip=(-19.5, -5.5), fore=(3, -2), sight=11.0, muzzle=(34, 4.5), butt=(-35, 2), mag=(-17, -7, -14.5, -5.5)),
    "rifle2": dict(f="ee83098f-Rifle_02.FBX", grip=(-14, -5.5), fore=(8, -4.5), sight=10.5, muzzle=(35, 1.5), butt=(-36, 1), mag=(-32, -16, -14, -3.5)),
    "rifle3": dict(f="bbcfecbc-Rifle_03.FBX", grip=(-11, -5.5), fore=(3, -3.5), sight=9.0, muzzle=(35, 0), butt=(-35, 0), mag=(-36, -16, -11.5, -3)),
    "rifle4": dict(f="fe914748-Rifle_04.FBX", grip=(-13, -5.5), fore=(8, 0.5), sight=10.5, muzzle=(36, 5), butt=(-36, 2), mag=(-31, -16, -13.5, -1.5)),
    "rifle5": dict(f="1c85ef5b-Rifle_05.FBX", grip=(-9, -5), fore=(12, -3), sight=11.5, muzzle=(42, 4.5), butt=(-42, 3), mag=(-28.5, -16.5, -12.5, -2.5)),
    "rifle6": dict(f="50f77fd0-Rifle_06.FBX", grip=(-18, -5.5), fore=(13, -2.5), sight=8.5, muzzle=(45, 4), butt=(-45, 0), mag=(-3, 6, -12.5, -3)),
}
BODY_TRIS = int(os.environ.get("GUN_TRIS", "30000"))
MAG_TRIS = 3000


def mats():
    def m(name, col, rough, metal):
        mt = bpy.data.materials.new(name)
        mt.use_nodes = True
        b = mt.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*col, 1)
        b.inputs["Roughness"].default_value = rough
        b.inputs["Metallic"].default_value = metal
        return mt
    return [m("polymer", (0.045, 0.047, 0.052), 0.62, 0.0), m("metal", (0.11, 0.115, 0.125), 0.38, 0.8), m("accent", (0.9, 0.9, 0.9), 0.4, 0.2)]


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    o = [x for x in bpy.context.scene.objects if x.type == "MESH"][0]
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


def arr(o):
    n = len(o.data.vertices)
    V = np.empty(n * 3, np.float32)
    o.data.vertices.foreach_get("co", V)
    return V.reshape(-1, 3)


def bake_ao(obs):
    """ambient occlusion baked into vertex colours: crevices, vents and panel seams read at any distance"""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 96
    sc.render.bake.target = "VERTEX_COLORS"
    sc.world = sc.world or bpy.data.worlds.new("w")
    for ob in obs:
        ca = ob.data.color_attributes.new("AO", "BYTE_COLOR", "POINT")
        ob.data.color_attributes.active_color = ca
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
        # lift the floor so only real crevices go dark, keep it neutral grey
        n = len(ca.data)
        a = np.empty(n * 4, np.float32)
        ca.data.foreach_get("color", a)
        a = a.reshape(-1, 4)
        v = np.clip(0.28 + 0.72 * a[:, 0] ** 0.8, 0, 1)
        a[:, 0] = a[:, 1] = a[:, 2] = v
        a[:, 3] = 1
        ca.data.foreach_set("color", a.ravel())
        ob.data.update()


def build(name, c):
    o = load(os.path.join(SRC, c["f"]))
    # some files are triangle soup: weld coincident vertices so parts are parts and decimation keeps shapes
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.00005)
    bpy.ops.object.mode_set(mode="OBJECT")
    V = arr(o)
    d = V.max(0) - V.min(0)
    L, Hh, W = sorted(range(3), key=lambda i: -d[i])
    V = np.stack([V[:, W], V[:, L], V[:, Hh]], 1)
    V -= (V.min(0) + V.max(0)) / 2
    g = np.array([0, c["grip"][0] / 100, c["grip"][1] / 100], np.float32)
    V -= g
    o.data.vertices.foreach_set("co", V.ravel())
    o.data.update()
    # connected parts
    me = o.data
    nl = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", nl)
    ls = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_start", ls)
    lt = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", lt)
    face_of_loop = np.repeat(np.arange(len(me.polygons)), lt)
    nv = len(me.vertices)
    first = nl[ls]
    a = np.repeat(first, lt)
    G = coo_matrix((np.ones(len(nl)), (a, nl)), shape=(nv, nv))
    ncomp, lab = connected_components(G, directed=False)
    flab = lab[first]
    lo = np.full((ncomp, 3), 1e9, np.float32)
    hi = np.full((ncomp, 3), -1e9, np.float32)
    np.minimum.at(lo, lab, V)
    np.maximum.at(hi, lab, V)
    cen = (lo + hi) / 2 + g          # back to side-view coordinates
    size = np.linalg.norm(hi - lo, axis=1)
    y0, y1, z0, z1 = [v / 100 for v in c["mag"]]
    in_mag = (cen[:, 1] > y0) & (cen[:, 1] < y1) & (cen[:, 2] > z0) & (cen[:, 2] < z1) & (size < 0.25)
    mi = np.where(size > 0.16, 0, np.where(size > 0.045, 1, 2))
    me.materials.clear()
    for mt in mats():
        me.materials.append(mt)
    me.polygons.foreach_set("material_index", mi[flab].astype(np.int32))
    sel = in_mag[flab]
    me.polygons.foreach_set("select", sel)
    me.update()
    print(f"[gun] {name}: {ncomp} parts, {int(in_mag.sum())} in the magazine ({int(sel.sum())} faces)")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.object.mode_set(mode="OBJECT")
    me.polygons.foreach_set("select", sel)
    bpy.ops.object.mode_set(mode="EDIT")
    if sel.any():
        bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    obs = [x for x in bpy.context.scene.objects if x.type == "MESH"]
    body = o
    body.name = "body"
    mag = next((x for x in obs if x is not body), None)
    for ob, budget in ((body, BODY_TRIS), (mag, MAG_TRIS)):
        if ob is None:
            continue
        n0 = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        if n0 > budget:
            md = ob.modifiers.new("dec", "DECIMATE")
            md.ratio = budget / n0
            md.use_collapse_triangulate = True
            bpy.ops.object.select_all(action="DESELECT")
            bpy.context.view_layer.objects.active = ob
            ob.select_set(True)
            bpy.ops.object.modifier_apply(modifier=md.name)
        ob.data.shade_smooth_by_angle(angle=math.radians(35)) if hasattr(ob.data, "shade_smooth_by_angle") else None
    magc = None
    if mag is not None:
        mag.name = "mag"
        M = arr(mag)
        mc = (M.min(0) + M.max(0)) / 2
        mag.data.vertices.foreach_set("co", (M - mc).ravel())
        mag.data.update()
        mag.location = tuple(float(v) for v in mc)
        magc = mc
    bake_ao([x for x in (body, mag) if x is not None])
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    for ob in (body, mag):
        if ob is not None:
            ob.parent = root

    def gl(p):  # side view cm (y, z) -> glTF metres relative to the grip
        return [0.0, round((p[1] - c["grip"][1]) / 100, 4), round(-(p[0] - c["grip"][0]) / 100, 4)]
    info = {
        "fore": gl(c["fore"]), "sight": round((c["sight"] - c["grip"][1]) / 100, 4), "muzzle": gl(c["muzzle"]), "butt": gl(c["butt"]),
        "mag": [0.0, float(magc[2]), float(-magc[1])] if magc is not None else None,
        "length": round((c["muzzle"][0] - c["butt"][0]) / 100, 3),
    }
    root["gun"] = json.dumps(info)
    out = os.path.join(OUT, name + ".glb")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_extras=True, export_cameras=False, export_lights=False,
                              export_animations=False, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                              export_vertex_color="ACTIVE")
    print(f"[gun] wrote {out} ({os.path.getsize(out) / 1e6:.2f} MB) {info}")


def grenades():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=os.path.join(SRC, "Grenades.FBX"))
    obs = sorted([x for x in bpy.context.scene.objects if x.type == "MESH"], key=lambda x: x.name)
    mt = mats()
    keep = []
    for i, o in enumerate(obs):
        if i not in (0, 3, 5, 8):   # four distinct shapes are plenty
            bpy.data.objects.remove(o)
            continue
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        n0 = sum(len(p.vertices) - 2 for p in o.data.polygons)
        md = o.modifiers.new("dec", "DECIMATE")
        md.ratio = 1800 / n0
        md.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=md.name)
        V = arr(o)
        c = (V.min(0) + V.max(0)) / 2
        o.data.vertices.foreach_set("co", (V - c).ravel())
        o.data.update()
        o.location = (0, 0, 0)
        o.data.materials.clear()
        o.data.materials.append(mt[1])
        o.name = f"grenade{len(keep)}"
        keep.append(o)
    out = os.path.join(OUT, "grenades.glb")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_cameras=False, export_lights=False, export_animations=False,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
    print(f"[gun] wrote {out} ({os.path.getsize(out) / 1e6:.2f} MB)")


os.makedirs(OUT, exist_ok=True)
for k, c in GUNS.items():
    if not ONLY or ONLY == k:
        build(k, c)
if not ONLY or ONLY == "grenades":
    grenades()
