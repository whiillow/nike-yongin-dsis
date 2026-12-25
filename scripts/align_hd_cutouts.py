#!/usr/bin/env python3
"""Normalize product cutouts in assets/hd onto a uniform transparent canvas.

Matches the approved mockup pipeline:
  - canvas 800×460 (RGBA)
  - content scaled to width ≤ 82% and height ≤ 78% of the canvas
  - horizontally centered
  - sole / bottom edge on the 90% baseline
  - lossless WebP with alpha preserved

Safe to re-run; skips files that are already on the target canvas with
matching geometry. --force rebuilds only eligible files, never Nike's
pre-trimmed gallery or 1200px cutouts.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

CW, CH = 800, 460
BASELINE = 0.90
MAX_W, MAX_H = 0.82, 0.78
ALPHA_THRESH = 12


def align(src: Image.Image) -> Image.Image:
    rgba = src.convert("RGBA")
    alpha = rgba.getchannel("A")
    bbox = alpha.point(lambda p: 255 if p > ALPHA_THRESH else 0).getbbox()
    if not bbox:
        return Image.new("RGBA", (CW, CH), (0, 0, 0, 0))

    crop = rgba.crop(bbox)
    cw, ch = crop.size
    scale = min((CW * MAX_W) / cw, (CH * MAX_H) / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    x = (CW - nw) // 2
    y = int(round(CH * BASELINE)) - nh
    if y < 4:
        y = 4
    if y + nh > CH:
        y = CH - nh
    # RGBA already carries transparency. Using the same image as a mask
    # would multiply both its colors and its alpha by its alpha again.
    canvas.paste(resized, (x, y))
    return canvas


def already_aligned(path: Path) -> bool:
    try:
        with Image.open(path) as im:
            if im.size != (CW, CH):
                return False
            rgba = im.convert("RGBA")
            alpha = rgba.getchannel("A")
            bbox = alpha.point(lambda p: 255 if p > ALPHA_THRESH else 0).getbbox()
            if not bbox:
                return True
            _l, _t, _r, b = bbox
            # sole near the 90% baseline (±4px) and roughly centered
            target = int(round(CH * BASELINE))
            return abs(b - target) <= 4
    except OSError:
        return False


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--dir",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "assets" / "hd",
        help="Directory of *.webp cutouts",
    )
    ap.add_argument("--force", action="store_true", help="Rebuild eligible files even if already aligned")
    args = ap.parse_args()

    # Nike gallery cutouts retain their original trim and aspect ratio.
    files = sorted(
        p for p in args.dir.glob("*.webp")
        if not p.name.startswith("catalog-") and not p.name.endswith("-1200.webp")
    )
    if not files:
        print(f"No webp files in {args.dir}", file=sys.stderr)
        return 1

    done = skipped = 0
    for path in files:
        # Preserve the 2.5x apparel and equipment masters even with --force.
        with Image.open(path) as source:
            if source.size == (2000, 1150):
                skipped += 1
                continue
        if not args.force and already_aligned(path):
            skipped += 1
            continue
        out = align(Image.open(path))
        path.write_bytes(b"")  # truncate before rewrite
        out.save(path, "WEBP", lossless=True, quality=100, method=6)
        done += 1
        print(f"aligned {path.name}")

    print(f"done={done} skipped={skipped} total={len(files)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
