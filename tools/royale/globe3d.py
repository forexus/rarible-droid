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
for poi_id, fname, pad in [("city", "city_osm.json", 7.0), ("gasworks", "angren_osm.json", 24.0)]:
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
    gap = ys - hs
    br = (gap > 6.0) & ((hs < 0.8) | (gap > 14.0))
    br = ndimage.binary_closing(br, iterations=2)
    br = ndimage.binary_dilation(br, iterations=1) & (gap > 2.5)
    # split where this road runs on top of an earlier one
    pieces = [list(range(len(sp)))]
    if laid and kind == "road":
        dd2, _ = cKDTree(np.array(laid)[:, :3] * R).query(np.array(sp) * R)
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


def build_city(cty):
    global CITY
    CITY = cty["d"]
    # Rarible City: every OpenStreetMap footprint becomes an enterable building, rotated like the real one
    street_pts = [(offset(CITY, x, z), w) for rd in cty["roads"] for (x, z), w in zip(rd["pts"], [rd["w"]] * len(rd["pts"]))]
    seg_tree = cKDTree(np.array([q * R for q, _ in street_pts]))
    OSM_KIND = {"church": "office", "temple": "temple"}


    CITY_RECTS = cty["rects"]  # (cx, cz, w, d, yaw) in the city's tangent plane


    def corners(cx, cz, w, d, yaw, grow=0.0):
        c, s_ = math.cos(yaw), math.sin(yaw)
        hw, hd = w / 2 + grow, d / 2 + grow
        return np.array([[cx + c * x - s_ * z, cz + s_ * x + c * z] for x, z in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))])


    def rects_overlap(A, B):
        """separating-axis test for two convex quads"""
        for P in (A, B):
            for k in range(4):
                e = P[(k + 1) % 4] - P[k]
                n = np.array([-e[1], e[0]])
                a, b = A @ n, B @ n
                if a.max() < b.min() or b.max() < a.min():
                    return False
        return True


    def city_clear(d, w, dp, yaw=0.0):
        """inside Rarible City: no overlap with streets or any other building (1.5 m gap)"""
        x, _, z = local_of(CITY, d)
        A = corners(x, z, w, dp, yaw, 1.5)
        # streets: every corner and the centre must stay off the carriageway
        for q in list(A) + [np.array([x, z])]:
            dd_, ii_ = seg_tree.query(offset(CITY, q[0], q[1]) * R)
            if dd_ < street_pts[ii_][1] / 2 + 1.0:
                return False
        for r_ in CITY_RECTS:
            if math.hypot(r_[0] - x, r_[1] - z) > (math.hypot(w, dp) + math.hypot(r_[2], r_[3])) / 2 + 3:
                continue
            if rects_overlap(A, corners(*r_)):
                return False
        return True


    def city_add(d, w, dp, yaw):
        x, _, z = local_of(CITY, d)
        CITY_RECTS.append((x, z, w, dp, yaw))


    nb = 0
    for bd_ in sorted(cty["osm"]["buildings"], key=lambda b: -b["w"] * b["d"]):
        d = offset(CITY, *bd_["c"])
        w, dp = float(bd_["w"]), float(bd_["d"])
        if not city_clear(d, w, dp, bd_["ang"]):
            continue
        city_add(d, w, dp, bd_["ang"])
        k = OSM_KIND.get(bd_["kind"], bd_["kind"])
        if k not in G["SPECS"]:
            k = "office"
        fl = int(bd_["floors"])
        if fl >= 9:
            add_building("tower", d, cty["poi"], w=w, d=dp, floors=fl, tier=2, wall=rng.choice([C["glass"], C["glass2"], C["glass3"]]), fh=4.0, helipad=fl > 14, rot=0)
        else:
            add_building(k, d, cty["poi"], w=w, d=dp, floors=fl, rot=0)
        PARTS[-1]["yaw"] = bd_["ang"]
        placed[-1] = (d, math.hypot(w, dp) / 2)
        nb += 1
    # fill empty city blocks with street-aligned buildings
    fill = 0
    for _ in range(3000):
        if fill >= (160 if cty['poi'] == 'city' else 90):
            break
        a_ = rng.random() * math.tau
        rr = (cty['R'] - 25) * math.sqrt(rng.random())
        x, z = math.cos(a_) * rr, math.sin(a_) * rr
        d = offset(CITY, x, z)
        k = rng.choice(["apartment", "apartment", "shop", "office", "townhouse"])
        sp_ = G["SPECS"][k]
        w, dp = sp_["w"](), sp_["d"]()
        dd_, ii_ = seg_tree.query(d * R)
        if dd_ > 70:
            continue  # leave the big parks open
        # face the nearest street: yaw from the street's local direction
        q = street_pts[ii_][0]
        _, j2 = seg_tree.query(q * R, k=2)
        q2 = street_pts[j2[1]][0]
        tx, _, tz = local_of(d, q2)
        ux, _, uz = local_of(d, q)
        yaw = math.atan2(tz - uz, tx - ux)
        # express the yaw in the building's own frame (city frame and building frame differ slightly)
        if not city_clear(d, w, dp, yaw):
            continue
        city_add(d, w, dp, yaw)
        add_building(k, d, cty["poi"], w=w, d=dp, rot=0)
        PARTS[-1]["yaw"] = round(yaw, 4)
        placed[-1] = (d, math.hypot(w, dp) / 2)
        fill += 1
    print(f"  {cty['poi']}: {nb} real buildings + {fill} fillers")
    cty['seg_tree'], cty['street_pts'] = seg_tree, street_pts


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
    if any(np.arccos(np.clip(d @ c['d'], -1, 1)) * R < c['R'] + 10 and c['seg_tree'].query(d * R)[0] < 30 for c in CITIES):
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
    if any(np.arccos(np.clip(d @ c['d'], -1, 1)) * R < c['R'] + 10 and c['seg_tree'].query(d * R)[0] < 30 for c in CITIES):
        continue
    TREES.append([*[round(float(v), 6) for v in d], 3, round(rng.uniform(0.7, 1.8), 2)])

# ----------------------------------------------------------------------------------------------
# city road surfaces: each city's streets are painted into one texture (seamless junctions, twin
# carriageways merged into avenues, curbs, sidewalks and centre lines) and draped over its flat pad
# ----------------------------------------------------------------------------------------------
print("city road decals...")
from PIL import ImageDraw
from skimage.morphology import skeletonize, disk
from scipy.ndimage import binary_dilation as _bd
bdil = lambda m, fp: _bd(m, structure=fp)
DECALS = []
for cty in CITIES:
    half = cty["R"] + 45
    px = 0.33
    n = int(2 * half / px)
    im = Image.new("L", (n, n), 0)
    dr = ImageDraw.Draw(im)
    tp = lambda x, z: ((x + half) / px, (z + half) / px)
    for rd in cty["roads"]:
        pts = [tp(x, z) for x, z in rd["pts"]]
        wpx = max(2, int(round(rd["w"] / px)))
        dr.line(pts, fill=255, width=wpx, joint="curve")
        for q in (pts[0], pts[-1]):
            dr.ellipse([q[0] - wpx / 2, q[1] - wpx / 2, q[0] + wpx / 2, q[1] + wpx / 2], fill=255)
    for j in cty["osm"]["junctions"]:
        dr.polygon([tp(x, z) for x, z in j["poly"]], fill=255)
    # outside roads entering the city: paint their first 60 m so they join the street surface
    for g in cty["gates"]:
        if g["used"]:
            x, z = g["p"]
            L = math.hypot(x, z) or 1
            a = tp(x, z)
            b_ = tp(x / L * (cty["R"] + 40), z / L * (cty["R"] + 40))
            dr.line([a, b_], fill=255, width=int(11 / px))
    mask = np.array(im) > 127
    mask = ndimage.binary_closing(mask, structure=disk(int(3.2 / px)))  # merge medians of twin carriageways
    mask = ndimage.gaussian_filter(mask.astype(np.float32), sigma=2.2 / px) > 0.5  # smooth the raster staircase and carriageway jogs
    din_ = ndimage.distance_transform_edt(mask) * px
    dout_ = ndimage.distance_transform_edt(~mask) * px
    sk = skeletonize(mask)
    nb_ = ndimage.convolve(sk.astype(np.uint8), np.ones((3, 3), np.uint8), mode="constant") * sk
    branch = bdil(nb_ > 3, disk(int(11 / px)))
    rgba = np.zeros((n, n, 4), np.uint8)
    noise = (np.random.RandomState(3).rand(n, n) * 14 - 7)
    base = np.stack([56 + noise, 58 + noise, 63 + noise], -1)
    rgba[..., :3] = np.clip(base, 0, 255)
    rgba[..., 3] = np.where(mask, 255, 0)
    edge = mask & (din_ > 0.45) & (din_ < 0.85)
    rgba[edge, :3] = (226, 224, 214)
    wide = bdil(sk & (din_ >= 5.0) & ~branch, disk(1))
    rgba[wide, :3] = (238, 196, 38)
    # dashed white lane lines on the widest avenues
    lane = sk & (din_ >= 7.5) & ~branch
    side = mask & (np.abs(din_ - np.clip(ndimage.maximum_filter(din_ * sk, size=int(16 / px)) / 2, 3, 99)) < 0.2) & ~branch
    yy, xx = np.mgrid[0:n, 0:n]
    dash = ((xx + yy) // int(4 / px)) % 2 == 0
    walk = (~mask) & (dout_ < 2.6)
    rgba[walk, :3] = np.clip(np.stack([168 + noise[walk], 166 + noise[walk], 158 + noise[walk]], -1), 0, 255)
    rgba[walk, 3] = 255
    curb = (~mask) & (dout_ < 0.35)
    rgba[curb, :3] = (120, 118, 112)
    # soft outer edge instead of a pixel staircase
    rgba[..., 3] = np.clip((2.9 - np.where(mask, -1.0, dout_)) / 0.5, 0, 1) * 255
    # save as a grid of 1024 px tiles (sharper sampling and lighter on GPU memory than one huge image)
    T_ = 4
    tile = int(math.ceil(n / T_))
    files = []
    for ti in range(T_):
        for tj in range(T_):
            sub = rgba[ti * tile:(ti + 1) * tile, tj * tile:(tj + 1) * tile]
            pad_ = np.zeros((tile, tile, 4), np.uint8)
            pad_[: sub.shape[0], : sub.shape[1]] = sub
            fn = f"{cty['poi']}_roads_{ti}{tj}.webp"
            Image.fromarray(pad_, "RGBA").save(os.path.join(PUB, fn), quality=90, method=6)
            files.append(fn)
    fname = files[0]
    DECALS.append(dict(poi=cty["poi"], d=[round(float(v), 6) for v in cty["d"]], half=round(half, 2), y=cty["pad"], file=fname,
                       tiles=T_, tilem=round(tile * px, 3), files=files))
    print(f"  {fname}: {n}x{n} px")
for r in ROADS3:
    if r["kind"] == "street":
        r["decal"] = 1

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
             roads=ROADS3, bridges=BRIDGES, junctions=JUNCTIONS, decals=DECALS, parts=PARTS, loot=LOOT, trees=TREES,
             lava=dict(d=[round(float(v), 6) for v in d3(58, 52)], y=413.8 - 44, r=70))
with open(os.path.join(PUB, "planet.json"), "w") as f:
    json.dump(world, f, separators=(",", ":"))
print(json.dumps(dict(parts=len(PARTS), roads=len(ROADS3), bridges=len(BRIDGES), trees=len(TREES), loot=len(LOOT),
                      mb=round(os.path.getsize(os.path.join(PUB, "planet.json")) / 1e6, 2),
                      png_mb=round(os.path.getsize(os.path.join(PUB, "heights.png")) / 1e6, 2))))
