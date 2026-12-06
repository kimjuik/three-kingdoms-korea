"""해전에 쓰는 배 그림 한 장을 변환한다 (병과 그림과 같은 방식: 바깥 검은 바탕만 투명하게, 그림은 통째로 등비율).

생성된 그림은 가로로 길다. 정사각형으로 늘리면 배가 뚱해지므로 검은 여백을 넣어 정사각형을 만든 뒤 줄인다.

Usage: python3 -I tools/prep_ship.py <src.jpg> <dst.webp>
"""
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prep_assets import process_alpha  # noqa: E402


def main() -> None:
    if len(sys.argv) != 3:
        print("Usage: python3 -I tools/prep_ship.py <src.jpg> <dst.webp>", file=sys.stderr)
        sys.exit(2)
    src = Image.open(sys.argv[1]).convert("RGB")
    side = max(src.size)
    square = Image.new("RGB", (side, side), (0, 0, 0))
    square.paste(src, ((side - src.width) // 2, (side - src.height) // 2))
    tmp = os.path.join(os.path.dirname(os.path.abspath(sys.argv[2])), ".ship-square.png")
    square.save(tmp)
    try:
        process_alpha(tmp, sys.argv[2], 640, fill_thresh=24, ramp_lo=8, ramp_hi=26, soft_radius=1.0, quality=86)
    finally:
        os.remove(tmp)
    print("ship:", sys.argv[2], os.path.getsize(sys.argv[2]))


if __name__ == "__main__":
    main()
