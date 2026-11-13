#!/usr/bin/env python3
"""
Rarible Royale - convert CityBuilder 3D packs (Blender add-on asset files) into game-ready kits.

  python3 tools/royale/blender_citybuilder.py metro /path/metro1_5.blend
  python3 tools/royale/blender_citybuilder.py industrial /path/Industrial1_5.blend

Each building object becomes one mesh in public/royale/planet/cb_<pack>.glb: transforms applied, scaled to
metres, footprint centred on the origin with its base at y = 0. Coplanar faces are dissolved (the window
grids survive), materials are flattened to one base-colour texture (downscaled to 1024 px) or glass, and the
sizes go into public/royale/planet/cb_manifest.json for the planet generator to pick from.

The packs themselves are licensed to the owner and are never committed; only the converted kits are.
"""
import json, math, os, sys
import bpy, bmesh, mathutils

ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.environ.get("CB_OUT") or os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale", "planet"))
pack, src, more = sys.argv[1], sys.argv[2], sys.argv[3:]
UNIT = 4.0  # CityBuilder units -> metres (a storey is ~0.87 units)
KEEP = {
    "metro": lambda o: "Bldg" in o.name,
    "industrial": lambda o: o.name in ("Factory1", "Factory2", "Factory3", "Factorylarge", "Factorylong", "Factoryoffice", "Filtrationstation",
                                         "Nuclearreactorbuilding", "Warehouse1", "Waterpowerbuilding", "Coolingtower"),
}.get(pack, lambda o: True)   # the newer packs: every top-level building in the file
MAX_TRIS = int(os.environ.get("CB_MAX", "16000"))
TEXPX = 1024 if pack in ("metro", "industrial") else 256

bpy.ops.wm.open_mainfile(filepath=src)
for extra in more:   # a pack split over several files (small / medium / large)
    with bpy.data.libraries.load(extra) as (df, dt):
        dt.objects = list(df.objects)
    for o in dt.objects:
        if o is not None and o.name not in bpy.context.scene.collection.objects:
            bpy.context.scene.collection.objects.link(o)
ONLY = os.environ.get("CB_ONLY", "")   # e.g. "HKLarge": convert part of a big pack per run to stay within memory
keep = [o for o in bpy.data.objects if o.type == "MESH" and o.parent is None and KEEP(o) and ONLY in o.name and len(o.data.polygons) > 2000]
for o in list(bpy.data.objects):
    if o not in keep:
        bpy.data.objects.remove(o, do_unlink=True)
for _ in range(3):
    bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)

GLASS = bpy.data.materials.new("cb_glass")
GLASS.use_nodes = True
g = GLASS.node_tree.nodes["Principled BSDF"]
g.inputs["Base Color"].default_value = (0.2, 0.26, 0.32, 1)
g.inputs["Metallic"].default_value = 0.6
g.inputs["Roughness"].default_value = 0.12
done_imgs = set()


def flatten(mat):
    """one Principled BSDF fed by the material's first image (or a plain colour); glass stays glass"""
    nt = mat.node_tree if mat.use_nodes else None
    types = {n.type for n in nt.nodes} if nt else set()
    if "BSDF_GLASS" in types or "glass" in mat.name.lower() or "window" in mat.name.lower() and "frame" not in mat.name.lower():
        return GLASS
    img = next((n.image for n in nt.nodes if n.type == "TEX_IMAGE" and n.image), None) if nt else None
    col = None
    if nt:
        pb = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if pb is not None and not pb.inputs["Base Color"].is_linked:
            col = tuple(pb.inputs["Base Color"].default_value)
    m = bpy.data.materials.new("cb_" + mat.name[:40])
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = 0.85
    if img is not None:
        if img.name not in done_imgs:
            w, h = img.size
            if max(w, h) > TEXPX:
                k = TEXPX / max(w, h)
                img.scale(max(4, int(w * k)), max(4, int(h * k)))
            img.file_format = "JPEG"
            done_imgs.add(img.name)
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = img
        m.node_tree.links.new(t.outputs["Color"], p.inputs["Base Color"])
    elif col is not None:
        p.inputs["Base Color"].default_value = col
    return m


cache = {}
manifest = []
for o in keep:
    me = o.data.copy()
    me.transform(o.matrix_world)
    o.data = me
    o.matrix_world = mathutils.Matrix.Identity(4)
    # metres, footprint centred, base on the ground
    vs = [v.co for v in me.vertices]
    minx, maxx = min(v.x for v in vs), max(v.x for v in vs)
    miny, maxy = min(v.y for v in vs), max(v.y for v in vs)
    minz = min(v.z for v in vs)
    me.transform(mathutils.Matrix.Scale(UNIT, 4) @ mathutils.Matrix.Translation((-(minx + maxx) / 2, -(miny + maxy) / 2, -minz)))
    # dissolve coplanar faces, then decimate only if still heavy
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.0), verts=bm.verts, edges=bm.edges, delimit={"MATERIAL", "UV"})
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    tris = len(me.polygons)
    for _pass in range(4):   # some meshes are many loose shells: decimate until the budget holds
        n_now = len(me.polygons)
        if n_now <= MAX_TRIS * 1.15:
            break
        mod = o.modifiers.new("dec", "DECIMATE")
        mod.ratio = max(0.02, MAX_TRIS / n_now)
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        dg = bpy.context.evaluated_depsgraph_get()
        ev = o.evaluated_get(dg)
        nm = bpy.data.meshes.new_from_object(ev)
        o.modifiers.clear()
        o.data = nm
        me = nm
    for i, slot in enumerate(o.material_slots):
        if slot.material is not None:
            if slot.material.name not in cache:
                cache[slot.material.name] = flatten(slot.material)
            slot.material = cache[slot.material.name]
    vs = [v.co for v in me.vertices]
    w = max(v.x for v in vs) - min(v.x for v in vs)
    d = max(v.y for v in vs) - min(v.y for v in vs)
    h = max(v.z for v in vs)
    name = f"{pack}_{o.name}"
    o.name = name
    manifest.append(dict(name=name, pack=pack, file=f"cb_{pack}.glb", w=round(w, 2), d=round(d, 2), h=round(h, 2), tris=len(me.polygons)))
    print(f"  {name}: {w:.1f} x {d:.1f} x {h:.1f} m, {tris} -> {len(me.polygons)} tris")

out = os.path.join(PUB, f"cb_{pack}.glb")
for o in bpy.context.scene.objects:
    o.select_set(o in keep)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_image_format="JPEG", export_image_quality=82 if pack in ("metro", "industrial") else 72,
                          export_materials="EXPORT", export_yup=True, export_apply=True)
sys.path.insert(0, ROOT)
from blender_city import compress  # noqa: E402  (weld + Draco with gltf-transform)
compress(out, 14)
mp = os.path.join(PUB, "cb_manifest.json")
old = json.load(open(mp)) if os.path.exists(mp) else []
old = [m for m in old if m["pack"] != pack] + manifest
json.dump(old, open(mp, "w"), indent=1)
print(f"  -> {out}: {os.path.getsize(out) / 1e6:.2f} MB")
