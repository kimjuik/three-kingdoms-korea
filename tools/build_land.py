"""Build the land outline of the strategic map from Natural Earth 10m land (public domain).

The game used to draw its coastline by hand; this replaces it with the real one.
Natural Earth: https://www.naturalearthdata.com/ (public domain), ne_10m_land.geojson.

Usage:
    python3 -I tools/build_land.py <ne_10m_land.geojson> <out.js> [--tol 0.12] [--min-extent 0.6]

Writes a JavaScript module with:
    LAND_PATH  outline for drawing, in map units (relative moves in tenths of a unit)
    LAND       simplified polygons in lon/lat for point-in-land tests, with a bounding box each
Dokdo is too small to appear at this scale, so the game's enlarged ring for it is added by hand.
"""
import argparse
import json
import math
import os
import sys

# Same projection as src/data/cities.js
LON_MIN, LON_MAX = 115.5, 137.3
LAT_MIN, LAT_MAX = 31.4, 45.0
UNIT_LON, UNIT_LAT = 62.5, 1000 / 12.2
MAP_W = (LON_MAX - LON_MIN) * UNIT_LON
MAP_H = (LAT_MAX - LAT_MIN) * UNIT_LAT
# Keep land a little beyond the map frame: the camera may show up to MARGIN (50) outside it
PAD = 60.0

# The game draws Dokdo larger than life so that it can be seen (same ring as before)
DOKDO = [[131.84, 37.26], [131.86, 37.28], [131.89, 37.27], [131.90, 37.23], [131.87, 37.21], [131.85, 37.23], [131.84, 37.26]]
ULLEUNG_LON, ULLEUNG_LAT = 130.87, 37.50


def project(pt):
    return ((pt[0] - LON_MIN) * UNIT_LON, (LAT_MAX - pt[1]) * UNIT_LAT)


def unproject(p):
    return [p[0] / UNIT_LON + LON_MIN, LAT_MAX - p[1] / UNIT_LAT]


def clip_rect(ring, x0, y0, x1, y1):
    """Sutherland-Hodgman clip of a ring (map units) to an axis-aligned rectangle."""
    edges = (
        (lambda p: p[0] >= x0, lambda a, b: (x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0]))),
        (lambda p: p[0] <= x1, lambda a, b: (x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0]))),
        (lambda p: p[1] >= y0, lambda a, b: (a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0)),
        (lambda p: p[1] <= y1, lambda a, b: (a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1)),
    )
    out = ring
    for inside, cross in edges:
        src, out = out, []
        if not src:
            break
        prev = src[-1]
        for cur in src:
            if inside(cur):
                if not inside(prev):
                    out.append(cross(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(cross(prev, cur))
            prev = cur
    return out


def area(ring):
    s = 0.0
    for i in range(len(ring)):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % len(ring)]
        s += x1 * y2 - x2 * y1
    return abs(s) / 2


def bbox(ring):
    xs = [p[0] for p in ring]
    ys = [p[1] for p in ring]
    return min(xs), min(ys), max(xs), max(ys)


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    if l2 == 0:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def simplify(pts, tol):
    """Douglas-Peucker. Keeps the first point, so a ring stays anchored where it started."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i0, i1 = stack.pop()
        if i1 - i0 < 2:
            continue
        best, idx = tol, -1
        a, b = pts[i0], pts[i1]
        for i in range(i0 + 1, i1):
            d = seg_dist(pts[i], a, b)
            if d > best:
                best, idx = d, i
        if idx >= 0:
            keep[idx] = True
            stack.append((i0, idx))
            stack.append((idx, i1))
    return [p for p, k in zip(pts, keep) if k]


def ring_path(ring):
    """Relative moves with integer tenths of a unit: short, and exact (no rounding drift)."""
    q = [(int(round(x * 10)), int(round(y * 10))) for x, y in ring]
    out = [f"M{q[0][0]} {q[0][1]}l"]
    px, py = q[0]
    moves = []
    for x, y in q[1:]:
        moves.append(f"{x - px} {y - py}")
        px, py = x, y
    out.append(" ".join(moves))
    out.append("z")
    return "".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("geojson")
    ap.add_argument("out")
    ap.add_argument("--tol", type=float, default=0.12, help="simplification tolerance in map units (1 unit is about 1.4 km)")
    ap.add_argument("--min-extent", type=float, default=0.6, help="drop islands narrower than this (map units)")
    ap.add_argument("--coarse-tol", type=float, default=0.8)
    ap.add_argument("--coarse-min-area", type=float, default=10.0, help="point tests keep islands of at least this area (map units squared)")
    ap.add_argument("--large-area", type=float, default=8.0, help="islands at least this large get a coastline stroke from far away")
    args = ap.parse_args()

    with open(args.geojson, encoding="utf-8") as f:
        data = json.load(f)

    x0, y0 = -PAD, -PAD
    x1, y1 = MAP_W + PAD, MAP_H + PAD
    polys = []  # [outer ring (map units), holes...]
    for feat in data["features"]:
        geom = feat["geometry"]
        if not geom:
            continue
        pieces = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        for piece in pieces:
            outer = [project(p) for p in piece[0]]
            bx = bbox(outer)
            if bx[2] < x0 or bx[0] > x1 or bx[3] < y0 or bx[1] > y1:
                continue
            outer = clip_rect(outer, x0, y0, x1, y1)
            if len(outer) < 3:
                continue
            holes = [h for h in (clip_rect([project(p) for p in ring], x0, y0, x1, y1) for ring in piece[1:]) if len(h) >= 3]
            polys.append([outer] + holes)

    # Simplify, drop specks, biggest first
    kept = []
    dropped = 0
    for piece in polys:
        bx = bbox(piece[0])
        if max(bx[2] - bx[0], bx[3] - bx[1]) < args.min_extent:
            dropped += 1
            continue
        rings = [simplify(r + [r[0]], args.tol)[:-1] if len(r) > 3 else r for r in piece]
        if len(rings[0]) < 3 or area(rings[0]) < 1e-6:
            dropped += 1
            continue
        kept.append(rings)
    kept.sort(key=lambda r: -area(r[0]))

    # Name the two islands the game refers to by id
    ids = {}
    for i, rings in enumerate(kept):
        cx = sum(p[0] for p in rings[0]) / len(rings[0])
        cy = sum(p[1] for p in rings[0]) / len(rings[0])
        lon, lat = unproject((cx, cy))
        if abs(lon - ULLEUNG_LON) < 0.25 and abs(lat - ULLEUNG_LAT) < 0.25:
            ids[i] = ("ulleung", "울릉도")

    # Hundreds of islets make the coastline stroke look like scattered dots from far away,
    # so from a distance the stroke covers only the larger islands
    large = [ring_path(rings[0]) for rings in kept if area(rings[0]) >= args.large_area]
    large.append(ring_path([project(p) for p in DOKDO[:-1]]))
    path_large = "".join(large)
    draw = [ring_path(r) for rings in kept for r in rings]
    draw.append(ring_path([project(p) for p in DOKDO[:-1]]))
    path = "".join(draw)

    # Point tests only need the big shapes: a coarser copy in lon/lat with a bounding box each
    coarse = []
    for i, rings in enumerate(kept):
        if area(rings[0]) < args.coarse_min_area:
            continue
        outer = [unproject(p) for p in simplify(rings[0] + [rings[0][0]], args.coarse_tol)[:-1]]
        lons = [p[0] for p in outer]
        lats = [p[1] for p in outer]
        pid, name = ids.get(i, (f"p{i}", None))
        entry = {"id": pid, "box": [round(min(lons), 3), round(min(lats), 3), round(max(lons), 3), round(max(lats), 3)], "rings": [[[round(a, 3), round(b, 3)] for a, b in outer]]}
        if name:
            entry["name"] = name
        coarse.append(entry)
    coarse.append({"id": "dokdo", "name": "독도", "box": [131.84, 37.21, 131.90, 37.28], "rings": [DOKDO]})

    points = sum(len(r) for rings in kept for r in rings)
    text = (
        "// 자동 생성 파일 — tools/build_land.py가 Natural Earth 10m land(공개 도메인)에서 만든다. 손으로 고치지 않는다.\n"
        "// LAND_PATH: 그리기용 육지 외곽선. 지도 좌표(0.1 단위)의 상대 이동이고, 첫 고리가 바깥·그 다음은 구멍이라 evenodd로 채운다.\n"
        "// LAND_PATH_LARGE: 가장자리 선용. 작은 섬들을 빼서 멀리서 볼 때 점처럼 흩어져 보이지 않게 한다.\n"
        "// LAND: 점이 육지인지 검사할 때 쓰는 단순화한 육지(경위도). 작은 섬은 빠져 있고 box는 [최소경도, 최소위도, 최대경도, 최대위도].\n"
        f"export const LAND_SOURCE = 'Natural Earth 10m land (public domain)';\n"
        f"export const LAND_PATH =\n  '{path}';\n"
        f"export const LAND_PATH_LARGE =\n  '{path_large}';\n\n"
        f"export const LAND = {json.dumps(coarse, ensure_ascii=False, separators=(',', ':'))};\n"
    )
    out_dir = os.path.dirname(os.path.abspath(args.out))
    os.makedirs(out_dir, exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(text)

    print(f"polygons in the area: {len(polys)}  kept: {len(kept)}  dropped as specks: {dropped}")
    print(f"holes kept: {sum(len(r) - 1 for r in kept)}  points: {points}  path chars: {len(path)}")
    print(f"coarse polygons for point tests: {len(coarse)}  points: {sum(len(e['rings'][0]) for e in coarse)}")
    print(f"large islands for the coastline stroke: {len(large)}  path chars: {len(path_large)}")
    print(f"ulleungdo found in the data: {'yes' if ids else 'NO'}")
    print(f"wrote {args.out} ({os.path.getsize(args.out) // 1024} KB)")


if __name__ == "__main__":
    sys.exit(main())
