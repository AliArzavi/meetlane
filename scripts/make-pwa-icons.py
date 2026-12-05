"""Draws the installable-app icons (Android, iPhone, desktop browsers) into public/icons.

Run from the repo root:  python scripts/make-pwa-icons.py   (needs Pillow)
"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
S = 4
STOPS = [(0, (66, 133, 244)), (0.55, (26, 115, 232)), (1, (11, 87, 208))]


def gradient(size):
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            for (p0, c0), (p1, c1) in zip(STOPS, STOPS[1:]):
                if p0 <= t <= p1:
                    k = (t - p0) / (p1 - p0)
                    px[x, y] = tuple(round(a + (b - a) * k) for a, b in zip(c0, c1))
                    break
    return img


def mark(size, rounded, scale=1.0):
    """rounded: the classic rounded tile. Otherwise a full square (Android masks / iOS rounds it)."""
    big = size * S
    img = gradient(big).convert("RGBA")
    if rounded:
        mask = Image.new("L", (big, big), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), radius=big * 18 // 64, fill=255)
        img.putalpha(mask)
    d = ImageDraw.Draw(img)
    u = big / 64 * scale
    off = big / 2 - 32 * u  # keep the drawing centred when scaled down
    for x, y, h, alpha in ((12, 27, 10, 190), (22, 19, 26, 255), (32, 13, 38, 255), (42, 22, 20, 255)):
        d.rounded_rectangle((off + x * u, off + y * u, off + (x + 6) * u, off + (y + h) * u), radius=3 * u, fill=(255, 255, 255, alpha))
    cx, cy, r = off + 53 * u, off + 32 * u, 3.2 * u
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(251, 188, 4, 255))
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
for name, img in {
    "icon-192.png": mark(192, True),
    "icon-512.png": mark(512, True),
    # Android adaptive icons crop to a circle/squircle: keep the bars inside the safe zone.
    "icon-maskable-512.png": mark(512, False, 0.72),
    "apple-touch-icon.png": mark(180, False, 0.8),
}.items():
    img.save(OUT / name, optimize=True)
    print("wrote", OUT / name)
