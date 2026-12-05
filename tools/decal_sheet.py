"""Composite decal WebP files over a ground texture crop for review.
Run with: python3 -I tools/decal_sheet.py <ground.webp> <out.jpg> <decal.webp> [<decal.webp> ...]
"""
import sys
from PIL import Image, ImageDraw

ground_path, out = sys.argv[1], sys.argv[2]
cell = 300
paths = sys.argv[3:]
cols = 3
rows = (len(paths) + cols - 1) // cols
ground = Image.open(ground_path).convert("RGB").resize((cols * cell, rows * cell), Image.Resampling.LANCZOS)
sheet = Image.new("RGB", (cols * cell, rows * cell), (0, 0, 0))
# left half over grass, right strip over a light checker to reveal dark fringes
for i, p in enumerate(paths):
    x, y = (i % cols) * cell, (i // cols) * cell
    tile = ground.crop((x, y, x + cell, y + cell))
    d = ImageDraw.Draw(tile)
    if i % cols == cols - 1:
        for yy in range(0, cell, 20):
            for xx in range(0, cell, 20):
                if (xx // 20 + yy // 20) % 2 == 0:
                    d.rectangle((xx, yy, xx + 19, yy + 19), fill=(150, 170, 210))
    im = Image.open(p).convert("RGBA")
    im.thumbnail((cell - 20, cell - 20))
    tile.paste(im, ((cell - im.width) // 2, (cell - im.height) // 2), im)
    d.text((4, 4), p.split("/")[-1], fill=(255, 240, 200))
    sheet.paste(tile, (x, y))
sheet.save(out, quality=88)
