"""Tile several images into one contact sheet for review.
Run with: python3 -I tools/contact_sheet.py <out.jpg> <cell_px> <img> [<img> ...]
"""
import sys
from PIL import Image, ImageDraw

out, cell = sys.argv[1], int(sys.argv[2])
paths = sys.argv[3:]
cols = 4
rows = (len(paths) + cols - 1) // cols
sheet = Image.new("RGB", (cols * cell, rows * (cell + 18)), (30, 30, 36))
d = ImageDraw.Draw(sheet)
for i, p in enumerate(paths):
    im = Image.open(p).convert("RGB")
    im.thumbnail((cell, cell))
    x, y = (i % cols) * cell, (i // cols) * (cell + 18)
    sheet.paste(im, (x, y + 18))
    d.text((x + 4, y + 3), p.split("/")[-1], fill=(255, 230, 160))
sheet.save(out, quality=88)
