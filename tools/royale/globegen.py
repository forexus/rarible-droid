#!/usr/bin/env python3
"""
Rarible Royale - globe layout (step 1 of the walk-around planet).

The planet has radius R = 1700 m (same surface as the old 6 x 6 km map, ~10.7 km around).
Everything is defined as functions of the 3D direction on the sphere (no flat-map distortion):
continents are unions of spherical caps and great-circle "capsules" plus 3D noise, mountains are
great-circle ridges, the fjord and canal are carved arcs. Roads are routed with A* on a lat/lon
grid using true spherical distances and a grade penalty, so they climb hills with switchbacks
and become bridges across straits.

Writes tools/royale/out/globe_layout.png (annotated world map + two globe views) and
tools/royale/out/globe.json (the layout the 3D sphere generator builds from).
"""
import heapq, json, math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "out")
os.makedirs(OUT, exist_ok=True)

R = 1700.0
W, H = 2048, 1024                      # equirectangular sample grid
lon = (np.arange(W) + 0.5) / W * 360 - 180
lat = 90 - (np.arange(H) + 0.5) / H * 180
LON, LAT = np.meshgrid(np.radians(lon), np.radians(lat))
P = np.stack([np.cos(LAT) * np.sin(LON), np.sin(LAT), np.cos(LAT) * np.cos(LON)], -1)  # y up


def d3(lo, la):
    lo, la = math.radians(lo), math.radians(la)
    return np.array([math.cos(la) * math.sin(lo), math.sin(la), math.cos(la) * math.cos(lo)])


def gdist(p, q):
    """great-circle distance in metres between grid points p (...,3) and a direction q"""
    return np.arccos(np.clip(p @ q, -1, 1)) * R


def arc_dist(p, a, b):
    """distance from points to the great-circle arc a->b (metres)"""
    n = np.cross(a, b)
    n /= np.linalg.norm(n)
    off = np.arcsin(np.clip(p @ n, -1, 1))
    proj = p - (p @ n)[..., None] * n
    proj /= np.linalg.norm(proj, axis=-1, keepdims=True) + 1e-9
    ang_ab = math.acos(np.clip(a @ b, -1, 1))
    ta = np.arccos(np.clip(proj @ a, -1, 1))
    tb = np.arccos(np.clip(proj @ b, -1, 1))
    inside = np.abs(ta + tb - ang_ab) < 1e-4
    d = np.where(inside, np.abs(off) * R, np.minimum(gdist(p, a), gdist(p, b)))
    t = np.where(inside, ta / max(ang_ab, 1e-6), np.where(ta < tb, 0.0, 1.0))
    return d, t


def path_dist(p, pts):
    best = np.full(p.shape[:-1], 1e9)
    for a, b in zip(pts[:-1], pts[1:]):
        d, _ = arc_dist(p, d3(*a), d3(*b))
        best = np.minimum(best, d)
    return best


# 3D value noise (seamless on the sphere because it is sampled in 3D)
rs = np.random.RandomState(7)
PERM = rs.permutation(256)
PERM = np.concatenate([PERM, PERM])
GV = rs.rand(256)


def vnoise(x, y, z):
    xi, yi, zi = np.floor(x).astype(int), np.floor(y).astype(int), np.floor(z).astype(int)
    xf, yf, zf = x - xi, y - yi, z - zi
    u, v, w = [t * t * (3 - 2 * t) for t in (xf, yf, zf)]
    xi, yi, zi = xi & 255, yi & 255, zi & 255

    def h(i, j, k):
        return GV[PERM[PERM[PERM[(xi + i) & 255] + ((yi + j) & 255)] + ((zi + k) & 255)]]

    x00 = h(0, 0, 0) * (1 - u) + h(1, 0, 0) * u
    x10 = h(0, 1, 0) * (1 - u) + h(1, 1, 0) * u
    x01 = h(0, 0, 1) * (1 - u) + h(1, 0, 1) * u
    x11 = h(0, 1, 1) * (1 - u) + h(1, 1, 1) * u
    return (x00 * (1 - v) + x10 * v) * (1 - w) + (x01 * (1 - v) + x11 * v) * w


def fbm(p, freq, octaves=5, seed=0.0):
    s, a, tot = 0.0, 1.0, 0.0
    for i in range(octaves):
        q = p * freq * (2 ** i) + seed + i * 17.3
        s = s + (vnoise(q[..., 0], q[..., 1], q[..., 2]) * 2 - 1) * a
        tot += a
        a *= 0.5
    return s / tot


# ----------------------------------------------------------------------------------------------
# the layout: POIs at (lon, lat), continents as caps and capsules
# ----------------------------------------------------------------------------------------------
POIS = [
    # id, name, lon, lat, radius m, tier, desc
    ("city", "Rarible City", 0, 4, 420, 2, "Neon KitBash towers along the canal. Rooftop legendaries."),
    ("port", "Port Town", -22, -14, 260, 1, "Brick warehouses and the harbour."),
    ("farms", "Floor Price Farms", 4, -24, 330, 1, "Barns, silos and open fields."),
    ("ridge", "Ridgeview", 20, 18, 220, 2, "Hill village with a church tower."),
    ("observatory", "Mount Rare", 26, 40, 170, 4, "Observatory on the summit."),
    ("volcano", "Volcano Peak", 58, 52, 260, 3, "Boss: Magma Warden."),
    ("radar", "Radar Hill", 86, 34, 180, 3, "Radar domes on a sniper hill."),
    ("ashfall", "Ashfall Base", 112, 8, 320, 3, "Burning plateau base. Boss: Iron Colossus."),
    ("falls", "Gorge Falls", 128, -12, 200, 3, "Keycard bunker by the waterfall. The tank waits inside."),
    ("gasworks", "Angren", 96, -24, 480, 2, "Mining town on a real street plan (OpenStreetMap)."),
    ("bridge", "Gas Fee Bridge", 130, -30, 160, 2, "The high bridge over the fjord."),
    ("cove", "Pirate Cove", 160, -40, 240, 2, "Galleons in the bay. Boss: Captain Rarebeard."),
    ("carrier", "Carrier Strike", 168, 18, 220, 4, "Aircraft carrier. The Apache waits on deck."),
    ("resort", "Sunset Resort", -150, -18, 300, 3, "Hotel tower with a rooftop helicopter."),
    ("smuggler", "Smuggler's Rock", -125, -46, 160, 2, "Shacks on a rocky islet."),
    ("temple", "Jungle Temple", -72, 12, 300, 3, "Stone temples deep in the jungle."),
    ("mintbay", "Mint Bay", -48, 36, 230, 1, "Fishing village on the north shore."),
    ("lighthouse", "Lighthouse Point", -100, 40, 200, 2, "Climb the lighthouse for a rare chest."),
    ("frost", "Frost Peak", -20, 74, 220, 4, "Ice station near the north pole. Legendary cache."),
    ("cuenca", "Cuenca", -58, -42, 560, 2, "Colonial Andes city on a real street plan (OpenStreetMap)."),
]
PD = {p[0]: p for p in POIS}

# land: caps (lon, lat, radius) + capsules (polyline of (lon,lat), half-width)
CAPS = [
    (2, 2, 900), (-18, -16, 620), (6, -26, 700), (22, 22, 650), (30, 42, 560), (55, 50, 620), (84, 34, 420),
    (110, 6, 760), (100, -22, 640), (132, -20, 600), (158, -40, 430), (-150, -18, 520), (-125, -46, 200),
    (-72, 12, 720), (-50, 34, 520), (-100, 40, 420), (-20, 74, 520), (168, 18, 0),
    (-58, -42, 900),
]
CAPSULES = [
    ([(0, 4), (24, 30), (40, 46), (58, 52)], 300),          # northern mountain arm
    ([(58, 52), (86, 34), (110, 8)], 260),                   # volcano -> radar -> ashfall
    ([(0, -10), (40, -18), (70, -20), (96, -24)], 240),      # southern isthmus to the east
    ([(-20, 4), (-50, 10), (-72, 12)], 260),                 # west: city -> jungle
    ([(-72, 12), (-60, 28), (-48, 36)], 220),
    ([(-48, 36), (-80, 40), (-100, 40)], 170),               # thin cape to the lighthouse
    ([(-10, 40), (-20, 60), (-20, 74)], 200),                # ridge north to the frost peak
    ([(160, -40), (-178, -33), (-162, -24), (-150, -18)], 150),  # island chain: cove -> resort (walk all the way round)
    ([(-100, 40), (-118, 26), (-136, 6), (-150, -18)], 150),     # cape chain: lighthouse -> resort
    ([(-18, -16), (-34, -28), (-50, -38)], 260),                 # south-west: Port Town -> Cuenca valley
]
# water carved back: fjord (sea inlet) and the city canal
FJORD = [(146, -46), (138, -36), (130, -28), (128, -20), (128, -14)]
CANAL = [(-30, 3), (-14, 4), (14, 4), (24, 6)]
# mountain ridges (polyline, height)
RIDGES = [([(-6, 30), (14, 40), (26, 40), (40, 46), (52, 52)], 150), ([(100, 20), (118, 24), (130, 14)], 80),
          ([(-90, 18), (-72, 22), (-60, 30)], 75), ([(-26, 62), (-20, 74), (-12, 80)], 120),
          ([(-40, -62), (-58, -68), (-80, -60), (-88, -44)], 135),  # the Andes wall behind Cuenca
          # lower ranges and hills spread over the continents (a small planet wants many soft mountains, not one giant)
          ([(30, -40), (44, -34), (60, -38)], 130), ([(70, -6), (82, -14), (92, -6)], 123), ([(120, -2), (136, -8)], 101),
          ([(150, -32), (164, -48)], 94), ([(-34, 18), (-44, 24), (-56, 22)], 116), ([(-110, 50), (-96, 54), (-84, 48)], 101),
          ([(-166, -14), (-156, -28)], 87), ([(-30, -46), (-40, -56)], 123), ([(8, 58), (20, 64), (-4, 66)], 137),
          ([(76, 50), (90, 44)], 108), ([(-130, -40), (-118, -52)], 79), ([(40, 10), (52, 0), (62, 6)], 101)]

def terrain_at(P, crater=True):
    """terrain height (m above sea level) for unit directions P (...,3); also returns the land field"""
    field = np.full(P.shape[:-1], -1e9)
    for lo, la, r in CAPS:
        if r > 0:
            field = np.maximum(field, r - gdist(P, d3(lo, la)))
    for pts, w in CAPSULES:
        field = np.maximum(field, w - path_dist(P, pts))
    field = field + 110 * fbm(P, 5.0, 5, 1.0) + 40 * fbm(P, 14.0, 3, 9.0)
    dF = path_dist(P, FJORD)
    dC = path_dist(P, CANAL)
    land = field > 0
    # heights
    din = np.clip(field, 0, None)
    hgt = 2.0 + 45 * np.clip(din / 600, 0, 1) ** 1.2 + 18 * fbm(P, 9.0, 5, 3.0) * np.clip(din / 200, 0, 1)
    rid = 1 - np.abs(fbm(P, 11.0, 5, 21.0))
    for pts, h in RIDGES:
        d = path_dist(P, pts)
        hgt += h * np.clip(1 - d / (380 if h >= 120 else 300), 0, 1) ** 1.6 * (0.6 + 0.5 * rid) * np.clip(din / 220, 0, 1)
    for pid, peak, rad in [("observatory", 80, 300), ("volcano", 130, 380)]:
        d = gdist(P, d3(PD[pid][2], PD[pid][3]))
        hgt += peak * np.clip(1 - d / rad, 0, 1) ** 1.3 * np.clip(din / 160, 0, 1)
    dv = gdist(P, d3(58, 52))
    if crater:
        rim = RIM  # volcano rim height (measured once below)
        hgt = np.where(dv < 70, np.minimum(hgt, rim - 40 + 30 * np.clip(dv / 70, 0, 1)), hgt)
    da = gdist(P, d3(112, 8))
    k = np.clip(1 - (da - 260) / 220, 0, 1)
    hgt = hgt * (1 - k) + 95 * k
    dcity = gdist(P, d3(0, 4))
    k = np.clip(1 - (dcity - 640) / 170, 0, 1)
    hgt = hgt * (1 - k) + 7 * k
    dang = gdist(P, d3(96, -24))
    k = np.clip(1 - (dang - 560) / 170, 0, 1)
    hgt = hgt * (1 - k) + 24 * k
    dcu = gdist(P, d3(-58, -42))
    k = np.clip(1 - (dcu - 680) / 170, 0, 1)
    hgt = hgt * (1 - k) + 30 * k
    k = k * 0
    hgt = hgt * (1 - k) + 7 * k
    beach = np.clip(field / 30, 0, 1)
    hgt = np.where(field < 30, 0.5 + 2 * beach, hgt)
    fj = np.clip(1 - (dF - 45) / 40, 0, 1)
    cn = np.clip(1 - (dC - 20) / 6, 0, 1) * (dcity < 700) * 0.0  # canal removed: Rarible City now uses a real street plan
    hgt = hgt * (1 - np.maximum(fj, cn)) + (-6) * np.maximum(fj, cn)
    depth = -2 - 30 * np.clip(-field / 400, 0, 1)
    hgt = np.where(land | (fj > 0) | (cn > 0), hgt, depth)
    land = hgt > 0.2
    return hgt, field


_th = np.linspace(0, 2 * np.pi, 48, endpoint=False)
_c = d3(58, 52)
_u = np.cross([0.0, 1.0, 0.0], _c); _u /= np.linalg.norm(_u)
_v = np.cross(_c, _u)
_a = 70.0 / R
RIM = float(np.mean(terrain_at(np.array([_c * np.cos(_a) + (_u * np.cos(t) + _v * np.sin(t)) * np.sin(_a) for t in _th]), crater=False)[0]))
print(f"volcano rim {RIM:.1f} m")
print("layout...")
hgt, field = terrain_at(P)
rim = RIM
land = hgt > 0.2
jm_unused = None

# ----------------------------------------------------------------------------------------------
# roads: A* on a coarse lat/lon grid with spherical distances, grade penalty, bridges
# ----------------------------------------------------------------------------------------------
print("roads...")
S = 4
HS = hgt[::S, ::S]
NH, NW = HS.shape
latc = np.radians(lat[::S])
dlat = math.radians(180 / NH) * R
dlon = math.radians(360 / NW) * R


def node(lo, la):
    return (int((90 - la) / 180 * NH), int((lo + 180) / 360 * NW) % NW)


NB = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1), (2, 1), (2, -1), (-2, 1), (-2, -1), (1, 2), (1, -2), (-1, 2), (-1, -2)]
bonus = np.zeros((NH, NW), bool)


def astar(a, b):
    s, t = node(*a), node(*b)
    g = {s: 0.0}
    came = {}
    hq = [(0.0, s)]
    pt = d3(*b)
    closed = set()
    while hq:
        _, cur = heapq.heappop(hq)
        if cur == t:
            break
        if cur in closed:
            continue
        closed.add(cur)
        i, j = cur
        h0 = HS[i, j]
        for di, dj in NB:
            ni, nj = i + di, (j + dj) % NW
            if not (2 <= ni < NH - 2):
                continue
            h1 = HS[ni, nj]
            if h1 < -14:
                continue
            L = math.hypot(di * dlat, dj * dlon * math.cos(latc[ni]))
            gr = abs(h1 - h0) / L
            c = L * (1 + (gr / 0.08) ** 2)
            if gr > 0.22:
                c *= 12
            if h1 < 0.6 or h0 < 0.6:
                c = L * 6
            if bonus[ni, nj]:
                c *= 0.5
            ng = g[cur] + c
            if ng < g.get((ni, nj), 1e18):
                g[(ni, nj)] = ng
                came[(ni, nj)] = cur
                q = d3(lon[::S][nj], lat[::S][ni])
                heapq.heappush(hq, (ng + math.acos(min(1, max(-1, q @ pt))) * R, (ni, nj)))
    path = [t]
    while path[-1] in came:
        path.append(came[path[-1]])
    path.reverse()
    out = [(float(lon[::S][j]), float(lat[::S][i])) for i, j in path]
    for i, j in path:
        bonus[max(0, i - 1):i + 2, [(j - 1) % NW, j, (j + 1) % NW]] = True
    return out


EDGES = [("city", "port"), ("city", "farms"), ("port", "farms"), ("city", "ridge"), ("ridge", "observatory"),
         ("observatory", "volcano"), ("volcano", "radar"), ("radar", "ashfall"), ("farms", "gasworks"),
         ("gasworks", "ashfall"), ("ashfall", "falls"), ("gasworks", "bridge"), ("bridge", "cove"), ("falls", "bridge"),
         ("city", "temple"), ("temple", "mintbay"), ("mintbay", "lighthouse"), ("ridge", "frost"), ("mintbay", "frost"),
         ("cove", "resort"), ("resort", "lighthouse"), ("resort", "smuggler"),
         ("port", "cuenca"), ("farms", "cuenca")]
# a denser network: every town also links to its nearest neighbours, so the roads form loops all over the map
N_MANUAL = len(EDGES)
_land = [p for p in POIS if p[0] not in ("carrier", "smuggler")]
_have = {frozenset(e) for e in EDGES}
for p in _land:
    near = sorted(((gdist(d3(p[2], p[3]), d3(q[2], q[3])), q[0]) for q in _land if q[0] != p[0]))
    for dist_, qid in near[:3]:
        if dist_ < 2300 and frozenset((p[0], qid)) not in _have:
            _have.add(frozenset((p[0], qid)))
            EDGES.append((p[0], qid))
ROADS = []
for ei, (a, b) in enumerate(EDGES):
    pa, pb = PD[a], PD[b]
    pts_ = astar((pa[2], pa[3]), (pb[2], pb[3]))
    if ei >= N_MANUAL:
        # extra links only where they stay on land: no long bridges across the sea
        D_ = np.array([d3(lo, la) for lo, la in pts_])
        hh = terrain_at(D_)[0]
        seg = np.r_[0, np.linalg.norm(np.diff(D_, axis=0), axis=1) * R]
        wet, run = 0.0, 0.0
        for k in range(len(hh)):
            run = run + seg[k] if hh[k] < 0.8 else 0.0
            wet = max(wet, run)
        if wet > 60:
            print(f"  {a} -> {b}: skipped ({wet:.0f} m over water)")
            continue
    ROADS.append(dict(a=a, b=b, pts=pts_))
    print(f"  {a} -> {b}: {len(ROADS[-1]['pts'])}")


def lonlat_h(lo, la):
    i = int(np.clip((90 - la) / 180 * H, 0, H - 1))
    j = int(((lo + 180) / 360 * W)) % W
    return float(hgt[i, j])


bridges = []
for r in ROADS:
    run = []
    for lo, la in r["pts"]:
        if lonlat_h(lo, la) < 0.6:
            run.append((lo, la))
        elif run:
            if len(run) > 1:
                bridges.append(run)
            run = []
print(f"  {len(bridges)} bridges")

if __name__ == "__main__":
    RENDER = True
else:
    RENDER = False
json.dump(dict(R=R, pois=[dict(id=p[0], name=p[1], lon=p[2], lat=p[3], r=p[4], tier=p[5], desc=p[6]) for p in POIS],
               caps=CAPS, capsules=CAPSULES, fjord=FJORD, canal=CANAL, ridges=RIDGES, roads=ROADS,
               bosses=dict(magma="volcano", rarebeard="cove", colossus="ashfall"), bunker="falls"),
          open(os.path.join(OUT, "globe.json"), "w"))

# ----------------------------------------------------------------------------------------------
# render: world map + two globe views
# ----------------------------------------------------------------------------------------------
print("render...")
gz, gx = np.gradient(hgt)
shade = np.clip(0.8 - gx * 0.06 + gz * 0.06, 0.45, 1.3)
deep, shallow = np.array([14, 52, 104]), np.array([48, 186, 196])
t = np.clip(-hgt / 22, 0, 1)[..., None]
water = shallow * (1 - t) + deep * t
sand, grass, jungle, rock, snow = map(np.array, ([232, 214, 164], [118, 186, 88], [52, 118, 60], [134, 124, 114], [236, 242, 246]))
jm = np.clip(1 - gdist(P, d3(-72, 12)) / 700, 0, 1)[..., None]
col = np.where((hgt < 2.6)[..., None], sand, grass * (1 - jm) + jungle * jm)
col = np.where((hgt > 170)[..., None], rock, col)
col = np.where(((hgt > 120) & (np.abs(LAT) > math.radians(60)))[..., None] | (hgt > 330)[..., None], snow, col)
col = np.where(land[..., None], col * shade[..., None], water)
base = np.clip(col, 0, 255).astype(np.uint8)

try:
    F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
    f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 15)
except OSError:
    F = f = ImageFont.load_default()

mp = Image.fromarray(base)
d = ImageDraw.Draw(mp)
xy = lambda lo, la: ((lo + 180) / 360 * W, (90 - la) / 180 * H)
for r in ROADS:
    pts = [xy(*p) for p in r["pts"]]
    seg = [pts[0]]
    for q in pts[1:]:
        if abs(q[0] - seg[-1][0]) > W / 2:  # wraps the date line
            d.line(seg, fill=(40, 40, 44), width=5); d.line(seg, fill=(251, 240, 0), width=2); seg = []
        seg.append(q)
    d.line(seg, fill=(40, 40, 44), width=5)
    d.line(seg, fill=(251, 240, 0), width=2)
for br in bridges:
    d.line([xy(*p) for p in br], fill=(255, 255, 255), width=6)
for i in range(-180, 181, 30):
    x, _ = xy(i, 0)
    d.line([(x, 0), (x, H)], fill=(255, 255, 255), width=1)
for i in range(-60, 61, 30):
    _, y = xy(0, i)
    d.line([(0, y), (W, y)], fill=(255, 255, 255), width=1)
for p in POIS:
    x, y = xy(p[2], p[3])
    c = (255, 70, 60) if p[0] in ("volcano", "cove", "ashfall") else (242, 194, 48) if p[0] == "falls" else (255, 255, 255)
    d.ellipse([x - 6, y - 6, x + 6, y + 6], fill=c, outline=(0, 0, 0), width=2)
    d.text((x, y - 18), p[1].upper(), fill=(255, 255, 255), font=F, anchor="mm", stroke_width=3, stroke_fill=(0, 0, 0))
d.rectangle([12, H - 112, 980, H - 12], fill=(0, 0, 0))
for k, line in enumerate(["RARIBLE PLANET - radius 1.7 km, 10.7 km around, walk all the way round",
                          f"{len(POIS)} locations, {len(ROADS)} roads over the hills, {len(bridges)} bridges across straits",
                          "Red: world bosses (keycards)   Yellow: keycard bunker + tank   White lines: bridges",
                          "The map wraps: the left edge continues on the right"]):
    d.text((24, H - 104 + k * 23), line, fill=(251, 240, 0) if k == 0 else (255, 255, 255), font=f)


def globe(center_lon, center_lat, size=760, tilt=0.0):
    yy, xx = np.mgrid[0:size, 0:size]
    u = (xx - size / 2) / (size / 2 * 0.96)
    v = -(yy - size / 2) / (size / 2 * 0.96)
    rr = u * u + v * v
    inside = rr <= 1
    z = np.sqrt(np.clip(1 - rr, 0, 1))
    # rotate view -> world
    cl, cb = math.radians(center_lon), math.radians(center_lat)
    fwd = np.array([math.cos(cb) * math.sin(cl), math.sin(cb), math.cos(cb) * math.cos(cl)])
    right = np.cross(np.array([0, 1, 0]), fwd); right /= np.linalg.norm(right)
    up = np.cross(fwd, right)
    wp = u[..., None] * right + v[..., None] * up + z[..., None] * fwd
    la_ = np.degrees(np.arcsin(np.clip(wp[..., 1], -1, 1)))
    lo_ = np.degrees(np.arctan2(wp[..., 0], wp[..., 2]))
    ii = np.clip(((90 - la_) / 180 * H).astype(int), 0, H - 1)
    jj = (((lo_ + 180) / 360 * W).astype(int)) % W
    img = np.array(mp)[ii, jj].astype(np.float32)
    light = np.clip(0.35 + 0.75 * (wp @ np.array([-0.5, 0.5, 0.7]) / 1.0), 0.25, 1.15)
    img = img * light[..., None]
    rim = np.clip((rr - 0.8) / 0.2, 0, 1)[..., None]
    img = img * (1 - rim * 0.35) + np.array([110, 170, 255]) * rim * 0.35
    out = np.where(inside[..., None], img, np.array([6, 10, 20]))
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


sheet = Image.new("RGB", (W, H + 800), (6, 10, 20))
sheet.paste(mp, (0, 0))
sheet.paste(globe(10, 15), (200, H + 20))
sheet.paste(globe(-170, -10), (1088, H + 20))
ds = ImageDraw.Draw(sheet)
ds.text((580, H + 785), "Front: Rarible City side", fill=(255, 255, 255), font=F, anchor="mm")
ds.text((1468, H + 785), "Back: Resort and Pirate Cove side", fill=(255, 255, 255), font=F, anchor="mm")
sheet.save(os.path.join(OUT, "globe_layout.png"))
print("land fraction", round(float(land.mean()), 2), "rim", round(rim, 1))
