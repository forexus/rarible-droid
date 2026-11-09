#!/usr/bin/env python3
"""
Rarible Royale - painted PBR texture sets for the Blender-built cities.

  python3 tools/royale/textures_city.py

Writes public/royale/planet/tex/:
  facade_albedo.webp  4096 x 4096 atlas, 8 x 8 cells; one cell = one window bay x one storey.
                      Alpha = tint mask (1 where the building's own colour should show: plaster, panels, siding)
  facade_normal.webp  2048, tangent-space normals from the painted height
  facade_orm.webp     2048, R = ambient occlusion, G = roughness, B = metalness (glass reflects the sky)
  <name>_albedo / _normal / _orm for the tiling sets: asphalt, paver, curb, grass, gravel, tile, metal, concrete, awning
  atlas.json          which cell is which (rows = styles)

Every texel is painted from height + colour + roughness + metalness layers, so recessed windows, frames,
sills, brick mortar and panel seams get matching normals and occlusion.
"""
import json, math, os
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale", "planet", "tex"))
os.makedirs(OUT, exist_ok=True)
rs = np.random.RandomState(7)

CELL = 512
CW, CH = 3.4, 3.6  # metres covered by one cell (bay width x storey height)
PX = CELL / CW
PY = CELL / CH


def noise(n, scale, oct=4, seed=None, aniso=(1.0, 1.0)):
    r = np.random.RandomState(seed) if seed is not None else rs
    out = np.zeros((n, n), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(oct):
        s = max(2, int(n / scale * (2 ** o)))
        g = r.rand(max(2, int(s * aniso[1])), max(2, int(s * aniso[0]))).astype(np.float32)
        z = ndimage.zoom(g, (n / g.shape[0], n / g.shape[1]), order=3, mode="grid-wrap")[:n, :n]
        out += z * amp
        tot += amp
        amp *= 0.5
    return out / tot


class Canvas:
    def __init__(self, n=CELL):
        self.n = n
        self.alb = np.zeros((n, n, 3), np.float32)
        self.h = np.zeros((n, n), np.float32)
        self.rough = np.full((n, n), 0.85, np.float32)
        self.metal = np.zeros((n, n), np.float32)
        self.tint = np.zeros((n, n), np.float32)

    # metres -> pixel slices (y measured from the bottom of the storey)
    def box(self, x0, y0, x1, y1):
        n = self.n
        c0, c1 = int(round(x0 * PX)), int(round(x1 * PX))
        r0, r1 = n - int(round(y1 * PY)), n - int(round(y0 * PY))
        return slice(max(0, r0), min(n, r1)), slice(max(0, c0), min(n, c1))

    def rect(self, x0, y0, x1, y1, col=None, h=None, rough=None, metal=None, tint=None, hadd=None):
        s = self.box(x0, y0, x1, y1)
        if col is not None:
            self.alb[s] = np.array(col, np.float32) / 255.0 if len(np.shape(col)) == 1 else col
        if h is not None:
            self.h[s] = h
        if hadd is not None:
            self.h[s] += hadd
        if rough is not None:
            self.rough[s] = rough
        if metal is not None:
            self.metal[s] = metal
        if tint is not None:
            self.tint[s] = tint
        return s

    def finish(self, ao_strength=1.0):
        hb = ndimage.gaussian_filter(self.h, 1.2)
        gy, gx = np.gradient(hb)
        # height is in metres, a pixel is 1/PX metres
        nx, ny = -gx * PX * 1.0, gy * PY * 1.0
        nz = np.ones_like(nx)
        L = np.sqrt(nx * nx + ny * ny + nz * nz)
        nrm = np.stack([nx / L, ny / L, nz / L], -1)
        cav = ndimage.gaussian_filter(self.h, 10) - self.h
        ao = np.clip(1.0 - np.clip(cav, 0, None) * 6.0 * ao_strength, 0.45, 1.0)
        alb = np.clip(self.alb * (0.55 + 0.45 * ao[..., None]), 0, 1)
        return alb, nrm, ao, self.rough, self.metal, self.tint


# ------------------------------------------------------------------------------------------------
# materials
def plaster(c, base=(232, 228, 220), grime=0.18, seed=None):
    n = c.n
    nz = noise(n, 60, 5, seed)
    fine = noise(n, 6, 2, seed)
    v = 0.9 + 0.1 * nz + 0.04 * (fine - 0.5)
    c.alb[:] = (np.array(base) / 255.0)[None, None] * v[..., None]
    c.h[:] = fine * 0.004
    c.rough[:] = 0.9
    c.tint[:] = 1
    # rain streaks
    streak = ndimage.gaussian_filter(np.random.RandomState(seed).rand(1, n).repeat(n, 0), (0, 2)) * noise(n, 40, 3, seed, (1, 0.2))
    c.alb *= (1 - grime * np.clip(streak - 0.35, 0, 1) * 2)[..., None]


def bricks(c, base=(170, 92, 66), mortar=(205, 198, 186), seed=None):
    n = c.n
    r = np.random.RandomState(seed)
    bw, bh = 0.25 * PX, 0.075 * PY
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    row = (yy // bh).astype(int)
    off = (row % 2) * bw / 2
    col_ = ((xx + off) // bw).astype(int)
    fy = (yy % bh) / bh
    fx = ((xx + off) % bw) / bw
    m = (fy < 0.14) | (fx < 0.05)
    tone = r.rand(row.max() + 2, col_.max() + 3)[row, col_]
    b = np.array(base, np.float32) / 255.0
    brick = b[None, None] * (0.78 + 0.4 * tone[..., None]) * (0.92 + 0.08 * noise(n, 8, 2, seed)[..., None])
    c.alb[:] = np.where(m[..., None], np.array(mortar) / 255.0, brick)
    c.h[:] = np.where(m, -0.008, 0.0) + noise(n, 5, 2, seed) * 0.002
    c.rough[:] = np.where(m, 0.95, 0.82)
    c.tint[:] = 0


def panels(c, base=(214, 210, 200), seed=None, seam_y=(0.0,), seam_x=()):
    plaster(c, base, 0.12, seed)
    n = c.n
    agg = noise(n, 3, 1, seed)
    c.alb *= (0.94 + 0.08 * agg)[..., None]
    for y in seam_y:
        c.rect(0, y - 0.015, CW, y + 0.015, col=(150, 148, 142), h=-0.012, tint=0.4)
    for x in seam_x:
        c.rect(x - 0.015, 0, x + 0.015, CH, col=(150, 148, 142), h=-0.012, tint=0.4)


def glass_fill(c, x0, y0, x1, y1, kind="home", seed=None, tint_glass=(1.0, 1.0, 1.0)):
    """window glass: sky reflection at the top, the room behind, curtains/blinds/plants"""
    r = np.random.RandomState(seed)
    s = c.box(x0, y0, x1, y1)
    hh, ww = c.h[s].shape
    if hh < 2 or ww < 2:
        return
    v = np.linspace(1, 0, hh)[:, None] * np.ones((1, ww))
    sky = np.stack([0.55 + 0.25 * v, 0.62 + 0.22 * v, 0.72 + 0.2 * v], -1)
    room = np.array([0.10, 0.10, 0.11]) + 0.06 * r.rand()
    img = room[None, None] * np.ones((hh, ww, 1))
    if kind == "home":
        k = r.randint(4)
        if k == 0:  # curtains on both sides
            cc = np.array([[0.75, 0.68, 0.55], [0.6, 0.25, 0.22], [0.82, 0.82, 0.78], [0.35, 0.45, 0.6]][r.randint(4)])
            cwid = int(ww * r.uniform(0.18, 0.32))
            folds = 0.85 + 0.15 * np.sin(np.arange(cwid) / 3.0)[None, :, None]
            img[:, :cwid] = cc * folds
            img[:, ww - cwid:] = cc * folds[:, ::-1]
        elif k == 1:  # blinds half down
            bh = int(hh * r.uniform(0.2, 0.6))
            stripes = (0.75 + 0.1 * (np.arange(bh) % 6 < 3))[:, None, None]
            img[:bh] = np.array([0.82, 0.8, 0.74]) * stripes
        elif k == 2:  # lit room, warm lamp
            img[:] = np.array([0.45, 0.36, 0.22]) * (0.6 + 0.4 * np.linspace(0, 1, hh))[:, None, None]
        # a plant or lamp silhouette at the bottom sometimes
        if r.rand() < 0.3:
            px0 = int(ww * r.uniform(0.1, 0.7))
            img[int(hh * 0.7):, px0:px0 + max(2, ww // 6)] = [0.12, 0.22, 0.1]
        refl = 0.35
    elif kind == "office":
        img[:] = room * 1.4
        img[: int(hh * 0.12)] = [0.75, 0.78, 0.8]  # ceiling lights band
        for k in range(r.randint(1, 4)):
            px0 = int(ww * r.rand())
            img[int(hh * 0.55):int(hh * 0.8), px0:px0 + max(2, ww // 10)] = [0.2, 0.2, 0.22]
        refl = 0.5
    elif kind == "shop":
        img[:] = np.array([0.55, 0.5, 0.42]) * (0.7 + 0.3 * np.linspace(1, 0, hh))[:, None, None]
        for k in range(r.randint(3, 7)):  # shelves / goods
            yy = int(hh * r.uniform(0.3, 0.9))
            img[yy:yy + 3, :] = [0.3, 0.26, 0.2]
            px0 = int(ww * r.rand())
            img[yy - 8:yy, px0:px0 + 10] = r.rand(3) * 0.6 + 0.2
        refl = 0.25
    else:
        refl = 0.6
    img *= np.array(tint_glass)[None, None]
    out = img * (1 - refl * (0.4 + 0.6 * v[..., None])) + sky * refl * (0.4 + 0.6 * v[..., None])
    c.alb[s] = out
    c.h[s] = -0.14
    c.rough[s] = 0.06
    c.metal[s] = 0.55
    c.tint[s] = 0


def window(c, x0, y0, x1, y1, frame=(236, 234, 228), split="cross", kind="home", sill=True, lintel=None, seed=None, depth=0.14, ftint=0.0):
    """recessed window: reveal, frame, mullions, glass, sill"""
    c.rect(x0 - 0.02, y0 - 0.02, x1 + 0.02, y1 + 0.02, h=-depth, col=(0.6 * c.alb[c.box(x0, y0, x1, y1)].mean((0, 1)) * 255))
    f = 0.07
    glass_fill(c, x0 + f, y0 + f, x1 - f, y1 - f, kind, seed)
    fcol = np.array(frame)
    c.rect(x0, y0, x1, y0 + f, col=fcol, h=-depth + 0.05, rough=0.5, tint=ftint)
    c.rect(x0, y1 - f, x1, y1, col=fcol, h=-depth + 0.05, rough=0.5, tint=ftint)
    c.rect(x0, y0, x0 + f, y1, col=fcol, h=-depth + 0.05, rough=0.5, tint=ftint)
    c.rect(x1 - f, y0, x1, y1, col=fcol, h=-depth + 0.05, rough=0.5, tint=ftint)
    if split in ("cross", "vert", "triple"):
        xs = [(x0 + x1) / 2] if split != "triple" else [x0 + (x1 - x0) / 3, x0 + 2 * (x1 - x0) / 3]
        for xm in xs:
            c.rect(xm - 0.03, y0, xm + 0.03, y1, col=fcol, h=-depth + 0.05, rough=0.5, tint=ftint)
    if split == "cross":
        ym = y0 + (y1 - y0) * 0.68
        c.rect(x0, ym - 0.03, x1, ym + 0.03, col=fcol, h=-depth + 0.05, rough=0.5, tint=ftint)
    if sill:
        c.rect(x0 - 0.08, y0 - 0.07, x1 + 0.08, y0, col=(200, 198, 192), h=0.03, rough=0.7, tint=0)
        # dirt drip under the sill
        s = c.box(x0, y0 - 0.6, x1, y0 - 0.07)
        k = np.linspace(0.85, 1.0, c.alb[s].shape[0])[:, None, None]
        c.alb[s] *= k
    if lintel is not None:
        c.rect(x0 - 0.1, y1, x1 + 0.1, y1 + 0.16, col=lintel, h=0.015, rough=0.8, tint=0)


def shutters(c, x0, y0, x1, y1, col=(70, 110, 80)):
    w = (x1 - x0) * 0.42
    for a, b in ((x0 - w - 0.04, x0 - 0.04), (x1 + 0.04, x1 + w + 0.04)):
        c.rect(a, y0, b, y1, col=col, h=0.02, rough=0.6, tint=0)
        for k in range(int((y1 - y0) / 0.09)):
            yy = y0 + k * 0.09
            c.rect(a + 0.03, yy, b - 0.03, yy + 0.03, col=np.array(col) * 0.75, h=0.01)


def door(c, x0, x1, h, col=(60, 50, 40), glass=True, double=False, seed=None):
    c.rect(x0 - 0.06, 0, x1 + 0.06, h + 0.06, col=(90, 88, 84), h=-0.04, tint=0)
    c.rect(x0, 0, x1, h, col=col, h=-0.1, rough=0.5, tint=0)
    if glass:
        mids = [(x0 + x1) / 2] if double else []
        glass_fill(c, x0 + 0.1, 0.15, x1 - 0.1, h - 0.1, "office", seed)
        for m in mids:
            c.rect(m - 0.04, 0, m + 0.04, h, col=col, h=-0.08)
        c.rect(x0, 0.95, x1, 1.0, col=(180, 180, 180), h=-0.07, metal=0.8, rough=0.3)


# ------------------------------------------------------------------------------------------------
# cells
def cell_panel(i, seed):
    c = Canvas()
    base = (226, 223, 214)
    panels(c, base, seed, seam_y=(0.02, CH - 0.02), seam_x=(0.02, CW - 0.02))
    if i == 4:  # blank panel with a vent
        c.rect(1.4, 2.3, 2.0, 2.6, col=(120, 120, 118), h=-0.02, tint=0)
    elif i == 5:  # entrance
        door(c, 0.9, 2.5, 2.4, col=(70, 60, 50), double=True, seed=seed)
        c.rect(0.7, 2.5, 2.7, 2.65, col=(180, 60, 50), h=0.02, tint=0)
    elif i == 6:
        window(c, 0.8, 1.0, 2.6, 2.5, split="vert", seed=seed)
    elif i == 7:  # glazed loggia: the balcony is closed in with a light frame
        c.rect(0.25, 0.0, CW - 0.25, 2.95, h=-0.35, col=(150, 148, 140))
        c.rect(0.25, 0.0, CW - 0.25, 1.05, col=np.array(base) * 0.95, h=-0.02, tint=1)
        window(c, 0.3, 1.1, CW - 0.3, 2.85, split="triple", seed=seed, sill=False, depth=0.32, frame=(240, 240, 238))
    else:
        w = 1.8
        x0 = (CW - w) / 2
        window(c, x0, 0.95, x0 + w, 2.45, split="cross", seed=seed)
        if i == 3:
            c.rect(x0 + w + 0.15, 1.5, x0 + w + 0.75, 1.95, col=(220, 220, 215), h=0.08, tint=0)  # an AC unit
    return c


def cell_brick(i, seed):
    c = Canvas()
    bricks(c, (236, 226, 216), seed=seed)
    c.tint[:] = np.maximum(c.tint, 0.85 * (c.h > -0.004))  # the bricks take the building colour, mortar stays
    if i == 4:
        c.rect(0, 0.0, CW, 0.12, col=(190, 186, 176), h=0.02)
    elif i == 5:
        door(c, 1.0, 2.4, 2.5, col=(40, 50, 60), seed=seed)
        c.rect(0.8, 2.56, 2.6, 2.76, col=(205, 200, 190), h=0.02)
    elif i == 6:
        window(c, 0.6, 0.9, 2.8, 2.6, split="triple", kind="shop", seed=seed, lintel=(205, 200, 190))
    else:
        w = 1.4 if i != 7 else 1.1
        top = 2.6 if i != 7 else 2.9
        x0 = (CW - w) / 2
        window(c, x0, 0.9, x0 + w, top, frame=(240, 238, 232), split="cross" if i != 7 else "vert", seed=seed, lintel=(212, 206, 196) if i != 7 else (150, 70, 52))
    return c


def cell_plaster(i, seed):
    c = Canvas()
    plaster(c, (236, 232, 224), 0.15, seed)
    if i == 4:
        pass
    elif i == 5:
        door(c, 1.05, 2.35, 2.5, col=(90, 60, 40), seed=seed)
        c.rect(0.9, 2.55, 2.5, 2.75, col=(245, 243, 238), h=0.03, tint=0.3)
    elif i == 6:
        window(c, 0.7, 0.85, 2.7, 2.5, split="vert", kind="shop", seed=seed)
    else:
        w = 1.4
        x0 = (CW - w) / 2
        y0 = 0.9 if i != 7 else 0.1
        window(c, x0, y0, x0 + w, 2.55, split="cross" if i != 7 else "vert", seed=seed, sill=i != 7)
        if i == 7:  # french balcony rail
            for k in range(int(w / 0.12) + 1):
                c.rect(x0 + k * 0.12, 0.1, x0 + k * 0.12 + 0.025, 1.0, col=(40, 40, 42), h=0.06, metal=0.6, rough=0.4, tint=0)
            c.rect(x0 - 0.05, 0.95, x0 + w + 0.05, 1.02, col=(40, 40, 42), h=0.07, metal=0.6, rough=0.4, tint=0)
        # string course at floor level
        c.rect(0, 0.0, CW, 0.14, col=(246, 244, 240), h=0.02, tint=0.5)
    return c


def cell_glass(i, seed):
    c = Canvas()
    r = np.random.RandomState(seed)
    tint = (1.15, 1.15, 1.15)
    c.alb[:] = 0.22
    c.rough[:] = 0.3
    c.metal[:] = 0.6
    if i == 4:  # solid spandrel panel
        c.rect(0, 0, CW, CH, col=(70, 78, 86), h=0.0, rough=0.35, metal=0.7)
    elif i in (5, 6):  # lobby: tall glass, a revolving door
        glass_fill(c, 0.0, 0.0, CW, CH, "office", seed, tint)
        if i == 5:
            door(c, 0.9, 2.5, 2.6, col=(50, 52, 56), double=True, seed=seed)
    else:
        glass_fill(c, 0, 0.95, CW, CH, "office", seed, tint)
        c.rect(0, 0, CW, 0.95, col=(60 + 20 * tint[0], 66 + 20 * tint[1], 74 + 20 * tint[2]), h=-0.02, rough=0.3, metal=0.75)
        c.alb[c.box(0, 0, CW, 0.95)] *= 0.9 + 0.1 * noise(CELL, 20, 2, seed)[c.box(0, 0, CW, 0.95)][..., None]
    c.tint[:] = np.where(c.metal > 0.5, 0.75, 0.0) * (c.rough < 0.32)
    # mullions + transoms (aluminium)
    mcol = (170, 174, 178)
    for x in (0.0, CW / 2, CW):
        if x >= 0:
            c.rect(x - 0.04, 0, x + 0.04, CH, col=mcol, h=0.04, rough=0.3, metal=0.9)
    for y in (0.0, 0.95, CH):
        c.rect(0, y - 0.035, CW, y + 0.035, col=mcol, h=0.035, rough=0.3, metal=0.9)
    return c


def cell_modern(i, seed):
    """Tashkent modernism: bold concrete grids and sun screens around deep windows"""
    c = Canvas()
    plaster(c, (230, 226, 216), 0.1, seed)
    if i == 4:
        # relief panel (a pattern of squares)
        for x in np.arange(0.2, CW - 0.2, 0.4):
            for y in np.arange(0.2, CH - 0.2, 0.4):
                c.rect(x, y, x + 0.28, y + 0.28, hadd=0.02)
    elif i == 5:
        c.rect(0, 0, CW, CH, h=-0.5, col=(140, 136, 128), tint=0.3)
        door(c, 0.8, 2.6, 2.8, col=(40, 40, 42), double=True, seed=seed)
    elif i == 6:  # colonnade: a pillar in front of dark glass
        glass_fill(c, 0.0, 0.0, CW, CH - 0.5, "office", seed)
        c.rect(CW / 2 - 0.3, 0, CW / 2 + 0.3, CH, col=(232, 228, 220), h=0.15, tint=1)
        c.rect(0, CH - 0.5, CW, CH, col=(225, 221, 212), h=0.05, tint=1)
    else:
        if i in (0, 1, 2, 3, 7):  # deep square grid with the window set back
            c.rect(0.25, 0.25, CW - 0.25, CH - 0.25, h=-0.45, col=(150, 146, 138), tint=0.4)
            window(c, 0.4, 0.75, CW - 0.4, CH - 0.45, split="vert", kind="office" if i % 2 else "home", sill=False, seed=seed, depth=0.5, frame=(60, 60, 62))
            if i == 7:  # sun-screen bars across the opening
                for x in np.arange(0.4, CW - 0.4, 0.3):
                    c.rect(x, 0.25, x + 0.07, CH - 0.25, col=(235, 231, 222), h=-0.1, tint=1)
        elif i == 2:  # ribbon window
            window(c, 0.0, 1.0, CW, 2.5, split="triple", kind="office", sill=False, seed=seed, frame=(80, 80, 84))
        elif i == 3:  # vertical fins
            window(c, 0.5, 0.2, CW - 0.5, CH - 0.2, split="vert", kind="office", sill=False, seed=seed, frame=(70, 70, 72))
            for x in (0.0, CW - 0.35):
                c.rect(x, 0, x + 0.35, CH, col=(236, 232, 224), h=0.12, tint=1)
    return c


def cell_shop(i, seed):
    c = Canvas()
    r = np.random.RandomState(seed)
    plaster(c, (230, 226, 218), 0.15, seed)
    # sign band (painted per cell; the shop sign in front is geometry)
    c.rect(0, CH - 0.7, CW, CH, col=(70, 70, 74), h=0.01, tint=0.0)
    if i in (2, 5):  # roller shutter half / fully down
        down = 1.3 if i == 2 else 3.0
        glass_fill(c, 0.2, 0.0, CW - 0.2, CH - 0.8, "shop", seed)
        s = c.box(0.2, CH - 0.8 - down, CW - 0.2, CH - 0.8)
        hh = c.alb[s].shape[0]
        rib = (np.arange(hh) % 8 < 2)[:, None]
        c.alb[s] = np.where(rib[..., None], 0.55, 0.68) * np.ones(3) * (0.9 + 0.1 * noise(CELL, 12, 2, seed)[s][..., None])
        c.h[s] = np.where(rib, -0.03, -0.01)
        c.metal[s] = 0.5
        c.rough[s] = 0.5
        if i == 5:  # graffiti
            g = ndimage.gaussian_filter(noise(CELL, 40, 2, seed + 3), 3)[s] > 0.6
            c.alb[s] = np.where(g[..., None], r.rand(3) * 0.8 + 0.1, c.alb[s])
    else:
        frame = [(40, 40, 42), (120, 30, 30), (0, 0, 0), (30, 70, 50), (40, 60, 120), (0, 0, 0), (200, 170, 90), (60, 40, 30)][i]
        glass_fill(c, 0.15, 0.25, CW - 0.15, CH - 0.85, "shop" if i not in (3,) else "home", seed)
        for x in (0.15, CW - 0.15, CW / 2 if i in (0, 4, 7) else -9):
            if x > 0:
                c.rect(x - 0.06, 0.0, x + 0.06, CH - 0.7, col=frame, h=0.03, rough=0.4, metal=0.5)
        c.rect(0, 0, CW, 0.25, col=(110, 108, 104), h=0.04, rough=0.9)
        c.rect(0.15, CH - 0.85, CW - 0.15, CH - 0.78, col=frame, h=0.03, rough=0.4, metal=0.5)
        if i == 6:  # a door in the shop front
            door(c, 1.2, 2.2, 2.5, col=frame, seed=seed)
    return c


def cell_house(i, seed):
    c = Canvas()
    r = np.random.RandomState(seed)
    if False:  # horizontal siding
        plaster(c, (234, 232, 226), 0.1, seed)
        for k in range(int(CH / 0.2) + 1):
            y = k * 0.2
            c.rect(0, y, CW, y + 0.025, col=np.array([200, 198, 192]), h=-0.008, tint=0.8)
            s = c.box(0, y, CW, y + 0.2)
            c.h[s] += np.linspace(0, 0.012, c.h[s].shape[0])[:, None]
    else:
        plaster(c, (238, 234, 226), 0.12, seed)
    if i == 3:
        door(c, 1.15, 2.25, 2.3, col=[(110, 40, 40), (40, 70, 100), (60, 90, 60)][seed % 3], glass=False)
        c.rect(1.5, 1.4, 1.9, 1.9, col=(80, 90, 100), h=-0.12, rough=0.1, metal=0.5)
    elif i == 4:
        door(c, 1.0, 2.4, 2.3, col=(90, 64, 44), glass=True, seed=seed)
    elif i == 5:
        pass
    elif i == 6:  # garage door
        c.rect(0.4, 0, CW - 0.4, 2.4, col=(225, 223, 218), h=-0.06, rough=0.6, tint=0)
        for k in range(6):
            c.rect(0.4, k * 0.4, CW - 0.4, k * 0.4 + 0.03, col=(180, 178, 172), h=-0.07)
    else:
        w = 1.25
        x0 = (CW - w) / 2
        window(c, x0, 1.0, x0 + w, 2.35, split="cross", seed=seed, frame=(245, 245, 242))
        if i == 7:
            shutters(c, x0, 1.0, x0 + w, 2.35, col=[(60, 90, 70), (130, 60, 50), (60, 80, 120), (90, 90, 90)][seed % 4])
        if i == 7:  # window box with flowers
            c.rect(x0, 0.82, x0 + w, 1.0, col=(120, 80, 50), h=0.12)
            fl = noise(CELL, 4, 1, seed)[c.box(x0, 1.0, x0 + w, 1.18)] > 0.5
            s = c.box(x0, 1.0, x0 + w, 1.18)
            c.alb[s] = np.where(fl[..., None], np.array([0.85, 0.2, 0.3]), np.array([0.2, 0.45, 0.15]))
            c.h[s] = 0.1
            c.tint[s] = 0
    return c


def cell_utility(i, seed):
    c = Canvas()
    r = np.random.RandomState(seed)
    n = CELL
    if i in (0, 1, 2, 3):  # corrugated metal
        xx = np.arange(n)[None, :].repeat(n, 0)
        rib = np.sin(xx / PX * 2 * math.pi / 0.15)
        c.alb[:] = 0.78 + 0.05 * rib[..., None]
        c.alb *= (0.9 + 0.1 * noise(n, 30, 3, seed))[..., None]
        rust = noise(n, 25, 4, seed + 1) > 0.76
        c.alb = np.where(rust[..., None], c.alb * np.array([0.8, 0.55, 0.4]), c.alb)
        c.h[:] = rib * 0.012
        c.rough[:] = 0.55
        c.metal[:] = 0.6
        c.tint[:] = np.where(rust, 0.3, 1.0)
        if i == 1:
            window(c, 0.1, 2.5, CW - 0.1, 3.3, split="triple", kind="office", sill=False, seed=seed, frame=(80, 80, 80))
        if i in (2, 3):  # roller door
            s = c.box(0.3, 0, CW - 0.3, 3.1)
            hh = c.alb[s].shape[0]
            rib2 = (np.arange(hh) % 10 < 3)[:, None]
            c.alb[s] = np.where(rib2[..., None], 0.5, 0.62) * np.array([1.0, 1.0, 1.0]) if i == 2 else np.where(rib2[..., None], 0.45, 0.55) * np.array([1.0, 0.8, 0.3])
            c.h[s] = np.where(rib2, -0.05, -0.03)
            c.tint[s] = 0
            c.rect(0.2, 3.1, CW - 0.2, 3.25, col=(60, 60, 60), h=0.02, tint=0)
            if i == 3:  # hazard stripes at the bottom
                s2 = c.box(0.3, 0, CW - 0.3, 0.3)
                yy, xx2 = np.mgrid[s2]
                st = ((xx2 + yy) // 18) % 2 == 0
                c.alb[s2] = np.where(st[..., None], np.array([0.9, 0.75, 0.1]), np.array([0.1, 0.1, 0.1]))
    elif i in (4, 5):  # timber planks
        xx = np.arange(n)[None, :].repeat(n, 0)
        plank = (xx // int(0.18 * PX)) % 1000
        tone = np.random.RandomState(seed).rand(1000)[plank]
        grain = noise(n, 20, 3, seed, (0.15, 1.0))
        c.alb[:] = np.array([0.55, 0.4, 0.27])[None, None] * (0.75 + 0.3 * tone[..., None] + 0.15 * grain[..., None])
        c.h[:] = np.where(xx % int(0.18 * PX) < 3, -0.01, 0.0)
        c.rough[:] = 0.9
        c.tint[:] = 0.6
        if i == 4:
            window(c, 1.0, 1.0, 2.4, 2.3, split="cross", seed=seed, frame=(220, 210, 190))
    elif i == 6:  # military: olive render with a barred window
        plaster(c, (150, 156, 120), 0.2, seed)
        c.tint[:] = 0.7
        window(c, 1.0, 1.2, 2.4, 2.4, split="vert", seed=seed, frame=(60, 64, 50))
        for x in np.arange(1.05, 2.4, 0.18):
            c.rect(x, 1.2, x + 0.03, 2.4, col=(40, 40, 40), h=0.03, metal=0.7, rough=0.4, tint=0)
    else:  # station: white panels with a porthole-like square window
        panels(c, (236, 238, 238), seed, seam_y=(0.02, 1.2, 2.4, CH - 0.02), seam_x=(0.02, CW - 0.02))
        window(c, 1.0, 1.1, 2.4, 2.5, split="none", kind="office", seed=seed, frame=(200, 120, 30))
    return c


ROWS = [("panel", cell_panel), ("brick", cell_brick), ("plaster", cell_plaster), ("glass", cell_glass), ("modern", cell_modern),
        ("shop", cell_shop), ("house", cell_house), ("utility", cell_utility)]


def atlas():
    N = CELL * 8
    alb = np.zeros((N, N, 4), np.uint8)
    nrm = np.zeros((N, N, 3), np.float32)
    orm = np.zeros((N, N, 3), np.float32)
    for r, (name, fn) in enumerate(ROWS):
        for i in range(8):
            c = fn(i, 1000 + r * 31 + i * 7)
            a, n_, ao, ro, me, ti = c.finish()
            sy, sx = slice(r * CELL, (r + 1) * CELL), slice(i * CELL, (i + 1) * CELL)
            alb[sy, sx, :3] = np.clip(a * 255, 0, 255).astype(np.uint8)
            alb[sy, sx, 3] = np.clip(ti * 255, 0, 255).astype(np.uint8)
            nrm[sy, sx] = n_
            orm[sy, sx] = np.stack([ao, ro, me], -1)
            print(f"  {name}[{i}]", end="", flush=True)
        print()
    Image.fromarray(alb, "RGBA").save(os.path.join(OUT, "facade_albedo.webp"), quality=88, method=6)
    nimg = Image.fromarray(np.clip((nrm * 0.5 + 0.5) * 255, 0, 255).astype(np.uint8)).resize((N // 2, N // 2), Image.LANCZOS)
    nimg.save(os.path.join(OUT, "facade_normal.webp"), quality=90, method=6)
    Image.fromarray(np.clip(orm * 255, 0, 255).astype(np.uint8)).resize((N // 2, N // 2), Image.LANCZOS).save(os.path.join(OUT, "facade_orm.webp"), quality=90, method=6)
    Image.fromarray(alb[..., :3]).resize((1024, 1024), Image.LANCZOS).save(os.path.join(ROOT, "out", "facade_preview.jpg"), quality=88)


# ------------------------------------------------------------------------------------------------
# tiling sets (seamless: noise uses wrap mode)
def save_set(name, alb, h, rough, metal, metres, size=None, tint=None):
    n = alb.shape[0]
    px = n / metres
    hb = ndimage.gaussian_filter(h, 1.0, mode="wrap")
    gy, gx = np.gradient(np.pad(hb, 1, mode="wrap"))
    gy, gx = gy[1:-1, 1:-1], gx[1:-1, 1:-1]
    nx, ny, nz = -gx * px, gy * px, np.ones_like(gx)
    L = np.sqrt(nx * nx + ny * ny + nz * nz)
    cav = ndimage.gaussian_filter(h, 6, mode="wrap") - h
    ao = np.clip(1 - np.clip(cav, 0, None) * 8, 0.5, 1)
    a = np.clip(alb * (0.6 + 0.4 * ao[..., None]), 0, 1)
    if tint is not None:
        img = np.concatenate([a, tint[..., None]], -1)
        Image.fromarray((img * 255).astype(np.uint8), "RGBA").save(os.path.join(OUT, f"{name}_albedo.webp"), quality=88, method=6)
    else:
        Image.fromarray((a * 255).astype(np.uint8)).save(os.path.join(OUT, f"{name}_albedo.webp"), quality=88, method=6)
    Image.fromarray(((np.stack([nx / L, ny / L, nz / L], -1) * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUT, f"{name}_normal.webp"), quality=90, method=6)
    Image.fromarray((np.stack([ao, rough, metal], -1) * 255).clip(0, 255).astype(np.uint8)).save(os.path.join(OUT, f"{name}_orm.webp"), quality=90, method=6)
    print(f"  {name}: {n}px over {metres} m")


def tiles():
    n = 1024
    # asphalt: aggregate, patches, cracks
    agg = noise(n, 2, 1, 1)
    base = 0.22 + 0.06 * noise(n, 60, 4, 2) + 0.05 * (agg - 0.5)
    patch = noise(n, 80, 3, 3) > 0.66
    base = np.where(patch, base * 0.92, base)
    crack = np.abs(noise(n, 40, 4, 4) - 0.5) < 0.004
    crack = ndimage.binary_dilation(crack, iterations=1)
    base = np.where(crack, base * 0.55, base)
    alb = np.stack([base, base * 1.01, base * 1.05], -1)
    h = agg * 0.004 - crack * 0.006
    save_set("asphalt", alb, h, np.full((n, n), 0.92) - agg * 0.08, np.zeros((n, n)), 12.0)
    # concrete pavers 0.5 m
    yy, xx = np.mgrid[0:n, 0:n]
    ps = n / 4 / 2  # 0.5 m when the set spans 4 m
    gx, gy = xx % ps, yy % ps
    joint = (gx < 3) | (gy < 3)
    tone = np.random.RandomState(5).rand(16, 16)[(yy // ps).astype(int) % 16, (xx // ps).astype(int) % 16]
    b = 0.68 + 0.08 * tone + 0.05 * noise(n, 10, 3, 6)
    alb = np.stack([b, b * 0.98, b * 0.94], -1)
    alb = np.where(joint[..., None], alb * 0.6, alb)
    bevel = np.minimum(np.minimum(gx, ps - gx), np.minimum(gy, ps - gy)) / ps
    h = np.clip(bevel * 6, 0, 1) * 0.008 - joint * 0.004
    save_set("paver", alb, h, np.full((n, n), 0.85), np.zeros((n, n)), 4.0)
    # granite curb
    m = 512
    g = noise(m, 3, 2, 7)
    b = 0.62 + 0.15 * g + 0.05 * noise(m, 30, 3, 8)
    save_set("curb", np.stack([b, b, b * 0.98], -1), g * 0.002, np.full((m, m), 0.7), np.zeros((m, m)), 2.0)
    # grass
    blades = noise(n, 1.5, 1, 9)
    clump = noise(n, 50, 4, 10)
    gcol = np.stack([0.24 + 0.1 * clump, 0.40 + 0.14 * clump, 0.14 + 0.05 * clump], -1) * (0.75 + 0.35 * blades[..., None])
    dirt = noise(n, 40, 4, 11) > 0.7
    gcol = np.where(dirt[..., None], np.array([0.42, 0.36, 0.26]) * (0.8 + 0.3 * blades[..., None]), gcol)
    save_set("grass", gcol, blades * 0.01, np.full((n, n), 0.95), np.zeros((n, n)), 6.0)
    # roof gravel
    gr = noise(m, 1.2, 1, 12)
    b = 0.5 + 0.2 * gr + 0.05 * noise(m, 30, 3, 13)
    save_set("gravel", np.stack([b, b * 0.98, b * 0.95], -1), gr * 0.01, np.full((m, m), 0.95), np.zeros((m, m)), 3.0)
    # clay / slate roof tiles (tintable)
    yy, xx = np.mgrid[0:m, 0:m]
    th = m // 8
    row = (yy // th).astype(int)
    fx = ((xx + (row % 2) * th / 2) % th) / th
    fy = (yy % th) / th
    tone = np.random.RandomState(14).rand(64, 64)[row % 64, ((xx + (row % 2) * th / 2) // th).astype(int) % 64]
    b = 0.75 + 0.2 * tone
    shade = 1 - 0.35 * fy
    alb = np.stack([b, b, b], -1) * shade[..., None]
    h = fy * 0.03 - (np.minimum(fx, 1 - fx) < 0.04) * 0.01
    save_set("tile", alb, h, np.full((m, m), 0.75), np.zeros((m, m)), 2.4, tint=np.ones((m, m)) * 0.9)
    # corrugated roof metal (tintable)
    rib = np.sin(xx / m * 2 * math.pi * 16)
    b = 0.75 + 0.06 * rib + 0.06 * noise(m, 20, 3, 15)
    rust = noise(m, 30, 4, 16) > 0.7
    alb = np.stack([b, b, b], -1)
    alb = np.where(rust[..., None], alb * np.array([0.75, 0.5, 0.35]), alb)
    save_set("metal", alb, rib * 0.012, np.full((m, m), 0.5), np.where(rust, 0.2, 0.6), 2.4, tint=np.where(rust, 0.2, 1.0))
    # concrete for trims, plinths, balconies (tintable)
    g = noise(m, 4, 2, 17)
    b = 0.86 + 0.06 * g + 0.04 * noise(m, 40, 3, 18)
    save_set("concrete", np.stack([b, b, b], -1), g * 0.002, np.full((m, m), 0.85), np.zeros((m, m)), 2.0, tint=np.ones((m, m)))
    # awning fabric stripes (tint shows on the stripes)
    st = ((xx // (m / 8)) % 2 == 0)
    b = np.where(st, 0.92, 0.95) * (0.92 + 0.08 * noise(m, 3, 1, 19))
    save_set("awning", np.stack([b, b, b], -1), noise(m, 3, 1, 19) * 0.002, np.full((m, m), 0.9), np.zeros((m, m)), 2.0, tint=st.astype(np.float32))


if __name__ == "__main__":
    print("tiles...")
    tiles()
    print("facade atlas...")
    atlas()
    json.dump(dict(cells=8, rows=[r[0] for r in ROWS], cw=CW, ch=CH), open(os.path.join(OUT, "atlas.json"), "w"))
    tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f"  {tot / 1e6:.1f} MB")
