"""Crop the four corners of images at full resolution into one review sheet.
Run with: python3 -I tools/corner_sheet.py <out.jpg> <img> [<img> ...]
"""
import sys
from PIL import Image, ImageDraw

out = sys.argv[1]
cw, ch = 520, 200
tiles = []
for p in sys.argv[2:]:
    im = Image.open(p).convert("RGB")
    w, h = im.size
    boxes = [(0, 0, cw, ch), (w - cw, 0, w, ch), (0, h - ch, cw, h), (w - cw, h - ch, w, h)]
    for b in boxes:
        tiles.append((p.split("/")[-1], im.crop(b)))
sheet = Image.new("RGB", (cw * 2, (ch + 16) * ((len(tiles) + 1) // 2)), (40, 40, 44))
d = ImageDraw.Draw(sheet)
for i, (name, t) in enumerate(tiles):
    x, y = (i % 2) * cw, (i // 2) * (ch + 16)
    sheet.paste(t, (x, y + 16))
    d.text((x + 4, y + 2), name, fill=(255, 230, 160))
sheet.save(out, quality=85)
