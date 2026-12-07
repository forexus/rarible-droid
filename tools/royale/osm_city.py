#!/usr/bin/env python3
"""
Rarible Royale - turn an OpenStreetMap export into Rarible City.

  python3 tools/royale/osm_city.py path/to/map.osm [center_lat center_lon] [radius_m] [scale]

Keeps the real street plan inside a circle around the centre, scales it to fit the city spot on the
planet, and writes tools/royale/out/city_osm.json:
  roads      street pieces between junctions (polyline in local metres: x east, z south), width, class
  junctions  every node where 3+ streets meet (position + the streets' trimmed end corners)
  gates      street ends on the edge of the circle, used to connect the rest of the map
  buildings  oriented rectangles fitted to each footprint, with floors from building:levels
"""
import json, math, os, sys
import xml.etree.ElementTree as ET
import numpy as np

ROOT = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1]
CLAT = float(sys.argv[2]) if len(sys.argv) > 2 else None
CLON = float(sys.argv[3]) if len(sys.argv) > 3 else None
RADIUS = float(sys.argv[4]) if len(sys.argv) > 4 else 1000.0   # real metres kept
SCALE = float(sys.argv[5]) if len(sys.argv) > 5 else 0.62      # real -> game metres
OUTNAME = sys.argv[6] if len(sys.argv) > 6 else "city_osm.json"

WIDTH = {"trunk": 18, "primary": 15, "secondary": 12.5, "tertiary": 11, "residential": 8.5, "unclassified": 8.5, "living_street": 7.5,
         "trunk_link": 8, "primary_link": 8, "secondary_link": 8, "tertiary_link": 7.5, "pedestrian": 7}
RANK = {"trunk": 5, "primary": 4, "secondary": 3, "tertiary": 2, "residential": 1, "unclassified": 1, "living_street": 0, "pedestrian": 0}

# campuses, bases and works are laid out on service roads: OSM_SERVICE=1 keeps them (not parking aisles or driveways)
if os.environ.get("OSM_SERVICE"):
    WIDTH["service"] = 6.5
    RANK["service"] = 0

nodes, ways, bounds = {}, [], None
for ev, el in ET.iterparse(src):
    if el.tag == "bounds":
        bounds = el.attrib
    elif el.tag == "node":
        nodes[el.get("id")] = (float(el.get("lat")), float(el.get("lon")))
    elif el.tag == "way":
        t = {x.get("k"): x.get("v") for x in el.findall("tag")}
        nd = [x.get("ref") for x in el.findall("nd")]
        if ("highway" in t and t["highway"] in WIDTH) or "building" in t:
            ways.append((t, nd))
        el.clear()
if CLAT is None:
    CLAT = (float(bounds["minlat"]) + float(bounds["maxlat"])) / 2
    CLON = (float(bounds["minlon"]) + float(bounds["maxlon"])) / 2
mx = 111320 * math.cos(math.radians(CLAT))


def xz(nid):
    la, lo = nodes[nid]
    return ((lo - CLON) * mx, -(la - CLAT) * 110574)  # x east, z south (real metres)


# ---------------------------------------------------------------- streets as a graph
deg = {}
street_ways = []
for t, nd in ways:
    if "highway" not in t or t["highway"] not in WIDTH:
        continue
    if t.get("area") == "yes":
        continue
    if t["highway"] == "service" and t.get("service") in ("parking_aisle", "driveway", "drive-through", "emergency_access"):
        continue
    nd = [n for n in nd if n in nodes]
    if len(nd) < 2:
        continue
    street_ways.append((t, nd))
    for i, n in enumerate(nd):
        deg[n] = deg.get(n, 0) + (1 if i in (0, len(nd) - 1) else 2)


def inside(n, r=RADIUS):
    x, z = xz(n)
    return x * x + z * z <= r * r


pieces = []
for t, nd in street_ways:
    cls = t["highway"]
    w = WIDTH[cls]
    oneway = t.get("oneway") in ("yes", "1", "-1") or cls.endswith("_link")
    if oneway:
        w = max(6.5, w * 0.58)  # each carriageway of a dual road is drawn on its own
    cur = [nd[0]]
    for n in nd[1:]:
        cur.append(n)
        if deg.get(n, 0) >= 3 or n == nd[-1]:
            # clip to the circle (keep runs of inside nodes, plus the crossing point)
            run = []
            for a in cur:
                if inside(a):
                    run.append(a)
                elif run:
                    run.append(a)
                    break
            if len(run) >= 2:
                pieces.append(dict(cls=cls, w=w, nodes=run, oneway=oneway, name=t.get("name", "")))
            cur = [n]

# drop tiny dangling stubs
keep = []
for p in pieces:
    pts = [xz(n) for n in p["nodes"]]
    L = sum(math.dist(a, b) for a, b in zip(pts[:-1], pts[1:]))
    end_deg = [deg.get(p["nodes"][0], 0), deg.get(p["nodes"][-1], 0)]
    if L < 12 and min(end_deg) <= 1:
        continue
    keep.append(p)
pieces = keep


def prune(pieces):
    """keep one connected network and remove dead-end stubs; ends that leave the circle stay (exits)"""
    while True:
        cnt = {}
        for p in pieces:
            for n in (p["nodes"][0], p["nodes"][-1]):
                cnt[n] = cnt.get(n, 0) + 1
        keep2 = [p for p in pieces if all(cnt[n] >= 2 or not inside(n) for n in (p["nodes"][0], p["nodes"][-1]))]
        if len(keep2) == len(pieces):
            break
        pieces = keep2
    # largest connected component
    adj = {}
    for i, p in enumerate(pieces):
        for n in (p["nodes"][0], p["nodes"][-1]):
            adj.setdefault(n, []).append(i)
    seen, best = set(), []
    for i in range(len(pieces)):
        if i in seen:
            continue
        comp, stack = [], [i]
        seen.add(i)
        while stack:
            j = stack.pop()
            comp.append(j)
            for n in (pieces[j]["nodes"][0], pieces[j]["nodes"][-1]):
                for k in adj[n]:
                    if k not in seen:
                        seen.add(k)
                        stack.append(k)
        if sum(len(pieces[j]["nodes"]) for j in comp) > sum(len(pieces[j]["nodes"]) for j in best):
            best = comp
    return [pieces[j] for j in sorted(best)]


pieces = prune(pieces)

# junctions: nodes shared by 3+ kept pieces
use = {}
for i, p in enumerate(pieces):
    for end in (0, -1):
        use.setdefault(p["nodes"][end], []).append((i, end))
S = SCALE


def gpt(n):
    x, z = xz(n)
    return [round(x * S, 2), round(z * S, 2)]


roads, junctions = [], []
trim = {}
for n, inc in use.items():
    if len(inc) < 3 or not inside(n):
        continue
    wmax = max(pieces[i]["w"] for i, _ in inc)
    r = wmax / 2 + 1.5
    c = np.array(gpt(n))
    corners = []
    for i, end in inc:
        p = pieces[i]
        pts = [np.array(gpt(m)) for m in (p["nodes"] if end == 0 else p["nodes"][::-1])]
        # walk r metres along the street from the junction
        acc, k = 0.0, 1
        q = pts[0]
        while k < len(pts):
            seg = np.linalg.norm(pts[k] - pts[k - 1])
            if acc + seg >= r:
                q = pts[k - 1] + (pts[k] - pts[k - 1]) * ((r - acc) / max(seg, 1e-6))
                break
            acc += seg
            q = pts[k]
            k += 1
        d = q - c
        L = np.linalg.norm(d) or 1
        nrm = np.array([-d[1], d[0]]) / L * p["w"] / 2
        corners += [(q + nrm).tolist(), (q - nrm).tolist()]
        trim[(i, end)] = (q.tolist(), k)
    # convex hull of the corners = the junction plate
    P = np.array(corners)
    ang = np.arctan2(P[:, 1] - c[1], P[:, 0] - c[0])
    hull = P[np.argsort(ang)]
    junctions.append(dict(c=c.round(2).tolist(), poly=hull.round(2).tolist(), n=len(inc)))

for i, p in enumerate(pieces):
    pts = [gpt(n) for n in p["nodes"]]
    if (i, 0) in trim:
        q, k = trim[(i, 0)]
        pts = [q] + pts[k:]
    if (i, -1) in trim:
        q, k = trim[(i, -1)]
        pts = pts[: len(pts) - k] + [q]
    if len(pts) >= 2:
        roads.append(dict(cls=p["cls"], w=p["w"], oneway=p["oneway"], name=p["name"], pts=pts, full=[gpt(n) for n in p["nodes"]], a=p["nodes"][0], b=p["nodes"][-1],
                          exit=[int(not inside(p["nodes"][0])), int(not inside(p["nodes"][-1]))]))

# gates: every street end that leaves the circle (the planet generator keeps the ones it connects)
chosen = []
for p in pieces:
    for end in (0, -1):
        n = p["nodes"][end]
        if inside(n):
            continue
        x, z = xz(p["nodes"][-2 if end == -1 else 1])
        g = dict(p=gpt(p["nodes"][-2 if end == -1 else 1]), ang=round(math.atan2(z, x), 3), cls=p["cls"], w=p["w"], node=n,
                 rank=RANK.get(p["cls"].replace("_link", ""), 0))
        chosen.append(g)

# ---------------------------------------------------------------- buildings
def min_rect(P):
    P = np.array(P)
    if len(P) < 3:
        return None
    # convex hull (monotone chain)
    pts = sorted(map(tuple, P))
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for q in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], q) <= 0:
            lo.pop()
        lo.append(q)
    for q in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], q) <= 0:
            up.pop()
        up.append(q)
    H = np.array(lo[:-1] + up[:-1])
    best = None
    for i in range(len(H)):
        e = H[(i + 1) % len(H)] - H[i]
        a = math.atan2(e[1], e[0])
        c, s = math.cos(-a), math.sin(-a)
        R_ = np.array([[c, -s], [s, c]])
        Q = H @ R_.T
        mn, mxv = Q.min(0), Q.max(0)
        area = (mxv - mn).prod()
        if best is None or area < best[0]:
            ctr = ((mn + mxv) / 2) @ np.array([[c, s], [-s, c]])
            best = (area, ctr, mxv - mn, a)
    return best


KIND = {"apartments": "apartment", "residential": "apartment", "house": "house", "detached": "house", "commercial": "office", "office": "office",
        "retail": "shop", "hotel": "office", "school": "office", "university": "office", "hospital": "office", "government": "office",
        "mosque": "temple", "church": "church", "cathedral": "church", "industrial": "warehouse", "warehouse": "warehouse", "garages": "shop"}
buildings = []
for t, nd in ways:
    if "building" not in t:
        continue
    nd = [n for n in nd if n in nodes]
    if len(nd) < 4 or not all(inside(n, RADIUS * 0.97) for n in nd):
        continue
    r = min_rect([gpt(n) for n in nd])
    if r is None:
        continue
    area, ctr, size, ang = r
    w, d = float(size[0]), float(size[1])
    if w < 6 or d < 6:
        continue
    lv = t.get("building:levels")
    try:
        floors = int(float(lv)) if lv else None
    except ValueError:
        floors = None
    if floors is None and t.get("height"):
        try:
            floors = int(float(t["height"].split()[0]) / 3.4)
        except ValueError:
            floors = None
    if floors is None:
        floors = 2 if w * d < 300 else 4 if w * d < 1500 else 6
    kind = KIND.get(t["building"], "office" if floors >= 6 else "apartment" if floors >= 3 else "shop")
    buildings.append(dict(c=[round(float(ctr[0]), 2), round(float(ctr[1]), 2)], w=round(min(w, 64), 1), d=round(min(d, 64), 1),
                          ang=round(ang, 4), floors=max(1, min(floors, 24)), kind=kind, name=t.get("name", "")))

out = dict(source=os.path.basename(src), center=[CLAT, CLON], radius=RADIUS * S, scale=S, roads=roads, junctions=junctions, gates=chosen, buildings=buildings)
os.makedirs(os.path.join(ROOT, "out"), exist_ok=True)
json.dump(out, open(os.path.join(ROOT, "out", OUTNAME), "w"))
print(json.dumps(dict(roads=len(roads), junctions=len(junctions), gates=len(chosen), buildings=len(buildings), radius=RADIUS * S)))
