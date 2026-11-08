"""
Rarible Royale - convert the KitBash3D Cyberpunk kit (OBJ + 4K PBR textures) into light,
browser-ready city models for Rarible City.

Run with Blender 5.2 (no UI needed):

  blender -b -P tools/royale/blender_kitbash_city.py -- "D:\\3D models\\kitbash cyperpunk city" public/royale/city 25000 1024

Arguments (all optional, in order):
  1. folder with 001.obj ... 031.obj and the Tex/ folder
  2. output folder (default: public/royale/city next to this repo)
  3. triangle budget per building (default 25000)
  4. texture size in pixels (default 1024)
  add  --only 007,012  to convert a few files

Per OBJ it: imports, joins, converts C4D centimetres to metres, puts the base centre at the origin,
decimates to the budget, rebuilds materials from the KB3D naming convention (basecolor + emissive,
opacity baked into alpha for holograms/glass), shrinks textures once into a shared tex/ folder,
and exports Draco-compressed glTF. manifest.json lists every model with its footprint and height;
the game picks models for each Rarible City tower from it.
"""
import bpy
import json
import math
import os
import sys

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
only = None
if "--only" in argv:
    i = argv.index("--only")
    only = set(x.strip() for x in argv[i + 1].split(","))
    argv = argv[:i] + argv[i + 2:]
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = argv[0] if len(argv) > 0 else r"D:\3D models\kitbash cyperpunk city"
OUT = os.path.abspath(argv[1] if len(argv) > 1 else os.path.join(HERE, "..", "..", "public", "royale", "city"))
TRIS = int(argv[2]) if len(argv) > 2 else 25000
TEX = int(argv[3]) if len(argv) > 3 else 1024
TEXDIR = os.path.join(OUT, "tex")
os.makedirs(TEXDIR, exist_ok=True)


def find_tex_folder():
    for name in os.listdir(SRC):
        if name.lower() == "tex" and os.path.isdir(os.path.join(SRC, name)):
            return os.path.join(SRC, name)
    return os.path.join(SRC, "Tex")


SRC_TEX = find_tex_folder()
SRC_FILES = {f.lower(): f for f in os.listdir(SRC_TEX)} if os.path.isdir(SRC_TEX) else {}


def src_map(base, kind):
    f = SRC_FILES.get(f"{base}_{kind}.png".lower())
    return os.path.join(SRC_TEX, f) if f else None


def small_image(base, kind, with_alpha_from=None):
    """Downscale a 4K map once into OUT/tex (JPEG, or PNG when it carries alpha)."""
    ext = "png" if with_alpha_from else "jpg"
    out = os.path.join(TEXDIR, f"{base}_{kind}.{ext}")
    if os.path.exists(out):
        img = bpy.data.images.load(out, check_existing=True)
        return img
    src = src_map(base, kind)
    if not src:
        return None
    img = bpy.data.images.load(src, check_existing=False)
    w, h = img.size
    if max(w, h) > TEX:
        img.scale(TEX, max(1, int(TEX * h / w)))
    if with_alpha_from:
        a = bpy.data.images.load(with_alpha_from, check_existing=False)
        a.scale(img.size[0], img.size[1])
        import numpy as np
        n = img.size[0] * img.size[1]
        px = np.empty(n * 4, dtype=np.float32)
        ax = np.empty(n * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        a.pixels.foreach_get(ax)
        px[3::4] = ax[0::4]
        img.pixels.foreach_set(px)
        bpy.data.images.remove(a)
    img.filepath_raw = out
    img.file_format = "PNG" if with_alpha_from else "JPEG"
    img.save()
    bpy.data.images.remove(img)
    return bpy.data.images.load(out, check_existing=True)


def material_profile(base):
    n = base.lower()
    if "glass" in n:
        return dict(metallic=0.3, roughness=0.08)
    if "holo" in n or "banner" in n:
        return dict(metallic=0.0, roughness=0.4)
    if "steel" in n or "wire" in n:
        return dict(metallic=0.65, roughness=0.42)
    if "light" in n:
        return dict(metallic=0.1, roughness=0.3)
    return dict(metallic=0.0, roughness=0.88)


def rebuild_material(mat):
    base = mat.name.split(".")[0]
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    prof = material_profile(base)
    bsdf.inputs["Metallic"].default_value = prof["metallic"]
    bsdf.inputs["Roughness"].default_value = prof["roughness"]
    opacity = src_map(base, "opacity")
    col = small_image(base, "basecolor", with_alpha_from=opacity)
    if col:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = col
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if opacity:
            nt.links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"])
            try:
                mat.surface_render_method = "BLENDED"
            except AttributeError:
                mat.blend_method = "BLEND"
    else:
        bsdf.inputs["Base Color"].default_value = (0.6, 0.62, 0.65, 1)
    emi = small_image(base, "emissive")
    if emi:
        e = nt.nodes.new("ShaderNodeTexImage")
        e.image = emi
        nt.links.new(e.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 1.0


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def convert(path, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.obj_import(filepath=path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.scale = (0.01, 0.01, 0.01)  # C4D centimetres -> metres
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    cx, cy, z0 = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)
    for v in obj.data.vertices:
        v.co.x -= cx
        v.co.y -= cy
        v.co.z -= z0
    obj.location = (0, 0, 0)
    w, d, h = max(xs) - min(xs), max(ys) - min(ys), max(zs) - z0
    tris = tri_count(obj)
    if tris > TRIS:
        mod = obj.modifiers.new("decimate", "DECIMATE")
        mod.ratio = max(0.01, TRIS / tris)
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for slot in obj.material_slots:
        if slot.material:
            rebuild_material(slot.material)
    final = tri_count(obj)
    gltf = os.path.join(OUT, f"{name}.gltf")
    bpy.ops.export_scene.gltf(
        filepath=gltf,
        export_format="GLTF_SEPARATE",
        export_texture_dir="tex",
        export_image_format="AUTO",
        export_draco_mesh_compression_enable=os.environ.get("KB_DRACO", "1") != "0",
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_yup=True,
        export_apply=True,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )
    kind = "building" if h >= 8 and min(w, d) >= 5 else "prop"
    return dict(id=name, file=f"{name}.gltf", w=round(w, 2), d=round(d, 2), h=round(h, 2), tris=final, srcTris=tris, kind=kind)


def main():
    man_path = os.path.join(OUT, "manifest.json")
    manifest = {"models": []}
    if os.path.exists(man_path):
        try:
            manifest = json.load(open(man_path))
        except Exception:
            pass
    known = {m["id"]: m for m in manifest["models"]}
    files = sorted(f for f in os.listdir(SRC) if f.lower().endswith(".obj"))
    for f in files:
        name = os.path.splitext(f)[0]
        if only and name not in only:
            continue
        print(f"[kitbash] converting {f} ...", flush=True)
        try:
            info = convert(os.path.join(SRC, f), name)
        except Exception as e:  # keep going with the rest of the kit
            print(f"[kitbash] {f} failed: {e}", flush=True)
            continue
        if info:
            known[name] = info
            print(f"[kitbash] {name}: {info['w']}x{info['d']}x{info['h']} m, {info['srcTris']} -> {info['tris']} tris ({info['kind']})", flush=True)
            manifest["models"] = sorted(known.values(), key=lambda m: m["id"])
            json.dump(manifest, open(man_path, "w"), indent=1)
    print(f"[kitbash] done: {len(known)} models in {OUT}", flush=True)


main()
