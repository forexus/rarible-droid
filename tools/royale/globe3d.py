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
CITY = d3(PD["city"][2], PD["city"][3])


def to_lonlat(v):
    return (math.degrees(math.atan2(v[0], v[2])), math.degrees(math.asin(np.clip(v[1], -1, 1))))


# --- real street plans from OpenStreetMap (tools/royale/osm_city.py): Rarible City + Angren ---
CITIES = []
for poi_id, fname, pad in [("city", "city_osm.json", 7.0), ("gasworks", "angren_osm.json", 24.0), ("cuenca", "cuenca_osm.json", 30.0)]:
    osm = json.load(open(os.path.join(ROOT, "out", fname)))
    c = d3(PD[poi_id][2], PD[poi_id][3])
    CITIES.append(dict(poi=poi_id, d=c, osm=osm, R=osm["radius"], pad=pad, rects=[],
                       gates=[dict(g, d=offset(c, *g["p"]), used=0) for g in osm["gates"]]))
CBY = {c["poi"]: c for c in CITIES}

for r in G["ROADS"]:
    a, b = PD[r["a"]], PD[r["b"]]
    ends = [x for x in (r["a"], r["b"]) if x in CBY]
    if ends:
        cty = CBY[ends[0]]
        other_id = r["b"] if r["a"] == cty["poi"] else r["a"]
        other = PD[other_id]
        od = d3(other[2], other[3])
        tgt_ll = (other[2], other[3])
        tgt_pt = od
        if other_id in CBY:  # city to city: gate to gate
            oc = CBY[other_id]
            up_, e_, s_ = frame(oc["d"])
            want_o = math.atan2((cty["d"] - oc["d"]) @ s_, (cty["d"] - oc["d"]) @ e_)
            og = min(oc["gates"], key=lambda q: abs((q["ang"] - want_o + math.pi) % (2 * math.pi) - math.pi) - q["rank"] * 0.15 + q["used"] * 0.8)
            og["used"] += 1
            tgt_ll, tgt_pt = to_lonlat(og["d"]), og["d"]
        up_, e_, s_ = frame(cty["d"])
        want = math.atan2((od - cty["d"]) @ s_, (od - cty["d"]) @ e_)
        g = min(cty["gates"], key=lambda q: abs((q["ang"] - want + math.pi) % (2 * math.pi) - math.pi) - q["rank"] * 0.15 + q["used"] * 0.8)
        g["used"] += 1
        path = G["astar"](to_lonlat(g["d"]), tgt_ll)
        pts = [d3(lo, la) for lo, la in path]
        # leave the city circle(s) before joining the countryside road
        k0 = 0
        while k0 < len(pts) - 2 and math.acos(np.clip(pts[k0] @ cty["d"], -1, 1)) * R < cty["R"] + 25:
            k0 += 1
        k1 = len(pts) - 1
        if other_id in CBY:
            oc = CBY[other_id]
            while k1 > k0 + 1 and math.acos(np.clip(pts[k1] @ oc["d"], -1, 1)) * R < oc["R"] + 25:
                k1 -= 1
        pts = [g["d"]] + pts[k0:k1] + [tgt_pt]
    else:
        pts = [d3(lo, la) for lo, la in r["pts"]]
        pts = [d3(a[2], a[3])] + pts[1:-1] + [d3(b[2], b[3])]
    routes.append((pts, 11.0, "road"))

# city streets: drop exits nobody connects to, then dead ends (repeat) -> every street leads somewhere
for cty in CITIES:
    used_nodes = {g["node"] for g in cty["gates"] if g["used"]}
    roads_ = list(cty["osm"]["roads"])
    while True:
        cnt = {}
        for rd in roads_:
            for n in (rd["a"], rd["b"]):
                cnt[n] = cnt.get(n, 0) + 1
        def ok(rd):
            for n, ex in ((rd["a"], rd["exit"][0]), (rd["b"], rd["exit"][1])):
                if ex and n not in used_nodes:
                    return False
                if not ex and cnt[n] < 2:
                    return False
            return True
        nxt = [rd for rd in roads_ if ok(rd)]
        if len(nxt) == len(roads_):
            break
        roads_ = nxt
    cty["roads"] = roads_
    ends = {}
    for rd in roads_:
        ends.setdefault(rd["a"], 0)
        ends[rd["a"]] += 1
        ends.setdefault(rd["b"], 0)
        ends[rd["b"]] += 1
    for rd in roads_:
        routes.append(([offset(cty["d"], x, z) for x, z in rd["pts"]], float(rd["w"]), "street"))
    print(f"  {cty['poi']}: {len(roads_)} streets kept of {len(cty['osm']['roads'])}, {len(used_nodes)} exits")
# streets first so roads snap to them
routes = [r for r in routes if r[2] == "street"] + [r for r in routes if r[2] == "road"]

for pts, w, kind in routes:
    if kind == "road":
        pts = chaikin3(rdp3(pts, 30.0), 5)
    sp = slerp_path(pts, 8.0)
    if len(sp) < (2 if kind == "street" else 3):
        continue
    hs = np.array([height(p) for p in sp])
    tgt = np.where(hs < 1.0, 7.5, hs)
    if kind == "street":
        cpad = min(CITIES, key=lambda c: math.acos(np.clip(sp[0] @ c["d"], -1, 1)))["pad"]
        ys = np.full(len(sp), cpad)  # each city sits on one flat pad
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
    if kind == "road":
        # a road that starts/ends at a city gate: the city mesh draws it up to R+60 along this very path,
        # the country ribbon takes over from R+45 (15 m overlap, no gap, no stub)
        i0, i1 = 0, len(sp) - 1
        for end in (0, -1):
            for cty in CITIES:
                if math.acos(np.clip(sp[end] @ cty["d"], -1, 1)) * R > cty["R"] + 5:
                    continue
                order = range(len(sp)) if end == 0 else range(len(sp) - 1, -1, -1)
                cut_ = next((k for k in order if math.acos(np.clip(sp[k] @ cty["d"], -1, 1)) * R > cty["R"] + 45), None)
                if cut_ is None:
                    continue
                stop = next((k for k in order if math.acos(np.clip(sp[k] @ cty["d"], -1, 1)) * R > cty["R"] + 62), cut_)
                ks = list(range(0, stop + 1)) if end == 0 else list(range(len(sp) - 1, stop - 1, -1))
                g_ = min(cty["gates"], key=lambda q: float(np.linalg.norm(q["d"] - sp[end])))
                g_["path"] = [[round(local_of(cty["d"], sp[k])[0], 2), round(local_of(cty["d"], sp[k])[2], 2)] for k in ks]
                if end == 0:
                    i0 = cut_
                else:
                    i1 = cut_
        if i1 - i0 >= 2 and (i0 > 0 or i1 < len(sp) - 1):
            sp, ys, hs = sp[i0:i1 + 1], ys[i0:i1 + 1], hs[i0:i1 + 1]
    gap = ys - hs
    br = (gap > 6.0) & ((hs < 0.8) | (gap > 14.0))
    br = ndimage.binary_closing(br, iterations=2)
    br = ndimage.binary_dilation(br, iterations=1) & (gap > 2.5)
    # split where this road runs on top of an earlier one
    pieces = [list(range(len(sp)))]
    joins = {}
    if laid and kind == "road":
        LA = np.array(laid)
        dd2, ii2 = cKDTree(LA[:, :3] * R).query(np.array(sp) * R)
        over = dd2 < 20.0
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
            P_ = [[*map(lambda v: round(float(v), 6), sp[i]), round(float(ys[i]), 2)] for i in pc]
            B_ = [int(br[i]) for i in pc]
            if laid and kind == "road":
                # where this piece meets an earlier road, run it onto that road's centre line
                for end, i_ in ((0, pc[0]), (-1, pc[-1])):
                    if dd2[i_] < 20.0:
                        q = LA[ii2[i_]]
                        jp = [*map(lambda v: round(float(v), 6), q[:3]), round(float(q[3]), 2)]
                        if end == 0:
                            P_.insert(0, jp); B_.insert(0, 0)
                        else:
                            P_.append(jp); B_.append(0)
            ROADS3.append(dict(w=w, kind=kind, pts=P_, bridge=B_))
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
JUNCTIONS = []
for cty in CITIES:
    endpts = np.array([p for rd in cty["roads"] for p in (rd["pts"][0], rd["pts"][-1])])
    for j in cty["osm"]["junctions"]:
        near = np.sum(np.hypot(endpts[:, 0] - j["c"][0], endpts[:, 1] - j["c"][1]) < 22)
        if near < 2:
            continue
        JUNCTIONS.append(dict(c=[round(float(v), 6) for v in offset(cty["d"], *j["c"])],
                              poly=[[round(float(v), 6) for v in offset(cty["d"], x, z)] for x, z in j["poly"]], y=cty["pad"]))
print(f"  {len(ROADS3)} roads, {len(BRIDGES)} bridges, {len(JUNCTIONS)} city junctions")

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
                      floors=b["floors"], gable=b.get("gable", False), pad=b.get("pad"), fh=b.get("fh"), dr=b.get("dr"),
                      gcol=b.get("gcol"), pitch=b.get("pitch", 0),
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


import sys
sys.path.insert(0, ROOT)
from citystreets import Streets, rect, to_json, polys
from shapely.geometry import Point
from shapely.geometry.polygon import orient
from shapely.ops import nearest_points
G["NO_DECOR"] = True  # balconies, awnings and parapet trims are modelled in Blender now

TINTS = dict(
    plaster=["#efe3c8", "#f2efe8", "#ecd9a0", "#e8b9a0", "#cfe3d2", "#c9d9e6", "#d9b77a", "#e6cfc0", "#f0e6d0"],
    panel=["#d8d6d0", "#e0d6c2", "#c8cfd2", "#dcd2c4", "#e4e1da", "#cdd6cf"],
    brick=["#b5654a", "#9a5a44", "#c27a55", "#d6b98a", "#a8705a"],
    glass=["#5c7f9e", "#5e8a84", "#3d4a57", "#7a6650", "#6c8fb0", "#4f6e7a"],
    modern=["#d9d4c9", "#ece9e2", "#cfc6b6", "#e2dccf"],
    shop=["#efe3c8", "#f2efe8", "#e8b9a0", "#d9b77a", "#cfe3d2", "#ecd9a0", "#e0c8b0"],
    house=["#f2efe8", "#efe3c8", "#e8b9a0", "#cfe3d2", "#c9d9e6", "#ecd9a0", "#d8c6e0"],
    warehouse=["#9aa3a6", "#7f8f86", "#a8574a", "#8c96a6", "#b0a58e"],
    villa=["#f2efe8", "#efe3c8", "#f0e0c8"], rustic=["#8a6a4a", "#7a5a3a", "#9a7a5a"],
    military=["#7d8264", "#6f7458"], station=["#e8e8e4", "#c9d0d4"],
)
STYLE_OF = dict(house="house", cottage="house", townhouse="house", farmhouse="house", villa="villa", shop="shop", apartment="plaster",
                office="modern", warehouse="warehouse", barn="rustic", hut="rustic", shack="rustic", temple="rustic", barracks="military",
                hangar="warehouse", watch="military", station="station", tower="glass", hotel="glass", church="villa", lighthouse="villa",
                observatory="station")


def yaw_to_part(cd, d, a):
    """a yaw measured in the city's tangent plane, re-expressed in the building's own frame"""
    _, ec, sc = frame(cd)
    t = math.cos(a) * ec + math.sin(a) * sc
    ub, eb, sb = frame(d)
    t = t - (t @ ub) * ub
    return math.atan2(float(t @ sb), float(t @ eb))


def style_part(part, style):
    part["style"] = style
    part["tint"] = rng.choice(TINTS.get(style, TINTS["plaster"]))
    part["seed"] = rng.randrange(1 << 30)


def choose(cty, x, z):
    r = math.hypot(x, z) / cty["R"]
    u = rng.random()
    if cty["poi"] == "cuenca":  # Cuenca: colonial courtyard houses with tile roofs, churches, a few modern blocks
        if u < 0.5: return "townhouse", rng.choice([2, 2, 3]), "house"
        if u < 0.72: return "shop", rng.choice([2, 2, 3]), "shop"
        if u < 0.9: return "apartment", rng.choice([3, 4, 5]), rng.choice(["plaster", "plaster", "brick"])
        return "office", rng.randint(4, 8), rng.choice(["modern", "glass"])
    if cty["poi"] == "gasworks":  # Angren: a Soviet mining town
        if u < 0.5: return "apartment", rng.choice([4, 5, 5, 5, 9]), "panel"
        if u < 0.72: return "shop", rng.choice([1, 2, 2]), "shop"
        if u < 0.84: return "warehouse", 1, "warehouse"
        return "townhouse", rng.choice([2, 3]), "house"
    if r < 0.4:
        if u < 0.22: return "tower", rng.randint(10, 22), rng.choice(["glass", "glass", "modern"])
        if u < 0.45: return "office", rng.randint(5, 9), rng.choice(["modern", "glass", "brick"])
        if u < 0.78: return "apartment", rng.randint(5, 9), rng.choice(["panel", "brick", "plaster", "modern"])
        return "shop", rng.choice([2, 3]), "shop"
    if r < 0.75:
        if u < 0.55: return "apartment", rng.randint(4, 9), rng.choice(["panel", "panel", "brick", "plaster"])
        if u < 0.7: return "office", rng.randint(4, 7), rng.choice(["modern", "plaster", "brick"])
        return "shop", rng.choice([1, 2, 2, 3]), "shop"
    if u < 0.4: return "apartment", rng.randint(3, 5), rng.choice(["plaster", "brick", "panel"])
    if u < 0.7: return "townhouse", rng.choice([2, 3, 3]), "house"
    return "shop", rng.choice([1, 2]), "shop"


SIZE = dict(tower=lambda: (rng.uniform(22, 32), rng.uniform(20, 28)), office=lambda: (rng.uniform(20, 36), rng.uniform(14, 20)),
            apartment=lambda: (rng.uniform(18, 46), rng.uniform(12, 15)), shop=lambda: (rng.uniform(9, 18), rng.uniform(10, 14)),
            townhouse=lambda: (rng.uniform(8, 10.5), rng.uniform(11, 13)), warehouse=lambda: (rng.uniform(22, 32), rng.uniform(16, 20)))


# CityBuilder 3D kits (blender_citybuilder.py): solid landmark buildings that replace some generated ones
_mp = os.path.join(PUB, "cb_manifest.json")
KITS = json.load(open(_mp)) if os.path.exists(_mp) else []


def kit_pick(cty, kind, fl, xz):
    if not KITS:
        return None
    r = math.hypot(*xz) / cty["R"]
    u = rng.random()
    names = None
    if cty["poi"] == "city":
        if kind == "tower" and u < 0.85:
            names = [m for m in KITS if m["pack"] == "metro" and m["h"] >= 58]
        elif kind == "office" and u < 0.55:
            names = [m for m in KITS if m["pack"] == "metro" and 25 <= m["h"] < 70]
        elif kind == "apartment" and r < 0.55 and u < 0.25:
            names = [m for m in KITS if m["pack"] == "metro" and 25 <= m["h"] < 46]
        elif kind == "shop" and r < 0.5 and u < 0.35:
            names = [m for m in KITS if m["pack"] == "metro" and m["h"] < 21]
        k = rng.uniform(1.0, 1.3)
    else:
        if cty["poi"] == "gasworks" and kind == "warehouse" and u < 0.9:
            names = [m for m in KITS if m["pack"] == "industrial" and m["w"] < 50 and m["d"] < 50 and "Cooling" not in m["name"]]
        k = rng.uniform(0.75, 0.95)
    if not names:
        return None
    m = rng.choice(names)
    rot = rng.random() < 0.5
    mw, md = (m["d"], m["w"]) if rot else (m["w"], m["d"])
    return dict(name=m["name"], file=m["file"], w=mw * k, d=md * k, H=m["h"] * k, rot=int(rot), k=k)


def build_city(cty):
    global CITY
    CITY = cty["d"]
    poi = cty["poi"]
    avoid = [rect(b["c"][0], b["c"][1], b["w"], b["d"], b["ang"]) for b in cty["osm"]["buildings"]]
    S = Streets(cty["roads"], cty["gates"], cty["R"], rng, avoid=avoid, cut_area={"city": 9000, "gasworks": 7000}.get(poi, 6000))
    cty["streets"] = S
    rects, grid = [], {}

    def cells(poly, pad=0.0):
        minx, minz, maxx, maxz = poly.bounds
        for gx in range(int((minx - pad) // 30), int((maxx + pad) // 30) + 1):
            for gz in range(int((minz - pad) // 30), int((maxz + pad) // 30) + 1):
                yield gx, gz

    def overlaps(poly, gap):
        pg = poly.buffer(gap, join_style="mitre")
        return any(pg.intersects(q) for c in cells(poly, gap) for q in grid.get(c, ()))

    def fits(poly, gap=1.4):
        return S.blocks_p.contains(poly) and not overlaps(poly, gap)

    def put(x, z, w, d, yaw, kind, floors, style):
        dd = offset(CITY, x, z)
        if kind == "tower":
            add_building("tower", dd, poi, w=w, d=d, floors=floors, tier=2, wall=C["glass"], fh=4.0, helipad=floors > 14, rot=0)
        else:
            add_building(kind, dd, poi, w=round(w, 2), d=round(d, 2), floors=floors, rot=0)
        PARTS[-1]["yaw"] = round(yaw_to_part(CITY, dd, yaw), 4)
        style_part(PARTS[-1], style)
        placed[-1] = (dd, math.hypot(w, d) / 2)
        poly = rect(x, z, w, d, yaw)
        rects.append(poly)
        for c in cells(poly):
            grid.setdefault(c, []).append(poly)

    def put_kit(x, z, w, d, yaw, kit):
        dd = offset(CITY, x, z)
        base = cty["pad"] + 0.1
        H = kit["H"] * 0.96
        PARTS.append(dict(kind="kit", poi=poi, d=[round(float(v), 6) for v in dd], base=round(base, 2), top=round(base + H, 2), w=round(w, 2), dd=round(d, 2),
                          floors=max(1, int(H / 3.6)), yaw=round(yaw_to_part(CITY, dd, yaw), 4),
                          kit=[kit["name"], kit["rot"], round(kit["k"], 4)], model=kit["file"],
                          boxes=[[0.0, round(base + H / 2, 2), 0.0, round(w, 2), round(H, 2), round(d, 2), C["concrete"]]], ramps=[]))
        placed.append((dd, math.hypot(w, d) / 2))
        poly = rect(x, z, w, d, yaw)
        rects.append(poly)
        for c in cells(poly):
            grid.setdefault(c, []).append(poly)

    # 1) real OpenStreetMap footprints: nudged off the (wider) game streets or shrunk to fit,
    #    and turned so the front door faces the nearest street
    nb = 0
    for bd_ in sorted(cty["osm"]["buildings"], key=lambda b: -b["w"] * b["d"]):
        cx, cz = bd_["c"]
        ok = None
        for sc in (1.0, 0.9, 0.8, 0.7):
            for r_ in (0.0, 2.0, 4.0, 6.5):
                for k in range(8 if r_ else 1):
                    a = k * math.pi / 4
                    x, z = cx + math.cos(a) * r_, cz + math.sin(a) * r_
                    poly = rect(x, z, bd_["w"] * sc, bd_["d"] * sc, bd_["ang"])
                    if fits(poly, 1.2):
                        ok = (x, z, bd_["w"] * sc, bd_["d"] * sc)
                        break
                if ok: break
            if ok: break
        if not ok:
            continue
        x, z, w, d = ok
        p_, q_ = nearest_points(Point(x, z), S.asphalt)
        v = np.array([q_.x - x, q_.y - z])
        best = max(range(4), key=lambda k: math.sin(bd_["ang"] + k * math.pi / 2) * v[0] - math.cos(bd_["ang"] + k * math.pi / 2) * v[1])
        yaw = bd_["ang"] + best * math.pi / 2
        if best % 2:
            w, d = d, w
        fl = int(bd_["floors"])
        if fl >= 9:
            kind, style = "tower", rng.choice(["glass", "glass", "modern"])
        elif bd_["kind"] == "office":
            kind, style = "office", rng.choice(["modern", "glass", "brick"]) if w * d < 1500 or fl > 3 else "modern"
        elif bd_["kind"] == "shop":
            kind, style = "shop", "shop"
        else:
            kind, style = "apartment", rng.choice(["panel", "brick", "plaster"] if poi == "city" else ["panel", "panel", "plaster"] if poi == "gasworks" else ["plaster", "plaster", "brick"])
            if poi == "cuenca" and fl <= 3:
                kind, style = "townhouse", "house"
        if w * d > 1400 and fl <= 4:
            style = "modern"
        put(x, z, w, d, yaw, kind, max(1, min(fl, 24)), style)
        nb += 1

    # 2) perimeter blocks: buildings shoulder to shoulder along every street, fronts to the sidewalk
    fill = 0
    cap = {"city": 720, "gasworks": 380}.get(poi, 650)
    for blk in sorted(polys(S.blocks), key=lambda p: -p.area):
        if blk.area < 140 or fill >= cap:
            continue
        ring = list(orient(blk.simplify(1.2), 1).exterior.coords)
        for p, q in zip(ring[:-1], ring[1:]):
            p, q = np.array(p), np.array(q)
            L = float(np.linalg.norm(q - p))
            if L < 9:
                continue
            t = (q - p) / L
            n = np.array([-t[1], t[0]])
            if not S.pave_p.contains(Point(*((p + q) / 2))):
                continue  # this edge is not on a street
            if not blk.contains(Point(*((p + q) / 2 + n * 1.0))):
                n = -n
            yaw = math.atan2(-n[0], n[1])
            s_ = 0.6
            while s_ < L - 7 and fill < cap:
                mid = p + t * (s_ + 5)
                kind, fl, style = choose(cty, *mid)
                kit = kit_pick(cty, kind, fl, mid)
                if kit and kit["w"] <= L - s_ - 0.4:
                    bw, bd = kit["w"], kit["d"]
                else:
                    kit = None
                    bw, bd = SIZE[kind]()
                    bw = min(bw, L - s_ - 0.4)
                if bw < 7.5 and not kit:
                    break
                c = p + t * (s_ + bw / 2) + n * (bd / 2 + 0.4)
                if fits(rect(c[0], c[1], bw, bd, yaw)):
                    if kit:
                        put_kit(c[0], c[1], bw, bd, yaw, kit)
                    else:
                        put(c[0], c[1], bw, bd, yaw, kind, fl, style)
                    fill += 1
                    s_ += bw + rng.uniform(1.5, 3.2)
                else:
                    s_ += 2.0
    # 3) Soviet "mikrorayon" slabs inside the big blocks, with roomy courtyards
    slabs = 0
    for blk in polys(S.blocks):
        if blk.area < 2600:
            continue
        mrr = list(blk.minimum_rotated_rectangle.exterior.coords)
        e0 = np.array(mrr[1]) - np.array(mrr[0])
        ax = math.atan2(e0[1], e0[0])
        minx, minz, maxx, maxz = blk.bounds
        for x in np.arange(minx + 8, maxx - 8, 18):
            for z in np.arange(minz + 8, maxz - 8, 18):
                yaw = ax + rng.choice([0, math.pi / 2, math.pi, -math.pi / 2])
                w, d = rng.uniform(30, 54), rng.uniform(12, 13.5)
                xx, zz = x + rng.uniform(-5, 5), z + rng.uniform(-5, 5)
                if fits(rect(xx, zz, w, d, yaw), 5.0):
                    if poi == "cuenca":
                        put(xx, zz, min(w, 24), d, yaw, "apartment", rng.choice([3, 4]), "plaster")
                    else:
                        put(xx, zz, w, d, yaw, "apartment", rng.choice([5, 5, 9, 9, 12] if poi == "city" else [4, 5, 5]), "panel")
                    slabs += 1
    cty["rects"] = rects
    print(f"  {poi}: {len(S.new_streets)} new streets, {len(S.junctions)} junctions")
    print(f"  {poi}: {sum(1 for q in PARTS if q.get('kit') and q['poi'] == poi)} CityBuilder kit buildings")
    print(f"  {poi}: {nb} real buildings + {fill} along the streets + {slabs} courtyard slabs")
    street_pts = [(offset(CITY, x, z), rd["w"]) for L, rd in S.lines for (x, z) in L.segmentize(10).coords]
    cty["seg_tree"] = cKDTree(np.array([q * R for q, _ in street_pts]))
    cty["street_pts"] = street_pts


for cty in CITIES:
    build_city(cty)


# landmarks
lh = add_building("lighthouse", offset(d3(PD["lighthouse"][2], PD["lighthouse"][3]), -60, -40), "lighthouse", w=10, d=10, floors=10, tier=3, wall=C["white"], fh=3.6, trim=C["lhred"], chest_p=1.0, rot=0)
obs_d = d3(PD["observatory"][2], PD["observatory"][3])
add_building("observatory", obs_d, "observatory", w=16, d=16, floors=3, tier=4, wall=C["white"], fh=4.0, trim=C["steel"], chest_p=1.0, rot=0)
add_building("hotel", offset(d3(PD["resort"][2], PD["resort"][3]), 20, 10), "resort", w=30, d=22, floors=14, tier=3, wall=C["glass2"], fh=4.0, helipad=True, trim=C["white"], chest_p=1.0)
add_building("church", offset(d3(PD["ridge"][2], PD["ridge"][3]), 30, -20), "ridge", w=14, d=24, floors=2, tier=2, wall=C["white"], fh=5.0, gable=C["slate"], chest_p=1.0)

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
# suburbs: houses, cottages and small shops in a ring around every city, facing the nearest road
nsub = 0
for cty in CITIES:
    want = {"city": 140, "gasworks": 90, "cuenca": 110}.get(cty["poi"], 80)
    got = 0
    for _ in range(want * 12):
        if got >= want:
            break
        ang, rr_ = rng.uniform(0, 2 * math.pi), cty["R"] + rng.uniform(8, 230)
        d = offset(cty["d"], math.cos(ang) * rr_, math.sin(ang) * rr_)
        k = rng.choice(["house", "house", "cottage", "townhouse", "shop", "farmhouse"])
        s_ = G["SPECS"][k]
        w_, dp = s_["w"](), s_["d"]()
        if free_spot(d, math.hypot(w_, dp) / 2, road_clear=2.0):
            add_building(k, d, "suburb", w=w_, d=dp)
            got += 1
    nsub += got
print(f"  {nsub} suburban houses")

# gas stations (Meshy model, tools/royale/blender_gas.py): along country roads, a paved forecourt off the shoulder
GAS = []
gas_side = 1
city_dirs = [(c["d"], c["R"]) for c in CITIES]
poi_dirs = [d3(p[2], p[3]) for p in G["POIS"]]
for r in ROADS3:
    if r["kind"] != "road" or len(r["pts"]) < 40:
        continue
    P_ = r["pts"]
    for k in range(25, len(P_) - 25, 70):
        a, b = np.array(P_[k - 2][:3]), np.array(P_[k + 2][:3])
        p0 = np.array(P_[k][:3])
        if any(r["bridge"][k - 3:k + 4]):
            continue
        if any(math.acos(np.clip(p0 @ cd, -1, 1)) * R < cr + 140 for cd, cr in city_dirs):
            continue
        if any(math.acos(np.clip(p0 @ pd, -1, 1)) * R < 130 for pd in poi_dirs):
            continue
        if any(math.acos(np.clip(p0 @ np.array(g_["d"]), -1, 1)) * R < 350 for g_ in GAS):
            continue
        up_, e_, s_ = frame(p0)
        t = b - a
        tx, tz = float(t @ e_), float(t @ s_)
        L = math.hypot(tx, tz) or 1
        tx, tz = tx / L, tz / L
        nx, nz = -tz * gas_side, tx * gas_side
        off = r["w"] / 2 + 2.2 + 12.0
        c = offset(p0, nx * off, nz * off)
        y = float(P_[k][3])
        hs_ = [height(offset(c, ox, oz)) for ox in (-16, 0, 16) for oz in (-12, 0, 12)]
        if min(hs_) < 1.0 or max(hs_) - min(hs_) > 9 or abs(np.mean(hs_) - y) > 6:
            continue
        if not all(np.linalg.norm(q - c) * R > rq + 22 for q, rq in placed):
            continue
        uc, ec, sc_ = frame(c)
        tw = tx * e_ + tz * s_
        tw = tw - (tw @ uc) * uc
        yaw = math.atan2(float(tw @ sc_), float(tw @ ec))
        base = round(y + 0.05, 2)
        # colliders follow tools/royale/blender_gas.py (Blender x, y -> game x, -z)
        boxes = [[0.0, base + 0.15, 0.0, 14.4, 0.3, 6.4, C["concrete"]], [0.0, base + 6.75, 0.0, 16.0, 1.5, 10.0, C["concrete"]]]
        for bx_, by_ in ((-5.4, -1.3), (0.4, 1.6), (5.4, 1.3)):
            boxes.append([bx_, base + 3.15, -by_, 1.0, 5.7, 1.0, C["concrete"]])
        for bx_, by_ in ((-2.7, -0.5), (2.9, 0.4)):
            boxes.append([bx_, base + 1.58, -by_, 1.5, 2.56, 0.95, C["steel"]])
        PARTS.append(dict(kind="gas", poi="gas", d=[round(float(v), 6) for v in c], base=base, top=base + 9.4, w=34.0, dd=24.0, floors=1,
                          yaw=round(yaw, 4), model="kit_gas.glb", kit=["gas_station", 0, 1.0], gas=1, boxes=[[round(v, 3) if isinstance(v, float) else v for v in bx] for bx in boxes], ramps=[]))
        placed.append((c, 22.0))
        GAS.append(dict(d=[round(float(v), 6) for v in c], y=base))
        gas_side = -gas_side
print(f"  {len(GAS)} gas stations")
print(f"  {sum(1 for p in PARTS if p['kind'] not in ('bridge', 'quay'))} buildings, {len(PARTS)} parts")

# every building gets a Blender style (the city ones already have theirs)
for p_ in PARTS:
    if "base" in p_ and p_["kind"] not in ("bridge", "quay", "bunker", "kit", "gas") and "style" not in p_:
        style_part(p_, STYLE_OF.get(p_["kind"], "plaster"))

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
    if p["kind"] == "gas":
        hc[idx] = hc[idx] * (1 - kk) + (p["base"] - 0.06) * kk  # level forecourt you can drive onto
        continue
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
    if len(TREES) >= 40000:
        break
    d = fl[c]
    if any(np.arccos(np.clip(d @ c['d'], -1, 1)) * R < c['R'] - 4 for c in CITIES):
        continue
    h = hflat[c]
    dens = 0.45 + 0.7 * jungle[c] + (0.35 if h < 12 else 0) - (0.3 if h > 160 else 0)
    if rng.random() > dens:
        continue
    typ = 0 if h < 14 and rng.random() < 0.75 else (1 if rng.random() < 0.5 else 2)
    if h > 120 and rng.random() < 0.55:
        typ = 3
    jit = offset(d, rng.uniform(-2.5, 2.5), rng.uniform(-2.5, 2.5))
    TREES.append([*[round(float(v), 6) for v in jit], typ, round(rng.uniform(0.8, 1.35), 2)])
# the coastline: rocks, bushes and palms on beaches and low shores
coast = np.nonzero((hflat > 0.35) & (hflat < 5.0) & ~occ)[0]
rng_np.shuffle(coast)
nco = 0
for c in coast[:9000]:
    d = fl[c]
    if any(np.arccos(np.clip(d @ c_['d'], -1, 1)) * R < c_['R'] + 12 for c_ in CITIES):
        continue
    u_ = rng.random()
    typ, sc = (3, rng.uniform(0.6, 2.4)) if u_ < 0.45 else (2, rng.uniform(0.7, 1.3)) if u_ < 0.8 else (0, rng.uniform(0.8, 1.3))
    jit = offset(d, rng.uniform(-2.5, 2.5), rng.uniform(-2.5, 2.5))
    TREES.append([*[round(float(v), 6) for v in jit], typ, round(sc, 2)])
    nco += 1
# rocks on the steeper mountain slopes
steep = np.nonzero((hflat > 20) & (slope >= 0.8) & (slope < 2.2) & ~occ)[0]
rng_np.shuffle(steep)
for c in steep[:4000]:
    TREES.append([*[round(float(v), 6) for v in fl[c]], 3, round(rng.uniform(0.8, 2.6), 2)])
print(f"  {len(TREES)} trees and rocks ({nco} on the coast)")
for c in cand[::7][:3000]:
    d = fl[c]
    if any(np.arccos(np.clip(d @ c['d'], -1, 1)) * R < c['R'] + 12 for c in CITIES):
        continue
    TREES.append([*[round(float(v), 6) for v in d], 3, round(rng.uniform(0.7, 1.8), 2)])

# ----------------------------------------------------------------------------------------------
# city streets as geometry: markings, lamps, traffic lights and trees, written for blender_city.py
# ----------------------------------------------------------------------------------------------
print("city streets...")
CITYMESH = []
for cty in CITIES:
    S = cty["streets"]
    white, yellow, zebra = S.markings()
    lamps, lights, strees = S.props(cty["rects"])
    # courtyard trees: open ground inside the blocks, clear of buildings
    from shapely.prepared import prep as _prep
    from shapely.ops import unary_union as _uu
    occ_ = _prep(_uu([r_.buffer(3.0) for r_ in cty["rects"]]))
    blk = S.blocks.buffer(-2.0)
    bp_ = _prep(blk)
    minx, minz, maxx, maxz = blk.bounds
    ctrees = []
    for _ in range(int(blk.area / 160)):
        x, z = rng.uniform(minx, maxx), rng.uniform(minz, maxz)
        if bp_.contains(Point(x, z)) and not occ_.contains(Point(x, z)):
            ctrees.append([x, z])
    for x, z in strees + ctrees:
        dd = offset(cty["d"], x, z)
        TREES.append([*[round(float(v), 6) for v in dd], 4, round(rng.uniform(0.8, 1.15), 2)])
    out = dict(poi=cty["poi"], d=[float(v) for v in cty["d"]], pad=cty["pad"], R=cty["R"],
               asphalt=to_json(S.asphalt), blocks=to_json(S.blocks.buffer(0.3)), medians=to_json(S.medians), sidewalks=to_json(S.sidewalks),
               white=to_json(white, 3), yellow=to_json(yellow, 3), zebra=to_json(zebra, 3), lamps=lamps, lights=lights)
    json.dump(out, open(os.path.join(ROOT, "out", f"{cty['poi']}_streets.json"), "w"))
    CITYMESH.append(dict(poi=cty["poi"], d=[round(float(v), 6) for v in cty["d"]], pad=cty["pad"], R=round(cty["R"], 2),
                         streets=f"{cty['poi']}_streets.glb", lamps=lamps, lights=lights))
    print(f"  {cty['poi']}: {len(lamps)} lamps, {len(lights)} traffic lights, {len(strees)} street + {len(ctrees)} courtyard trees")
for r in ROADS3:
    if r["kind"] == "street":
        r["mesh"] = 1

# ----------------------------------------------------------------------------------------------
# battle royale spawns: bosses, vehicles, the bunker tank, and the map image for the HUD
# ----------------------------------------------------------------------------------------------
print("match spawns...")


def surf(d):
    return [round(float(v), 6) for v in d], round(height(d) + 0.1, 2)


BOSSES = []
for bid, name, poi, hp, style, off in [("magma", "Magma Warden", "volcano", 2600, "magma", (25, 10)), ("rarebeard", "Captain Rarebeard", "cove", 2000, "pirate", (0, 30)),
                                        ("colossus", "Iron Colossus", "ashfall", 3200, "mech", (-30, 20))]:
    d = offset(d3(PD[poi][2], PD[poi][3]), *off)
    dd, y = surf(d)
    BOSSES.append(dict(id=bid, name=name, poi=poi, hp=hp, style=style, d=dd, y=y))


def road_yaw(d, a, b):
    """vehicle yaw (forward = -sin, -cos) in the frame of d for a heading from a to b"""
    up, e, so = frame(d)
    t = b - a
    x, z = float(t @ e), float(t @ so)
    return math.atan2(-x, -z)


VEHICLES = []
vrng = random.Random(77)
kinds = ["car"] * 61 + ["maserati"] * 56 + ["moto"] * 47 + ["jeep"] * 34 + ["sports"] * 23 + ["truck"] * 21
ptree = cKDTree(np.array([q * R for q, _ in placed]))
prad = np.array([r_ for _, r_ in placed])
for r in ROADS3:
    P_ = r["pts"]
    step = 24 if r["kind"] == "street" else 13
    for k in range(vrng.randrange(step), len(P_) - 1, step):
        if r["bridge"][k] or vrng.random() < (0.55 if r["kind"] == "street" else 0.35):
            continue
        a, b = np.array(P_[k][:3]), np.array(P_[k + 1][:3])
        up_, e_, s_ = frame(a)
        t = b - a
        tx, tz = float(t @ e_), float(t @ s_)
        L = math.hypot(tx, tz) or 1
        side = r["w"] / 4 + 0.3
        d = offset(a, tz / L * side * -1, -tx / L * side * -1)  # right-hand side of the road
        dd_, ii = ptree.query(d * R)
        if dd_ < prad[ii] + 4:
            continue
        y = float(P_[k][3]) + 0.4
        VEHICLES.append(dict(type=vrng.choice(kinds), d=[round(float(v), 6) for v in d], y=round(y, 2), yaw=round(road_yaw(d, a, b), 3), locked=False))
for poi, typ, off, locked in [("resort", "heli", (40, -30), False), ("ashfall", "heli", (60, 40), False), ("ashfall", "apache", (-70, -40), True), ("ashfall", "tank", (40, -60), True)]:
    d = offset(d3(PD[poi][2], PD[poi][3]), *off)
    dd, y = surf(d)
    VEHICLES.append(dict(type=typ, d=dd, y=round(y + 0.3, 2), yaw=0.0, locked=locked))
# the tank inside the keycard bunker
bpart = next(i for i, p_ in enumerate(PARTS) if p_["kind"] == "bunker")
VEHICLES.append(dict(type="tank", part=bpart, p=[0.0, round(PARTS[bpart]["base"] + 0.4, 2), 4.0], yaw=0.0, locked=True))
print(f"  {len(BOSSES)} bosses, {len(VEHICLES)} vehicles")

# equirectangular map (lon -180..180 across, lat 90..-90 down) in the middle band of a square image
print("map image...")
# equirectangular, stretched to a square (x = longitude, y = latitude x 2): the HUD maps use the same projection
MS = 1536
lon = np.linspace(-180, 180, MS, endpoint=False) + 180 / MS
lat = np.linspace(90, -90, MS, endpoint=False) - 90 / MS
LO, LA = np.meshgrid(np.radians(lon), np.radians(lat))
MD = np.stack([np.cos(LA) * np.sin(LO), np.sin(LA), np.cos(LA) * np.cos(LO)], -1)
mh, _ = terrain_at(MD)
gy, gx = np.gradient(mh)
shade = np.clip(1.0 + (gx - gy * 0.5) * 0.05, 0.6, 1.4)
deep = np.clip(-mh / 30, 0, 1)[..., None]
water = np.array([0.20, 0.62, 0.78]) * (1 - deep) + np.array([0.05, 0.25, 0.55]) * deep
hn = np.clip(mh / 200, 0, 1)[..., None]
land = np.array([0.40, 0.64, 0.32]) * (1 - hn) + np.array([0.52, 0.48, 0.42]) * hn
land = np.where((mh > 190)[..., None], np.array([0.92, 0.93, 0.95]), land)
land = np.where((mh < 3.5)[..., None], np.array([0.88, 0.82, 0.62]), land)
col = np.where((mh > 0.2)[..., None], land * shade[..., None], water)
MP = 3072
img = Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).resize((MP, MP), Image.BICUBIC)
from PIL import ImageDraw as _ID
dr = _ID.Draw(img)


def ll_px(v):
    v = np.asarray(v) / np.linalg.norm(v)
    lo_, la_ = math.degrees(math.atan2(v[0], v[2])), math.degrees(math.asin(np.clip(v[1], -1, 1)))
    return ((lo_ + 180) / 360 * MP, (90 - la_) / 180 * MP)


# city blocks: a light pavement tone under each city
for cty in CITIES:
    cx_, cy_ = ll_px(cty["d"])
    rx = cty["R"] / (2 * math.pi * R * math.cos(math.asin(np.clip(cty["d"][1], -1, 1)))) * MP
    ry = cty["R"] / (math.pi * R) * MP
    dr.ellipse([cx_ - rx, cy_ - ry, cx_ + rx, cy_ + ry], fill=(178, 182, 170))
for kind_, wpx, colr in (("road", 5, (58, 58, 62)), ("street", 2, (70, 70, 74))):
    for r in ROADS3:
        if r["kind"] != kind_:
            continue
        pts = [ll_px(p[:3]) for p in r["pts"]]
        for a_, b_ in zip(pts[:-1], pts[1:]):
            if abs(a_[0] - b_[0]) < 500:
                dr.line([a_, b_], fill=colr, width=wpx)
for r in ROADS3:
    if r["kind"] == "road":
        pts = [ll_px(p[:3]) for p in r["pts"]]
        for a_, b_ in zip(pts[:-1], pts[1:]):
            if abs(a_[0] - b_[0]) < 500:
                dr.line([a_, b_], fill=(210, 176, 70), width=1)
# every building as its real footprint
for p_ in PARTS:
    if "w" not in p_ or p_["kind"] in ("bridge", "quay"):
        continue
    d_ = np.array(p_["d"])
    up_, e_, s_ = frame(d_)
    yw = p_.get("yaw", 0.0)
    ex, ez = math.cos(yw) * e_ + math.sin(yw) * s_, -math.sin(yw) * e_ + math.cos(yw) * s_
    cs = []
    for sx_, sz_ in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        q = d_ * R + ex * sx_ * p_["w"] / 2 + ez * sz_ * p_["dd"] / 2
        cs.append(ll_px(q))
    if max(c_[0] for c_ in cs) - min(c_[0] for c_ in cs) > 200:
        continue
    fill = (230, 70, 50) if p_["kind"] == "gas" else (244, 240, 232)
    dr.polygon(cs, fill=fill, outline=(150, 146, 140) if p_["kind"] != "gas" else (255, 210, 0))
img.save(os.path.join(PUB, "planet_map.jpg"), quality=84)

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
world = dict(version=3, build=int(__import__('time').time()), R=R, N=N, hmin=HMIN, hmax=HMAX, faces=FACES, palette=[dict(c=c, k=k) for c, k in PALETTE], pois=pois,
             roads=ROADS3, bridges=BRIDGES, junctions=JUNCTIONS, citymesh=CITYMESH, parts=PARTS, loot=LOOT, trees=TREES, bosses=BOSSES, vehicles=VEHICLES, gas=GAS,
             lava=dict(d=[round(float(v), 6) for v in d3(58, 52)], y=round(G['RIM'] - 44, 2), r=70))
with open(os.path.join(PUB, "planet.json"), "w") as f:
    json.dump(world, f, separators=(",", ":"))
print(json.dumps(dict(parts=len(PARTS), roads=len(ROADS3), bridges=len(BRIDGES), trees=len(TREES), loot=len(LOOT),
                      mb=round(os.path.getsize(os.path.join(PUB, "planet.json")) / 1e6, 2),
                      png_mb=round(os.path.getsize(os.path.join(PUB, "heights.png")) / 1e6, 2))))
