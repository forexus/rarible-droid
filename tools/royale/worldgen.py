#!/usr/bin/env python3
"""
Rarible Royale - world generator (single source of truth for the map).

Builds the 12 km x 12 km island from the concept art and writes:
  public/royale/heightmap.bin   uint16 2049x2049 terrain heights (roads + pads baked in)
  public/royale/world.json      POIs, roads, every building box/stair, loot, vehicles, bosses...
  public/royale/minimap.jpg     1024 px map used by the in-game minimap / drop screen
  tools/royale/out/map_topdown.png  2048 px annotated design map

Both the browser game and the Blender builder (blender_build_island.py) read these files,
so the map only has to be designed in one place. Re-run after editing:  python3 tools/royale/worldgen.py
"""
import json, math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage

ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale"))
OUT = os.path.join(ROOT, "out")
os.makedirs(PUB, exist_ok=True)
os.makedirs(OUT, exist_ok=True)

SEED = 1337
rng = random.Random(SEED)
np.random.seed(SEED)

SIZE = 12000.0           # metres, map spans -6000..6000 on x (east) and z (south)
RES = 2049               # heightmap samples per side
CELL = SIZE / (RES - 1)  # ~5.86 m
HMIN, HMAX = -60.0, 760.0
SRC = 1932.0             # concept-art tracing frame (pixels)


def P(u, v):
    """concept-art pixel -> world metres"""
    return (u * SIZE / SRC - SIZE / 2, v * SIZE / SRC - SIZE / 2)


def to_grid(x, z):
    return ((x + SIZE / 2) / CELL, (z + SIZE / 2) / CELL)


# ----------------------------------------------------------------------------------------------
# palette (index -> colour, kind). kind: 0 toon solid, 1 glass facade, 2 emissive, 3 water
# ----------------------------------------------------------------------------------------------
PALETTE = [
    ("#bdb5a7", 0), ("#ece4d6", 0), ("#c46a43", 0), ("#dcc293", 0), ("#8fb3c4", 0), ("#9fbf8a", 0),
    ("#d9a39a", 0), ("#9c6b42", 0), ("#5e4029", 0), ("#8f877a", 0), ("#6f7f5a", 0), ("#646d75", 0),
    ("#55603d", 0), ("#4c5257", 0), ("#4f7f96", 1), ("#5a8a86", 1), ("#fbf000", 0), ("#c2443a", 0),
    ("#34363a", 0), ("#ff6a1a", 2), ("#7d4529", 0), ("#50565c", 0), ("#d9d9d6", 0), ("#e2b52e", 0),
    ("#dccb9a", 0), ("#577f4a", 0), ("#3fbfd0", 3), ("#8a857c", 0), ("#e6dcc4", 0), ("#57514b", 0),
    ("#454d51", 0), ("#b8322b", 0),
]
C = dict(concrete=0, white=1, terracotta=2, sandplaster=3, blue=4, green=5, pink=6, wood=7, darkwood=8,
         stone=9, moss=10, metal=11, army=12, roof=13, glass=14, glass2=15, yellow=16, red=17, asphalt=18,
         lava=19, rust=20, deck=21, hull=22, hazard=23, sand=24, pad=25, pool=26, floor=27, sail=28,
         rock=29, steel=30, lhred=31)

# ----------------------------------------------------------------------------------------------
# 1. land polygons traced from the concept art
# ----------------------------------------------------------------------------------------------
LAND = {
    "main": [(40, 560), (30, 420), (90, 300), (200, 215), (330, 150), (480, 120), (640, 130), (760, 110),
             (860, 120), (960, 95), (1100, 110), (1230, 160), (1330, 220), (1420, 300), (1480, 390),
             (1530, 470), (1490, 545), (1400, 585), (1320, 600), (1240, 640), (1170, 700), (1150, 780),
             (1210, 860), (1220, 930), (1150, 955), (1060, 925), (980, 945), (900, 955), (820, 975),
             (760, 935), (640, 900), (560, 880), (520, 800), (470, 760), (380, 720), (250, 720),
             (160, 760), (110, 700), (60, 640)],
    "westarm": [(20, 740), (110, 770), (170, 850), (190, 960), (150, 1060), (200, 1150), (240, 1250),
                (200, 1320), (120, 1335), (40, 1250), (10, 1100), (0, 900)],
    "south": [(560, 960), (640, 945), (780, 990), (840, 1080), (830, 1200), (800, 1320), (840, 1420),
              (800, 1520), (760, 1640), (680, 1690), (560, 1620), (440, 1530), (330, 1420), (310, 1300),
              (380, 1220), (470, 1180), (520, 1080)],
    "resort": [(880, 1000), (1000, 975), (1150, 985), (1240, 1080), (1250, 1200), (1190, 1280),
               (1050, 1300), (930, 1270), (870, 1160)],
    "sandbar": [(1080, 1350), (1220, 1360), (1285, 1450), (1230, 1560), (1120, 1590), (1060, 1500)],
    "cave": [(930, 1560), (1050, 1550), (1110, 1640), (1080, 1780), (980, 1800), (910, 1700)],
    "sw": [(160, 1520), (300, 1500), (360, 1600), (300, 1700), (180, 1700), (140, 1610)],
    "e1": [(1600, 250), (1720, 230), (1850, 280), (1880, 350), (1760, 365), (1620, 330)],
    "e2": [(1440, 160), (1540, 170), (1550, 215), (1450, 222)],
    "e3": [(1640, 690), (1760, 680), (1830, 760), (1720, 805), (1630, 760)],
    "e4": [(1300, 890), (1400, 870), (1450, 960), (1380, 1010), (1300, 985)],
    "e5": [(1300, 1200), (1380, 1190), (1420, 1300), (1340, 1335)],
    "n1": [(310, 70), (420, 50), (510, 80), (450, 112), (330, 100)],
    "n2": [(700, 90), (780, 70), (840, 100), (760, 140)],
    "atoll1": [(1520, 1640), (1580, 1630), (1600, 1690), (1540, 1700)],
}
# water carved back out of the land (harbour, cove)
WATER = {
    "harbour": [(610, 1420), (720, 1410), (760, 1480), (720, 1560), (640, 1560), (600, 1490)],
}
# shallow reef zones (turquoise water)
REEF = [P(1050, 1250), P(1250, 1500), P(1000, 1700), P(1450, 1450), P(1650, 1700), P(450, 1750),
        P(250, 1600), P(1350, 950), P(120, 180)]

# ----------------------------------------------------------------------------------------------
# helpers
# ----------------------------------------------------------------------------------------------
gx = np.linspace(-SIZE / 2, SIZE / 2, RES)
X, Z = np.meshgrid(gx, gx)  # Z rows, X cols


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def fbm(octaves=6, base=48, seed=0):
    """value-noise fbm on the grid, returns -1..1"""
    r = np.random.RandomState(seed)
    out = np.zeros((RES, RES), np.float32)
    amp, tot = 1.0, 0.0
    n = base
    for _ in range(octaves):
        g = r.rand(n + 1, n + 1).astype(np.float32) * 2 - 1
        up = np.array(Image.fromarray(g).resize((RES, RES), Image.BICUBIC))
        out += up * amp
        tot += amp
        amp *= 0.5
        n *= 2
        if n > 1024:
            break
    return out / tot


def poly_mask(polys):
    im = Image.new("L", (RES, RES), 0)
    d = ImageDraw.Draw(im)
    for pts in polys:
        d.polygon([to_grid(*P(u, v)) for u, v in pts], fill=255)
    return np.array(im) > 127


def sample(h, x, z):
    fx, fz = to_grid(x, z)
    ix, iz = int(np.clip(fx, 0, RES - 2)), int(np.clip(fz, 0, RES - 2))
    tx, tz = fx - ix, fz - iz
    a = h[iz, ix] * (1 - tx) + h[iz, ix + 1] * tx
    b = h[iz + 1, ix] * (1 - tx) + h[iz + 1, ix + 1] * tx
    return float(a * (1 - tz) + b * tz)


def window(x, z, r):
    fx, fz = to_grid(x, z)
    rr = r / CELL + 2
    x0, x1 = int(max(0, fx - rr)), int(min(RES, fx + rr + 1))
    z0, z1 = int(max(0, fz - rr)), int(min(RES, fz + rr + 1))
    return slice(z0, z1), slice(x0, x1)


# ----------------------------------------------------------------------------------------------
# 2. base terrain
# ----------------------------------------------------------------------------------------------
print("terrain...")
land0 = poly_mask(LAND.values()) & ~poly_mask(WATER.values())
_vx, _vz = P(1015, 175)
land0 |= np.sqrt((X - _vx) ** 2 + (Z - _vz) ** 2) < 1050 * (1 + 0.25 * fbm(3, 8, 41))
din = ndimage.distance_transform_edt(land0) * CELL
dout = ndimage.distance_transform_edt(~land0) * CELL
sd = din - dout
coast_noise = fbm(5, 40, 11) * 70
land = (sd + coast_noise) > 0
land &= ~poly_mask(WATER.values())
din = ndimage.distance_transform_edt(land) * CELL
dout = ndimage.distance_transform_edt(~land) * CELL

n1 = fbm(7, 24, 3)
n2 = fbm(6, 64, 5)
H = np.zeros((RES, RES), np.float32)
ridge = 1 - np.abs(fbm(6, 18, 21))
inland = (2.4 + 46 * smoothstep(40, 1300, din) + (n1 * 0.6 + n2 * 0.4) * (6 + 40 * smoothstep(60, 1400, din))
          + ridge ** 3 * 55 * smoothstep(150, 900, din))
beach = 0.4 + 2.0 * smoothstep(0, 45, din)
H = np.where(din < 45, beach, np.maximum(inland, beach))

depth = -1.2 - 42 * smoothstep(0, 1100, dout) + n2 * 2
reef = np.zeros_like(H)
for rx, rz in REEF:
    reef = np.maximum(reef, np.exp(-((X - rx) ** 2 + (Z - rz) ** 2) / (2 * 700.0 ** 2)))
depth = depth * (1 - 0.88 * reef) + reef * (np.abs(n1) * -1.5)
H = np.where(land, H, np.minimum(depth, -0.6))


WARP = fbm(4, 16, 31)


def add_peak(cx, cz, height, radius, power=1.6, sharp=1.0):
    r = np.sqrt((X - cx) ** 2 + (Z - cz) ** 2) / radius * (1 + 0.22 * WARP)
    k = (1 - smoothstep(0.0, 1.0, r)) ** power * sharp
    return height * k


# volcano
VX, VZ = P(1015, 175)
vol = add_peak(VX, VZ, 640, 1250, 1.1)
H = np.where(land, np.maximum(H, H * 0.4 + vol + n1 * 18 * smoothstep(5, 60, vol)), H)
rV = np.sqrt((X - VX) ** 2 + (Z - VZ) ** 2)
RIM = float(H[(rV < 170) & (rV > 150)].mean())
crater = rV < 150
LAVA_Y = RIM - 70
H = np.where(crater, np.minimum(H, LAVA_Y - 4 + 60 * smoothstep(60, 150, rV)), H)
# waterfall cliffs & east hills & cave hill
WFX, WFZ = P(1075, 360)
H += add_peak(WFX, WFZ, 260, 560, 0.55) * land
H += add_peak(*P(1300, 360), 120, 380, 1.2) * land
H += add_peak(*P(260, 1000), 70, 260, 1.2) * land
H += add_peak(*P(1000, 1690), 30, 200, 1.0) * land

# ----------------------------------------------------------------------------------------------
# 3. POIs (+ flat pads)
# ----------------------------------------------------------------------------------------------
POIS = []


def poi(pid, name, u, v, r, tier, pad=None, desc=""):
    x, z = P(u, v)
    POIS.append(dict(id=pid, name=name, x=round(x), z=round(z), r=r, tier=tier, desc=desc))
    if pad:
        h = pad
        fx, fz = to_grid(x, z)
        sl = window(x, z, r * 1.6)
        d = np.sqrt((X[sl] - x) ** 2 + (Z[sl] - z) ** 2)
        k = 1 - smoothstep(r * 0.85, r * 1.5, d)
        H[sl] = np.where(land[sl], H[sl] * (1 - k) + h * k, H[sl])
    return POIS[-1]


poi("city", "Rarible City", 660, 450, 1050, 2, 14, "Glass skyscrapers. Rooftops hold legendary drops.")
poi("jungle", "Jungle Outpost", 200, 420, 520, 2, 9, "Ancient temple ruins and a jungle militia camp.")
poi("ruins_n", "Sunken Ruins", 110, 150, 420, 4, None, "Drowned pillars. Climb the stones for top loot.")
poi("volcano", "Volcano Peak", 1015, 175, 420, 3, None, "Research station on the rim. Boss: Magma Warden.")
poi("cliffs", "Waterfall Cliffs", 1075, 400, 380, 3, None, "The keycard bunker hides under the falls.")
poi("ashfall", "Ashfall Base", 1000, 820, 520, 3, 10, "Burning military base. Boss: Iron Colossus.")
poi("cove", "Pirate Cove", 330, 880, 480, 2, None, "Docks and galleons. Boss: Captain Rarebeard.")
poi("ruins_s", "Sunken Ruins South", 130, 1150, 380, 4, None, "Collapsed temple on the western arm.")
poi("port", "Port Town", 560, 1320, 560, 1, 8, "Terracotta streets around the harbour.")
poi("lighthouse", "Lighthouse Point", 640, 1640, 300, 2, 7, "Climb the lighthouse for a rare chest.")
poi("resort", "Resort Isle", 1060, 1130, 420, 3, 6, "Luxury tower with a rooftop helicopter.")
poi("sandbar", "Sandbar Beach", 1170, 1460, 300, 1, None, "Beach huts and boats.")
poi("cave", "Cave Complex", 1000, 1670, 260, 4, 4, "A rock maze. Legendary vault at its heart.")
poi("atolls", "Coral Atolls", 1700, 1350, 520, 4, None, "Aircraft carrier. The Apache waits on deck.")
poi("eastisles", "Eastern Isles", 1740, 300, 360, 1, None, "Fishing camps.")
poi("smokeisle", "Smuggler's Rock", 1730, 740, 260, 2, None, "Smuggler shacks.")
poi("swisle", "Turtle Island", 250, 1600, 260, 1, None, "Quiet island with a shack.")

# ----------------------------------------------------------------------------------------------
# 4. roads
# ----------------------------------------------------------------------------------------------
print("roads...")
ROADS_PX = [
    [(380, 450), (300, 430), (230, 425), (160, 440)],
    [(160, 440), (140, 330), (190, 240)],
    [(700, 690), (760, 750), (840, 805), (930, 845), (1000, 870)],
    [(850, 860), (810, 950), (770, 1050), (700, 1120), (640, 1200), (600, 1260)],
    [(600, 1260), (610, 1380), (580, 1500), (620, 1600), (650, 1630)],
    [(1000, 870), (1010, 960), (1030, 1050), (1050, 1110)],
    [(960, 450), (1050, 480), (1150, 460), (1210, 390), (1190, 310), (1120, 270), (1070, 240), (1040, 205)],
    [(700, 230), (800, 195), (900, 205), (980, 215)],
    [(400, 650), (380, 720), (420, 800), (450, 870)],
    [(450, 870), (420, 940), (350, 980), (300, 990)],
    [(1150, 460), (1300, 455), (1420, 430), (1460, 510), (1310, 580), (1210, 650), (1110, 760), (1010, 850)],
    [(1100, 1240), (1130, 1300), (1160, 1390)],
    [(770, 1460), (860, 1540), (950, 1620)],
    [(380, 450), (420, 600), (400, 650)],
]
# city grid
CITY_X0, CITY_X1 = P(380, 0)[0], P(960, 0)[0]
CITY_Z0, CITY_Z1 = P(0, 240)[1], P(0, 690)[1]
CITY_STEP = 190.0
city_xs = list(np.arange(CITY_X0, CITY_X1 + 1, CITY_STEP))
city_zs = list(np.arange(CITY_Z0, CITY_Z1 + 1, CITY_STEP))
ROADS_W = []
for pts in ROADS_PX:
    ROADS_W.append(([P(u, v) for u, v in pts], 12.0))
for x in city_xs:
    ROADS_W.append(([(x, CITY_Z0), (x, CITY_Z1)], 14.0))
for z in city_zs:
    ROADS_W.append(([(CITY_X0, z), (CITY_X1, z)], 14.0))


def catmull(pts, step=12.0):
    if len(pts) < 3:
        a, b = np.array(pts[0]), np.array(pts[-1])
        n = max(2, int(np.linalg.norm(b - a) / step))
        return [tuple(a + (b - a) * t) for t in np.linspace(0, 1, n)]
    P_ = [pts[0]] + pts + [pts[-1]]
    out = []
    for i in range(1, len(P_) - 2):
        p0, p1, p2, p3 = map(np.array, P_[i - 1:i + 3])
        n = max(2, int(np.linalg.norm(p2 - p1) / step))
        for t in np.linspace(0, 1, n, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                                     (-p0 + 3 * p1 - 3 * p2 + p3) * t3)))
    out.append(tuple(pts[-1]))
    return out


ROADS = []
BOXES = []   # x,y,z,sx,sy,sz,col
RAMPS = []   # ax,ay,az,bx,by,bz,width,col
DOORS = []
road_mask = np.zeros((RES, RES), bool)
for pts, w in ROADS_W:
    sp = catmull(pts)
    hs = np.array([sample(H, x, z) for x, z in sp])
    tgt = np.where(hs < 1.5, 5.0, hs)
    k = 9
    pad_ = np.pad(tgt, k, mode="edge")
    ys = np.convolve(pad_, np.ones(2 * k + 1) / (2 * k + 1), mode="same")[k:-k]
    ys = np.maximum(ys, np.where(hs < 1.5, 5.0, 0.6))
    bridge = hs < ys - 1.5
    # carve terrain
    for i in range(len(sp) - 1):
        (ax, az), (bx, bz) = sp[i], sp[i + 1]
        if bridge[i] and bridge[i + 1]:
            continue
        sl = window((ax + bx) / 2, (az + bz) / 2, math.hypot(bx - ax, bz - az) / 2 + w + 14)
        px, pz = X[sl], Z[sl]
        dx, dz = bx - ax, bz - az
        L2 = dx * dx + dz * dz + 1e-6
        t = np.clip(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1)
        d = np.sqrt((px - ax - t * dx) ** 2 + (pz - az - t * dz) ** 2)
        y = ys[i] * (1 - t) + ys[i + 1] * t - 0.05
        kk = 1 - smoothstep(w / 2 + 1, w / 2 + 14, d)
        H[sl] = np.where(kk > 0, H[sl] * (1 - kk) + y * kk, H[sl])
        road_mask[sl] |= d < w / 2 + 2
    # bridges as walkable ramps + pillars
    for i in range(len(sp) - 1):
        if bridge[i] or bridge[i + 1]:
            (ax, az), (bx, bz) = sp[i], sp[i + 1]
            RAMPS.append([ax, ys[i] - 0.05, az, bx, ys[i + 1] - 0.05, bz, w, C["concrete"]])
            if i % 3 == 0 and hs[i] < 0.5:
                BOXES.append([ax, (ys[i] - 0.5 + hs[i]) / 2, az, 1.6, ys[i] - 0.5 - hs[i], 1.6, C["concrete"]])
    ROADS.append(dict(w=w, pts=[[round(x, 1), round(float(y), 2), round(z, 1)] for (x, z), y in zip(sp, ys)]))

road_dist = ndimage.distance_transform_edt(~road_mask) * CELL

# ----------------------------------------------------------------------------------------------
# 5. buildings
# ----------------------------------------------------------------------------------------------
print("buildings...")
BUILDINGS = []
LOOT = []      # x,y,z,tier,kind  (kind 0 floor loot, 1 chest, 2 ammo)
footprints = []  # (x,z,r)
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
             helipad=False, trim=None, chest_p=0.35):
    """Fully enterable building: front door, switch-back stairs on every floor up to a walkable roof."""
    fp = []
    for lx in (-w / 2, w / 2):
        for lz in (-d / 2, d / 2):
            fp.append(sample(H, *B(x, z, 0, rot).world(lx, lz)))
    base = max(fp) + 0.25
    b = B(x, z, base, rot)
    top = floors * fh
    sw = 1.6
    L = fh * 1.55
    x0 = -w / 2 + T + 1.7
    zA1 = d / 2 - T
    zA0 = zA1 - sw
    zB0 = zA0 - sw
    # foundation
    b.box(-w / 2, -6, -d / 2, w / 2, 0, d / 2, C["concrete"] if wall not in (C["wood"], C["darkwood"]) else C["darkwood"])
    # slabs with stairwell hole
    for k in range(1, floors + 1):
        y = k * fh
        b.box(-w / 2 + T, y - SLAB, -d / 2 + T, x0, y, d / 2 - T, slab if k < floors else roof)
        b.box(x0 + L, y - SLAB, -d / 2 + T, w / 2 - T, y, d / 2 - T, slab if k < floors else roof)
        b.box(x0, y - SLAB, -d / 2 + T, x0 + L, y, zB0, slab if k < floors else roof)
    b.box(-w / 2 + T, -0.02, -d / 2 + T, w / 2 - T, 0.0, d / 2 - T, slab)
    # stairs
    for k in range(floors):
        y0, y1 = k * fh, (k + 1) * fh
        if k % 2 == 0:
            b.ramp(x0, y0, (zA0 + zA1) / 2, x0 + L, y1, (zA0 + zA1) / 2, sw, C["concrete"])
        else:
            b.ramp(x0 + L, y0, (zB0 + zA0) / 2, x0, y1, (zB0 + zA0) / 2, sw, C["concrete"])
    # walls (+1.1 m parapet)
    H_ = top + 1.1
    dw = 1.8
    dh = min(2.6, fh - 0.4)
    b.box(-w / 2, 0, d / 2 - T, w / 2, H_, d / 2, wall)                     # back
    b.box(-w / 2, 0, -d / 2, -w / 2 + T, H_, d / 2 - T, wall)               # left
    b.box(w / 2 - T, 0, -d / 2, w / 2, H_, d / 2 - T, wall)                 # right
    dx = rng.uniform(-w / 4, w / 4) if w > 12 else 0.0
    b.box(-w / 2 + T, 0, -d / 2, dx - dw / 2, H_, -d / 2 + T, wall)        # front left
    b.box(dx + dw / 2, 0, -d / 2, w / 2 - T, H_, -d / 2 + T, wall)         # front right
    b.box(dx - dw / 2, dh, -d / 2, dx + dw / 2, H_, -d / 2 + T, wall)      # lintel
    if w >= 16:  # side door on the right wall
        idx = len(BOXES) - 4  # right wall index
        rx = BOXES.pop(idx)  # rebuild right wall with an opening
        b.box(w / 2 - T, 0, -d / 2, w / 2, H_, -1.0, wall)
        b.box(w / 2 - T, 0, 1.0, w / 2, H_, d / 2 - T, wall)
        b.box(w / 2 - T, dh, -1.0, w / 2, H_, 1.0, wall)
    if trim is not None:  # coloured cap along the parapet (four edges, roof stays open)
        y0, y1 = top + 1.1, top + 1.35
        b.box(-w / 2 - 0.15, y0, -d / 2 - 0.15, w / 2 + 0.15, y1, -d / 2 + T + 0.05, trim)
        b.box(-w / 2 - 0.15, y0, d / 2 - T - 0.05, w / 2 + 0.15, y1, d / 2 + 0.15, trim)
        b.box(-w / 2 - 0.15, y0, -d / 2 + T + 0.05, -w / 2 + T + 0.05, y1, d / 2 - T - 0.05, trim)
        b.box(w / 2 - T - 0.05, y0, -d / 2 + T + 0.05, w / 2 + 0.15, y1, d / 2 - T - 0.05, trim)
    # interior cover + loot
    for k in range(floors):
        y = k * fh
        if rng.random() < 0.8:
            cx = rng.uniform(-w / 2 + 1.5, w / 2 - 1.5)
            cz = rng.uniform(-d / 2 + 1.4, zB0 - 1.0)
            b.loot(cx, y, cz, tier)
        if w > 11 and rng.random() < 0.6:
            cx = rng.uniform(x0 + L + 0.8, w / 2 - 1.5) if x0 + L + 2 < w / 2 else 0
            cz = rng.uniform(-d / 2 + 1.5, zB0 - 1.2)
            b.box(cx - 0.6, y, cz - 0.6, cx + 0.6, y + 1.1, cz + 0.6, C["wood"])
            b.loot(cx, y + 1.1, cz, tier)
    if rng.random() < chest_p:
        k = rng.randrange(floors)
        b.loot(rng.uniform(-w / 2 + 1.5, w / 2 - 1.5), k * fh, -d / 2 + 1.2, tier, 1)
    roof_tier = tier + (2 if floors >= 15 else 1 if floors >= 6 else 0)
    b.loot(w / 2 - 2.0, top, -d / 2 + 2.0, roof_tier, 1 if floors >= 12 else 0)
    pad = None
    if helipad:  # beside the stairwell so it never covers the roof hatch
        px0, px1 = x0 + L + 0.6, w / 2 - T - 0.2
        ps = min(12.0, px1 - px0, d - 2 * T - 0.4)
        pcx = (px0 + px1) / 2
        b.box(pcx - ps / 2, top, -ps / 2, pcx + ps / 2, top + 0.05, ps / 2, C["pad"])
        pad = [round(v, 2) for v in b.world(pcx, 0)]
    BUILDINGS.append(dict(id=len(BUILDINGS), kind=kind, poi=poi_id, x=round(x, 2), z=round(z, 2), w=w, d=d,
                          rot=rot, floors=floors, fh=fh, base=round(base, 2), top=round(base + top, 2),
                          b0=b.b0, b1=len(BOXES), r0=b.r0, r1=len(RAMPS), pad=pad))
    footprints.append((x, z, math.hypot(w, d) / 2))
    return BUILDINGS[-1]


def face_road(x, z):
    fx, fz = to_grid(x, z)
    ix, iz = int(np.clip(fx, 1, RES - 2)), int(np.clip(fz, 1, RES - 2))
    gxv = road_dist[iz, ix + 1] - road_dist[iz, ix - 1]
    gzv = road_dist[iz + 1, ix] - road_dist[iz - 1, ix]
    dirs = [(0, -1), (-1, 0), (0, 1), (1, 0)]
    best = max(range(4), key=lambda r: -(dirs[r][0] * gxv + dirs[r][1] * gzv))
    return best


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


def scatter(poi_id, n, kinds, u, v, radius, tries=4000):
    cx, cz = P(u, v)
    placed = 0
    for _ in range(tries):
        if placed >= n:
            break
        a = rng.random() * math.tau
        rr = radius * math.sqrt(rng.random())
        x, z = cx + math.cos(a) * rr, cz + math.sin(a) * rr
        spec = rng.choice(kinds)
        w, d, fl = spec["w"](), spec["d"](), spec["floors"]()
        if not free(x, z, math.hypot(w, d) / 2, spec.get("road", 4.0)):
            continue
        building(spec["kind"], x, z, w, d, fl, face_road(x, z), spec["tier"], poi_id, spec["wall"](),
                 fh=spec.get("fh", 3.6), trim=spec.get("trim", lambda: None)(), slab=spec.get("slab", C["floor"]),
                 roof=spec.get("roof", C["roof"]), chest_p=spec.get("chest", 0.35))
        placed += 1
    return placed


U = rng.uniform
pick = lambda *xs: (lambda: rng.choice(xs))

# Rarible City: blocks between the grid streets
for i in range(len(city_xs) - 1):
    for j in range(len(city_zs) - 1):
        bx0, bx1 = city_xs[i] + 12, city_xs[i + 1] - 12
        bz0, bz1 = city_zs[j] + 12, city_zs[j + 1] - 12
        lots = [(bx0 + (bx1 - bx0) * a, bz0 + (bz1 - bz0) * b) for a in (0.27, 0.73) for b in (0.27, 0.73)]
        for k, (lx, lz) in enumerate(lots):
            dc = math.hypot(lx - P(660, 450)[0], lz - P(660, 450)[1])
            core = dc < 800
            if core and rng.random() < 0.55:
                w = rng.choice([22, 26, 30]); d = rng.choice([22, 26, 30])
                fl = int(np.clip(rng.gauss(18 if dc < 450 else 12, 5), 8, 30))
                building("tower", lx, lz, w, d, fl, face_road(lx, lz), 2, "city", rng.choice([C["glass"], C["glass2"]]),
                         fh=4.0, helipad=(fl > 22 and rng.random() < 0.5), trim=C["yellow"] if rng.random() < 0.15 else None)
            elif rng.random() < 0.85:
                w = rng.choice([14, 16, 18, 20]); d = rng.choice([12, 14, 16])
                fl = rng.randint(3, 8)
                building("midrise", lx, lz, w, d, fl, face_road(lx, lz), 2, "city",
                         rng.choice([C["concrete"], C["white"], C["blue"], C["sandplaster"]]), trim=C["roof"])

house = dict(kind="house", w=lambda: rng.choice([10, 11, 12, 13]), d=lambda: rng.choice([9, 10, 11]),
             floors=lambda: rng.choice([1, 2, 2, 3]), tier=1,
             wall=pick(C["white"], C["sandplaster"], C["pink"], C["blue"], C["green"]), trim=pick(C["terracotta"], C["roof"]))
villa = dict(kind="villa", w=lambda: rng.choice([14, 16]), d=lambda: rng.choice([10, 12]), floors=lambda: rng.choice([2, 3]),
             tier=2, wall=pick(C["white"], C["sandplaster"]), trim=pick(C["terracotta"]))
hut = dict(kind="hut", w=lambda: 10, d=lambda: rng.choice([8, 9]), floors=lambda: rng.choice([1, 1, 2]), tier=2,
           wall=pick(C["wood"], C["darkwood"]), slab=C["wood"], roof=C["darkwood"], fh=3.4)
temple = dict(kind="temple", w=lambda: rng.choice([16, 18, 20]), d=lambda: rng.choice([14, 16]), floors=lambda: rng.choice([2, 3]),
              tier=3, wall=pick(C["stone"], C["moss"]), slab=C["stone"], roof=C["moss"], chest=0.7)
barracks = dict(kind="barracks", w=lambda: rng.choice([18, 22]), d=lambda: 10, floors=lambda: 2, tier=3,
                wall=pick(C["army"]), roof=C["roof"], chest=0.5)
hangar = dict(kind="hangar", w=lambda: rng.choice([26, 32]), d=lambda: rng.choice([20, 24]), floors=lambda: 1, tier=3,
              wall=pick(C["metal"], C["rust"]), fh=7.5, chest=0.8)
watch = dict(kind="watchtower", w=lambda: 10, d=lambda: 8, floors=lambda: 4, tier=3, wall=pick(C["army"], C["darkwood"]), fh=3.4)
shack = dict(kind="shack", w=lambda: 10, d=lambda: 8, floors=lambda: rng.choice([1, 2]), tier=1,
             wall=pick(C["darkwood"], C["wood"], C["rust"]), slab=C["wood"], fh=3.4)
station = dict(kind="station", w=lambda: rng.choice([14, 16]), d=lambda: 12, floors=lambda: rng.choice([2, 3]), tier=3,
               wall=pick(C["white"], C["metal"]), trim=pick(C["yellow"]), chest=0.8)

scatter("jungle", 10, [temple], 200, 400, 300)
scatter("jungle", 16, [hut, watch, barracks], 200, 450, 480)
scatter("cove", 18, [shack, hut, house], 360, 900, 380)
scatter("port", 70, [house, house, house, villa], 540, 1300, 420)
scatter("lighthouse", 6, [house, villa], 620, 1600, 220)
scatter("ashfall", 8, [barracks], 990, 820, 330)
scatter("ashfall", 6, [hangar], 990, 820, 380)
scatter("ashfall", 6, [watch], 990, 820, 420)
scatter("volcano", 4, [station], 990, 300, 260)
scatter("resort", 12, [villa], 1060, 1150, 330)
scatter("sandbar", 6, [hut, shack], 1170, 1460, 230)
scatter("eastisles", 5, [shack, hut], 1740, 300, 300)
scatter("eastisles", 2, [shack], 1495, 190, 120)
scatter("smokeisle", 5, [shack, hut], 1730, 740, 200)
scatter("swisle", 3, [shack, house], 250, 1600, 200)
scatter("ruins_s", 5, [temple], 130, 1100, 260)
scatter("ruins_n", 3, [temple], 190, 230, 200)
# farms & houses along the roads
for r in ROADS[:14]:
    for p in r["pts"][::14]:
        if rng.random() < 0.45:
            a = rng.random() * math.tau
            x, z = p[0] + math.cos(a) * 45, p[2] + math.sin(a) * 45
            spec = rng.choice([house, house, shack, villa])
            w, d = spec["w"](), spec["d"]()
            if free(x, z, math.hypot(w, d) / 2):
                building(spec["kind"], x, z, w, d, spec["floors"](), face_road(x, z), 1, "roadside", spec["wall"](),
                         trim=spec.get("trim", lambda: None)(), fh=spec.get("fh", 3.6))

# landmark: lighthouse
lhx, lhz = P(560, 1660)
lh = building("lighthouse", lhx, lhz, 10, 10, 10, 0, 3, "lighthouse", C["white"], fh=3.6, trim=C["lhred"], chest_p=1.0)
for k in range(0, 10, 3):  # red bands wrap the outside of the walls only
    yb = lh["base"] + k * 3.6 + 1.8
    BOXES.append([lhx, yb, lhz - 5.08, 10.3, 1.2, 0.16, C["lhred"]])
    BOXES.append([lhx, yb, lhz + 5.08, 10.3, 1.2, 0.16, C["lhred"]])
    BOXES.append([lhx - 5.08, yb, lhz, 0.16, 1.2, 10.0, C["lhred"]])
    BOXES.append([lhx + 5.08, yb, lhz, 0.16, 1.2, 10.0, C["lhred"]])
BOXES.append([lhx + 1.5, lh["top"] + 2.2, lhz - 2.6, 3, 2.2, 3, C["yellow"]])  # lamp, clear of the roof hatch
LOOT.append([round(lhx + 3, 2), round(lh["top"] + 0.05, 2), round(lhz + 3, 2), 4, 1])

# landmark: resort hotel with helipad
hx, hz = P(1030, 1080)
hotel = building("hotel", hx, hz, 30, 22, 16, 2, 3, "resort", C["glass2"], fh=4.0, helipad=True, trim=C["white"], chest_p=1.0)
pool_x, pool_z = P(1110, 1120)
pb = sample(H, pool_x, pool_z)
BOXES.append([pool_x, pb - 0.6, pool_z, 18, 1.2, 9, C["white"]])
BOXES.append([pool_x, pb + 0.02, pool_z, 16, 0.05, 7, C["pool"]])

# ----------------------------------------------------------------------------------------------
# 6. special structures
# ----------------------------------------------------------------------------------------------
print("specials...")
FEATURES = []  # visual-only things: fires, waterfall, lava


def pillar_field(u, v, n, radius, tier):
    cx, cz = P(u, v)
    tops = []
    for i in range(n):
        a = i / n * math.tau + rng.random() * 0.3
        rr = radius * (0.35 + 0.65 * rng.random())
        x, z = cx + math.cos(a) * rr, cz + math.sin(a) * rr
        g = sample(H, x, z)
        top = max(4.0, g) + rng.uniform(5, 16)
        BOXES.append([x, (g - 3 + top) / 2, z, 5, top - g + 3, 5, C["stone"]])
        BOXES.append([x, top + 0.4, z, 6.2, 0.8, 6.2, C["moss"]])
        tops.append((x, top + 0.8, z))
        LOOT.append([round(x, 2), round(top + 0.85, 2), round(z, 2), tier if top > 12 else tier - 1, 1 if top > 14 else 0])
        # broken stepping stones to reach the top
        for s in range(1, 4):
            sx_, sz_ = x + math.cos(a + 1.2) * (5 + s * 3.5), z + math.sin(a + 1.2) * (5 + s * 3.5)
            sg = sample(H, sx_, sz_)
            sy = top - (4 - s) * 3.2
            if sy > sg + 1:
                BOXES.append([sx_, (sg - 2 + sy) / 2, sz_, 3, sy - sg + 2, 3, C["stone"]])
    return tops


pillar_field(110, 150, 9, 330, 4)
pillar_field(230, 780, 6, 120, 4)
pillar_field(90, 1180, 5, 160, 4)

# Pirate Cove docks + galleons
docks = []
_, (li_z, li_x) = ndimage.distance_transform_edt(~(H > 1.0), return_indices=True)


def shore(x, z):
    fx, fz = to_grid(x, z)
    ix, iz = int(fx), int(fz)
    return float(gx[li_x[iz, ix]]), float(gx[li_z[iz, ix]])


for (u, v, l) in [(330, 960, 120), (250, 1030, 110), (430, 1020, 100)]:
    wx, wz = P(u, v)
    x, z = shore(wx, wz)
    ang = math.atan2(wz - z, wx - x)
    x, z = x - math.cos(ang) * 8, z - math.sin(ang) * 8
    ex, ez = x + math.cos(ang) * l, z + math.sin(ang) * l
    RAMPS.append([x, 1.6, z, ex, 1.6, ez, 6, C["wood"]])
    for t in np.linspace(0, 1, int(l / 12)):
        BOXES.append([x + (ex - x) * t, -2, z + (ez - z) * t, 0.8, 7, 0.8, C["darkwood"]])
    docks.append((ex, ez))


def galleon(x, z, ang_r, name):
    """ship hull from boxes, walkable deck, a gangway ramp"""
    b = B(x, z, 0.0, ang_r)
    b.box(-6, -3, -22, 6, 3.2, 22, C["darkwood"])       # hull
    b.box(-6.5, 3.2, -22, 6.5, 3.6, 22, C["wood"])      # deck
    b.box(-6, 3.6, 14, 6, 7.0, 22, C["darkwood"])       # stern castle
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


ship1 = galleon(docks[0][0] + 16, docks[0][1] + 10, 0, "The Floor Price")
galleon(docks[1][0] + 16, docks[1][1] - 12, 0, "Gas Fee")
galleon(docks[2][0] - 16, docks[2][1] + 12, 2, "Rug Pull")

# Aircraft carrier at the Coral Atolls (runs north-south)
CX, CZ = P(1730, 1400)
DECK = 20.0
BOXES.append([CX, DECK / 2 - 6, CZ, 38, DECK + 12 - 0.3, 320, C["hull"]])
BOXES.append([CX, DECK - 0.15, CZ, 76, 0.3, 330, C["deck"]])
for i in range(-4, 5):
    BOXES.append([CX + 30, DECK + 0.02, CZ + i * 34, 2, 0.04, 14, C["yellow"]])
BOXES.append([CX - 5, DECK + 0.02, CZ, 1.2, 0.04, 300, C["white"]])
carrier = building("carrier_island", CX + 28, CZ + 40, 12, 26, 6, 1, 4, "atolls", C["deck"], fh=3.6, chest_p=1.0)
LOOT.append([round(CX + 28, 2), round(carrier["top"] + 0.05, 2), round(CZ + 40, 2), 4, 1])
# boarding: low pontoon + stair ramps up the hull side
pz0 = CZ + 150
BOXES.append([CX - 26, 0.6, pz0, 12, 1.2, 14, C["steel"]])
RAMPS.append([CX - 22, 1.2, pz0 - 7, CX - 22, 10.6, pz0 - 37, 4, C["steel"]])
BOXES.append([CX - 22, 10.45, pz0 - 41, 4, 0.3, 8, C["steel"]])
RAMPS.append([CX - 22, 10.6, pz0 - 45, CX - 22, DECK, pz0 - 75, 4, C["steel"]])
for zz in np.arange(pz0 - 75, pz0 - 4, 10):
    BOXES.append([CX - 22, 4, zz, 0.6, 10, 0.6, C["steel"]])

# Ashfall base perimeter + fires
ax_, az_ = P(990, 820)
for i in range(48):
    a = i / 48 * math.tau
    x, z = ax_ + math.cos(a) * 470, az_ + math.sin(a) * 400
    if i % 12 == 0:
        continue  # gates
    g = sample(H, x, z)
    if g > 1:
        BOXES.append([x, g + 1.5, z, 4.5, 3, 4.5, C["concrete"]])
for i in range(14):
    a = rng.random() * math.tau
    rr = rng.random() * 380
    x, z = ax_ + math.cos(a) * rr, az_ + math.sin(a) * rr
    FEATURES.append(dict(type="fire", x=round(x, 1), y=round(sample(H, x, z), 1), z=round(z, 1), s=round(rng.uniform(4, 12), 1)))
    if rng.random() < 0.6:  # burning wreck cover
        g = sample(H, x, z)
        BOXES.append([x + 6, g + 1.1, z, 6, 2.2, 3, C["rust"]])

# Waterfall Cliffs bunker (keycard door, tank inside)
bx, bz = P(1120, 470)
bg = sample(H, bx, bz)
sl = window(bx, bz, 90)
d_ = np.sqrt((X[sl] - bx) ** 2 + (Z[sl] - bz) ** 2)
k_ = 1 - smoothstep(40, 80, d_)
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
DOORS.append(dict(id="bunker", box=door_i, keycard=True, name="Cliffside Bunker"))
BUNKER = dict(x=round(bx, 1), y=round(bg + 0.1, 1), z=round(bz, 1), door=door_i)
FEATURES.append(dict(type="waterfall", x=round(WFX + 120, 1), z=round(WFZ + 60, 1),
                     top=round(sample(H, WFX + 60, WFZ + 30), 1), bottom=round(max(0.0, sample(H, WFX + 200, WFZ + 110)), 1), w=40))
FEATURES.append(dict(type="lava", x=round(VX, 1), y=round(LAVA_Y, 1), z=round(VZ, 1), r=150))

# Cave Complex maze
cvx, cvz = P(1000, 1670)
cg = sample(H, cvx, cvz)
N = 11
cs = 8.0
grid = [[1] * N for _ in range(N)]


def carve(i, j):
    grid[i][j] = 0
    dirs = [(2, 0), (-2, 0), (0, 2), (0, -2)]
    rng.shuffle(dirs)
    for di, dj in dirs:
        ni, nj = i + di, j + dj
        if 0 < ni < N - 1 and 0 < nj < N - 1 and grid[ni][nj]:
            grid[i + di // 2][j + dj // 2] = 0
            carve(ni, nj)


carve(5, 5)
grid[0][1] = grid[N - 1][N - 2] = grid[5][0] = 0
cave_base = cg + 0.2
for i in range(N):
    for j in range(N):
        x = cvx + (i - N / 2 + 0.5) * cs
        z = cvz + (j - N / 2 + 0.5) * cs
        BOXES.append([x, cave_base - 1, z, cs, 2, cs, C["rock"]])
        if grid[i][j]:
            h_ = rng.uniform(9, 16)
            BOXES.append([x, cave_base + h_ / 2, z, cs, h_, cs, C["rock"]])
        else:
            BOXES.append([x, cave_base + 7.5, z, cs, 3, cs, C["rock"]])
            if rng.random() < 0.18:
                LOOT.append([round(x, 2), round(cave_base + 0.05, 2), round(z, 2), 3, 0])
LOOT.append([round(cvx + 4, 2), round(cave_base + 0.05, 2), round(cvz + 4, 2), 4, 1])
LOOT.append([round(cvx - 4, 2), round(cave_base + 0.05, 2), round(cvz + 4, 2), 4, 1])
FEATURES.append(dict(type="cave", x=round(cvx, 1), z=round(cvz, 1), y=round(cave_base, 1), size=N * cs))

# Volcano rim boss arena + legendary chest
rimx, rimz = VX - 160, VZ + 40
LOOT.append([round(rimx, 2), round(sample(H, rimx, rimz) + 0.1, 2), round(rimz, 2), 4, 1])

# ----------------------------------------------------------------------------------------------
# 7. bosses, vehicles, world loot
# ----------------------------------------------------------------------------------------------
print("spawns...")
BOSSES = [
    dict(id="magma", name="Magma Warden", x=round(rimx + 10, 1), y=round(sample(H, rimx + 10, rimz), 1), z=round(rimz, 1),
         hp=6000, poi="volcano", style="magma"),
    dict(id="rarebeard", name="Captain Rarebeard", x=round(ship1[0], 1), y=round(ship1[1], 1), z=round(ship1[2] - 5, 1),
         hp=4500, poi="cove", style="pirate"),
    dict(id="colossus", name="Iron Colossus", x=round(ax_, 1), y=round(sample(H, ax_, az_), 1), z=round(az_, 1),
         hp=8000, poi="ashfall", style="mech"),
]
VEHICLES = []


def veh(t, x, z, rot=0.0, locked=False, y=None):
    if y is None:
        y = max(sample(H, x, z), 0.0) + (0.0 if t != "boat" else 0.0)
    VEHICLES.append(dict(type=t, x=round(x, 1), y=round(y + 0.6, 1), z=round(z, 1), rot=round(rot, 3), locked=locked))


VEHICLES.append(dict(type="apache", x=round(CX, 1), y=DECK + 0.2, z=round(CZ - 60, 1), rot=0.0, locked=True))
VEHICLES.append(dict(type="heli", x=round(CX, 1), y=DECK + 0.2, z=round(CZ + 40, 1), rot=0.0, locked=False))
VEHICLES.append(dict(type="heli", x=hotel["pad"][0], y=hotel["top"] + 0.3, z=hotel["pad"][1], rot=0.0, locked=False))
for bld in BUILDINGS:
    if bld["kind"] == "tower" and bld["pad"] and bld["floors"] > 22:
        VEHICLES.append(dict(type="heli", x=bld["pad"][0], y=bld["top"] + 0.3, z=bld["pad"][1], rot=0.0, locked=False))
        break
VEHICLES.append(dict(type="tank", x=BUNKER["x"], y=BUNKER["y"] + 0.4, z=BUNKER["z"] + 4, rot=0.0, locked=True))
VEHICLES.append(dict(type="tank", x=round(ax_ + 60, 1), y=round(sample(H, ax_ + 60, az_ + 30) + 0.4, 1), z=round(az_ + 30, 1), rot=0.0, locked=True))
for r in ROADS:
    pts = r["pts"]
    for i in range(8, len(pts) - 1, 42):
        x, y, z = pts[i]
        nx, _, nz = pts[i + 1]
        ang = math.atan2(nx - x, nz - z)
        side = 4.5 if rng.random() < 0.5 else -4.5
        ox, oz = math.cos(ang) * side, -math.sin(ang) * side
        if sample(H, x, z) > 1.5:
            t = rng.choice(["car", "car", "sports", "maserati", "jeep", "truck", "moto", "moto"])
            VEHICLES.append(dict(type=t, x=round(x + ox, 1), y=round(y + 0.6, 1), z=round(z + oz, 1), rot=round(ang, 3), locked=False))
# Maserati MC20 supercars parked on the city streets and at the resort
for zz in city_zs[1:-1:2]:
    x = rng.choice(city_xs[1:-1]) + 9.5
    VEHICLES.append(dict(type="maserati", x=round(x, 1), y=round(sample(H, x, zz + 30) + 0.6, 1), z=round(zz + 30, 1), rot=0.0, locked=False))
rx_, rz_ = hotel["x"] + 26, hotel["z"] + 6
for k in range(2):
    VEHICLES.append(dict(type="maserati", x=round(rx_ + k * 4, 1), y=round(sample(H, rx_ + k * 4, rz_) + 0.6, 1), z=round(rz_, 1), rot=0.0, locked=False))
for pid, cnt in [("jungle", 3), ("ashfall", 4), ("volcano", 2), ("port", 3)]:
    p_ = next(p for p in POIS if p["id"] == pid)
    for _ in range(cnt):
        a = rng.random() * math.tau
        x, z = p_["x"] + math.cos(a) * 120, p_["z"] + math.sin(a) * 120
        if sample(H, x, z) > 1.5:
            veh(rng.choice(["jeep", "truck", "moto"]), x, z, rng.random() * math.tau)
# boats: anywhere along coasts near POIs + docks
for ex, ez in docks:
    VEHICLES.append(dict(type="boat", x=round(ex + 6, 1), y=0.3, z=round(ez, 1), rot=0.0, locked=False))
coast = np.argwhere((dout > 15) & (dout < 30))
for _ in range(36):
    iz, ix = coast[rng.randrange(len(coast))]
    VEHICLES.append(dict(type="boat", x=round(float(gx[ix]), 1), y=0.3, z=round(float(gx[iz]), 1), rot=round(rng.random() * 6.28, 2), locked=False))
VEHICLES.append(dict(type="boat", x=round(CX - 26, 1), y=0.3, z=round(pz0 + 14, 1), rot=0.0, locked=False))

# outdoor loot along roads/fields
for r in ROADS:
    for p in r["pts"][5::25]:
        a = rng.random() * math.tau
        x, z = p[0] + math.cos(a) * 14, p[2] + math.sin(a) * 14
        g = sample(H, x, z)
        if g > 1:
            LOOT.append([round(x, 2), round(g + 0.05, 2), round(z, 2), 0, 2 if rng.random() < 0.4 else 0])
for _ in range(500):
    x, z = rng.uniform(-5800, 5800), rng.uniform(-5800, 5800)
    g = sample(H, x, z)
    if 2 < g < 300:
        LOOT.append([round(x, 2), round(g + 0.05, 2), round(z, 2), 1, 1 if rng.random() < 0.15 else 0])

# ----------------------------------------------------------------------------------------------
# 8. flatten terrain under buildings (so floors never clip) and trees
# ----------------------------------------------------------------------------------------------
print("flatten + trees...")
for bld in BUILDINGS:
    r_ = math.hypot(bld["w"], bld["d"]) / 2 + 1
    sl = window(bld["x"], bld["z"], r_ + 8)
    d_ = np.sqrt((X[sl] - bld["x"]) ** 2 + (Z[sl] - bld["z"]) ** 2)
    k_ = 1 - smoothstep(r_, r_ + 8, d_)
    tgt = bld["base"] - 0.3
    H[sl] = np.where(k_ > 0, np.minimum(H[sl], H[sl] * (1 - k_) + tgt * k_) if True else H[sl], H[sl])

occ = road_mask.copy()
for bx_, bz_, br in footprints:
    sl = window(bx_, bz_, br + 4)
    occ[sl] |= ((X[sl] - bx_) ** 2 + (Z[sl] - bz_) ** 2) < (br + 4) ** 2
gzv, gxv = np.gradient(H, CELL)
slope = np.sqrt(gxv ** 2 + gzv ** 2)
jungle_mask = np.exp(-((X - P(200, 430)[0]) ** 2 + (Z - P(200, 430)[1]) ** 2) / (2 * 1100.0 ** 2))
TREES = []
cand = np.argwhere(land & ~occ & (H > 1.2) & (H < 420) & (slope < 0.75))
idx = np.random.permutation(len(cand))
inside_city = lambda x, z: CITY_X0 - 20 < x < CITY_X1 + 20 and CITY_Z0 - 20 < z < CITY_Z1 + 20
for n in idx:
    if len(TREES) >= 48000 * 5:
        break
    iz, ix = cand[n]
    x = float(gx[ix]) + rng.uniform(-2.5, 2.5)
    z = float(gx[iz]) + rng.uniform(-2.5, 2.5)
    h = float(H[iz, ix])
    dens = 0.22 + 0.6 * jungle_mask[iz, ix] + (0.3 if h < 14 else 0) - (0.25 if h > 250 else 0)
    if rng.random() > dens or inside_city(x, z):
        continue
    typ = 0 if h < 16 and rng.random() < 0.7 else (1 if rng.random() < 0.45 else 2)  # 0 palm, 1 broadleaf, 2 leafy plant
    TREES.append([round(x, 1), round(sample(H, x, z) - 0.1, 2), round(z, 1), typ, round(rng.uniform(0.8, 1.35), 2)])
    if len(TREES) >= 48000:
        break
# mossy boulders (cover) — type 3
ROCKS = 0
for n in idx[::7]:
    if ROCKS >= 5000:
        break
    iz, ix = cand[n]
    x = float(gx[ix]) + rng.uniform(-2.5, 2.5)
    z = float(gx[iz]) + rng.uniform(-2.5, 2.5)
    if inside_city(x, z) or rng.random() > 0.55:
        continue
    TREES.append([round(x, 1), round(sample(H, x, z) - 0.25, 2), round(z, 1), 3, round(rng.uniform(0.7, 1.9), 2)])
    ROCKS += 1

# ----------------------------------------------------------------------------------------------
# 9. write files
# ----------------------------------------------------------------------------------------------
print("writing...")
q = np.clip((H - HMIN) / (HMAX - HMIN) * 65535, 0, 65535).astype("<u2")
q.tofile(os.path.join(PUB, "heightmap.bin"))


def r2(a):
    return [round(float(v), 2) for v in a]


world = dict(
    version=1, seed=SEED, size=SIZE, res=RES, hmin=HMIN, hmax=HMAX, sea=0.0, lava=round(LAVA_Y, 1),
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
# 10. maps
# ----------------------------------------------------------------------------------------------
print("maps...")


def shaded(res):
    h = np.array(Image.fromarray(H).resize((res, res), Image.BILINEAR))
    gz_, gx_ = np.gradient(h, SIZE / res)
    shade = np.clip(0.75 + (-gx_ * 0.6 - gz_ * 0.6) * 0.9, 0.35, 1.25)
    img = np.zeros((res, res, 3), np.float32)
    deep, shallow = np.array([18, 62, 120]), np.array([60, 210, 210])
    t = np.clip(-h / 30, 0, 1)[..., None]
    water = shallow * (1 - t) + deep * t
    sand, grass, jungle, rock, ash = map(np.array, ([234, 216, 166], [120, 190, 90], [52, 120, 60], [130, 120, 110], [70, 60, 58]))
    land_c = np.where((h < 3)[..., None], sand, np.where((h < 60)[..., None], grass, jungle))
    land_c = np.where((h > 260)[..., None], rock, land_c)
    land_c = np.where((h > 420)[..., None], ash, land_c)
    img = np.where((h > 0.2)[..., None], land_c * shade[..., None], water)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def wpx(x, z, res):
    return ((x + SIZE / 2) / SIZE * res, (z + SIZE / 2) / SIZE * res)


def draw_map(res, annotate):
    im = shaded(res).convert("RGB")
    d = ImageDraw.Draw(im)
    s = res / SIZE
    for r in ROADS:
        pts = [wpx(p[0], p[2], res) for p in r["pts"]]
        d.line(pts, fill=(60, 60, 64), width=max(2, int(r["w"] * s * 1.4)))
        d.line(pts, fill=(251, 240, 0), width=1)
    pal = [tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c, _ in PALETTE]
    for i in range(0, len(BOXES)):
        b = BOXES[i]
        if b[3] * b[5] < 30 and b[4] < 3:
            continue
        x0, z0 = wpx(b[0] - b[3] / 2, b[2] - b[5] / 2, res)
        x1, z1 = wpx(b[0] + b[3] / 2, b[2] + b[5] / 2, res)
        d.rectangle([x0, z0, max(x1, x0 + 1), max(z1, z0 + 1)], fill=pal[b[6]])
    vx, vz = wpx(VX, VZ, res)
    d.ellipse([vx - 150 * s, vz - 150 * s, vx + 150 * s, vz + 150 * s], fill=(255, 106, 26))
    if not annotate:
        return im
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", max(12, res // 85))
        small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", max(10, res // 150))
    except OSError:
        font = small = ImageFont.load_default()
    for t in TREES[::6]:
        x, z = wpx(t[0], t[2], res)
        im.putpixel((int(min(res - 1, x)), int(min(res - 1, z))), (30, 90, 40))
    tierc = [(200, 200, 200), (80, 200, 90), (60, 140, 255), (180, 90, 255), (255, 190, 30)]
    for i in range(0, len(LOOT)):
        l = LOOT[i]
        if l[4] == 1:
            x, z = wpx(l[0], l[2], res)
            d.rectangle([x - 2, z - 2, x + 2, z + 2], fill=tierc[l[3]], outline=(0, 0, 0))
    vcol = dict(car=(255, 255, 255), sports=(255, 80, 80), maserati=(251, 240, 0), jeep=(150, 200, 80), truck=(200, 160, 90), moto=(255, 140, 0),
                boat=(255, 120, 200), heli=(120, 220, 255), apache=(255, 60, 60), tank=(255, 60, 60))
    for v in VEHICLES:
        x, z = wpx(v["x"], v["z"], res)
        rr = 5 if v["type"] in ("heli", "apache", "tank") else 3
        d.ellipse([x - rr, z - rr, x + rr, z + rr], fill=vcol[v["type"]], outline=(0, 0, 0))
        if v["type"] in ("heli", "apache", "tank"):
            d.text((x + 7, z - 7), v["type"].upper() + (" (keycard)" if v["locked"] else ""), fill=(255, 255, 255), font=small,
                   stroke_width=2, stroke_fill=(0, 0, 0))
    for b_ in BOSSES:
        x, z = wpx(b_["x"], b_["z"], res)
        d.regular_polygon((x, z, 11), 3, fill=(220, 30, 30), outline=(255, 255, 255))
        d.text((x + 13, z + 2), "BOSS: " + b_["name"], fill=(255, 220, 220), font=small, stroke_width=2, stroke_fill=(0, 0, 0))
    x, z = wpx(BUNKER["x"], BUNKER["z"], res)
    d.rectangle([x - 8, z - 8, x + 8, z + 8], fill=(242, 194, 48), outline=(0, 0, 0), width=2)
    d.text((x + 11, z + 4), "KEYCARD BUNKER (tank)", fill=(255, 240, 150), font=small, stroke_width=2, stroke_fill=(0, 0, 0))
    for p in POIS:
        x, z = wpx(p["x"], p["z"], res)
        d.text((x, z), p["name"].upper(), fill=(255, 255, 255), font=font, anchor="mm", stroke_width=3, stroke_fill=(0, 0, 0))
    # grid + legend
    for i in range(13):
        c_ = i * res / 12
        d.line([(c_, 0), (c_, res)], fill=(255, 255, 255, 60), width=1)
        d.line([(0, c_), (res, c_)], fill=(255, 255, 255, 60), width=1)
        if i < 12:
            d.text((c_ + 4, 4), "ABCDEFGHIJKL"[i], fill=(255, 255, 255), font=small)
            d.text((4, c_ + 4), str(i + 1), fill=(255, 255, 255), font=small)
    lg = ["RARIBLE ROYALE - 12 x 12 km (grid = 1 km)",
          f"{len(BUILDINGS)} enterable buildings, {sum(b['floors'] for b in BUILDINGS)} floors, every roof reachable",
          f"{len(LOOT)} loot spawns, {sum(1 for l in LOOT if l[4] == 1)} chests (squares by tier)",
          f"{len(VEHICLES)} vehicles, {len(ROADS)} roads, {len(TREES)} trees",
          "Red triangles: world bosses -> keycards",
          "Yellow square: keycard bunker (tank)"]
    y = res - 20 - len(lg) * (res // 70)
    d.rectangle([10, y - 10, res // 2.2, res - 10], fill=(0, 0, 0))
    for line in lg:
        d.text((20, y), line, fill=(251, 240, 0) if line.startswith("RARIBLE") else (255, 255, 255), font=small)
        y += res // 70
    return im


draw_map(1024, False).save(os.path.join(PUB, "minimap.jpg"), quality=88)
draw_map(3072, True).save(os.path.join(OUT, "map_topdown.png"))

stats = dict(buildings=len(BUILDINGS), floors=sum(b["floors"] for b in BUILDINGS), boxes=len(BOXES), ramps=len(RAMPS),
             loot=len(LOOT), chests=sum(1 for l in LOOT if l[4] == 1), vehicles=len(VEHICLES), trees=len(TREES),
             roads=len(ROADS), rim=round(RIM, 1), lava=round(LAVA_Y, 1),
             json_mb=round(os.path.getsize(os.path.join(PUB, "world.json")) / 1e6, 2))
print(json.dumps(stats, indent=1))
