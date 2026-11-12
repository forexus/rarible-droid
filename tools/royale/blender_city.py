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

MATS = ["facade", "trim", "metal", "gravel", "tile", "roofmetal", "awning", "sign", "glass", "asphalt", "paver", "curb", "grass", "paint", "glow", "wood"]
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
            self.sbox(side, -0.06, L + 0.06, 0.0, pl, OFF, OFF + 0.06, "trim", (0.42, 0.41, 0.4, 1), skip=("-z",))
            for (a, b, h) in self.doors_on(si):
                pass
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
    return out


# ------------------------------------------------------------------------------------------------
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


if __name__ == "__main__":
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATERIALS = make_materials()
    coll = bpy.context.scene.collection
    only = set(sys.argv[1:])
    groups = {}
    for i, p in enumerate(P["parts"]):
        if "style" not in p or "w" not in p:
            continue
        g = p.get("poi") if p.get("poi") in [c["poi"] for c in P.get("citymesh", [])] else "rural"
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
    tris = 0
    for g, ids in groups.items():
        if only and g not in only and "all" not in only:
            continue
        for i in ids:
            p = P["parts"][i]
            b = Building(i, p)
            mb = b.build()
            # the inside, for first person: every floor slab and stair of the collision model becomes real geometry
            # (the floor of one storey is the ceiling of the one below)
            FLOORC, STAIRC = (0.62, 0.61, 0.58, 1.0), (0.5, 0.49, 0.47, 1.0)
            for bx in p.get("boxes", []):
                if bx[4] <= 0.7 and bx[3] > 0.25 and bx[5] > 0.25:
                    mb.box((bx[0], bx[1], bx[2]), (1, 0, 0), (0, 1, 0), (0, 0, 1), bx[3], bx[4], bx[5], "trim", FLOORC if min(bx[3], bx[5]) > 1.6 else STAIRC, 3.0)
            for rp in p.get("ramps", []):
                ax_, ay_, az_, bx_, by_, bz_, wd = rp[:7]
                dx_, dy_, dz_ = bx_ - ax_, by_ - ay_, bz_ - az_
                Lr = math.sqrt(dx_ * dx_ + dy_ * dy_ + dz_ * dz_)
                Lh = math.hypot(dx_, dz_)
                if Lr < 0.3 or Lh < 0.05:
                    continue
                mb.box(((ax_ + bx_) / 2, (ay_ + by_) / 2 - 0.09, (az_ + bz_) / 2), (dx_ / Lr, dy_ / Lr, dz_ / Lr), (0, 1, 0), (-dz_ / Lh, 0, dx_ / Lh), Lr, 0.18, wd, "trim", STAIRC, 3.0)
            tris += sum(len(f) - 2 for f in mb.f)
            to_blender(mb, f"b{i}", coll)
            p["model"] = f"bld_{g}.glb"
            p["deco"] = b.deco
        path = os.path.join(PUB, f"bld_{g}.glb")
        export(path, coll)
        print(f"  {g}: {len(ids)} buildings -> {os.path.getsize(path) / 1e6:.2f} MB")
    print(f"  buildings: {tris} triangles, {time.time() - t0:.0f}s")
    # streets
    for cm in P.get("citymesh", []):
        js = json.load(open(os.path.join(ROOT, "out", f"{cm['poi']}_streets.json")))
        tiles = streets_mesh(js)
        for (tx, tz), mb in tiles.items():
            to_blender(mb, f"s_{tx}_{tz}", coll)
        path = os.path.join(PUB, cm["streets"])
        export(path, coll, quant=16)
        print(f"  {cm['poi']} streets -> {os.path.getsize(path) / 1e6:.2f} MB")
    # country road charts, a few per file
    byfile = {}
    for rm in P.get("roadmesh", []):
        byfile.setdefault(rm["file"], []).append(rm)
    for fname, rms in byfile.items():
        if only and "roads" not in only and "all" not in only:
            continue
        for rm in rms:
            js = json.load(open(os.path.join(ROOT, "out", f"rural_{rm['chart']}.json")))
            for (tx, tz), mb in streets_mesh(js).items():
                if mb.f:
                    to_blender(mb, f"c{rm['chart']}_{tx}_{tz}", coll)
        path = os.path.join(PUB, fname)
        export(path, coll, quant=16)
        print(f"  {fname}: {len(rms)} charts -> {os.path.getsize(path) / 1e6:.2f} MB")
    for name, mb in props_meshes().items():
        to_blender(mb, name, coll)
    export(os.path.join(PUB, "props.glb"), coll)
    P["build"] = int(time.time())
    with open(os.path.join(PUB, "planet.json"), "w") as f:
        json.dump(P, f, separators=(",", ":"))
    print(f"done in {time.time() - t0:.0f}s")
