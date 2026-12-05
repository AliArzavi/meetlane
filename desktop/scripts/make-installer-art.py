"""Draws the Windows installer artwork (NSIS + MSI) in the Orbit Meet style.

Run from the desktop folder:  python scripts/make-installer-art.py
Writes 24-bit BMPs to src-tauri/installer/. Needs Pillow and the Segoe UI fonts (Windows).
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).resolve().parent.parent / "src-tauri" / "installer"
FONTS = Path("C:/Windows/Fonts")
S = 4  # supersampling for smooth edges

BLUE_LIGHT, BLUE, BLUE_DEEP, NAVY = (66, 133, 244), (26, 115, 232), (11, 87, 208), (8, 38, 105)
YELLOW, WHITE = (251, 188, 4), (255, 255, 255)


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size * S)


def gradient(w, h, stops):
    """Diagonal gradient through the given colour stops."""
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = (x / max(w - 1, 1) * 0.35 + y / max(h - 1, 1) * 0.65)
            for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
                if p0 <= t <= p1:
                    k = (t - p0) / (p1 - p0)
                    px[x, y] = tuple(round(a + (b - a) * k) for a, b in zip(c0, c1))
                    break
    return img


def logo(size):
    """The Orbit Meet mark: blue rounded square, white voice bars, yellow dot."""
    big = size * S
    mark = gradient(big, big, [(0, BLUE_LIGHT), (0.55, BLUE), (1, BLUE_DEEP)]).convert("RGBA")
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), radius=big * 18 // 64, fill=255)
    mark.putalpha(mask)
    d = ImageDraw.Draw(mark)
    u = big / 64
    for x, y, h, alpha in ((12, 27, 10, 190), (22, 19, 26, 255), (32, 13, 38, 255), (42, 22, 20, 255)):
        d.rounded_rectangle((x * u, y * u, (x + 6) * u, (y + h) * u), radius=3 * u, fill=(255, 255, 255, alpha))
    d.ellipse(((53 - 3.2) * u, (32 - 3.2) * u, (53 + 3.2) * u, (32 + 3.2) * u), fill=YELLOW + (255,))
    return mark


def orbits(canvas, cx, cy, radii, alpha):
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for r in radii:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(255, 255, 255, alpha), width=max(S, 1))
    canvas.alpha_composite(layer)


def waveform(canvas, x, baseline, heights, bar, gap, color):
    d = ImageDraw.Draw(canvas)
    for i, h in enumerate(heights):
        left = x + i * (bar + gap)
        d.rounded_rectangle((left, baseline - h / 2, left + bar, baseline + h / 2), radius=bar / 2, fill=color)


def shadow_paste(canvas, img, xy, blur=10, alpha=90):
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    a = img.split()[3].point(lambda v: v * alpha // 255)
    sh.paste((6, 24, 70, 255), (xy[0], xy[1] + 6 * S), a)
    canvas.alpha_composite(sh.filter(ImageFilter.GaussianBlur(blur * S / 2)))
    canvas.alpha_composite(img, xy)


def hero_panel(w, h):
    """The tall blue panel used on the NSIS welcome page and the MSI dialog."""
    W, H = w * S, h * S
    c = gradient(W // S, H // S, [(0, BLUE_LIGHT), (0.45, BLUE_DEEP), (1, NAVY)]).resize((W, H), Image.BICUBIC).convert("RGBA")
    orbits(c, W // 2, int(H * 0.30), [r * S for r in (52, 78, 104, 130)], 34)
    # A small planet on the second orbit.
    d = ImageDraw.Draw(c)
    px, py, pr = W // 2 + 55 * S, int(H * 0.30) - 55 * S, 4 * S
    d.ellipse((px - pr, py - pr, px + pr, py + pr), fill=YELLOW + (255,))
    mark = logo(64)
    shadow_paste(c, mark, (W // 2 - mark.width // 2, int(H * 0.30) - mark.height // 2), blur=12, alpha=140)
    d = ImageDraw.Draw(c)
    title = font("segoeuib.ttf", 19)
    d.text((W // 2, int(H * 0.58)), "Orbit Meet", font=title, fill=WHITE, anchor="mm")
    d.text((W // 2, int(H * 0.58) + 24 * S), "Crystal-clear meetings", font=font("segoeui.ttf", 10), fill=(214, 228, 255), anchor="mm")
    heights = [6, 12, 20, 14, 26, 18, 10, 22, 14, 8, 16, 6]
    bar, gap = 4 * S, 4 * S
    total = len(heights) * bar + (len(heights) - 1) * gap
    waveform(c, W // 2 - total // 2, int(H * 0.84), [v * S for v in heights], bar, gap, (255, 255, 255, 110))
    return c.resize((w, h), Image.LANCZOS)


def header_strip(w, h):
    """White header with the mark on the right and a thin brand line at the bottom."""
    W, H = w * S, h * S
    c = Image.new("RGBA", (W, H), WHITE + (255,))
    mark = logo(34)
    c.alpha_composite(mark, (W - mark.width - 10 * S, (H - mark.height) // 2))
    heights = [5, 10, 16, 9, 13, 6]
    bar, gap = 3 * S, 3 * S
    total = len(heights) * bar + (len(heights) - 1) * gap
    waveform(c, W - mark.width - 18 * S - total, H // 2, [v * S for v in heights], bar, gap, BLUE + (70,))
    line = gradient(W, 2 * S, [(0, BLUE_LIGHT), (0.6, BLUE), (1, YELLOW)]).convert("RGBA")
    c.alpha_composite(line, (0, H - 2 * S))
    return c.resize((w, h), Image.LANCZOS)


def save(img, name):
    OUT.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(OUT / name, "BMP")
    print("wrote", OUT / name, img.size)


save(hero_panel(164, 314), "nsis-sidebar.bmp")
save(header_strip(150, 57), "nsis-header.bmp")
# MSI dialog: art on the left 164px, white where Windows Installer draws its text.
dialog = Image.new("RGB", (493, 312), WHITE)
dialog.paste(hero_panel(164, 312).convert("RGB"), (0, 0))
save(dialog, "wix-dialog.bmp")
save(header_strip(493, 58), "wix-banner.bmp")
