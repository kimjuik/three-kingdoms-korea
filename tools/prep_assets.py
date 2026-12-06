"""Asset preparation tool: resize to WebP and remove outer black background via border flood-fill.
Run with: python3 -I tools/prep_assets.py <assets_dir> <out_dir> [only_prefix]
only_prefix (e.g. "decal:") limits the run to the lines printed with that prefix.
"""
import os
import sys
from collections import deque
from PIL import Image, ImageFilter


def remove_outer_black(im: Image.Image, fill_thresh: int, ramp_lo: int, ramp_hi: int, soft_radius: float) -> Image.Image:
    """Convert outer pure-black backdrop to transparent alpha without touching dark interior pixels."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    # 1. Border flood-fill of dark pixels connected to the image edges
    bg = bytearray(w * h)
    q = deque()

    def push_if_dark(x: int, y: int) -> None:
        idx = y * w + x
        if bg[idx]:
            return
        r, g, b, _ = px[x, y]
        if max(r, g, b) <= fill_thresh:
            bg[idx] = 1
            q.append((x, y))

    for x in range(w):
        push_if_dark(x, 0)
        push_if_dark(x, h - 1)
    for y in range(h):
        push_if_dark(0, y)
        push_if_dark(w - 1, y)

    while q:
        x, y = q.popleft()
        if x > 0:
            push_if_dark(x - 1, y)
        if x + 1 < w:
            push_if_dark(x + 1, y)
        if y > 0:
            push_if_dark(x, y - 1)
        if y + 1 < h:
            push_if_dark(x, y + 1)

    # 2. Build alpha channel: interior = 255; flood-filled outer fade = luminance ramp
    alpha_img = Image.new("L", (w, h), 255)
    apx = alpha_img.load()
    span = max(1, ramp_hi - ramp_lo)
    for y in range(h):
        row = y * w
        for x in range(w):
            if bg[row + x]:
                r, g, b, _ = px[x, y]
                v = max(r, g, b)
                if v <= ramp_lo:
                    apx[x, y] = 0
                elif v >= ramp_hi:
                    apx[x, y] = 255
                else:
                    apx[x, y] = int(((v - ramp_lo) / span) * 255)

    # 3. Slight Gaussian feathering on alpha only near transitions to remove jaggedness
    if soft_radius > 0:
        blurred = alpha_img.filter(ImageFilter.GaussianBlur(radius=soft_radius))
        bpx = blurred.load()
        for y in range(h):
            row = y * w
            for x in range(w):
                # Keep interior opaque, soften outer rim
                if bg[row + x] or bpx[x, y] < 245:
                    a = bpx[x, y]
                    apx[x, y] = 0 if a < 6 else a

    # 4. De-halo semi-transparent edge pixels (un-premultiply from black)
    for y in range(h):
        for x in range(w):
            a = apx[x, y]
            r, g, b, _ = px[x, y]
            if a == 0:
                px[x, y] = (0, 0, 0, 0)
            elif a < 245:
                # Gently lift RGB to counter black matte fringing without blowing out noise
                factor = min(2.2, 255.0 / max(a, 64))
                px[x, y] = (
                    min(255, int(r * factor)),
                    min(255, int(g * factor)),
                    min(255, int(b * factor)),
                    a,
                )
            else:
                px[x, y] = (r, g, b, 255)

    return rgba


def corner_level(src: str) -> int:
    """Brightest max-channel value found in the four corners of a black-backdrop image.
    Generated backdrops are sometimes very dark grey rather than pure black; the alpha ramp has to start above this
    level or a faint dark square stays around the subject."""
    with Image.open(src) as im:
        small = im.convert("RGB").resize((256, 256), Image.Resampling.BOX)
    px = small.load()
    b = 14
    level = 0
    for x0, y0 in ((0, 0), (256 - b, 0), (0, 256 - b), (256 - b, 256 - b)):
        for x in range(x0, x0 + b):
            for y in range(y0, y0 + b):
                level = max(level, max(px[x, y]))
    return level


def process_opaque(src: str, dst: str, size: int, quality: int = 86) -> None:
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with Image.open(src) as im:
        out = im.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
        out.save(dst, "WEBP", quality=quality, method=5)


def process_fit_width(src: str, dst: str, width: int, quality: int = 82) -> None:
    """Whole image, scaled uniformly down to a target width with the aspect ratio kept
    (for opaque pictures that are not square, such as the title backdrop)."""
    os.makedirs(os.path.dirname(dst) or ".", exist_ok=True)
    with Image.open(src) as im:
        out = im.convert("RGB")
        if out.width > width:
            out = out.resize((width, round(out.height * width / out.width)), Image.Resampling.LANCZOS)
        out.save(dst, "WEBP", quality=quality, method=5)


def process_alpha(src: str, dst: str, size: int, fill_thresh: int, ramp_lo: int, ramp_hi: int, soft_radius: float, quality: int = 88) -> None:
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with Image.open(src) as im:
        # Downscale first to working resolution (2x target) for fast clean flood-fill, then downsample to target
        work = im.convert("RGB").resize((size * 2, size * 2), Image.Resampling.LANCZOS)
        rgba = remove_outer_black(work, fill_thresh, ramp_lo, ramp_hi, soft_radius)
        out = rgba.resize((size, size), Image.Resampling.LANCZOS)
        out.save(dst, "WEBP", quality=quality, method=5)


def process_luma_key(src: str, dst: str, size: int, lo: int, hi: int, quality: int = 88) -> None:
    """Alpha from luminance for every pixel. For sparse subjects (grass blades) whose gaps are enclosed
    by the subject itself, so a border flood-fill cannot reach the black between the blades."""
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with Image.open(src) as im:
        rgb = im.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
        r, g, b = rgb.split()
        lum = Image.merge("RGB", (r, g, b)).convert("L")
        alpha = lum.point(lambda v: 0 if v <= lo else 255 if v >= hi else int(((v - lo) * 255) / (hi - lo)))
        out = rgb.convert("RGBA")
        out.putalpha(alpha)
        out.save(dst, "WEBP", quality=quality, method=5)


def main() -> None:
    if len(sys.argv) < 3:
        print("Usage: python3 -I tools/prep_assets.py <assets_dir> <out_dir>", file=sys.stderr)
        sys.exit(2)
    assets_dir = sys.argv[1]
    out_dir = sys.argv[2]
    only = sys.argv[3] if len(sys.argv) > 3 else None

    def emit(kind: str, fn) -> None:
        """Run a group unless a prefix filter is given and names another group."""
        if not only or only == kind:
            fn()

    # Map base textures (opaque)
    def group_map() -> None:
        for name, sz in [("sea-texture", 1536), ("land-texture", 2048)]:
            src = os.path.join(assets_dir, "map", f"{name}.jpg")
            dst = os.path.join(out_dir, "map", f"{name}.webp")
            process_opaque(src, dst, sz, quality=82)
            print("map:", dst, os.path.getsize(dst))
    emit("map:", group_map)

    # Strategic map miniatures (soft radial fade to black -> alpha).
    # A miniature that can fill more than 640px on screen also gets a copy twice the size (-hi) for close zooms on
    # dense displays; the game swaps it in only there. Forest patches stay small on screen, so they get no large copy
    def group_sprite() -> None:
        for name, sz, thresh, lo, hi, rad, large in [
            ("relief-mountains", 640, 68, 12, 64, 2.8, True),
            ("relief-forest", 640, 58, 10, 54, 2.4, False),
        ]:
            src = os.path.join(assets_dir, "sprites", f"{name}.jpg")
            copies = [(name, sz)] + ([(f"{name}-hi", sz * 2)] if large else [])
            for out_name, size in copies:
                dst = os.path.join(out_dir, "sprites", f"{out_name}.webp")
                process_alpha(src, dst, size, thresh, lo, hi, rad * size / sz, quality=86 if size > sz else 88)
                print("sprite:", dst, os.path.getsize(dst))
    emit("sprite:", group_sprite)

    # Faction city miniatures. Each nation is drawn with its own 7th-century way of building walls:
    # Goguryeo = granite stone ramparts, Baekje = grassed earthen ramparts with a wooden palisade,
    # Silla = earthen crescent (Wolseong) at the capital and rough stone on mountains,
    # Tang = rammed-earth walls with crenellations and gate towers, Wa = palisades and a roofed mud wall
    # (Korean-style earthen ridge forts on mountains). Ports reuse the town miniature.
    def group_city() -> None:
        names = [f"city-{f}-{k}" for f in ("goguryeo", "baekje", "silla", "tang", "wa") for k in ("capital", "fortress", "town")]
        names.append("city-neutral-town")
        for name in names:
            src = os.path.join(assets_dir, "sprites", f"{name}.jpg")
            dst = os.path.join(out_dir, "sprites", f"{name}.webp")
            # start the alpha ramp just above the backdrop level of this particular image
            lo = max(10, corner_level(src) + 5)
            for out_name, size in ((name, 640), (f"{name}-hi", 1280)):
                dst = os.path.join(out_dir, "sprites", f"{out_name}.webp")
                process_alpha(src, dst, size, 62, lo, lo + 48, 2.2 * size / 640, quality=86 if size > 640 else 88)
                print("city:", dst, os.path.getsize(dst))
    emit("city:", group_city)

    # Strategic map villages and small landmarks (soft round ground patch fading to black -> alpha).
    # The fade threshold (lo) differs per image because the generated backdrops are black to dark grey.
    def group_village() -> None:
        for name, sz, lo, hi in [
            ("vil-farm", 448, 12, 60), ("vil-farm2", 448, 10, 58), ("vil-fishing", 448, 24, 72), ("vil-mountain", 384, 12, 60),
            ("vil-fields", 448, 10, 58), ("vil-market", 448, 10, 58), ("vil-temple", 384, 12, 60), ("vil-beacon", 320, 16, 64),
            ("vil-gate", 384, 18, 66),
        ]:
            src = os.path.join(assets_dir, "sprites", f"{name}.jpg")
            dst = os.path.join(out_dir, "villages", f"{name}.webp")
            process_alpha(src, dst, sz, 62, lo, hi, 2.2, quality=86)
            print("village:", dst, os.path.getsize(dst))
    emit("village:", group_village)

    # Tactical battle tiles (opaque)
    def group_tile() -> None:
        tile_map = {
            "water": "water2.jpg",
            "castle": "castle.jpg",
            "wall": "wall.jpg",
            "bridge": "bridge.jpg",
            "ground": "ground.jpg",
        }
        tile_sizes = {"ground": 2048}
        for key, fname in tile_map.items():
            src = os.path.join(assets_dir, "tiles", fname)
            dst = os.path.join(out_dir, "tiles", f"{key}.webp")
            process_opaque(src, dst, tile_sizes.get(key, 512), quality=80)
            print("tile:", dst, os.path.getsize(dst))
    emit("tile:", group_tile)

    # Battlefield scatter decals (tree clusters, boulders, shrubs). Their soft shadow mass is dark but not
    # pure black, so the flood threshold is higher than for unit art and the ramp turns shadow into translucent.
    def group_decal() -> None:
        for name, sz, thresh, hi, rad in [
            ("bt-forest", 640, 40, 40, 2.6), ("bt-forest2", 640, 40, 40, 2.6), ("bt-rock", 512, 36, 36, 1.4),
            ("bt-hill", 512, 46, 46, 1.6), ("bt-bush", 384, 34, 34, 1.4),
        ]:
            src = os.path.join(assets_dir, "sprites", f"{name}.jpg")
            dst = os.path.join(out_dir, "sprites", f"{name}.webp")
            process_alpha(src, dst, sz, thresh, 8, hi, rad, quality=86)
            print("decal:", dst, os.path.getsize(dst))
        src = os.path.join(assets_dir, "sprites", "bt-tuft.jpg")
        dst = os.path.join(out_dir, "sprites", "bt-tuft.webp")
        process_luma_key(src, dst, 320, 14, 70, quality=88)
        print("decal:", dst, os.path.getsize(dst))
    emit("decal:", group_decal)

    # Officer portraits: the 2048px originals are ~600KB each. Screens show them at most ~110px wide,
    # so ship 384px copies (uniform downscale, whole image) for 2-3x dense displays.
    def group_portrait() -> None:
        src_dir = os.path.join(assets_dir, "portraits")
        for fname in sorted(os.listdir(src_dir)):
            if not fname.lower().endswith(".jpg"):
                continue
            src = os.path.join(src_dir, fname)
            dst = os.path.join(out_dir, "portraits", f"{os.path.splitext(fname)[0]}.webp")
            process_opaque(src, dst, 384, quality=84)
            print("portrait:", dst, os.path.getsize(dst))
    emit("portrait:", group_portrait)

    # Tactical unit miniatures (crisp black void -> alpha). The naval ship is made the same way by tools/prep_ship.py
    def group_unit() -> None:
        for name in ["infantry", "spear", "archer", "cavalry", "gaema", "saulabi", "hwarang", "hyeongab", "musha2"]:
            src = os.path.join(assets_dir, "units", f"{name}.jpg")
            dst = os.path.join(out_dir, "units", f"{name.replace('2', '')}.webp")
            process_alpha(src, dst, 512, fill_thresh=24, ramp_lo=8, ramp_hi=26, soft_radius=1.0, quality=86)
            print("unit:", dst, os.path.getsize(dst))
    emit("unit:", group_unit)

    # Title backdrop (opaque, not square): the whole picture, scaled uniformly to 2560px wide
    def group_hero() -> None:
        src = os.path.join(assets_dir, "hero-bg.jpg")
        dst = os.path.join(out_dir, "hero-bg.webp")
        process_fit_width(src, dst, 2560, quality=82)
        print("hero:", dst, os.path.getsize(dst))
    emit("hero:", group_hero)


if __name__ == "__main__":
    main()
