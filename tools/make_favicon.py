"""Draw the tab icon (favicon.png): a red seal stamped with the Hanja 三, matching the in-game seal badges.
Usage: python3 -I tools/make_favicon.py <out.png> [size]
The picture is drawn eight times larger and scaled down once so the edges stay crisp at tab size."""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

SEAL = (201, 63, 52, 255)       # --seal
SEAL_DARK = (140, 31, 24, 255)  # --seal-dark
INK = (239, 233, 220, 255)      # --ink
# Serif faces that carry the ideograph; the first bold one found is used
CANDIDATE_FONTS = [
    "/System/Library/Fonts/Supplemental/Songti.ttc",
    "/System/Library/Fonts/Supplemental/STSong.ttf",
    "/usr/share/fonts/truetype/arphic/uming.ttc",
]


def load_font(size: int):
    for path in CANDIDATE_FONTS:
        if not os.path.exists(path):
            continue
        fallback = None
        for index in range(12):
            try:
                face = ImageFont.truetype(path, size, index=index)
            except OSError:
                break
            name = " ".join(face.getname())
            if "Bold" in name or "Black" in name:
                return face, name
            if fallback is None:
                fallback = (face, name)
        if fallback:
            return fallback
    return None, None


def draw_seal(size: int) -> Image.Image:
    big = size * 8
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    radius = round(big * 0.19)
    d.rounded_rectangle((0, 0, big - 1, big - 1), radius=radius, fill=SEAL)
    # Lower half a shade darker, like ink pooling at the bottom of a stamp
    shade = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    ImageDraw.Draw(shade).rounded_rectangle((0, big // 2, big - 1, big - 1), radius=radius, fill=(*SEAL_DARK[:3], 70))
    im.alpha_composite(shade)
    d = ImageDraw.Draw(im)
    margin = round(big * 0.105)
    d.rounded_rectangle((margin, margin, big - 1 - margin, big - 1 - margin), radius=round(big * 0.09), outline=(*INK[:3], 225), width=max(2, round(big * 0.034)))
    face, name = load_font(round(big * 0.66))
    if face:
        d.text((big / 2, big / 2 - big * 0.015), "三", font=face, fill=INK, anchor="mm")
    else:
        # No ideograph font at hand: three brush bars of different length
        for (x0, x1), y in (((0.28, 0.72), 0.29), ((0.34, 0.66), 0.50), ((0.22, 0.78), 0.71)):
            d.rounded_rectangle((round(big * x0), round(big * y - big * 0.045), round(big * x1), round(big * y + big * 0.045)), radius=round(big * 0.02), fill=INK)
    print("font:", name or "(bars)")
    return im.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python3 -I tools/make_favicon.py <out.png> [size]", file=sys.stderr)
        sys.exit(2)
    out = sys.argv[1]
    size = int(sys.argv[2]) if len(sys.argv) > 2 else 64
    draw_seal(size).save(out, "PNG", optimize=True)
    print("favicon:", out, os.path.getsize(out))


if __name__ == "__main__":
    main()
