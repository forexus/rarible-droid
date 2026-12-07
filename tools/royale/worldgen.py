#!/usr/bin/env python3
"""
Rarible Royale - world generator v2 (single source of truth for the map).

Builds the 6 km x 6 km island "Rarible Isle" (the playing field that sits on the planet) and writes:
  public/royale/heightmap.bin   uint16 RESxRES terrain heights (roads, pads and cuts baked in)
  public/royale/world.json      POIs, roads, bridges, every building box/stair/roof, loot, vehicles, bosses...
  public/royale/minimap.jpg     1024 px map used by the in-game minimap and the landing-zone picker
  tools/royale/out/map_topdown.png  annotated 2D design layout (the "2D layout -> 3D" source of truth)

Design (2D layout first, 3D generated from it):
  * a mountain spine runs across the north (Mint Ridge) with Mount Rare (520 m) and a live volcano
  * a sea fjord (Gas Fee Gorge) cuts north from the south coast to a waterfall; a river canal runs
    through Rarible City to the west coast - both force bridges
  * roads are routed with A* over the real terrain with a grade penalty, so they climb hills with
    switchbacks, cut through ridges, run on embankments and become bridges over gorges and water
  * 20+ building types (gable-roof houses, barns, silos, apartments, shops, warehouses, gas station,
    church, factory, glass towers dressed with the KitBash kit...) - every one enterable with stairs
    to every floor

Re-run after editing:  python3 tools/royale/worldgen.py
"""
import heapq, json, math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale"))
OUT = os.path.join(ROOT, "out")
os.makedirs(PUB, exist_ok=True)
os.makedirs(OUT, exist_ok=True)

SEED = 2026
rng = random.Random(SEED)
np.random.seed(SEED)

SIZE = 6000.0            # metres, map spans -3000..3000 on x (east) and z (south)
RES = 1025               # heightmap samples per side
CELL = SIZE / (RES - 1)  # ~5.86 m
HMIN, HMAX = -40.0, 620.0
PLANET_R = 30000.0       # radius of the planet the field sits on (visual curvature + globe)

# ----------------------------------------------------------------------------------------------
# palette (index -> colour, kind). kind: 0 solid, 1 glass facade, 2 emissive, 3 water, 4 brick,
# 5 wood siding, 6 corrugated metal, 7 roof tiles (sloped ramps render as roofs), 8 bridge deck,
# 9 plaster with windows
# ----------------------------------------------------------------------------------------------
PALETTE = [
    ("#bdb5a7", 0), ("#ece4d6", 9), ("#c46a43", 0), ("#dcc293", 9), ("#8fb3c4", 9), ("#9fbf8a", 9),
    ("#d9a39a", 9), ("#9c6b42", 5), ("#5e4029", 5), ("#8f877a", 0), ("#6f7f5a", 0), ("#646d75", 6),
    ("#55603d", 0), ("#4c5257", 0), ("#4f7f96", 1), ("#5a8a86", 1), ("#fbf000", 0), ("#c2443a", 0),
    ("#34363a", 0), ("#ff6a1a", 2), ("#7d4529", 6), ("#50565c", 0), ("#d9d9d6", 0), ("#e2b52e", 0),
    ("#dccb9a", 0), ("#577f4a", 0), ("#3fbfd0", 3), ("#8a857c", 0), ("#e6dcc4", 0), ("#57514b", 0),
    ("#454d51", 0), ("#b8322b", 0),
    # v2
    ("#9a4a36", 4), ("#b98b62", 4), ("#e8e2d4", 5), ("#7f9bb0", 5), ("#9b3328", 5), ("#8b9196", 6),
    ("#5f7d6a", 6), ("#b0553a", 7), ("#4a5058", 7), ("#4e6b50", 7), ("#3a3c40", 8), ("#c8402f", 0),
    ("#2f8f8a", 0), ("#e3c77a", 9), ("#6a6e73", 1), ("#ffd23a", 2), ("#c9c4b8", 8),
]
C = dict(concrete=0, white=1, terracotta=2, sandplaster=3, blue=4, green=5, pink=6, wood=7, darkwood=8,
         stone=9, moss=10, metal=11, army=12, roof=13, glass=14, glass2=15, yellow=16, red=17, asphalt=18,
         lava=19, rust=20, deck=21, hull=22, hazard=23, sand=24, pad=25, pool=26, floor=27, sail=28,
         rock=29, steel=30, lhred=31,
         brick=32, brick2=33, siding=34, sidingblue=35, barnred=36, corr=37, corrgreen=38,
         tile=39, slate=40, tilegreen=41, bridge=42, awning=43, awning2=44, plasteryellow=45, glass3=46,
         neon=47, bridgestone=48)

# ----------------------------------------------------------------------------------------------
# helpers
# ----------------------------------------------------------------------------------------------
gx = np.linspace(-SIZE / 2, SIZE / 2, RES)
X, Z = np.meshgrid(gx, gx)  # Z rows, X cols


def to_grid(x, z):
    return ((x + SIZE / 2) / CELL, (z + SIZE / 2) / CELL)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def fbm(octaves=6, base=24, seed=0):
    """value-noise fbm on the grid, returns about -1..1"""
    r = np.random.RandomState(seed)
    out = np.zeros((RES, RES), np.float32)
    amp, tot, n = 1.0, 0.0, base
    for _ in range(octaves):
        g = r.rand(n + 1, n + 1).astype(np.float32) * 2 - 1
        out += np.array(Image.fromarray(g).resize((RES, RES), Image.BICUBIC)) * amp
        tot += amp
        amp *= 0.5
        n *= 2
        if n > 512:
            break
    return out / tot


def sample(h, x, z):
    fx, fz = to_grid(x, z)
    ix, iz = int(np.clip(fx, 0, RES - 2)), int(np.clip(fz, 0, RES - 2))
    tx, tz = min(1, max(0, fx - ix)), min(1, max(0, fz - iz))
    a = h[iz, ix] * (1 - tx) + h[iz, ix + 1] * tx
    b = h[iz + 1, ix] * (1 - tx) + h[iz + 1, ix + 1] * tx
    return float(a * (1 - tz) + b * tz)


def window(x, z, r):
    fx, fz = to_grid(x, z)
    rr = r / CELL + 2
    x0, x1 = int(max(0, fx - rr)), int(min(RES, fx + rr + 1))
    z0, z1 = int(max(0, fz - rr)), int(min(RES, fz + rr + 1))
    return slice(z0, z1), slice(x0, x1)


def seg_dist(px, pz, pts):
    """distance from grid points to a polyline + the parameter t (0..1 along the whole line)"""
    best = np.full(px.shape, 1e9, np.float32)
    tpar = np.zeros(px.shape, np.float32)
    lens = [math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1)]
    tot = sum(lens)
    acc = 0.0
    for i in range(len(pts) - 1):
        (ax, az), (bx, bz) = pts[i], pts[i + 1]
        dx, dz = bx - ax, bz - az
        L2 = dx * dx + dz * dz + 1e-6
        t = np.clip(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1)
        d = np.sqrt((px - ax - t * dx) ** 2 + (pz - az - t * dz) ** 2)
        m = d < best
        best = np.where(m, d, best)
        tpar = np.where(m, (acc + t * lens[i]) / tot, tpar)
        acc += lens[i]
    return best, tpar


# ----------------------------------------------------------------------------------------------
# 1. the 2D layout: coastline, water channels, mountains, POIs
# ----------------------------------------------------------------------------------------------
print("layout + terrain...")
ang = np.arctan2(Z, X)
rad = np.sqrt(X ** 2 + Z ** 2)
coast_r = 2380 + 170 * np.sin(ang * 3 + 0.6) + 120 * np.sin(ang * 5 - 1.3) + 70 * np.sin(ang * 9 + 2.0)
coast_r = coast_r + 160 * fbm(5, 10, 11)
field = coast_r - rad
# stretch east-west a little and push a cape out at the north-west (lighthouse) and south-east (resort)
capen = fbm(4, 14, 77)
for cx, cz, r, k in [(-2250, -1950, 520, 1), (2150, 1750, 560, 1), (-2500, 2350, 230, 1), (2550, -350, 260, 1)]:
    rr_ = np.sqrt((X - cx) ** 2 + (Z - cz) ** 2)
    field = np.maximum(field, (r * (1 + 0.35 * capen + 0.12 * np.sin(np.arctan2(Z - cz, X - cx) * 4)) - rr_) * k)
# bays
BAYS = [(-1880, 1880, 400), (930, 2560, 270), (2450, 880, 300), (-2650, -700, 260)]
for cx, cz, r in BAYS:
    field = np.minimum(field, np.sqrt((X - cx) ** 2 + (Z - cz) ** 2) - r)
land = field > 0
din = ndimage.distance_transform_edt(land) * CELL
dout = ndimage.distance_transform_edt(~land) * CELL

n1 = fbm(7, 16, 3)
n2 = fbm(6, 40, 5)
ridge = 1 - np.abs(fbm(6, 12, 21))
H = 2.5 + 55 * smoothstep(40, 1500, din) + (n1 * 0.6 + n2 * 0.4) * (4 + 30 * smoothstep(60, 1300, din))
H = np.where(din < 40, 0.4 + 2.2 * smoothstep(0, 40, din), np.maximum(H, 0.4 + 2.2 * smoothstep(0, 40, din)))

# mountain spine across the north
SPINE = [(-2100, -1000), (-1300, -1350), (-500, -1050), (300, -950), (900, -900), (1300, -1300)]
dS, tS = seg_dist(X, Z, SPINE)
taper = smoothstep(15, 420, din)  # mountains fall to the sea through beaches, no sheer coastal walls
spineH = 230 + 120 * np.sin(np.clip((X + 2100) / 3400, 0, 1) * math.pi)
H += spineH * (1 - smoothstep(0, 700, dS)) ** 1.6 * (0.65 + 0.45 * ridge) * taper


def add_peak(cx, cz, height, radius, power=1.6):
    r = np.sqrt((X - cx) ** 2 + (Z - cz) ** 2) / radius * (1 + 0.18 * n1)
    return height * (1 - smoothstep(0.0, 1.0, r)) ** power


MRX, MRZ = 300.0, -950.0                     # Mount Rare
H += add_peak(MRX, MRZ, 210, 650, 1.4) * taper
VX, VZ = 1650.0, -1650.0                     # volcano
vol = add_peak(VX, VZ, 470, 950, 1.15) * smoothstep(10, 300, din)
H = np.where(land, np.maximum(H, H * 0.35 + vol + n1 * 14 * smoothstep(5, 60, vol)), H)
rV = np.sqrt((X - VX) ** 2 + (Z - VZ) ** 2)
RIM = float(H[(rV < 130) & (rV > 115)].mean())
LAVA_Y = RIM - 55
H = np.where(rV < 115, np.minimum(H, LAVA_Y - 4 + 50 * smoothstep(40, 115, rV)), H)
# central highlands the fjord cuts through
H += add_peak(250, 900, 85, 1100, 1.2) * taper
# east plateau (Ashfall Base)
AX, AZ = 1700.0, 620.0
dA = np.sqrt((X - AX) ** 2 + (Z - AZ) ** 2)
H = np.where(land, H * (1 - (1 - smoothstep(380, 700, dA))) + (118 + n2 * 3) * (1 - smoothstep(380, 700, dA)), H)
H += add_peak(AX, AZ, 40, 760, 2.5) * land * 0  # keep flat top

# fjord (sea channel) from the south coast to a waterfall at its head
FJORD = [(420, 3000), (520, 2550), (360, 2150), (400, 1750), (230, 1380), (250, 980), (90, 560)]
dF, tF = seg_dist(X, Z, FJORD)
fw = 160 - 80 * np.clip((2900 - Z) / 2350, 0, 1)
fjord_k = 1 - smoothstep(fw * 0.5, fw * 0.5 + 70, dF)
H = H * (1 - fjord_k) + (-7 + 6 * smoothstep(fw * 0.25, fw * 0.5, dF)) * fjord_k
FJ_HEAD = FJORD[-1]
# river canal through the city to the west coast
RIVER = [(-3000, 160), (-2550, 110), (-2200, -7.5), (-1960, -7.5), (-1040, -7.5), (-900, -60)]
dR, tR = seg_dist(X, Z, RIVER)
in_city = (X > -2000) & (X < -1000)
rw = np.where(in_city, 44.0, 64 - 20 * np.clip((X + 3000) / 1000, 0, 1))
bank = np.where(in_city, 4.0, 36.0)   # the city stretch is a straight canal with quay walls
riv_k = (1 - smoothstep(rw * 0.5, rw * 0.5 + bank, dR)) * (1 - smoothstep(-1000, -880, X))
H = H * (1 - riv_k) + (-3.5 + 2.5 * smoothstep(rw * 0.35, rw * 0.5, dR)) * riv_k
# ocean floor
depth = -1.5 - 38 * smoothstep(0, 520, dout) ** 0.8 + n2 * 2
reef = np.zeros_like(H)
for rx, rz in [(2150, 1750), (-2500, 2350), (930, 2560), (2550, -350), (-2250, -1950)]:
    reef = np.maximum(reef, np.exp(-((X - rx) ** 2 + (Z - rz) ** 2) / (2 * 420.0 ** 2)))
depth = depth * (1 - 0.85 * reef) + reef * (np.abs(n1) * -1.4)
water0 = (~land) | (fjord_k > 0.6) | (riv_k > 0.6)
H = np.where(land, H, np.minimum(depth, -0.6))
land = H > 0.2
din = ndimage.distance_transform_edt(land) * CELL
dout = ndimage.distance_transform_edt(~land) * CELL

# ----------------------------------------------------------------------------------------------
# 2. POIs (+ flat pads)
# ----------------------------------------------------------------------------------------------
POIS = []


def poi(pid, name, x, z, r, tier, pad=None, desc="", blend=1.6):
    POIS.append(dict(id=pid, name=name, x=round(x), z=round(z), r=r, tier=tier, desc=desc))
    if pad is not None:
        sl = window(x, z, r * blend)
        d = np.sqrt((X[sl] - x) ** 2 + (Z[sl] - z) ** 2)
        k = 1 - smoothstep(r * 0.8, r * blend, d)
        keepw = H[sl] < 0.2  # don't fill rivers / sea
        H[sl] = np.where(keepw, H[sl], H[sl] * (1 - k) + pad * k)
    return POIS[-1]


CITY = poi("city", "Primal City", -1500, 220, 560, 2, 7.5, "Neon towers along the canal. Rooftops hold legendary drops.", 1.45)
poi("port", "Port Town", -1650, 1500, 330, 1, 5.5, "Brick warehouses, gabled houses and the harbour.")
poi("farms", "Floor Price Farms", -560, 1450, 420, 1, 24, "Barns, silos and open fields. Long sightlines.")
poi("ridge", "Ridgeview", -620, -330, 270, 2, None, "Hill village with a church tower over the valley.")
poi("observatory", "Mount Rare", MRX, MRZ, 200, 4, None, "Observatory on the summit. Legendary roof drop.")
poi("volcano", "Volcano Peak", VX, VZ, 330, 3, None, "Research station on the rim. Boss: Magma Warden.")
poi("falls", "Gorge Falls", FJ_HEAD[0] + 30, FJ_HEAD[1] - 140, 240, 3, None, "Keycard bunker beside the waterfall. The tank waits inside.")
poi("ashfall", "Ashfall Base", AX, AZ, 400, 3, None, "Burning plateau base. Boss: Iron Colossus.")
poi("cove", "Pirate Cove", 1180, 2280, 300, 2, None, "Docks and galleons. Boss: Captain Rarebeard.")
poi("gasworks", "Gas Works", 1150, 1380, 330, 2, 32, "Refinery, tanks and a factory hall.")
poi("resort", "Sunset Resort", 2150, 1750, 380, 3, 6, "Hotel tower with a rooftop helicopter.")
poi("lighthouse", "Lighthouse Point", -2280, -1980, 260, 2, 7, "Climb the lighthouse for a rare chest.")
poi("temple", "Jungle Temple", -1550, -1050, 360, 3, None, "Stone temples and pillars deep in the jungle.")
poi("bridge", "Gas Fee Bridge", 250, 1600, 200, 2, None, "The high bridge over the fjord.")
poi("carrier", "Carrier Strike", 2680, -380, 260, 4, None, "Aircraft carrier. The Apache waits on deck.")
poi("smuggler", "Smuggler's Rock", -2500, 2350, 200, 2, None, "Smuggler shacks on a rocky islet.")
poi("mintbay", "Mint Bay", -350, -2150, 280, 1, 9, "Fishing village on the quiet north shore.")
poi("radar", "Radar Hill", 820, -2050, 220, 3, None, "Radar domes and a comms mast. Great sniper perch.")

# ----------------------------------------------------------------------------------------------
# 3. roads: A* over the terrain with a grade penalty (switchbacks, cuts, embankments, bridges)
# ----------------------------------------------------------------------------------------------
print("roads...")
ST = 3                                   # A* grid stride (cells) -> ~17.6 m
HS = H[::ST, ::ST].copy()
NS = HS.shape[0]
SCELL = CELL * ST
road_bonus = np.zeros((NS, NS), bool)
NB = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1),
      (2, 1), (2, -1), (-2, 1), (-2, -1), (1, 2), (1, -2), (-1, 2), (-1, -2)]
NBL = [math.hypot(a, b) * SCELL for a, b in NB]
GMAX = 0.11


def astar(a, b):
    (ax, az), (bx, bz) = a, b
    s = (int(round((az + SIZE / 2) / SCELL)), int(round((ax + SIZE / 2) / SCELL)))
    t = (int(round((bz + SIZE / 2) / SCELL)), int(round((bx + SIZE / 2) / SCELL)))
    g = {s: 0.0}
    came = {}
    hq = [(0.0, s)]
    tz, tx = t
    closed = set()
    while hq:
        _, cur = heapq.heappop(hq)
        if cur == t:
            break
        if cur in closed:
            continue
        closed.add(cur)
        cz, cx = cur
        h0 = HS[cz, cx]
        g0 = g[cur]
        for (dx, dz), L in zip(NB, NBL):
            nz, nx = cz + dz, cx + dx
            if not (1 <= nz < NS - 1 and 1 <= nx < NS - 1):
                continue
            h1 = HS[nz, nx]
            if h1 < -25:
                continue  # open ocean
            water = h1 < 0.6 or h0 < 0.6
            gr = abs(h1 - h0) / L
            c = L * (1 + (gr / 0.12) ** 2)
            if gr > 0.3:
                c *= 12
            if water:
                c = L * 7.0
            if road_bonus[nz, nx]:
                c *= 0.45
            ng = g0 + c
            nk = (nz, nx)
            if ng < g.get(nk, 1e18):
                g[nk] = ng
                came[nk] = cur
                heapq.heappush(hq, (ng + math.hypot(nz - tz, nx - tx) * SCELL, nk))
    path = [t]
    while path[-1] in came:
        path.append(came[path[-1]])
    path.reverse()
    return [((p[1] * SCELL) - SIZE / 2, (p[0] * SCELL) - SIZE / 2) for p in path]


def chaikin(pts, it=3):
    for _ in range(it):
        out = [pts[0]]
        for i in range(len(pts) - 1):
            (ax, az), (bx, bz) = pts[i], pts[i + 1]
            out.append((ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25))
            out.append((ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75))
        out.append(pts[-1])
        pts = out
    return pts


def resample(pts, step=8.0):
    a = np.array(pts, np.float64)
    seg = np.hypot(*(a[1:] - a[:-1]).T)
    cum = np.concatenate([[0], np.cumsum(seg)])
    if cum[-1] < step:
        return [tuple(a[0]), tuple(a[-1])]
    n = max(2, int(round(cum[-1] / step)) + 1)
    s = np.linspace(0, cum[-1], n)
    return list(zip(np.interp(s, cum, a[:, 0]), np.interp(s, cum, a[:, 1])))


def P_(pid):
    p = next(q for q in POIS if q["id"] == pid)
    return (p["x"], p["z"])


# city grid (straight streets), laid first so other roads join it
CX0, CX1, CZ0, CZ1 = -1960.0, -1040.0, -180.0, 620.0
CSTEP = 115.0
city_xs = list(np.arange(CX0, CX1 + 1, CSTEP))
city_zs = list(np.arange(CZ0, CZ1 + 1, CSTEP))
ROUTES = []  # (polyline, width, kind)
for x in city_xs:
    ROUTES.append(([(x, CZ0), (x, CZ1)], 13.0, "street"))
for z in city_zs:
    ROUTES.append(([(CX0, z), (CX1, z)], 13.0, "street"))
for pts, w, k in ROUTES:
    for x, z in resample(pts, SCELL / 2):
        iz, ix = int(round((z + SIZE / 2) / SCELL)), int(round((x + SIZE / 2) / SCELL))
        road_bonus[iz, ix] = True

EDGES = [
    ("city", "port", 12), ("city", "temple", 10), ("temple", "lighthouse", 10), ("city", "ridge", 12),
    ("ridge", "observatory", 9), ("ridge", "falls", 10), ("city", "farms", 12), ("port", "farms", 11),
    ("farms", "bridge", 12), ("bridge", "gasworks", 12), ("gasworks", "cove", 11), ("gasworks", "resort", 12),
    ("gasworks", "ashfall", 12), ("ashfall", "volcano", 10), ("falls", "ashfall", 11), ("observatory", "volcano", 9),
    ("resort", "ashfall", 10), ("mintbay", "temple", 10), ("mintbay", "radar", 10), ("radar", "volcano", 9),
    ("mintbay", "observatory", 9),
]
# endpoints nudged to sensible spots (city edge, plateau rim road...)
ENDS = {"city": (-1040, 220), "bridge": (250, 1600), "volcano": (VX - 180, VZ + 160), "observatory": (MRX + 40, MRZ + 60),
        "falls": (FJ_HEAD[0] + 120, FJ_HEAD[1] - 120), "cove": (1150, 2180)}
def on_land(p, min_h=3.0):
    x, z = p
    if sample(H, x, z) >= min_h:
        return p
    for r in range(10, 600, 10):
        for k in range(16):
            a = k / 16 * math.tau
            if sample(H, x + math.cos(a) * r, z + math.sin(a) * r) >= min_h:
                return (x + math.cos(a) * r, z + math.sin(a) * r)
    return p


for a, b, w in EDGES:
    pa, pb = on_land(ENDS.get(a, P_(a))), on_land(ENDS.get(b, P_(b)))
    if a == "city" and b in ("port", "farms"):
        pa = (-1500, CZ1)
    if a == "city" and b == "temple":
        pa = (-1500, CZ0)
    path = [pa] + astar(pa, pb)[1:-1] + [pb]  # exact endpoints so roads meet the streets they join
    for x, z in path:
        iz, ix = int(round((z + SIZE / 2) / SCELL)), int(round((x + SIZE / 2) / SCELL))
        road_bonus[max(0, iz - 1):iz + 2, max(0, ix - 1):ix + 2] = True
    ROUTES.append((path, float(w), "road"))
    print(f"  {a} -> {b}: {len(path)} nodes")

ROADS = []
BOXES = []   # x,y,z,sx,sy,sz,col
RAMPS = []   # ax,ay,az,bx,by,bz,width,col
DOORS = []
FEATURES = []
BRIDGES = []
road_mask = np.zeros((RES, RES), bool)

from scipy.spatial import cKDTree
laid = []  # (x, z, y) of every road sample already built: junctions snap to them


def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0]), np.array(pts[-1])
    ab = b - a
    L = np.linalg.norm(ab) + 1e-9
    d = [abs(ab[0] * (p[1] - a[1]) - ab[1] * (p[0] - a[0])) / L for p in pts[1:-1]]
    i = int(np.argmax(d)) + 1
    if d[i - 1] > eps:
        return rdp(pts[:i + 1], eps)[:-1] + rdp(pts[i:], eps)
    return [pts[0], pts[-1]]


def smooth_bends(pts, it=5):
    # drop the grid zig-zags A* leaves (RDP), then round the bends (Chaikin) so the ribbon never folds
    if it == 0:
        return pts
    return chaikin(rdp(list(pts), 32.0), it)


for pts, w, kind in ROUTES:
    sp = resample(smooth_bends(pts, 0 if kind == "street" else 5), 8.0)
    if len(sp) < 3:
        continue
    hs = np.array([sample(H, x, z) for x, z in sp])
    if kind == "street":
        ys = np.maximum(hs, 0.0)
        ys = np.convolve(np.pad(ys, 12, mode="edge"), np.ones(25) / 25, mode="same")[12:-12]
        ys = np.where(hs < 1.0, np.maximum(ys, 7.0), ys)
    else:
        # close narrow dips (rivers, gorges, fjord) so the deck spans them, keep broad valleys, then smooth
        tgt = np.where(hs < 1.0, 7.5, hs)
        cl = ndimage.grey_closing(tgt, size=31, mode="nearest")
        k = 5
        ys = np.convolve(np.pad(cl, k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), mode="same")[k:-k]
        ys = np.maximum(ys, np.where(hs < 1.0, 7.0, 0.8))
    # junctions: where this road meets one already built, take its height (blended over ~50 m)
    if laid:
        L_ = np.array(laid)
        tree = cKDTree(L_[:, :2])
        dd, ii = tree.query(np.array(sp), k=1)
        wj = np.clip(1 - (dd - w * 0.5) / 10.0, 0, 1)
        snap = L_[ii, 2]
        kmix = np.zeros(len(sp))
        for j in np.nonzero(wj > 0)[0]:
            lo_, hi_ = max(0, j - 6), min(len(sp), j + 7)
            idx = np.arange(lo_, hi_)
            kmix[idx] = np.maximum(kmix[idx], wj[j] * (1 - np.abs(idx - j) / 7.0))
        target = ys.copy()
        for j in np.nonzero(kmix > 0)[0]:
            # nearest snapped neighbour's height for the blend zone
            near = np.nonzero(wj > 0)[0]
            jj = near[np.argmin(np.abs(near - j))]
            target[j] = snap[jj]
        ys = ys * (1 - kmix) + target * kmix
    gap = ys - hs
    bridge = (gap > 6.0) & ((hs < 0.8) | (gap > 14.0))
    bridge = ndimage.binary_closing(bridge, iterations=2)
    bridge = ndimage.binary_dilation(bridge, iterations=1) & (gap > 2.5)
    for i in range(len(sp) - 1):
        (ax, az), (bx, bz) = sp[i], sp[i + 1]
        if bridge[i] and bridge[i + 1]:
            continue
        sl = window((ax + bx) / 2, (az + bz) / 2, math.hypot(bx - ax, bz - az) / 2 + w + 22)
        px, pz = X[sl], Z[sl]
        dx, dz = bx - ax, bz - az
        L2 = dx * dx + dz * dz + 1e-6
        t = np.clip(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1)
        d = np.sqrt((px - ax - t * dx) ** 2 + (pz - az - t * dz) ** 2)
        y = ys[i] * (1 - t) + ys[i + 1] * t - 0.05
        cut = H[sl] > y  # cuttings get steeper side slopes than embankments
        kk = np.where(cut, 1 - smoothstep(w / 2 + 1.5, w / 2 + 10, d), 1 - smoothstep(w / 2 + 1.5, w / 2 + 20, d))
        H[sl] = np.where(kk > 0, H[sl] * (1 - kk) + y * kk, H[sl])
        road_mask[sl] |= d < w / 2 + 2
    # bridges: walkable deck ramps, piers, railing posts, and a visual rail/cable feature
    i = 0
    while i < len(sp) - 1:
        if not (bridge[i] or bridge[i + 1]):
            i += 1
            continue
        j = i
        while j < len(sp) - 1 and (bridge[j] or bridge[j + 1]):
            j += 1
        seg = list(range(max(0, i - 1), min(len(sp), j + 2)))
        deck = []
        for a_, b_ in zip(seg[:-1], seg[1:]):
            (ax, az), (bx, bz) = sp[a_], sp[b_]
            RAMPS.append([ax, ys[a_] - 0.05, az, bx, ys[b_] - 0.05, bz, w + 1.5, C["bridge"]])
            deck.append([round(ax, 1), round(float(ys[a_]), 2), round(az, 1)])
        deck.append([round(sp[seg[-1]][0], 1), round(float(ys[seg[-1]]), 2), round(sp[seg[-1]][1], 1)])
        maxgap = float(max(ys[k_] - hs[k_] for k_ in seg))
        for n_, k_ in enumerate(seg):
            x, z = sp[k_]
            gap = ys[k_] - hs[k_]
            if n_ % 4 == 2 and gap > 3:
                base = max(hs[k_], -8.0) - 2
                top = ys[k_] - 0.6
                s = 2.2 if maxgap < 40 else 4.0
                BOXES.append([x, (base + top) / 2, z, s, top - base, s, C["bridgestone"]])
            if k_ + 1 < len(sp) and n_ % 1 == 0:
                tx_, tz_ = sp[min(len(sp) - 1, k_ + 1)][0] - x, sp[min(len(sp) - 1, k_ + 1)][1] - z
                L = math.hypot(tx_, tz_) or 1
                nx_, nz_ = -tz_ / L * (w / 2 + 0.55), tx_ / L * (w / 2 + 0.55)
                for sgn in (-1, 1):
                    BOXES.append([x + nx_ * sgn, ys[k_] + 0.5, z + nz_ * sgn, 0.3, 1.1, 0.3, C["steel"]])
        BRIDGES.append(dict(w=w + 1.5, pts=deck, big=maxgap > 40, span=round(float(len(seg) * 8), 1)))
        i = j + 1
    pieces = [list(range(len(sp)))]
    if laid and kind == "road":
        dd2, _ = cKDTree(np.array(laid)[:, :2]).query(np.array(sp), k=1)
        over = dd2 < w * 0.6
        pieces, cur = [], []
        for i_ in range(len(sp)):
            if not over[i_]:
                if not cur and i_ > 0:
                    cur.append(i_ - 1)  # start on the road it leaves
                cur.append(i_)
            elif cur:
                cur.append(i_)  # end on the road it joins
                pieces.append(cur)
                cur = []
        if cur:
            pieces.append(cur)
    for pc in pieces:
        if len(pc) >= 2:
            ROADS.append(dict(w=w, kind=kind, pts=[[round(sp[i_][0], 1), round(float(ys[i_]), 2), round(sp[i_][1], 1)] for i_ in pc]))
    laid.extend((x, z, float(y)) for (x, z), y in zip(sp, ys))

# final pass: press every road corridor to its exact height. Each terrain cell takes the height of
# the NEAREST road sample, so neighbouring switchback legs split the ground between them instead of
# one leg burying the other.
dense = []
for r in ROADS:
    P_ = r["pts"]
    for i in range(len(P_) - 1):
        ax, ay, az = P_[i]
        bx, by, bz = P_[i + 1]
        if sample(H, ax, az) < ay - 2.5 and sample(H, bx, bz) < by - 2.5:
            continue  # bridge span: leave the ground below alone
        n = max(1, int(math.hypot(bx - ax, bz - az) / 2))
        for t in np.linspace(0, 1, n, endpoint=False):
            dense.append((ax + (bx - ax) * t, az + (bz - az) * t, ay + (by - ay) * t, r["w"]))
dense = np.array(dense)
dtree = cKDTree(dense[:, :2])
corr = np.zeros((RES, RES), bool)
for x, z, y, w in dense[::3]:
    sl = window(x, z, w / 2 + 6)
    corr[sl] |= (X[sl] - x) ** 2 + (Z[sl] - z) ** 2 < (w / 2 + 4.5) ** 2
ci = np.nonzero(corr)
dd, ii = dtree.query(np.stack([X[ci], Z[ci]], -1), k=1)
ok = dd < dense[ii, 3] / 2 + 4.5
H[ci[0][ok], ci[1][ok]] = dense[ii[ok], 2] - 0.1

# stamp every road sample (bridges included) so nothing grows or gets built on a road or deck
for r in ROADS:
    for x, y, z in r["pts"]:
        sl = window(x, z, r["w"] / 2 + 6)
        road_mask[sl] |= (X[sl] - x) ** 2 + (Z[sl] - z) ** 2 < (r["w"] / 2 + 4) ** 2
road_dist = ndimage.distance_transform_edt(~road_mask) * CELL
print(f"  {len(ROADS)} roads, {len(BRIDGES)} bridges, {sum(len(r['pts']) for r in ROADS) * 8 / 1000:.1f} km")

# quay walls along the city canal (between the street bridges)
for sgn in (-1, 1):
    zq = -7.5 + sgn * 22.6
    xs_ = [CX0] + [x for x in city_xs[1:-1]] + [CX1]
    for xa, xb in zip(xs_[:-1], xs_[1:]):
        x0_, x1_ = xa + 8, xb - 8
        BOXES.append([(x0_ + x1_) / 2, 1.75, zq, x1_ - x0_, 10.5, 1.4, C["stone"]])
        BOXES.append([(x0_ + x1_) / 2, 7.15, zq, x1_ - x0_, 0.3, 1.8, C["concrete"]])
for x in city_xs:  # keep the pad flat at the quays
    pass

# ----------------------------------------------------------------------------------------------
# 4. buildings
# ----------------------------------------------------------------------------------------------
print("buildings...")
BUILDINGS = []
LOOT = []      # x,y,z,tier,kind  (kind 0 floor loot, 1 chest, 2 ammo)
footprints = []
T = 0.3
SLAB = 0.3


def rot_xz(lx, lz, r):
    c, s = [(1, 0), (0, 1), (-1, 0), (0, -1)][r]
    return c * lx + s * lz, -s * lx + c * lz


class B:
    """building builder in local space -> world boxes"""

    def __init__(self, x, z, base, rot):
        self.x, self.z, self.base, self.rot = x, z, base, rot
        self.b0 = len(BOXES)
        self.r0 = len(RAMPS)

    def box(self, lx0, ly0, lz0, lx1, ly1, lz1, col):
        cx, cz = rot_xz((lx0 + lx1) / 2, (lz0 + lz1) / 2, self.rot)
        sx, sz = abs(lx1 - lx0), abs(lz1 - lz0)
        if self.rot % 2:
            sx, sz = sz, sx
        BOXES.append([self.x + cx, self.base + (ly0 + ly1) / 2, self.z + cz, sx, abs(ly1 - ly0), sz, col])
        return len(BOXES) - 1

    def ramp(self, ax, ay, az, bx, by, bz, w, col):
        a = rot_xz(ax, az, self.rot)
        b = rot_xz(bx, bz, self.rot)
        RAMPS.append([self.x + a[0], self.base + ay, self.z + a[1], self.x + b[0], self.base + by, self.z + b[1], w, col])

    def loot(self, lx, ly, lz, tier, kind=0):
        p = rot_xz(lx, lz, self.rot)
        LOOT.append([round(self.x + p[0], 2), round(self.base + ly + 0.05, 2), round(self.z + p[1], 2), int(min(4, tier)), kind])

    def world(self, lx, lz):
        p = rot_xz(lx, lz, self.rot)
        return self.x + p[0], self.z + p[1]


def building(kind, x, z, w, d, floors, rot, tier, poi_id, wall, slab=C["floor"], roof=C["roof"], fh=3.6,
             helipad=False, trim=None, chest_p=0.35, gable=None, awning=None, balcony=False):
    """Fully enterable building: door(s), switch-back stairs on every floor, walkable flat roof or a
    gable roof (roof col = gable tiles) over an attic the stairs reach."""
    fp = [sample(H, *B(x, z, 0, rot).world(lx, lz)) for lx in (-w / 2, 0, w / 2) for lz in (-d / 2, 0, d / 2)]
    base = max(fp) + 0.25
    b = B(x, z, base, rot)
    top = floors * fh
    # the stair always fits the house: in a narrow one the flights get steeper and the landing shorter, in a shallow one
    # the lanes get narrower, so no flight ever runs into a wall
    sw = max(0.9, min(1.6, (d - 2 * T - 2.2) / 2))
    land = 1.7 if w >= 2 * T + 1.7 + fh * 1.55 + 1.25 else max(0.95, min(1.7, (w - 2 * T - fh * 1.0) / 2))
    L = max(1.8, min(fh * 1.55, w - 2 * T - land - max(1.05, min(1.25, land))))
    x0 = -w / 2 + T + land
    zA1 = d / 2 - T
    zA0 = zA1 - sw
    zB0 = zA0 - sw
    b.box(-w / 2, -6, -d / 2, w / 2, 0, d / 2, C["concrete"] if wall not in (C["wood"], C["darkwood"], C["barnred"]) else C["darkwood"])
    for k in range(1, floors + 1):
        y = k * fh
        sc = slab if (k < floors or gable is not None) else roof
        b.box(-w / 2 + T, y - SLAB, -d / 2 + T, x0, y, d / 2 - T, sc)
        b.box(x0 + L, y - SLAB, -d / 2 + T, w / 2 - T, y, d / 2 - T, sc)
        b.box(x0, y - SLAB, -d / 2 + T, x0 + L, y, zB0, sc)
    b.box(-w / 2 + T, -0.02, -d / 2 + T, w / 2 - T, 0.0, d / 2 - T, slab)
    for k in range(floors):
        y0, y1 = k * fh, (k + 1) * fh
        if k % 2 == 0:
            b.ramp(x0, y0, (zA0 + zA1) / 2, x0 + L, y1, (zA0 + zA1) / 2, sw, C["concrete"])
        else:
            b.ramp(x0 + L, y0, (zB0 + zA0) / 2, x0, y1, (zB0 + zA0) / 2, sw, C["concrete"])
    H_ = top + (0.3 if gable is not None else 1.1)
    # the stair core: a wall between the stair and the rooms, a spine between the two lanes, and a guard rail across
    # the closed end of the well on every floor. You enter and leave the stair at its ends and cannot fall into it.
    RAIL, WT = 1.1, 0.12
    core_top = top + (RAIL if gable is None else 0.25)
    b.box(x0, 0, zB0 - WT, x0 + L, core_top, zB0, wall)
    b.box(x0, 0, zA0 - WT / 2, x0 + L, core_top, zA0 + WT / 2, wall)
    for k in range(1, floors + 1):
        y = k * fh
        open_end = x0 + L if (k - 1) % 2 == 0 else x0
        closed = x0 if (k - 1) % 2 == 0 else x0 + L
        b.box(closed - WT / 2, y, zB0, closed + WT / 2, y + RAIL, zA1, C["steel"])
        if k == floors:
            # top landing: the lane the last flight does not use is an open shaft: rail its end too
            za, zb = (zB0, zA0) if (k - 1) % 2 == 0 else (zA0, zA1)
            b.box(open_end - WT / 2, y, za, open_end + WT / 2, y + RAIL, zb, C["steel"])
    # rooms: partition walls with a doorway on every floor (not in halls, and not across the front door)
    if kind not in ("barn", "warehouse", "hangar", "factory", "church", "watch", "shack", "hut", "lighthouse", "observatory", "bunker") and w >= 13:
        lr = type(rng)(int(abs(x) * 131 + abs(z) * 71 + w * 977 + d * 311))
        xs = []
        xx = x0 + L + lr.uniform(3.2, 4.6)
        while xx < w / 2 - T - 3.0:
            xs.append((xx, -d / 2 + T, d / 2 - T))
            xx += lr.uniform(5.5, 8.0)
        if L > 5.0 and zB0 - WT - (-d / 2 + T) >= 3.6:
            xs.append((x0 + L * lr.uniform(0.35, 0.65), -d / 2 + T, zB0 - WT))
        door_w, door_h = 1.3, min(2.3, fh - 0.5)
        front_dx = 0.0
        for k in range(min(floors, 12)):
            y0_ = k * fh
            for px, z0_, z1_ in xs:
                if z1_ - z0_ < door_w + 1.2:
                    continue
                gz = lr.uniform(z0_ + 0.5, z1_ - 0.5 - door_w)
                b.box(px - WT / 2, y0_, z0_, px + WT / 2, y0_ + fh - SLAB, gz, wall)
                b.box(px - WT / 2, y0_, gz + door_w, px + WT / 2, y0_ + fh - SLAB, z1_, wall)
                b.box(px - WT / 2, y0_ + door_h, gz, px + WT / 2, y0_ + fh - SLAB, gz + door_w, wall)
    dw = 1.8
    dh = min(2.6, fh - 0.4)
    b.box(-w / 2, 0, d / 2 - T, w / 2, H_, d / 2, wall)
    b.box(-w / 2, 0, -d / 2, -w / 2 + T, H_, d / 2 - T, wall)
    b.box(w / 2 - T, 0, -d / 2, w / 2, H_, d / 2 - T, wall)
    dx = rng.uniform(-w / 4, w / 4) if w > 12 else 0.0
    if kind in ("barn", "warehouse", "hangar", "factory", "church"):
        dw = min(w * 0.4, 5.0)
        dh = min(fh * 0.85, 4.8)
        dx = 0.0
    b.box(-w / 2 + T, 0, -d / 2, dx - dw / 2, H_, -d / 2 + T, wall)
    b.box(dx + dw / 2, 0, -d / 2, w / 2 - T, H_, -d / 2 + T, wall)
    b.box(dx - dw / 2, dh, -d / 2, dx + dw / 2, H_, -d / 2 + T, wall)
    if w >= 16:
        idx = len(BOXES) - 4
        BOXES.pop(idx)
        b.box(w / 2 - T, 0, -d / 2, w / 2, H_, -1.0, wall)
        b.box(w / 2 - T, 0, 1.0, w / 2, H_, d / 2 - T, wall)
        b.box(w / 2 - T, dh, -1.0, w / 2, H_, 1.0, wall)
    if gable is not None:
        # gable along the building's width (ridge parallel to x): two roof ramps + stepped gable ends
        ov = 0.6
        pitch = 0.55 if kind != "warehouse" else 0.25
        rise = (d / 2 + ov) * pitch
        y0 = H_ - ov * pitch
        b.ramp(0, y0, -d / 2 - ov, 0, y0 + rise, 0, w + 2 * ov, gable)
        b.ramp(0, y0, d / 2 + ov, 0, y0 + rise, 0, w + 2 * ov, gable)
        steps = 4
        for s_ in range(steps):
            hz = (d / 2) * (1 - (s_ + 0.5) / steps)
            ya, yb = H_ + rise * s_ / steps, H_ + rise * (s_ + 1) / steps - 0.15
            if yb - ya > 0.2:
                b.box(-w / 2, ya, -hz, -w / 2 + T, yb, hz, wall)
                b.box(w / 2 - T, ya, -hz, w / 2, yb, hz, wall)
    elif trim is not None and not globals().get("NO_DECOR"):
        y0, y1 = top + 1.1, top + 1.35
        b.box(-w / 2 - 0.15, y0, -d / 2 - 0.15, w / 2 + 0.15, y1, -d / 2 + T + 0.05, trim)
        b.box(-w / 2 - 0.15, y0, d / 2 - T - 0.05, w / 2 + 0.15, y1, d / 2 + 0.15, trim)
        b.box(-w / 2 - 0.15, y0, -d / 2 + T + 0.05, -w / 2 + T + 0.05, y1, d / 2 - T - 0.05, trim)
        b.box(w / 2 - T - 0.05, y0, -d / 2 + T + 0.05, w / 2 + 0.15, y1, d / 2 - T - 0.05, trim)
    if awning is not None and not globals().get("NO_DECOR"):  # shop-front awning over the door
        b.box(-w / 2 + 0.5, dh + 0.25, -d / 2 - 2.2, w / 2 - 0.5, dh + 0.45, -d / 2, awning)
    if balcony and floors > 2 and not globals().get("NO_DECOR"):
        for k in range(1, floors):
            if k % 2 == 0:
                continue
            y = k * fh
            b.box(-w / 4, y - 0.25, -d / 2 - 1.4, w / 4, y, -d / 2, C["concrete"])
            b.box(-w / 4, y, -d / 2 - 1.45, w / 4, y + 1.0, -d / 2 - 1.3, C["steel"])
    for k in range(floors):
        y = k * fh
        if rng.random() < 0.8:
            b.loot(rng.uniform(-w / 2 + 1.5, w / 2 - 1.5), y, rng.uniform(-d / 2 + 1.4, zB0 - 1.0), tier)
        if w > 11 and rng.random() < 0.6:
            cx = rng.uniform(x0 + L + 0.8, w / 2 - 1.5) if x0 + L + 2 < w / 2 else 0
            cz = rng.uniform(-d / 2 + 1.5, zB0 - 1.2)
            b.box(cx - 0.6, y, cz - 0.6, cx + 0.6, y + 1.1, cz + 0.6, C["wood"])
            b.loot(cx, y + 1.1, cz, tier)
    if rng.random() < chest_p:
        b.loot(rng.uniform(-w / 2 + 1.5, w / 2 - 1.5), rng.randrange(floors) * fh, -d / 2 + 1.2, tier, 1)
    roof_tier = tier + (2 if floors >= 15 else 1 if floors >= 6 else 0)
    if gable is None:
        b.loot(w / 2 - 2.0, top, -d / 2 + 2.0, roof_tier, 1 if floors >= 12 else 0)
    else:
        b.loot(w / 4, top, 0, tier, 0)
    pad = None
    if helipad and gable is None:
        px0, px1 = x0 + L + 0.6, w / 2 - T - 0.2
        ps = min(12.0, px1 - px0, d - 2 * T - 0.4)
        pcx = (px0 + px1) / 2
        b.box(pcx - ps / 2, top, -ps / 2, pcx + ps / 2, top + 0.05, ps / 2, C["pad"])
        pad = [round(v, 2) for v in b.world(pcx, 0)]
    BUILDINGS.append(dict(id=len(BUILDINGS), kind=kind, poi=poi_id, x=round(x, 2), z=round(z, 2), w=w, d=d,
                          rot=rot, floors=floors, fh=fh, base=round(base, 2), top=round(base + top, 2),
                          b0=b.b0, b1=len(BOXES), r0=b.r0, r1=len(RAMPS), pad=pad, gable=gable is not None,
                          dr=[round(dx, 3), round(dw, 3), round(dh, 3), int(w >= 16), round(H_, 3), fh, round(x0, 3), round(L, 3), round(zB0, 3)],
                          wall=wall, gcol=gable, pitch=(0.55 if kind != "warehouse" else 0.25) if gable is not None else 0))
    footprints.append((x, z, math.hypot(w, d) / 2))
    return BUILDINGS[-1]


def face_road(x, z):
    fx, fz = to_grid(x, z)
    ix, iz = int(np.clip(fx, 1, RES - 2)), int(np.clip(fz, 1, RES - 2))
    gxv = road_dist[iz, ix + 1] - road_dist[iz, ix - 1]
    gzv = road_dist[iz + 1, ix] - road_dist[iz - 1, ix]
    dirs = [(0, -1), (-1, 0), (0, 1), (1, 0)]
    return max(range(4), key=lambda r: -(dirs[r][0] * gxv + dirs[r][1] * gzv))


def free(x, z, r, road_clear=4.0, min_h=1.6, max_slope=0.35):
    for fx_, fz_, fr in footprints:
        if (fx_ - x) ** 2 + (fz_ - z) ** 2 < (fr + r + 2.5) ** 2:
            return False
    fx, fz = to_grid(x, z)
    ix, iz = int(fx), int(fz)
    if not (2 < ix < RES - 3 and 2 < iz < RES - 3):
        return False
    if road_dist[iz, ix] < r + road_clear:
        return False
    hs = [sample(H, x + ox, z + oz) for ox in (-r, 0, r) for oz in (-r, 0, r)]
    if min(hs) < min_h or (max(hs) - min(hs)) > max_slope * 2 * r + 1.0:
        return False
    return True


pick = lambda *xs: (lambda: rng.choice(xs))
ch = rng.choice

SPECS = dict(
    house=dict(w=lambda: ch([9, 10, 11, 12]), d=lambda: ch([8, 9, 10]), floors=lambda: ch([1, 2, 2]), tier=1,
               wall=pick(C["white"], C["sandplaster"], C["pink"], C["blue"], C["green"], C["siding"], C["sidingblue"], C["plasteryellow"]),
               gable=pick(C["tile"], C["slate"], C["tile"], C["tilegreen"])),
    cottage=dict(w=lambda: ch([8, 9]), d=lambda: 8, floors=lambda: 1, tier=1, wall=pick(C["siding"], C["brick2"], C["sidingblue"]),
                 gable=pick(C["slate"], C["tile"])),
    townhouse=dict(w=lambda: ch([8, 9]), d=lambda: ch([11, 12]), floors=lambda: ch([3, 3, 4]), tier=1,
                   wall=pick(C["brick"], C["brick2"], C["white"], C["plasteryellow"]), gable=pick(C["slate"], C["tile"])),
    apartment=dict(w=lambda: ch([16, 18, 20]), d=lambda: ch([12, 14]), floors=lambda: ch([4, 5, 6, 7]), tier=2,
                   wall=pick(C["white"], C["sandplaster"], C["brick"], C["plasteryellow"], C["blue"]), trim=pick(C["roof"]), balcony=True),
    shop=dict(w=lambda: ch([10, 12, 14]), d=lambda: ch([10, 12]), floors=lambda: ch([1, 2]), tier=1,
              wall=pick(C["white"], C["brick"], C["plasteryellow"], C["pink"]), trim=pick(C["roof"], C["terracotta"]), awning=pick(C["awning"], C["awning2"])),
    office=dict(w=lambda: ch([18, 20, 22]), d=lambda: ch([16, 18]), floors=lambda: ch([6, 8, 10, 12]), tier=2,
                wall=pick(C["glass"], C["glass2"], C["glass3"]), trim=pick(C["roof"]), fh=4.0),
    warehouse=dict(w=lambda: ch([22, 26, 30]), d=lambda: ch([16, 18]), floors=lambda: 1, tier=2, fh=7.0,
                   wall=pick(C["corr"], C["corrgreen"], C["brick"]), gable=pick(C["slate"]), chest=0.6),
    barn=dict(w=lambda: ch([16, 18]), d=lambda: ch([12, 14]), floors=lambda: 2, fh=4.2, tier=1,
              wall=pick(C["barnred"]), slab=C["wood"], gable=pick(C["slate"], C["tilegreen"]), chest=0.5),
    farmhouse=dict(w=lambda: ch([12, 13]), d=lambda: ch([9, 10]), floors=lambda: 2, tier=1,
                   wall=pick(C["siding"], C["white"], C["sidingblue"]), gable=pick(C["tile"], C["slate"])),
    villa=dict(w=lambda: ch([14, 16]), d=lambda: ch([10, 12]), floors=lambda: ch([2, 3]), tier=2,
               wall=pick(C["white"], C["sandplaster"]), trim=pick(C["terracotta"])),
    hut=dict(w=lambda: 10, d=lambda: ch([8, 9]), floors=lambda: ch([1, 1, 2]), tier=2, wall=pick(C["wood"], C["darkwood"]),
             slab=C["wood"], fh=3.4, gable=pick(C["tilegreen"], C["slate"])),
    temple=dict(w=lambda: ch([16, 18, 20]), d=lambda: ch([14, 16]), floors=lambda: ch([2, 3]), tier=3,
                wall=pick(C["stone"], C["moss"]), slab=C["stone"], roof=C["moss"], chest=0.7),
    barracks=dict(w=lambda: ch([18, 22]), d=lambda: 10, floors=lambda: 2, tier=3, wall=pick(C["army"]), chest=0.5,
                  gable=pick(C["tilegreen"])),
    hangar=dict(w=lambda: ch([26, 32]), d=lambda: ch([20, 24]), floors=lambda: 1, tier=3, wall=pick(C["metal"], C["rust"], C["corrgreen"]),
                fh=7.5, chest=0.8),
    watch=dict(w=lambda: 8, d=lambda: 8, floors=lambda: 4, tier=3, wall=pick(C["army"], C["darkwood"]), fh=3.4),
    shack=dict(w=lambda: 9, d=lambda: 8, floors=lambda: ch([1, 2]), tier=1, wall=pick(C["darkwood"], C["wood"], C["rust"], C["corr"]),
               slab=C["wood"], fh=3.4, gable=pick(C["slate"], C["corr"])),
    station=dict(w=lambda: ch([14, 16]), d=lambda: 12, floors=lambda: ch([2, 3]), tier=3, wall=pick(C["white"], C["metal"]),
                 trim=pick(C["yellow"]), chest=0.8),
)


def place(spec_name, x, z, poi_id, rot=None, tier=None, **over):
    s = SPECS[spec_name]
    w, d = over.pop("w", None) or s["w"](), over.pop("d", None) or s["d"]()
    fl = over.pop("floors", None) or s["floors"]()
    kw = dict(slab=s.get("slab", C["floor"]), roof=s.get("roof", C["roof"]), fh=s.get("fh", 3.6),
              trim=s.get("trim", lambda: None)(), chest_p=s.get("chest", 0.35), gable=s.get("gable", lambda: None)(),
              awning=s.get("awning", lambda: None)(), balcony=s.get("balcony", False))
    wall = over.pop("wall", None) or s["wall"]()
    kw.update(over)
    return building(spec_name, x, z, w, d, fl, face_road(x, z) if rot is None else rot, s["tier"] if tier is None else tier, poi_id, wall, **kw)


def scatter(poi_id, n, kinds, cx, cz, radius, tries=4000, road=4.0):
    placed = 0
    for _ in range(tries):
        if placed >= n:
            break
        a = rng.random() * math.tau
        rr = radius * math.sqrt(rng.random())
        x, z = cx + math.cos(a) * rr, cz + math.sin(a) * rr
        k = rng.choice(kinds)
        s = SPECS[k]
        w, d = s["w"](), s["d"]()
        if not free(x, z, math.hypot(w, d) / 2, road):
            continue
        place(k, x, z, poi_id, w=w, d=d)
        placed += 1
    return placed


def along_roads(poi_id, kinds, cx, cz, radius, n, off=(16, 26)):
    """houses lining the roads near a POI (front door faces the road)"""
    pts = [p for r in ROADS for p in r["pts"][::3] if (p[0] - cx) ** 2 + (p[2] - cz) ** 2 < radius ** 2]
    rng.shuffle(pts)
    placed = 0
    for p in pts:
        if placed >= n:
            break
        a = rng.random() * math.tau
        o = rng.uniform(*off)
        x, z = p[0] + math.cos(a) * o, p[2] + math.sin(a) * o
        k = rng.choice(kinds)
        s = SPECS[k]
        w, d = s["w"](), s["d"]()
        if free(x, z, math.hypot(w, d) / 2, 3.0):
            place(k, x, z, poi_id, w=w, d=d)
            placed += 1
    return placed


# --- Rarible City: downtown towers (KitBash) in the core, apartments/shops/offices around ---
CCX, CCZ = CITY["x"], CITY["z"]
for i in range(len(city_xs) - 1):
    for j in range(len(city_zs) - 1):
        bx0, bx1 = city_xs[i] + 10, city_xs[i + 1] - 10
        bz0, bz1 = city_zs[j] + 10, city_zs[j + 1] - 10
        mx, mz = (bx0 + bx1) / 2, (bz0 + bz1) / 2
        if road_dist[int(to_grid(mx, mz)[1]), int(to_grid(mx, mz)[0])] < 8 or sample(H, mx, mz) < 2:
            continue  # canal / diagonal road through this block -> leave it as a plaza
        dc = math.hypot(mx - CCX, mz - CCZ)
        if dc < 330 and rng.random() < 0.85:
            w, d = ch([30, 34, 38, 42]), ch([30, 34, 38])
            fl = int(np.clip(rng.gauss(22 if dc < 200 else 15, 5), 9, 34))
            if free(mx, mz, math.hypot(w, d) / 2 - 6, 2.0, 1.0, 1.0):
                building("tower", mx, mz, w, d, fl, face_road(mx, mz), 2, "city", ch([C["glass"], C["glass2"], C["glass3"]]),
                         fh=4.0, helipad=(fl > 24), trim=C["yellow"] if rng.random() < 0.15 else None)
                continue
        lots = [(bx0 + (bx1 - bx0) * a, bz0 + (bz1 - bz0) * b) for a in (0.27, 0.73) for b in (0.27, 0.73)]
        for lx, lz in lots:
            k = ch(["office", "apartment", "apartment", "shop", "shop"]) if dc < 520 else ch(["apartment", "shop", "townhouse", "townhouse"])
            s = SPECS[k]
            w, d = s["w"](), s["d"]()
            if free(lx, lz, math.hypot(w, d) / 2, 2.5, 1.0, 1.0):
                place(k, lx, lz, "city", w=w, d=d)
# canal promenade with neon kiosks
for zz in np.arange(-100, 560, 140):
    pass

# --- towns & villages ---
scatter("port", 14, ["warehouse"], -1720, 1600, 260)
scatter("port", 34, ["townhouse", "house", "shop", "apartment"], -1580, 1420, 330)
along_roads("port", ["house", "cottage"], -1650, 1500, 520, 10)
scatter("farms", 6, ["barn"], -560, 1450, 380, road=8)
scatter("farms", 8, ["farmhouse", "cottage"], -560, 1450, 420)
along_roads("farms", ["farmhouse", "barn", "cottage"], -560, 1450, 700, 10)
scatter("ridge", 18, ["house", "cottage", "townhouse", "shop"], -620, -330, 270)
along_roads("ridge", ["house", "cottage"], -620, -330, 450, 8)
scatter("temple", 7, ["temple"], -1550, -1050, 280)
scatter("temple", 8, ["hut", "watch"], -1500, -950, 380)
scatter("ashfall", 8, ["barracks"], AX, AZ, 300)
scatter("ashfall", 5, ["hangar"], AX, AZ, 340)
scatter("ashfall", 6, ["watch"], AX, AZ, 380)
scatter("volcano", 3, ["station"], VX - 230, VZ + 120, 120)
scatter("gasworks", 5, ["warehouse"], 1150, 1380, 260)
scatter("resort", 12, ["villa"], 2150, 1750, 320)
scatter("cove", 12, ["shack", "hut"], 1180, 2230, 260)
scatter("lighthouse", 5, ["cottage", "house"], -2200, -1900, 220)
scatter("smuggler", 4, ["shack"], -2500, 2350, 150)
scatter("falls", 3, ["station", "hut"], FJ_HEAD[0] + 150, FJ_HEAD[1] - 160, 160)
scatter("bridge", 3, ["shop", "house"], 140, 1740, 200)
scatter("mintbay", 16, ["house", "cottage", "shack", "townhouse", "shop"], -350, -2150, 260)
scatter("mintbay", 3, ["warehouse"], -350, -2250, 200)
scatter("radar", 3, ["station", "watch"], 820, -2050, 160)
# farms and houses along every road between towns
for r in ROADS:
    if r["kind"] != "road":
        continue
    for p in r["pts"][10::22]:
        if rng.random() < 0.35:
            a = rng.random() * math.tau
            x, z = p[0] + math.cos(a) * 24, p[2] + math.sin(a) * 24
            k = ch(["house", "house", "cottage", "farmhouse", "shack", "barn"])
            s = SPECS[k]
            w, d = s["w"](), s["d"]()
            if free(x, z, math.hypot(w, d) / 2, 3.0):
                place(k, x, z, "roadside", w=w, d=d)

# --- landmarks ---
# church with bell tower (Ridgeview)
chx, chz = -620.0, -330.0
for _ in range(60):
    if free(chx, chz, 16, 3.0, 1.0, 0.6):
        break
    chx += rng.uniform(-40, 40); chz += rng.uniform(-40, 40)
church = building("church", chx, chz, 14, 24, 2, face_road(chx, chz), 2, "ridge", C["white"], fh=5.0, gable=C["slate"], chest_p=1.0)
tw = B(chx, chz, church["base"], church["rot"])
tower_b = building("belltower", *tw.world(0, -15), 6, 6, 8, church["rot"], 3, "ridge", C["white"], fh=3.6, trim=C["slate"], chest_p=0.0)
LOOT.append([round(tower_b["x"], 2), round(tower_b["top"] + 0.05, 2), round(tower_b["z"], 2), 3, 1])

# lighthouse
lhx, lhz = -2400.0, -2080.0
for _ in range(80):
    if sample(H, lhx, lhz) > 3 and free(lhx, lhz, 8, 0, 2.0, 2.0):
        break
    lhx += 25; lhz += 25
lh = building("lighthouse", lhx, lhz, 10, 10, 10, 0, 3, "lighthouse", C["white"], fh=3.6, trim=C["lhred"], chest_p=1.0)
for k in range(0, 10, 3):
    yb = lh["base"] + k * 3.6 + 1.8
    BOXES.append([lhx, yb, lhz - 5.08, 10.3, 1.2, 0.16, C["lhred"]])
    BOXES.append([lhx, yb, lhz + 5.08, 10.3, 1.2, 0.16, C["lhred"]])
    BOXES.append([lhx - 5.08, yb, lhz, 0.16, 1.2, 10.0, C["lhred"]])
    BOXES.append([lhx + 5.08, yb, lhz, 0.16, 1.2, 10.0, C["lhred"]])
BOXES.append([lhx + 1.5, lh["top"] + 2.2, lhz - 2.6, 3, 2.2, 3, C["neon"]])
LOOT.append([round(lhx + 3, 2), round(lh["top"] + 0.05, 2), round(lhz + 3, 2), 4, 1])

# resort hotel + pool
hx, hz = 2060.0, 1700.0
for _ in range(80):
    if free(hx, hz, 19, 3.0, 1.0, 0.8):
        break
    hx += rng.uniform(-30, 30); hz += rng.uniform(-30, 30)
hotel = building("hotel", hx, hz, 30, 22, 16, face_road(hx, hz), 3, "resort", C["glass2"], fh=4.0, helipad=True, trim=C["white"], chest_p=1.0)
pool_x, pool_z = hx + 34, hz + 4
pb = sample(H, pool_x, pool_z)
BOXES.append([pool_x, pb - 0.6, pool_z, 18, 1.2, 9, C["white"]])
BOXES.append([pool_x, pb + 0.02, pool_z, 16, 0.05, 7, C["pool"]])

# observatory on Mount Rare (stairs to the dome roof)
obx, obz = MRX, MRZ
best = None
for _ in range(400):
    x, z = MRX + rng.uniform(-160, 160), MRZ + rng.uniform(-160, 160)
    hh = sample(H, x, z)
    hs_ = [sample(H, x + ox, z + oz) for ox in (-10, 10) for oz in (-10, 10)]
    if max(hs_) - min(hs_) < 9 and (best is None or hh > best[0]):
        best = (hh, x, z)
obx, obz = best[1], best[2]
sl = window(obx, obz, 40)
dd = np.sqrt((X[sl] - obx) ** 2 + (Z[sl] - obz) ** 2)
kk = 1 - smoothstep(16, 34, dd)
H[sl] = H[sl] * (1 - kk) + best[0] * kk
obs = building("observatory", obx, obz, 16, 16, 3, 0, 4, "observatory", C["white"], fh=4.0, trim=C["steel"], chest_p=1.0)
BOXES.append([obx + 3, obs["top"] + 2.5, obz + 3, 6, 5, 6, C["white"]])  # dome block, clear of the hatch
LOOT.append([round(obx - 4, 2), round(obs["top"] + 0.05, 2), round(obz - 4, 2), 4, 1])

# Gas Works: refinery tanks (climbable via stair ramps), chimneys, factory hall
gwx, gwz = 1150.0, 1380.0
fac = None
for _ in range(80):
    if free(gwx, gwz, 26, 3.0, 1.0, 0.8):
        fac = building("factory", gwx, gwz, 40, 26, 2, face_road(gwx, gwz), 2, "gasworks", C["brick"], fh=6.0, trim=C["roof"], chest_p=1.0)
        break
    gwx += rng.uniform(-40, 40); gwz += rng.uniform(-40, 40)
if fac:
    for k in range(3):
        cx_, cz_ = B(gwx, gwz, 0, fac["rot"]).world(-14 + k * 9, 9)
        BOXES.append([cx_, fac["top"] + 9, cz_, 2.4, 18, 2.4, C["brick"]])
for k in range(4):
    a = k / 4 * math.tau + 0.4
    tx_, tz_ = gwx + math.cos(a) * 120, gwz + math.sin(a) * 110
    if not free(tx_, tz_, 12, 2.0, 1.0, 1.0):
        continue
    g = sample(H, tx_, tz_)
    BOXES.append([tx_, g + 7, tz_, 16, 14, 16, C["white"]])
    RAMPS.append([tx_ - 9.2, g, tz_ - 8, tx_ - 9.2, g + 14, tz_ + 8, 1.6, C["steel"]])
    BOXES.append([tx_ - 9.2, g + 13.85, tz_ + 8.8, 1.6, 0.3, 1.6, C["steel"]])
    LOOT.append([round(tx_, 2), round(g + 14.05, 2), round(tz_, 2), 3, 1 if k == 0 else 0])
    footprints.append((tx_, tz_, 13))

# gas station on the farm road
gs_done = False
for r in ROADS:
    if r["kind"] != "road" or gs_done:
        continue
    for p in r["pts"][30::17]:
        x, z = p[0] + 26, p[2]
        if -900 < x < 500 and 500 < z < 1300 and free(x, z, 16, 3.0, 1.0, 0.6):
            shop_ = building("gasstation", x + 6, z, 12, 10, 1, face_road(x, z), 2, "farms", C["white"], trim=C["red"], chest_p=0.6)
            g = shop_["base"]
            BOXES.append([x - 10, g + 5.2, z, 16, 0.5, 12, C["red"]])  # canopy
            for ox in (-16, -4):
                for oz in (-4.5, 4.5):
                    BOXES.append([x + ox, g + 2.6, z + oz, 0.5, 5.2, 0.5, C["white"]])
            for ox in (-13, -7):
                BOXES.append([x + ox, g + 0.8, z, 1.0, 1.6, 0.8, C["yellow"]])  # pumps
            gs_done = True
            break

# ----------------------------------------------------------------------------------------------
# 5. special structures
# ----------------------------------------------------------------------------------------------
print("specials...")


def pillar_field(cx, cz, n, radius, tier):
    for i in range(n):
        a = i / n * math.tau + rng.random() * 0.3
        rr = radius * (0.35 + 0.65 * rng.random())
        x, z = cx + math.cos(a) * rr, cz + math.sin(a) * rr
        g = sample(H, x, z)
        top = max(4.0, g) + rng.uniform(5, 14)
        BOXES.append([x, (g - 3 + top) / 2, z, 5, top - g + 3, 5, C["stone"]])
        BOXES.append([x, top + 0.4, z, 6.2, 0.8, 6.2, C["moss"]])
        LOOT.append([round(x, 2), round(top + 0.85, 2), round(z, 2), tier if top - g > 10 else tier - 1, 1 if top - g > 12 else 0])
        for s in range(1, 4):
            sx_, sz_ = x + math.cos(a + 1.2) * (5 + s * 3.5), z + math.sin(a + 1.2) * (5 + s * 3.5)
            sg = sample(H, sx_, sz_)
            sy = top - (4 - s) * 3.2
            if sy > sg + 1:
                BOXES.append([sx_, (sg - 2 + sy) / 2, sz_, 3, sy - sg + 2, 3, C["stone"]])


pillar_field(-1550, -1050, 8, 260, 4)

_, (li_z, li_x) = ndimage.distance_transform_edt(~(H > 1.0), return_indices=True)


def shore(x, z):
    fx, fz = to_grid(x, z)
    ix, iz = int(np.clip(fx, 0, RES - 1)), int(np.clip(fz, 0, RES - 1))
    return float(gx[li_x[iz, ix]]), float(gx[li_z[iz, ix]])


docks = []


def dock(wx, wz, l):
    x, z = shore(wx, wz)
    a = math.atan2(wz - z, wx - x)
    x, z = x - math.cos(a) * 8, z - math.sin(a) * 8
    ex, ez = x + math.cos(a) * l, z + math.sin(a) * l
    RAMPS.append([x, 1.6, z, ex, 1.6, ez, 6, C["wood"]])
    for t in np.linspace(0, 1, max(2, int(l / 12))):
        BOXES.append([x + (ex - x) * t, -2, z + (ez - z) * t, 0.8, 7, 0.8, C["darkwood"]])
    docks.append((ex, ez, a))
    return ex, ez, a


for wx, wz in [(930, 2470), (1060, 2600), (820, 2620)]:
    dock(wx, wz, 70)
for wx, wz in [(-1880, 1720), (-1760, 1830), (-2000, 1700), (-350, -2500), (-200, -2480)]:
    dock(wx, wz, 60)
# radar domes + comms mast on Radar Hill
for k, (ox, oz) in enumerate([(-40, 30), (45, -25), (0, -60)]):
    x, z = 820 + ox, -2050 + oz
    if free(x, z, 10, 1.0, 1.0, 1.5):
        g = sample(H, x, z)
        s_ = 12 if k < 2 else 3
        BOXES.append([x, g + (s_ / 2 if k < 2 else 22), z, s_, s_ if k < 2 else 44, s_, C["white"] if k < 2 else C["lhred"]])
        footprints.append((x, z, s_))


def galleon(x, z, ang_r, name):
    b = B(x, z, 0.0, ang_r)
    b.box(-6, -3, -22, 6, 3.2, 22, C["darkwood"])
    b.box(-6.5, 3.2, -22, 6.5, 3.6, 22, C["wood"])
    b.box(-6, 3.6, 14, 6, 7.0, 22, C["darkwood"])
    b.ramp(0, 3.6, 7, 0, 7.0, 14, 3, C["wood"])
    for mz in (-12, 2, 18):
        b.box(-0.4, 3.6, mz - 0.4, 0.4, 24, mz + 0.4, C["darkwood"])
        b.box(-7, 12, mz - 0.1, 7, 21, mz + 0.1, C["sail"])
    for s in (-1, 1):
        b.box(s * 6.3 - 0.2, 3.6, -22, s * 6.3 + 0.2, 4.6, 22, C["darkwood"])
    b.box(-16, -3, -9, -9.5, 1.6, -3, C["wood"])
    b.ramp(-9.5, 1.6, -6, -6.5, 3.6, -6, 3, C["wood"])
    b.loot(0, 7.0, 18, 4, 1)
    b.loot(3, 3.6, -15, 3, 0)
    FEATURES.append(dict(type="ship", name=name, x=round(x, 1), z=round(z, 1)))
    return (x, 3.65, z)


def clear_water(x, z, r):
    return all(sample(H, x + ox, z + oz) < -2.5 for ox in (-r, 0, r) for oz in (-r, 0, r))


ships = []
for (ex, ez, a), name in zip(docks[:3], ["The Floor Price", "Gas Fee", "Rug Pull"]):
    for off in (24, 34, 46, 60):
        x, z = ex + math.cos(a) * off, ez + math.sin(a) * off
        if clear_water(x, z, 22):
            break
    ships.append(galleon(x + 16, z, 0, name))
ship1 = ships[0]

# aircraft carrier offshore east (runs north-south)
CXc, CZc = 2700.0, -380.0
for _ in range(40):
    if all(sample(H, CXc + ox, CZc + oz) < -6 for ox in (-40, 40) for oz in (-170, 0, 170)):
        break
    CXc += 20
DECK = 20.0
BOXES.append([CXc, DECK / 2 - 6, CZc, 38, DECK + 12 - 0.3, 320, C["hull"]])
BOXES.append([CXc, DECK - 0.15, CZc, 76, 0.3, 330, C["deck"]])
for i in range(-4, 5):
    BOXES.append([CXc + 30, DECK + 0.02, CZc + i * 34, 2, 0.04, 14, C["yellow"]])
BOXES.append([CXc - 5, DECK + 0.02, CZc, 1.2, 0.04, 300, C["white"]])
carrier = building("carrier_island", CXc + 28, CZc + 40, 12, 26, 6, 1, 4, "carrier", C["deck"], fh=3.6, chest_p=1.0)
LOOT.append([round(CXc + 28, 2), round(carrier["top"] + 0.05, 2), round(CZc + 40, 2), 4, 1])
pz0 = CZc + 150
BOXES.append([CXc - 26, 0.6, pz0, 12, 1.2, 14, C["steel"]])
RAMPS.append([CXc - 22, 1.2, pz0 - 7, CXc - 22, 10.6, pz0 - 37, 4, C["steel"]])
BOXES.append([CXc - 22, 10.45, pz0 - 41, 4, 0.3, 8, C["steel"]])
RAMPS.append([CXc - 22, 10.6, pz0 - 45, CXc - 22, DECK, pz0 - 75, 4, C["steel"]])
for zz in np.arange(pz0 - 75, pz0 - 4, 10):
    BOXES.append([CXc - 22, 4, zz, 0.6, 10, 0.6, C["steel"]])

# Ashfall perimeter wall + fires
for i in range(56):
    a = i / 56 * math.tau
    x, z = AX + math.cos(a) * 400, AZ + math.sin(a) * 360
    if i % 14 == 0 or road_dist[int(to_grid(x, z)[1]), int(to_grid(x, z)[0])] < 10:
        continue
    g = sample(H, x, z)
    if g > 1:
        BOXES.append([x, g + 1.5, z, 4.5, 3, 4.5, C["concrete"]])
for i in range(12):
    a = rng.random() * math.tau
    rr = rng.random() * 330
    x, z = AX + math.cos(a) * rr, AZ + math.sin(a) * rr
    FEATURES.append(dict(type="fire", x=round(x, 1), y=round(sample(H, x, z), 1), z=round(z, 1), s=round(rng.uniform(4, 11), 1)))
    if rng.random() < 0.6:
        g = sample(H, x, z)
        BOXES.append([x + 6, g + 1.1, z, 6, 2.2, 3, C["rust"]])

# Gorge Falls: waterfall at the fjord head + keycard bunker cut into the cliff
fhx, fhz = FJ_HEAD
FEATURES.append(dict(type="waterfall", x=round(fhx, 1), z=round(fhz - 30, 1), top=round(sample(H, fhx, fhz - 90), 1), bottom=0.0, w=46))
bx, bz = fhx + 140, fhz - 110
for _ in range(60):
    if free(bx, bz, 24, 2.0, 2.0, 2.0):
        break
    bx += rng.uniform(-30, 30); bz += rng.uniform(-30, 30)
bg = sample(H, bx, bz)
sl = window(bx, bz, 80)
d_ = np.sqrt((X[sl] - bx) ** 2 + (Z[sl] - bz) ** 2)
k_ = 1 - smoothstep(30, 70, d_)
H[sl] = H[sl] * (1 - k_) + bg * k_
bunk = B(bx, bz, bg + 0.1, 0)
bunk.box(-18, -2, -16, 18, 0, 16, C["concrete"])
bunk.box(-18, 0, 15, 18, 9, 16, C["steel"])
bunk.box(-18, 0, -16, -17, 9, 15, C["steel"])
bunk.box(17, 0, -16, 18, 9, 15, C["steel"])
bunk.box(-18, 0, -16, -5, 9, -15, C["steel"])
bunk.box(5, 0, -16, 18, 9, -15, C["steel"])
bunk.box(-5, 7, -16, 5, 9, -15, C["steel"])
door_i = bunk.box(-5, 0, -16.2, 5, 7, -15.2, C["hazard"])
bunk.box(-18, 9, -16, 18, 10, 16, C["concrete"])
bunk.box(-20, 10, -18, 20, 14, 18, C["rock"])
bunk.loot(-12, 0, 10, 4, 1)
bunk.loot(12, 0, 10, 4, 1)
footprints.append((bx, bz, 26))
DOORS.append(dict(id="bunker", box=door_i, keycard=True, name="Gorge Bunker"))
BUNKER = dict(x=round(bx, 1), y=round(bg + 0.1, 1), z=round(bz, 1), door=door_i)
FEATURES.append(dict(type="lava", x=round(VX, 1), y=round(LAVA_Y, 1), z=round(VZ, 1), r=115))
for br in BRIDGES:
    FEATURES.append(dict(type="bridge", w=br["w"], big=br["big"], pts=br["pts"]))

# volcano rim arena + legendary chest
rimx, rimz = VX - 140, VZ + 40
LOOT.append([round(rimx, 2), round(sample(H, rimx, rimz) + 0.1, 2), round(rimz, 2), 4, 1])

# ----------------------------------------------------------------------------------------------
# 6. bosses, vehicles, world loot
# ----------------------------------------------------------------------------------------------
print("spawns...")
BOSSES = [
    dict(id="magma", name="Magma Warden", x=round(rimx + 10, 1), y=round(sample(H, rimx + 10, rimz), 1), z=round(rimz, 1),
         hp=2600, poi="volcano", style="magma"),
    dict(id="rarebeard", name="Captain Rarebeard", x=round(ship1[0], 1), y=round(ship1[1], 1), z=round(ship1[2] - 5, 1),
         hp=2000, poi="cove", style="pirate"),
    dict(id="colossus", name="Iron Colossus", x=round(AX, 1), y=round(sample(H, AX, AZ), 1), z=round(AZ, 1),
         hp=3200, poi="ashfall", style="mech"),
]
VEHICLES = []


def veh(t, x, z, rot=0.0, locked=False, y=None):
    if y is None:
        y = max(sample(H, x, z), 0.0)
    VEHICLES.append(dict(type=t, x=round(x, 1), y=round(y + 0.6, 1), z=round(z, 1), rot=round(rot, 3), locked=locked))


VEHICLES.append(dict(type="apache", x=round(CXc, 1), y=DECK + 0.2, z=round(CZc - 60, 1), rot=0.0, locked=True))
VEHICLES.append(dict(type="heli", x=round(CXc, 1), y=DECK + 0.2, z=round(CZc + 40, 1), rot=0.0, locked=False))
VEHICLES.append(dict(type="heli", x=hotel["pad"][0], y=hotel["top"] + 0.3, z=hotel["pad"][1], rot=0.0, locked=False))
for bld in BUILDINGS:
    if bld["kind"] == "tower" and bld["pad"]:
        VEHICLES.append(dict(type="heli", x=bld["pad"][0], y=bld["top"] + 0.3, z=bld["pad"][1], rot=0.0, locked=False))
        break
VEHICLES.append(dict(type="tank", x=BUNKER["x"], y=BUNKER["y"] + 0.4, z=BUNKER["z"] + 4, rot=0.0, locked=True))
VEHICLES.append(dict(type="tank", x=round(AX + 60, 1), y=round(sample(H, AX + 60, AZ + 30) + 0.4, 1), z=round(AZ + 30, 1), rot=0.0, locked=True))
for r in ROADS:
    pts = r["pts"]
    step = 34 if r["kind"] == "road" else 18
    for i in range(6, len(pts) - 1, step):
        x, y, z = pts[i]
        nx, _, nz = pts[i + 1]
        a = math.atan2(nx - x, nz - z)
        side = (r["w"] / 2 - 2.2) * (1 if rng.random() < 0.5 else -1)
        ox, oz = math.cos(a) * side, -math.sin(a) * side
        if sample(H, x, z) > 1.5 and abs(y - sample(H, x, z)) < 1.5:
            if r["kind"] == "street":
                t = rng.choice(["car", "sports", "maserati", "maserati", "car", "moto"])
            else:
                t = rng.choice(["car", "car", "sports", "maserati", "jeep", "jeep", "truck", "moto", "moto"])
            VEHICLES.append(dict(type=t, x=round(x + ox, 1), y=round(y + 0.6, 1), z=round(z + oz, 1), rot=round(a, 3), locked=False))
rx_, rz_ = hotel["x"] + 22, hotel["z"] - 18
for k in range(2):
    veh("maserati", rx_ + k * 4, rz_)
for pid, cnt in [("temple", 2), ("ashfall", 4), ("volcano", 2), ("port", 2), ("farms", 3), ("gasworks", 2)]:
    p_ = next(p for p in POIS if p["id"] == pid)
    for _ in range(cnt):
        a = rng.random() * math.tau
        x, z = p_["x"] + math.cos(a) * 90, p_["z"] + math.sin(a) * 90
        if sample(H, x, z) > 1.5:
            veh(rng.choice(["jeep", "truck", "moto"]), x, z, rng.random() * math.tau)
for ex, ez, a in docks:
    VEHICLES.append(dict(type="boat", x=round(ex + math.cos(a) * 6, 1), y=0.3, z=round(ez + math.sin(a) * 6, 1), rot=0.0, locked=False))
coast = np.argwhere((dout > 14) & (dout < 28))
for _ in range(22):
    iz, ix = coast[rng.randrange(len(coast))]
    VEHICLES.append(dict(type="boat", x=round(float(gx[ix]), 1), y=0.3, z=round(float(gx[iz]), 1), rot=round(rng.random() * 6.28, 2), locked=False))
for t_ in (0.15, 0.5, 0.8):  # boats in the fjord
    i_ = int(t_ * (len(FJORD) - 1))
    (ax, az), (bx_, bz_) = FJORD[i_], FJORD[i_ + 1]
    f = t_ * (len(FJORD) - 1) - i_
    VEHICLES.append(dict(type="boat", x=round(ax + (bx_ - ax) * f, 1), y=0.3, z=round(az + (bz_ - az) * f, 1), rot=0.0, locked=False))
VEHICLES.append(dict(type="boat", x=round(CXc - 26, 1), y=0.3, z=round(pz0 + 14, 1), rot=0.0, locked=False))

for r in ROADS:
    for p in r["pts"][5::30]:
        a = rng.random() * math.tau
        x, z = p[0] + math.cos(a) * 12, p[2] + math.sin(a) * 12
        g = sample(H, x, z)
        if g > 1:
            LOOT.append([round(x, 2), round(g + 0.05, 2), round(z, 2), 0, 2 if rng.random() < 0.4 else 0])
for _ in range(260):
    x, z = rng.uniform(-2800, 2800), rng.uniform(-2800, 2800)
    g = sample(H, x, z)
    if 2 < g < 320:
        LOOT.append([round(x, 2), round(g + 0.05, 2), round(z, 2), 1, 1 if rng.random() < 0.15 else 0])

# ----------------------------------------------------------------------------------------------
# 7. flatten terrain under buildings, then vegetation
# ----------------------------------------------------------------------------------------------
print("flatten + trees...")
for bld in BUILDINGS:
    r_ = math.hypot(bld["w"], bld["d"]) / 2 + 1
    sl = window(bld["x"], bld["z"], r_ + 8)
    d_ = np.sqrt((X[sl] - bld["x"]) ** 2 + (Z[sl] - bld["z"]) ** 2)
    k_ = 1 - smoothstep(r_, r_ + 8, d_)
    tgt = bld["base"] - 0.3
    H[sl] = np.where(k_ > 0, np.minimum(H[sl], H[sl] * (1 - k_) + tgt * k_), H[sl])

occ = road_mask.copy()
for bx_, bz_, br in footprints:
    sl = window(bx_, bz_, br + 4)
    occ[sl] |= ((X[sl] - bx_) ** 2 + (Z[sl] - bz_) ** 2) < (br + 4) ** 2
gzv, gxv = np.gradient(H, CELL)
slope = np.sqrt(gxv ** 2 + gzv ** 2)
jungle_mask = np.exp(-((X + 1550) ** 2 + (Z + 1050) ** 2) / (2 * 750.0 ** 2)) + 0.6 * np.exp(-((X - 250) ** 2 + (Z - 900) ** 2) / (2 * 600.0 ** 2))
farm_mask = np.exp(-((X + 560) ** 2 + (Z - 1450) ** 2) / (2 * 420.0 ** 2))
inside_city = lambda x, z: CX0 - 30 < x < CX1 + 30 and CZ0 - 30 < z < CZ1 + 30
TREES = []
cand = np.argwhere((H > 1.2) & ~occ & (H < 430) & (slope < 0.8))
idx = np.random.permutation(len(cand))
for n in idx:
    if len(TREES) >= 30000:
        break
    iz, ix = cand[n]
    x = float(gx[ix]) + rng.uniform(-2.5, 2.5)
    z = float(gx[iz]) + rng.uniform(-2.5, 2.5)
    h = float(H[iz, ix])
    dens = 0.3 + 0.7 * jungle_mask[iz, ix] + (0.3 if h < 12 else 0) - (0.3 if h > 260 else 0) - 0.5 * farm_mask[iz, ix]
    if rng.random() > dens or inside_city(x, z):
        continue
    typ = 0 if h < 14 and rng.random() < 0.75 else (1 if rng.random() < 0.5 else 2)
    TREES.append([round(x, 1), round(sample(H, x, z) - 0.1, 2), round(z, 1), typ, round(rng.uniform(0.8, 1.35), 2)])
ROCKS = 0
for n in idx[::5]:
    if ROCKS >= 3500:
        break
    iz, ix = cand[n]
    x = float(gx[ix]) + rng.uniform(-2.5, 2.5)
    z = float(gx[iz]) + rng.uniform(-2.5, 2.5)
    if inside_city(x, z) or rng.random() > 0.55:
        continue
    TREES.append([round(x, 1), round(sample(H, x, z) - 0.25, 2), round(z, 1), 3, round(rng.uniform(0.7, 1.9), 2)])
    ROCKS += 1

# ----------------------------------------------------------------------------------------------
# 8. write files
# ----------------------------------------------------------------------------------------------
print("writing...")
q = np.clip((H - HMIN) / (HMAX - HMIN) * 65535, 0, 65535).astype("<u2")
q.tofile(os.path.join(PUB, "heightmap.bin"))


def r2(a):
    return [round(float(v), 2) for v in a]


world = dict(
    version=2, seed=SEED, size=SIZE, res=RES, hmin=HMIN, hmax=HMAX, sea=0.0, lava=round(LAVA_Y, 1), planet=PLANET_R,
    palette=[dict(c=c, k=k) for c, k in PALETTE],
    pois=POIS, roads=ROADS,
    boxes=[v for b in BOXES for v in r2(b[:6]) + [int(b[6])]],
    ramps=[v for r in RAMPS for v in r2(r[:7]) + [int(r[7])]],
    buildings=BUILDINGS, doors=DOORS, bunker=BUNKER, bosses=BOSSES, vehicles=VEHICLES,
    loot=[v for l in LOOT for v in l], trees=[v for t in TREES for v in t], features=FEATURES,
)
with open(os.path.join(PUB, "world.json"), "w") as f:
    json.dump(world, f, separators=(",", ":"))

# ----------------------------------------------------------------------------------------------
# 9. maps (minimap + annotated 2D layout)
# ----------------------------------------------------------------------------------------------
print("maps...")


def shaded(res):
    h = np.array(Image.fromarray(H).resize((res, res), Image.BILINEAR))
    gz_, gx_ = np.gradient(h, SIZE / res)
    shade = np.clip(0.78 + (-gx_ * 0.55 - gz_ * 0.55) * 0.9, 0.35, 1.3)
    deep, shallow = np.array([16, 58, 112]), np.array([52, 196, 200])
    t = np.clip(-h / 26, 0, 1)[..., None]
    water = shallow * (1 - t) + deep * t
    sand, grass, field, jungle, rock, ash = map(np.array, ([232, 214, 164], [118, 186, 88], [176, 190, 96], [50, 116, 58], [132, 122, 112], [72, 62, 58]))
    fm = np.array(Image.fromarray(farm_mask.astype(np.float32)).resize((res, res)))[..., None]
    jm = np.array(Image.fromarray(np.clip(jungle_mask, 0, 1).astype(np.float32)).resize((res, res)))[..., None]
    land_c = np.where((h < 2.6)[..., None], sand, grass * (1 - fm) + field * fm)
    land_c = land_c * (1 - jm * 0.7) + jungle * jm * 0.7
    land_c = np.where((h > 230)[..., None], rock, land_c)
    land_c = np.where((h > 400)[..., None], ash, land_c)
    img = np.where((h > 0.2)[..., None], land_c * shade[..., None], water)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def wpx(x, z, res):
    return ((x + SIZE / 2) / SIZE * res, (z + SIZE / 2) / SIZE * res)


def draw_map(res, annotate):
    im = shaded(res).convert("RGB")
    d = ImageDraw.Draw(im)
    s = res / SIZE
    if annotate:  # contour lines every 50 m
        hh = np.array(Image.fromarray(H).resize((res, res), Image.BILINEAR))
        band = np.floor(hh / 50)
        edge = (np.abs(np.diff(band, axis=0, prepend=band[:1])) + np.abs(np.diff(band, axis=1, prepend=band[:, :1]))) > 0
        arr = np.array(im)
        arr[edge & (hh > 1)] = (arr[edge & (hh > 1)] * 0.72).astype(np.uint8)
        im = Image.fromarray(arr)
        d = ImageDraw.Draw(im)
    for r in ROADS:
        pts = [wpx(p[0], p[2], res) for p in r["pts"]]
        d.line(pts, fill=(58, 58, 62), width=max(2, int(r["w"] * s * 1.3)))
        if annotate:
            d.line(pts, fill=(251, 240, 0), width=max(1, res // 1500))
    for br in BRIDGES:
        pts = [wpx(p[0], p[2], res) for p in br["pts"]]
        d.line(pts, fill=(240, 240, 235), width=max(3, int(br["w"] * s * 1.6)))
    pal = [tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c, _ in PALETTE]
    for b in BOXES:
        if b[3] * b[5] < 30 and b[4] < 3:
            continue
        x0, z0 = wpx(b[0] - b[3] / 2, b[2] - b[5] / 2, res)
        x1, z1 = wpx(b[0] + b[3] / 2, b[2] + b[5] / 2, res)
        d.rectangle([x0, z0, max(x1, x0 + 1), max(z1, z0 + 1)], fill=pal[b[6]])
    for r_ in RAMPS:
        if PALETTE[r_[7]][1] == 7:  # gable roofs
            x0, z0 = wpx(min(r_[0], r_[3]) - 1, min(r_[2], r_[5]) - 1, res)
            d.ellipse([x0, z0, x0 + 2, z0 + 2], fill=pal[r_[7]])
    vx, vz = wpx(VX, VZ, res)
    d.ellipse([vx - 115 * s, vz - 115 * s, vx + 115 * s, vz + 115 * s], fill=(255, 106, 26))
    if not annotate:
        return im
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", max(12, res // 70))
        small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", max(10, res // 130))
    except OSError:
        font = small = ImageFont.load_default()
    tierc = [(200, 200, 200), (80, 200, 90), (60, 140, 255), (180, 90, 255), (255, 190, 30)]
    for l in LOOT:
        if l[4] == 1:
            x, z = wpx(l[0], l[2], res)
            d.rectangle([x - 2, z - 2, x + 2, z + 2], fill=tierc[l[3]], outline=(0, 0, 0))
    vcol = dict(car=(255, 255, 255), sports=(255, 80, 80), maserati=(251, 240, 0), jeep=(150, 200, 80), truck=(200, 160, 90), moto=(255, 140, 0),
                boat=(255, 120, 200), heli=(120, 220, 255), apache=(255, 60, 60), tank=(255, 60, 60))
    for v in VEHICLES:
        x, z = wpx(v["x"], v["z"], res)
        rr = 6 if v["type"] in ("heli", "apache", "tank") else 3
        d.ellipse([x - rr, z - rr, x + rr, z + rr], fill=vcol[v["type"]], outline=(0, 0, 0))
        if v["type"] in ("heli", "apache", "tank"):
            d.text((x + 8, z - 8), v["type"].upper() + (" (keycard)" if v["locked"] else ""), fill=(255, 255, 255), font=small, stroke_width=2, stroke_fill=(0, 0, 0))
    for b_ in BOSSES:
        x, z = wpx(b_["x"], b_["z"], res)
        d.regular_polygon((x, z, 13), 3, fill=(220, 30, 30), outline=(255, 255, 255))
        d.text((x + 15, z + 2), "BOSS: " + b_["name"], fill=(255, 220, 220), font=small, stroke_width=2, stroke_fill=(0, 0, 0))
    x, z = wpx(BUNKER["x"], BUNKER["z"], res)
    d.rectangle([x - 9, z - 9, x + 9, z + 9], fill=(242, 194, 48), outline=(0, 0, 0), width=2)
    d.text((x + 12, z + 4), "KEYCARD BUNKER (tank)", fill=(255, 240, 150), font=small, stroke_width=2, stroke_fill=(0, 0, 0))
    for br in BRIDGES:
        if br["big"]:
            p = br["pts"][len(br["pts"]) // 2]
            x, z = wpx(p[0], p[2], res)
            d.text((x + 10, z + 10), f"BRIDGE {int(br['span'])} m", fill=(255, 255, 255), font=small, stroke_width=2, stroke_fill=(0, 0, 0))
    for p in POIS:
        x, z = wpx(p["x"], p["z"], res)
        d.text((x, z - res // 60), p["name"].upper(), fill=(255, 255, 255), font=font, anchor="mm", stroke_width=3, stroke_fill=(0, 0, 0))
    for i in range(7):
        c_ = i * res / 6
        d.line([(c_, 0), (c_, res)], fill=(255, 255, 255), width=1)
        d.line([(0, c_), (res, c_)], fill=(255, 255, 255), width=1)
        if i < 6:
            d.text((c_ + 6, 6), "ABCDEF"[i], fill=(255, 255, 255), font=small)
            d.text((6, c_ + 6), str(i + 1), fill=(255, 255, 255), font=small)
    lg = ["RARIBLE ISLE - 6 x 6 km on a 30 km planet (grid = 1 km, contours 50 m)",
          f"{len(BUILDINGS)} enterable buildings, {sum(b['floors'] for b in BUILDINGS)} floors, stairs to every floor",
          f"{len(ROADS)} roads ({sum(len(r['pts']) for r in ROADS) * 8 / 1000:.0f} km) over the hills, {len(BRIDGES)} bridges",
          f"{len(LOOT)} loot spawns, {sum(1 for l in LOOT if l[4] == 1)} chests (squares by rarity)",
          f"{len(VEHICLES)} vehicles, {len(TREES)} trees and rocks",
          "Red triangles: world bosses -> keycards.  Yellow square: bunker (tank)"]
    y = res - 24 - len(lg) * (res // 60)
    d.rectangle([12, y - 12, res // 1.7, res - 12], fill=(0, 0, 0))
    for line in lg:
        d.text((24, y), line, fill=(251, 240, 0) if line.startswith("RARIBLE") else (255, 255, 255), font=small)
        y += res // 60
    return im


draw_map(1024, False).save(os.path.join(PUB, "minimap.jpg"), quality=88)
draw_map(3072, True).save(os.path.join(OUT, "map_topdown.png"))

stats = dict(buildings=len(BUILDINGS), floors=sum(b["floors"] for b in BUILDINGS), boxes=len(BOXES), ramps=len(RAMPS),
             loot=len(LOOT), chests=sum(1 for l in LOOT if l[4] == 1), vehicles=len(VEHICLES), trees=len(TREES),
             roads=len(ROADS), bridges=len(BRIDGES), rim=round(RIM, 1), lava=round(LAVA_Y, 1),
             kinds={k: sum(1 for b in BUILDINGS if b["kind"] == k) for k in sorted(set(b["kind"] for b in BUILDINGS))},
             json_mb=round(os.path.getsize(os.path.join(PUB, "world.json")) / 1e6, 2))
print(json.dumps(stats, indent=1))
