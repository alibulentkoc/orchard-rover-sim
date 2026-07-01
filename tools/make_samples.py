"""
Generate original, openly-licensed sample orchard aerial images.

These are fully synthetic (no satellite/Google imagery) so they are safe to
distribute with the repo. Each sample has a known real-world scale, which we
record in assets/samples/samples.json as meters-per-pixel (mpp).

Run:  python3 tools/make_samples.py
"""
import json
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "assets" / "samples"
OUT.mkdir(parents=True, exist_ok=True)


def jitter(c, d):
    return tuple(max(0, min(255, ch + random.randint(-d, d))) for ch in c)


def field_base(w, h, base, rng):
    img = Image.new("RGB", (w, h), base)
    px = img.load()
    # low-frequency mottling so it reads like ground, not flat fill
    for _ in range(6000):
        x = rng.randint(0, w - 1)
        y = rng.randint(0, h - 1)
        r = rng.randint(8, 26)
        c = jitter(base, 10)
        for dx in range(-r, r):
            xx = x + dx
            if 0 <= xx < w:
                yy = y
                if 0 <= yy < h:
                    px[xx, yy] = c
    return img.filter(ImageFilter.GaussianBlur(6))


def tree(draw, cx, cy, r, canopy, rng):
    # soft shadow then canopy with a touch of highlight
    draw.ellipse([cx - r + 3, cy - r + 4, cx + r + 3, cy + r + 4], fill=(20, 30, 22))
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=jitter(canopy, 12))
    hr = max(2, r // 3)
    draw.ellipse(
        [cx - hr - r // 4, cy - hr - r // 4, cx + hr - r // 4, cy + hr - r // 4],
        fill=jitter((canopy[0] + 28, canopy[1] + 30, canopy[2] + 20), 8),
    )


def make_orchard(name, w, h, spacing_px, meters_per_tree, seed,
                 base, canopy, road, want_pond=True):
    rng = random.Random(seed)
    img = field_base(w, h, base, rng)
    draw = ImageDraw.Draw(img)

    # service road across the field (dirt)
    rx0, ry0 = -40, int(h * 0.18)
    rx1, ry1 = w + 40, int(h * 0.30)
    draw.line([rx0, ry0, rx1, ry1], fill=road, width=26)
    draw.line([rx0, ry0, rx1, ry1], fill=jitter(road, 8), width=18)

    # a barn / packing shed
    bx, by = int(w * 0.08), int(h * 0.07)
    draw.rectangle([bx, by, bx + 150, by + 90], fill=(150, 96, 70))
    draw.rectangle([bx, by, bx + 150, by + 90], outline=(60, 40, 30), width=3)
    draw.line([bx, by + 45, bx + 150, by + 45], fill=(60, 40, 30), width=2)

    # planted block of trees, skipping the road corridor
    margin = int(spacing_px * 1.4)
    offset = 0
    for j, cy in enumerate(range(margin + 120, h - margin, spacing_px)):
        offset ^= spacing_px // 2  # quincunx-ish row stagger
        for cx in range(margin + offset, w - margin, spacing_px):
            # skip trees sitting on the road
            t = (cx - rx0) / (rx1 - rx0)
            road_y = ry0 + t * (ry1 - ry0)
            if abs(cy - road_y) < 32:
                continue
            wobble = rng.randint(-4, 4)
            r = int(spacing_px * 0.34) + rng.randint(-2, 2)
            tree(draw, cx + wobble, cy + wobble, r, canopy, rng)

    if want_pond:
        cx, cy = int(w * 0.82), int(h * 0.8)
        draw.ellipse([cx - 70, cy - 45, cx + 70, cy + 45], fill=(46, 86, 112))
        draw.ellipse([cx - 70, cy - 45, cx + 70, cy + 45], outline=(70, 110, 90), width=4)

    img = img.filter(ImageFilter.GaussianBlur(0.6))
    path = OUT / f"{name}.png"
    img.save(path, "PNG")
    mpp = round(meters_per_tree / spacing_px, 6)
    return {
        "id": name,
        "file": f"assets/samples/{name}.png",
        "widthPx": w,
        "heightPx": h,
        "mpp": mpp,
    }


def main():
    samples = []
    samples.append(make_orchard(
        "riverside-rows", 1600, 1100,
        spacing_px=48, meters_per_tree=6.0, seed=7,
        base=(74, 102, 58), canopy=(46, 88, 46), road=(150, 128, 92),
    ))
    samples[-1]["label"] = "Riverside Rows"
    samples[-1]["note"] = "Flat block, 6 m tree spacing."

    samples.append(make_orchard(
        "hillside-grove", 1500, 1200,
        spacing_px=40, meters_per_tree=5.0, seed=21,
        base=(96, 110, 64), canopy=(58, 92, 40), road=(160, 140, 104),
        want_pond=False,
    ))
    samples[-1]["label"] = "Hillside Grove"
    samples[-1]["note"] = "Tighter 5 m spacing, sloped light."

    manifest = {
        "license": "Sample imagery is original and released under CC0 (public domain).",
        "samples": samples,
    }
    (OUT / "samples.json").write_text(json.dumps(manifest, indent=2))
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
