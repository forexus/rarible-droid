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
# One urban planet: twenty districts on three land masses, joined by causeways and bridges. No mountains and
# no countryside: the land is the districts plus the built-up corridors between them, around an inland sea
# and three lakes. Every district is laid out on a real street plan from OpenStreetMap (osm_city.py).
POIS = [
    # id, name, lon, lat, radius m, tier, desc
    ("citycenter", "City Center", 0, 6, 380, 3, "Glass towers on a Manhattan grid. Ziplines between the roofs."),
    ("downtown", "Downtown", 26, 0, 340, 3, "High-rise canyon on the Chicago Loop plan. Elevators to the top."),
    ("party", "Party District", 10, -20, 280, 2, "Clubs, strip clubs and bars along the Reeperbahn."),
    ("highclass", "High Class Area", -24, 22, 300, 2, "Mansions behind hedges on the Beverly Hills flats."),
    ("university", "University Campus", 22, 28, 300, 2, "Lecture halls and dorms round the old yard."),
    ("harbour", "Harbour", -26, -10, 320, 2, "Warehouses on the quays of the old port."),
    ("industrial", "Industrial District", -10, -40, 320, 1, "Sheds, depots and factory halls."),
    ("command", "Command Center", 50, 18, 280, 4, "Government quarter. The keycard bunker is under the ministry."),
    ("overlook", "Overlook", 80, 36, 240, 2, "Hill quarter above the strait with a viewing terrace."),
    ("military", "Military Base", 100, 10, 320, 4, "Barracks, motor pool and hangars. The tank waits inside."),
    ("airfield", "Airfield", 126, 22, 340, 3, "Hangars and the control tower. Helicopters stand on the apron."),
    ("powerplant", "Power Plant", 128, -8, 280, 3, "Turbine halls and cooling towers by the reservoir."),
    ("quarry", "Quarry", 104, -22, 300, 2, "Mining town by the stone works."),
    ("radio", "Radio Station", 150, 6, 260, 3, "Broadcast studios under the mast."),
    ("observatory", "Observatory", 140, 44, 240, 4, "The dome on the park hill."),
    ("oldvillage", "Old Village", -66, 20, 260, 1, "Crooked medieval lanes inside the old wall."),
    ("fishing", "Fishing Village", -58, -12, 240, 1, "Gabled houses on the dyke."),
    ("farm", "Farm Fields", -88, -6, 300, 1, "Barns, sheds and glasshouses between the plots."),
    ("lighthouse", "Lighthouse", -96, 34, 220, 2, "Climb the lighthouse for a rare chest."),
    ("resort", "Holiday Beach Resort", -112, -28, 320, 3, "Hotel towers on the beach with rooftop helipads."),
]
PD = {p[0]: p for p in POIS}
# district: OpenStreetMap extract, height of its flat pad (m above the sea), service roads kept
DISTRICTS = dict(
    citycenter=dict(pad=7.0), downtown=dict(pad=7.0), party=dict(pad=6.5), highclass=dict(pad=9.0), university=dict(pad=8.0, service=1),
    harbour=dict(pad=5.0), industrial=dict(pad=6.0, service=1), command=dict(pad=8.0), overlook=dict(pad=20.0), military=dict(pad=8.0, service=1),
    airfield=dict(pad=7.0, service=1), powerplant=dict(pad=6.0, service=1), quarry=dict(pad=9.0), radio=dict(pad=8.0, service=1), observatory=dict(pad=16.0),
    oldvillage=dict(pad=8.0), fishing=dict(pad=4.5), farm=dict(pad=6.0, service=1), lighthouse=dict(pad=5.0), resort=dict(pad=4.5))
# lakes (lon, lat, radius): Mirror Lake, the Reservoir, Mill Lake
LAKES = [(33, 15, 120), (111, -7, 150), (-71, 1, 190)]

# the built-up corridors: every listed link is solid land or a short bridge
EDGES = [("citycenter", "downtown"), ("citycenter", "party"), ("citycenter", "highclass"), ("citycenter", "university"), ("citycenter", "harbour"),
         ("downtown", "party"), ("downtown", "university"), ("downtown", "command"), ("university", "command"), ("harbour", "industrial"),
         ("party", "industrial"), ("harbour", "highclass"), ("command", "overlook"), ("overlook", "military"), ("military", "airfield"),
         ("military", "quarry"), ("military", "powerplant"), ("airfield", "powerplant"), ("airfield", "observatory"), ("airfield", "radio"),
         ("powerplant", "radio"), ("powerplant", "quarry"), ("highclass", "oldvillage"), ("harbour", "fishing"), ("oldvillage", "fishing"),
         ("oldvillage", "farm"), ("fishing", "farm"), ("oldvillage", "lighthouse"), ("farm", "resort")]
# land: a cap under every district, a ring of shore round every lake, a strip along every link
CAPS = [(p[2], p[3], p[4] + 120) for p in POIS] + [(lo, la, r + 170) for lo, la, r in LAKES]
CAPSULES = [([(PD[a][2], PD[a][3]), (PD[b][2], PD[b][3])], 120) for a, b in EDGES]
FJORD, CANAL, RIDGES = [], [], []
RIM = 0.0


def terrain_at(P, crater=True):
    """terrain height (m above sea level) for unit directions P (...,3); also returns the land field"""
    field = np.full(P.shape[:-1], -1e9)
    for lo, la, r in CAPS:
        field = np.maximum(field, r - gdist(P, d3(lo, la)))
    for pts, w in CAPSULES:
        field = np.maximum(field, w - path_dist(P, pts))
    field = field + 38 * fbm(P, 5.0, 5, 1.0) + 12 * fbm(P, 14.0, 3, 9.0)
    for lo, la, r in LAKES:
        field = np.minimum(field, gdist(P, d3(lo, la)) - r + 10 * fbm(P, 12.0, 3, 5.0))
    land = field > 0
    din = np.clip(field, 0, None)
    # flat coastal plain: no hills, a metre or two of roll
    hgt = 2.0 + 4.5 * np.clip(din / 140, 0, 1) + 1.0 * fbm(P, 9.0, 4, 3.0) * np.clip(din / 160, 0, 1)
    for p in POIS:
        dp = gdist(P, d3(p[2], p[3]))
        k = np.clip(1 - (dp - (p[4] + 60)) / 170, 0, 1)
        hgt = hgt * (1 - k) + DISTRICTS[p[0]]["pad"] * k
    beach = np.clip(field / 30, 0, 1)
    hgt = np.where(field < 30, 0.5 + 2 * beach, hgt)
    depth = -2 - 30 * np.clip(-field / 400, 0, 1)
    hgt = np.where(land, hgt, depth)
    return hgt, field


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


# a denser network: every town also links to its nearest neighbours, so the roads form loops all over the map
N_MANUAL = len(EDGES)
_land = list(POIS)
_have = {frozenset(e) for e in EDGES}
for p in _land:
    near = sorted(((gdist(d3(p[2], p[3]), d3(q[2], q[3])), q[0]) for q in _land if q[0] != p[0]))
    for dist_, qid in near[:3]:
        if dist_ < 1000 and frozenset((p[0], qid)) not in _have:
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
               bosses={}, bunker="command", lakes=LAKES),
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
