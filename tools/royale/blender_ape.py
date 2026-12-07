"""
Rarible Royale - turn a Meshy T-pose ape (textured OBJ) into a skinned, game-ready glTF.

  python3 tools/royale/blender_ape.py <ape.obj> <out.glb> [lod0_tris] [lod1_tris] [tex_px]

What it does:
  * imports the OBJ, turns it to face -Z in glTF, feet at y = 0, centred between the feet
  * finds the joints from the mesh itself (arm band, torso width, crotch, neck, wrists, knuckles)
  * builds a 21-bone humanoid skeleton (hips, spine, chest, neck, head, clavicles, arms, hands,
    a finger bone per hand for gripping, legs, feet)
  * decimates to two levels of detail and bakes a tangent-space normal map from the full mesh
    onto LOD0, so the fur and folds survive the decimation
  * skins both LODs with weights computed per bone region (each vertex only binds to bones of its
    own limb, blended by distance to the bone), and splits off an "arms" mesh for first person
  * writes the joint positions and per-bone hit radii as glTF extras on the armature (userData in
    three.js) for the game's hitboxes
"""
import bpy
import bmesh
import json
import math
import os
import sys
import numpy as np
from mathutils import Vector

argv = sys.argv[1:]
SRC = argv[0]
OUT = os.path.abspath(argv[1])
LOD0 = int(argv[2]) if len(argv) > 2 else 24000
LOD1 = int(argv[3]) if len(argv) > 3 else 5000
TEX = int(argv[4]) if len(argv) > 4 else 2048
BAKE = os.environ.get("APE_BAKE", "1") == "1"
SMOOTH = int(os.environ.get("APE_SMOOTH", "4"))

if os.environ.get("RIG_KEEP_FILE"):
    # inside someone's open Blender: work in a scene of our own and leave theirs alone
    _sc = bpy.data.scenes.new(os.environ["RIG_KEEP_FILE"])
    bpy.context.window.scene = _sc
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=SRC)
hi = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
hi.name = "high"
bpy.context.view_layer.objects.active = hi
hi.select_set(True)
# face +Y in Blender (= -Z in glTF): turn 180 degrees about Z, apply
hi.rotation_euler[2] += math.pi
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def verts(ob):
    n = len(ob.data.vertices)
    a = np.empty(n * 3, np.float32)
    ob.data.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


# ---- put the feet on the ground, centred ----
V = verts(hi)
low = V[:, 2] < V[:, 2].min() + 0.05
shift = Vector((-float(V[:, 0].min() + V[:, 0].max()) / 2, -float(np.median(V[low, 1])), -float(V[:, 2].min())))
hi.data.transform(__import__("mathutils").Matrix.Translation(shift))
hi.data.update()
V = verts(hi)
# game-space view of the vertices: gx = bx, gy = bz, gz = -by  (front is -gz)
G = np.stack([V[:, 0], V[:, 2], -V[:, 1]], 1)
x, y, z = G[:, 0], G[:, 1], G[:, 2]
H = float(y.max())
span = float(np.abs(x).max())


# ---- landmarks (game space) ----
far = np.abs(x) > 0.55 * span
armY = float(np.median(y[far]))
armZ = float(np.median(z[far]))
ch = (y > armY - 0.16) & (y < armY - 0.10)
torsoHalf = float(np.percentile(np.abs(x[ch]), 95))
crotch = None
for hh in np.linspace(0.2 * H, 0.65 * H, 200):
    # the legs are apart while the slice has a gap around the middle
    m = (np.abs(y - hh) < 0.006) & (np.abs(x) < 0.12)
    xs = np.sort(x[m])
    if len(xs) < 20:
        continue
    gaps = np.diff(xs)
    i = int(gaps.argmax())
    if not (gaps[i] > 0.012 and abs((xs[i] + xs[i + 1]) / 2) < 0.06):
        crotch = float(hh)
        break
th = (y > crotch - 0.12) & (y < crotch - 0.06) & (x > 0)
legX = float(np.median(x[th]))
best = (9, armY + 0.12)
for hh in np.linspace(armY + 0.04, armY + 0.24, 40):
    m = (np.abs(y - hh) < 0.01) & (np.abs(x) < torsoHalf * 1.2)
    if m.sum() < 10:
        continue
    w = np.percentile(x[m], 97) - np.percentile(x[m], 3)
    if w < best[0]:
        best = (w, float(hh))
neckY = best[1]
bodyZ = float(np.median(z[(y > crotch) & (y < armY) & (np.abs(x) < torsoHalf)]))
headZ = float(np.median(z[(y > neckY + 0.05) & (np.abs(x) < 0.12)]))
# hands: the Meshy template puts the wrist at 78% and the knuckles at 88% of the half span
wristX = 0.778 * span
knuckX = 0.878 * span
midX = knuckX + 0.46 * (span - knuckX)
shX = max(0.12, torsoHalf - 0.045)
elbX = shX + 0.5 * (wristX - shX)
handM = (x > wristX) & (x < knuckX) & (np.abs(y - armY) < 0.2)
handY, handZ = float(np.median(y[handM])), float(np.median(z[handM]))
armM = (x > shX + 0.05) & (x < wristX) & (np.abs(y - armY) < 0.25)
elbY = float(np.median(y[armM & (np.abs(x - elbX) < 0.04)]))
elbZ = float(np.median(z[armM & (np.abs(x - elbX) < 0.04)]))
shY = float(np.median(y[armM & (np.abs(x - (shX + 0.06)) < 0.03)]))
# how thick the arm is (half its height, measured at the elbow where nothing else is near)
_ua = armM & (np.abs(x - elbX) < 0.03)
armR = float(np.clip(np.percentile(np.abs(y[_ua] - elbY), 90) * 1.15, 0.04, 0.11)) if _ua.sum() > 10 else 0.06
print(f"[ape] shX {shX:.3f} shY {shY:.3f} armR {armR:.3f} elbX {elbX:.3f} wristX {wristX:.3f}")
ankY = 0.075 * H
hipY = crotch + 0.04
kneeY = ankY + 0.53 * (hipY - ankY)
feet = (y < 0.05 * H) & (x > 0)
toeZ = float(z[feet].min())
kneeZ = float(np.median(z[(np.abs(y - kneeY) < 0.03) & (x > 0)]))
ankZ = float(np.median(z[(np.abs(y - ankY) < 0.02) & (x > 0) & (z > toeZ + 0.06)]))
print(f"[ape] H {H:.3f} armY {armY:.3f} torso {torsoHalf:.3f} crotch {crotch:.3f} neck {neckY:.3f} legX {legX:.3f}")

# joints in game space
J = {}
J["hips"] = (0, hipY, bodyZ)
J["spine"] = (0, hipY + 0.33 * (shY - hipY), bodyZ)
J["chest"] = (0, hipY + 0.68 * (shY - hipY), bodyZ)
J["neck"] = (0, neckY - 0.03, (bodyZ + headZ) / 2)
J["head"] = (0, neckY + 0.04, headZ)
J["head_end"] = (0, H, headZ)
for s, sg in (("L", -1), ("R", 1)):
    J["clav_" + s] = (sg * 0.06, shY + 0.02, bodyZ)
    J["upperarm_" + s] = (sg * shX, shY, armZ)
    J["forearm_" + s] = (sg * elbX, elbY, elbZ)
    J["hand_" + s] = (sg * wristX, handY, handZ)
    J["fingers_" + s] = (sg * knuckX, handY - 0.005, handZ + 0.01)
    J["fingers2_" + s] = (sg * midX, handY - 0.008, handZ + 0.012)
    J["fingers_end_" + s] = (sg * span, handY - 0.01, handZ + 0.015)
    # thumb: the part of the hand that sticks out forward of the palm, from its root to its tip
    tm = (x * sg > wristX - 0.01) & (x * sg < knuckX + 0.04) & (z < handZ - 0.03) & (np.abs(y - handY) < 0.08)
    if tm.sum() > 20:
        k = np.argsort(z[tm])[: max(3, tm.sum() // 40)]
        tip = (float(np.median(x[tm][k])), float(np.median(y[tm][k])), float(np.median(z[tm][k])))
    else:
        tip = (sg * (wristX + 0.6 * (knuckX - wristX)), handY, handZ - 0.07)
    J["thumb_" + s] = (sg * (wristX + 0.22 * (knuckX - wristX)), handY - 0.004, handZ - 0.022)
    J["thumb_end_" + s] = tip
    # forearm twist: the lower half of the forearm follows half of the wrist's roll
    J["twist_" + s] = tuple(0.5 * (np.array(J["forearm_" + s]) + np.array(J["hand_" + s])))
    J["thigh_" + s] = (sg * legX, hipY - 0.02, bodyZ)
    J["shin_" + s] = (sg * legX * 0.95, kneeY, kneeZ)
    J["foot_" + s] = (sg * legX * 0.92, ankY, ankZ)
    J["foot_end_" + s] = (sg * legX * 0.92, 0.02, toeZ + 0.04)

TREE = [
    ("hips", "spine", None), ("spine", "chest", "hips"), ("chest", "neck", "spine"), ("neck", "head", "chest"), ("head", "head_end", "neck"),
]
for s in "LR":
    TREE += [
        ("clav_" + s, "upperarm_" + s, "chest"), ("upperarm_" + s, "forearm_" + s, "clav_" + s), ("forearm_" + s, "hand_" + s, "upperarm_" + s),
        ("twist_" + s, "hand_" + s, "forearm_" + s),
        ("hand_" + s, "fingers_" + s, "forearm_" + s), ("fingers_" + s, "fingers2_" + s, "hand_" + s), ("fingers2_" + s, "fingers_end_" + s, "fingers_" + s),
        ("thumb_" + s, "thumb_end_" + s, "hand_" + s),
        ("thigh_" + s, "shin_" + s, "hips"), ("shin_" + s, "foot_" + s, "thigh_" + s), ("foot_" + s, "foot_end_" + s, "shin_" + s),
    ]
BONES = [t[0] for t in TREE]


def b(p):  # game -> blender
    return Vector((p[0], -p[2], p[1]))


# ---- LODs ----
def lod(name, tris):
    ob = hi.copy()
    ob.data = hi.data.copy()
    ob.name = name
    bpy.context.scene.collection.objects.link(ob)
    n0 = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    m = ob.modifiers.new("dec", "DECIMATE")
    m.ratio = max(0.002, tris / n0)
    m.use_collapse_triangulate = True
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier=m.name)
    print(f"[ape] {name}: {n0} -> {sum(len(p.vertices) - 2 for p in ob.data.polygons)} tris")
    return ob


l0 = lod("body_lod0", LOD0)
l1 = lod("body_lod1", LOD1)

# ---- material: shrink the colour map, bake a normal map onto LOD0 ----
src_mat = hi.data.materials[0]
img = None
for nd in src_mat.node_tree.nodes:
    if nd.type == "TEX_IMAGE" and nd.image:
        img = nd.image
if img is not None and max(img.size) > TEX:
    img.scale(TEX, TEX)
mat = src_mat.copy()
mat.name = "ape"
for ob in (l0, l1):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
if BAKE:
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 1
    nimg = bpy.data.images.new("ape_normal", 1024, 1024, alpha=False, float_buffer=False)
    nimg.colorspace_settings.name = "Non-Color"
    nt = mat.node_tree
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = nimg
    nt.nodes.active = tn
    bpy.ops.object.select_all(action="DESELECT")
    hi.select_set(True)
    l0.select_set(True)
    bpy.context.view_layer.objects.active = l0
    bpy.ops.object.bake(type="NORMAL", use_selected_to_active=True, cage_extrusion=0.015, max_ray_distance=0.04, margin=8, normal_space="TANGENT")
    # wire it into the shader so the exporter writes it as the normal texture
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
    bsdf = [n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"][0]
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    nimg.pack()
    print("[ape] baked normal map")
for nd in mat.node_tree.nodes:
    if nd.type == "BSDF_PRINCIPLED":
        nd.inputs["Roughness"].default_value = 0.85
        nd.inputs["Metallic"].default_value = 0.0
bpy.data.objects.remove(hi)

# ---- armature ----
arm_data = bpy.data.armatures.new("ape_rig")
rig = bpy.data.objects.new("ape", arm_data)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
eb = {}
for name, tail, parent in TREE:
    e = arm_data.edit_bones.new(name)
    e.head = b(J[name])
    e.tail = b(J[tail])
    e.roll = 0
    if parent:
        e.parent = eb[parent]
        e.use_connect = False
    eb[name] = e
bpy.ops.object.mode_set(mode="OBJECT")


# ---- skin weights ----
def seg_dist(P, a, c):
    a, c = np.array(a, np.float32), np.array(c, np.float32)
    ab = c - a
    t = np.clip(((P - a) @ ab) / max(1e-9, ab @ ab), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)


TAIL = {t[0]: t[1] for t in TREE}
CENTRAL = ["hips", "spine", "chest", "neck", "head"]


def weights(P, edges=None):
    px, py, pz = P[:, 0], P[:, 1], P[:, 2]
    D = np.stack([seg_dist(P, J[bn], J[TAIL[bn]]) for bn in BONES], 1)
    allow = np.zeros_like(D, bool)
    idx = {bn: i for i, bn in enumerate(BONES)}
    side = np.where(px >= 0, 1, -1)
    for bn in CENTRAL:
        a = (np.abs(px) < torsoHalf + 0.07) & (py > crotch - 0.10)
        if bn == "head":
            a &= py > neckY - 0.06
        if bn == "neck":
            a &= (py > neckY - 0.14) & (py < neckY + 0.16)
        if bn in ("hips",):
            a &= py < crotch + 0.35 * (shY - crotch) + 0.1
        allow[:, idx[bn]] = a
    for s, sg in (("L", -1), ("R", 1)):
        mine = side == sg
        sx = px * sg
        upper = py > armY - 0.32
        allow[:, idx["clav_" + s]] = mine & upper & (sx > 0.02) & (sx < shX + 0.12) & (py > shY - 0.14)
        # the upper arm owns the arm itself: not the top of the shoulder (collar, trapezius), which would be
        # dragged down into a wing when the arm lowers, and not the flank under the armpit
        allow[:, idx["upperarm_" + s]] = mine & upper & (sx > shX - 0.015) & ((py > shY - armR * 1.2) | (sx > shX + armR * 0.9))
        allow[:, idx["forearm_" + s]] = mine & upper & (sx > elbX - 0.12)
        allow[:, idx["hand_" + s]] = mine & upper & (sx > wristX - 0.06)
        thumb = (pz < handZ - 0.03) & (sx < knuckX + 0.04)
        allow[:, idx["fingers_" + s]] = mine & upper & (sx > knuckX - 0.012) & ~thumb
        allow[:, idx["fingers2_" + s]] = mine & upper & (sx > midX - 0.012) & ~thumb
        allow[:, idx["thumb_" + s]] = mine & upper & thumb & (sx > wristX - 0.005) & (pz < handZ - 0.018)
        allow[:, idx["twist_" + s]] = False
        lower = py < crotch + 0.14
        allow[:, idx["thigh_" + s]] = mine & lower & (sx > 0.0)
        allow[:, idx["shin_" + s]] = mine & (py < kneeY + 0.14)
        allow[:, idx["foot_" + s]] = mine & (py < ankY + 0.08)
    # beyond the wrist only the hand chain; beyond the elbow no clavicle/chest
    for s, sg in (("L", -1), ("R", 1)):
        sx = px * sg
        out = (sx > wristX + 0.01) & (side == sg)
        for bn in BONES:
            if bn not in ("hand_" + s, "fingers_" + s, "fingers2_" + s, "thumb_" + s):
                allow[out, idx[bn]] = False
        mid = (sx > shX + 0.10) & (side == sg) & (py > armY - 0.32)
        for bn in CENTRAL + ["clav_" + s]:
            allow[mid, idx[bn]] = False
    none = ~allow.any(1)
    allow[none, D[none].argmin(1)] = True
    W = np.where(allow, 1.0 / np.maximum(D, 0.004) ** 5, 0)
    # the deltoid: the arm's hold fades in across the shoulder cap instead of starting at a line
    for s, sg in (("L", -1), ("R", 1)):
        ramp = np.clip((px * sg - (shX - 0.015)) / max(0.03, armR * 2.0), 0.0, 1.0)
        W[:, idx["upperarm_" + s]] *= ramp * ramp * (3 - 2 * ramp)
    none = W.sum(1) < 1e-12
    W[none, idx["chest"]] = 1
    W /= W.sum(1, keepdims=True)
    # relax the weights over the surface: joints bend as a smooth band instead of a crease
    if edges is not None and len(edges):
        n = len(P)
        e0, e1 = edges[:, 0], edges[:, 1]
        deg = np.maximum(1, np.bincount(np.r_[e0, e1], minlength=n))[:, None].astype(np.float32)

        def nsum(X):
            # sum over mesh neighbours (numpy only: Blender's own Python has no scipy)
            out = np.zeros_like(X)
            np.add.at(out, e0, X[e1])
            np.add.at(out, e1, X[e0])
            return out

        hand_zone = np.abs(px) > wristX - 0.02
        for _ in range(SMOOTH):
            Wn = 0.5 * W + 0.5 * nsum(W) / deg
            # fingers and thumbs stay crisp: a blurred knuckle drags the whole hand
            Wn[hand_zone] = 0.8 * W[hand_zone] + 0.2 * Wn[hand_zone]
            W = np.where(allow | (W > 0), Wn, 0)
    # the lower forearm hands part of its weight to the twist bone, more toward the wrist
    for s, sg in (("L", -1), ("R", 1)):
        sx = px * sg
        t = np.clip((sx - (elbX + 0.35 * (wristX - elbX))) / (0.6 * (wristX - elbX)), 0, 1)
        fa = W[:, idx["forearm_" + s]].copy()
        W[:, idx["twist_" + s]] = fa * t
        W[:, idx["forearm_" + s]] = fa * (1 - t)
    # keep the 4 strongest
    order = np.argsort(-W, 1)
    keep = np.zeros_like(W, bool)
    np.put_along_axis(keep, order[:, :4], True, 1)
    W = np.where(keep, W, 0)
    W /= W.sum(1, keepdims=True)
    return W


def skin(ob):
    Vb = verts(ob)
    P = np.stack([Vb[:, 0], Vb[:, 2], -Vb[:, 1]], 1)
    E = np.empty(len(ob.data.edges) * 2, np.int32)
    ob.data.edges.foreach_get("vertices", E)
    W = weights(P, E.reshape(-1, 2))
    for i, bn in enumerate(BONES):
        vg = ob.vertex_groups.new(name=bn)
        nz = np.nonzero(W[:, i] > 0.002)[0]
        for k in nz:
            vg.add([int(k)], float(W[k, i]), "REPLACE")
    ob.parent = rig
    md = ob.modifiers.new("rig", "ARMATURE")
    md.object = rig
    return W, P


W0, P0 = skin(l0)
skin(l1)

# ---- first-person arms: LOD0 faces that belong to the arms below the shoulder ----
arm_idx = [BONES.index(n) for n in BONES if n.startswith(("upperarm", "forearm", "twist", "hand", "fingers", "thumb"))]
armw = W0[:, arm_idx].sum(1)
keepv = (armw > 0.55) & (np.abs(P0[:, 0]) > shX + 0.04)
arms = l0.copy()
arms.data = l0.data.copy()
arms.name = "arms"
bpy.context.scene.collection.objects.link(arms)
bm = bmesh.new()
bm.from_mesh(arms.data)
bm.verts.ensure_lookup_table()
dead = [f for f in bm.faces if not all(keepv[v.index] for v in f.verts)]
bmesh.ops.delete(bm, geom=dead, context="FACES")
bm.to_mesh(arms.data)
bm.free()
arms.parent = rig
print(f"[ape] arms: {len(arms.data.polygons)} faces")

# ---- hit radii: how thick the body is around each bone ----
rad = {}
for i, bn in enumerate(BONES):
    m = W0[:, i] > 0.5
    if m.sum() < 8:
        continue
    d = seg_dist(P0[m], J[bn], J[TAIL[bn]])
    rad[bn] = round(float(np.percentile(d, 80)), 3)
rig["joints"] = json.dumps({k: [round(float(c), 4) for c in v] for k, v in J.items()})
rig["radii"] = json.dumps(rad)
rig["height"] = H
print("[ape] radii", rad)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_yup=True,
    export_extras=True,
    export_skins=True,
    export_animations=False,
    export_image_format="JPEG",
    export_jpeg_quality=86,
    export_cameras=False,
    export_lights=False,
)
print(f"[ape] wrote {OUT} ({os.path.getsize(OUT) / 1e6:.1f} MB)")
