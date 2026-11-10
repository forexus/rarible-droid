#!/usr/bin/env python3
"""
Rarible Royale - convert the Meshy gas station (OBJ + texture) into public/royale/planet/kit_gas.glb.

  python3 tools/royale/blender_gas.py path/to/model.obj

Decimated to ~24k triangles, scaled to a 14 m wide pump island with its base at y = 0 and centred,
one object named "gas_station" (placed per station by the game as a kit), texture as a 2048 px JPEG.
"""
import os, sys
import bpy, mathutils

ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale", "planet"))
src = sys.argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=src)
o = [x for x in bpy.data.objects if x.type == "MESH"][0]
bpy.context.view_layer.objects.active = o
o.select_set(True)
m = o.modifiers.new("d", "DECIMATE")
m.ratio = min(1.0, 24000 / len(o.data.polygons))
bpy.ops.object.modifier_apply(modifier="d")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = o.data
vs = [v.co for v in me.vertices]
mn = [min(v[i] for v in vs) for i in range(3)]
mx = [max(v[i] for v in vs) for i in range(3)]
S = 14.0 / (mx[0] - mn[0])
me.transform(mathutils.Matrix.Scale(S, 4) @ mathutils.Matrix.Translation((-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2])))
o.name = "gas_station"
for img in bpy.data.images:
    if img.size[0] > 2048:
        img.scale(2048, 2048)
for mat in bpy.data.materials:
    b = mat.node_tree.nodes.get("Principled BSDF") if mat.use_nodes else None
    if b:
        b.inputs["Roughness"].default_value = 0.75
        b.inputs["Metallic"].default_value = 0.0
out = os.path.join(PUB, "kit_gas.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="JPEG", export_image_quality=85, export_yup=True)
sys.path.insert(0, ROOT)
from blender_city import compress  # noqa: E402
compress(out, 14)
vs = [v.co for v in me.vertices]
print("gas station", [round(max(v[i] for v in vs) - min(v[i] for v in vs), 2) for i in range(3)], len(me.polygons), "tris ->", round(os.path.getsize(out) / 1e6, 2), "MB")
