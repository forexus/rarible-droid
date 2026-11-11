"""
Rarible Royale - a city's street surface as real geometry (used by globe3d.py, meshed by blender_city.py).

Everything is in the city's flat tangent plane: x east, z south, metres.
  asphalt    union of every carriageway, inner corners filleted, so junctions are seamless
  medians    the narrow strips between the two carriageways of a dual road (raised, grass, trees)
  sidewalks  a 3 m paved band around all of it, raised behind a curb
  blocks     what is left inside the city circle: where buildings go
  markings   centre lines, lane dashes, edge lines, zebra crossings and stop lines (clipped to asphalt,
             kept out of junction boxes)
  props      street lamps, traffic lights and street trees
"""
import math
import numpy as np
from shapely.geometry import LineString, Point, Polygon, MultiPolygon, GeometryCollection, box as sbox
from shapely.ops import unary_union, substring
from shapely import affinity
from shapely.prepared import prep

SIDEWALK = 3.0


def polys(g):
    if g is None or g.is_empty:
        return []
    if isinstance(g, Polygon):
        return [g]
    if isinstance(g, (MultiPolygon, GeometryCollection)):
        out = []
        for x in g.geoms:
            out += polys(x)
        return out
    return []


def to_json(g, nd=2):
    return [dict(ext=[[round(x, nd), round(z, nd)] for x, z in p.exterior.coords[:-1]],
                 holes=[[[round(x, nd), round(z, nd)] for x, z in h.coords[:-1]] for h in p.interiors]) for p in polys(g)]


def rect(cx, cz, w, d, yaw):
    """oriented rectangle: local x (width w) along (cos yaw, sin yaw), local z (depth d) along (-sin yaw, cos yaw)"""
    return affinity.rotate(sbox(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2), yaw, origin=(cx, cz), use_radians=True)


class Streets:
    def __init__(self, roads, gates, radius, rng, avoid=(), cut_area=9000.0, rural=False, extra=(), urban=None, country=()):
        """rural=True: an open chart of country roads (no city circle, ring road or block subdivision).
        extra: polygons added to the carriageway (driveways, turning circles). urban(p): is this point in a town?
        country: (points, width) country roads that reach into a city's chart"""
        self.rng = rng
        self.R = radius
        self.rural = rural
        self.extra = list(extra)
        self.urban = urban or (lambda p: True)
        self.lines = []
        for rd in roads:
            L = LineString(rd.get("full") or rd["pts"])
            if L.length >= 0.5:
                self.lines.append((L, rd))
        for pts, w in country:
            L = LineString(pts)
            if L.length >= 0.5:
                self.lines.append((L, dict(w=w, oneway=False, cls="country")))
        self.new_streets = []
        if not rural:
            # a street that runs out past the ring road must lead to a country road; otherwise it stops at the ring
            inner = Point(0, 0).buffer(radius - 9, quad_segs=48)
            cl = unary_union([L for L, rd in self.lines if rd.get("cls") == "country"]) if country else None
            kept = []
            for L, rd in self.lines:
                if rd.get("cls") != "country":
                    out = L.difference(inner)
                    if not out.is_empty and (cl is None or out.distance(cl) > 14):
                        Lc = L.intersection(inner)
                        parts = [q for q in getattr(Lc, "geoms", [Lc]) if q.geom_type == "LineString" and q.length > 1]
                        kept += [(q, rd) for q in parts]
                        continue
                kept.append((L, rd))
            self.lines = kept
            for g in gates:
                if g.get("used"):
                    x, z = g["p"]
                    self.lines.append((LineString([(x * 0.9, z * 0.9), (x, z)]), dict(w=11.0, oneway=False, cls="gate")))
            # a ring boulevard just inside the city edge: every new street can end on it
            self.ring_r = radius - 14
            ring = Point(0, 0).buffer(self.ring_r, quad_segs=48).exterior
            self.lines.append((LineString(ring.coords), dict(w=10.0, oneway=False, cls="ring")))
            self._subdivide(list(avoid), cut_area)
        self._surfaces(radius)
        self._junctions()

    def _pave_of(self, lines):
        bufs = [L.buffer(rd["w"] / 2, cap_style="round" if rd.get("cls") != "gate" else "flat", join_style="round", quad_segs=8) for L, rd in lines]
        return unary_union(bufs)

    def _subdivide(self, avoid, cut_area):
        """split big blocks with new two-way residential streets that run from street to street,
        placed where they cut the fewest real buildings"""
        disc = Point(0, 0).buffer(self.ring_r, quad_segs=48)
        pave = self._pave_of(self.lines)
        av = unary_union([a.buffer(1.0) for a in avoid]) if avoid else Polygon()
        queue = [p for p in polys(disc.difference(pave.buffer(SIDEWALK + 2.0)))]
        W = 8.5
        tries = 0
        while queue and tries < 400:
            tries += 1
            blk = queue.pop()
            if blk.area < cut_area:
                continue
            mrr = list(blk.minimum_rotated_rectangle.exterior.coords)
            e0, e1 = np.array(mrr[1]) - np.array(mrr[0]), np.array(mrr[2]) - np.array(mrr[1])
            longv = e0 if np.linalg.norm(e0) >= np.linalg.norm(e1) else e1
            Llong = np.linalg.norm(longv)
            u = longv / Llong
            v = np.array([-u[1], u[0]])
            c = np.array(blk.centroid.coords[0])
            best = None
            for t in np.linspace(-0.28, 0.28, 9):
                for ang in (-0.18, 0.0, 0.18):
                    dv = v * math.cos(ang) + u * math.sin(ang)
                    p0 = c + u * t * Llong
                    big = LineString([p0 - dv * 2000, p0 + dv * 2000]).intersection(blk)
                    segs = [g for g in getattr(big, "geoms", [big]) if g.geom_type == "LineString" and g.length > 1]
                    if not segs:
                        continue
                    seg = min(segs, key=lambda g: g.distance(Point(*p0)))
                    a_, b_ = np.array(seg.coords[0]), np.array(seg.coords[-1])
                    dd = (b_ - a_) / (np.linalg.norm(b_ - a_) or 1)
                    line = LineString([a_ - dd * (SIDEWALK + 6), b_ + dd * (SIDEWALK + 6)])
                    # both ends must land on asphalt (a street or the ring), never in open ground
                    if not (pave.contains(Point(*line.coords[0])) and pave.contains(Point(*line.coords[-1]))):
                        continue
                    pieces = polys(blk.difference(line.buffer(W / 2 + SIDEWALK + 2.0)))
                    if len(pieces) < 2 or min(p.area for p in pieces) < 2200:
                        continue
                    hit = line.buffer(W / 2 + 2.5).intersection(av).area
                    score = hit + abs(t) * 400 + abs(ang) * 300
                    if best is None or score < best[0]:
                        best = (score, line, pieces)
            if best is None:
                continue
            _, line, pieces = best
            self.lines.append((line, dict(w=W, oneway=False, cls="residential", new=1)))
            pave = pave.union(line.buffer(W / 2))
            queue += pieces
        self.new_streets = [L for L, rd in self.lines if rd.get("new")]

    def _surfaces(self, radius):
        raw = self._pave_of(self.lines)
        if self.extra:
            raw = unary_union([raw] + self.extra)
        # the city ends 50 m outside its circle; the country charts carry the roads on from there
        disc = None if self.rural else Point(0, 0).buffer(radius + 50.15, quad_segs=64)
        self.asphalt = raw.buffer(2.2, join_style="round", quad_segs=6).buffer(-2.2, join_style="round", quad_segs=6)
        if disc is not None:
            self.asphalt = self.asphalt.intersection(disc)
        closed = raw.buffer(3.4, quad_segs=6).buffer(-3.4, quad_segs=6)
        med = []
        for p in polys(closed.difference(self.asphalt.buffer(0.02))):
            if p.area > 50 and p.area / max(p.length / 2, 1) < 6.5:
                med.append(p)
        self.medians = unary_union(med).buffer(-0.05) if med else Polygon()
        if disc is not None:
            self.medians = self.medians.intersection(disc)
        self.pave = unary_union([self.asphalt, self.medians])
        self.sidewalks = self.pave.buffer(SIDEWALK, quad_segs=6).difference(self.pave)
        if disc is not None:
            self.sidewalks = self.sidewalks.intersection(disc)
        self.blocks = Polygon() if self.rural else Point(0, 0).buffer(self.ring_r, quad_segs=64).difference(self.pave.buffer(SIDEWALK + 0.1, quad_segs=4))
        self.blocks_p = prep(self.blocks)
        self.pave_p = prep(self.pave.buffer(SIDEWALK + 0.6))
        self.side_p = prep(self.sidewalks.buffer(-0.3))

    # -------------------------------------------------------------------------------------------
    def _junctions(self):
        """junctions = where lines cross or meet (ends of 3+ streets, T-junctions, crossings)"""
        pts = []
        n = len(self.lines)
        for i in range(n):
            Li = self.lines[i][0]
            for k in range(i + 1, n):
                Lk = self.lines[k][0]
                if not Li.envelope.buffer(12).intersects(Lk.envelope):
                    continue
                x = Li.intersection(Lk)
                for g in getattr(x, "geoms", [x]):
                    if g.geom_type == "Point":
                        pts.append(np.array(g.coords[0]))
                # a street ending just short of another counts too (T-junction)
                for e in (Point(Li.coords[0]), Point(Li.coords[-1])):
                    if Lk.distance(e) < self.lines[k][1]["w"] / 2 + 6 and x.is_empty:
                        pts.append(np.array(Lk.interpolate(Lk.project(e)).coords[0]))
                for e in (Point(Lk.coords[0]), Point(Lk.coords[-1])):
                    if Li.distance(e) < self.lines[i][1]["w"] / 2 + 6 and x.is_empty:
                        pts.append(np.array(Li.interpolate(Li.project(e)).coords[0]))
        # merge nearby points
        self.junctions = []
        used = [False] * len(pts)
        for a in range(len(pts)):
            if used[a]:
                continue
            grp = [b for b in range(len(pts)) if not used[b] and np.linalg.norm(pts[b] - pts[a]) < 14]
            for b in grp:
                used[b] = True
            c = np.mean([pts[b] for b in grp], axis=0)
            spread = max(float(np.linalg.norm(pts[b] - c)) for b in grp)
            near = [(L, rd) for L, rd in self.lines if L.distance(Point(*c)) < 8]
            if len(near) < 2 and not any(L.coords[0] != L.coords[-1] and min(Point(L.coords[0]).distance(Point(*c)), Point(L.coords[-1]).distance(Point(*c))) > 3 for L, _ in near):
                pass
            wmax = max([rd["w"] for _, rd in near] or [8])
            self.junctions.append(dict(c=c, r=spread + wmax * 0.5 + 2.0, wmax=wmax, near=near))
        self.zones = unary_union([Point(*j["c"]).buffer(j["r"], quad_segs=8) for j in self.junctions]) if self.junctions else Polygon()

    # -------------------------------------------------------------------------------------------
    def markings(self):
        white, yellow, zebra = [], [], []
        clipz = self.asphalt.buffer(-0.35).difference(self.zones.buffer(1.0))

        def dashes(L, dash, gap, w):
            out = []
            s = 1.0
            while s < L.length - 1:
                seg = substring(L, s, min(L.length, s + dash))
                if seg.length > 0.3:
                    out.append(seg.buffer(w / 2, cap_style="flat"))
                s += dash + gap
            return out

        def solid(L, w):
            return [L.buffer(w / 2, cap_style="flat")] if L.length > 0.5 else []

        for L, rd in self.lines:
            w = rd["w"]
            if w < 6.5 or rd.get("cls") == "gate":
                continue
            Ls = L.simplify(0.3)
            if Ls.length < 2:
                continue
            if rd.get("oneway"):
                if w >= 10.5:
                    for o in (-w / 6, w / 6):
                        white += dashes(Ls.offset_curve(o, quad_segs=4), 3.0, 6.0, 0.14)
                else:
                    white += dashes(Ls, 3.0, 6.0, 0.14)
                for o in (-(w / 2 - 0.5), w / 2 - 0.5):
                    white += solid(Ls.offset_curve(o, quad_segs=4), 0.13)
            else:
                if w >= 10.5:
                    for o in (-0.13, 0.13):
                        yellow += solid(Ls.offset_curve(o, quad_segs=4), 0.11)
                    for o in (-(w / 2 - 0.5), w / 2 - 0.5):
                        white += solid(Ls.offset_curve(o, quad_segs=4), 0.13)
                else:
                    white += dashes(Ls, 3.0, 5.0, 0.12)
        # zebra crossings + stop lines on every street leaving a junction
        self.crossings = []
        for j in self.junctions:
            c = Point(*j["c"])
            for L, rd in j["near"]:
                w = rd["w"]
                if w < 6.5 or rd.get("cls") == "gate":
                    continue
                s0 = L.project(c)
                for dirn in (1, -1):
                    sc = s0 + dirn * (j["r"] + 1.9)
                    if sc < 3 or sc > L.length - 3:
                        continue
                    a = np.array(L.interpolate(sc).coords[0])
                    b = np.array(L.interpolate(sc + dirn * 1.0).coords[0])
                    t = (b - a) / (np.linalg.norm(b - a) or 1)  # pointing away from the junction
                    if self.zones.contains(Point(*(a + t * 3.5))):
                        continue  # too close to the next junction
                    if any(np.hypot(*(cr["p"] - a)) < 9.0 for cr in self.crossings):
                        continue  # another crossing is already here
                    nrm = np.array([-t[1], t[0]])
                    half = w / 2 - 0.4
                    k = -half + 0.3
                    town = self.urban(a)
                    if not town:
                        # out in the country: a stop line at the junction, no crossing
                        if rd.get("cls") == "side" or w < j["wmax"]:
                            s = a - t * 1.2
                            right = np.array([t[1], -t[0]])
                            white.append(LineString([s, s + right * half]).buffer(0.22, cap_style="flat"))
                        continue
                    while k < half - 0.2:
                        q = a + nrm * (k + 0.25)
                        zebra.append(Polygon([q - nrm * 0.25 - t * 1.5, q + nrm * 0.25 - t * 1.5, q + nrm * 0.25 + t * 1.5, q - nrm * 0.25 + t * 1.5]))
                        k += 1.05
                    s = a + t * 2.4
                    right = np.array([t[1], -t[0]])  # right-hand side of a car heading into the junction (-t)
                    if not rd.get("oneway"):
                        pa, pb = s, s + right * half
                    else:
                        pa, pb = s - nrm * half, s + nrm * half
                    white.append(LineString([pa, pb]).buffer(0.22, cap_style="flat"))
                    self.crossings.append(dict(p=a, t=t, w=w, right=right, junction=j))
        cw = self.asphalt.buffer(-0.2)
        return (unary_union(white).intersection(clipz), unary_union(yellow).intersection(clipz), unary_union(zebra).intersection(cw))

    # -------------------------------------------------------------------------------------------
    def props(self, building_rects):
        """street lamps along both sides, traffic lights at big junctions, trees on sidewalks and medians"""
        blds = prep(unary_union([r.buffer(1.4) for r in building_rects])) if building_rects else None
        zones = prep(self.zones.buffer(2.0))
        lamps, lights, trees = [], [], []
        taken = []

        def free(p, r):
            for q, rq in taken:
                if (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 < (r + rq) ** 2:
                    return False
            return True

        # traffic lights first (they own the corners)
        for cr in getattr(self, "crossings", []):
            if cr["junction"]["wmax"] < 10.5 or self.rng.random() < 0.15:
                continue
            side = cr["right"]
            pos = cr["p"] + cr["t"] * 3.2 + side * (cr["w"] / 2 + 0.75)
            if not self.side_p.contains(Point(*pos)) or (blds and blds.contains(Point(*pos))) or not free(pos, 3):
                continue
            yaw = math.atan2(-side[1], -side[0])  # arm reaches over the road
            lights.append([round(float(pos[0]), 2), round(float(pos[1]), 2), round(yaw, 3), round(min(cr["w"] / 2 + 0.5, 6.5), 2)])
            taken.append((pos, 3.0))
        for L, rd in self.lines:
            w = rd["w"]
            if L.length < 14:
                continue
            Ls = L.simplify(0.5)
            for sgn in (-1, 1):
                off = Ls.offset_curve(sgn * (w / 2 + 0.85), quad_segs=4)
                if off.is_empty or off.geom_type != "LineString":
                    continue
                s = 8.0 + self.rng.random() * 6
                while s < off.length - 6:
                    p = np.array(off.interpolate(s).coords[0])
                    pn = np.array(off.interpolate(min(off.length, s + 1)).coords[0])
                    pc = np.array(Ls.interpolate(Ls.project(Point(*p))).coords[0])
                    to_road = pc - p
                    ok = self.side_p.contains(Point(*p)) and not zones.contains(Point(*p)) and not (blds and blds.contains(Point(*p))) and self.urban(p)
                    if ok and free(p, 9.0):
                        lamps.append([round(float(p[0]), 2), round(float(p[1]), 2), round(math.atan2(to_road[1], to_road[0]), 3)])
                        taken.append((p, 9.0))
                    # a street tree halfway to the next lamp, a little further from the curb
                    tp = p + (pn - p) / (np.linalg.norm(pn - p) or 1) * 12.5 - to_road / (np.linalg.norm(to_road) or 1) * 1.2
                    if self.urban(tp) and self.side_p.contains(Point(*tp)) and not zones.contains(Point(*tp)) and not (blds and blds.contains(Point(*tp))) and free(tp, 3.5):
                        trees.append([round(float(tp[0]), 2), round(float(tp[1]), 2)])
                        taken.append((tp, 3.5))
                    s += 25.0
        # median trees
        for m in polys(self.medians):
            inner = m.buffer(-0.9)
            if inner.is_empty:
                continue
            minx, minz, maxx, maxz = inner.bounds
            ip = prep(inner)
            for x in np.arange(minx, maxx, 7.5):
                for z in np.arange(minz, maxz, 7.5):
                    p = np.array([x + self.rng.uniform(-1.5, 1.5), z + self.rng.uniform(-1.5, 1.5)])
                    if ip.contains(Point(*p)) and not zones.contains(Point(*p)) and free(p, 3.2):
                        trees.append([round(float(p[0]), 2), round(float(p[1]), 2)])
                        taken.append((p, 3.2))
        return lamps, lights, trees
