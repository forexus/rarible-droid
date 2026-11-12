#!/usr/bin/env python3
"""
Rarible Royale - painted ground surfaces for the planet terrain.

  python3 tools/royale/textures_ground.py

Writes public/royale/planet/tex/ground_<name>_d.webp (RGB = detail colour around mid grey, A = height) and
ground_<name>_n.webp (tangent-space normal) for grass, soil, rock and sand. All four tile seamlessly.
The terrain shader multiplies its own biome colour by the detail colour, so the sets carry structure
(blades, clods, strata, ripples), not hue.
"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale", "planet", "tex"))
os.makedirs(OUT, exist_ok=True)
N = 1024


def noise(scale, oct=4, seed=0, aniso=(1.0, 1.0), n=N):
    r = np.random.RandomState(seed)
    out = np.zeros((n, n), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(oct):
        s = max(2, int(n / scale * (2 ** o)))
        g = r.rand(max(2, int(s * aniso[1])), max(2, int(s * aniso[0]))).astype(np.float32)
        z = ndimage.zoom(g, (n / g.shape[0], n / g.shape[1]), order=3, mode="grid-wrap", grid_mode=True)[:n, :n]
        if z.shape != (n, n):
            z = np.pad(z, ((0, n - z.shape[0]), (0, n - z.shape[1])), mode="wrap")
        out += z * amp
        tot += amp
        amp *= 0.5
    return out / tot


def norm01(a):
    lo, hi = np.percentile(a, 0.5), np.percentile(a, 99.5)
    return np.clip((a - lo) / max(1e-6, hi - lo), 0, 1)


def cells(count, seed, warp=60.0):
    """tiling Worley noise: distance to the nearest and second nearest seed, in pixels"""
    r = np.random.RandomState(seed)
    p = r.rand(count, 2) * N
    pts = np.concatenate([p + (dx * N, dy * N) for dx in (-1, 0, 1) for dy in (-1, 0, 1)])
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    # bend the cell walls so they read as fractures, not ruled lines
    xx = xx + (noise(70, 4, seed + 100) - 0.5) * warp
    yy = yy + (noise(70, 4, seed + 200) - 0.5) * warp
    d, i = cKDTree(pts).query(np.stack([xx.ravel(), yy.ravel()], -1), k=2)
    return d[:, 0].reshape(N, N), d[:, 1].reshape(N, N), (i[:, 0] % count).reshape(N, N)


def save(name, col, h, metres, strength=1.0):
    """col: detail colour (mean pulled to 0.5 per channel), h: height in metres"""
    col = np.clip(col, 0, None)
    col = col * (0.5 / col.reshape(-1, 3).mean(0))
    px = N / metres
    hb = ndimage.gaussian_filter(h, 0.8, mode="wrap")
    gy, gx = np.gradient(np.pad(hb, 1, mode="wrap"))
    gy, gx = gy[1:-1, 1:-1] * px * strength, gx[1:-1, 1:-1] * px * strength
    L = np.sqrt(gx * gx + gy * gy + 1)
    cav = ndimage.gaussian_filter(h, 5, mode="wrap") - h
    ao = np.clip(1 - np.clip(cav, 0, None) / max(1e-6, np.percentile(cav, 99)) * 0.45, 0.5, 1)
    rgba = np.concatenate([np.clip(col * ao[..., None], 0, 1), norm01(h)[..., None]], -1)
    Image.fromarray((rgba * 255).astype(np.uint8), "RGBA").save(os.path.join(OUT, f"ground_{name}_d.webp"), quality=90, method=6)
    nrm = np.stack([-gx / L, gy / L, 1 / L], -1) * 0.5 + 0.5
    Image.fromarray((nrm * 255).astype(np.uint8)).save(os.path.join(OUT, f"ground_{name}_n.webp"), quality=92, method=6)
    Image.fromarray((np.clip(col * ao[..., None] * 1.0, 0, 1) * 255).astype(np.uint8)).resize((384, 384)).save(os.path.join(ROOT, "out", f"ground_{name}.jpg"), quality=88)
    print(f"  {name}: {metres} m")


def grass():
    # blades drawn as thousands of short strokes, brighter toward the tip, over matted thatch
    from PIL import ImageDraw
    r = np.random.RandomState(20)
    img = Image.new("F", (N * 2, N * 2), 0.0)
    dr = ImageDraw.Draw(img)
    for k in range(52000):
        x, y = r.rand() * N + N / 2, r.rand() * N + N / 2
        ang = r.rand() * 2 * np.pi
        ln = 10 + 26 * r.rand()
        v = 0.25 + 0.75 * k / 52000 * (0.6 + 0.4 * r.rand())
        bend = (r.rand() - 0.5) * 0.9
        px, py = x, y
        for q in range(1, 5):
            a2 = ang + bend * q / 4
            nx, ny = px + np.cos(a2) * ln / 4, py + np.sin(a2) * ln / 4
            for ox in (-N, 0, N):
                for oy in (-N, 0, N):
                    if -40 < px + ox - N / 2 < N + 40 and -40 < py + oy - N / 2 < N + 40:
                        dr.line([(px + ox, py + oy), (nx + ox, ny + oy)], fill=float(v * (0.55 + 0.45 * q / 4)), width=3 if q < 3 else 2)
            px, py = nx, ny
    h = np.asarray(img, np.float32)[N // 2:N // 2 + N, N // 2:N // 2 + N]
    tuft = norm01(noise(140, 3, 31))
    h = norm01(h * (0.7 + 0.3 * tuft))
    dry = norm01(noise(220, 3, 32)) * norm01(noise(9, 2, 33))
    v = 0.3 + 0.8 * h
    col = np.stack([v * (1.0 + 0.16 * dry), v * (1.0 + 0.05 * h), v * (0.92 - 0.1 * dry)], -1)
    gap = np.clip((0.12 - h) / 0.12, 0, 1)[..., None]
    col = col * (1 - gap) + np.array([0.3, 0.27, 0.22]) * gap
    save("grass", col, h * 0.06, 3.0, strength=0.7)


def soil():
    lump = norm01(noise(90, 5, 41))
    fine = norm01(noise(6, 2, 42))
    f1, f2, cid = cells(900, 43)
    r = np.random.RandomState(44)
    size = (2.5 + 9 * r.rand(900) ** 3)[cid]
    peb = np.clip(1 - f1 / size, 0, 1) ** 0.6 * (r.rand(900)[cid] > 0.45)
    c1, c2, _ = cells(60, 45, 110.0)
    crack = np.clip(1 - (c2 - c1) / 2.2, 0, 1) * np.clip((0.5 - lump) * 6, 0, 1)
    h = lump * 0.03 + fine * 0.006 + peb * 0.018 - crack * 0.02
    tone = (r.rand(900)[cid] - 0.5) * 0.5
    v = 0.42 + 0.3 * lump + 0.12 * fine
    col = np.stack([v * 1.04, v, v * 0.94], -1)
    pc = np.stack([0.62 + tone, 0.6 + tone * 0.9, 0.58 + tone * 0.8], -1)
    m = (peb > 0.05)[..., None]
    col = np.where(m, pc * (0.7 + 0.5 * peb[..., None]), col) * (1 - 0.6 * crack[..., None])
    save("soil", col, h, 3.0)


def rock():
    # fractured bedrock: blocks at different levels, split by weathered joints, faint tilted bedding
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    warp = noise(300, 4, 51) * 260 + noise(60, 3, 52) * 40
    bands = np.sin((yy + warp) / N * 2 * np.pi * 5) * 0.5 + 0.5
    f1, f2, cid = cells(46, 53, 120.0)
    g1, g2, cid2 = cells(420, 58, 50.0)
    edge = np.clip(1 - (f2 - f1) / 11.0, 0, 1)
    edge2 = np.clip(1 - (g2 - g1) / 4.0, 0, 1)
    r = np.random.RandomState(54)
    lift = r.rand(46)[cid]
    lift2 = r.rand(420)[cid2]
    rough = norm01(noise(40, 5, 55))
    pit = norm01(noise(5, 2, 56))
    h = bands * 0.02 + lift * 0.16 + lift2 * 0.05 + rough * 0.07 + pit * 0.008 - edge ** 1.5 * 0.14 - edge2 ** 2 * 0.04
    v = 0.34 + 0.1 * bands + 0.2 * rough + 0.2 * lift + 0.1 * lift2 + 0.06 * pit
    lichen = np.clip(norm01(noise(70, 4, 57)) - 0.74, 0, 1) * 2.5
    col = np.stack([v * 1.02, v, v * 0.97], -1)
    col = col * (1 - lichen[..., None]) + np.stack([v * 0.98, v * 1.05, v * 0.86], -1) * lichen[..., None]
    col *= (1 - 0.6 * edge ** 1.5)[..., None] * (1 - 0.3 * edge2 ** 2)[..., None]
    save("rock", col, h, 6.0, strength=1.0)


def sand():
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    warp = noise(260, 3, 61) * 70
    rip = np.sin((yy + xx * 0.25 * 0 + warp) / N * 2 * np.pi * 14)
    rip = (rip * 0.5 + 0.5) ** 1.6
    grain = norm01(noise(2.2, 1, 62))
    dune = norm01(noise(300, 3, 63))
    f1, f2, cid = cells(260, 64)
    r = np.random.RandomState(65)
    shell = np.clip(1 - f1 / (1.5 + 3 * r.rand(260)[cid]), 0, 1) * (r.rand(260)[cid] > 0.6)
    h = rip * 0.012 + dune * 0.01 + grain * 0.002 + shell * 0.006
    v = 0.44 + 0.1 * rip + 0.12 * grain + 0.06 * dune
    col = np.stack([v * 1.01, v, v * 0.97], -1)
    col = np.where((shell > 0.1)[..., None], col * 1.35, col)
    save("sand", col, h, 2.5)


if __name__ == "__main__":
    grass()
    soil()
    rock()
    sand()
