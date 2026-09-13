#!/usr/bin/env python3
"""Compare small-size strategies for the miownspace icon.

Ornate art loses its meaning below ~48px because the globe/wordmark occupy only
the middle of the frame while the rings add noise. This renders the tiny sizes
from (a) the full frame and (b) a tighter centre crop, magnified with
nearest-neighbour so the actual pixels can be judged rather than guessed.
"""
import os
from PIL import Image, ImageFilter, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MASTER = os.path.join(os.environ['USERPROFILE'], 'Downloads',
                      'ChatGPT Image Sep 12, 2026, 09_25_10 AM.png')

SIZES = [16, 24, 32]
ZOOM = 8

src = Image.open(MASTER).convert('RGBA')
W, H = src.size


def centre_crop(img, frac):
    w, h = img.size
    cw, ch = int(w * frac), int(h * frac)
    left, top = (w - cw) // 2, (h - ch) // 2
    return img.crop((left, top, left + cw, top + ch))


def render(size, frac):
    base = centre_crop(src, frac) if frac < 1.0 else src
    img = base.resize((size, size), Image.LANCZOS)
    img = ImageEnhance.Contrast(img).enhance(1.16)
    img = ImageEnhance.Color(img).enhance(1.12)
    return img.filter(ImageFilter.UnsharpMask(radius=1.0, percent=125, threshold=2))


ROWS = [('full frame', 1.00), ('crop 0.90', 0.90), ('crop 0.80', 0.80)]

CELL = 32 * ZOOM
PAD = 16
sheet_w = PAD + len(SIZES) * (CELL + PAD)
sheet_h = PAD + len(ROWS) * (CELL + PAD)
sheet = Image.new('RGB', (sheet_w, sheet_h), (24, 24, 28))

for r, (label, frac) in enumerate(ROWS):
    y = PAD + r * (CELL + PAD)
    for c, size in enumerate(SIZES):
        f = render(size, frac)
        big = f.resize((CELL, CELL), Image.NEAREST)
        x = PAD + c * (CELL + PAD)
        sheet.paste(big, (x, y), big)

out = os.path.join(HERE, 'icon-small-compare.png')
sheet.save(out)
print('rows: ' + ' | '.join('r%d=%s' % (i, r[0]) for i, r in enumerate(ROWS)))
print('cols: ' + ' | '.join('c%d=%dpx' % (i, s) for i, s in enumerate(SIZES)))
print('sheet ->', out)
