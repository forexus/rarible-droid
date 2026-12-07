#!/usr/bin/env python3
"""
Rarible Royale - procedural city generator for Blender (runs headless through the `bpy` module:
`pip install bpy`, then `python3 tools/royale/blender_city.py`).

Reads   public/royale/planet/planet.json        every building part (footprint, floors, doors, roof, style)
        tools/royale/out/<city>_streets.json     street surfaces, markings and props from globe3d.py
Writes  public/royale/planet/bld_<group>.glb    one mesh per building ("b<part index>"), in the building's own
                                                frame (x east, y up = metres above sea level, z south, yawed)
        public/royale/planet/<city>_streets.glb  asphalt, curbs, sidewalks, medians and paint, city tangent plane
        public/royale/planet/props.glb           street lamp and traffic light
        planet.json                              + per part "model" and "deco" (extra colliders: roof gear, chimneys)

Every building is unique: its style, colour, window rhythm, balconies, shop fronts, awnings, cornices, roof gear
and chimneys come from its seed. Facades are tiled with the painted atlas (textures_city.py), one cell per bay
and storey, so window variants line up floor by floor. Door openings match the collision walls exactly.
"""
import json, math, os, random, sys, time
import numpy as np
import bpy

ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale", "planet"))
P = json.load(open(os.path.join(PUB, "planet.json")))
PAL = [p["c"] for p in P["palette"]]

MATS = ["facade", "trim", "metal", "gravel", "tile", "roofmetal", "awning", "sign", "glass", "asphalt", "paver", "curb", "grass", "paint", "glow", "wood", "plaster", "plank", "path", "water", "block"]
MI = {m: i for i, m in enumerate(MATS)}
T = 0.3       # wall thickness of the collision walls
OFF = 0.04    # facade skin sits this far outside them
CELLS = 8
CW, CH = 3.4, 3.6
EPS = 2.0 / 4096


def lin(hexcol, mul=1.0):
    h = hexcol.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(min(1.0, ((v + 0.055) / 1.055) ** 2.4 * mul if v > 0.04045 else v / 12.92 * mul) for v in c) + (1.0,)


WHITE = (1.0, 1.0, 1.0, 1.0)


class MB:
    """mesh builder: faces with per-corner UV and colour, flat shaded, material per face"""

    def __init__(self):
        self.v, self.f, self.uv, self.col, self.mat = [], [], [], [], []

    def face(self, pts, uvs, mat, col=WHITE, nrm=None):
        pts = [tuple(map(float, p)) for p in pts]
        if nrm is not None:
            nx = ny = nz = 0.0
            for i in range(len(pts)):
                a, b = pts[i], pts[(i + 1) % len(pts)]
                nx += (a[1] - b[1]) * (a[2] + b[2])
                ny += (a[2] - b[2]) * (a[0] + b[0])
                nz += (a[0] - b[0]) * (a[1] + b[1])
            if nx * nrm[0] + ny * nrm[1] + nz * nrm[2] < 0:
                pts, uvs = pts[::-1], uvs[::-1]
        base = len(self.v)
        self.v += pts
        self.f.append(list(range(base, base + len(pts))))
        self.uv.append(list(uvs))
        self.col.append(col)
        self.mat.append(MI[mat])

    def box(self, c, ax, ay, az, sx, sy, sz, mat, col=WHITE, tile=2.0, skip=()):
        """oriented box: centre c, unit axes ax (width sx), ay (height sy), az (depth sz)"""
        c, ax, ay, az = map(np.asarray, (c, ax, ay, az))
        hx, hy, hz = ax * sx / 2, ay * sy / 2, az * sz / 2
        faces = {
            "+z": ([c - hx - hy + hz, c + hx - hy + hz, c + hx + hy + hz, c - hx + hy + hz], az, sx, sy),
            "-z": ([c + hx - hy - hz, c - hx - hy - hz, c - hx + hy - hz, c + hx + hy - hz], -az, sx, sy),
            "+x": ([c + hx - hy + hz, c + hx - hy - hz, c + hx + hy - hz, c + hx + hy + hz], ax, sz, sy),
            "-x": ([c - hx - hy - hz, c - hx - hy + hz, c - hx + hy + hz, c - hx + hy - hz], -ax, sz, sy),
            "+y": ([c - hx + hy + hz, c + hx + hy + hz, c + hx + hy - hz, c - hx + hy - hz], ay, sx, sz),
            "-y": ([c - hx - hy - hz, c + hx - hy - hz, c + hx - hy + hz, c - hx - hy + hz], -ay, sx, sz),
        }
        for k, (pts, n, a, b) in faces.items():
            if k in skip:
                continue
            u, v = a / tile, b / tile
            self.face(pts, [(0, 0), (u, 0), (u, v), (0, v)], mat, col, nrm=n)

    def cyl(self, c, r, h, mat, col=WHITE, n=10, r2=None, caps=True):
        c = np.asarray(c, float)
        r2 = r if r2 is None else r2
        for i in range(n):
            a0, a1 = i / n * math.tau, (i + 1) / n * math.tau
            p = [c + [math.cos(a0) * r, 0, math.sin(a0) * r], c + [math.cos(a1) * r, 0, math.sin(a1) * r],
                 c + [math.cos(a1) * r2, h, math.sin(a1) * r2], c + [math.cos(a0) * r2, h, math.sin(a0) * r2]]
            nm = [math.cos((a0 + a1) / 2), 0, math.sin((a0 + a1) / 2)]
            self.face(p, [(i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, h / 2), (i / n, h / 2)], mat, col, nrm=nm)
        if caps:
            top = [c + [math.cos(i / n * math.tau) * r2, h, math.sin(i / n * math.tau) * r2] for i in range(n)]
            self.face(top, [(0.5 + 0.5 * math.cos(i / n * math.tau), 0.5 + 0.5 * math.sin(i / n * math.tau)) for i in range(n)], mat, col, nrm=(0, 1, 0))


def clip_rect(poly, x0, y0, x1, y1):
    """Sutherland-Hodgman: clip a convex polygon [(s, y)] to an axis-aligned rectangle"""
    def clip(pts, inside, inter):
        out = []
        for i in range(len(pts)):
            a, b = pts[i - 1], pts[i]
            ia, ib = inside(a), inside(b)
            if ib:
                if not ia:
                    out.append(inter(a, b))
                out.append(b)
            elif ia:
                out.append(inter(a, b))
        return out

    def ix(a, b, x):
        t = (x - a[0]) / (b[0] - a[0])
        return (x, a[1] + (b[1] - a[1]) * t)

    def iy(a, b, y):
        t = (y - a[1]) / (b[1] - a[1])
        return (a[0] + (b[0] - a[0]) * t, y)

    pts = poly
    for inside, inter in ((lambda p: p[0] >= x0, lambda a, b: ix(a, b, x0)), (lambda p: p[0] <= x1, lambda a, b: ix(a, b, x1)),
                          (lambda p: p[1] >= y0, lambda a, b: iy(a, b, y0)), (lambda p: p[1] <= y1, lambda a, b: iy(a, b, y1))):
        if not pts:
            return []
        pts = clip(pts, inside, inter)
    return pts


# ------------------------------------------------------------------------------------------------
STY = {
    "panel": dict(row=0, win=[0, 1, 2, 3], alt=7, alt_every=3, blank=4, gwin=6, bay=3.3, plinth=0.6),
    "brick": dict(row=1, win=[0, 1, 2, 3], alt=7, alt_every=0, blank=4, gwin=6, bay=3.0, cornice=True, band=True, quoin=True, plinth=0.7),
    "plaster": dict(row=2, win=[0, 1, 2, 3], alt=7, alt_every=4, blank=4, gwin=6, bay=3.1, cornice=True, band=True, balcony=0.3, plinth=0.5),
    "glass": dict(row=3, win=[0, 1, 2, 3], alt=None, alt_every=0, blank=4, gwin=6, bay=3.4, fins=True, crown=True),
    "modern": dict(row=4, win=[0, 1, 2, 3], alt=7, alt_every=2, blank=4, gwin=6, bay=3.4, brise=True, plinth=0.4),
    "house": dict(row=6, win=[0, 1, 2, 3], alt=7, alt_every=2, blank=5, gwin=0, bay=3.2, plinth=0.5),
    "villa": dict(row=2, win=[0, 1, 2, 3], alt=7, alt_every=2, blank=4, gwin=6, bay=3.2, cornice=True, plinth=0.4),
    "warehouse": dict(row=7, win=[0, 0, 0, 1], alt=None, alt_every=0, blank=0, gwin=0, bay=3.4),
    "rustic": dict(row=7, win=[4], alt=None, alt_every=0, blank=5, gwin=4, bay=3.0),
    "military": dict(row=7, win=[6], alt=None, alt_every=0, blank=6, gwin=6, bay=3.2, plinth=0.5),
    "station": dict(row=7, win=[7], alt=None, alt_every=0, blank=7, gwin=7, bay=3.4),
}
SHOP_ROW = 5
VIVID = ["#c0392b", "#27ae60", "#2980b9", "#e67e22", "#f1c40f", "#8e44ad", "#16a085", "#d35400", "#2c3e50"]


def cell_uv(row, col, f):
    """atlas UV of a fraction (fu, fv) inside cell (row, col); v measured upward"""
    fu, fv = f
    fu = min(max(fu, 0.0), 1.0)
    fv = min(max(fv, 0.0), 1.0)
    u = (col + EPS * CELLS + fu * (1 - 2 * EPS * CELLS)) / CELLS
    v = 1.0 - (row + 1) / CELLS + (EPS * CELLS + fv * (1 - 2 * EPS * CELLS)) / CELLS
    return (u, v)


class Building:
    def __init__(self, idx, p):
        self.i, self.p = idx, p
        self.rng = random.Random(p.get("seed", idx))
        self.mb = MB()
        self.deco = []
        self.w, self.d = p["w"], p["dd"]
        self.base = p["base"]
        self.fl = p["floors"]
        self.fh = p.get("fh") or 3.6
        dr = p.get("dr") or [0, 1.8, 2.6, 0, self.fl * self.fh + 1.1, self.fh, -self.w / 2 + 2, self.fh * 1.55, self.d / 2 - 3.5]
        self.dx, self.dw, self.dh, self.side_door, self.Hrel = dr[0], dr[1], dr[2], dr[3], dr[4]
        self.x0, self.L, self.zB0 = dr[6], dr[7], dr[8]
        self.top = self.fl * self.fh
        self.style = p.get("style", "plaster")
        self.S = STY.get(self.style if self.style != "shop" else "plaster", STY["plaster"])
        self.tint = lin(p.get("tint", "#e0dccf"))
        self.trim = tuple(0.55 + 0.45 * c for c in self.tint[:3]) + (1.0,)
        self.dark = tuple(0.5 * c for c in self.tint[:3]) + (1.0,)
        self.gable = bool(p.get("gable"))
        self.shop = self.style == "shop" or (p["kind"] in ("shop",))
        if self.style == "shop":
            r = self.rng.random()
            self.S = STY["plaster"] if r < 0.5 else STY["brick"] if r < 0.75 else STY["panel"]
            if self.S is STY["brick"]:
                self.tint = lin(self.rng.choice(["#b5654a", "#9a5a44", "#c27a55", "#d6b98a"]))
        self.sides = []
        w, d = self.w, self.d
        for n, L in (((0, 0, -1), w), ((1, 0, 0), d), ((0, 0, 1), w), ((-1, 0, 0), d)):
            n = np.array(n, float)
            a = np.array([n[2], 0.0, -n[0]])
            half = d / 2 if n[2] else w / 2
            o = n * half - a * L / 2
            self.sides.append(dict(n=n, a=a, o=o, L=L))

    # side coordinates: s along the face (0..L), y above the base, depth outward from the wall plane
    def P(self, side, s, y, depth=OFF):
        return side["o"] + side["a"] * s + np.array([0, self.base + y, 0]) + side["n"] * depth

    def wall_poly(self, side, poly, row, col, depth=OFF, bay=CW, rowh=CH, s_origin=0.0, y_origin=0.0, col_fn=None):
        """tile a convex polygon [(s, y)] of wall with atlas cells (bay x rowh each)"""
        ss = [q[0] for q in poly]
        ys = [q[1] for q in poly]
        j0, j1 = int(math.floor((min(ss) - s_origin) / bay + 1e-6)), int(math.ceil((max(ss) - s_origin) / bay - 1e-6))
        k0, k1 = int(math.floor((min(ys) - y_origin) / rowh + 1e-6)), int(math.ceil((max(ys) - y_origin) / rowh - 1e-6))
        for j in range(j0, max(j1, j0 + 1)):
            for k in range(k0, max(k1, k0 + 1)):
                xa, ya = s_origin + j * bay, y_origin + k * rowh
                piece = clip_rect(poly, xa, ya, xa + bay, ya + rowh)
                if len(piece) < 3:
                    continue
                c = col if col_fn is None else col_fn(j, k)
                pts = [self.P(side, s, y, depth) for s, y in piece]
                uvs = [cell_uv(row, c, ((s - xa) / bay, (y - ya) / rowh)) for s, y in piece]
                self.mb.face(pts, uvs, "facade", self.tint, nrm=side["n"])

    def cell_quad(self, side, s0, s1, y0, y1, row, col, depth=OFF, fv=(0.0, 1.0), fu=(0.0, 1.0), tint=None):
        pts = [self.P(side, s0, y0, depth), self.P(side, s1, y0, depth), self.P(side, s1, y1, depth), self.P(side, s0, y1, depth)]
        uvs = [cell_uv(row, col, (fu[0], fv[0])), cell_uv(row, col, (fu[1], fv[0])), cell_uv(row, col, (fu[1], fv[1])), cell_uv(row, col, (fu[0], fv[1]))]
        self.mb.face(pts, uvs, "facade", tint or self.tint, nrm=side["n"])

    def sbox(self, side, s0, s1, y0, y1, d0, d1, mat, col=None, tile=2.0, skip=()):
        """a box against a facade: s0..s1 along, y0..y1 up, d0..d1 outward"""
        c = self.P(side, (s0 + s1) / 2, (y0 + y1) / 2, (d0 + d1) / 2)
        self.mb.box(c, side["a"], (0, 1, 0), side["n"], abs(s1 - s0), abs(y1 - y0), abs(d1 - d0), mat, col or self.trim, tile, skip)

    def lbox(self, x0, y0, z0, x1, y1, z1, mat, col=None, tile=2.0, collide=False, skip=()):
        c = ((x0 + x1) / 2, self.base + (y0 + y1) / 2, (z0 + z1) / 2)
        self.mb.box(c, (1, 0, 0), (0, 1, 0), (0, 0, 1), abs(x1 - x0), abs(y1 - y0), abs(z1 - z0), mat, col or self.trim, tile, skip)
        if collide:
            self.deco.append([round(c[0], 3), round(c[1], 3), round(c[2], 3), round(abs(x1 - x0), 3), round(abs(y1 - y0), 3), round(abs(z1 - z0), 3)])

    # --------------------------------------------------------------------------------------------
    def doors_on(self, si):
        """door openings on a side as (s0, s1, height)"""
        out = []
        if si == 0:
            # front side runs from x = +w/2 toward -w/2: s = w/2 - x
            c = self.w / 2 - self.dx
            out.append((c - self.dw / 2, c + self.dw / 2, self.dh))
        if si == 1 and self.side_door:
            c = self.d / 2  # side door spans z in [-1, 1]; s = d/2 - z
            out.append((c - 1.0, c + 1.0, self.dh))
        return out

    def build(self):
        S = self.S
        rng = self.rng
        row = S["row"]
        nsub = max(1, round(self.fh / CH))  # tall storeys get two rows of cells
        rowh = self.fh / nsub
        winset = S["win"]
        alt_every = S["alt_every"]
        alt_phase = rng.randrange(max(1, alt_every)) if alt_every else 0
        ground_shop = self.shop
        shop_cells = [c for c in (0, 1, 3, 4, 7) if rng.random() < 0.7] or [0]
        if rng.random() < 0.25:
            shop_cells += [2]
        awning_mode = rng.choice(["awning", "awning", "sign", "both"]) if ground_shop else None
        awning_col = lin(rng.choice(VIVID))
        sign_col = lin(rng.choice(VIVID), 1.0)
        for si, side in enumerate(self.sides):
            L = side["L"]
            nb = max(1, round(L / S["bay"]))
            bw = L / nb
            doors = self.doors_on(si)
            colpat = []
            for j in range(nb):
                alt = S["alt"] is not None and alt_every and (j % alt_every == alt_phase) and nb > 2 and si % 2 == 0
                colpat.append(alt)
            # upper storeys
            for k in range(self.fl):
                for sub in range(nsub):
                    y0 = k * self.fh + sub * rowh
                    y1 = y0 + rowh
                    if k == 0 and sub == 0:
                        continue  # ground row below
                    for j in range(nb):
                        s0, s1 = j * bw, (j + 1) * bw
                        if colpat[j]:
                            cidx = S["alt"]
                        elif (j == 0 or j == nb - 1) and nb >= 5 and si % 2 == 1 and rng.random() < 0.5:
                            cidx = S["blank"]
                        else:
                            cidx = winset[rng.randrange(len(winset))]
                        if self.style == "warehouse" and k == 0:
                            cidx = 0
                        self.cell_quad(side, s0, s1, y0, y1, row, cidx)
            # ground row: shop fronts / windows, with real door openings cut out
            y1g = rowh
            segs = []
            cur = 0.0
            for (a, b, h) in sorted(doors):
                segs.append((cur, a, None))
                segs.append((a, b, h))
                cur = b
            segs.append((cur, L, None))
            for (a, b, h) in segs:
                if b - a < 0.05:
                    continue
                if h is None:
                    n = max(1, round((b - a) / bw))
                    gw = (b - a) / n
                    for j in range(n):
                        s0, s1 = a + j * gw, a + (j + 1) * gw
                        if ground_shop and si == 0:
                            rr, cc = SHOP_ROW, rng.choice(shop_cells)
                        elif self.style == "warehouse":
                            rr, cc = row, 0
                        else:
                            rr, cc = row, S["gwin"] if si in (0, 2) else S["win"][0]
                        self.cell_quad(side, s0, s1, 0.0, y1g, rr, cc)
                        if ground_shop and si == 0 and awning_mode:
                            self.shopfront_dressing(side, s0, s1, awning_mode, awning_col, sign_col)
                else:
                    # wall above the opening, door reveal, frame
                    blank = S["blank"] if not (ground_shop and si == 0) else 4
                    rr = row if not (ground_shop and si == 0) else SHOP_ROW
                    if y1g > h:
                        self.cell_quad(side, a, b, h, y1g, rr, blank, fv=(h / y1g, 1.0), fu=(0.0, (b - a) / bw))
                    self.door_dressing(side, a, b, h, big=self.style in ("warehouse",) or b - a > 3.0)
            # parapet / gable wall above the top storey
            if self.gable:
                self.wall_poly(side, [(0, self.top), (L, self.top), (L, self.Hrel), (0, self.Hrel)], row, S["blank"], bay=bw, rowh=rowh)
                if si in (1, 3):
                    pitch = self.p.get("pitch") or 0.55
                    apex = self.Hrel + self.d / 2 * pitch
                    self.wall_poly(side, [(0, self.Hrel), (L, self.Hrel), (L / 2, apex)], row, S["blank"], bay=bw, rowh=rowh, y_origin=self.Hrel)
            else:
                if S.get("crown"):
                    self.sbox(side, -0.05, L + 0.05, self.top, self.Hrel + 0.1, 0.0, OFF + 0.06, "metal", (0.35, 0.38, 0.42, 1.0))
                else:
                    self.wall_poly(side, [(0, self.top), (L, self.top), (L, self.Hrel), (0, self.Hrel)], row, S["blank"], bay=bw, rowh=rowh)
            self.side_details(si, side, nb, bw, colpat)
        if self.gable:
            self.gable_roof()
        else:
            self.flat_roof()
        self.corner_details()
        return self.mb

    # --------------------------------------------------------------------------------------------
    # the inside: painted walls with daylight windows, railings round the stair well, a little furniture
    def iquad(self, side, s0, s1, y0, y1, mat, col, depth, tile=2.0):
        pts = [self.P(side, s0, y0, depth), self.P(side, s1, y0, depth), self.P(side, s1, y1, depth), self.P(side, s0, y1, depth)]
        self.mb.face(pts, [(s0 / tile, y0 / tile), (s1 / tile, y0 / tile), (s1 / tile, y1 / tile), (s0 / tile, y1 / tile)], mat, col, nrm=-side["n"])

    def rail(self, xa, za, xb, zb, y):
        dk = (0.09, 0.09, 0.1, 1.0)
        x0, x1, z0, z1 = min(xa, xb), max(xa, xb), min(za, zb), max(za, zb)
        ends = ("-x", "+x", "-y") if x1 - x0 > z1 - z0 else ("-z", "+z", "-y")
        for yy in (1.0, 0.52):
            self.lbox(x0 - 0.03, y + yy - 0.03, z0 - 0.03, x1 + 0.03, y + yy + 0.03, z1 + 0.03, "metal", dk, skip=ends)
        Ln = math.hypot(xb - xa, zb - za)
        n = max(1, round(Ln / 1.6))
        for i in range(n + 1):
            px, pz = xa + (xb - xa) * i / n, za + (zb - za) * i / n
            self.lbox(px - 0.025, y, pz - 0.025, px + 0.025, y + 0.97, pz + 0.025, "metal", dk, skip=("+y", "-y", "-x", "-z"))
        self.deco.append([round((x0 + x1) / 2, 3), round(self.base + y + 0.52, 3), round((z0 + z1) / 2, 3), round(x1 - x0 + 0.1, 3), 1.04, round(z1 - z0 + 0.1, 3)])

    def interior(self):
        rng = random.Random(self.p.get("seed", self.i) * 7 + 3)
        S = self.S
        fl, fh, w, d = self.fl, self.fh, self.w, self.d
        bare = self.style in ("warehouse", "rustic", "military", "station") or self.p["kind"] in ("barn", "hangar", "warehouse", "factory", "watch", "hut", "shack")
        wall = lin(rng.choice(["#ece4d2", "#e2e8e4", "#e9dcc8", "#dde3ec", "#ebe2da", "#d6dfd4", "#efe6c9", "#e6dada"])) if not bare else (0.5, 0.5, 0.48, 1.0)
        dado = tuple(c * (0.62 if not bare else 0.85) for c in wall[:3]) + (1.0,)
        white = (0.93, 0.93, 0.91, 1.0)
        sky = (0.62, 0.8, 0.98, 1.0)
        din = -T - 0.012
        x0, Lst, zB0 = self.x0, self.L, self.zB0
        for si, side in enumerate(self.sides):
            L = side["L"]
            nb = max(1, round(L / S["bay"]))
            bw = L / nb
            doors = self.doors_on(si)
            for k in range(fl):
                y0, y1 = k * fh, (k + 1) * fh - 0.3
                cuts = sorted(doors) if k == 0 else []
                cur = T
                for (a, b, h) in cuts + [(L - T, L - T, 0)]:
                    if a > cur + 0.02:
                        self.iquad(side, cur, a, y0, y0 + 1.0, "plaster", dado, din)
                        self.iquad(side, cur, a, y0 + 1.0, y1, "plaster", wall, din)
                    if b > a and y1 > h:
                        self.iquad(side, a, b, h, y1, "plaster", wall, din)
                    cur = b
                if bare:
                    continue
                for j in range(nb):
                    sc = (j + 0.5) * bw
                    shopw = self.shop and si == 0 and k == 0
                    ww = bw - 0.7 if shopw else min(1.5, bw - 1.2)
                    if ww < 0.7:
                        continue
                    s0, s1 = sc - ww / 2, sc + ww / 2
                    if s0 < T + 0.3 or s1 > L - T - 0.3 or any(a - 0.35 < s1 and b + 0.35 > s0 for (a, b, h) in cuts):
                        continue
                    if si == 2 and x0 - 0.7 < -w / 2 + sc < x0 + Lst + 0.7:
                        continue  # the stairs run along this wall
                    yb, yt = (y0 + 0.55, y0 + 2.7) if shopw else (y0 + 0.95, min(y0 + 2.3, y1 - 0.3))
                    self.iquad(side, s0, s1, yb, yt, "sign", sky, din - 0.008, tile=40.0)
                    # one white panel behind the pane reads as the frame (a few thousand windows: keep them cheap)
                    fw = 0.07
                    self.iquad(side, s0 - fw, s1 + fw, yb - fw, yt + fw, "wood", white, din - 0.004, tile=40.0)
        # railings round the stair well on every upper floor (and the roof or attic)
        zA0, zA1 = zB0 + 1.6, zB0 + 3.2
        for k in range(1, fl + 1):
            y = k * fh
            self.rail(x0, zB0 - 0.07, x0 + Lst, zB0 - 0.07, y)
            arrive_hi = (k - 1) % 2 == 0   # the flight from below lands at x0 + L
            xe = x0 - 0.07 if arrive_hi else x0 + Lst + 0.07
            self.rail(xe, zB0, xe, zA1, y)
            if k == fl:
                if arrive_hi:
                    self.rail(x0 + Lst + 0.07, zB0, x0 + Lst + 0.07, zA0, y)
                else:
                    self.rail(x0 - 0.07, zA0, x0 - 0.07, zA1, y)
        if bare:
            return
        # furniture: the ground floor, and the floor above in small houses
        fx0, fx1, fz0, fz1 = -w / 2 + T + 0.25, w / 2 - T - 0.25, -d / 2 + T + 0.25, zB0 - 1.0
        if fz1 - fz0 < 2.4 or fx1 - fx0 < 4.0:
            return
        doorx = self.dx
        fab = [lin(c) for c in ("#8a4b3c", "#3e5f7a", "#5d7a4a", "#7a6a8e", "#b08a4a", "#444c58")]
        woodc = [lin(c) for c in ("#6b4a2f", "#8a6238", "#4f3a2a", "#a07848")]

        def put(xa, ya, za, xb, yb_, zb, mat, col, solid=False, skip=("-y",)):
            self.lbox(min(xa, xb), ya, min(za, zb), max(xa, xb), yb_, max(za, zb), mat, col, tile=1.5, collide=solid, skip=skip)

        for k in range(min(fl, 2 if fl <= 2 else 1)):
            y = k * fh
            wc, fc = rng.choice(woodc), rng.choice(fab)
            # ceiling light
            self.mb.cyl((0.0, self.base + y + fh - 0.36, (fz0 + fz1) / 2), 0.28, 0.06, "glow", (1.0, 0.93, 0.78, 1.0), n=8)
            if self.shop and k == 0:
                # a counter across the back and shelves down the side walls
                cl = min(4.5, (fx1 - fx0) - 3.0)
                put(-cl / 2, y, fz1 - 0.75, cl / 2, y + 1.0, fz1 - 0.1, "wood", wc, solid=True)
                put(-cl / 2 - 0.05, y + 1.0, fz1 - 0.8, cl / 2 + 0.05, y + 1.05, fz1 - 0.05, "wood", white)
                for sx in (fx0, fx1 - 0.4):
                    zs0, zs1 = fz0 + (1.9 if abs(doorx - sx) < 2.2 else 0.3), fz1 - 1.4
                    if zs1 - zs0 > 1.2:
                        put(sx, y, zs0, sx + 0.4, y + 2.0, zs1, "wood", wc, solid=True)
                        for q in range(3):
                            put(sx - 0.02, y + 0.45 + q * 0.5, zs0 + 0.08, sx + 0.42, y + 0.75 + q * 0.5, zs1 - 0.08, "wood", rng.choice(fab), skip=("-y", "+y"))
                continue
            # sofa or bed against the right wall, a bookcase on the left, a table in the middle
            zc = (fz0 + fz1) / 2
            if self.side_door:
                zc = max(zc, 2.3)   # keep the side door clear
                if zc + 1.0 > fz1:
                    continue
            if k == 0:
                put(fx1 - 0.9, y, zc - 1.0, fx1, y + 0.42, zc + 1.0, "wood", fc, solid=True)
                put(fx1 - 0.22, y + 0.42, zc - 1.0, fx1, y + 0.85, zc + 1.0, "wood", fc)
                for zz in (zc - 1.0, zc + 0.82):
                    put(fx1 - 0.9, y + 0.42, zz, fx1 - 0.22, y + 0.62, zz + 0.18, "wood", fc)
            else:
                put(fx1 - 2.0, y, zc - 0.8, fx1, y + 0.32, zc + 0.8, "wood", wc, solid=True)
                put(fx1 - 1.95, y + 0.32, zc - 0.75, fx1 - 0.05, y + 0.5, zc + 0.75, "wood", white)
                put(fx1 - 0.5, y + 0.5, zc - 0.6, fx1 - 0.12, y + 0.6, zc + 0.6, "wood", fc)
                put(fx1 - 0.08, y, zc - 0.85, fx1, y + 0.95, zc + 0.85, "wood", wc)
            bz = zc if abs(doorx - fx0) > 2.4 or fz0 + 2.2 < zc - 0.6 else fz1 - 0.7
            put(fx0, y, bz - 0.6, fx0 + 0.35, y + 1.9, bz + 0.6, "wood", wc, solid=True)
            for q in range(4):
                put(fx0 + 0.34, y + 0.2 + q * 0.42, bz - 0.55, fx0 + 0.37, y + 0.5 + q * 0.42, bz + 0.55, "wood", rng.choice(fab), skip=("-y", "+y", "-x"))
            if fx1 - fx0 > 6.5 and fz1 - fz0 > 3.0:
                tx, tz = (fx0 + fx1) / 2 + (1.2 if abs(doorx) < 1.5 else 0.0), max(zc, fz0 + 2.3)
                put(tx - 0.8, y + 0.7, tz - 0.45, tx + 0.8, y + 0.76, tz + 0.45, "wood", wc, solid=False)
                self.deco.append([round(tx, 3), round(self.base + y + 0.38, 3), round(tz, 3), 1.6, 0.76, 0.9])
                for lx, lz in ((-0.72, -0.37), (0.72, -0.37), (-0.72, 0.37), (0.72, 0.37)):
                    put(tx + lx - 0.03, y, tz + lz - 0.03, tx + lx + 0.03, y + 0.7, tz + lz + 0.03, "wood", wc, skip=("-y", "+y"))
                for cz_ in (tz - 0.85, tz + 0.55):
                    put(tx - 0.22, y + 0.4, cz_, tx + 0.22, y + 0.45, cz_ + 0.3, "wood", fc)
                    put(tx - 0.22, y + 0.45, cz_ + (0.0 if cz_ < tz else 0.26), tx + 0.22, y + 0.9, cz_ + (0.04 if cz_ < tz else 0.3), "wood", fc)
            # a rug
            self.mb.face([(-1.2 + doorx * 0.0, self.base + y + 0.012, zc - 0.8), (1.2, self.base + y + 0.012, zc - 0.8), (1.2, self.base + y + 0.012, zc + 0.8), (-1.2, self.base + y + 0.012, zc + 0.8)],
                         [(0, 0), (1, 0), (1, 1), (0, 1)], "wood", rng.choice(fab), nrm=(0, 1, 0))

    # --------------------------------------------------------------------------------------------
    def shopfront_dressing(self, side, s0, s1, mode, acol, scol):
        if s1 - s0 < 1.6:
            return
        a0, a1 = s0 + 0.15, s1 - 0.15
        if mode in ("awning", "both"):
            yt, yb, out = 3.0, 2.45, 1.3
            p = [self.P(side, a0, yt, OFF), self.P(side, a1, yt, OFF), self.P(side, a1, yb, out), self.P(side, a0, yb, out)]
            slope = math.hypot(out, yt - yb)
            self.mb.face(p, [(0, 0), ((a1 - a0) / 2, 0), ((a1 - a0) / 2, slope / 2), (0, slope / 2)], "awning", acol, nrm=side["n"] + np.array([0, 1.5, 0]))
            self.mb.face(p[::-1], [(0, 0), ((a1 - a0) / 2, 0), ((a1 - a0) / 2, slope / 2), (0, slope / 2)][::-1], "awning", tuple(0.7 * c for c in acol[:3]) + (1,), nrm=-side["n"] - np.array([0, 1.5, 0]))
            # valance and side cheeks
            p2 = [self.P(side, a0, yb, out), self.P(side, a1, yb, out), self.P(side, a1, yb - 0.25, out), self.P(side, a0, yb - 0.25, out)]
            self.mb.face(p2, [(0, 0), ((a1 - a0) / 2, 0), ((a1 - a0) / 2, 0.12), (0, 0.12)], "awning", acol, nrm=side["n"])
            for s_ in (a0, a1):
                tri = [self.P(side, s_, yt, OFF), self.P(side, s_, yb, out), self.P(side, s_, yb - 0.25, out), self.P(side, s_, yb - 0.1, OFF)]
                self.mb.face(tri, [(0, 0), (0.6, 0), (0.6, 0.2), (0, 0.2)], "awning", acol, nrm=side["a"] * (1 if s_ == a1 else -1))
        if mode in ("sign", "both"):
            self.sbox(side, a0 + 0.2, a1 - 0.2, 3.05, 3.5, OFF, OFF + 0.14, "sign", scol, tile=1.0)

    def door_dressing(self, side, a, b, h, big=False):
        d0, d1 = -T - 0.02, OFF
        dk = (0.18, 0.18, 0.2, 1.0)
        # reveal: jambs and head through the wall thickness
        for s_, sgn in ((a, 1), (b, -1)):
            p = [self.P(side, s_, 0, d0), self.P(side, s_, 0, d1), self.P(side, s_, h, d1), self.P(side, s_, h, d0)]
            self.mb.face(p, [(0, 0), (0.2, 0), (0.2, h / 2), (0, h / 2)], "trim", self.trim, nrm=side["a"] * sgn)
        p = [self.P(side, a, h, d0), self.P(side, b, h, d0), self.P(side, b, h, d1), self.P(side, a, h, d1)]
        self.mb.face(p, [(0, 0), ((b - a) / 2, 0), ((b - a) / 2, 0.2), (0, 0.2)], "trim", self.trim, nrm=(0, -1, 0))
        # frame
        fw = 0.1
        self.sbox(side, a - fw, a, 0, h + fw, OFF, OFF + 0.06, "metal", dk)
        self.sbox(side, b, b + fw, 0, h + fw, OFF, OFF + 0.06, "metal", dk)
        self.sbox(side, a - fw, b + fw, h, h + fw, OFF, OFF + 0.06, "metal", dk)
        if big:
            self.sbox(side, a - 0.2, b + 0.2, h + 0.1, h + 0.55, OFF, OFF + 0.35, "metal", (0.3, 0.3, 0.32, 1))
        elif not self.shop or side is not self.sides[0]:
            # entrance canopy
            self.sbox(side, a - 0.5, b + 0.5, h + 0.3, h + 0.45, OFF, OFF + 1.3, "trim", self.trim)

    def side_details(self, si, side, nb, bw, colpat):
        S = self.S
        L = side["L"]
        rng = self.rng
        dark = self.dark
        # plinth
        if S.get("plinth"):
            pl = S["plinth"]
            cur = -0.06
            for (a, b, h) in sorted(self.doors_on(si)) + [(L + 0.06 + 0.12, 0, 0)]:
                if a - 0.12 > cur + 0.05:
                    self.sbox(side, cur, a - 0.12, 0.0, pl, OFF, OFF + 0.06, "trim", (0.42, 0.41, 0.4, 1), skip=("-z",))
                cur = b + 0.12
        # string course above the ground floor / floor bands
        if S.get("band") and self.fl >= 2:
            self.sbox(side, -0.1, L + 0.1, self.fh - 0.12, self.fh + 0.1, OFF, OFF + 0.1, "trim", self.trim)
        # cornice
        if S.get("cornice") and not self.gable:
            H = self.Hrel
            self.sbox(side, -0.15, L + 0.15, H - 0.55, H - 0.35, OFF, OFF + 0.14, "trim", self.trim)
            self.sbox(side, -0.3, L + 0.3, H - 0.35, H - 0.12, OFF, OFF + 0.3, "trim", self.trim)
        # glass curtain wall: aluminium fins at every bay
        if S.get("fins"):
            for j in range(nb + 1):
                s_ = j * bw
                self.sbox(side, s_ - 0.05, s_ + 0.05, 0.0, self.top, OFF, OFF + 0.28, "metal", (0.62, 0.65, 0.68, 1))
        # Tashkent modernism: a deep concrete sun-screen grid in front of the windows
        if S.get("brise") and self.fl >= 2 and si % 2 == 0:
            for k in range(1, self.fl + 1):
                y = k * self.fh
                self.sbox(side, 0.0, L, y - 0.18, y, OFF, OFF + 0.75, "trim", self.trim)
            for j in range(nb + 1):
                s_ = min(max(j * bw, 0.08), L - 0.08)
                self.sbox(side, s_ - 0.08, s_ + 0.08, self.fh, self.top, OFF, OFF + 0.75, "trim", self.trim)
        # balconies on the long faces
        if S.get("balcony") and self.fl >= 3 and si in (0, 2):
            for j in range(nb):
                if colpat[j] or rng.random() > S["balcony"] * 2.2 or j in (0, nb - 1):
                    continue
                s0, s1 = j * bw + 0.25, (j + 1) * bw - 0.25
                for k in range(1, self.fl):
                    y = k * self.fh
                    self.sbox(side, s0, s1, y - 0.16, y, OFF, OFF + 1.1, "trim", self.trim)
                    # railing: top rail + balusters
                    self.sbox(side, s0, s1, y + 0.95, y + 1.0, OFF + 1.02, OFF + 1.08, "metal", (0.12, 0.12, 0.13, 1))
                    nbal = int((s1 - s0) / 0.45)
                    for q in range(nbal + 1):
                        sq = s0 + (s1 - s0) * q / max(1, nbal)
                        self.sbox(side, sq - 0.012, sq + 0.012, y, y + 0.95, OFF + 1.03, OFF + 1.07, "metal", (0.12, 0.12, 0.13, 1), skip=("+y", "-y"))
                    for sq in (s0, s1):
                        self.sbox(side, sq - 0.02, sq + 0.02, y, y + 1.0, OFF, OFF + 1.08, "metal", (0.12, 0.12, 0.13, 1), skip=("+y", "-y"))
        # panel blocks: balconies with solid fronts on the alt columns' neighbours, entrance stripe
        if self.style == "panel" and self.fl >= 3 and si in (0, 2):
            stripe = lin(rng.choice(["#c0392b", "#2980b9", "#27ae60", "#d35400", "#8e9aa6"]))
            for j in range(nb):
                if colpat[j] or j in (0, nb - 1) or rng.random() > 0.35:
                    continue
                s0, s1 = j * bw + 0.15, (j + 1) * bw - 0.15
                for k in range(1, self.fl):
                    y = k * self.fh
                    self.sbox(side, s0, s1, y - 0.15, y, OFF, OFF + 1.0, "trim", self.trim)
                    self.sbox(side, s0, s1, y, y + 1.05, OFF + 0.92, OFF + 1.0, "trim", stripe if k % 2 else self.trim)
                    for sq in (s0, s1 - 0.08):
                        self.sbox(side, sq, sq + 0.08, y, y + 1.05, OFF, OFF + 1.0, "trim", self.trim)
        # AC units hanging on the walls (everywhere but glass towers)
        if self.style not in ("glass", "warehouse", "rustic") and self.fl >= 2:
            for _ in range(int(nb * self.fl * 0.08)):
                j = rng.randrange(nb)
                k = rng.randrange(1, self.fl)
                s_ = j * bw + bw * rng.choice([0.12, 0.88])
                y = k * self.fh + 0.6
                self.sbox(side, s_ - 0.4, s_ + 0.4, y, y + 0.55, OFF, OFF + 0.3, "metal", (0.82, 0.82, 0.8, 1))

    def corner_details(self):
        if self.S.get("quoin") and not self.gable:
            H = self.Hrel
            for sx in (-1, 1):
                for sz in (-1, 1):
                    x, z = sx * (self.w / 2 + OFF), sz * (self.d / 2 + OFF)
                    self.lbox(x - 0.32, 0.0, z - 0.32, x + 0.32, H - 0.55, z + 0.32, "trim", self.trim)

    # --------------------------------------------------------------------------------------------
    def flat_roof(self):
        w, d, top, H = self.w, self.d, self.top, self.Hrel
        rng = self.rng
        # coping over the parapet walls
        cop = (0.62, 0.61, 0.6, 1)
        hw, hd = w / 2 + OFF + 0.06, d / 2 + OFF + 0.06
        it = T + 0.04
        self.lbox(-hw, H, -hd, hw, H + 0.1, -d / 2 + it, "trim", cop)
        self.lbox(-hw, H, d / 2 - it, hw, H + 0.1, hd, "trim", cop)
        self.lbox(-hw, H, -d / 2 + it, -w / 2 + it, H + 0.1, d / 2 - it, "trim", cop)
        self.lbox(w / 2 - it, H, -d / 2 + it, hw, H + 0.1, d / 2 - it, "trim", cop)
        # inner face of the parapet
        ix, iz = w / 2 - T - 0.02, d / 2 - T - 0.02
        for a, b, n in (((-ix, -iz), (ix, -iz), (0, 0, 1)), ((ix, iz), (-ix, iz), (0, 0, -1)), ((-ix, iz), (-ix, -iz), (1, 0, 0)), ((ix, -iz), (ix, iz), (-1, 0, 0))):
            p = [(a[0], self.base + top, a[1]), (b[0], self.base + top, b[1]), (b[0], self.base + H, b[1]), (a[0], self.base + H, a[1])]
            Lp = math.hypot(b[0] - a[0], b[1] - a[1])
            self.mb.face(p, [(0, 0), (Lp / 2, 0), (Lp / 2, (H - top) / 2), (0, (H - top) / 2)], "trim", (0.7, 0.69, 0.67, 1), nrm=n)
        # gravel, with the stairwell left open
        x0, L, zB0 = self.x0, self.L, self.zB0
        y = self.base + top + 0.025
        gx0, gx1, gz0, gz1 = -w / 2 + T, w / 2 - T, -d / 2 + T, d / 2 - T
        for (a0, a1, b0, b1) in ((gx0, x0, gz0, gz1), (x0 + L, gx1, gz0, gz1), (x0, x0 + L, gz0, zB0)):
            if a1 - a0 < 0.05 or b1 - b0 < 0.05:
                continue
            p = [(a0, y, b0), (a1, y, b0), (a1, y, b1), (a0, y, b1)]
            self.mb.face(p, [(a0 / 3, b0 / 3), (a1 / 3, b0 / 3), (a1 / 3, b1 / 3), (a0 / 3, b1 / 3)], "gravel", WHITE, nrm=(0, 1, 0))
        # stair bulkhead: three walls and a roof, open toward where the last flight arrives
        exit_px = (self.fl - 1) % 2 == 0
        bh = 2.6
        bx0, bx1, bz0, bz1 = x0 - 0.25, x0 + L + 0.25, zB0 - 0.25, d / 2 - T
        wall_col = self.trim
        self.lbox(bx0, top, bz0, bx1, top + bh, bz0 + 0.2, "trim", wall_col, collide=True)
        if exit_px:
            self.lbox(bx0, top, bz0, bx0 + 0.2, top + bh, bz1, "trim", wall_col, collide=True)
        else:
            self.lbox(bx1 - 0.2, top, bz0, bx1, top + bh, bz1, "trim", wall_col, collide=True)
        self.lbox(bx0 - 0.15, top + bh, bz0 - 0.15, bx1 + 0.15, top + bh + 0.18, bz1 + 0.1, "trim", cop, collide=True)
        # roof gear, kept clear of the stairwell, the loot corner and a helipad
        taken = [(bx0 - 1.5, bz0 - 1.5, bx1 + 1.5, bz1 + 1.5), (w / 2 - 3.6, -d / 2, w / 2, -d / 2 + 3.6)]
        if self.p.get("pad"):
            taken.append((x0 + L, -d / 2, w / 2, d / 2))

        def spot(sx, sz):
            for _ in range(30):
                cx = rng.uniform(gx0 + sx / 2 + 0.4, gx1 - sx / 2 - 0.4)
                cz = rng.uniform(gz0 + sz / 2 + 0.4, gz1 - sz / 2 - 0.4)
                bb = (cx - sx / 2 - 0.6, cz - sz / 2 - 0.6, cx + sx / 2 + 0.6, cz + sz / 2 + 0.6)
                if all(bb[2] < t[0] or bb[0] > t[2] or bb[3] < t[1] or bb[1] > t[3] for t in taken):
                    taken.append(bb)
                    return cx, cz
            return None

        n_ac = int(min(8, w * d / 90)) if self.style != "glass" else int(min(10, w * d / 60))
        for _ in range(n_ac):
            q = spot(1.2, 1.0)
            if q:
                cx, cz = q
                self.lbox(cx - 0.6, top, cz - 0.5, cx + 0.6, top + 1.05, cz + 0.5, "metal", (0.78, 0.78, 0.76, 1), collide=True)
                self.mb.cyl((cx, self.base + top + 1.05, cz), 0.38, 0.04, "metal", (0.25, 0.25, 0.26, 1), n=10)
        if self.style in ("panel", "brick", "plaster") and self.fl >= 4 and rng.random() < 0.5:
            q = spot(2.6, 2.6)
            if q:
                cx, cz = q
                for ox in (-0.9, 0.9):
                    for oz in (-0.9, 0.9):
                        self.lbox(cx + ox - 0.06, top, cz + oz - 0.06, cx + ox + 0.06, top + 1.2, cz + oz + 0.06, "metal", (0.3, 0.3, 0.3, 1))
                self.mb.cyl((cx, self.base + top + 1.2, cz), 1.15, 2.0, "metal", (0.55, 0.5, 0.45, 1), n=14)
                self.deco.append([round(cx, 3), round(self.base + top + 1.6, 3), round(cz, 3), 2.3, 3.2, 2.3])
        if rng.random() < 0.6:
            q = spot(0.5, 0.5)
            if q:
                cx, cz = q
                self.mb.cyl((cx, self.base + top, cz), 0.05, rng.uniform(3, 6) if self.fl < 9 else 12, "metal", (0.2, 0.2, 0.2, 1), n=6)
        if rng.random() < 0.4:
            q = spot(0.9, 0.9)
            if q:
                cx, cz = q
                self.mb.cyl((cx, self.base + top, cz), 0.04, 0.9, "metal", (0.3, 0.3, 0.3, 1), n=6)
                self.mb.cyl((cx, self.base + top + 0.9, cz), 0.45, 0.12, "metal", (0.85, 0.85, 0.85, 1), n=12, r2=0.15)
        if self.style == "glass" and self.fl >= 9:
            q = spot(0.6, 0.6)
            if q:
                cx, cz = q
                self.mb.cyl((cx, self.base + top, cz), 0.2, 9.0, "metal", (0.75, 0.2, 0.2, 1), n=8, r2=0.06)
                self.mb.box((cx, self.base + top + 9.1, cz), (1, 0, 0), (0, 1, 0), (0, 0, 1), 0.3, 0.3, 0.3, "glow", lin("#ff3020"))

    def gable_roof(self):
        p = self.p
        w, d = self.w, self.d
        pitch = p.get("pitch") or 0.55
        ov = 0.6
        H = self.Hrel
        y0 = H - ov * pitch
        rise = (d / 2 + ov) * pitch
        gcol = PAL[p["gcol"]] if p.get("gcol") is not None and p["gcol"] < len(PAL) else "#8a4a3a"
        if self.style in ("warehouse",) or self.p["kind"] in ("shack",):
            mat, col = "roofmetal", lin(self.rng.choice(["#8c96a0", "#6f7f72", "#9a5a46", "#a0a4a8"]))
        else:
            mat, col = "tile", lin(gcol)
        nl = math.hypot(1, pitch)
        for sgn in (-1, 1):
            n = np.array([0, 1 / nl, sgn * pitch / nl])  # outward normal of this slope
            ze, zr = sgn * (d / 2 + ov), 0.0
            off = n * 0.07
            a = np.array([-w / 2 - ov, self.base + y0, ze]) + off
            b = np.array([w / 2 + ov, self.base + y0, ze]) + off
            c = np.array([w / 2 + ov, self.base + y0 + rise, zr]) + off
            e = np.array([-w / 2 - ov, self.base + y0 + rise, zr]) + off
            slope = math.hypot(d / 2 + ov, rise)
            self.mb.face([a, b, c, e], [(0, 0), ((w + 2 * ov) / 2.4, 0), ((w + 2 * ov) / 2.4, slope / 2.4), (0, slope / 2.4)], mat, col, nrm=n)
            # underside and fascia
            du = -n * 0.05
            self.mb.face([a + du - off, b + du - off, c + du - off, e + du - off], [(0, 0), (1, 0), (1, 1), (0, 1)], "trim", (0.4, 0.35, 0.3, 1), nrm=-n)
            self.mb.face([a - off + du, b - off + du, b, a], [(0, 0), (w / 2, 0), (w / 2, 0.1), (0, 0.1)], "trim", self.trim, nrm=(0, 0, sgn))
            for xe in (-w / 2 - ov, w / 2 + ov):
                q = [np.array([xe, self.base + y0, ze]) + du, np.array([xe, self.base + y0 + rise, zr]) + du,
                     np.array([xe, self.base + y0 + rise, zr]) + off, np.array([xe, self.base + y0, ze]) + off]
                self.mb.face(q, [(0, 0), (1, 0), (1, 0.1), (0, 0.1)], "trim", self.trim, nrm=(1 if xe > 0 else -1, 0, 0))
        # ridge cap
        self.lbox(-w / 2 - ov, y0 + rise + 0.02, -0.16, w / 2 + ov, y0 + rise + 0.2, 0.16, mat, tuple(0.8 * c for c in col[:3]) + (1,))
        # chimney through one slope
        if self.style in ("house", "villa", "rustic", "plaster", "brick") and self.p["kind"] not in ("warehouse", "barn"):
            cx = self.rng.uniform(-w / 2 + 1.2, w / 2 - 1.2)
            cz = self.rng.choice([-1, 1]) * self.rng.uniform(0.6, d / 4)
            yb = y0 + (d / 2 + ov - abs(cz)) * pitch
            self.lbox(cx - 0.4, yb - 0.5, cz - 0.4, cx + 0.4, y0 + rise + 1.0, cz + 0.4, "trim", lin("#8a5a48") if self.rng.random() < 0.5 else self.trim, collide=True)
            self.lbox(cx - 0.48, y0 + rise + 1.0, cz - 0.48, cx + 0.48, y0 + rise + 1.12, cz + 0.48, "trim", (0.3, 0.3, 0.3, 1))


# ------------------------------------------------------------------------------------------------
def to_blender(mb, name, coll):
    """create a mesh object from a builder: local (x, y up, z south) -> Blender (x, -z, y)"""
    me = bpy.data.meshes.new(name)
    verts = [(x, -z, y) for x, y, z in mb.v]
    me.from_pydata(verts, [], mb.f)
    me.update(calc_edges=False)
    uvl = me.uv_layers.new(name="UVMap")
    flat_uv = [uv for face in mb.uv for uv in face]
    uvl.data.foreach_set("uv", [c for uv in flat_uv for c in uv])
    ca = me.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="CORNER")
    cols = []
    for face, c in zip(mb.f, mb.col):
        cols += list(c) * len(face)
    ca.data.foreach_set("color", cols)
    me.polygons.foreach_set("material_index", mb.mat)
    me.polygons.foreach_set("use_smooth", [False] * len(mb.f))
    for m in MATS:
        me.materials.append(MATERIALS[m])
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def export(path, coll, quant=14):
    for ob in bpy.context.scene.objects:
        ob.select_set(False)
    for ob in coll.objects:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_draco_mesh_compression_enable=True,
                              export_draco_mesh_compression_level=7, export_draco_position_quantization=quant,
                              export_draco_texcoord_quantization=14, export_draco_color_quantization=8,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_materials="PLACEHOLDER" if False else "EXPORT",
                              export_image_format="NONE", export_yup=True, export_apply=False, export_extras=False)
    for ob in list(coll.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    compress(path, quant)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)


GT = os.environ.get("GLTF_TRANSFORM", "/tmp/claude-0/-home-claude/0abbc279-179d-5692-b3dd-26593b8cab64/scratchpad/gt/node_modules/.bin/gltf-transform")


def compress(path, quant):
    """weld + Draco with gltf-transform (the bpy wheel ships without the Draco library)"""
    import subprocess
    if not os.path.exists(GT):
        print("    (gltf-transform not found: left uncompressed)")
        return
    tmp = path + ".w.glb"
    subprocess.run([GT, "weld", path, tmp], check=True, capture_output=True)
    subprocess.run([GT, "draco", tmp, path, "--quantize-position", str(quant), "--quantize-texcoord", "12", "--quantize-color", "8", "--quantize-normal", "8"], check=True, capture_output=True)
    os.remove(tmp)


# ------------------------------------------------------------------------------------------------
def streets_mesh(js):
    """the street surfaces of one city, in its tangent plane (exported in 120 m tiles so precision stays mm-level)"""
    import mapbox_earcut as earcut
    import shapely
    from shapely.geometry import Polygon, box as sbox
    pad = js["pad"]
    y_asph, y_paint, y_walk = 0.03, 0.042, 0.17
    tiles = {}
    TILE = 120.0
    GRID = 12.0
    curb_deep = 0.08
    if js.get("hs"):
        # a country chart: every vertex takes the height of the nearest point on a road centre line
        from scipy.spatial import cKDTree
        H3 = np.array(js["hs"])
        htree = cKDTree(H3[:, :2])
        GRID = 6.0
        curb_deep = 0.6

        def hof(V):
            # a blend of the centre-line samples nearest to each vertex: flat across the road, smooth where two roads meet
            dk, ik = htree.query(np.asarray(V)[:, :2], k=min(24, len(H3)))
            wk = np.exp(-((dk - dk[:, :1]) / 3.5) ** 2)
            return (wk * H3[ik, 2]).sum(1) / wk.sum(1)
    else:
        def hof(V):
            return np.full(len(V), pad)

    def mb_for(x, z):
        k = (int(math.floor(x / TILE)), int(math.floor(z / TILE)))
        if k not in tiles:
            tiles[k] = MB()
        return tiles[k]

    def polys_of(lst):
        return [Polygon(p["ext"], p["holes"]).buffer(0) for p in lst]

    def tri_fill(geom, y, mat, col, uvs):
        gs = [geom] if geom.geom_type == "Polygon" else list(getattr(geom, "geoms", []))
        for g in gs:
            if g.geom_type != "Polygon" or g.area < 1e-4:
                continue
            minx, minz, maxx, maxz = g.bounds
            cells = [sbox(x, z, x + GRID, z + GRID) for x in np.arange(math.floor(minx / GRID) * GRID, maxx, GRID)
                     for z in np.arange(math.floor(minz / GRID) * GRID, maxz, GRID)]
            if not cells:
                continue
            pieces = shapely.intersection(np.array(cells, dtype=object), g)
            for pc in pieces:
                for q in ([pc] if pc.geom_type == "Polygon" else list(getattr(pc, "geoms", []))):
                    if q.geom_type != "Polygon" or q.area < 1e-4:
                        continue
                    rings = [np.array(q.exterior.coords)[:-1]] + [np.array(h.coords)[:-1] for h in q.interiors]
                    V = np.concatenate(rings)
                    ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
                    idx = earcut.triangulate_float64(V, ends)
                    cx, cz = q.centroid.x, q.centroid.y
                    mb = mb_for(cx, cz)
                    Hy = hof(V) + y
                    for t in range(0, len(idx), 3):
                        ids = [idx[t], idx[t + 1], idx[t + 2]]
                        mb.face([(V[i][0], Hy[i], V[i][1]) for i in ids], [(V[i][0] / uvs, -V[i][1] / uvs) for i in ids], mat, col, nrm=(0, 1, 0))

    def curbs(geom, y0, y1, mat):
        gs = [geom] if geom.geom_type == "Polygon" else list(getattr(geom, "geoms", []))
        for g in gs:
            if g.geom_type != "Polygon":
                continue
            for ring in [g.exterior] + list(g.interiors):
                r = shapely.segmentize(ring, 4.0)
                pts = np.array(r.coords)
                hh = hof(pts)
                for (a, b), ha, hb in zip(zip(pts[:-1], pts[1:]), hh[:-1], hh[1:]):
                    t = b - a
                    Ls = float(np.hypot(*t))
                    if Ls < 1e-3:
                        continue
                    nrm = np.array([t[1], -t[0]]) / Ls
                    mid = (a + b) / 2
                    if g.contains(shapely.Point(*(mid + nrm * 0.05))):
                        nrm = -nrm
                    mb = mb_for(*mid)
                    mb.face([(a[0], ha + y0, a[1]), (b[0], hb + y0, b[1]), (b[0], hb + y1, b[1]), (a[0], ha + y1, a[1])], [(0, 0), (Ls / 2, 0), (Ls / 2, (y1 - y0) / 2), (0, (y1 - y0) / 2)],
                            mat, WHITE, nrm=(nrm[0], 0, nrm[1]))

    asphalt = shapely.union_all(polys_of(js["asphalt"]))
    medians = shapely.union_all(polys_of(js["medians"])) if js["medians"] else Polygon()
    walks = shapely.union_all(polys_of(js["sidewalks"]))
    t0 = time.time()
    tri_fill(asphalt, y_asph, "asphalt", WHITE, 12.0)
    if js.get("blocks"):  # lawns inside the blocks (buildings stand on them)
        tri_fill(shapely.union_all(polys_of(js["blocks"])), 0.015, "grass", WHITE, 6.0)
    if js.get("paths"):   # park paths and the paved hearts of the parks
        tri_fill(shapely.union_all(polys_of(js["paths"])), 0.04, "path", (1.0, 0.9, 0.74, 1.0), 3.0)
    if js.get("plazas"):
        plz = shapely.union_all(polys_of(js["plazas"]))
        tri_fill(plz.buffer(-0.35), 0.05, "paver", (1.0, 0.96, 0.9, 1.0), 4.0)
        tri_fill(plz.difference(plz.buffer(-0.35)), 0.06, "curb", WHITE, 2.0)
    # a granite curb stone along every sidewalk edge that meets the road
    curbstone = walks.intersection(asphalt.buffer(0.22))
    tri_fill(walks.difference(asphalt.buffer(0.22)), y_walk, "paver", WHITE, 4.0)
    tri_fill(curbstone, y_walk, "curb", WHITE, 2.0)
    curbs(walks, -curb_deep, y_walk, "curb")
    if not medians.is_empty:
        tri_fill(medians.buffer(-0.22), y_walk, "grass", WHITE, 6.0)
        tri_fill(medians.difference(medians.buffer(-0.22)), y_walk, "curb", WHITE, 2.0)
        curbs(medians, y_asph - 0.02, y_walk, "curb")
    white, yellow = (0.92, 0.92, 0.9, 1.0), lin("#f2c230")
    for key, col in (("white", white), ("yellow", yellow), ("zebra", white)):
        if js[key]:
            tri_fill(shapely.union_all(polys_of(js[key])), y_paint, "paint", col, 1.0)
    # bridges: a deck slab, a parapet on each side and piers down to the ground
    GREY, DARK = (0.66, 0.66, 0.63, 1.0), (0.5, 0.5, 0.48, 1.0)
    from shapely.geometry import LineString
    from shapely.prepared import prep
    paved_p = prep(asphalt.union(walks).buffer(-0.15))
    for br in js.get("bridges", []):
        W = br["w"] + 2 * 3.0 + 1.0
        for k, (ax, az, ya, ga, bx, bz, yb, gb) in enumerate(br["segs"]):
            dx, dy, dz = bx - ax, yb - ya, bz - az
            L = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
            Lh = math.hypot(dx, dz) or 1.0
            ax_ = (dx / L, dy / L, dz / L)
            lat = (-dz / Lh, 0.0, dx / Lh)
            mx, my, mz = (ax + bx) / 2, (ya + yb) / 2, (az + bz) / 2
            mb = mb_for(mx, mz)
            mb.box((mx, my - 0.5, mz), ax_, (0, 1, 0), lat, L + 0.3, 0.9, W, "trim", DARK, tile=3.0, skip=("+y", "+x", "-x"))
            for sgn in (-1, 1):
                o = sgn * (W / 2 - 0.2)
                # no parapet across a road that joins or crosses the bridge
                if paved_p.intersects(LineString([(ax + lat[0] * o, az + lat[2] * o), (bx + lat[0] * o, bz + lat[2] * o)])):
                    continue
                mb.box((mx + lat[0] * o, my + 0.5, mz + lat[2] * o), ax_, (0, 1, 0), lat, L + 0.3, 1.25, 0.4, "trim", GREY, tile=3.0)
                mb.box((mx + lat[0] * o, my + 1.16, mz + lat[2] * o), ax_, (0, 1, 0), lat, L + 0.3, 0.12, 0.56, "trim", DARK, tile=3.0)
            if k % 2 == 0 and ga < ya - 3.5:
                base = max(ga, -9.0) - 2.0
                top = ya - 0.9
                mb.box((ax, (base + top) / 2, az), (dx / Lh, 0, dz / Lh), (0, 1, 0), lat, 2.2, top - base, W - 3.0, "trim", GREY, tile=3.0)
    print(f"    streets meshed in {time.time() - t0:.1f}s, {len(tiles)} tiles, {sum(len(m.f) for m in tiles.values())} faces")
    return tiles


def props_meshes():
    out = {}
    dk = lin("#2b2f33")
    # street lamp: local x reaches over the road
    mb = MB()
    mb.cyl((0, 0, 0), 0.2, 0.7, "metal", dk, n=8)
    mb.cyl((0, 0.7, 0), 0.1, 6.9, "metal", dk, n=8, r2=0.07, caps=False)
    pts = [(0.0, 7.4), (0.5, 7.75), (1.1, 7.9), (1.75, 7.85)]
    for (x0, y0), (x1, y1) in zip(pts[:-1], pts[1:]):
        L = math.hypot(x1 - x0, y1 - y0)
        c = ((x0 + x1) / 2, (y0 + y1) / 2, 0)
        ax = ((x1 - x0) / L, (y1 - y0) / L, 0)
        ay = (-ax[1], ax[0], 0)
        mb.box(c, ax, ay, (0, 0, 1), L + 0.05, 0.08, 0.08, "metal", dk)
    mb.box((1.95, 7.82, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1), 0.8, 0.16, 0.36, "metal", dk, skip=("-y",))
    mb.face([(1.6, 7.73, -0.15), (2.3, 7.73, -0.15), (2.3, 7.73, 0.15), (1.6, 7.73, 0.15)], [(0, 0), (1, 0), (1, 1), (0, 1)], "glow", lin("#fff1c8"), nrm=(0, -1, 0))
    out["lamp"] = mb
    # traffic light pole with a near-side signal (faces local -z, toward oncoming cars)
    def head(mb, x, y, z):
        mb.box((x, y, z), (1, 0, 0), (0, 1, 0), (0, 0, 1), 0.34, 1.0, 0.24, "metal", lin("#1d2023"))
        for k, c in enumerate(("#ff2a1a", "#ffb000", "#20e060")):
            mb.cyl((x, y + 0.3 - k * 0.3 - 0.0, z - 0.12), 0.1, 0.0001, "glow" if k == 0 else "metal", lin(c, 1.0 if k == 0 else 0.25), n=10)
            mb.box((x, y + 0.36 - k * 0.3, z - 0.18), (1, 0, 0), (0, 1, 0), (0, 0, 1), 0.28, 0.04, 0.14, "metal", lin("#1d2023"))
    mb = MB()
    mb.cyl((0, 0, 0), 0.18, 0.5, "metal", dk, n=8)
    mb.cyl((0, 0.5, 0), 0.1, 5.6, "metal", dk, n=8, caps=True)
    head(mb, 0.0, 2.9, -0.2)
    mb.box((0, 2.0, -0.12), (1, 0, 0), (0, 1, 0), (0, 0, 1), 0.3, 0.4, 0.1, "metal", lin("#e0c020"))
    out["tl_pole"] = mb
    mb = MB()
    mb.box((0.5, 5.75, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1), 1.0, 0.14, 0.14, "metal", dk)
    out["tl_arm"] = mb
    mb = MB()
    head(mb, 0.0, 5.2, -0.15)
    out["tl_head"] = mb

    # ---- park furniture (local x = the way a bench faces, origin on the lawn) ----
    X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
    wood, woodd = lin("#8a5a32"), lin("#6b4526")
    stone, stoned = (0.72, 0.7, 0.66, 1.0), (0.5, 0.49, 0.46, 1.0)

    def bx(mb, x0, y0, z0, x1, y1, z1, mat, col, skip=("-y",)):
        mb.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), X, Y, Z, abs(x1 - x0), abs(y1 - y0), abs(z1 - z0), mat, col, 1.5, skip)

    def ring(mb, r0, r1, y, mat, col, n=20):
        for i in range(n):
            a0, a1 = i / n * math.tau, (i + 1) / n * math.tau
            mb.face([(math.cos(a0) * r0, y, math.sin(a0) * r0), (math.cos(a1) * r0, y, math.sin(a1) * r0), (math.cos(a1) * r1, y, math.sin(a1) * r1), (math.cos(a0) * r1, y, math.sin(a0) * r1)],
                    [(0, 0), (1, 0), (1, 1), (0, 1)], mat, col, nrm=(0, 1, 0))

    def disc(mb, r, y, mat, col, n=20):
        mb.face([(math.cos(i / n * math.tau) * r, y, math.sin(i / n * math.tau) * r) for i in range(n)],
                [(0.5 + 0.5 * math.cos(i / n * math.tau), 0.5 + 0.5 * math.sin(i / n * math.tau)) for i in range(n)], mat, col, nrm=(0, 1, 0))

    mb = MB()   # bench: slatted seat and back on two cast legs
    for z in (-0.7, 0.7):
        bx(mb, -0.28, 0.0, z - 0.04, 0.24, 0.42, z + 0.04, "metal", dk)
        bx(mb, -0.3, 0.42, z - 0.04, -0.22, 0.92, z + 0.04, "metal", dk)
    for k in range(3):
        bx(mb, -0.2 + k * 0.16, 0.42, -0.9, -0.07 + k * 0.16, 0.47, 0.9, "wood", wood)
    for k in range(2):
        bx(mb, -0.27, 0.58 + k * 0.17, -0.9, -0.22, 0.71 + k * 0.17, 0.9, "wood", wood, skip=())
    out["bench"] = mb
    mb = MB()   # litter bin
    mb.cyl((0, 0.08, 0), 0.26, 0.75, "metal", lin("#27402f"), n=10)
    mb.cyl((0, 0.0, 0), 0.06, 0.1, "metal", dk, n=6)
    ring(mb, 0.2, 0.3, 0.84, "metal", dk, n=10)
    out["bin"] = mb
    mb = MB()   # park lamp: a short post with a glowing lantern
    mb.cyl((0, 0, 0), 0.11, 0.5, "metal", dk, n=8)
    mb.cyl((0, 0.5, 0), 0.055, 2.9, "metal", dk, n=8, caps=False)
    mb.cyl((0, 3.4, 0), 0.13, 0.42, "glow", lin("#ffe9b8"), n=8, r2=0.2)
    mb.cyl((0, 3.82, 0), 0.26, 0.1, "metal", dk, n=8, r2=0.05)
    out["plamp"] = mb
    mb = MB()   # fountain: stone basin, bowl on a column, water in both
    mb.cyl((0, 0, 0), 2.8, 0.6, "trim", stone, n=20, caps=False)
    mb.cyl((0, 0, 0), 2.45, 0.6, "trim", stoned, n=20, caps=False)
    ring(mb, 2.45, 2.8, 0.6, "trim", stone)
    disc(mb, 2.45, 0.46, "water", (0.25, 0.55, 0.7, 1.0))
    mb.cyl((0, 0, 0), 0.34, 1.5, "trim", stone, n=10, caps=False)
    mb.cyl((0, 1.5, 0), 0.34, 0.34, "trim", stone, n=14, r2=1.05, caps=False)
    ring(mb, 0.9, 1.05, 1.84, "trim", stone, n=14)
    disc(mb, 0.9, 1.78, "water", (0.25, 0.55, 0.7, 1.0), n=14)
    mb.cyl((0, 1.5, 0), 0.1, 0.9, "trim", stoned, n=8)
    for i in range(6):   # arcs of water falling from the bowl
        a = i / 6 * math.tau
        mb.box((math.cos(a) * 1.18, 1.18, math.sin(a) * 1.18), (math.cos(a) * 0.35, -0.94, math.sin(a) * 0.35), (math.cos(a), 0.35, math.sin(a)), (-math.sin(a), 0, math.cos(a)), 1.5, 0.03, 0.14, "water", (0.75, 0.9, 1.0, 1.0))
    out["fountain"] = mb
    mb = MB()   # statue: a bronze figure on a stone plinth
    bronze = lin("#4f6b55")
    bx(mb, -0.85, 0.0, -0.85, 0.85, 0.25, 0.85, "trim", stoned)
    bx(mb, -0.7, 0.25, -0.7, 0.7, 1.3, 0.7, "trim", stone)
    bx(mb, -0.8, 1.3, -0.8, 0.8, 1.42, 0.8, "trim", stoned)
    mb.cyl((0, 1.42, 0), 0.3, 1.0, "metal", bronze, n=8, r2=0.24)
    bx(mb, -0.2, 2.42, -0.38, 0.2, 2.95, 0.38, "metal", bronze)
    mb.cyl((0, 2.95, 0), 0.17, 0.36, "metal", bronze, n=8)
    mb.box((0.1, 2.9, 0.52), (0, 0.5, 0.86), (0, 0.86, -0.5), X, 0.8, 0.14, 0.14, "metal", bronze)
    out["statue"] = mb
    mb = MB()   # gazebo: six posts under a pitched roof on a board deck
    mb.cyl((0, 0, 0), 2.9, 0.24, "plank", (0.9, 0.82, 0.7, 1.0), n=6)
    for i in range(6):
        a = i / 6 * math.tau
        mb.cyl((math.cos(a) * 2.6, 0.24, math.sin(a) * 2.6), 0.1, 2.86, "wood", (0.92, 0.92, 0.9, 1.0), n=6, caps=False)
    mb.cyl((0, 3.1, 0), 3.3, 1.35, "roofmetal", lin("#7a3b2e"), n=6, r2=0.15)
    mb.cyl((0, 3.02, 0), 3.3, 0.08, "wood", (0.92, 0.92, 0.9, 1.0), n=6)
    out["gazebo"] = mb
    mb = MB()   # playground: swings, a slide and a sandpit
    red, blue, yel = lin("#d6392e"), lin("#2f6fd0"), lin("#f2c230")
    for z in (-1.5, 1.5):
        for sx in (-0.5, 0.5):
            mb.box((-2.6 + sx * 0.6, 1.2, z), (sx * 0.5, 2.4, 0) / np.linalg.norm([sx * 0.5, 2.4, 0]), X, Z, 2.45, 0.09, 0.09, "metal", red)
    bx(mb, -2.65, 2.36, -1.6, -2.55, 2.46, 1.6, "metal", red, skip=())
    for z in (-0.6, 0.6):
        for dz in (-0.18, 0.18):
            bx(mb, -2.61, 0.55, z + dz - 0.01, -2.59, 2.36, z + dz + 0.01, "metal", dk, skip=("+y", "-y"))
        bx(mb, -2.78, 0.5, z - 0.22, -2.42, 0.55, z + 0.22, "wood", blue, skip=())
    for px, pz in ((1.0, -1.6), (1.0, -0.8), (1.9, -1.6), (1.9, -0.8)):
        bx(mb, px - 0.05, 0.0, pz - 0.05, px + 0.05, 2.3, pz + 0.05, "metal", blue, skip=("+y", "-y"))
    bx(mb, 0.95, 1.45, -1.65, 1.95, 1.53, -0.75, "wood", yel, skip=())
    mb.box((2.95, 0.78, -1.2), (0.82, -0.57, 0), (0.57, 0.82, 0), Z, 2.6, 0.06, 0.7, "metal", yel)
    for dz in (-0.36, 0.36):
        mb.box((2.95, 0.9, -1.2 + dz), (0.82, -0.57, 0), (0.57, 0.82, 0), Z, 2.6, 0.22, 0.04, "metal", red)
    for k in range(5):
        bx(mb, 0.8, 0.25 + k * 0.28, -1.5, 0.95, 0.29 + k * 0.28, -0.9, "metal", red, skip=())
    for (x0, z0, x1, z1) in ((0.7, 0.7, 3.7, 0.9), (0.7, 3.5, 3.7, 3.7), (0.7, 0.9, 0.9, 3.5), (3.5, 0.9, 3.7, 3.5)):
        bx(mb, x0, 0.0, z0, x1, 0.3, z1, "wood", woodd)
    mb.face([(0.9, 0.18, 0.9), (3.5, 0.18, 0.9), (3.5, 0.18, 3.5), (0.9, 0.18, 3.5)], [(0, 0), (1, 0), (1, 1), (0, 1)], "path", (1.0, 0.93, 0.75, 1.0), nrm=(0, 1, 0))
    out["playground"] = mb
    mb = MB()   # picnic table
    bx(mb, -0.4, 0.7, -0.9, 0.4, 0.76, 0.9, "wood", wood, skip=())
    for sx in (-0.78, 0.5):
        bx(mb, sx, 0.4, -0.9, sx + 0.28, 0.45, 0.9, "wood", wood, skip=())
    for z in (-0.7, 0.7):
        bx(mb, -0.74, 0.0, z - 0.04, 0.74, 0.08, z + 0.04, "wood", woodd)
        bx(mb, -0.04, 0.08, z - 0.04, 0.04, 0.7, z + 0.04, "wood", woodd, skip=("+y", "-y"))
        bx(mb, -0.74, 0.34, z - 0.04, 0.74, 0.4, z + 0.04, "wood", woodd, skip=())
    out["picnic"] = mb
    mb = MB()   # flower bed: a mound of soil crowded with blossoms
    frng = random.Random(77)
    mb.cyl((0, 0, 0), 1.35, 0.14, "trim", lin("#3a2a1e"), n=12, r2=1.15)
    cols = [lin(c) for c in ("#ff5fa2", "#ffd23f", "#ffffff", "#e23b3b", "#9b6bff", "#ff8a3d")]
    for k in range(46):
        a, r = frng.uniform(0, math.tau), 1.1 * math.sqrt(frng.random())
        x, z, h = math.cos(a) * r, math.sin(a) * r, frng.uniform(0.22, 0.5)
        bx(mb, x - 0.012, 0.12, z - 0.012, x + 0.012, 0.12 + h, z + 0.012, "wood", lin("#3f7a35"), skip=("+y", "-y"))
        sz = frng.uniform(0.05, 0.085)
        bx(mb, x - sz, 0.12 + h, z - sz, x + sz, 0.12 + h + sz * 1.2, z + sz, "wood", frng.choice(cols))
    for k in range(16):
        a, r = frng.uniform(0, math.tau), 1.15 * math.sqrt(frng.random())
        x, z = math.cos(a) * r, math.sin(a) * r
        bx(mb, x - 0.1, 0.1, z - 0.1, x + 0.1, 0.26, z + 0.1, "wood", lin("#2f6a2c"))
    out["flowers"] = mb
    return out


def rot_xz(lx, lz, r):
    c, s_ = [(1, 0), (0, 1), (-1, 0), (0, -1)][r % 4]
    return c * lx + s_ * lz, -s_ * lx + c * lz


def stairs(mb, rp, col, outdoor=False):
    """a flight of real steps along a collision ramp (treads level with the ramp at their middle), with handrails"""
    ax, ay, az, bx, by, bz, wd = rp[:7]
    dx, dz, H = bx - ax, bz - az, by - ay
    Lh = math.hypot(dx, dz)
    if Lh < 0.3 or abs(H) < 0.05:
        return
    t = np.array([dx / Lh, 0.0, dz / Lh])
    lat = np.array([-t[2], 0.0, t[0]])
    n = max(2, round(abs(H) / 0.18))
    tread, rise = Lh / n, H / n
    low = min(ay, by)
    Lr = math.hypot(Lh, H)
    sl = np.array([dx / Lr, H / Lr, dz / Lr])
    mid = np.array([(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2])
    for i in range(n):
        yt = ay + (i + 0.5) * rise
        c = np.array([ax, 0.0, az]) + t * (i + 0.5) * tread
        if outdoor:
            thick = yt - (low - 0.45)
            mb.box((c[0], yt - thick / 2, c[2]), t, (0, 1, 0), lat, tread + 0.03, thick, wd, "trim", col, 1.2, skip=("-y",))
        else:
            # indoors a step is its tread and its riser; one slab under the flight closes it
            thick = abs(rise) + 0.02
            mb.box((c[0], yt - thick / 2, c[2]), t, (0, 1, 0), lat, tread, thick, wd, "trim", col, 1.2, skip=("-y", "+z", "-z", "+x" if rise > 0 else "-x"))
    if not outdoor:
        mb.box(mid - [0, abs(rise) / 2 + 0.1, 0], sl, (0, 1, 0), lat, Lr, 0.16, wd, "trim", col, 3.0, skip=("+y",))
    if outdoor and abs(H) < 0.75:
        return
    dk = (0.09, 0.09, 0.1, 1.0)
    for sgn in (-1, 1):
        o = lat * sgn * (wd / 2 - 0.05)
        for yy in (0.98, 0.5):
            mb.box(mid + o + [0, yy, 0], sl, (0, 1, 0), lat, Lr, 0.05, 0.05, "metal", dk, skip=("-x", "+x", "-y"))
        for i in range(0, n, 4):
            c = np.array([ax, ay + (i + 0.5) * rise, az]) + t * (i + 0.5) * tread + o
            mb.box(c + [0, 0.49, 0], (1, 0, 0), (0, 1, 0), (0, 0, 1), 0.04, 0.98, 0.04, "metal", dk, skip=("+y", "-y", "-x", "-z"))


def make_materials():
    mats = {}
    for m in MATS:
        mat = bpy.data.materials.new(m)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        vc = mat.node_tree.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Color"
        mat.node_tree.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        mats[m] = mat
    return mats


# ------------------------------------------------------------------------------------------------
# the build, as a list of steps: one per building group, per city street mesh and per country road file.
# From the command line they run one after the other; inside a running Blender (start_queue) a timer runs
# one step per tick, so the interface stays alive and a long build is never one blocking call.
MATERIALS = None
TRIS = [0]


def part_groups():
    groups = {}
    cities = [c["poi"] for c in P.get("citymesh", [])]
    for i, p in enumerate(P["parts"]):
        if "style" not in p or "w" not in p:
            continue
        g = p.get("poi") if p.get("poi") in cities else "rural"
        if g != "rural":  # split each city into quadrants: smaller files that stream in one by one
            cm = next(c for c in P["citymesh"] if c["poi"] == g)
            cd = np.array(cm["d"])
            e = np.cross([0.0, 1.0, 0.0], cd)
            e /= np.linalg.norm(e)
            so = -np.cross(cd, e)
            dv = np.array(p["d"]) - cd
            g += "_" + ("n" if dv @ so < 0 else "s") + ("e" if dv @ e > 0 else "w")
        else:
            g = f"rural{int((math.atan2(p['d'][0], p['d'][2]) + math.pi) / (2 * math.pi) * 6) % 6}"
        groups.setdefault(g, []).append(i)
    return groups


def build_group(g, ids, coll):
    tris = 0
    for i in ids:
        p = P["parts"][i]
        if BLOCKS:
            # plain grey blocks: the drawn building is exactly its collision model - every wall, floor, stair, rail and
            # partition once, shaded by which way the face looks (so faces that share a plane can never flicker)
            mb = MB()
            tint = 0.86 + 0.14 * random.Random(p.get("seed", i)).random()
            up_, dn_, sx_, sz_ = (0.56, 0.56, 0.57, 1.0), (0.84, 0.84, 0.84, 1.0), (0.74, 0.74, 0.75, 1.0), (0.66, 0.66, 0.67, 1.0)
            for bx in p.get("boxes", []):
                c3 = (bx[0], bx[1], bx[2])
                thin = min(bx[3], bx[5]) < 0.2 and bx[4] <= 1.2
                k_ = 0.55 if thin else tint
                for faces, col in ((("+y",), up_), (("-y",), dn_), (("+x", "-x"), sx_), (("+z", "-z"), sz_)):
                    skip = tuple(f for f in ("+x", "-x", "+y", "-y", "+z", "-z") if f not in faces)
                    mb.box(c3, (1, 0, 0), (0, 1, 0), (0, 0, 1), bx[3], bx[4], bx[5], "block", (col[0] * k_, col[1] * k_, col[2] * k_, 1.0), 3.0, skip=skip)
            for ri, rp in enumerate(p.get("ramps", [])):
                ax_, ay_, az_, bx_, by_, bz_, wd = rp[:7]
                dx_, dy_, dz_ = bx_ - ax_, by_ - ay_, bz_ - az_
                Lr = math.sqrt(dx_ * dx_ + dy_ * dy_ + dz_ * dz_)
                Lh = math.hypot(dx_, dz_)
                if Lr < 0.3 or Lh < 0.05:
                    continue
                mb.box(((ax_ + bx_) / 2, (ay_ + by_) / 2 - 0.09, (az_ + bz_) / 2), (dx_ / Lr, dy_ / Lr, dz_ / Lr), (0, 1, 0), (-dz_ / Lh, 0, dx_ / Lh), Lr, 0.18, wd, "block", (0.5, 0.5, 0.51, 1.0), 3.0)
            tris += sum(len(f) - 2 for f in mb.f)
            to_blender(mb, f"b{i}", coll)
            p["model"] = f"bld_{g}.glb"
            p["deco"] = []
            continue
        b = Building(i, p)
        mb = b.build()
        b.interior()
        r_ = int(p.get("rot") or 0) % 4
        if r_:
            # the collision model is built turned by quarter turns: the drawn building follows it
            mb.v = [(*rot_xz(x_, z_, r_)[:1], y_, rot_xz(x_, z_, r_)[1]) for x_, y_, z_ in mb.v]
            for dc in b.deco:
                dc[0], dc[2] = rot_xz(dc[0], dc[2], r_)
                if r_ % 2:
                    dc[3], dc[5] = dc[5], dc[3]
        # floors: every slab of the collision model is real geometry, boards on top and a white ceiling underneath
        FLOORC, STAIRC = (0.62, 0.61, 0.58, 1.0), (0.56, 0.55, 0.53, 1.0)
        bare = p.get("style") in ("warehouse", "rustic", "military", "station") or p["kind"] in ("barn", "hangar", "warehouse", "factory", "watch", "hut", "shack")
        frng = random.Random(p.get("seed", i) + 11)
        boards = lin(frng.choice(["#ffffff", "#e8d8c0", "#c9b090", "#f0e0c8", "#b89878"]))
        for bx in p.get("boxes", []):
            if bx[4] <= 0.7 and bx[3] > 0.25 and bx[5] > 0.25:
                c3, X, Y, Z = (bx[0], bx[1], bx[2]), (1, 0, 0), (0, 1, 0), (0, 0, 1)
                slab = min(bx[3], bx[5]) > 1.6 and bx[4] <= 0.35
                roof = bx[1] + bx[4] / 2 >= p["top"] - 0.05 and not p.get("gable")
                if not slab or bare or roof:
                    mb.box(c3, X, Y, Z, bx[3], bx[4], bx[5], "trim", FLOORC, 3.0, skip=("-y",) if slab and not bare else ())
                else:
                    shopf = p["kind"] == "shop" and abs(bx[1] + bx[4] / 2 - p["base"]) < 0.05
                    mb.box(c3, X, Y, Z, bx[3], bx[4], bx[5], "tile" if shopf else "plank", (0.9, 0.9, 0.88, 1.0) if shopf else boards, 2.4, skip=("-y", "+x", "-x", "+z", "-z"))
                    mb.box(c3, X, Y, Z, bx[3], bx[4], bx[5], "trim", FLOORC, 3.0, skip=("-y", "+y"))
                if slab and not bare:
                    mb.box(c3, X, Y, Z, bx[3], bx[4], bx[5], "plaster", (0.95, 0.95, 0.93, 1.0), 2.0, skip=("+y", "+x", "-x", "+z", "-z"))
        steps = set(p.get("steps") or [])
        for ri, rp in enumerate(p.get("ramps", [])):
            ax_, ay_, az_, bx_, by_, bz_, wd = rp[:7]
            dx_, dy_, dz_ = bx_ - ax_, by_ - ay_, bz_ - az_
            Lr = math.sqrt(dx_ * dx_ + dy_ * dy_ + dz_ * dz_)
            Lh = math.hypot(dx_, dz_)
            if Lr < 0.3 or Lh < 0.05:
                continue
            if ri in steps:
                stairs(mb, rp, (0.6, 0.59, 0.57, 1.0), outdoor=True)
            elif ri < p.get("floors", 0) and wd < 2.5:
                stairs(mb, rp, STAIRC)
            else:
                mb.box(((ax_ + bx_) / 2, (ay_ + by_) / 2 - 0.09, (az_ + bz_) / 2), (dx_ / Lr, dy_ / Lr, dz_ / Lr), (0, 1, 0), (-dz_ / Lh, 0, dx_ / Lh), Lr, 0.18, wd, "trim", STAIRC, 3.0)
        tris += sum(len(f) - 2 for f in mb.f)
        to_blender(mb, f"b{i}", coll)
        p["model"] = f"bld_{g}.glb"
        p["deco"] = b.deco
    path = os.path.join(PUB, f"bld_{g}.glb")
    export(path, coll)
    TRIS[0] += tris
    return f"{g}: {len(ids)} buildings -> {os.path.getsize(path) / 1e6:.2f} MB"


BLOCKS = not os.environ.get("CITY_DETAILED")
MESH_CACHE = os.path.join(ROOT, "out", "mesh")


def street_tiles(js, key):
    """street surface tiles of one chart; meshed with shapely + earcut, or read from the cache when those are not
    installed (a stock Blender): STREETS_DUMP=1 writes the cache"""
    import pickle, gzip
    f = os.path.join(MESH_CACHE, key + ".pkl.gz")
    if os.path.exists(f) and not os.environ.get("STREETS_DUMP"):
        out = {}
        for k, d in pickle.load(gzip.open(f, "rb")).items():
            mb = MB()
            mb.v, mb.f, mb.uv, mb.col, mb.mat = d
            out[k] = mb
        return out
    tiles = streets_mesh(js() if callable(js) else js)
    if os.environ.get("STREETS_DUMP"):
        os.makedirs(MESH_CACHE, exist_ok=True)
        pickle.dump({k: (mb.v, mb.f, mb.uv, mb.col, mb.mat) for k, mb in tiles.items() if mb.f}, gzip.open(f, "wb", 6), protocol=4)
    return tiles


def steps(only=()):
    only = set(only)
    out = []
    if "bld" in only:
        # only the buildings (streets, roads and props are untouched)
        return [("bld", g, ids) for g, ids in part_groups().items()] + [("write",)]
    for g, ids in part_groups().items():
        if only and g not in only and "all" not in only:
            continue
        out.append(("bld", g, ids))
    for cm in P.get("citymesh", []):
        out.append(("streets", cm))
    byfile = {}
    for rm in P.get("roadmesh", []):
        byfile.setdefault(rm["file"], []).append(rm)
    for fname, rms in byfile.items():
        if only and "roads" not in only and "all" not in only:
            continue
        out.append(("roads", fname, rms))
    out.append(("props",))
    out.append(("write",))
    return out


def run_step(st, coll):
    if st[0] == "bld":
        return build_group(st[1], st[2], coll)
    if st[0] == "streets":
        cm = st[1]
        js = lambda: json.load(open(os.path.join(ROOT, "out", f"{cm['poi']}_streets.json")))
        for (tx, tz), mb in street_tiles(js, cm["poi"]).items():
            if mb.f:
                to_blender(mb, f"s_{tx}_{tz}", coll)
        path = os.path.join(PUB, cm["streets"])
        export(path, coll, quant=16)
        return f"{cm['poi']} streets -> {os.path.getsize(path) / 1e6:.2f} MB"
    if st[0] == "roads":
        fname, rms = st[1], st[2]
        for rm in rms:
            js = lambda rm=rm: json.load(open(os.path.join(ROOT, "out", f"rural_{rm['chart']}.json")))
            for (tx, tz), mb in street_tiles(js, f"rural_{rm['chart']}").items():
                if mb.f:
                    to_blender(mb, f"c{rm['chart']}_{tx}_{tz}", coll)
        path = os.path.join(PUB, fname)
        export(path, coll, quant=16)
        return f"{fname}: {len(rms)} charts -> {os.path.getsize(path) / 1e6:.2f} MB"
    if st[0] == "props":
        for name, mb in props_meshes().items():
            to_blender(mb, name, coll)
        export(os.path.join(PUB, "props.glb"), coll)
        return "props"
    if st[0] == "write":
        P["build"] = int(time.time())
        with open(os.path.join(PUB, "planet.json"), "w") as f:
            json.dump(P, f, separators=(",", ":"))
        return "planet.json written"


def start_queue(only=(), scene_name="Primal City"):
    """build inside the running Blender: a new scene, one step per timer tick, progress in out/progress.json"""
    global MATERIALS
    sc = bpy.data.scenes.get(scene_name) or bpy.data.scenes.new(scene_name)
    win = bpy.context.window or bpy.data.window_managers[0].windows[0]
    win.scene = sc
    MATERIALS = make_materials()
    todo = steps(only)
    state = dict(total=len(todo), done=0, log=[], t0=time.time(), finished=False, error=None)
    prog = os.path.join(ROOT, "out", "progress.json")

    def tick():
        if not todo:
            state["finished"] = True
            json.dump(state, open(prog, "w"))
            return None
        st = todo.pop(0)
        try:
            w = bpy.context.window or bpy.data.window_managers[0].windows[0]
            if w.scene != sc:
                w.scene = sc
            with bpy.context.temp_override(window=w):
                msg = run_step(st, sc.collection)
            state["log"].append(f"{time.time() - state['t0']:.0f}s {msg}")
        except Exception as e:
            import traceback
            state["error"] = traceback.format_exc()[-1500:]
            state["log"].append(f"FAILED {st[0]} {st[1] if len(st) > 1 and isinstance(st[1], str) else ''}: {e}")
        state["done"] += 1
        json.dump(state, open(prog, "w"))
        return 0.2

    json.dump(state, open(prog, "w"))
    bpy.app.timers.register(tick, first_interval=0.5)
    return len(todo)


if __name__ == "__main__":
    t0 = time.time()
    if os.environ.get("STREETS_DUMP"):
        # only the street surfaces, into the cache (no Blender objects needed)
        for cm in P.get("citymesh", []):
            street_tiles(json.load(open(os.path.join(ROOT, "out", f"{cm['poi']}_streets.json"))), cm["poi"])
        for rm in P.get("roadmesh", []):
            street_tiles(json.load(open(os.path.join(ROOT, "out", f"rural_{rm['chart']}.json"))), f"rural_{rm['chart']}")
        print(f"street meshes cached in {time.time() - t0:.0f}s")
        sys.exit(0)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATERIALS = make_materials()
    coll = bpy.context.scene.collection
    for st in steps(sys.argv[1:]):
        print("  " + run_step(st, coll))
    print(f"  buildings: {TRIS[0]} triangles")
    print(f"done in {time.time() - t0:.0f}s")
