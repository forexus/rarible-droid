"""
Primal Royale - the mech boss's gatling gun: a Meshy scan of a pedestal-mounted gun, turned into a
hand-held weapon.

  python3 tools/royale/blender_bossgun.py <gun.obj> <out.glb> [preview.png]

The pedestal under the receiver is cut away, the gun is turned so the barrels point to -Z (glTF) with
the grip point (under the receiver, where the mech's right hand closes) at the origin, the barrel
cluster is split off as its own node ("barrels", pivot on the bore axis) so the game can spin it, and
the fore grip point for the left hand is written to the root's extras. Sizes are for a mech 4.4 m tall.
"""
import bpy, bmesh, sys, os, json, math
import numpy as np
from mathutils import Vector, Matrix

SRC, OUT = sys.argv[1], os.path.abspath(sys.argv[2])
PREV = sys.argv[3] if len(sys.argv) > 3 else ""
LENGTH = 2.2   # metres, muzzle to back plate (half the mech's height, like an M134 to a man)
TRIS = 26000

if os.environ.get("RIG_KEEP_FILE"):
    _sc = bpy.data.scenes.new(os.environ["RIG_KEEP_FILE"])
    bpy.context.window.scene = _sc
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=SRC)
ob = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
n = len(ob.data.vertices)
V = np.empty(n * 3, np.float32); ob.data.vertices.foreach_get("co", V); V = V.reshape(-1, 3)
# long axis is x; the barrels are the thin end: compare the cross-section at both ends
x0, x1 = V[:, 0].min(), V[:, 0].max()
def thick(a, b):
    m = (V[:, 0] > a) & (V[:, 0] < b)
    return float(V[m, 2].max() - V[m, 2].min())
L = x1 - x0
muzzle_neg = thick(x0, x0 + 0.2 * L) < thick(x1 - 0.2 * L, x1)
# barrel axis height: centre of the thin end
me_ = (V[:, 0] < x0 + 0.25 * L) if muzzle_neg else (V[:, 0] > x1 - 0.25 * L)
by, bz = float((V[me_, 1].min() + V[me_, 1].max()) / 2), float((V[me_, 2].min() + V[me_, 2].max()) / 2)
br = float(max(V[me_, 2].max() - bz, V[me_, 1].max() - by))
# pedestal: everything well below the receiver in the middle of the gun
zs = V[:, 2]
body_lo = bz - br * 2.3
print(f"[bossgun] muzzle {'-x' if muzzle_neg else '+x'} bore y {by:.3f} z {bz:.3f} r {br:.3f} cut below z {body_lo:.3f} (min {zs.min():.3f})")
bm = bmesh.new(); bm.from_mesh(ob.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < body_lo], context="VERTS")
bm.to_mesh(ob.data); bm.free()
nt = sum(len(p.vertices) - 2 for p in ob.data.polygons)
md = ob.modifiers.new("d", "DECIMATE"); md.ratio = min(1, TRIS / nt); bpy.ops.object.modifier_apply(modifier=md.name)
# scale and place: grip under the receiver, 62% of the way back from the muzzle
s = LENGTH / L
sg = 1 if muzzle_neg else -1          # +1: muzzle at -x
gx = (x0 + 0.62 * L) if muzzle_neg else (x1 - 0.62 * L)
# source (x, y, z) -> blender (across = y*, forward = -sg*x, up = z); glTF -Z forward = blender +Y
M = Matrix(((0, sg * 1.0, 0, 0), (-sg * 1.0, 0, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1))) @ Matrix.Translation((-gx, -by, -(body_lo + 0.02)))
ob.data.transform(Matrix.Scale(s, 4) @ M)
ob.data.update()
# split the barrels: everything forward of the receiver front, near the bore axis
V = np.empty(len(ob.data.vertices) * 3, np.float32); ob.data.vertices.foreach_get("co", V); V = V.reshape(-1, 3)
fy = V[:, 1]
front = float(fy.max())
bore_z = (bz - body_lo - 0.02) * s
cut = front - 0.36 * LENGTH
bpy.ops.object.mode_set(mode="EDIT"); bm = bmesh.from_edit_mesh(ob.data)
for f in bm.faces:
    c = f.calc_center_median()
    f.select = bool(c.y > cut and math.hypot(c.x, c.z - bore_z) < br * s * 1.25)
bmesh.update_edit_mesh(ob.data)
bpy.ops.mesh.separate(type="SELECTED"); bpy.ops.object.mode_set(mode="OBJECT")
parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
body = max(parts, key=lambda o: len(o.data.polygons)); body.name = "body"
root = bpy.data.objects.new("gatling", None); bpy.context.scene.collection.objects.link(root)
for o in parts:
    if o is not body:
        o.name = "barrels"
        o.data.transform(Matrix.Translation((0, 0, -bore_z))); o.location = (0, 0, bore_z)
    o.parent = root
    for mt in o.data.materials:
        for nd in (mt.node_tree.nodes if mt and mt.node_tree else []):
            if nd.type == "TEX_IMAGE" and nd.image and max(nd.image.size) > 1024: nd.image.scale(1024, 1024)
# --- remodel for a hand-held gun: the scan sat on a pedestal and has no grips. Add a rear pistol grip
# with trigger guard (right hand), a carry handle over the receiver (left hand) and a plate that closes
# the cut under the receiver. Sizes are for the mech's hands (palm ~0.3 m wide at game scale).
def _mat(name, col, metal, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b_ = m.node_tree.nodes["Principled BSDF"]
    b_.inputs["Base Color"].default_value = (*col, 1); b_.inputs["Metallic"].default_value = metal; b_.inputs["Roughness"].default_value = rough
    return m
M_STEEL, M_RUB, M_HAZ = _mat("grip_steel", (0.07, 0.075, 0.085), 0.9, 0.42), _mat("grip_rubber", (0.018, 0.018, 0.02), 0.0, 0.85), _mat("grip_hazard", (0.75, 0.47, 0.05), 0.2, 0.6)
gbm = bmesh.new()
def gbox(c, size, mat, rx=0.0, bevel=0.012):
    r = bmesh.ops.create_cube(gbm, size=1.0)
    vs = r["verts"]
    bmesh.ops.scale(gbm, vec=size, verts=vs)
    if rx: bmesh.ops.rotate(gbm, cent=(0, 0, 0), matrix=Matrix.Rotation(rx, 3, "X"), verts=vs)
    bmesh.ops.translate(gbm, vec=c, verts=vs)
    fs = {f for v in vs for f in v.link_faces}
    for f in fs: f.material_index = mat
    if bevel:
        es = list({e for v in vs for e in v.link_edges})
        nb = bmesh.ops.bevel(gbm, geom=es, offset=bevel, segments=2, affect="EDGES")
        for f in nb["faces"]: f.material_index = mat
def gcyl(p0, p1, r, mat, seg=14):
    p0, p1 = Vector(p0), Vector(p1); d = p1 - p0
    res = bmesh.ops.create_cone(gbm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=d.length)
    vs = res["verts"]
    bmesh.ops.rotate(gbm, cent=(0, 0, 0), matrix=d.to_track_quat("Z", "Y").to_matrix(), verts=vs)
    bmesh.ops.translate(gbm, vec=(p0 + p1) / 2, verts=vs)
    for f in {f for v in vs for f in v.link_faces}: f.material_index, f.smooth = mat, True
back = float(fy.min())
GY = back + 0.24               # pistol grip, under the rear housing
HY0, HY1 = back + 0.30, back + 0.78   # carry handle span
Vb = np.empty(len(body.data.vertices) * 3, np.float32); body.data.vertices.foreach_get("co", Vb); Vb = Vb.reshape(-1, 3)
def zlim(y0, y1, hi):
    m = (Vb[:, 1] > y0) & (Vb[:, 1] < y1) & (np.abs(Vb[:, 0]) < 0.1)
    return float(Vb[m, 2].max() if hi else Vb[m, 2].min())
rear_lo = zlim(GY - 0.12, GY + 0.12, False)
top = max(zlim(HY0 - 0.05, HY0 + 0.05, True), zlim(HY1 - 0.05, HY1 + 0.05, True))
GZ = rear_lo - 0.22            # centre of the right hand on the grip
rake = math.radians(14)
gbox((0, GY + 0.01, rear_lo - 0.01), (0.2, 0.34, 0.07), 0)                                  # mount block
gbox((0, GY - 0.02, GZ + 0.02), (0.13, 0.17, 0.5), 1, rx=rake, bevel=0.03)                   # grip
gbox((0, GY - 0.075, GZ - 0.24), (0.15, 0.2, 0.05), 0, rx=rake)                              # butt cap
gbox((0, GY + 0.14, rear_lo - 0.1), (0.035, 0.05, 0.11), 2, rx=-0.25, bevel=0.008)           # trigger
gbox((0, GY + 0.17, GZ - 0.2), (0.04, 0.36, 0.03), 0, bevel=0.008)                           # guard, lower bar
gbox((0, GY + 0.345, (GZ - 0.2 + rear_lo) / 2), (0.04, 0.03, rear_lo - GZ + 0.2), 0, bevel=0.008)   # guard, front bar
HZ = top + 0.17
gcyl((0, HY0, top - 0.06), (0, HY0, HZ), 0.038, 0); gcyl((0, HY1, top - 0.06), (0, HY1, HZ), 0.038, 0)
gcyl((0, HY0 - 0.05, HZ), (0, HY1 + 0.05, HZ), 0.04, 0)
gcyl((0, HY0 + 0.06, HZ), (0, HY1 - 0.06, HZ), 0.058, 1, seg=18)                             # rubber sleeve
gbox((0, HY0, top - 0.02), (0.16, 0.12, 0.05), 2); gbox((0, HY1, top - 0.02), (0.16, 0.12, 0.05), 2)
# plate over the cut under the receiver
lo = float(Vb[:, 2].min()); mlo = Vb[:, 2] < lo + 0.03
if mlo.any():
    c0, c1 = Vb[mlo].min(0), Vb[mlo].max(0)
    gbox(((c0[0] + c1[0]) / 2, (c0[1] + c1[1]) / 2, lo - 0.012), (c1[0] - c0[0] + 0.02, c1[1] - c0[1] + 0.02, 0.05), 0, bevel=0.015)
gme = bpy.data.meshes.new("grips"); gbm.normal_update(); gbm.to_mesh(gme); gbm.free()
for m_ in (M_STEEL, M_RUB, M_HAZ): gme.materials.append(m_)
grips = bpy.data.objects.new("grips", gme); bpy.context.scene.collection.objects.link(grips); grips.parent = root
# the right hand's grip point becomes the origin
sh = Vector((0, -GY, -GZ))
for o in parts + [grips]:
    o.data.transform(Matrix.Translation(sh if o.name != "barrels" else (0, 0, 0)))
    if o.name == "barrels": o.location = Vector(o.location) + sh
bore_z += sh.z; front += sh.y
gl = lambda x, y, z: [round(float(x), 3), round(float(z), 3), round(float(-y), 3)]
info = {"fore": gl(0, (HY0 + HY1) / 2 + sh.y, HZ + sh.z), "butt": gl(0, back + sh.y, bore_z), "muzzle": gl(0, front, bore_z), "sight": round(float(bore_z + br * s), 3), "length": LENGTH, "bore": round(float(bore_z), 3), "handle": "top"}
parts = parts + [grips]
root["gun"] = json.dumps(info)
print("[bossgun]", info, [(o.name, len(o.data.polygons)) for o in parts])
if PREV:
    sc = bpy.context.scene; sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "TEXTURE"
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = LENGTH * 1.15; sc.render.resolution_x, sc.render.resolution_y = 1100, 520
    c = Vector((0, front - LENGTH / 2, bore_z)); cam.location = c + Vector((4, 1.2, 1.0)); cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
    e = bpy.data.objects.new("o", None); sc.collection.objects.link(e); e.empty_display_size = 0.2
    sc.render.filepath = os.path.abspath(PREV); bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam); bpy.data.objects.remove(e)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_extras=True, export_cameras=False, export_lights=False, export_animations=False,
                          export_draco_mesh_compression_enable=True, export_image_format="JPEG", export_jpeg_quality=82)
print(f"[bossgun] wrote {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")
