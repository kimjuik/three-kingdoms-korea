"""Make the fine paper-and-ink texture that the strategic map shows on land when zoomed in.

The land is filled with one painted picture (2048px for the whole map), so close up it turns soft.
On top of it the map fills the land again with this small repeating texture, in map units: it grows with the
map as the player zooms in, the way the tooth of the paper and the grains of ink do on a real painting, and
keeps the land from looking blurred. It is made from noise, so it repeats without a seam and has no picture in it.

The picture is translucent: dark grains (ink) and light grains (paper) carry the strength in their alpha, so the
map can paint it over the land picture with plain alpha blending.

Usage:
    python3 -I tools/make_land_detail.py <out.webp> [--size 1024] [--units 64]
    python3 -I tools/make_land_detail.py <out.webp> --preview <painting.jpg> <preview.png>

--preview paints the texture over a piece of the painting enlarged as the map enlarges it at 8x,
to judge the strength before wiring it into the game.
"""
import argparse
import math

import numpy as np
from PIL import Image, ImageDraw

# Strengths of the parts (in 0..1 units, 0.5 is untouched paper)
TOOTH = 0.10       # fine grain of the paper
WASH = 0.05        # faint unevenness of the ink wash
DRAG = 0.035       # streaks left by the brush (a little: too much reads as woven cloth)
FIBRE = 0.13       # single paper fibres
GRANULE = 0.22     # dark specks where the ink gathered
# How far the texture is from untouched paper turns into alpha: the darkest grain gets this alpha
MAX_ALPHA = 0.75
INK = (24, 18, 12)        # colour of the dark grains
PAPER = (246, 230, 188)   # colour of the light grains


def spectral(n, beta, rng, stretch=1.0, angle=0.0, lowcut=0.0):
    """Noise that tiles seamlessly, with the power spectrum falling as 1/f^beta.
    stretch > 1 draws the features out along `angle`; lowcut removes waves longer than 1/lowcut pixels."""
    fy = np.fft.fftfreq(n)[:, None]
    fx = np.fft.fftfreq(n)[None, :]
    c, s = math.cos(angle), math.sin(angle)
    along = fx * c + fy * s
    across = -fx * s + fy * c
    f = np.sqrt((along / stretch) ** 2 + across ** 2)
    f[0, 0] = 1.0
    amp = f ** (-beta / 2.0)
    if lowcut:
        amp[f < lowcut] = 0.0
    amp[0, 0] = 0.0
    waves = amp * np.exp(2j * np.pi * rng.random((n, n)))
    out = np.fft.ifft2(waves).real
    out -= out.mean()
    out /= out.std()
    return out


def fibres(n, count, rng):
    """Short slightly bent threads, drawn on a double-size sheet and folded four times so they wrap around."""
    sheet = Image.new("F", (2 * n, 2 * n), 0.0)
    draw = ImageDraw.Draw(sheet)
    for _ in range(count):
        x, y = rng.uniform(0, 2 * n), rng.uniform(0, 2 * n)
        length = rng.uniform(6, 26)
        a = rng.uniform(0, 2 * math.pi)
        bend = rng.uniform(-0.9, 0.9)
        pts = []
        for k in range(5):
            t = k / 4
            ang = a + bend * t
            pts.append((x + math.cos(ang) * length * t, y + math.sin(ang) * length * t))
        shade = rng.uniform(0.35, 1.0) * (1 if rng.random() < 0.5 else -1)
        draw.line(pts, fill=shade, width=1)
    a = np.asarray(sheet, dtype=np.float64)
    return a[:n, :n] + a[:n, n:] + a[n:, :n] + a[n:, n:]


def field(n, seed=7):
    """Grayscale field in 0..1, 0.5 being untouched paper (below = ink, above = light)."""
    rng = np.random.default_rng(seed)
    tooth = spectral(n, 0.9, rng, lowcut=1 / 26)
    wash = spectral(n, 2.4, rng, lowcut=1 / 200)
    drag = spectral(n, 1.9, rng, stretch=3.5, angle=math.radians(-24), lowcut=1 / 44)
    specks = spectral(n, 0.6, rng, lowcut=1 / 9)
    threads = fibres(n, round(n * n / 620), rng)
    value = np.full((n, n), 0.5)
    value += TOOTH * tooth / 3.0 + WASH * wash / 3.0 + DRAG * drag / 3.0
    value += FIBRE * threads
    # ink gathers in little grains: only the tops of a speckle field, softened a little
    grains = np.clip((specks - 2.0) / 1.5, 0.0, 1.0)
    value -= GRANULE * grains
    return np.clip(value, 0.0, 1.0)


def make(n, seed=7):
    """RGBA texture: dark grains in ink, light grains in paper, strength in alpha."""
    value = field(n, seed)
    off = value - 0.5
    alpha = np.clip(np.abs(off) * 2.0 * MAX_ALPHA, 0.0, 1.0)
    # the faintest grains are invisible: dropping them and keeping two decimals leaves far less to encode
    # (the file is written without loss, so the paper stays clean instead of getting blotchy)
    alpha = np.where(alpha < 0.02, 0.0, np.round(alpha, 2))
    dark = off < 0
    rgb = np.where(dark[..., None], np.array(INK), np.array(PAPER))
    rgba = np.dstack([rgb, alpha * 255.0])
    return np.clip(rgba + 0.5, 0, 255).astype(np.uint8)


def preview(painting_path, out_path, n, units, zoom):
    """A piece of the painting as the map shows it at `zoom`, without and with the texture."""
    tex = Image.fromarray(make(n))
    im = Image.open(painting_path).convert("RGB")
    side = 380  # map units
    crop = im.crop((760, 900, 760 + side, 900 + side))
    crop = crop.resize((side * zoom, side * zoom), Image.BICUBIC)
    base = crop.convert("RGBA")
    big = base.size[0]
    reps = math.ceil(big / (units * zoom))
    tile = tex.resize((units * zoom, units * zoom), Image.LANCZOS)
    field_img = Image.new("RGBA", (reps * tile.size[0], reps * tile.size[1]))
    for i in range(reps):
        for j in range(reps):
            field_img.paste(tile, (i * tile.size[0], j * tile.size[1]))
    with_tex = Image.alpha_composite(base, field_img.crop((0, 0, big, big)))
    # 1:1 screen crop, left without / right with
    y0, x0 = big // 2 - 360, big // 2 - 1000
    left = base.crop((x0, y0, x0 + 1000, y0 + 720)).convert("RGB")
    right = with_tex.crop((x0 + 1000, y0, x0 + 2000, y0 + 720)).convert("RGB")
    out = Image.new("RGB", (2000, 720))
    out.paste(left, (0, 0))
    out.paste(right, (1000, 0))
    out.save(out_path)
    print("wrote", out_path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--size", type=int, default=1024)
    ap.add_argument("--units", type=float, default=64, help="map units covered by one tile (1 unit is about 1.4 km)")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--preview", nargs=2, metavar=("PAINTING", "PNG"))
    ap.add_argument("--zoom", type=int, default=8)
    args = ap.parse_args()
    if args.preview:
        preview(args.preview[0], args.preview[1], args.size, int(args.units), args.zoom)
        return
    rgba = make(args.size, args.seed)
    Image.fromarray(rgba).save(args.out, "WEBP", lossless=True, method=6)
    # the tile must be seamless: where the last column meets the first again, the step must be no larger than
    # between any two neighbouring columns (noise always steps from pixel to pixel)
    a = rgba[..., 3].astype(float)
    across = np.abs(a[:, 1:] - a[:, :-1]).mean()
    wrap = np.abs(a[:, 0] - a[:, -1]).mean()
    down = np.abs(a[1:, :] - a[:-1, :]).mean()
    wrap_v = np.abs(a[0, :] - a[-1, :]).mean()
    print(f"tile {args.size}px for {args.units:g} units = {args.size / args.units:.1f} px per unit")
    print(f"seam check (mean step, wrapped / neighbouring): left-right {wrap / across:.2f}, top-bottom {wrap_v / down:.2f} (1.00 is seamless)")
    print(f"alpha: mean {a.mean() / 255:.3f}, 99th percentile {np.percentile(a, 99) / 255:.3f}")
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
