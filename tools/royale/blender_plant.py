"""
Rarible Royale - decimate a textured plant OBJ (e.g. the Meshy banana tree) into a small glTF.

  python3 tools/royale/blender_plant.py <plant.obj> <out.glb> [tris] [tex_px]

The plant stands on y = 0 with its trunk at the origin; the game scales and scatters it.
"""
import bpy, os, sys
import numpy as np
from mathutils import Matrix, Vector
src, out = sys.argv[1], sys.argv[2]
tris = int(sys.argv[3]) if len(sys.argv) > 3 else 6000
tex = int(sys.argv[4]) if len(sys.argv) > 4 else 1024
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=src)
o = [x for x in bpy.context.scene.objects if x.type == "MESH"][0]
bpy.context.view_layer.objects.active = o
o.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
n = len(o.data.vertices)
V = np.empty(n * 3, np.float32); o.data.vertices.foreach_get("co", V); V = V.reshape(-1, 3)
base = V[V[:, 2] < V[:, 2].min() + 0.1]
cx, cy = (float(np.median(base[:, 0])), float(np.median(base[:, 1]))) if os.environ.get("PLANT_CENTER") != "bbox" else ((V[:, 0].min() + V[:, 0].max()) / 2, (V[:, 1].min() + V[:, 1].max()) / 2)
o.data.transform(Matrix.Translation(Vector((-cx, -cy, -float(V[:, 2].min())))))
n0 = sum(len(p.vertices) - 2 for p in o.data.polygons)
# step down in stages: one huge collapse tears hard-surface scans apart
cur = n0
while cur > tris:
    nxt = max(tris, cur // 6)
    m = o.modifiers.new("dec", "DECIMATE"); m.ratio = nxt / cur; m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=m.name)
    cur = sum(len(p.vertices) - 2 for p in o.data.polygons)
for mat in o.data.materials:
    for nd in mat.node_tree.nodes:
        if nd.type == "TEX_IMAGE" and nd.image and max(nd.image.size) > tex:
            nd.image.scale(tex, tex)
        if nd.type == "BSDF_PRINCIPLED":
            nd.inputs["Roughness"].default_value = 0.8
            nd.inputs["Metallic"].default_value = 0.0
o.name = "plant"
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_image_format="JPEG", export_jpeg_quality=85,
                          export_cameras=False, export_lights=False, export_animations=False,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
print(f"[plant] {n0} -> {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris, height {float(V[:, 2].max() - V[:, 2].min()):.2f}, wrote {out} ({os.path.getsize(out) / 1e6:.2f} MB)")
