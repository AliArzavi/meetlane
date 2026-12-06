"""Draws the Windows installer artwork (NSIS + MSI) in the Meetlane style.

Run from the desktop folder:
  npx tauri icon ../public/favicon.svg -o <tmp> -p 512
  python scripts/make-installer-art.py <tmp>/512x512.png
Writes 24-bit BMPs to src-tauri/installer/. Needs Pillow and Segoe UI (Windows).
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "src-tauri" / "installer"
TILE = Path(__file__).resolve().parent.parent / "src-tauri" / "icons" / "icon.png"
FONTS = Path("C:/Windows/Fonts")
S = 4  # supersampling

BLUE, TINT, NAVY, SLATE, LINE, WHITE = (62, 70, 244), (238, 240, 255), (11, 16, 40), (86, 97, 122), (226, 230, 240), (255, 255, 255)


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size * S)


def image(path, width):
    img = Image.open(path).convert("RGBA")
    box = img.getbbox()
    img = img.crop(box)
    return img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)


def sidebar(w, h, mark_path):
    """Pale-blue panel: app tile, name, one line of copy."""
    W, H = w * S, h * S
    c = Image.new("RGBA", (W, H), TINT + (255,))
    tile = image(TILE, 64 * S)
    c.alpha_composite(tile, (22 * S, 40 * S))
    d = ImageDraw.Draw(c)
    d.text((22 * S, 124 * S), "Meetlane", font=font("segoeuib.ttf", 22), fill=NAVY)
    d.text((22 * S, 156 * S), "Video meetings", font=font("segoeui.ttf", 11), fill=SLATE)
    d.text((22 * S, 172 * S), "that just work.", font=font("segoeui.ttf", 11), fill=SLATE)
    return c.resize((w, h), Image.LANCZOS)


def header(w, h, mark_path):
    """White strip with the mark on the right and a hairline at the bottom."""
    W, H = w * S, h * S
    c = Image.new("RGBA", (W, H), WHITE + (255,))
    mark = image(mark_path, 44 * S)
    c.alpha_composite(mark, (W - mark.width - 12 * S, (H - mark.height) // 2))
    ImageDraw.Draw(c).rectangle((0, H - 1 * S, W, H), fill=LINE)
    return c.resize((w, h), Image.LANCZOS)


def save(img, name):
    OUT.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(OUT / name, "BMP")
    print("wrote", OUT / name, img.size)


mark_path = sys.argv[1]
save(sidebar(164, 314, mark_path), "nsis-sidebar.bmp")
save(header(150, 57, mark_path), "nsis-header.bmp")
dialog = Image.new("RGB", (493, 312), WHITE)
dialog.paste(sidebar(164, 312, mark_path).convert("RGB"), (0, 0))
save(dialog, "wix-dialog.bmp")
save(header(493, 58, mark_path), "wix-banner.bmp")
