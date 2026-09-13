#!/usr/bin/env python3
"""Build the miownspace icon set from the master emblem.

Produces:
  assets/icon-1024.png   master
  assets/icon-256.png    generic hi-res (web, docs, Linux)
  assets/icon-64.png     rail / in-app mark
  assets/icon.ico        Windows multi-size (16,24,32,48,64,128,256)

Small sizes are not a naive downscale: fine sparkle detail turns to mud below
~48px, so 16-48 get a contrast lift plus an unsharp pass to keep the gold ring
and the Earth from dissolving into the black field.
"""
import os
from PIL import Image, ImageFilter, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ASSETS = os.path.join(ROOT, 'assets')
MASTER = os.path.join(os.environ['USERPROFILE'], 'Downloads',
                      'ChatGPT Image Sep 12, 2026, 09_25_10 AM.png')

ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]

# Optical sizing. Below ~48px the outer rings read as noise while the globe and
# the wordmark carry all the meaning, so tighten the crop as the size shrinks.
# Factors chosen from a magnified real-pixel comparison (scripts/icon-compare.py):
# at 16px the full frame is a muddy gold donut and 0.80 shows an actual globe;
# at 24/32 the 0.90 crop wins because 0.80 clips the outer ring.
CROP_FOR = {16: 0.80, 24: 0.90, 32: 0.90}

os.makedirs(ASSETS, exist_ok=True)

src = Image.open(MASTER).convert('RGBA')
print('master loaded:', src.size, src.mode)


def centre_crop(img, frac):
    w, h = img.size
    cw, ch = int(w * frac), int(h * frac)
    left, top = (w - cw) // 2, (h - ch) // 2
    return img.crop((left, top, left + cw, top + ch))


def render(size):
    """Downscale to `size` with small-size compensation."""
    base = centre_crop(src, CROP_FOR[size]) if size in CROP_FOR else src
    img = base.resize((size, size), Image.LANCZOS)
    if size <= 64:
        # keep the emblem readable when there are only a few hundred pixels
        img = ImageEnhance.Contrast(img).enhance(1.14)
        img = ImageEnhance.Color(img).enhance(1.10)
        img = img.filter(ImageFilter.UnsharpMask(radius=1.1, percent=115, threshold=2))
    return img


# --- flat exports -----------------------------------------------------------
render(1024).save(os.path.join(ASSETS, 'icon-1024.png'))
render(256).save(os.path.join(ASSETS, 'icon-256.png'))
render(256).save(os.path.join(ASSETS, 'icon.png'))   # generic name main.js/other tooling expects
render(64).save(os.path.join(ASSETS, 'icon-64.png'))
print('wrote icon-1024.png / icon-256.png / icon.png / icon-64.png')

# --- multi-size .ico --------------------------------------------------------
frames = [render(s) for s in ICO_SIZES]
ico_path = os.path.join(ASSETS, 'icon.ico')
frames[-1].save(ico_path, format='ICO',
                sizes=[(s, s) for s in ICO_SIZES],
                append_images=frames[:-1])

# --- verify by reading it back ---------------------------------------------
back = Image.open(ico_path)
print('ico verified ->', back.size, back.mode, 'sizes:', sorted(back.info.get('sizes', [])))

# --- contact sheet so the small sizes can be judged by eye ------------------
PAD = 14
CELL = max(ICO_SIZES)
W = PAD + sum(s + PAD for s in ICO_SIZES)
H = CELL + 2 * PAD + 22
sheet = Image.new('RGB', (W, H), (24, 24, 28))
x = PAD
for s in ICO_SIZES:
    f = render(s)
    sheet.paste(f, (x, PAD + (CELL - s) // 2), f)
    x += s + PAD
sheet.save(os.path.join(HERE, 'icon-contact-sheet.png'))
print('contact sheet ->', os.path.join(HERE, 'icon-contact-sheet.png'))
