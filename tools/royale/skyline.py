#!/usr/bin/env python3
"""
Primal Royale - the skyline: elevators and ziplines on the tall buildings (run after globe3d.py; it only adds
"lifts" and "zips" to public/royale/planet/planet.json, so it can be re-run at any time).

  lift  an outside hoist on the front of every flat-roofed building of 9 floors or more: a mast up the facade
        beside the door, a platform that rides from the pavement to the roof and back
  zip   a cable from a tower's roof down to a lower roof (or to another tower): ride it one way, downhill

Everything is written as planet directions + heights above the sea, so the game needs no building frames:
  lifts  {part, foot: [dx, dy, dz], t: [tx, ty, tz] (along the facade), y0, y1, roof: [d], out: [d]}
  zips   {a: [dx, dy, dz, y], b: [dx, dy, dz, y], pa, pb}
"""
import json, math, os
import numpy as np
from scipy.spatial import cKDTree

ROOT = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.normpath(os.path.join(ROOT, "..", "..", "public", "royale", "planet"))
P = json.load(open(os.path.join(PUB, "planet.json")))
R = P["R"]
T = 0.3


def frame(d, yaw=0.0):
    d = np.asarray(d, float)
    d = d / np.linalg.norm(d)
    e = np.cross([0.0, 1.0, 0.0], d)
    e /= np.linalg.norm(e)
    s = -np.cross(d, e)
    c, sn = math.cos(yaw), math.sin(yaw)
    return d, e * c + s * sn, -e * sn + s * c   # up, local x, local z


def at(p, x, z):
    """planet direction of the point (x, z) in the building's own frame"""
    u, ex, ez = frame(p["d"], p.get("yaw", 0.0))
    w = u * R + ex * x + ez * z
    return w / np.linalg.norm(w)


def rnd(v, n=6):
    return [round(float(x), n) for x in v]


parts = P["parts"]
flat = [i for i, p in enumerate(parts) if p.get("floors") and "w" in p and not p.get("gable") and not p.get("kit") and int(p.get("rot") or 0) == 0
        and p["kind"] not in ("bunker", "bridge", "quay", "gas", "ubld", "lighthouse", "observatory", "church")]
C = np.array([np.array(parts[i]["d"]) * R for i in flat])
tree = cKDTree(C)

# ------------------------------------------------------------------------------------------------ lifts
lifts = []
for i in flat:
    p = parts[i]
    if p["floors"] < 9 or p["w"] < 15:
        continue
    w, d = p["w"], p["dd"]
    dx = (p.get("dr") or [0])[0]
    x = w / 2 - 2.4 if dx < w / 2 - 5.2 else -(w / 2 - 2.4)     # the far side from the door
    u, ex, ez = frame(p["d"], p.get("yaw", 0.0))
    lifts.append(dict(part=i, foot=rnd(at(p, x, -d / 2 - 1.15)), t=rnd(ex, 4), y0=round(p["base"] + 0.05, 2), y1=round(p["top"] + 0.1, 2),
                      roof=rnd(at(p, x, -d / 2 + T + 1.3)), out=rnd(at(p, x, -d / 2 - 2.9))))

# ------------------------------------------------------------------------------------------------ zips
def roof_edge(p, toward, inset=1.3):
    """point on p's roof, inside the parapet, on the side facing the planet direction `toward`"""
    u, ex, ez = frame(p["d"], p.get("yaw", 0.0))
    v = np.asarray(toward) * R - u * R
    lx, lz = float(v @ ex), float(v @ ez)
    hw, hd = p["w"] / 2 - T - inset, p["dd"] / 2 - T - inset
    k = min(hw / max(abs(lx), 1e-6), hd / max(abs(lz), 1e-6))
    return at(p, lx * k, lz * k)


def inside(p, wpt, margin):
    u, ex, ez = frame(p["d"], p.get("yaw", 0.0))
    v = wpt - u * R
    return abs(float(v @ ex)) < p["w"] / 2 + margin and abs(float(v @ ez)) < p["dd"] / 2 + margin


def clear(a, ya, b, yb, skip):
    A, B = np.asarray(a) * (R + ya), np.asarray(b) * (R + yb)
    n = max(2, int(np.linalg.norm(B - A) / 3.0))
    for k in range(n + 1):
        w = A + (B - A) * (k / n)
        h = np.linalg.norm(w) - R
        ground = w / np.linalg.norm(w) * R
        for j in tree.query_ball_point(ground, 46.0):
            pi = flat[j]
            if pi in skip:
                continue
            q = parts[pi]
            if q["top"] + 2.2 > h and inside(q, ground, 1.6):
                return False
    return True


zips = []
used = {}
towers = sorted([i for i in flat if parts[i]["floors"] >= 10], key=lambda i: -parts[i]["top"])
for i in towers:
    p = parts[i]
    cand = []
    for j in tree.query_ball_point(np.array(p["d"]) * R, 190.0):
        pj = flat[j]
        q = parts[pj]
        if pj == i or q["floors"] < 2 or used.get(pj, 0) >= 2:
            continue
        dist = float(np.linalg.norm(np.array(p["d"]) * R - np.array(q["d"]) * R))
        drop = p["top"] - q["top"]
        if dist < 45 or drop < 7 or not (0.07 < drop / dist < 0.75):
            continue
        cand.append((abs(dist - 110) - (25 if q["floors"] >= 10 else 0), pj))
    got = 0
    for _, pj in sorted(cand):
        q = parts[pj]
        a, b = roof_edge(p, q["d"]), roof_edge(q, p["d"])
        ya, yb = p["top"] + 2.3, q["top"] + 2.0
        if not clear(a, ya, b, yb, {i, pj}):
            continue
        zips.append(dict(a=rnd(a) + [round(ya, 2)], b=rnd(b) + [round(yb, 2)], pa=i, pb=pj))
        used[pj] = used.get(pj, 0) + 1
        got += 1
        if got >= 2:
            break

P["lifts"], P["zips"] = lifts, zips
with open(os.path.join(PUB, "planet.json"), "w") as f:
    json.dump(P, f, separators=(",", ":"))
by = {}
for L in lifts:
    by[parts[L["part"]]["poi"]] = by.get(parts[L["part"]]["poi"], 0) + 1
print(f"{len(lifts)} lifts {by}")
print(f"{len(zips)} ziplines from {len({z['pa'] for z in zips})} towers")
