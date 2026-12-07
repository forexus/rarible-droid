"""
Primal Royale - bake first-person arms for one ape.

  python3 tools/royale/blender_fparms.py <ape.glb> <ref_gun.glb> <out.glb> <preview_dir> [json overrides]

The ape's own skinned arms are posed in Blender onto a reference rifle the way a first-person
shooter holds it (right hand wrapped round the pistol grip, left hand cupping the fore-end), the
skin is smoothed where it bends and frozen into two static meshes:

  armR - in the rifle's grip frame (glTF: grip at the origin, muzzle -Z, up +Y)
  armL - in the support-hand frame (origin at the rifle's fore-end point)

The game parents armR to the weapon and puts armL on the weapon's fore-end, so the hands always sit
on whatever gun is held, and reload animates the left arm on its own. Preview renders from the
first-person camera are written to <preview_dir> for checking.
"""
import bpy
import bmesh
import json
import math
import os
import sys
from mathutils import Matrix, Vector, Quaternion

APE, GUN, OUT, PREV = sys.argv[1:5]
CFG = {
    "grip": [0.2, -0.22, -0.38],     # grip point in camera space (three.js: x right, y up, -z forward), metres
    "yaw": 0.06,                      # the weapon turns in a little toward the crosshair (preview only; the game sets it)
    "fore": [0.0, 0.048, -0.257],     # reference rifle's fore-end relative to its grip (glTF, metres): the M4's handguard
    "shR": [0.24, -0.36, 0.0],        # where the shoulders sit relative to the eye (a viewmodel cheat, never seen)
    "shL": [-0.05, -0.36, -0.12],
    "curlR": 88, "curlL": 70,         # finger curl, degrees
    "fov": 78,
}
if len(sys.argv) > 5:
    CFG.update(json.loads(sys.argv[5]))
os.makedirs(PREV, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=APE)
arm = next(o for o in scene.objects if o.type == "ARMATURE")
body = scene.objects["body_lod0"]
for o in list(scene.objects):
    if o.type == "MESH" and o is not body:
        bpy.data.objects.remove(o, do_unlink=True)
bones = arm.data.bones
pbs = arm.pose.bones
HIGH = os.environ.get("FP_HIGH", "")
if HIGH:
    # use the full-resolution scan for the arms (the in-game LOD0 is far too coarse this close to the camera):
    # same orientation and placement as tools/royale/blender_ape.py, cropped to the arms, decimated, then
    # skinned by copying the weights from LOD0
    import numpy as np
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.wm.obj_import(filepath=HIGH)
    hi = next(o for o in bpy.context.selected_objects if o.type == "MESH")
    bpy.context.view_layer.objects.active = hi
    hi.rotation_euler[2] += math.pi
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    n = len(hi.data.vertices)
    V = np.empty(n * 3, np.float32)
    hi.data.vertices.foreach_get("co", V)
    V = V.reshape(-1, 3)
    low = V[:, 2] < V[:, 2].min() + 0.05
    shift = Vector((-float(V[:, 0].min() + V[:, 0].max()) / 2, -float(np.median(V[low, 1])), -float(V[:, 2].min())))
    hi.data.transform(Matrix.Translation(shift))
    hi.data.update()
    V += np.array(shift, np.float32)
    shx = bones["upperarm_R"].head_local.x
    keep = (np.abs(V[:, 0]) > shx * 0.6) & (V[:, 2] > bones["upperarm_R"].head_local.z - 0.35)
    bm = bmesh.new()
    bm.from_mesh(hi.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep[v.index]], context="VERTS")
    bm.to_mesh(hi.data)
    bm.free()
    nt = sum(len(p.vertices) - 2 for p in hi.data.polygons)
    target = int(os.environ.get("FP_TRIS", "70000"))
    print(f"[fp] high arms crop: {nt} tris -> {target}")
    if nt > target:
        md = hi.modifiers.new("dec", "DECIMATE")
        md.ratio = target / nt
        bpy.ops.object.modifier_apply(modifier=md.name)
    for g in body.vertex_groups:
        hi.vertex_groups.new(name=g.name)
    dt_ = hi.modifiers.new("w", "DATA_TRANSFER")
    dt_.object = body
    dt_.use_vert_data = True
    dt_.data_types_verts = {"VGROUP_WEIGHTS"}
    dt_.vert_mapping = "POLYINTERP_NEAREST"
    dt_.layers_vgroup_select_src = "ALL"
    dt_.layers_vgroup_select_dst = "NAME"
    bpy.ops.object.modifier_apply(modifier=dt_.name)
    am = hi.modifiers.new("arm", "ARMATURE")
    am.object = arm
    hi.parent = arm
    for mt in hi.data.materials:
        for nd in mt.node_tree.nodes if mt and mt.use_nodes else []:
            if nd.type == "TEX_IMAGE" and nd.image and max(nd.image.size) > 2048:
                nd.image.scale(2048, 2048)
        if mt:
            mt.name = "ape"
    bpy.data.objects.remove(body, do_unlink=True)
    body = hi
H = float(arm["height"])
S = 1.85 / H                      # game metres per native unit


def bl(c):
    """camera-space (three.js, metres) -> Blender offset from the eye (native units)"""
    return Vector((c[0], -c[2], c[1])) / S


# eye: placed so the shoulders sit where a first-person rig wants them (a viewmodel cheat, never seen)
shR = bones["upperarm_R"].head_local.copy()
shL = bones["upperarm_L"].head_local.copy()
# eye placed from the right shoulder; the left shoulder is then moved (rest pose) to its cheat position
E = shR - bl(CFG["shR"])
shL_want = E + bl(CFG["shL"])
grip = E + bl(CFG["grip"])
fore = grip + Vector((CFG["fore"][0], -CFG["fore"][2], CFG["fore"][1])) / S
print("[fp] S", round(S, 3), "eye", [round(v, 3) for v in E], "grip", [round(v, 3) for v in grip])

bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = arm
arm.select_set(True)
bpy.ops.object.mode_set(mode="POSE")


def upd():
    bpy.context.view_layer.update()


def frame(head, y, z):
    y = y.normalized()
    x = y.cross(z).normalized()
    z = x.cross(y).normalized()
    M = Matrix((x, y, z)).transposed().to_4x4()
    M.translation = head
    return M


def proj(v, axis):
    return (v - axis * v.dot(axis)).normalized()


def pose_arm(side, palmC, hand_dir, palmN, pole, curl, Sx=None):
    """put the palm centre at palmC with fingers along hand_dir and the palm facing palmN"""
    up, fo, ha, fi = (pbs[f"{n}_{side}"] for n in ("upperarm", "forearm", "hand", "fingers"))
    a = bones[f"upperarm_{side}"].length
    b = bones[f"forearm_{side}"].length
    hl = bones[f"hand_{side}"].length
    hy = hand_dir.normalized()
    hn = proj(palmN, hy)
    W = palmC - hy * (hl * 0.55) - hn * (0.028 / S)   # wrist (hand bone head); palm skin sits off the bone
    Sx = up.head.copy() if Sx is None else Sx
    d = W - Sx
    dist = d.length
    if dist > (a + b) * 0.92:
        # short arms: bring the (never seen) shoulder in until the hand reaches with a relaxed elbow
        Sx = W - d.normalized() * (a + b) * 0.92
        print(f"[fp] {side}: shoulder moved {(dist - (a + b) * 0.92) * S:.3f} m toward the hand")
        d = W - Sx
        dist = d.length
    dist = min(dist, a + b - 1e-4)
    dn = d.normalized()
    cosA = max(-1, min(1, (a * a + dist * dist - b * b) / (2 * a * dist)))
    perp = proj(pole, dn)
    El = Sx + dn * a * cosA + perp * a * math.sqrt(1 - cosA * cosA)
    u = (El - Sx).normalized()
    f = (W - El).normalized()
    hz = -hn                                           # rest palms face down, bone z points up
    hinge = u.cross(f)
    if hinge.length < 1e-4:
        hinge = proj(hz, u)
    hinge.normalize()
    zu = hinge if hinge.dot(hz) >= 0 else -hinge
    up.matrix = frame(Sx, u, proj(zu, u)); upd()
    zf = (proj(zu, f) + proj(hz, f)).normalized()     # forearm takes half the wrist twist
    fo.matrix = frame(El, f, zf); upd()
    ha.matrix = frame(fo.tail.copy(), hy, hz); upd()
    two = f"fingers2_{side}" in pbs
    q = Quaternion(hy.cross(hn).normalized(), math.radians(curl * (0.6 if two else 1)))
    fy = q @ hy
    fz = q @ hz
    fi.matrix = frame(ha.tail.copy(), fy, fz); upd()
    f2 = pbs.get(f"fingers2_{side}")
    if f2:
        # second knuckle: the finger tips wrap on round the grip
        q2 = Quaternion(hy.cross(hn).normalized(), math.radians(curl * 0.75))
        f2.matrix = frame(fi.tail.copy(), q2 @ fy, q2 @ fz); upd()
    th = pbs.get(f"thumb_{side}")
    if th:
        # the thumb closes over the top from the other side
        sg = -1 if side == "R" else 1
        qt = Quaternion(hy, math.radians(sg * 38))
        M = th.matrix.copy()
        hd = th.head.copy()
        th.matrix = Matrix.Translation(hd) @ qt.to_matrix().to_4x4() @ Matrix.Translation(-hd) @ M; upd()
    return W


# right hand on the pistol grip: fingers forward-down round the grip, palm against its right side
gR = grip + Vector((0.0, 0.0, -0.035)) / S
pose_arm("R", gR + Vector((0.032, 0.0, 0.0)) / S, Vector((-0.18, 0.55, -0.35)), Vector((-1, 0.05, 0.1)), Vector((1.0, -0.2, -0.9)), CFG["curlR"])
# left hand under the fore-end: palm up and slightly in, fingers forward and across
pose_arm("L", fore + Vector((-0.012, 0.0, -0.04)) / S, Vector((0.55, 0.8, 0.12)), Vector((0.25, 0.0, 1.0)), Vector((-0.6, -0.2, -1.0)), CFG["curlL"], shL_want)
bpy.ops.object.mode_set(mode="OBJECT")

# which arm owns each vertex (before the modifiers are applied)
PARTS = ("upperarm", "forearm", "twist", "hand", "fingers", "fingers2", "thumb")
names = {"R": [f"{n}_R" for n in PARTS], "L": [f"{n}_L" for n in PARTS]}
gi = {g.name: g.index for g in body.vertex_groups}
side_of = []
for v in body.data.vertices:
    w = {"R": 0.0, "L": 0.0}
    for g in v.groups:
        for s in ("R", "L"):
            if g.group in [gi.get(n, -1) for n in names[s]]:
                w[s] += g.weight
    side_of.append("R" if w["R"] > 0.5 else "L" if w["L"] > 0.5 else "")

cs = body.modifiers.new("smooth", "CORRECTIVE_SMOOTH")
cs.factor = 0.6
cs.iterations = 6
cs.smooth_type = "LENGTH_WEIGHTED"
cs.rest_source = "ORCO"
bpy.context.view_layer.objects.active = body
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.ops.object.convert(target="MESH")
body = bpy.context.view_layer.objects.active
body.parent = None
body.matrix_world = Matrix.Identity(4)


def piece(side, origin):
    me = body.data.copy()
    ob = bpy.data.objects.new("arm" + side, me)
    scene.collection.objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    keep = [side_of[i] == side for i in range(len(bm.verts))]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(keep[v.index] for v in f.verts)], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    for v in bm.verts:
        v.co = (v.co - origin) * S
    bm.to_mesh(me)
    bm.free()
    ob.vertex_groups.clear()
    print(f"[fp] arm{side}: {len(me.polygons)} faces")
    return ob


aR = piece("R", grip)
aL = piece("L", fore)
bpy.data.objects.remove(body, do_unlink=True)
bpy.data.objects.remove(arm, do_unlink=True)
root = bpy.data.objects.new("fparms", None)
scene.collection.objects.link(root)
aR.parent = root
aL.parent = root
root["fp"] = json.dumps({"grip": CFG["grip"], "fore": CFG["fore"]})

# ---- previews from the first-person camera (game scale: arms are now in metres) ----
bpy.ops.import_scene.gltf(filepath=GUN)
gun = next(o for o in scene.objects if o.type == "EMPTY" and "gun" in o.keys())
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.sensor_fit = "VERTICAL"
cam.data.angle = math.radians(CFG["fov"])
cam.data.clip_start = 0.01
cam.rotation_euler = (math.pi / 2, 0, 0)
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "TEXTURE"
scene.display.shading.show_cavity = True
scene.render.film_transparent = False
w = bpy.data.worlds.new("w")
scene.world = w
w.color = (0.35, 0.45, 0.55)


def place(gp, g_rot=(0, 0, 0)):
    """gun grip at camera-space gp; arms follow"""
    G = Vector((gp[0], -gp[2], gp[1]))
    gun.location = G
    gun.rotation_euler = g_rot
    aR.parent = None
    aL.parent = None
    aR.location = G
    aR.rotation_euler = g_rot
    Fo = Matrix.Translation(G) @ __import__("mathutils").Euler(g_rot).to_matrix().to_4x4() @ Vector((CFG["fore"][0], -CFG["fore"][2], CFG["fore"][1]))
    aL.location = Fo
    aL.rotation_euler = g_rot


cam.location = (0, 0, 0)
place(CFG["grip"], (0, 0, CFG["yaw"]))
scene.render.filepath = os.path.join(PREV, "hip.png")
bpy.ops.render.render(write_still=True)
sight = json.loads(gun.get("gun", "{}")).get("sight", 0.155)
place([0, -sight - 0.018, -0.3])
scene.render.filepath = os.path.join(PREV, "ads.png")
bpy.ops.render.render(write_still=True)
# side view
place(CFG["grip"])
cam.location = (1.1, -0.15, -0.1)
cam.rotation_euler = (math.pi / 2, 0, math.pi / 2)
cam.data.angle = math.radians(40)
scene.render.filepath = os.path.join(PREV, "side.png")
bpy.ops.render.render(write_still=True)

# top view
cam.location = (0.0, 0.1, 0.9)
cam.rotation_euler = (0, 0, 0)
scene.render.filepath = os.path.join(PREV, "top.png")
bpy.ops.render.render(write_still=True)

# ---- export the two arm pieces ----
for o in list(scene.objects):
    if o not in (aR, aL, root):
        bpy.data.objects.remove(o, do_unlink=True)
for o in (aR, aL):
    o.location = (0, 0, 0)
    o.rotation_euler = (0, 0, 0)
    o.parent = root
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_extras=True, export_cameras=False, export_lights=False,
                          export_animations=False, export_skins=False, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                          export_image_format="JPEG", export_jpeg_quality=82)
print(f"[fp] wrote {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")
