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
CITY = d3(PD["citycenter"][2], PD["citycenter"][3])


def to_lonlat(v):
    return (math.degrees(math.atan2(v[0], v[2])), math.degrees(math.asin(np.clip(v[1], -1, 1))))


# --- real street plans from OpenStreetMap (tools/royale/osm_city.py): Rarible City + Angren ---
CITIES = []
for poi_id, fname, pad in [(p[0], p[0] + "_osm.json", G["DISTRICTS"][p[0]]["pad"]) for p in POIS]:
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

SW = 3.0          # sidewalk width, the same band the cities have
TH = 16.0         # a new road closer than this to an earlier one merges into it
LINES = []        # every emitted road piece: dict(w, cls, sp, ys, hs, br)
BR_RUNS = []      # bridge spans for the mesher: dict(w, pts=[(dir, y, ground)])


def logmap(c, p):
    """inverse of offset(): metres east / south of c at which p lies (exponential map chart)"""
    up, e, s = frame(c)
    ca = float(np.clip(p @ up, -1, 1))
    t = p - ca * up
    L = np.linalg.norm(t)
    if L < 1e-12:
        return 0.0, 0.0
    a = math.acos(ca) * R / L
    return float(t @ e) * a, float(t @ s) * a


def lay(pts, w, kind, smooth=True):
    """lay one route: smooth it, give it a height profile, cut away the parts that run along an earlier
    road and join the remaining pieces onto that road's centre line"""
    if smooth:
        pts = chaikin3(rdp3(pts, 30.0), 5)
    sp = slerp_path(pts, 8.0)
    if len(sp) < (2 if kind == "street" else 3):
        return []
    hs = np.array([height(p) for p in sp])
    tgt = np.where(hs < 1.0, 7.5, hs)
    if kind == "street":
        cpad = min(CITIES, key=lambda c: math.acos(np.clip(sp[0] @ c["d"], -1, 1)))["pad"]
        ys = np.full(len(sp), cpad)  # each city sits on one flat pad
    else:
        k_ = min(31, max(3, (len(sp) // 2) * 2 - 1))
        cl = ndimage.grey_closing(tgt, size=k_, mode="nearest")
        n_ = min(11, max(1, (len(sp) // 2) * 2 - 1))
        ys = np.convolve(np.pad(cl, n_ // 2, mode="edge"), np.ones(n_) / n_, mode="valid")
        ys = np.maximum(ys, np.where(hs < 1.0, 7.0, 0.8))
        # arriving at a city: level with its pad before the city's own streets take over
        for cty in CITIES:
            dc = np.array([math.acos(np.clip(p @ cty["d"], -1, 1)) * R for p in sp]) - cty["R"]
            kc = np.clip(1 - (dc - 58) / 60, 0, 1)
            ys = ys * (1 - kc) + cty["pad"] * kc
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
    if kind == "street":
        br[:] = False
    # split where this road runs on top of an earlier one
    pieces = [list(range(len(sp)))]
    if laid and kind != "street":
        LA = np.array(laid)
        dd2, ii2 = cKDTree(LA[:, :3] * R).query(np.array(sp) * R)
        over = dd2 < TH
        pieces, cur = [], []
        for i in range(len(sp)):
            if not over[i]:
                cur.append(i)
            elif cur:
                pieces.append(cur)
                cur = []
        if cur:
            pieces.append(cur)
    out = []
    for pc in pieces:
        if len(pc) < (2 if kind == "street" else 3):
            continue
        P_ = [[*map(lambda v: round(float(v), 6), sp[i]), round(float(ys[i]), 2)] for i in pc]
        B_ = [int(br[i]) for i in pc]
        H_ = [float(hs[i]) for i in pc]
        if laid and kind != "street":
            # where this piece stops short of an earlier road, run it onto that road's centre line
            for end, i_ in ((0, pc[0]), (-1, pc[-1])):
                nb_ = i_ - 1 if end == 0 else i_ + 1
                if 0 <= nb_ < len(sp) and dd2[nb_] < TH:
                    q = LA[ii2[nb_]]
                    jp = [*map(lambda v: round(float(v), 6), q[:3]), round(float(q[3]), 2)]
                    if end == 0:
                        P_.insert(0, jp); B_.insert(0, 0); H_.insert(0, float(q[3]))
                    else:
                        P_.append(jp); B_.append(0); H_.append(float(q[3]))
        rd = dict(w=w, kind="street" if kind == "street" else "road", cls=kind, pts=P_, bridge=B_, _hs=H_)
        ROADS3.append(rd)
        out.append(rd)
        laid.extend((*p[:3], p[3]) for p in P_)
        if kind != "street":
            LINES.append(rd)
    return out


def bridge_parts(P_, B_, H_, w):
    """bridge runs -> collision (a deck ramp + parapets per 8 m segment, in a frame turned along the road)
    and a span for the mesher, which builds the real deck, parapets and piers"""
    W = w + 2 * SW + 1.0
    i = 0
    n = len(P_)
    while i < n - 1:
        if not (B_[i] or B_[i + 1]):
            i += 1
            continue
        j = i
        while j < n - 1 and (B_[j] or B_[j + 1]):
            j += 1
        seg = list(range(max(0, i - 1), min(n, j + 2)))
        deck = []
        for a_, b_ in zip(seg[:-1], seg[1:]):
            pa, pb = np.array(P_[a_][:3]), np.array(P_[b_][:3])
            ya, yb = P_[a_][3], P_[b_][3]
            mid = pa + pb
            mid /= np.linalg.norm(mid)
            up_, e_, s_ = frame(mid)
            t = pb - pa
            yaw = math.atan2(float(t @ s_), float(t @ e_))
            L = float(np.linalg.norm(t)) * R
            boxes = []
            for sgn in (-1, 1):
                boxes.append([0.0, round((ya + yb) / 2 + 0.6, 2), round(sgn * (W / 2 - 0.2), 2), round(L + 0.4, 2), round(1.2 + abs(yb - ya), 2), 0.4, C["concrete"]])
            PARTS.append(dict(kind="bridge", hidden=1, d=[round(float(v), 6) for v in mid], yaw=round(yaw, 4), boxes=boxes,
                              ramps=[[round(-L / 2, 2), round(ya - 0.05, 2), 0.0, round(L / 2, 2), round(yb - 0.05, 2), 0.0, round(W, 2), C["bridge"]]]))
            deck.append([*P_[a_][:3], P_[a_][3]])
        deck.append([*P_[seg[-1]][:3], P_[seg[-1]][3]])
        BRIDGES.append(dict(w=W, pts=deck))
        BR_RUNS.append(dict(w=w, pts=[(np.array(P_[k][:3]), P_[k][3], H_[k]) for k in seg]))
        i = j + 1


for pts, w, kind in routes:
    lay(pts, w, kind, smooth=(kind == "road"))
NMAIN = len(LINES)

# ----------------------------------------------------------------------------------------------
# side streets: every town and suburb gets streets off the main road, joined by back lanes into blocks;
# the open country gets the odd lane. Buildings line all of them further down.
# ----------------------------------------------------------------------------------------------
TOWN_R = {}
TOWN_D = {}
KEEP = []


def zone_of(p):
    """the whole planet is built up: the corridors between the districts are lined with houses like a suburb"""
    return "town"


def road_tree():
    LA = np.array(laid)
    return cKDTree(LA[:, :3] * R)


def street_ok(sp, tree, free_from=3, free_to=0, clear=26.0):
    """a candidate street: dry, not too steep, clear of other roads (except near its ends), cities and landmarks"""
    hs = [height(p) for p in sp]
    if min(hs) < 2.6:
        return False
    for a, b in zip(hs[:-1], hs[1:]):
        if abs(b - a) > 8.0 * 0.17:
            return False
    for i, p in enumerate(sp):
        for c in CITIES:
            if math.acos(np.clip(p @ c["d"], -1, 1)) * R < c["R"] + 64:
                return False
        for kd, kr in KEEP:
            if np.linalg.norm(p - kd) * R < kr + 10:
                return False
        if free_from <= i < len(sp) - free_to:
            if tree.query(p * R)[0] < clear:
                return False
    return True


def grow(p0, heading, length, curve, tree):
    """walk from p0 along heading (unit tangent), 8 m steps, turning a little; stops at water, steep ground or a road
    (which it then joins). Returns the sample list or None."""
    sp = [p0]
    hd = heading / np.linalg.norm(heading)
    turn = srng.uniform(-curve, curve)
    n = int(length / 8)
    for i in range(n):
        p = sp[-1]
        hd = hd - (hd @ p) * p
        hd /= np.linalg.norm(hd)
        side = np.cross(p, hd)
        hd = hd * math.cos(turn) + side * math.sin(turn)
        q = p + hd * (8.0 / R)
        q /= np.linalg.norm(q)
        if i >= 3:
            dq, iq = tree.query(q * R)
            if dq < 26:
                # run into another road: join it if we have gone far enough
                if len(sp) >= 6:
                    LA = np.array(laid)
                    sp.append(LA[iq, :3] / np.linalg.norm(LA[iq, :3]))
                    return sp if street_ok(sp, tree, 4, 4) else None
                break
        if height(q) < 2.6 or abs(height(q) - height(p)) > 8.0 * 0.17:
            break
        sp.append(q)
    if len(sp) < 6:
        return None
    return sp if street_ok(sp, tree, 4, 0) else None


srng = random.Random(909)
SIDE = []   # (line dict, zone)
for rd in list(LINES[:NMAIN]):
    P_ = rd["pts"]
    if len(P_) < 12:
        continue
    k = srng.randrange(5, 10)
    sgn = 1
    prev_end = {1: None, -1: None}
    while k < len(P_) - 5:
        p = np.array(P_[k][:3])
        z = zone_of(p)
        if any(rd["bridge"][k - 2:k + 3]) or (z == "country" and srng.random() < 0.5):
            k += 9 if z == "town" else 30
            prev_end = {1: None, -1: None}
            continue
        t = np.array(P_[k + 1][:3]) - np.array(P_[k - 1][:3])
        nrm = np.cross(p, t) * sgn
        tree = road_tree()
        length = srng.uniform(88, 150) if z == "town" else srng.uniform(56, 96)
        sp = grow(p, nrm, length, 0.035 if z == "town" else 0.06, tree)
        if sp:
            got = lay(sp, 8.0, "side", smooth=False)
            if got:
                SIDE.append((got[0], z))
                end = sp[-1]
                # a back lane to the previous street on this side: closes a block
                pe = prev_end[sgn]
                if z == "town" and pe is not None and 40 < np.linalg.norm(pe - end) * R < 130:
                    lane = slerp_path([pe, end], 8.0)
                    if street_ok(lane, road_tree(), 3, 3, clear=20.0):
                        g2 = lay(lane, 8.0, "side", smooth=False)
                        if g2:
                            SIDE.append((g2[0], z))
                prev_end[sgn] = end
            else:
                prev_end[sgn] = None
        else:
            prev_end[sgn] = None
        sgn = -sgn
        k += srng.randrange(4, 6) if z == "town" else srng.randrange(34, 56)
# second generation: cross streets off the far end of town streets (they join whatever road they reach -> blocks)
for rd, z in list(SIDE):
    if z != "town" or len(rd["pts"]) < 9:
        continue
    P_ = rd["pts"]
    for k in (len(P_) - 1, len(P_) // 2):
        p = np.array(P_[k][:3])
        t = np.array(P_[k][:3]) - np.array(P_[k - 1][:3])
        for sgn in (1, -1):
            if srng.random() < 0.25:
                continue
            sp = grow(p, np.cross(p, t) * sgn, srng.uniform(60, 120), 0.03, road_tree())
            if sp:
                got = lay(sp, 8.0, "side", smooth=False)
                if got:
                    SIDE.append((got[0], z))
print(f"  {len(SIDE)} side streets and lanes")
# ----------------------------------------------------------------------------------------------
# one consistent height field: two stretches of road that lie close together on the map (hairpins,
# junctions, parallel lanes) may only differ in height by what the gap between them allows. Without
# this a switchback on a slope has two road levels fighting over the same strip of ground.
# ----------------------------------------------------------------------------------------------
_idx, _X, _h, _fix = [], [], [], []
for li, rd in enumerate(ROADS3):
    for k, p in enumerate(rd["pts"]):
        _idx.append((li, k))
        _X.append(np.array(p[:3]) * R)
        _h.append(p[3])
        fixed = rd["kind"] == "street" or bool(rd["bridge"][k]) or any(math.acos(np.clip(np.array(p[:3]) @ c["d"], -1, 1)) * R < c["R"] + 58 for c in CITIES)
        _fix.append(fixed)
_X, _h, _fix = np.array(_X), np.array(_h, float), np.array(_fix)
# only stretches whose carriageways and sidewalks would touch: different roads, or the same road coming back on itself
_pairs = cKDTree(_X).query_pairs(25.0, output_type="ndarray")
_li = np.array([i for i, _ in _idx])
_ki = np.array([k for _, k in _idx])
_keep = (_li[_pairs[:, 0]] != _li[_pairs[:, 1]]) | (np.abs(_ki[_pairs[:, 0]] - _ki[_pairs[:, 1]]) > 8)
_pairs = _pairs[_keep]
_d = np.linalg.norm(_X[_pairs[:, 0]] - _X[_pairs[:, 1]], axis=1)
_h0 = _h.copy()
_start = np.cumsum([0] + [len(rd["pts"]) for rd in ROADS3])
_lim = 0.06 * _d + 0.25
for it in range(600):
    dh = _h[_pairs[:, 0]] - _h[_pairs[:, 1]]
    ex = np.sign(dh) * np.maximum(np.abs(dh) - _lim, 0)
    bad = int((np.abs(ex) > 0.3).sum())
    if it % 100 == 0:
        print(f"    height pass {it}: worst clash {np.abs(ex).max():.2f} m, {bad} pairs")
    if bad == 0:
        break
    acc = np.zeros(len(_h))
    cnt = np.zeros(len(_h))
    m = ex != 0
    fa, fb = _fix[_pairs[m, 0]], _fix[_pairs[m, 1]]
    wa = np.where(fa, 0.0, np.where(fb, 1.0, 0.5))
    wb = np.where(fb, 0.0, np.where(fa, 1.0, 0.5))
    np.add.at(acc, _pairs[m, 0], -ex[m] * wa)
    np.add.at(acc, _pairs[m, 1], ex[m] * wb)
    np.add.at(cnt, _pairs[m, 0], 1)
    np.add.at(cnt, _pairs[m, 1], 1)
    _h += np.where(cnt > 0, acc / np.maximum(cnt, 1), 0)
    # spread each correction along the road so no step is left behind
    sm = _h.copy()
    sm[1:-1] = _h[1:-1] * 0.5 + (_h[:-2] + _h[2:]) * 0.25
    ends = np.zeros(len(_h), bool)
    ends[_start[:-1]] = True
    ends[_start[1:] - 1] = True
    moved = np.abs(_h - _h0) > 0.02
    near_moved = ndimage.binary_dilation(moved, iterations=6)
    _h = np.where(_fix | ends | ~near_moved, _h, sm)
dh = np.abs(_h[_pairs[:, 0]] - _h[_pairs[:, 1]]) - _lim
print(f"    left: worst clash {dh.max():.2f} m, {int((dh > 0.3).sum())} pairs of {len(_pairs)}")
print(f"  road heights reconciled: moved up to {np.abs(_h - _h0).max():.1f} m, {int((np.abs(_h - _h0) > 1).sum())} of {len(_h)} samples by more than 1 m")
for (li, k), hv in zip(_idx, _h):
    ROADS3[li]["pts"][k][3] = round(float(hv), 2)
for rd in LINES:
    bridge_parts(rd["pts"], rd["bridge"], rd.pop("_hs"), rd["w"])
for rd in ROADS3:
    rd.pop("_hs", None)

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
# a bridge parapet must not run across a road that joins or crosses the bridge
_dl, _dw = [], []
for rd in LINES:
    P_ = np.array([q[:3] for q in rd["pts"]])
    for a_, b_ in zip(P_[:-1], P_[1:]):
        for k_ in range(4):
            _dl.append((a_ + (b_ - a_) * k_ / 4) * R)
            _dw.append(rd["w"])
_dlt, _dw = cKDTree(np.array(_dl)), np.array(_dw)
_cut = 0
for part in PARTS:
    if part["kind"] != "bridge":
        continue
    d_ = np.array(part["d"])
    _, e_, s_ = frame(d_)
    yw = part.get("yaw", 0.0)
    ex_, ez_ = math.cos(yw) * e_ + math.sin(yw) * s_, -math.sin(yw) * e_ + math.cos(yw) * s_
    keep = []
    for bx in part["boxes"]:
        hit = False
        for t_ in np.linspace(-bx[3] / 2, bx[3] / 2, max(2, int(bx[3] / 1.5))):
            w_ = d_ * R + ex_ * (bx[0] + t_) + ez_ * bx[2]
            w_ = w_ / np.linalg.norm(w_) * R
            for i_ in _dlt.query_ball_point(w_, 14.0):
                if np.linalg.norm(_dl[i_] - w_) < _dw[i_] / 2 + SW + 0.1:
                    hit = True
                    break
            if hit:
                break
        if hit:
            _cut += 1
        else:
            keep.append(bx)
    part["boxes"] = keep
print(f"  {_cut} parapet pieces removed where roads meet a bridge")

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
# road height at a texel: a distance-weighted blend of the centre-line samples around it (the same rule the road mesh uses)
yv = np.zeros(len(flat))
_oki = np.nonzero(ok)[0]
_dk, _ik = rtree.query(flat[_oki], k=24, distance_upper_bound=46)
_ik = np.minimum(_ik, len(dense) - 1)
_wk = np.where(np.isfinite(_dk), np.exp(-((np.where(np.isfinite(_dk), _dk, 0) - _dk[:, :1]) / 3.5) ** 2), 0)
yv[_oki] = (_wk * dense[_ik, 3]).sum(1) / _wk.sum(1)
core = ok & (dd < wid / 2 + SW + 9.0)
blend = ok & ~core & (dd < wid / 2 + SW + 30)
k = np.clip(1 - (dd - wid / 2 - SW - 9.0) / 21.0, 0, 1)
k = k * k * (3 - 2 * k)
hc = np.where(core, yv - 0.22, hc)
hc = np.where(blend, hc * (1 - k) + (yv - 0.22) * k, hc)
road_near = ok & (dd < wid / 2 + SW + 5)
HC = hc.reshape(6, M, M).astype(np.float32)
ROAD_CORE = (np.where(ok, dd, 1e9), wid, yv)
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
    if dd_ < r + road_clear + SW + 5:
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

# a clean greyscale city: every facade is a shade of concrete
_G = lambda *v: ["#%02x%02x%02x" % (x, x, x) for x in v]
TINTS = dict(
    plaster=_G(232, 222, 210, 198, 186), panel=_G(214, 204, 194, 184), brick=_G(150, 138, 126, 164), glass=_G(120, 104, 88, 136, 150),
    modern=_G(226, 214, 202, 190), shop=_G(224, 210, 196, 182), house=_G(234, 222, 208, 194), warehouse=_G(150, 136, 122, 164),
    villa=_G(240, 230, 220), rustic=_G(128, 112, 142), military=_G(118, 104), station=_G(226, 204),
)
STYLE_OF = dict(house="house", cottage="house", townhouse="house", farmhouse="house", villa="villa", shop="shop", apartment="plaster",
                office="modern", warehouse="warehouse", barn="rustic", hut="rustic", shack="rustic", temple="rustic", barracks="military",
                hangar="warehouse", watch="military", station="station", tower="glass", hotel="glass", church="villa", lighthouse="villa",
                observatory="station")


SIDEWALK_W = 3.0
# hand-made buildings with interiors: the model is used as it is, collision comes from its collision file
UBS = []
for _f in ("grand_plaza", "lumen_tower", "cinder_house"):
    _c = json.load(open(os.path.join(ROOT, "userbuildings", _f + ".collision.json")))
    _bx = []
    _gy = 0.0
    for fl_ in _c["floors"]:
        if fl_["x1"] - fl_["x0"] > 3 * _c["meta"]["width"]:
            _gy = fl_["y"]   # the ground plane around the building: its height is street level
            continue
        _bx.append([round((fl_["x0"] + fl_["x1"]) / 2, 2), round(fl_["y"] - 0.14, 2), round((fl_["z0"] + fl_["z1"]) / 2, 2),
                    round(fl_["x1"] - fl_["x0"], 2), 0.28, round(fl_["z1"] - fl_["z0"], 2)])
    for w_ in _c["walls"]:
        _bx.append([round((w_["x0"] + w_["x1"]) / 2, 2), round((w_["y0"] + w_["y1"]) / 2, 2), round((w_["z0"] + w_["z1"]) / 2, 2),
                    round(w_["x1"] - w_["x0"], 2), round(w_["y1"] - w_["y0"], 2), round(w_["z1"] - w_["z0"], 2)])
    _x0, _x1 = min(b_[0] - b_[3] / 2 for b_ in _bx), max(b_[0] + b_[3] / 2 for b_ in _bx)
    _z0, _z1 = min(b_[2] - b_[5] / 2 for b_ in _bx), max(b_[2] + b_[5] / 2 for b_ in _bx)
    _lo = [[sp_["x"], sp_["y"], sp_["z"], 3 if sp_["id"] == "roof" else 2] for sp_ in _c["spawns"] if sp_["id"] != "street"]
    UBS.append(dict(name=_c["meta"]["name"], file=f"ub_{_f}.glb", w=round(_x1 - _x0 + 0.8, 2), d=round(_z1 - _z0 + 0.8, 2), ox=(_x0 + _x1) / 2, oz=(_z0 + _z1) / 2,
                    H=_c["meta"]["height"], gy=_gy, floors=_c["meta"]["floors"], boxes=_bx, loot=_lo))
    print(f"  {_c['meta']['name']}: {len(_bx)} collision boxes, footprint {UBS[-1]['w']} x {UBS[-1]['d']} m, street level {_gy}")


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


# what stands where: per district, rings from the middle outward: (outer radius fraction, [(weight, kind, floors, styles)])
DSTYLE = dict(
    citycenter=[(0.6, [(45, "tower", (14, 30), ["glass", "glass", "modern"]), (30, "office", (8, 14), ["modern", "glass"]), (15, "apartment", (8, 12), ["modern", "panel"]), (10, "shop", (2, 3), ["shop"])]),
                (1.0, [(35, "office", (6, 10), ["modern", "glass", "brick"]), (40, "apartment", (6, 10), ["panel", "brick", "modern"]), (25, "shop", (2, 3), ["shop"])])],
    downtown=[(0.65, [(40, "tower", (12, 26), ["glass", "modern", "glass"]), (35, "office", (6, 12), ["modern", "brick", "glass"]), (20, "apartment", (6, 10), ["brick", "panel"]), (5, "shop", (2, 3), ["shop"])]),
              (1.0, [(40, "office", (5, 9), ["brick", "modern"]), (40, "apartment", (5, 9), ["brick", "panel"]), (20, "shop", (1, 3), ["shop"])])],
    party=[(1.0, [(55, "shop", (1, 3), ["shop"]), (30, "apartment", (4, 6), ["brick", "plaster"]), (15, "office", (4, 6), ["modern", "brick"])])],
    highclass=[(1.0, [(70, "villa", (2, 3), ["villa"]), (20, "house", (2, 2), ["house"]), (10, "shop", (1, 2), ["shop"])])],
    university=[(1.0, [(45, "office", (3, 5), ["brick"]), (35, "apartment", (4, 6), ["brick", "plaster"]), (10, "shop", (1, 2), ["shop"]), (10, "townhouse", (3, 3), ["house"])])],
    harbour=[(1.0, [(45, "warehouse", (1, 1), ["warehouse"]), (20, "office", (3, 5), ["brick"]), (20, "apartment", (4, 5), ["brick"]), (15, "shop", (1, 2), ["shop"])])],
    industrial=[(1.0, [(60, "warehouse", (1, 1), ["warehouse"]), (15, "hangar", (1, 1), ["warehouse"]), (15, "office", (2, 4), ["modern"]), (10, "shop", (1, 2), ["shop"])])],
    command=[(0.5, [(45, "office", (5, 9), ["modern"]), (20, "tower", (10, 16), ["glass", "modern"]), (25, "apartment", (4, 6), ["plaster"]), (10, "shop", (1, 2), ["shop"])]),
             (1.0, [(50, "office", (4, 7), ["modern", "plaster"]), (35, "apartment", (4, 6), ["plaster", "brick"]), (15, "shop", (1, 2), ["shop"])])],
    overlook=[(1.0, [(40, "townhouse", (3, 4), ["house"]), (35, "apartment", (4, 6), ["plaster"]), (25, "shop", (1, 2), ["shop"])])],
    military=[(1.0, [(45, "barracks", (2, 2), ["military"]), (20, "hangar", (1, 1), ["military"]), (15, "warehouse", (1, 1), ["military"]), (10, "watch", (4, 4), ["military"]), (10, "office", (2, 3), ["military"])])],
    airfield=[(1.0, [(45, "hangar", (1, 1), ["warehouse"]), (20, "warehouse", (1, 1), ["warehouse"]), (20, "office", (2, 3), ["modern"]), (15, "shop", (1, 2), ["shop"])])],
    powerplant=[(1.0, [(45, "warehouse", (1, 2), ["warehouse"]), (20, "office", (3, 5), ["modern"]), (20, "station", (2, 3), ["station"]), (15, "apartment", (4, 5), ["panel"])])],
    quarry=[(1.0, [(45, "apartment", (4, 5), ["panel"]), (25, "warehouse", (1, 1), ["warehouse"]), (15, "shop", (1, 2), ["shop"]), (15, "townhouse", (2, 3), ["house"])])],
    radio=[(1.0, [(40, "office", (3, 6), ["modern"]), (25, "station", (2, 3), ["station"]), (20, "apartment", (4, 5), ["plaster"]), (15, "shop", (1, 2), ["shop"])])],
    observatory=[(1.0, [(35, "townhouse", (2, 3), ["house"]), (25, "house", (2, 2), ["house"]), (20, "apartment", (3, 4), ["brick"]), (20, "shop", (1, 2), ["shop"])])],
    oldvillage=[(1.0, [(55, "townhouse", (2, 3), ["house"]), (25, "shop", (2, 3), ["shop"]), (20, "house", (2, 2), ["house"])])],
    fishing=[(1.0, [(45, "house", (1, 2), ["house"]), (20, "cottage", (1, 1), ["house"]), (20, "shop", (1, 2), ["shop"]), (15, "shack", (1, 2), ["rustic"])])],
    farm=[(1.0, [(25, "barn", (2, 2), ["rustic"]), (25, "farmhouse", (2, 2), ["house"]), (25, "warehouse", (1, 1), ["warehouse"]), (15, "cottage", (1, 1), ["house"]), (10, "shop", (1, 2), ["shop"])])],
    lighthouse=[(1.0, [(30, "cottage", (1, 1), ["house"]), (40, "house", (1, 2), ["house"]), (15, "townhouse", (2, 3), ["house"]), (15, "shop", (1, 2), ["shop"])])],
    resort=[(0.6, [(25, "tower", (10, 18), ["modern", "glass"]), (35, "apartment", (6, 10), ["plaster", "modern"]), (20, "villa", (2, 3), ["villa"]), (20, "shop", (1, 2), ["shop"])]),
            (1.0, [(50, "villa", (2, 3), ["villa"]), (30, "apartment", (4, 6), ["plaster"]), (20, "shop", (1, 2), ["shop"])])],
)
# how a real (OpenStreetMap) footprint is built in each district: low-rise quarters keep houses, works keep sheds
LOWRISE = {"highclass": "villa", "oldvillage": "townhouse", "fishing": "house", "lighthouse": "house", "farm": "farmhouse", "observatory": "townhouse", "overlook": "townhouse"}
SHEDS = {"industrial": "warehouse", "harbour": "warehouse", "airfield": "hangar", "military": "barracks", "powerplant": "warehouse", "farm": "barn", "quarry": "warehouse"}
MAXFL = {"citycenter": 34, "downtown": 30, "resort": 20, "command": 18}


def choose(cty, x, z):
    r = math.hypot(x, z) / cty["R"]
    rings = DSTYLE[cty["poi"]]
    table = next((t for rm, t in rings if r <= rm), rings[-1][1])
    u = rng.random() * sum(w for w, *_ in table)
    for w, kind, fl, styles in table:
        u -= w
        if u <= 0:
            return kind, rng.randint(*fl), rng.choice(styles)
    w, kind, fl, styles = table[-1]
    return kind, rng.randint(*fl), rng.choice(styles)


SIZE = dict(tower=lambda: (rng.uniform(22, 32), rng.uniform(20, 28)), office=lambda: (rng.uniform(20, 36), rng.uniform(14, 20)),
            apartment=lambda: (rng.uniform(18, 46), rng.uniform(12, 15)), shop=lambda: (rng.uniform(9, 18), rng.uniform(10, 14)),
            townhouse=lambda: (rng.uniform(8, 10.5), rng.uniform(11, 13)), warehouse=lambda: (rng.uniform(22, 32), rng.uniform(16, 20)),
            villa=lambda: (rng.uniform(14, 19), rng.uniform(10, 13)), house=lambda: (rng.uniform(9, 12), rng.uniform(8, 10)), cottage=lambda: (rng.uniform(8, 9), 8.0),
            barracks=lambda: (rng.uniform(18, 24), 10.0), hangar=lambda: (rng.uniform(26, 32), rng.uniform(20, 24)), watch=lambda: (8.0, 8.0),
            station=lambda: (rng.uniform(14, 16), 12.0), barn=lambda: (rng.uniform(16, 18), rng.uniform(12, 14)), farmhouse=lambda: (rng.uniform(12, 13), rng.uniform(9, 10)),
            shack=lambda: (9.0, 8.0))


# CityBuilder 3D kits (blender_citybuilder.py): solid landmark buildings that replace some generated ones
_mp = os.path.join(PUB, "cb_manifest.json")
KITS = json.load(open(_mp)) if os.path.exists(_mp) else []
# only the packs that convert cleanly: the Warzone, Soviet and Hong Kong models are several hundred thousand
# triangles each, and automatic simplification leaves them torn and spiky
KITS = [m for m in KITS if m["pack"] in ("metro", "industrial") and m["w"] < 120 and m["d"] < 120 and m.get("tris", 0) <= 60000]
print(f"  kits: {len(KITS)} usable ({', '.join(sorted({m['pack'] for m in KITS}))})")


def kit_pick(cty, kind, fl, xz):
    return None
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
        elif kind in ("shop", "apartment", "office", "townhouse") and r < 0.75 and u < 0.62:
            # Hong Kong blocks: small ones as shops, the tall ones as apartments
            names = [m for m in KITS if m["pack"].startswith("hk") and (m["h"] < 22 if kind in ("shop", "townhouse") else m["h"] >= 16)]
        k = rng.uniform(1.0, 1.3) if not (names and names[0]["pack"].startswith("hk")) else rng.uniform(1.0, 1.12)
    else:
        k = rng.uniform(0.75, 0.95)
        if cty["poi"] == "gasworks" and kind == "warehouse" and u < 0.9:
            names = [m for m in KITS if m["pack"] == "industrial" and m["w"] < 50 and m["d"] < 50 and "Cooling" not in m["name"]]
        elif cty["poi"] == "gasworks" and kind in ("apartment", "office", "shop", "townhouse") and u < 0.5:
            # Angren is a Soviet mining town
            names = [m for m in KITS if m["pack"].startswith("soviet") and (m["h"] < 14 if kind in ("shop", "townhouse") else m["h"] >= 9)]
            k = rng.uniform(0.95, 1.08)
    if not names:
        return None
    m = rng.choice(names)
    rot = rng.random() < 0.5
    mw, md = (m["d"], m["w"]) if rot else (m["w"], m["d"])
    return dict(name=m["name"], file=m["file"], w=mw * k, d=md * k, H=m["h"] * k, rot=int(rot), k=k)


APT = dict(citycenter=["modern", "panel", "brick"], downtown=["brick", "panel", "modern"], quarry=["panel", "panel", "plaster"], harbour=["brick"], university=["brick", "plaster"],
           party=["brick", "plaster"], command=["plaster", "modern"], resort=["plaster", "modern"])
OSM_CAP = dict(citycenter=170, downtown=150, party=130, overlook=120, oldvillage=130, command=130, highclass=120)
FILL_CAP = dict(citycenter=90, downtown=90, industrial=80, military=90, airfield=80, powerplant=80, radio=80, observatory=80, quarry=80, highclass=40)
CLUBS = ["CLUB INFERNO", "STRIP CLUB", "VELVET ROOM", "BAR 24", "CLUB NEON", "GENTLEMEN'S CLUB", "THE BASEMENT", "DISCO PALACE", "STRIP CLUB", "COCKTAILS", "CLUB PARADISE", "KARAOKE",
         "NIGHT OWL", "LIVE SHOW", "CLUB ECLIPSE", "CABARET", "THE VAULT", "BAR ROUGE", "CASINO", "TABLE DANCE"]
# (kind, width, depth, floors, custom building arguments or None, style, roof sign)
LANDMARKS = dict(
    lighthouse=[("lighthouse", 10, 10, 10, dict(tier=3, wall=C["white"], fh=3.6, trim=C["lhred"], chest_p=1.0), "station", None)],
    observatory=[("observatory", 16, 16, 3, dict(tier=4, wall=C["white"], fh=4.0, trim=C["steel"], chest_p=1.0), "station", "OBSERVATORY")],
    resort=[("hotel", 30, 22, 18, dict(tier=3, wall=C["glass2"], fh=4.0, helipad=True, trim=C["white"], chest_p=1.0), "modern", "GRAND HOTEL"),
            ("hotel", 28, 20, 14, dict(tier=3, wall=C["glass2"], fh=4.0, helipad=True, trim=C["white"], chest_p=1.0), "modern", "BEACH HOTEL")],
    airfield=[("control", 10, 10, 7, dict(tier=3, wall=C["white"], fh=3.6, trim=C["steel"], chest_p=1.0), "station", "TOWER"),
              ("hangar", 32, 24, 1, None, "warehouse", "HANGAR 1"), ("hangar", 32, 24, 1, None, "warehouse", "HANGAR 2"), ("hangar", 30, 22, 1, None, "warehouse", "HANGAR 3")],
    radio=[("radio", 12, 12, 12, dict(tier=3, wall=C["white"], fh=3.4, trim=C["steel"], chest_p=1.0), "station", "RADIO"),
           ("office", 30, 18, 5, None, "modern", "STUDIOS")],
    command=[("bunker", 40, 36, 1, None, "", None), ("ministry", 40, 26, 6, dict(tier=4, wall=C["concrete"], fh=4.2, chest_p=1.0), "modern", "COMMAND CENTER")],
    powerplant=[("factory", 44, 28, 2, dict(tier=3, wall=C["brick"], fh=7.0, trim=C["roof"], chest_p=1.0), "warehouse", "TURBINE HALL"),
                ("factory", 40, 26, 2, dict(tier=3, wall=C["brick"], fh=7.0, trim=C["roof"], chest_p=1.0), "warehouse", "BOILER HOUSE")],
    oldvillage=[("church", 14, 24, 2, dict(tier=2, wall=C["white"], fh=5.0, gable=C["slate"], chest_p=1.0), "plaster", None)],
    party=[("shop", 24, 18, 2, None, "shop", "NIGHTCLUB"), ("shop", 22, 16, 2, None, "shop", "STRIP CLUB"), ("shop", 20, 16, 2, None, "shop", "CLUB VOLT"), ("shop", 20, 15, 2, None, "shop", "STRIP CLUB")],
    military=[("barracks", 24, 10, 2, None, "military", "HQ"), ("hangar", 32, 24, 1, None, "military", "MOTOR POOL"), ("hangar", 32, 24, 1, None, "military", "ARMOURY")],
    university=[("office", 34, 20, 4, None, "brick", "LIBRARY"), ("office", 30, 18, 4, None, "brick", "SCIENCE HALL")],
    harbour=[("warehouse", 32, 20, 1, None, "warehouse", "PIER 1"), ("warehouse", 32, 20, 1, None, "warehouse", "CUSTOMS")],
    industrial=[("factory", 40, 26, 2, dict(tier=2, wall=C["brick"], fh=6.0, trim=C["roof"], chest_p=1.0), "warehouse", "STEELWORKS")],
    quarry=[("factory", 36, 24, 2, dict(tier=2, wall=C["brick"], fh=6.0, trim=C["roof"], chest_p=1.0), "warehouse", "STONE WORKS")],
    farm=[("barn", 18, 14, 2, None, "rustic", None), ("barn", 18, 14, 2, None, "rustic", None)],
    citycenter=[("tower", 30, 26, 34, None, "glass", "PRIMAL TOWER"), ("tower", 28, 24, 30, None, "glass", None)],
    downtown=[("tower", 30, 26, 30, None, "glass", "ONE DOWNTOWN"), ("tower", 28, 24, 26, None, "modern", None)],
    overlook=[("watch", 8, 8, 5, None, "station", "LOOKOUT")],
)


def bunker_at(bd, yaw, poi):
    """the keycard bunker (doors are boxes in the part; the game opens them with a keycard)"""
    bg = height(bd)
    bx = []

    def bb(x0, y0, z0, x1, y1, z1, c):
        bx.append([round((x0 + x1) / 2, 2), round(bg + (y0 + y1) / 2, 2), round((z0 + z1) / 2, 2), round(abs(x1 - x0), 2), round(abs(y1 - y0), 2), round(abs(z1 - z0), 2), c])
        return len(bx) - 1
    bb(-18, -2, -16, 18, 0, 16, C["concrete"]); bb(-18, 0, 15, 18, 9, 16, C["steel"]); bb(-18, 0, -16, -17, 9, 15, C["steel"]); bb(17, 0, -16, 18, 9, 15, C["steel"])
    bb(-18, 0, -16, -5, 9, -15, C["steel"]); bb(5, 0, -16, 18, 9, -15, C["steel"]); bb(-5, 7, -16, 5, 9, -15, C["steel"])
    door = bb(-5, 0, -16.2, 5, 7, -15.2, C["hazard"]); bb(-18, 9, -16, 18, 10, 16, C["concrete"]); bb(-20, 10, -18, 20, 14, 18, C["concrete"])
    PARTS.append(dict(kind="bunker", poi=poi, d=[round(float(v), 6) for v in bd], base=bg, door=door, yaw=round(yaw + math.pi, 4), boxes=bx, ramps=[]))
    placed.append((bd, 26))
    LOOT.extend([dict(part=len(PARTS) - 1, p=[-12, bg + 0.05, 10], tier=4, kind=1), dict(part=len(PARTS) - 1, p=[12, bg + 0.05, 10], tier=4, kind=1)])


def build_city(cty):
    global CITY
    CITY = cty["d"]
    poi = cty["poi"]
    avoid = [rect(b["c"][0], b["c"][1], b["w"], b["d"], b["ang"]) for b in cty["osm"]["buildings"]]
    # country roads that reach this city, in its chart
    country = []
    for rd in LINES:
        run = []
        for p in rd["pts"]:
            pv = np.array(p[:3])
            if math.acos(np.clip(pv @ CITY, -1, 1)) * R < cty["R"] + 110:
                run.append(logmap(CITY, pv))
            else:
                if len(run) >= 2:
                    country.append((run, rd["w"]))
                run = []
        if len(run) >= 2:
            country.append((run, rd["w"]))
    S = Streets(cty["roads"], cty["gates"], cty["R"], rng, avoid=avoid, cut_area={"city": 9000, "gasworks": 7000}.get(poi, 6000), country=country)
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

    def put(x, z, w, d, yaw, kind, floors, style, custom=None, label=None):
        dd = offset(CITY, x, z)
        if custom is not None:
            add_building(kind, dd, poi, w=round(w, 2), d=round(d, 2), floors=floors, rot=0, **dict(custom))
        elif kind == "tower":
            add_building("tower", dd, poi, w=w, d=d, floors=floors, tier=2, wall=C["glass"], fh=4.0, helipad=floors > 14, rot=0)
        else:
            add_building(kind, dd, poi, w=round(w, 2), d=round(d, 2), floors=floors, rot=0)
        PARTS[-1]["yaw"] = round(yaw_to_part(CITY, dd, yaw), 4)
        style_part(PARTS[-1], style)
        if label:
            PARTS[-1]["label"] = label
        placed[-1] = (dd, math.hypot(w, d) / 2)
        poly = rect(x, z, w, d, yaw)
        rects.append(poly)
        for c in cells(poly):
            grid.setdefault(c, []).append(poly)

    def plot(w, d, r0=0.05, r1=0.7, gap=2.0, tries=5000):
        """a free plot of w x d fronting a street: centre and yaw (front to the street), or None"""
        for _ in range(tries):
            a_, r_ = rng.uniform(0, math.tau), cty["R"] * rng.uniform(r0, r1)
            x0, z0 = math.cos(a_) * r_, math.sin(a_) * r_
            p_, q_ = nearest_points(Point(x0, z0), S.asphalt)
            v = np.array([x0 - q_.x, z0 - q_.y])
            L_ = float(np.linalg.norm(v))
            if L_ < 1.0:
                continue
            n = v / L_
            cx, cz = q_.x + n[0] * (SIDEWALK_W + 1.2 + d / 2), q_.y + n[1] * (SIDEWALK_W + 1.2 + d / 2)
            yaw = math.atan2(-n[0], n[1])
            if fits(rect(cx, cz, w, d, yaw), gap):
                return cx, cz, yaw
        return None

    # 0a) the landmarks every district is known for, on the best plots
    for kind_, w_, d_, fl_, custom_, style_, label_ in LANDMARKS.get(poi, []):
        sp = plot(w_, d_) or plot(w_ * 0.8, d_ * 0.8, 0.05, 0.92, 1.4)
        if not sp:
            print(f"  {poi}: no plot for {kind_}")
            continue
        if kind_ == "bunker":
            bunker_at(offset(CITY, sp[0], sp[1]), yaw_to_part(CITY, offset(CITY, sp[0], sp[1]), sp[2]), poi)
            poly = rect(sp[0], sp[1], w_, d_, sp[2])
            rects.append(poly)
            for c in cells(poly):
                grid.setdefault(c, []).append(poly)
            continue
        put(sp[0], sp[1], w_, d_, sp[2], kind_, fl_, style_, custom=custom_, label=label_)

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

    # 0) the hand-made buildings (tools/royale/userbuildings): full interiors, placed first on the best plots
    for ub in (UBS if poi == "citycenter" else []):
        for _ in range(6000):
            a_, r_ = rng.uniform(0, math.tau), cty["R"] * rng.uniform(0.08, 0.62)
            x0, z0 = math.cos(a_) * r_, math.sin(a_) * r_
            p_, q_ = nearest_points(Point(x0, z0), S.asphalt)
            v = np.array([x0 - q_.x, z0 - q_.y])
            L_ = float(np.linalg.norm(v))
            if L_ < 1.0:
                continue
            n = v / L_                                  # from the street into the block
            cx, cz = q_.x + n[0] * (SIDEWALK_W + 1.6 + ub["d"] / 2), q_.y + n[1] * (SIDEWALK_W + 1.6 + ub["d"] / 2)
            yaw = math.atan2(-n[0], n[1])
            poly = rect(cx, cz, ub["w"], ub["d"], yaw)
            if not fits(poly, 2.5):
                continue
            # the model's origin is not the middle of its footprint
            yu = yaw + math.pi
            ox_ = cx - (math.cos(yu) * ub["ox"] - math.sin(yu) * ub["oz"])
            oz_ = cz - (math.sin(yu) * ub["ox"] + math.cos(yu) * ub["oz"])
            dd = offset(CITY, ox_, oz_)
            base = round(cty["pad"] + 0.03 - ub["gy"], 2)
            PARTS.append(dict(kind="ubld", name=ub["name"], poi=poi, d=[round(float(v_), 6) for v_ in dd], base=base, top=round(base + ub["H"], 2), w=ub["w"], dd=ub["d"],
                              floors=ub["floors"], yaw=round(yaw_to_part(CITY, dd, yaw + math.pi), 4), kit=["*", 0, 1.0], model=ub["file"],
                              boxes=[[b_[0], round(base + b_[1], 2), b_[2], b_[3], b_[4], b_[5], C["concrete"]] for b_ in ub["boxes"]], ramps=[]))
            for sx_, sy_, sz_, tier_ in ub["loot"]:
                LOOT.append(dict(part=len(PARTS) - 1, p=[sx_, round(base + sy_ + 0.05, 2), sz_], tier=tier_, kind=1 if tier_ >= 3 else 0))
            placed.append((dd, math.hypot(ub["w"], ub["d"]) / 2))
            rects.append(poly)
            for c_ in cells(poly):
                grid.setdefault(c_, []).append(poly)
            print(f"  {poi}: {ub['name']} placed")
            break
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
        rr_ = math.hypot(x, z) / cty["R"]
        if poi in MAXFL and rr_ < 0.62 and w * d >= 330 and fl < 9 and rng.random() < 0.55:
            fl = rng.randint(11, MAXFL[poi])            # skyline districts: the big central plots are towers
        fl = min(fl, MAXFL.get(poi, 12))
        if poi in SHEDS and fl <= 2 and w * d > 260:
            kind = SHEDS[poi]
            style = "military" if poi == "military" else "rustic" if kind == "barn" else "warehouse"
            fl = 2 if kind in ("barracks", "barn") else 1
        elif poi in LOWRISE and fl <= 3 and w * d < 460:
            kind = LOWRISE[poi]
            style = STYLE_OF.get(kind, "house")
            fl = max(1, min(fl, 3)) if kind != "farmhouse" else 2
        elif fl >= 9:
            kind, style = "tower", rng.choice(["glass", "glass", "modern"])
        elif bd_["kind"] == "office":
            kind, style = "office", rng.choice(["modern", "glass", "brick"]) if w * d < 1500 or fl > 3 else "modern"
        elif bd_["kind"] == "shop":
            kind, style = "shop", "shop"
        else:
            kind, style = "apartment", rng.choice(APT.get(poi, ["plaster", "brick", "panel"]))
        if w * d > 1400 and fl <= 4 and kind in ("apartment", "office"):
            style = "modern"
        if nb >= OSM_CAP.get(poi, 120):
            break
        put(x, z, w, d, yaw, kind, max(1, fl), style, label=CLUBS.pop() if poi == "party" and kind == "shop" and CLUBS and rng.random() < 0.3 else None)
        nb += 1

    # 2) perimeter blocks: buildings shoulder to shoulder along every street, fronts to the sidewalk
    fill = 0
    cap = FILL_CAP.get(poi, 70)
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
                        put(c[0], c[1], bw, bd, yaw, kind, fl, style, label=CLUBS.pop() if poi == "party" and kind == "shop" and CLUBS and rng.random() < 0.4 else None)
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
                if slabs >= 12:
                    continue
                if poi in ("citycenter", "downtown", "quarry", "command", "party", "university", "harbour", "resort"):
                    if fits(rect(xx, zz, w, d, yaw), 5.0):
                        put(xx, zz, w, d, yaw, "apartment", rng.choice([5, 5, 9, 9, 12] if poi in ("citycenter", "downtown") else [4, 5, 5]), "panel")
                        slabs += 1
                else:
                    kind, fl, style = choose(cty, xx, zz)
                    w, d = SIZE[kind]()
                    if fits(rect(xx, zz, w, d, yaw), 3.0):
                        put(xx, zz, w, d, yaw, kind, fl, style)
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


# landmarks and the keycard bunker are placed with their districts (LANDMARKS)
# buildings line the streets: fronts to the sidewalk along every side street and lane, and along the main
# road where it runs through a town or suburb
TOWN_KINDS = {}
SUBURB_KINDS = ["house", "house", "cottage", "townhouse", "shop", "house", "apartment"]
COUNTRY_KINDS = ["house", "cottage", "farmhouse", "shack", "barn"]
ROADW = {}
WARZONE = [m for m in KITS if m["pack"] == "warzone"]


def kinds_at(p):
    for k_, d_ in TOWN_D.items():
        if math.acos(np.clip(p @ d_, -1, 1)) * R < TOWN_R[k_] + 40:
            return k_, TOWN_KINDS[k_]
    for c_ in CITIES:
        if math.acos(np.clip(p @ c_["d"], -1, 1)) * R - c_["R"] < 340:
            return "suburb", SUBURB_KINDS
    return "roadside", COUNTRY_KINDS


def front_ok(c, w_, dp, ex, ez, setback):
    """the footprint (centre c, width along ex, depth along ez) is clear of roads, water, slopes and other buildings"""
    rr = math.hypot(w_, dp) / 2
    for q, rq in placed:
        if np.linalg.norm(q - c) * R < rr * 0.82 + rq * 0.82 + 1.2:
            return False
    for kd, kr in KEEP:
        if np.linalg.norm(c - kd) * R < kr + rr:
            return False
    hs = []
    for sx_ in (-1, 0, 1):
        for sz_ in (-1, 0, 1):
            q = c + (ex * sx_ * w_ / 2 + ez * sz_ * dp / 2) / R
            q /= np.linalg.norm(q)
            hs.append(height(q))
            dq, iq = roadtree.query(q * R)
            if dq < dense[iq, 4] / 2 + SW + 0.6:
                return False
    return min(hs) >= 1.8 and max(hs) - min(hs) <= 0.22 * (w_ + dp) + 0.8


nfront = 0
for rd in LINES:
    P_ = rd["pts"]
    main = rd["cls"] == "road"
    for sgn in (-1, 1):
        s_ = rng.uniform(8, 16)
        acc = 0.0
        for k in range(1, len(P_) - 1):
            a_, b_ = np.array(P_[k][:3]), np.array(P_[k + 1][:3])
            seg = float(np.linalg.norm(b_ - a_)) * R
            while s_ < acc + seg:
                tpar = (s_ - acc) / max(seg, 1e-6)
                p = a_ * (1 - tpar) + b_ * tpar
                p /= np.linalg.norm(p)
                poi_, kinds_ = kinds_at(p)
                z = "town" if poi_ != "roadside" else "country"
                if rd["bridge"][k] or (main and z == "country") or (z == "country" and rng.random() < 0.45) or (main and poi_ == "suburb" and rng.random() < 0.5):
                    s_ += rng.uniform(18, 40)
                    continue
                kd_ = rng.choice(kinds_)
                sp_ = G["SPECS"][kd_]
                w_, dp = sp_["w"](), sp_["d"]()
                wz = None
                if WARZONE and rng.random() < (0.75 if poi_ in ("ashfall", "radar", "falls") else 0.22 if poi_ == "roadside" else 0.06):
                    # a battle-damaged building from the Warzone pack
                    wz = rng.choice([m for m in WARZONE if m["h"] < (80 if poi_ == "ashfall" else 14)])
                    wrot = rng.random() < 0.5
                    w_, dp = (wz["d"], wz["w"]) if wrot else (wz["w"], wz["d"])
                t = b_ - a_
                t -= (t @ p) * p
                t /= np.linalg.norm(t)
                n = np.cross(p, t) * sgn          # away from the road
                setback = rng.uniform(0.9, 2.6) if z == "town" else rng.uniform(2.5, 7.0)
                c = p + n * (rd["w"] / 2 + SW + setback + dp / 2) / R
                c /= np.linalg.norm(c)
                uc, ec, sc_ = frame(c)
                nn = n - (n @ uc) * uc
                nx, nz = float(nn @ ec), float(nn @ sc_)
                yaw = math.atan2(-nx, nz)          # yaw 0 has the front on -z
                ex = math.cos(yaw) * ec + math.sin(yaw) * sc_
                ez = -math.sin(yaw) * ec + math.cos(yaw) * sc_
                if wz and front_ok(c, w_, dp, ex, ez, setback):
                    base = round(height(c) + 0.1, 2)
                    PARTS.append(dict(kind="kit", poi=poi_, d=[round(float(v), 6) for v in c], base=base, top=round(base + wz["h"], 2), w=round(w_, 2), dd=round(dp, 2),
                                      floors=max(1, int(wz["h"] / 3.6)), yaw=round(yaw, 4), kit=[wz["name"], int(wrot), 1.0], model=wz["file"],
                                      boxes=[[0.0, round(base + wz["h"] / 2, 2), 0.0, round(w_, 2), round(wz["h"], 2), round(dp, 2), C["concrete"]]], ramps=[]))
                    placed.append((c, math.hypot(w_, dp) / 2))
                    nfront += 1
                    s_ += w_ + rng.uniform(4.0, 14.0)
                elif not wz and front_ok(c, w_, dp, ex, ez, setback):
                    add_building(kd_, c, poi_, w=w_, d=dp, rot=0)
                    PARTS[-1]["yaw"] = round(yaw, 4)
                    placed[-1] = (c, math.hypot(w_, dp) / 2)
                    nfront += 1
                    s_ += w_ + (rng.uniform(3.0, 9.0) if poi_ != "suburb" and z == "town" else rng.uniform(7.0, 18.0) if z == "town" else rng.uniform(10, 34))
                else:
                    s_ += 5.0
            acc += seg
print(f"  {nfront} buildings along the streets")
# suburbs: houses, cottages and small shops in a ring around every city, facing the nearest road
nsub = 0
for cty in CITIES:
    want = {"city": 40, "gasworks": 26, "cuenca": 30}.get(cty["poi"], 20)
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
APRONS = []   # driveways across the sidewalk: 4 corner directions each
FORECOURTS = []
for r in LINES:
    if r["cls"] != "road" or len(r["pts"]) < 40:
        continue
    P_ = r["pts"]
    for k in range(25, len(P_) - 25, 4):
        a, b = np.array(P_[k - 2][:3]), np.array(P_[k + 2][:3])
        p0 = np.array(P_[k][:3])
        # a straight, level stretch of road
        chord = np.array(P_[k + 3][:3]) - np.array(P_[k - 3][:3])
        chord /= np.linalg.norm(chord)
        if max(np.linalg.norm(np.cross(np.array(P_[q][:3]) - p0, chord)) * R for q in range(k - 3, k + 4)) > 1.6:
            continue
        if max(P_[q][3] for q in range(k - 3, k + 4)) - min(P_[q][3] for q in range(k - 3, k + 4)) > 0.9:
            continue
        if zone_of(p0) == "town":
            continue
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
        off = r["w"] / 2 + SW + 12.4
        if roadtree.query(offset(p0, nx * off, nz * off) * R)[0] < off - 1.0 or any(
                roadtree.query(offset(p0, nx * off + tx * ox_, nz * off + tz * ox_) * R)[0] < 12.5 for ox_ in (-16, 16)):
            continue  # a side street is in the way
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
        FORECOURTS.append([offset(c, tx * sa_ + nx * so_, tz * sa_ + nz * so_) for sa_, so_ in ((-17, -12), (17, -12), (17, 12), (-17, 12))])
        for along in (-10.0, 10.0):
            APRONS.append([offset(p0, tx * (along + sa_) + nx * so_, tz * (along + sa_) + nz * so_)
                           for sa_, so_ in ((-4.5, r["w"] / 2 - 1.0), (4.5, r["w"] / 2 - 1.0), (4.5, r["w"] / 2 + SW + 1.2), (-4.5, r["w"] / 2 + SW + 1.2))])
        gas_side = -gas_side
print(f"  {len(GAS)} gas stations")
print(f"  {sum(1 for p in PARTS if p['kind'] not in ('bridge', 'quay'))} buildings, {len(PARTS)} parts")

# every building gets a Blender style (the city ones already have theirs)
for p_ in PARTS:
    if "base" in p_ and p_["kind"] not in ("bridge", "quay", "bunker", "kit", "gas", "ubld") and "style" not in p_:
        style_part(p_, STYLE_OF.get(p_["kind"], "plaster"))

# flatten terrain under every building
fl = DIRS.reshape(-1, 3)
ftree = cKDTree(fl * R)
hc = HC.reshape(-1)
_num, _den, _wmx = np.zeros(len(hc)), np.zeros(len(hc)), np.zeros(len(hc))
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
    # level the plot to just below the floor: cut the uphill side, fill the downhill side, so the door is always at ground level.
    # Neighbouring plots share the ground between them by weight.
    rr2 = math.hypot(p.get("w", 30), p.get("dd", 30)) / 2 + 3.0
    idx = np.array(ftree.query_ball_point(d * R, rr2 + 14))
    dist = np.linalg.norm(fl[idx] * R - d * R, axis=1)
    kk = np.clip(1 - (dist - rr2) / 14, 0, 1)
    kk = kk * kk * (3 - 2 * kk)
    wq = kk ** 4 + 1e-9
    _num[idx] += wq * (p["base"] - 0.3)
    _den[idx] += wq
    _wmx[idx] = np.maximum(_wmx[idx], kk)
_tg = np.where(_den > 0, _num / np.maximum(_den, 1e-12), hc)
hc[:] = hc * (1 - _wmx) + _tg * _wmx
# never above a floor: inside every footprint (plus the reach of one terrain cell) the ground stays under the floor
for p in PARTS:
    if "base" not in p or p["kind"] in ("bridge", "quay", "gas"):
        continue
    d = np.array(p["d"])
    idx = ftree.query_ball_point(d * R, math.hypot(p.get("w", 30), p.get("dd", 30)) / 2 + 7.5)
    if idx:
        idx = np.array(idx)
        hc[idx] = np.minimum(hc[idx], p["base"] - 0.3)
# the road bed wins over anything a building or forecourt did next to it
_dd, _wid, _yv = ROAD_CORE
_m = _dd < _wid / 2 + SW + 1.6
hc[_m] = (_yv - 0.22)[_m]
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
import shapely as _sh
from shapely.geometry import LineString as _LSp, Polygon as _Pgp
from shapely.ops import unary_union as _uup


def make_parks(cty, S, rects):
    """The open ground inside the blocks becomes parks: gravel paths that cross at a paved centre with a fountain,
    statue or gazebo, benches and lamps along the paths, flower beds, a playground and picnic tables in the big ones,
    shrubs and extra trees. Returns path polygons for the street mesh, instanced props, and adds colliders."""
    poi, pad = cty["poi"], cty["pad"]
    prng = random.Random(sum(ord(ch) for ch in poi) * 131)
    bl = _uup([r_.buffer(2.2, join_style="mitre") for r_ in rects]) if rects else _Pgp()
    open_ = S.blocks.difference(bl)
    free = open_.buffer(-2.5).buffer(2.0)
    open_ps = polys(open_)
    props = dict(bench=[], bin=[], plamp=[], fountain=[], statue=[], gazebo=[], playground=[], picnic=[], flowers=[])
    paths, plazas, nogo, plants = [], [], [], []
    n = 0
    for g in sorted(polys(free), key=lambda q: -q.area):
        if g.area < 300:
            continue
        mic = _sh.maximum_inscribed_circle(g)
        (cx, cz), rad = mic.coords[0], mic.length
        if rad < 5.0:
            continue
        home = next((q for q in open_ps if q.contains(Point(cx, cz))), None)
        if home is None:
            continue
        n += 1
        big = rad >= 9.5 and g.area > 1100
        mrr = list(g.minimum_rotated_rectangle.exterior.coords)
        ea, eb = np.array(mrr[1]) - np.array(mrr[0]), np.array(mrr[2]) - np.array(mrr[1])
        if np.linalg.norm(eb) > np.linalg.norm(ea):
            ea, eb = eb, ea
        ea, eb = ea / (np.linalg.norm(ea) or 1), eb / (np.linalg.norm(eb) or 1)
        reach = rad * 2.6 + 40
        segs = []
        for ax in ((ea, eb) if g.area > 520 else (ea,)):
            cut = _LSp([(cx - ax[0] * reach, cz - ax[1] * reach), (cx + ax[0] * reach, cz + ax[1] * reach)]).intersection(home)
            for part in (cut.geoms if hasattr(cut, "geoms") else [cut]):
                if part.geom_type == "LineString" and part.distance(Point(cx, cz)) < 0.5 and part.length > 6:
                    segs.append(part)
        if big and rad > 13:
            segs.append(Point(cx, cz).buffer(rad * 0.74, quad_segs=10).exterior)
        if not segs:
            continue
        pth = _uup([q.buffer(1.15, cap_style="flat", quad_segs=3) for q in segs]).intersection(home)
        pr = min(6.0, rad * 0.5) if big else (2.6 if rad > 6.5 else 0.0)
        plz = Point(cx, cz).buffer(pr, quad_segs=6) if pr else _Pgp()
        paths.append(pth.difference(plz))
        if pr:
            plazas.append(plz)
        taken = []   # (x, z, r)
        boxes = []

        def clear(x, z, r):
            return all((x - a_) ** 2 + (z - b_) ** 2 > (r + c_) ** 2 for a_, b_, c_ in taken)

        def add(kind, x, z, yaw, r, bxs=()):
            props[kind].append([round(float(x), 2), round(float(z), 2), round(float(yaw), 3)])
            taken.append((x, z, r))
            c_, s_ = math.cos(yaw), math.sin(yaw)
            for lx, ly, lz, sx, sy, sz in bxs:
                wx, wz = x + lx * c_ - lz * s_, z + lx * s_ + lz * c_
                ex, ez = abs(c_) * sx + abs(s_) * sz, abs(s_) * sx + abs(c_) * sz
                if abs(sx - sz) > 0.3 and abs(math.sin(2 * yaw)) > 0.25:
                    # a long prop standing at an angle: an axis-aligned box round it would be an invisible wall. Keep its core.
                    ex = ez = min(sx, sz) * 1.15
                boxes.append([round(wx - cx, 2), round(pad + ly, 2), round(wz - cz, 2), round(ex, 2), round(sy, 2), round(ez, 2), C["concrete"]])

        # centrepiece
        if big:
            kind = prng.choice(["fountain", "fountain", "statue", "gazebo"])
            if kind == "fountain":
                add("fountain", cx, cz, 0.0, 3.4, [(0, 0.3, 0, 5.6, 0.6, 5.6), (0, 1.3, 0, 0.9, 2.6, 0.9)])
            elif kind == "statue":
                add("statue", cx, cz, prng.uniform(0, 6.28), 1.6, [(0, 0.7, 0, 1.7, 1.4, 1.7), (0, 2.4, 0, 0.8, 2.0, 0.8)])
            else:
                add("gazebo", cx, cz, prng.uniform(0, 6.28), 3.6, [(0, 0.12, 0, 5.6, 0.24, 5.6), (0, 3.25, 0, 6.2, 0.3, 6.2)] +
                    [(math.cos(a_) * 2.6, 1.6, math.sin(a_) * 2.6, 0.22, 3.0, 0.22) for a_ in np.arange(0, 6.28, 1.0472)])
        elif pr:
            add("statue", cx, cz, prng.uniform(0, 6.28), 1.4, [(0, 0.7, 0, 1.7, 1.4, 1.7), (0, 2.4, 0, 0.8, 2.0, 0.8)])
        hard = _uup([pth, plz])
        hard_p = _prep(hard.buffer(0.35))
        lawn_p = _prep(g.buffer(1.0))
        # playground and picnic tables on the lawn
        if big:
            for kind, r_, tries, cnt, bxs in (("playground", 6.2, 60, 1, [(-2.6, 1.2, 0, 0.3, 2.4, 3.2), (2.4, 0.8, -1.2, 3.0, 1.6, 0.9), (2.2, 0.2, 2.2, 3.0, 0.4, 3.0)]),
                                              ("picnic", 1.6, 40, 2 if rad < 16 else 3, [(0, 0.38, 0, 1.9, 0.76, 1.7)])):
                got = 0
                for _ in range(tries):
                    a_, d_ = prng.uniform(0, 6.28), prng.uniform(pr + r_ + 1.5, max(pr + r_ + 2, rad * 1.5))
                    x, z = cx + math.cos(a_) * d_, cz + math.sin(a_) * d_
                    spot = Point(x, z).buffer(r_)
                    if g.contains(spot) and not hard.intersects(spot) and clear(x, z, r_ + 0.8):
                        add(kind, x, z, prng.uniform(0, 6.28), r_, bxs)
                        got += 1
                        if got >= cnt:
                            break
        # benches, lamps and bins along the edges of the paths
        for ring in [q.exterior for q in polys(hard)]:
            s_ = prng.uniform(2, 7)
            k_ = 0
            while s_ < ring.length - 2:
                p_ = np.array(ring.interpolate(s_).coords[0])
                q_ = np.array(ring.interpolate(s_ + 0.6).coords[0])
                t_ = q_ - p_
                t_ /= np.linalg.norm(t_) or 1
                nn = np.array([t_[1], -t_[0]])
                if hard.contains(Point(*(p_ + nn * 0.5))):
                    nn = -nn
                k_ += 1
                kind = "plamp" if k_ % 3 == 0 else "bench"
                off = 0.55 if kind == "plamp" else 0.85
                x, z = p_ + nn * off
                if lawn_p.contains(Point(x, z)) and not hard_p.contains(Point(x, z)) and clear(x, z, 1.5 if kind == "bench" else 0.5):
                    yaw = math.atan2(-nn[1], -nn[0])
                    if kind == "bench":
                        add("bench", x, z, yaw, 1.2, [(0, 0.26, 0, 0.6, 0.52, 1.8)])
                        if prng.random() < 0.4:
                            bx_, bz_ = p_ + nn * 0.7 + t_ * 1.7
                            if lawn_p.contains(Point(bx_, bz_)) and not hard_p.contains(Point(bx_, bz_)) and clear(bx_, bz_, 0.4):
                                add("bin", bx_, bz_, yaw, 0.4)
                    else:
                        add("plamp", x, z, yaw, 0.5)
                    s_ += prng.uniform(8, 13)
                else:
                    s_ += 2.5
        # flower beds beside the paths
        want = max(2, int(g.area / 380))
        for _ in range(want * 12):
            if want <= 0:
                break
            ring = prng.choice([q.exterior for q in polys(hard)])
            p_ = np.array(ring.interpolate(prng.uniform(0, ring.length)).coords[0])
            a_ = prng.uniform(0, 6.28)
            x, z = p_[0] + math.cos(a_) * 2.4, p_[1] + math.sin(a_) * 2.4
            if g.contains(Point(x, z).buffer(1.5)) and not hard.intersects(Point(x, z).buffer(1.5)) and clear(x, z, 1.9):
                add("flowers", x, z, prng.uniform(0, 6.28), 1.5)
                want -= 1
        # shrubs and a few more trees on the lawn
        minx, minz, maxx, maxz = g.bounds
        for _ in range(int(g.area / 55)):
            x, z = prng.uniform(minx, maxx), prng.uniform(minz, maxz)
            if g.contains(Point(x, z)) and not hard_p.contains(Point(x, z)) and clear(x, z, 0.9):
                if prng.random() < 0.72:
                    plants.append([x, z, 2, round(prng.uniform(0.7, 1.25), 2)])
                    taken.append((x, z, 0.6))
                elif clear(x, z, 3.2) and Point(x, z).distance(hard) > 1.6:
                    plants.append([x, z, 4 if prng.random() < 0.8 else 1, round(prng.uniform(0.85, 1.3), 2)])
                    taken.append((x, z, 3.0))
        nogo.append(hard.buffer(1.4))
        nogo += [Point(a_, b_).buffer(c_ + 1.2) for a_, b_, c_ in taken if c_ >= 1.0]
        if boxes:
            dd = offset(cty["d"], cx, cz)
            PARTS.append(dict(kind="park", hidden=1, poi=poi, d=[round(float(v), 6) for v in dd], yaw=round(yaw_to_part(cty["d"], dd, 0.0), 4), boxes=boxes, ramps=[]))
    return dict(paths=_uup(paths) if paths else _Pgp(), plazas=_uup(plazas) if plazas else _Pgp(), props=props, nogo=_uup(nogo) if nogo else _Pgp(), plants=plants, n=n)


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
    park = make_parks(cty, S, cty["rects"])
    nogo = _prep(park["nogo"])
    ctrees = [q for q in ctrees if not nogo.contains(Point(*q))]
    for x, z in strees + ctrees:
        dd = offset(cty["d"], x, z)
        TREES.append([*[round(float(v), 6) for v in dd], 4, round(rng.uniform(0.8, 1.15), 2)])
    for x, z, typ, sc in park["plants"]:
        TREES.append([*[round(float(v), 6) for v in offset(cty["d"], x, z)], typ, sc])
    out = dict(poi=cty["poi"], d=[float(v) for v in cty["d"]], pad=cty["pad"], R=cty["R"],
               asphalt=to_json(S.asphalt), blocks=to_json(S.blocks.buffer(0.3)), medians=to_json(S.medians), sidewalks=to_json(S.sidewalks),
               white=to_json(white, 3), yellow=to_json(yellow, 3), zebra=to_json(zebra, 3), lamps=lamps, lights=lights,
               paths=to_json(park["paths"]), plazas=to_json(park["plazas"]))
    json.dump(out, open(os.path.join(ROOT, "out", f"{cty['poi']}_streets.json"), "w"))
    CITYMESH.append(dict(poi=cty["poi"], d=[round(float(v), 6) for v in cty["d"]], pad=cty["pad"], R=round(cty["R"], 2),
                         streets=f"{cty['poi']}_streets.glb", lamps=lamps, lights=lights, props=park["props"]))
    print(f"  {cty['poi']}: {park['n']} parks, " + ", ".join(f"{len(v)} {k}" for k, v in park["props"].items() if v))
    print(f"  {cty['poi']}: {len(lamps)} lamps, {len(lights)} traffic lights, {len(strees)} street + {len(ctrees)} courtyard trees")
for r in ROADS3:
    r["mesh"] = 1

# ----------------------------------------------------------------------------------------------
# country roads as geometry: the planet's road network is cut into charts (flat tangent planes ~300 m
# across); in each one the same street builder the cities use unions the carriageways, fillets the
# junctions and adds sidewalks, markings and lamps. blender_city.py meshes the result on the terrain.
# ----------------------------------------------------------------------------------------------
print("country road surfaces...")
import shapely
HCF = HC.reshape(-1)


def logmap_many(c, Pn):
    up, e, s = frame(c)
    ca = np.clip(Pn @ up, -1, 1)
    t = Pn - ca[:, None] * up
    L = np.maximum(np.linalg.norm(t, axis=1), 1e-12)
    a = np.arccos(ca) * R / L
    return np.stack([(t @ e) * a, (t @ s) * a], 1)


# cities: the whole pad (streets, sidewalks, lawns) lies above the ground
for cty in CITIES:
    ti = np.array(ftree.query_ball_point(cty["d"] * R, cty["R"] + 58))
    HCF[ti] = np.minimum(HCF[ti], cty["pad"] - 0.3)
from shapely.geometry import Polygon as _Pg, LineString as _LS
from shapely.ops import unary_union as _uu2
from shapely.prepared import prep as _prep2
RS = np.array([p[:3] for r in LINES for p in r["pts"]])
cent = [RS[0]]
dmin = np.linalg.norm(RS - cent[0], axis=1) * R
while dmin.max() > 290:
    i_ = int(np.argmax(dmin))
    cent.append(RS[i_])
    dmin = np.minimum(dmin, np.linalg.norm(RS - RS[i_], axis=1) * R)
cent = np.array(cent)
ctree = cKDTree(cent * R)
print(f"  {len(cent)} charts")
ROADMESH = []
NFILES = 6
crng = random.Random(31)


def circle_poly(c, d, rad, n=96):
    """a circle of radius rad around direction d, as a polygon in the chart at c"""
    return _Pg([logmap(c, offset(d, math.cos(a) * rad, math.sin(a) * rad)) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)])


for ci, c in enumerate(cent):
    roads_, hsamp = [], []
    for rd in LINES:
        P_ = np.array([p[:3] for p in rd["pts"]])
        near = np.linalg.norm(P_ - c, axis=1) * R < 520
        if not near.any():
            continue
        k = 0
        while k < len(P_):
            if not near[k]:
                k += 1
                continue
            j = k
            while j + 1 < len(P_) and near[j + 1]:
                j += 1
            a_, b_ = max(0, k - 1), min(len(P_) - 1, j + 1)
            if b_ > a_:
                xz = [logmap(c, P_[q]) for q in range(a_, b_ + 1)]
                ys_ = [rd["pts"][q][3] for q in range(a_, b_ + 1)]
                roads_.append(dict(pts=xz, w=rd["w"], oneway=False, cls=rd["cls"]))
                for (x0, z0), (x1, z1), y0, y1 in zip(xz[:-1], xz[1:], ys_[:-1], ys_[1:]):
                    n_ = max(1, int(math.hypot(x1 - x0, z1 - z0)))
                    for t_ in np.linspace(0, 1, n_, endpoint=False):
                        hsamp.append((x0 + (x1 - x0) * t_, z0 + (z1 - z0) * t_, y0 + (y1 - y0) * t_))
                hsamp.append((*xz[-1], ys_[-1]))
            k = j + 1
    if not roads_:
        continue
    # this chart's cell: nearer to c than to any other chart centre (bisector great circles, mapped exactly)
    mine = np.linalg.norm(RS - c, axis=1) * R
    own = ctree.query(RS * R)[1] == ci
    rad = float(mine[own].max()) + 40 if own.any() else 0
    if rad == 0:
        continue
    cell = _Pg([(math.cos(a) * rad, math.sin(a) * rad) for a in np.linspace(0, 2 * math.pi, 96, endpoint=False)])
    for cj_, o in enumerate(cent):
        dco = np.linalg.norm(o - c) * R
        if cj_ == ci or dco > 2 * rad + 20:
            continue
        m = c + o
        m /= np.linalg.norm(m)
        bdir = np.cross(c - o, m)
        bdir /= np.linalg.norm(bdir)
        line = [logmap(c, math.cos(t_) * m + math.sin(t_) * bdir) for t_ in np.linspace(-0.6, 0.6, 61)]
        ox, oz = logmap(c, o)
        L_ = math.hypot(ox, oz)
        back = [(x - ox / L_ * 3000, z - oz / L_ * 3000) for x, z in line[::-1]]
        cell = cell.intersection(_Pg(line + back).buffer(0))
    for cty in CITIES:
        if np.linalg.norm(cty["d"] - c) * R < rad + cty["R"] + 60:
            cell = cell.difference(circle_poly(c, cty["d"], cty["R"] + 50.0))
    if cell.is_empty:
        continue
    cellb = cell.buffer(0.12)
    cellp = _prep2(cellb)
    extra = []
    for fc in FORECOURTS:
        if np.linalg.norm(fc[0] - c) * R < rad + 40:
            extra.append(_Pg([logmap(c, q) for q in fc]).buffer(0))
    for ap in APRONS:
        if np.linalg.norm(ap[0] - c) * R < rad + 30:
            extra.append(_Pg([logmap(c, q) for q in ap]).buffer(0))
    # a turning circle at the end of every dead-end street
    for rd in roads_:
        if rd["cls"] != "side":
            continue
        for end, nb in ((rd["pts"][0], rd["pts"][1]), (rd["pts"][-1], rd["pts"][-2])):
            if math.hypot(*end) > rad + 30:
                continue
            pe = Point(*end)
            if sum(1 for o_ in roads_ if o_ is not rd and _LS(o_["pts"]).distance(pe) < o_["w"] / 2 + 2) == 0:
                extra.append(pe.buffer(7.0, quad_segs=10))
    S = Streets(roads_, [], None, crng, rural=True, extra=extra, urban=lambda p, c=c: zone_of(offset(c, float(p[0]), float(p[1]))) == "town")
    white, yellow, zebra = S.markings()
    lamps, lights, strees = S.props([])
    H3 = np.array(hsamp)
    htree = cKDTree(H3[:, :2])
    def yat(x, z):
        dk, ik = htree.query((x, z), k=16)
        wk = np.exp(-((dk - dk[0]) / 3.5) ** 2)
        return float((wk * H3[ik, 2]).sum() / wk.sum())
    lamps = [[x, z, yaw, round(yat(x, z), 2)] for x, z, yaw in lamps if cellp.contains(Point(x, z))]
    lights = [[x, z, yaw, l_, round(yat(x, z), 2)] for x, z, yaw, l_ in lights if cellp.contains(Point(x, z))]
    for x, z in strees:
        if cellp.contains(Point(x, z)):
            TREES.append([*[round(float(v), 6) for v in offset(c, x, z)], 4, round(rng.uniform(0.8, 1.15), 2)])
    # bridge spans whose middle lies in this cell
    brs = []
    for run in BR_RUNS:
        seg = []
        for k in range(len(run["pts"]) - 1):
            (pa, ya, ga), (pb, yb, gb) = run["pts"][k], run["pts"][k + 1]
            mid = pa + pb
            mid /= np.linalg.norm(mid)
            if ctree.query(mid * R)[1] == ci:
                seg.append([*[round(v, 2) for v in logmap(c, pa)], round(ya, 2), round(ga, 2), *[round(v, 2) for v in logmap(c, pb)], round(yb, 2), round(gb, 2)])
        if seg:
            brs.append(dict(w=run["w"], segs=seg))
    # the ground may never rise above a road: every terrain point under (or within a cell of) this chart's surfaces is held below them
    paved = _uu2([S.asphalt, S.sidewalks, S.medians]).intersection(cellb.buffer(3)).buffer(8.0)
    ti = np.array(ftree.query_ball_point(c * R, rad + 80))
    if len(ti) and not paved.is_empty:
        TX = logmap_many(c, fl[ti])
        ins = shapely.contains_xy(paved, TX[:, 0], TX[:, 1])
        if ins.any():
            dk, ik = htree.query(TX[ins], k=min(24, len(H3)))
            wk = np.exp(-((dk - dk[:, :1]) / 3.5) ** 2)
            yr = (wk * H3[ik, 2]).sum(1) / wk.sum(1)
            sel = ti[ins]
            HCF[sel] = np.minimum(HCF[sel], yr - 0.3)
    out = dict(chart=ci, d=[float(v) for v in c], pad=0.0, R=rad,
               asphalt=to_json(S.asphalt.intersection(cellb)), blocks=[], medians=to_json(S.medians.intersection(cellb)), sidewalks=to_json(S.sidewalks.intersection(cellb)),
               white=to_json(white.intersection(cellb), 3), yellow=to_json(yellow.intersection(cellb), 3), zebra=to_json(zebra.intersection(cellb), 3),
               hs=[[round(float(v), 2) for v in h_] for h_ in hsamp], bridges=brs)
    json.dump(out, open(os.path.join(ROOT, "out", f"rural_{ci}.json"), "w"))
    ROADMESH.append(dict(chart=ci, d=[round(float(v), 6) for v in c], R=round(rad, 1), file=f"roads_{ci % NFILES}.glb", lamps=lamps, lights=lights))
HC = HCF.reshape(6, M, M)
print(f"  {len(ROADMESH)} road charts, {sum(len(r_['lamps']) for r_ in ROADMESH)} lamps")

# ----------------------------------------------------------------------------------------------
# door steps: wherever the finished ground lies clearly below a door sill, a flight of steps leads down to it
# ----------------------------------------------------------------------------------------------
def _ground(dv):
    h = height(dv)
    for cty in CITIES:
        if math.acos(float(np.clip(dv @ cty["d"], -1, 1))) * R < cty["R"] + 50:
            h = max(h, cty["pad"] + 0.015)
    return h


_nsteps = 0
for part in PARTS:
    dr_ = part.get("dr")
    if not dr_ or "base" not in part or part["kind"] in ("kit", "ubld", "gas", "bunker"):
        continue
    d_ = np.array(part["d"])
    _, e_, s_ = frame(d_)
    yw = part.get("yaw", 0.0)
    ex_, ez_ = math.cos(yw) * e_ + math.sin(yw) * s_, -math.sin(yw) * e_ + math.cos(yw) * s_
    rot_ = part.get("rot", 0)
    doors_ = [((dr_[0], -part["dd"] / 2), (0.0, -1.0), dr_[1])]
    if dr_[3]:
        doors_.append(((part["w"] / 2, 0.0), (1.0, 0.0), 2.0))
    part["steps"] = []
    for (lx, lz), (nx, nz), dw_ in doors_:
        cx_, cz_ = G["rot_xz"](lx, lz, rot_)
        ox_, oz_ = G["rot_xz"](nx, nz, rot_)

        def gat(t):
            w_ = d_ * R + ex_ * (cx_ + ox_ * t) + ez_ * (cz_ + oz_ * t)
            return _ground(w_ / np.linalg.norm(w_))
        drop = part["base"] - min(gat(0.7), gat(1.3))
        if drop < 0.32:
            continue
        run = max(1.0, drop * 1.7)
        rise = part["base"] - gat(run + 0.2)
        if rise > drop + 0.4:
            run = max(run, rise * 1.7)
            rise = part["base"] - gat(run + 0.2)
        rise = max(rise, drop)
        if rise > 9:
            continue
        part["ramps"].append([round(cx_ + ox_ * 0.05, 2), round(part["base"], 2), round(cz_ + oz_ * 0.05, 2),
                              round(cx_ + ox_ * (run + 0.05), 2), round(part["base"] - rise - 0.03, 2), round(cz_ + oz_ * (run + 0.05), 2), round(dw_ + 0.7, 2), C["concrete"]])
        part["steps"].append(len(part["ramps"]) - 1)
        _nsteps += 1
print(f"  {_nsteps} door steps")

# ----------------------------------------------------------------------------------------------
# battle royale spawns: bosses, vehicles, the bunker tank, and the map image for the HUD
# ----------------------------------------------------------------------------------------------
print("match spawns...")


def surf(d):
    return [round(float(v), 6) for v in d], round(height(d) + 0.1, 2)


BOSSES = []   # one boss a match, placed by the game at a random district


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
# helicopters stand on the airfield (and one each at the base, the resort and the command centre); tanks at the base
stree = cKDTree(dense[:, :3] * R)
for poi, typ, n_, locked in [("airfield", "heli", 5, False), ("airfield", "apache", 1, True), ("military", "heli", 1, False), ("military", "apache", 1, True),
                             ("military", "tank", 2, True), ("resort", "heli", 1, False), ("command", "heli", 1, False), ("command", "tank", 1, True)]:
    cty_ = CBY[poi]
    got = 0
    for _ in range(4000):
        if got >= n_:
            break
        a_, r_ = vrng.uniform(0, math.tau), cty_["R"] * vrng.uniform(0.05, 0.8)
        d = offset(cty_["d"], math.cos(a_) * r_, math.sin(a_) * r_)
        dd_, ii = ptree.query(d * R)
        if dd_ < prad[ii] + 9:
            continue
        ds_, _ = stree.query(d * R)
        if ds_ < 9 or any(np.linalg.norm(np.array(v_["d"]) - d) * R < 16 for v_ in VEHICLES if "d" in v_):
            continue
        dd, y = surf(d)
        VEHICLES.append(dict(type=typ, d=dd, y=round(y + 0.3, 2), yaw=round(vrng.uniform(0, 6.28), 2), locked=locked))
        got += 1
    print(f"  {poi}: {got}/{n_} {typ}")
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
# a dark tactical chart, 2:1 like any map of a globe: graphite land with relief and contour lines, black sea,
# a fine graticule, roads in Rarible yellow
MP, MPH = 4096, 2048
sea = np.array([0.035, 0.04, 0.05]) * (1 - deep) + np.array([0.02, 0.022, 0.03]) * deep
shal = np.clip(1 + mh / 6, 0, 1)[..., None] * (mh <= 0.2)[..., None]
sea = sea + np.array([0.035, 0.04, 0.045]) * shal
hn2 = np.clip(mh / 240, 0, 1)[..., None]
landc = np.array([0.105, 0.115, 0.125]) * (1 - hn2) + np.array([0.27, 0.28, 0.29]) * hn2
landc = np.where((mh > 190)[..., None], np.array([0.42, 0.43, 0.45]), landc)
cont = (np.abs((mh / 30) - np.round(mh / 30)) < 0.035) & (mh > 6)
landc = landc * shade[..., None] + np.array([0.05, 0.05, 0.05]) * cont[..., None]
coast = ndimage.binary_dilation(mh > 0.2, iterations=1) & ~(mh > 0.2)
col = np.where((mh > 0.2)[..., None], landc, sea)
col = np.where(coast[..., None], np.array([0.55, 0.57, 0.6]), col)
img = Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).resize((MP, MPH), Image.BICUBIC)
from PIL import ImageDraw as _ID
dr = _ID.Draw(img, "RGBA")
for k_ in range(0, 360, 15):
    x_ = k_ / 360 * MP
    dr.line([(x_, 0), (x_, MPH)], fill=(255, 255, 255, 14 if k_ % 90 else 30), width=1)
for k_ in range(15, 180, 15):
    y_ = k_ / 180 * MPH
    dr.line([(0, y_), (MP, y_)], fill=(255, 255, 255, 14 if k_ != 90 else 30), width=1)


def ll_px(v):
    v = np.asarray(v) / np.linalg.norm(v)
    lo_, la_ = math.degrees(math.atan2(v[0], v[2])), math.degrees(math.asin(np.clip(v[1], -1, 1)))
    return ((lo_ + 180) / 360 * MP, (90 - la_) / 180 * MPH)


for cty in CITIES:
    cx_, cy_ = ll_px(cty["d"])
    rx = cty["R"] / (2 * math.pi * R * math.cos(math.asin(np.clip(cty["d"][1], -1, 1)))) * MP
    ry = cty["R"] / (math.pi * R) * MPH
    dr.ellipse([cx_ - rx, cy_ - ry, cx_ + rx, cy_ + ry], fill=(52, 56, 62, 255), outline=(250, 255, 0, 90))
for kind_, wpx, colr in (("street", 1, (128, 132, 140, 255)), ("road", 3, (16, 16, 18, 255))):
    for r in ROADS3:
        if r["kind"] != kind_:
            continue
        pts = [ll_px(p[:3]) for p in r["pts"]]
        for a_, b_ in zip(pts[:-1], pts[1:]):
            if abs(a_[0] - b_[0]) < 500:
                dr.line([a_, b_], fill=colr, width=wpx if r.get("cls") != "side" else 2)
for r in ROADS3:
    if r["kind"] == "road":
        pts = [ll_px(p[:3]) for p in r["pts"]]
        for a_, b_ in zip(pts[:-1], pts[1:]):
            if abs(a_[0] - b_[0]) < 500:
                dr.line([a_, b_], fill=(250, 255, 0, 235) if r.get("cls") == "road" else (190, 194, 120, 255), width=1)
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
    if p_["kind"] == "gas":
        dr.polygon(cs, fill=(250, 255, 0, 255), outline=(10, 10, 10, 255))
    else:
        dr.polygon(cs, fill=(150, 156, 166, 255) if p_["kind"] != "ubld" else (250, 255, 0, 255))
img.convert("RGB").save(os.path.join(PUB, "planet_map.jpg"), quality=86)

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
             roads=ROADS3, bridges=BRIDGES, junctions=JUNCTIONS, citymesh=CITYMESH, roadmesh=ROADMESH, parts=PARTS, loot=LOOT, trees=TREES, bosses=BOSSES, vehicles=VEHICLES, gas=GAS,
             lava=dict(d=[round(float(v), 6) for v in d3(58, 52)], y=round(G['RIM'] - 44, 2), r=70))
with open(os.path.join(PUB, "planet.json"), "w") as f:
    json.dump(world, f, separators=(",", ":"))
print(json.dumps(dict(parts=len(PARTS), roads=len(ROADS3), bridges=len(BRIDGES), trees=len(TREES), loot=len(LOOT),
                      mb=round(os.path.getsize(os.path.join(PUB, "planet.json")) / 1e6, 2),
                      png_mb=round(os.path.getsize(os.path.join(PUB, "heights.png")) / 1e6, 2))))
