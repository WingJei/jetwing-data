"""Builds a road map pack: the roads of one country or area, for matching trip routes on the phone.

Owner, 15 Dec 2026: routes follow the roads anywhere in the world, worked out on the phone. Singapore
(with the Johor Bahru side) ships inside the app (assets/roads/sg.jwrp); Singapore users also get
Malaysia, everyone else their own country, downloaded once after setup; Premium can add more.
The packs are built every month by .github/workflows/road-packs.yml from Geofabrik's OpenStreetMap
extracts. Map data (c) OpenStreetMap contributors, ODbL.

    pip install osmium numpy
    python scripts/roads/build_pack.py <extract.osm.pbf | .osm.gz> <out.jwrp>

A pack is cut into tiles of 0.25 x 0.25 degrees (about 27 km), so the phone reads only the tiles a
trip passes through, however big the country. File layout (little-endian), read by
src/logic/roadPack.ts:

    header  b'JWRP', u32 version, u32 tile count, u32 built (YYYYMMDD)
    index   per tile: i16 row, i16 col, u32 offset, u32 length     (row = floor(lat / 0.25))
    tiles   at their offsets:
        u32 own, u32 ext, u32 edges, u32 bends
        u16 ownLat[own], u16 ownLng[own]      junctions inside the tile, in steps of 0.25/65536
                                              degrees (about 0.4 m) from the tile's corner
        i32 extLat[ext], i32 extLng[ext]      junctions outside it that its roads lead to, as
                                              whole steps from 0,0
        u32 from[edges]                       a junction inside the tile
        u32 to[edges]                         own junctions first, then ext ones
        u16 bendCount[edges]
        u8  flags[edges]                      1 one way (from -> to only), 2 cars, 4 bicycles
        i16 bendLat[bends], i16 bendLng[bends]   each bend as steps from the point before it
                                                 (the edge's first bend: from its `from` junction)
A road piece belongs to the tile its `from` junction is in. Pieces are never longer than about
10 km, so reading a trip's tiles plus the ring around them finds every road the trip could use.
"""

from array import array
import math
import struct
import sys
from datetime import date

import numpy as np
import osmium

VERSION = 1
TILE_DEG = 0.25
STEPS = 65536  # per tile side
STEP_DEG = TILE_DEG / STEPS
MAX_EDGE_M = 10_000
MAX_JUMP = 32000  # i16 range for a bend step
SIMPLIFY_M = 2.0

CAR_ROADS = {
    'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
    'living_street', 'service', 'road', 'motorway_link', 'trunk_link', 'primary_link',
    'secondary_link', 'tertiary_link',
}
NO_BIKES = {'motorway', 'motorway_link'}
BIKE_ONLY = {'cycleway'}
# Service roads that only matter to the building they serve. Car-park aisles and driveways are
# kept: drives start and end there.
SKIP_SERVICE = {'emergency_access'}


def flags_for(tags):
    hw = tags.get('highway')
    if hw is None or tags.get('area') == 'yes':
        return None
    if hw == 'service' and tags.get('service') in SKIP_SERVICE:
        return None
    access = tags.get('access')
    car = hw in CAR_ROADS and tags.get('motor_vehicle') != 'no' and access not in ('no', 'private') or (
        hw in CAR_ROADS and access == 'private' and hw != 'service')
    bike = (hw in CAR_ROADS and hw not in NO_BIKES) or hw in BIKE_ONLY or (
        hw == 'path' and tags.get('bicycle') in ('yes', 'designated'))
    if tags.get('bicycle') == 'no':
        bike = False
    if not car and not bike:
        return None
    oneway = tags.get('oneway')
    one, reverse = 0, False
    if oneway in ('yes', 'true', '1') or (oneway is None and (
            hw in ('motorway', 'motorway_link') or tags.get('junction') in ('roundabout', 'circular'))):
        one = 1
    elif oneway == '-1':
        one, reverse = 1, True
    return one | (2 if car else 0) | (4 if bike else 0), reverse


def q(deg):
    return int(round(deg / STEP_DEG))


def metres(a, b):
    """Distance between two (qlat, qlng) points."""
    lat = math.radians(a[0] * STEP_DEG)
    dy = (b[0] - a[0]) * STEP_DEG * 110_574
    dx = (b[1] - a[1]) * STEP_DEG * 111_320 * math.cos(lat)
    return math.hypot(dx, dy)


def off_line(p, a, b):
    lat = math.cos(math.radians(a[0] * STEP_DEG))
    k = STEP_DEG * 111_000
    bx, by = (b[1] - a[1]) * k * lat, (b[0] - a[0]) * k
    px, py = (p[1] - a[1]) * k * lat, (p[0] - a[0]) * k
    L = bx * bx + by * by
    t = 0 if L == 0 else max(0, min(1, (px * bx + py * by) / L))
    return math.hypot(px - t * bx, py - t * by)


def simplify(pts):
    if len(pts) <= 2:
        return list(range(len(pts)))
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        best, at = 0.0, -1
        for k in range(i + 1, j):
            d = off_line(pts[k], pts[i], pts[j])
            if d > best:
                best, at = d, k
        if best > SIMPLIFY_M:
            keep[at] = True
            stack.append((i, at))
            stack.append((at, j))
    return [i for i, k in enumerate(keep) if k]


class Roads(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        # (node ids, qlats, qlngs, flags) in compact arrays: a big country has tens of millions of
        # road points, too many for Python lists on the build machine.
        self.ways = []
        # Every road point's node id, the ends of each way twice: a point listed twice or more is
        # a junction (two roads meet, or a road ends there).
        self.refs = array('q')
        self.junctions = None

    def way(self, w):
        tags = {t.k: t.v for t in w.tags}
        f = flags_for(tags)
        if not f:
            return
        ids, lats, lngs = array('q'), array('i'), array('i')
        for n in w.nodes:
            if not n.location.valid():
                continue
            ids.append(n.ref)
            lats.append(q(n.location.lat))
            lngs.append(q(n.location.lon))
        if len(ids) < 2:
            return
        if f[1]:
            ids.reverse()
            lats.reverse()
            lngs.reverse()
        self.refs.extend(ids)
        self.refs.append(ids[0])
        self.refs.append(ids[-1])
        self.ways.append((ids, lats, lngs, f[0]))

    def find_junctions(self):
        refs = np.frombuffer(self.refs, dtype=np.int64).copy()
        self.refs = None
        refs.sort()
        self.junctions = np.unique(refs[1:][refs[1:] == refs[:-1]])

    def at_junction(self, ids):
        """For each point of a way, whether it is a junction."""
        a = np.frombuffer(ids, dtype=np.int64)
        j = self.junctions
        i = np.minimum(np.searchsorted(j, a), len(j) - 1)
        return j[i] == a


def pieces(roads):
    """Road pieces between junctions: (from point, to point, bends, flags), at most MAX_EDGE_M long."""
    seen = set()
    roads.find_junctions()
    roads.ways.reverse()
    while roads.ways:
        # Each way is let go once cut into pieces, so memory goes down as the pieces pile up.
        ids, lats, lngs, flags = roads.ways.pop()
        start = 0
        cuts = [k for k in np.flatnonzero(roads.at_junction(ids)).tolist() if k > 0]
        if not cuts or cuts[-1] != len(ids) - 1:
            cuts.append(len(ids) - 1)
        for k in cuts:
            seg_ids, seg = ids[start:k + 1], list(zip(lats[start:k + 1], lngs[start:k + 1]))
            start = k
            if seg[0] == seg[-1] and len(seg) <= 2:
                continue
            key = hash((seg_ids[0], seg_ids[-1], tuple(seg_ids[1:4])))
            if key in seen:
                continue
            seen.add(key)
            seg = [seg[i] for i in simplify(seg)]
            # Split long pieces at a bend (or a made-up point) every MAX_EDGE_M.
            out = [seg[0]]
            walked = 0.0
            for p in seg[1:]:
                d = metres(out[-1], p)
                while walked + d > MAX_EDGE_M:
                    t = (MAX_EDGE_M - walked) / d
                    mid = (round(out[-1][0] + (p[0] - out[-1][0]) * t), round(out[-1][1] + (p[1] - out[-1][1]) * t))
                    out.append(mid)
                    yield out[0], mid, out[1:-1], flags
                    out = [mid]
                    walked = 0.0
                    d = metres(mid, p)
                out.append(p)
                walked += d
            yield out[0], out[-1], out[1:-1], flags


def tile_of(p):
    return (p[0] // STEPS, p[1] // STEPS)


def main(src, out):
    roads = Roads()
    roads.apply_file(src, locations=True, idx='flex_mem')
    print(f'{len(roads.ways)} road ways')
    tiles = {}
    for a, b, bends, flags in pieces(roads):
        # Keep every bend step within an i16: add points on long straight stretches.
        steps = []
        prev = a
        for p in bends + [b]:
            n = max(1, math.ceil(max(abs(p[0] - prev[0]), abs(p[1] - prev[1])) / MAX_JUMP))
            for i in range(1, n + 1):
                steps.append((prev[0] + (p[0] - prev[0]) * i // n, prev[1] + (p[1] - prev[1]) * i // n))
            prev = p
        bends = steps[:-1]
        tiles.setdefault(tile_of(a), []).append((a, b, bends, flags))
    roads = None

    body = bytearray()
    index = []
    edges_total = 0
    for (row, col), edges in sorted(tiles.items()):
        own, ext = {}, {}
        for a, b, _, _ in edges:
            own.setdefault(a, len(own))
        for a, b, _, _ in edges:
            if tile_of(b) == (row, col):
                own.setdefault(b, len(own))
            elif b not in own:
                ext.setdefault(b, len(ext))
        n_own = len(own)
        own_pts = sorted(own, key=own.get)
        ext_pts = sorted(ext, key=ext.get)
        bends_all = []
        frm, to, cnt, fl = [], [], [], []
        for a, b, bends, flags in edges:
            frm.append(own[a])
            to.append(own[b] if b in own else n_own + ext[b])
            cnt.append(len(bends))
            fl.append(flags)
            prev = a
            for p in bends:
                bends_all.append((p[0] - prev[0], p[1] - prev[1]))
                prev = p
        t = bytearray()
        t += struct.pack('<IIII', n_own, len(ext_pts), len(edges), len(bends_all))
        t += struct.pack(f'<{n_own}H', *[p[0] - row * STEPS for p in own_pts])
        t += struct.pack(f'<{n_own}H', *[p[1] - col * STEPS for p in own_pts])
        t += struct.pack(f'<{len(ext_pts)}i', *[p[0] for p in ext_pts])
        t += struct.pack(f'<{len(ext_pts)}i', *[p[1] for p in ext_pts])
        t += struct.pack(f'<{len(edges)}I', *frm)
        t += struct.pack(f'<{len(edges)}I', *to)
        t += struct.pack(f'<{len(edges)}H', *cnt)
        t += struct.pack(f'<{len(edges)}B', *fl)
        t += struct.pack(f'<{len(bends_all)}h', *[d[0] for d in bends_all])
        t += struct.pack(f'<{len(bends_all)}h', *[d[1] for d in bends_all])
        index.append((row, col, len(body), len(t)))
        body += t
        edges_total += len(edges)

    head = 16 + 12 * len(index)
    built = int(date.today().strftime('%Y%m%d'))
    with open(out, 'wb') as f:
        f.write(b'JWRP')
        f.write(struct.pack('<III', VERSION, len(index), built))
        for row, col, off, length in index:
            f.write(struct.pack('<hhII', row, col, head + off, length))
        f.write(body)
    print(f'{len(index)} tiles, {edges_total} road pieces, {(head + len(body)) / 1e6:.1f} MB -> {out}')
    rows = [t[0] for t in index] or [0]
    cols = [t[1] for t in index] or [0]
    return {
        'bytes': head + len(body),
        'built': built,
        # south, west, north, east
        'bbox': [min(rows) * TILE_DEG, min(cols) * TILE_DEG, (max(rows) + 1) * TILE_DEG, (max(cols) + 1) * TILE_DEG],
    }


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
