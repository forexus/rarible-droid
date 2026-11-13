#!/usr/bin/env python3
"""
Rarible Royale - surfaces for the inside of buildings.

  python3 tools/royale/textures_interior.py

Writes plank_* (a board floor, 2.4 m) and plaster_* (painted wall, 2 m) into public/royale/planet/tex/,
in the same albedo / normal / ORM layout as textures_city.py. Both are tinted by vertex colour in the game.
"""
import numpy as np
from scipy import ndimage
from textures_city import noise, save_set


def plank():
    n = 512
    rng = np.random.RandomState(5)
    rows = 16                       # boards 0.15 m wide over 2.4 m
    bh = n // rows
    col = np.zeros((n, n, 3), np.float32)
    h = np.zeros((n, n), np.float32)
    grain = noise(n, 6, 3, 31, aniso=(0.08, 1.0))
    fine = noise(n, 2, 1, 32, aniso=(0.15, 1.0))
    xx = np.arange(n)
    for r in range(rows):
        y0, y1 = r * bh, (r + 1) * bh
        # two or three boards per row, joints staggered
        cuts = sorted(rng.choice(np.arange(40, n - 40), size=rng.randint(1, 3), replace=False).tolist())
        seg = np.searchsorted(cuts, xx)
        tones = 0.82 + 0.3 * rng.rand(len(cuts) + 1)
        warm = 0.9 + 0.2 * rng.rand(len(cuts) + 1)
        t = tones[seg][None, :] * (0.86 + 0.28 * grain[y0:y1] + 0.08 * fine[y0:y1])
        col[y0:y1, :, 0] = 0.60 * t * warm[seg][None, :]
        col[y0:y1, :, 1] = 0.43 * t
        col[y0:y1, :, 2] = 0.27 * t / warm[seg][None, :]
        h[y0:y1] = 0.002 * grain[y0:y1]
        h[y0:y0 + 1] -= 0.004
        for c in cuts:
            h[y0:y1, c:c + 1] -= 0.004
            col[y0:y1, c:c + 1] *= 0.55
        col[y0:y0 + 1] *= 0.55
    save_set("plank", np.clip(col, 0, 1), h, np.full((n, n), 0.62) + grain * 0.1, np.zeros((n, n)), 2.4, tint=np.ones((n, n)))


def plaster():
    n = 512
    a = noise(n, 90, 4, 41)
    b = noise(n, 5, 2, 42)
    sweep = noise(n, 30, 2, 43, aniso=(0.25, 1.0))
    v = 0.86 + 0.07 * (a - 0.5) + 0.04 * (b - 0.5) + 0.04 * (sweep - 0.5)
    h = 0.0015 * b + 0.002 * sweep
    save_set("plaster", np.stack([v, v, v * 0.99], -1), h, np.full((n, n), 0.9), np.zeros((n, n)), 2.0, tint=np.ones((n, n)))


if __name__ == "__main__":
    plank()
    plaster()
