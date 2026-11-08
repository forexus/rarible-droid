#!/usr/bin/env python3
"""
Rarible Royale - the walk-around planet (step 2): builds the 3D globe from the globe layout.

Output (public/royale/planet/):
  heights.png   6 cube faces (513 x 513 each, stacked vertically), 16-bit height in R (high) + G (low)
  planet.json   POIs, roads and bridges (3D), and every static collider "part" (building, quay, dock...)
                with its own local frame. Local frame of a unit direction D: origin R*D, x = east,
                y = up (metres above sea level), z = south. Neighbouring frames agree to ~1 degree, so
                the game merges nearby parts into one flat collision patch around the player.

Cube face convention (mirrored in src/lib/royale/planet/data.ts): face f has normal n, axes U, V;
texel row i / column j -> u = -1 + 2j/N, v = -1 + 2i/N, dir = normalize(n + u U + v V).
"""
import json, math, os, random
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
from scipy import ndimage

ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale", "planet"))
os.makedirs(PUB, exist_ok=True)

# --- the layout (terrain function, POIs, A* roads on the lat/lon grid) ---
src = open(os.path.join(ROOT, "globegen.py")).read()
G = {"__file__": os.path.join(ROOT, "globegen.py"), "__name__": "globegen_import"}
exec(src[: src.index('print("render...")')], G)
R = G["R"]
terrain_at, d3, POIS, PD = G["terrain_at"], G["d3"], G["POIS"], G["PD"]
rng = random.Random(4242)

# --- palette + building builder shared with the flat map generator ---
wsrc = open(os.path.join(ROOT, "worldgen.py")).read()
exec(wsrc[wsrc.index("PALETTE = ["): wsrc.index("# helpers")], G)
PALETTE, C = G["PALETTE"], G["C"]

FACES = [((1, 0, 0), (0, 0, -1), (0, 1, 0)), ((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
         ((0, 1, 0), (1, 0, 0), (0, 0, -1)), ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
         ((0, 0, 1), (1, 0, 0), (0, 1, 0)), ((0, 0, -1), (-1, 0, 0), (0, 1, 0))]
N = 512
M = N + 1


def face_dirs(f):
    n, U, V = map(np.array, FACES[f])
    g = np.linspace(-1, 1, M)
    u, v = np.meshgrid(g, g)
    d = n + u[..., None] * U + v[..., None] * V
    return d / np.linalg.norm(d, axis=-1, keepdims=True)


print("cube terrain...")
DIRS = np.stack([face_dirs(f) for f in range(6)])           # (6, M, M, 3)
HC = np.zeros((6, M, M), np.float32)
FC = np.zeros((6, M, M), np.float32)
for f in range(6):
    h, fl = terrain_at(DIRS[f])
    HC[f], FC[f] = h, fl
print("  done", float(HC.min()), float(HC.max()))


def lookup(d):
    """face, fractional row, col for a unit direction"""
    a = np.abs(d)
    k = int(np.argmax(a))
    f = {0: 0 if d[0] > 0 else 1, 1: 2 if d[1] > 0 else 3, 2: 4 if d[2] > 0 else 5}[k]
    n, U, V = map(np.array, FACES[f])
    t = d @ n
    u, v = (d @ U) / t, (d @ V) / t
    return f, (v + 1) / 2 * N, (u + 1) / 2 * N


def height(d):
    d = d / np.linalg.norm(d)
    f, fi, fj = lookup(d)
    i, j = int(np.clip(fi, 0, N - 1)), int(np.clip(fj, 0, N - 1))
    ti, tj = min(1, max(0, fi - i)), min(1, max(0, fj - j))
    h = HC[f]
    return float((h[i, j] * (1 - tj) + h[i, j + 1] * tj) * (1 - ti) + (h[i + 1, j] * (1 - tj) + h[i + 1, j + 1] * tj) * ti)


def frame(d):
    d = d / np.linalg.norm(d)
    e = np.cross([0.0, 1.0, 0.0], d)
    if np.linalg.norm(e) < 1e-6:
        e = np.array([1.0, 0, 0])
    e /= np.linalg.norm(e)
    north = np.cross(d, e)
    return d, e, -north  # up, east, south


def offset(d, x, z):
    """direction reached by walking x m east and z m south from d (exponential map)"""
    up, e, s = frame(d)
    t = x * e + z * s
    L = np.linalg.norm(t)
    if L < 1e-9:
        return d
    a = L / R
    return math.cos(a) * up + math.sin(a) * t / L


def local_of(dref, p_dir, y=0.0):
    up, e, s = frame(dref)
    w = p_dir * (R + y) - dref * R
    return float(w @ e), float(w @ up), float(w @ s)


# ----------------------------------------------------------------------------------------------
# roads in 3D
# ----------------------------------------------------------------------------------------------
print("roads...")


def slerp_path(pts, step=8.0):
    out = [pts[0]]
    for a, b in zip(pts[:-1], pts[1:]):
        ang = math.acos(np.clip(a @ b, -1, 1))
        n = max(1, int(ang * R / step))
        for k in range(1, n + 1):
            t = k / n
            if ang < 1e-9:
                q = b
            else:
                q = (math.sin((1 - t) * ang) * a + math.sin(t * ang) * b) / math.sin(ang)
            out.append(q / np.linalg.norm(q))
    return out


def chaikin3(pts, it):
    for _ in range(it):
        o = [pts[0]]
        for a, b in zip(pts[:-1], pts[1:]):
            o += [a * 0.75 + b * 0.25, a * 0.25 + b * 0.75]
        o.append(pts[-1])
        pts = [p / np.linalg.norm(p) for p in o]
    return pts


def rdp3(pts, eps):
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    n = np.cross(a, b)
    nn = np.linalg.norm(n)
    if nn < 1e-9:
        return [a, b]
    n /= nn
    d = [abs(p @ n) * R for p in pts[1:-1]]
    i = int(np.argmax(d)) + 1
    if d[i - 1] > eps:
        return rdp3(pts[: i + 1], eps)[:-1] + rdp3(pts[i:], eps)
    return [a, b]


ROADS3, BRIDGES, PARTS, LOOT = [], [], [], []
laid = []
routes = []
for r in G["ROADS"]:
    pts = [d3(lo, la) for lo, la in r["pts"]]
    a, b = PD[r["a"]], PD[r["b"]]
    pts = [d3(a[2], a[3])] + pts[1:-1] + [d3(b[2], b[3])]
    routes.append((pts, 11.0, "road"))
# Rarible City street grid around its centre (tangent offsets), canal along the equator-ish line
CITY = d3(PD["city"][2], PD["city"][3])
CSTEP, CN = 110.0, 4
for k in range(-CN, CN + 1):
    routes.append(([offset(CITY, k * CSTEP, -CN * CSTEP), offset(CITY, k * CSTEP, CN * CSTEP)], 12.0, "street"))
    routes.append(([offset(CITY, -CN * CSTEP, k * CSTEP), offset(CITY, CN * CSTEP, k * CSTEP)], 12.0, "street"))
# streets first so roads snap to them
routes = [r for r in routes if r[2] == "street"] + [r for r in routes if r[2] == "road"]

for pts, w, kind in routes:
    if kind == "road":
        pts = chaikin3(rdp3(pts, 30.0), 5)
    sp = slerp_path(pts, 8.0)
    if len(sp) < 3:
        continue
    hs = np.array([height(p) for p in sp])
    tgt = np.where(hs < 1.0, 7.5, hs)
    if kind == "street":
        ys = np.full(len(sp), 7.0)  # the whole city sits on one flat pad
    else:
        cl = ndimage.grey_closing(tgt, size=31, mode="nearest")
        ys = np.convolve(np.pad(cl, 5, mode="edge"), np.ones(11) / 11, mode="same")[5:-5]
        ys = np.maximum(ys, np.where(hs < 1.0, 7.0, 0.8))
    if laid:
        Lr = np.array(laid)
        tree = cKDTree(Lr[:, :3] * R)
        dd, ii = tree.query(np.array(sp) * R)
        wj = np.clip(1 - (dd - w * 0.5) / 10.0, 0, 1)
        near = np.nonzero(wj > 0)[0]
        if len(near):
            kmix = np.zeros(len(sp))
            for j in near:
                idx = np.arange(max(0, j - 6), min(len(sp), j + 7))
                kmix[idx] = np.maximum(kmix[idx], wj[j] * (1 - np.abs(idx - j) / 7.0))
            target = ys.copy()
            for j in np.nonzero(kmix > 0)[0]:
                target[j] = Lr[ii[near[np.argmin(np.abs(near - j))]], 3]
            ys = ys * (1 - kmix) + target * kmix
    gap = ys - hs
    br = (gap > 6.0) & ((hs < 0.8) | (gap > 14.0))
    br = ndimage.binary_closing(br, iterations=2)
    br = ndimage.binary_dilation(br, iterations=1) & (gap > 2.5)
    # split where this road runs on top of an earlier one
    pieces = [list(range(len(sp)))]
    if laid and kind == "road":
        dd2, _ = cKDTree(np.array(laid)[:, :3] * R).query(np.array(sp) * R)
        over = dd2 < w * 0.6
        pieces, cur = [], []
        for i in range(len(sp)):
            if not over[i]:
                if not cur and i > 0:
                    cur.append(i - 1)
                cur.append(i)
            elif cur:
                cur.append(i)
                pieces.append(cur)
                cur = []
        if cur:
            pieces.append(cur)
    for pc in pieces:
        if len(pc) >= 2:
            ROADS3.append(dict(w=w, kind=kind, pts=[[*map(lambda v: round(float(v), 6), sp[i]), round(float(ys[i]), 2)] for i in pc],
                               bridge=[int(br[i]) for i in pc]))
    laid.extend((*sp[i], float(ys[i])) for i in range(len(sp)))
    # bridge runs -> deck parts (one part per 8 m segment: its own frame, a ramp + railing posts + piers)
    i = 0
    while i < len(sp) - 1:
        if not (br[i] or br[i + 1]):
            i += 1
            continue
        j = i
        while j < len(sp) - 1 and (br[j] or br[j + 1]):
            j += 1
        seg = list(range(max(0, i - 1), min(len(sp), j + 2)))
        deck = []
        for a_, b_ in zip(seg[:-1], seg[1:]):
            mid = sp[a_] + sp[b_]
            mid /= np.linalg.norm(mid)
            ax, _, az = local_of(mid, sp[a_])
            bx, _, bz = local_of(mid, sp[b_])
            boxes = []
            for k_, (x_, z_, gy) in enumerate([(ax, az, hs[a_])]):
                if gy < ys[a_] - 3 and a_ % 4 == 0:
                    base = max(gy, -8) - 2
                    boxes.append([round(x_, 2), round((base + ys[a_] - 0.6) / 2, 2), round(z_, 2), 2.4, round(ys[a_] - 0.6 - base, 2), 2.4, C["bridgestone"]])
            tx, tz = bx - ax, bz - az
            L = math.hypot(tx, tz) or 1
            for sgn in (-1, 1):
                boxes.append([round(ax - tz / L * (w / 2 + 1.3) * sgn, 2), round(ys[a_] + 0.5, 2), round(az + tx / L * (w / 2 + 1.3) * sgn, 2), 0.3, 1.1, 0.3, C["steel"]])
            PARTS.append(dict(kind="bridge", d=[round(float(v), 6) for v in mid], boxes=boxes,
                              ramps=[[round(ax, 2), round(float(ys[a_]) - 0.05, 2), round(az, 2), round(bx, 2), round(float(ys[b_]) - 0.05, 2), round(bz, 2), w + 1.5, C["bridge"]]]))
            deck.append([*map(lambda v: round(float(v), 6), sp[a_]), round(float(ys[a_]), 2)])
        deck.append([*map(lambda v: round(float(v), 6), sp[seg[-1]]), round(float(ys[seg[-1]]), 2)])
        BRIDGES.append(dict(w=w + 1.5, pts=deck))
        i = j + 1
print(f"  {len(ROADS3)} roads, {len(BRIDGES)} bridges")

# carve the road corridors into the cube terrain: every texel near a road takes the nearest sample's height
print("carve...")
dense = []
for r in ROADS3:
    P_ = r["pts"]
    for k in range(len(P_) - 1):
        if r["bridge"][k] and r["bridge"][k + 1]:
            continue
        a, b = np.array(P_[k][:3]), np.array(P_[k + 1][:3])
        for t in np.linspace(0, 1, 4, endpoint=False):
            q = a * (1 - t) + b * t
            dense.append((*(q / np.linalg.norm(q)), P_[k][3] * (1 - t) + P_[k + 1][3] * t, r["w"]))
dense = np.array(dense)
rtree = cKDTree(dense[:, :3] * R)
flat = DIRS.reshape(-1, 3) * R
dd, ii = rtree.query(flat, distance_upper_bound=40)
hc = HC.reshape(-1)
ok = np.isfinite(dd)
wid = np.where(ok, dense[np.minimum(ii, len(dense) - 1), 4], 10)
yv = np.where(ok, dense[np.minimum(ii, len(dense) - 1), 3], 0)
core = ok & (dd < wid / 2 + 4.5)
blend = ok & ~core & (dd < wid / 2 + 18)
k = np.clip(1 - (dd - wid / 2 - 4.5) / 13.5, 0, 1)
k = k * k * (3 - 2 * k)
hc = np.where(core, yv - 0.1, hc)
hc = np.where(blend, hc * (1 - k) + (yv - 0.1) * k, hc)
road_near = ok & (dd < wid / 2 + 6)
HC = hc.reshape(6, M, M).astype(np.float32)
ROADMASK = road_near.reshape(6, M, M)

# ----------------------------------------------------------------------------------------------
# buildings: each gets its own frame; the flat-map builder writes boxes/ramps in that frame
# ----------------------------------------------------------------------------------------------
print("buildings...")
G.update(dict(BOXES=[], RAMPS=[], LOOT=[], BUILDINGS=[], footprints=[], DOORS=[], rng=rng, np=np, math=math))
CUR = {"d": CITY}


def _sample(_H, x, z):
    return height(offset(CUR["d"], x, z))


G["sample"] = _sample
G["H"] = None
exec(wsrc[wsrc.index("T = 0.3"): wsrc.index("def scatter(")], G)
G["face_road"] = lambda x, z: CUR.get("rot", 0)
roadtree = cKDTree(dense[:, :3] * R)
placed = []  # (unit dir, radius)


def free_spot(d, r, road_clear=3.0, min_h=1.6, slope=0.4):
    for q, rq in placed:
        if np.linalg.norm(q - d) * R < r + rq + 2.5:
            return False
    dd_, _ = roadtree.query(d * R)
    if dd_ < r + road_clear + 6:
        return False
    hs = [height(offset(d, ox, oz)) for ox in (-r, 0, r) for oz in (-r, 0, r)]
    return min(hs) >= min_h and max(hs) - min(hs) <= slope * 2 * r + 1.0


def face_to_road(d):
    """0..3 rotation so the front door faces the nearest road"""
    _, i_ = roadtree.query(d * R)
    x, _, z = local_of(d, dense[i_, :3] / np.linalg.norm(dense[i_, :3]))
    dirs = [(0, -1), (-1, 0), (0, 1), (1, 0)]
    return max(range(4), key=lambda k: dirs[k][0] * x + dirs[k][1] * z)


def add_building(spec, dirv, poi, **over):
    d = dirv
    CUR["d"], CUR["rot"] = d, over.pop("rot", face_to_road(d))
    G["BOXES"].clear(); G["RAMPS"].clear(); G["LOOT"].clear(); G["BUILDINGS"].clear(); G["footprints"].clear()
    if spec in G["SPECS"]:
        b = G["place"](spec, 0.0, 0.0, poi, **over)
    else:
        b = G["building"](spec, 0.0, 0.0, over.pop("w"), over.pop("d"), over.pop("floors"), CUR["rot"], over.pop("tier"), poi, over.pop("wall"), **over)
    rr = math.hypot(b["w"], b["d"]) / 2
    PARTS.append(dict(kind=spec, poi=poi, d=[round(float(v), 6) for v in d], base=b["base"], top=b["top"], w=b["w"], dd=b["d"], rot=b["rot"],
                      floors=b["floors"], gable=b.get("gable", False), pad=b.get("pad"),
                      boxes=[[round(float(v), 2) for v in bx[:6]] + [int(bx[6])] for bx in G["BOXES"]],
                      ramps=[[round(float(v), 2) for v in rp[:7]] + [int(rp[7])] for rp in G["RAMPS"]]))
    for l in G["LOOT"]:
        LOOT.append(dict(part=len(PARTS) - 1, p=l[:3], tier=l[3], kind=l[4]))
    placed.append((d, rr))
    return PARTS[-1]


def scatter(poi, n, kinds, radius, tries=3000, center=None):
    c = center if center is not None else d3(PD[poi][2], PD[poi][3])
    got = 0
    for _ in range(tries):
        if got >= n:
            break
        a = rng.random() * math.tau
        rr = radius * math.sqrt(rng.random())
        d = offset(c, math.cos(a) * rr, math.sin(a) * rr)
        k = rng.choice(kinds)
        s = G["SPECS"][k]
        w, dp = s["w"](), s["d"]()
        if not free_spot(d, math.hypot(w, dp) / 2):
            continue
        add_building(k, d, poi, w=w, d=dp)
        got += 1
    return got


# Rarible City blocks between the streets: towers in the core
for i in range(-CN, CN):
    for j in range(-CN, CN):
        cx, cz = (i + 0.5) * CSTEP, (j + 0.5) * CSTEP
        core = math.hypot(cx, cz) < 260
        if core and rng.random() < 0.8:
            d = offset(CITY, cx, cz)
            w, dp = rng.choice([30, 34, 38]), rng.choice([30, 34])
            if free_spot(d, math.hypot(w, dp) / 2 - 6, 1.0, 1.0, 1.0):
                fl = int(np.clip(rng.gauss(20, 5), 9, 32))
                add_building("tower", d, "city", w=w, d=dp, floors=fl, tier=2, wall=rng.choice([C["glass"], C["glass2"], C["glass3"]]), fh=4.0, helipad=fl > 22)
                continue
        for a_ in (0.27, 0.73):
            for b_ in (0.27, 0.73):
                lx, lz = (i + a_) * CSTEP, (j + b_) * CSTEP
                d = offset(CITY, lx, lz)
                k = rng.choice(["office", "apartment", "shop", "shop"] if core or math.hypot(lx, lz) < 300 else ["apartment", "townhouse", "shop"])
                s = G["SPECS"][k]
                w, dp = s["w"](), s["d"]()
                if free_spot(d, math.hypot(w, dp) / 2, 1.0, 1.0, 1.0):
                    add_building(k, d, "city", w=w, d=dp)

scatter("port", 10, ["warehouse"], 220)
scatter("port", 26, ["townhouse", "house", "shop", "apartment"], 260)
scatter("farms", 6, ["barn"], 300)
scatter("farms", 10, ["farmhouse", "cottage"], 320)
scatter("ridge", 16, ["house", "cottage", "townhouse", "shop"], 220)
scatter("temple", 7, ["temple"], 240)
scatter("temple", 6, ["hut", "watch"], 300)
scatter("ashfall", 8, ["barracks"], 260)
scatter("ashfall", 5, ["hangar"], 280)
scatter("ashfall", 5, ["watch"], 300)
scatter("volcano", 3, ["station"], 120, center=offset(d3(58, 52), -160, 60))
scatter("gasworks", 6, ["warehouse"], 230)
scatter("resort", 12, ["villa"], 260)
scatter("cove", 10, ["shack", "hut"], 220)
scatter("lighthouse", 5, ["cottage", "house"], 180)
scatter("smuggler", 4, ["shack"], 120)
scatter("mintbay", 14, ["house", "cottage", "shack", "townhouse"], 210)
scatter("falls", 3, ["station", "hut"], 160)
scatter("radar", 3, ["station", "watch"], 150)
scatter("frost", 4, ["station"], 170)
scatter("observatory", 1, ["station"], 90)
scatter("bridge", 3, ["shop", "house"], 150)
for poi in ["city", "port", "farms", "ridge", "gasworks", "mintbay"]:
    pass
# houses along roads between towns
for r in ROADS3:
    if r["kind"] != "road":
        continue
    for p in r["pts"][10::24]:
        if rng.random() < 0.3:
            d = offset(np.array(p[:3]), rng.uniform(-26, 26), rng.uniform(-26, 26))
            k = rng.choice(["house", "cottage", "farmhouse", "shack", "barn"])
            s = G["SPECS"][k]
            w, dp = s["w"](), s["d"]()
            if free_spot(d, math.hypot(w, dp) / 2):
                add_building(k, d, "roadside", w=w, d=dp)
# landmarks
lh = add_building("lighthouse", offset(d3(PD["lighthouse"][2], PD["lighthouse"][3]), -60, -40), "lighthouse", w=10, d=10, floors=10, tier=3, wall=C["white"], fh=3.6, trim=C["lhred"], chest_p=1.0, rot=0)
obs_d = d3(PD["observatory"][2], PD["observatory"][3])
add_building("observatory", obs_d, "observatory", w=16, d=16, floors=3, tier=4, wall=C["white"], fh=4.0, trim=C["steel"], chest_p=1.0, rot=0)
add_building("hotel", offset(d3(PD["resort"][2], PD["resort"][3]), 20, 10), "resort", w=30, d=22, floors=14, tier=3, wall=C["glass2"], fh=4.0, helipad=True, trim=C["white"], chest_p=1.0)
add_building("church", offset(d3(PD["ridge"][2], PD["ridge"][3]), 30, -20), "ridge", w=14, d=24, floors=2, tier=2, wall=C["white"], fh=5.0, gable=C["slate"], chest_p=1.0)
fac = add_building("factory", d3(PD["gasworks"][2], PD["gasworks"][3]), "gasworks", w=40, d=26, floors=2, tier=2, wall=C["brick"], fh=6.0, trim=C["roof"], chest_p=1.0)

# keycard bunker at Gorge Falls (doors are boxes in the part; the game opens them with a keycard)
bd = offset(d3(PD["falls"][2], PD["falls"][3]), 60, -40)
bg = height(bd)
bx = []
def bb(x0, y0, z0, x1, y1, z1, c):
    bx.append([round((x0 + x1) / 2, 2), round(bg + (y0 + y1) / 2, 2), round((z0 + z1) / 2, 2), round(abs(x1 - x0), 2), round(abs(y1 - y0), 2), round(abs(z1 - z0), 2), c])
    return len(bx) - 1
bb(-18, -2, -16, 18, 0, 16, C["concrete"]); bb(-18, 0, 15, 18, 9, 16, C["steel"]); bb(-18, 0, -16, -17, 9, 15, C["steel"]); bb(17, 0, -16, 18, 9, 15, C["steel"])
bb(-18, 0, -16, -5, 9, -15, C["steel"]); bb(5, 0, -16, 18, 9, -15, C["steel"]); bb(-5, 7, -16, 5, 9, -15, C["steel"])
door = bb(-5, 0, -16.2, 5, 7, -15.2, C["hazard"]); bb(-18, 9, -16, 18, 10, 16, C["concrete"]); bb(-20, 10, -18, 20, 14, 18, C["rock"])
PARTS.append(dict(kind="bunker", poi="falls", d=[round(float(v), 6) for v in bd], base=bg, door=door, boxes=bx, ramps=[]))
placed.append((bd, 26))
LOOT += [dict(part=len(PARTS) - 1, p=[-12, bg + 0.05, 10], tier=4, kind=1), dict(part=len(PARTS) - 1, p=[12, bg + 0.05, 10], tier=4, kind=1)]
# city canal quay walls (each wall segment is its own small part)
for k in range(-CN, CN):
    for sgn in (-1, 1):
        d = offset(CITY, (k + 0.5) * CSTEP, 0)
        PARTS.append(dict(kind="quay", d=[round(float(v), 6) for v in d], boxes=[[0, 1.75, sgn * 21.6, CSTEP - 16, 10.5, 1.4, C["stone"]], [0, 7.15, sgn * 21.6, CSTEP - 16, 0.3, 1.8, C["concrete"]]], ramps=[]))
print(f"  {sum(1 for p in PARTS if p['kind'] not in ('bridge', 'quay'))} buildings, {len(PARTS)} parts")

# flatten terrain under every building
fl = DIRS.reshape(-1, 3)
ftree = cKDTree(fl * R)
hc = HC.reshape(-1)
for p in PARTS:
    if "base" not in p or p["kind"] in ("bridge", "quay"):
        continue
    d = np.array(p["d"])
    rr = math.hypot(p.get("w", 30), p.get("dd", 30)) / 2 + 1
    idx = ftree.query_ball_point(d * R, rr + 8)
    if not idx:
        continue
    idx = np.array(idx)
    dist = np.linalg.norm(fl[idx] * R - d * R, axis=1)
    kk = np.clip(1 - (dist - rr) / 8, 0, 1)
    tgt = p["base"] - 0.3
    hc[idx] = np.minimum(hc[idx], hc[idx] * (1 - kk) + tgt * kk)
HC = hc.reshape(6, M, M)

# ----------------------------------------------------------------------------------------------
# trees and rocks
# ----------------------------------------------------------------------------------------------
print("trees...")
occ = ROADMASK.reshape(-1).copy()
for d, rr in placed:
    occ[ftree.query_ball_point(d * R, rr + 4)] = True
gi, gj = np.gradient(HC, axis=(1, 2))
slope = (np.hypot(gi, gj) / (2 * math.pi * R / 4 / N)).reshape(-1)
hflat = HC.reshape(-1)
jungle = np.exp(-(np.arccos(np.clip(fl @ d3(-72, 12), -1, 1)) * R) ** 2 / (2 * 520.0 ** 2))
cand = np.nonzero((hflat > 1.2) & (hflat < 330) & ~occ & (slope < 0.8))[0]
rng_np = np.random.RandomState(9)
rng_np.shuffle(cand)
TREES = []
cityd = CITY
for c in cand:
    if len(TREES) >= 26000:
        break
    d = fl[c]
    if np.arccos(np.clip(d @ cityd, -1, 1)) * R < 480:
        continue
    h = hflat[c]
    dens = 0.32 + 0.7 * jungle[c] + (0.3 if h < 12 else 0) - (0.35 if h > 220 else 0)
    if rng.random() > dens:
        continue
    typ = 0 if h < 14 and rng.random() < 0.75 else (1 if rng.random() < 0.5 else 2)
    if h > 180 and rng.random() < 0.6:
        typ = 3
    jit = offset(d, rng.uniform(-2.5, 2.5), rng.uniform(-2.5, 2.5))
    TREES.append([*[round(float(v), 6) for v in jit], typ, round(rng.uniform(0.8, 1.35), 2)])
for c in cand[::7][:3000]:
    d = fl[c]
    if np.arccos(np.clip(d @ cityd, -1, 1)) * R < 480:
        continue
    TREES.append([*[round(float(v), 6) for v in d], 3, round(rng.uniform(0.7, 1.8), 2)])

# ----------------------------------------------------------------------------------------------
# write
# ----------------------------------------------------------------------------------------------
print("write...")
HMIN, HMAX = -40.0, 560.0
q = np.clip((HC - HMIN) / (HMAX - HMIN) * 65535, 0, 65535).astype(np.uint16).reshape(6 * M, M)
img = np.zeros((6 * M, M, 3), np.uint8)
img[..., 0] = q >> 8
img[..., 1] = q & 255
Image.fromarray(img).save(os.path.join(PUB, "heights.png"), optimize=True)
pois = [dict(id=p[0], name=p[1], d=[round(float(v), 6) for v in d3(p[2], p[3])], lon=p[2], lat=p[3], r=p[4], tier=p[5], desc=p[6]) for p in POIS]
world = dict(version=3, R=R, N=N, hmin=HMIN, hmax=HMAX, faces=FACES, palette=[dict(c=c, k=k) for c, k in PALETTE], pois=pois,
             roads=ROADS3, bridges=BRIDGES, parts=PARTS, loot=LOOT, trees=TREES,
             lava=dict(d=[round(float(v), 6) for v in d3(58, 52)], y=413.8 - 44, r=70))
with open(os.path.join(PUB, "planet.json"), "w") as f:
    json.dump(world, f, separators=(",", ":"))
print(json.dumps(dict(parts=len(PARTS), roads=len(ROADS3), bridges=len(BRIDGES), trees=len(TREES), loot=len(LOOT),
                      mb=round(os.path.getsize(os.path.join(PUB, "planet.json")) / 1e6, 2),
                      png_mb=round(os.path.getsize(os.path.join(PUB, "heights.png")) / 1e6, 2))))
