#!/usr/bin/env python3
"""Icons and UI skin of assets v2 (owner: icons-ui). Sheets of many icons are generated on flat chroma green
(Codex gpt-image-2), cut into objects, reduced to the game's 1x size (24 px per inventory cell, 24 px skills,
12 px small icons), cleaned onto scripts/assets/palette-v2.hex and packed into atlases the runtime reads
(src/render/v2/icons.ts): assets/v2/icons/{icons.json,*.png}, assets/v2/ui/{ui.json,skin.png}.

  cut     SHEET --ids a,b,c [--grid RxC] --out DIR         key the green, find the objects, save hi-res crops
  reduce  CROP OUT --size WxH [--margin 2] [...]           one crop -> 1x pixel art on the palette
  build   BATCHES.json                                      cut + reduce every batch of a batch file
  pack    --src DIR(1x pngs by family) --out assets/v2      atlases + JSON
  sheet   --src DIR --out review.png                        contact sheet (1x and 3x on a dark cell)

Run from the repository root with /tmp/ppa-venv/bin/python (numpy, pillow).
"""
import argparse
import json
import math
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
PAL = np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in (HERE / 'palette-v2.hex').read_text().split()], float)
INK = (5, 4, 8)
CELL = 24


# ---- colour ---------------------------------------------------------------------------------------------------

def srgb_to_oklab(rgb):
    c = np.asarray(rgb, float) / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    l = 0.4122214708 * c[..., 0] + 0.5363325363 * c[..., 1] + 0.0514459929 * c[..., 2]
    m = 0.2119034982 * c[..., 0] + 0.6806995451 * c[..., 1] + 0.1073969566 * c[..., 2]
    s = 0.0883024619 * c[..., 0] + 0.2817188376 * c[..., 1] + 0.6299787005 * c[..., 2]
    l, m, s = np.cbrt(l), np.cbrt(m), np.cbrt(s)
    return np.stack([0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
                     1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
                     0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s], -1)


LAB_PAL = srgb_to_oklab(PAL)
# sickly greens are for rot only: a keyed sprite must never pick up green from chroma spill
GREENISH = (PAL[:, 1] > PAL[:, 0] * 1.12) & (PAL[:, 1] > PAL[:, 2] * 1.12)


# blood / crimson are for what is red: a warm brown (leather, wood, rust) must not fall into them, and the v2
# accent ramps (the last 9 colours) are highlights: they take a pixel only when they are clearly the closest
REDS = np.zeros(len(PAL), bool)
REDS[19:27] = True
REDS[97:100] = True
ACCENT = np.zeros(len(PAL), bool)
ACCENT[91:] = True


STONE_LIGHT = np.zeros(len(PAL), bool)
STONE_LIGHT[6:11] = True  # the violet-tinted light greys: metal belongs to the steel ramp, or it speckles


def oklab_to_srgb(lab):
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    rgb = np.stack([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
                    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
                    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s], -1)
    rgb = np.clip(rgb, 0, 1)
    return np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - 0.055) * 255


def grade(rgb, brown=1.0, tan=0.35, cool=1.0, steel=1.0, steel_hue=40.0):
    """The generator paints leather and wood as red-browns and parchment as orange-tan; the game's materials are
    the rust and bone ramps. Pull LOW-chroma reds (leather, not rubies or blood) toward brown, and light tans
    (parchment, linen, bone - not gold) toward ivory. Strong, saturated colours are left alone."""
    lab = srgb_to_oklab(rgb)
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    hue = np.degrees(np.arctan2(b, a))
    c = np.hypot(a, b)
    out = lab.copy()
    if steel:
        # the generator's steel is a pinkish warm grey (hue -40..40, weak chroma); bone and linen are yellower
        # (hue 45+) and leather is stronger. Pull it to a cold neutral so it lands on the steel ramp.
        # (`steel_hue`: the upper hue bound; a blade lit warm needs 65, an item with bone or linen keeps 40)
        thr = 0.05 + 0.02 * np.clip((L - 0.4) / 0.2, 0, 1) + (0.015 if steel_hue > 40 else 0)
        w = steel * np.clip((steel_hue - hue) / 8, 0, 1) * np.clip((hue + 40) / 10, 0, 1) * np.clip((thr - c) / 0.012, 0, 1)
        out[..., 1] = a * (1 - 0.85 * w)
        out[..., 2] = b * (1 - 0.85 * w) - 0.008 * w
        a, b = out[..., 1], out[..., 2]
        hue = np.degrees(np.arctan2(b, a))
        c = np.hypot(a, b)
    if brown:
        # weight: hue 10..50, chroma below ~0.15 (a ruby or wet blood is 0.17+), not the bright lights
        wh = np.clip((hue - 8) / 10, 0, 1) * np.clip((52 - hue) / 8, 0, 1)
        wc = np.clip((0.165 - c) / 0.03, 0, 1) * np.clip(c / 0.03, 0, 1)
        wl = np.clip((0.72 - L) / 0.1, 0, 1)
        w = brown * wh * wc * wl
        nh = np.radians(hue + w * (60 - hue) * 0.8)
        nc = c * (1 - 0.2 * w)
        out[..., 1] = np.where(w > 0, nc * np.cos(nh), a)
        out[..., 2] = np.where(w > 0, nc * np.sin(nh), b)
        a, b = out[..., 1], out[..., 2]
        hue = np.degrees(np.arctan2(b, a))
        c = np.hypot(a, b)
    if tan:
        wh = np.clip((hue - 40) / 10, 0, 1) * np.clip((95 - hue) / 10, 0, 1)
        wc = np.clip((0.135 - c) / 0.02, 0, 1)
        wl = np.clip((L - 0.6) / 0.1, 0, 1)
        w = tan * wh * wc * wl
        out[..., 1] = a * (1 - 0.6 * w)
        out[..., 2] = b * (1 - 0.6 * w)
    if cool:
        # steel painted with a faint violet cast: a weak purple is a grey (a real violet glow is 0.09+)
        a, b = out[..., 1], out[..., 2]
        hue = np.degrees(np.arctan2(b, a))
        c = np.hypot(a, b)
        w = cool * np.clip((hue + 95) / 10, 0, 1) * np.clip((0 - hue) / 10, 0, 1) * np.clip((0.075 - c) / 0.02, 0, 1)
        out[..., 1] = a * (1 - 0.65 * w)
        out[..., 2] = b * (1 - 0.65 * w)
    return oklab_to_srgb(out)


def nearest(rgb, allow_green=True, chroma_w=1.0, accent=0.003, ramps=None):
    """Nearest palette index per pixel in Oklab. Browns stay out of the blood ramp (hue guard), greens out of a
    keyed sprite unless allowed, accents need a clear win. `ramps`: restrict to these palette indices."""
    lab = srgb_to_oklab(rgb)
    flat = lab.reshape(-1, 3)
    w = np.array([1.0, chroma_w, chroma_w])
    out = np.empty(len(flat), int)
    hue = np.degrees(np.arctan2(flat[:, 2], flat[:, 1]))
    chroma = np.hypot(flat[:, 1], flat[:, 2])
    brown = (hue > 42) & (hue < 110) & (chroma > 0.02)
    for s in range(0, len(flat), 4096):
        d = (((flat[s:s + 4096, None, :] - LAB_PAL[None]) * w) ** 2).sum(-1)
        if not allow_green:
            d[:, GREENISH] += 1e3
        d[:, ACCENT] += accent
        d[:, STONE_LIGHT] += 0.0015
        d[np.ix_(brown[s:s + 4096], REDS)] += 1e3
        if ramps is not None:
            mask = np.ones(len(PAL), bool)
            mask[ramps] = False
            d[:, mask] += 1e3
        out[s:s + 4096] = d.argmin(1)
    return out.reshape(lab.shape[:-1])


def despeckle(idx, opaque, limit=0.11):
    """Single pixels that differ from a clear majority of their neighbours by a SMALL step (two near palette
    colours fighting over a flat surface) take the majority colour; a contrasting pixel (a glint, an eye, a
    rivet) is art and stays."""
    h, w = idx.shape
    out = idx.copy()
    for y in range(h):
        for x in range(w):
            if not opaque[y, x]:
                continue
            nb = [idx[yy, xx] for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)) if 0 <= yy < h and 0 <= xx < w and opaque[yy, xx]]
            if len(nb) < 3 or idx[y, x] in nb:
                continue
            vals, cnt = np.unique(nb, return_counts=True)
            top = vals[cnt.argmax()]
            if cnt.max() >= 3 and np.sqrt(((LAB_PAL[idx[y, x]] - LAB_PAL[top]) ** 2).sum()) < limit:
                out[y, x] = top
    return out


# ---- cut ------------------------------------------------------------------------------------------------------

def key_green(im):
    """RGBA array with the chroma green cleared (and green spill on the rim pulled out)."""
    a = np.array(im.convert('RGBA'))
    r, g, b = [a[..., i].astype(int) for i in range(3)]
    clear = (g > r * 1.25 + 20) & (g > b * 1.25 + 20)
    a[..., 3] = np.where(clear, 0, 255)
    # despill: a pixel that is still greener than both other channels is pulled to their mean
    spill = (~clear) & (g > np.maximum(r, b) + 12)
    a[..., 1] = np.where(spill, np.maximum(r, b), g)
    return a


def label(mask):
    """4-connected components of a boolean mask -> (labels, n). Small union-find over runs; no scipy."""
    h, w = mask.shape
    lab = np.zeros((h, w), int)
    parent = [0]

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    nxt = 1
    for y in range(h):
        row = mask[y]
        x = 0
        while x < w:
            if not row[x]:
                x += 1
                continue
            x0 = x
            while x < w and row[x]:
                x += 1
            ids = set()
            if y > 0:
                up = lab[y - 1, x0:x]
                ids = {find(v) for v in np.unique(up) if v}
            if ids:
                root = min(ids)
                for v in ids:
                    parent[v] = root
            else:
                root = nxt
                parent.append(nxt)
                nxt += 1
            lab[y, x0:x] = root
    roots = np.array([find(i) for i in range(nxt)])
    lab = roots[lab]
    ids = [v for v in np.unique(lab) if v]
    remap = np.zeros(nxt, int)
    for i, v in enumerate(ids, 1):
        remap[v] = i
    return remap[lab], len(ids)


def cut_sheet(path, rows, cols, n=None):
    """Objects of a sheet in reading order, as RGBA crops.

    The generator keeps the grid but not its margins, so the grid is measured from the art: column k's centre is
    x0 + ow/2 + k * pitch, with [x0, x1] the extent of all the art and ow the typical object width (rows alike).
    Every opaque blob goes to the cell nearest its centre; a cell's object is the union of its blobs (a necklace
    and its pendant, three knives, a wave and its bubbles). A blob spanning more than one cell (two icons that
    touch) is split pixel by pixel between the cells."""
    a = key_green(Image.open(path))
    h, w = a.shape[:2]
    small = np.array(Image.fromarray((a[..., 3] > 0).astype(np.uint8) * 255).resize((w // 2, h // 2), Image.NEAREST)) > 0
    lab, cnt = label(small)
    blobs = []
    for i in range(1, cnt + 1):
        ys, xs = np.nonzero(lab == i)
        if len(ys) >= 12:
            blobs.append((i, xs.min(), ys.min(), xs.max() + 1, ys.max() + 1, len(ys)))
    if not blobs:
        return [None] * (n or rows * cols)
    big = sorted(blobs, key=lambda b: -b[5])[:max(1, min(len(blobs), n or rows * cols))]
    ow = float(np.median([b[3] - b[1] for b in big]))
    oh = float(np.median([b[4] - b[2] for b in big]))
    x0, y0 = min(b[1] for b in blobs), min(b[2] for b in blobs)
    x1, y1 = max(b[3] for b in blobs), max(b[4] for b in blobs)
    px = (x1 - x0 - ow) / (cols - 1) if cols > 1 else 1e9
    py = (y1 - y0 - oh) / (rows - 1) if rows > 1 else 1e9
    col_of = lambda x: int(np.clip(np.round((x - x0 - ow / 2) / px), 0, cols - 1))
    row_of = lambda y: int(np.clip(np.round((y - y0 - oh / 2) / py), 0, rows - 1))
    cell = np.full(small.shape, -1, int)
    yy, xx = np.mgrid[0:small.shape[0], 0:small.shape[1]]
    for i, bx0, by0, bx1, by1, area in blobs:
        m = lab == i
        if (bx1 - bx0) > 1.5 * px or (by1 - by0) > 1.5 * py:
            # touching neighbours: every pixel to its own nearest cell
            rr = np.clip(np.round((yy - y0 - oh / 2) / py), 0, rows - 1).astype(int)
            cc = np.clip(np.round((xx - x0 - ow / 2) / px), 0, cols - 1).astype(int)
            cell[m] = (rr * cols + cc)[m]
        else:
            cell[m] = row_of((by0 + by1) / 2) * cols + col_of((bx0 + bx1) / 2)
    out = []
    for k in range(rows * cols):
        if n is not None and len(out) >= n:
            break
        ys, xs = np.nonzero(cell == k)
        if len(ys) == 0:
            out.append(None)
            continue
        bx0, by0, bx1, by1 = xs.min() * 2, ys.min() * 2, xs.max() * 2 + 2, ys.max() * 2 + 2
        crop = a[by0:by1, bx0:bx1].copy()
        own = np.repeat(np.repeat(cell[by0 // 2:by1 // 2, bx0 // 2:bx1 // 2] == k, 2, 0), 2, 1)
        crop[~own[:crop.shape[0], :crop.shape[1]]] = 0
        out.append(Image.fromarray(crop))
    return out


# ---- reduce ---------------------------------------------------------------------------------------------------

def reduce_icon(crop, W, H, margin=2, outline=True, gain=1.0, sat=1.0, allow_green=False, fit=None, sharpen=0.6,
                flip=None, stretch=1.0, rot=0, dx=0, dy=0, square=False, brown=1.0, tan=0.35, cool=1.0, steel=1.0, steel_hue=40.0, speckle=0.11, frame=False, ramps=None):
    """A hi-res RGBA crop -> W x H pixel art on the palette.

    The object is fitted (aspect kept, or stretched along its long axis by at most `stretch`) into the canvas
    minus `margin` (the ink outline lives in that budget), area-averaged per target pixel in linear light,
    un-sharp-masked a little (thin lights and darks survive the 10x reduction), mapped to the nearest palette
    colour, then ringed with ink where it meets transparency. `flip`: 'v' / 'h' before anything else; `rot`:
    degrees counter-clockwise (the sheet drew it lying the other way). `ramps`: palette indices the art may use
    (a material plan: iron on the night and steel ramps only).
    """
    if flip == 'v':
        crop = crop.transpose(Image.FLIP_TOP_BOTTOM)
    elif flip == 'h':
        crop = crop.transpose(Image.FLIP_LEFT_RIGHT)
    if rot:
        crop = crop.rotate(rot, expand=True, resample=Image.NEAREST)
    a = np.array(crop.convert('RGBA')).astype(float)
    ys, xs = np.nonzero(a[..., 3] > 0)
    a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    sh, sw = a.shape[:2]
    pad = margin + (1 if outline else 0)
    bw, bh = (fit or (W - 2 * pad, H - 2 * pad))
    k = min(bw / sw, bh / sh)
    kx = min(bw / sw, k * stretch)
    ky = min(bh / sh, k * stretch)
    tw, th = (bw, bh) if square else (max(1, round(sw * kx)), max(1, round(sh * ky)))  # square: a tile fills its canvas
    # premultiplied linear-light box filter
    lin = np.where(a[..., :3] / 255 <= 0.04045, a[..., :3] / 255 / 12.92, ((a[..., :3] / 255 + 0.055) / 1.055) ** 2.4)
    al = a[..., 3:4] / 255
    pm = np.concatenate([lin * al, al], -1)
    chans = [np.array(Image.fromarray(pm[..., i].astype(np.float32), 'F').resize((tw, th), Image.BOX)) for i in range(4)]
    cov = chans[3]
    rgb = np.stack(chans[:3], -1) / np.maximum(cov[..., None], 1e-6)
    opaque = cov >= 0.5
    if sharpen:
        # unsharp against a 3x3 mean of the opaque neighbourhood
        pad_rgb = np.pad(np.where(opaque[..., None], rgb, 0), ((1, 1), (1, 1), (0, 0)))
        pad_w = np.pad(opaque.astype(float), 1)
        acc = sum(pad_rgb[dy:dy + th, dx:dx + tw] for dy in range(3) for dx in range(3))
        cnt = sum(pad_w[dy:dy + th, dx:dx + tw] for dy in range(3) for dx in range(3))
        blur = acc / np.maximum(cnt[..., None], 1)
        rgb = np.clip(rgb + sharpen * (rgb - blur), 0, 1)
    srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.maximum(rgb, 0) ** (1 / 2.4) - 0.055) * 255
    if gain != 1.0 or sat != 1.0:
        grey = srgb.mean(-1, keepdims=True)
        srgb = np.clip((grey + (srgb - grey) * sat) * gain, 0, 255)
    if brown or tan or cool or steel:
        srgb = grade(srgb, brown, tan, cool, steel, steel_hue)
    idx = nearest(srgb, allow_green=allow_green, ramps=ramps)
    if speckle:
        idx = despeckle(idx, opaque, speckle)
    px = PAL[idx].astype(np.uint8)
    out = np.zeros((H, W, 4), np.uint8)
    ox, oy = (W - tw) // 2 + dx, (H - th) // 2 + dy
    out[oy:oy + th, ox:ox + tw, :3] = px
    out[oy:oy + th, ox:ox + tw, 3] = np.where(opaque, 255, 0)
    out[out[..., 3] == 0] = 0
    if outline:
        out = ink_outline(out)
    if frame:  # a square tile: its outermost ring is ink, whatever the sheet's corners looked like
        out[0, :] = out[-1, :] = out[:, 0] = out[:, -1] = (*INK, 255)
    return Image.fromarray(out)


def ink_outline(a):
    """Ink on every transparent pixel 4-adjacent to the silhouette (the house rule of the legacy icons)."""
    op = a[..., 3] > 0
    p = np.pad(op, 1)
    ring = (~op) & (p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:])
    a = a.copy()
    a[ring] = (*INK, 255)
    return a


# ---- review ---------------------------------------------------------------------------------------------------

CELL_BG = (28, 26, 37)      # stone[3]: the lit centre of an inventory cell
SHEET_BG = (11, 10, 16)


def contact(items, out, scale=3, cols=None, width=1900, label=True):
    """items: [(name, PIL RGBA)] -> a sheet showing each at 1x and at `scale` on a cell-coloured ground."""
    tiles = []
    for name, im in items:
        w, h = im.size
        t = Image.new('RGB', (w * scale + w + 12, max(h * scale, h) + (12 if label else 4)), SHEET_BG)
        d = ImageDraw.Draw(t)
        d.rectangle([2, 2, 2 + w * scale - 1, 2 + h * scale - 1], fill=CELL_BG)
        t.paste(im.resize((w * scale, h * scale), Image.NEAREST), (2, 2), im.resize((w * scale, h * scale), Image.NEAREST))
        d.rectangle([w * scale + 6, 2, w * scale + 6 + w - 1, 2 + h - 1], fill=CELL_BG)
        t.paste(im, (w * scale + 6, 2), im)
        if label:
            d.text((2, t.height - 11), name[:max(4, t.width // 6)], fill=(174, 158, 124))
        tiles.append(t)
    x = y = rowh = 0
    pos = []
    for t in tiles:
        if x + t.width > width and x > 0:
            x, y, rowh = 0, y + rowh + 4, 0
        pos.append((x, y))
        x += t.width + 4
        rowh = max(rowh, t.height)
    sheet = Image.new('RGB', (width, y + rowh + 4), SHEET_BG)
    for t, p in zip(tiles, pos):
        sheet.paste(t, p)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out)
    return sheet


# ---- commands -------------------------------------------------------------------------------------------------

def cmd_build(args):
    """BATCHES.json: { "family": "items", "batches": [ { "sheet": "raw/x/sheet.png", "grid": [4,4],
    "ids": [...], "sizes": {"id": [w,h]} | "size": [24,24], "opts": {...}, "per": {"id": {...}} } ] }"""
    spec = json.loads(Path(args.spec).read_text())
    root = Path(args.spec).parent
    out = Path(args.out)
    only = set(args.only.split(',')) if args.only else None
    done = []
    for b in spec['batches']:
        sheet = root / b['sheet']
        if not sheet.exists():
            print('skip (no sheet yet):', b['sheet'])
            continue
        if only and not (only & set(b['ids'])) and b.get('name') not in only:
            continue
        rows, cols = b['grid']
        crops = cut_sheet(sheet, rows, cols, len(b['ids']))
        fam = b.get('family', spec.get('family', 'items'))
        (out / fam).mkdir(parents=True, exist_ok=True)
        hi = root / 'crops' / fam
        hi.mkdir(parents=True, exist_ok=True)
        for id_, crop in zip(b['ids'], crops):
            if id_ in ('', '-'):
                continue
            if crop is None:
                print('MISSING object for', id_, 'in', b['sheet'])
                continue
            (hi / f'{id_}.png').parent.mkdir(parents=True, exist_ok=True)
            (out / fam / f'{id_}.png').parent.mkdir(parents=True, exist_ok=True)
            crop.save(hi / f'{id_}.png')
            size = b.get('sizes', {}).get(id_) or b.get('size') or [CELL, CELL]
            opts = {**spec.get('opts', {}), **b.get('opts', {}), **b.get('per', {}).get(id_, {})}
            im = reduce_icon(crop, size[0], size[1], **opts)
            im.save(out / fam / f'{id_}.png')
            done.append((id_, im))
    print(f'{len(done)} icons -> {out}')
    if args.review and done:
        contact(done, args.review)


# ---- pack -----------------------------------------------------------------------------------------------------

# family folder of the 1x directory -> (atlas, key prefix)
FAMILIES = {'item': ('items', 'item'), 'relic': ('relics', 'relic'), 'skill': ('skills', 'skill'), 'spell': ('skills', 'spell'),
            'status': ('small', 'status'), 'wound': ('small', 'wound'), 'mind': ('small', 'mind'), 'attr': ('small', 'attr'),
            'ui': ('small', 'ui'), 'portrait': ('small', 'portrait'), 'body': ('small', 'body')}


def save_png(im, path):
    """Palette PNG (index 0 transparent, then the v2 palette): a third of the RGBA size, the same pixels."""
    a = np.array(im.convert('RGBA'))
    idx = np.zeros(a.shape[:2], np.uint8)
    lut = {tuple(int(v) for v in c): i + 1 for i, c in enumerate(PAL)}
    op = a[..., 3] == 255
    cols, inv = np.unique(a[op][:, :3], axis=0, return_inverse=True)
    idx[op] = np.array([lut[tuple(int(v) for v in c)] for c in cols], np.uint8)[inv]
    out = Image.fromarray(idx, 'P')
    out.putpalette([0, 0, 0] + [int(v) for c in PAL for v in c])
    out.info['transparency'] = 0
    out.save(path, optimize=True, transparency=0)


def shelf_pack(items, width):
    """[(key, im)] -> (atlas, {key: (x, y, w, h)}): shelves by height, tallest first (stable for equal sizes)."""
    order = sorted(items, key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))
    x = y = rowh = 0
    pos = {}
    for key, im in order:
        if x + im.width > width and x > 0:
            x, y, rowh = 0, y + rowh, 0
        pos[key] = (x, y, im.width, im.height)
        x += im.width
        rowh = max(rowh, im.height)
    atlas = Image.new('RGBA', (width, y + rowh), (0, 0, 0, 0))
    for key, im in order:
        atlas.paste(im, pos[key][:2])
    return atlas, pos


def check_art(name, im):
    a = np.array(im.convert('RGBA'))
    if not np.isin(a[..., 3], [0, 255]).all():
        raise SystemExit(f'{name}: alpha not binary')
    pal = {tuple(int(v) for v in c) for c in PAL}
    bad = {tuple(int(v) for v in c) for c in a[a[..., 3] == 255][:, :3]} - pal
    if bad:
        raise SystemExit(f'{name}: {len(bad)} off-palette colours, e.g. {sorted(bad)[:3]}')


def cmd_pack(args):
    src, out = Path(args.src), Path(args.out) / 'icons'
    out.mkdir(parents=True, exist_ok=True)
    skip = set((args.skip or '').split(','))
    by_atlas = {}
    for fam, (atlas, prefix) in FAMILIES.items():
        for f in sorted((src / fam).glob('*.png')) if (src / fam).is_dir() else []:
            key = f'{prefix}/{f.stem}'
            if key in skip or fam in skip:
                continue
            im = Image.open(f).convert('RGBA')
            check_art(key, im)
            by_atlas.setdefault(atlas, []).append((key, im))
    icons, sheets = {}, {}
    for atlas, items in sorted(by_atlas.items()):
        img, pos = shelf_pack(items, 480 if atlas in ('items', 'relics') else 240)
        save_png(img, out / f'{atlas}.png')
        sheets[atlas] = f'{atlas}.png'
        for key, r in pos.items():
            icons[key] = [atlas, *r]
        print(f'{atlas}.png {img.size[0]}x{img.size[1]}: {len(items)} icons')
    doc = {'note': 'assets v2 icon atlases (scripts/assets/pack_icons.py pack); keys <family>/<id>, values [sheet, x, y, w, h]',
           'sheets': sheets, 'icons': dict(sorted(icons.items()))}
    (out / 'icons.json').write_text(json.dumps(doc, separators=(',', ':')).replace('],"', '],\n"').replace('"icons":{', '"icons":{\n') + '\n')
    print(f'{len(icons)} icons -> {out}/icons.json')


def cmd_small(args):
    """Render the hand-pixelled 12 px icons (icons_small/small.py) into the 1x directory."""
    sys.path.insert(0, str(HERE / 'icons_small'))
    import small
    ramps = [('stone', 11), ('bone', 8), ('blood', 8), ('rust', 8), ('flesh', 6), ('gold', 8), ('sick', 8), ('violet', 7), ('teal', 8),
             ('steel', 9), ('night', 10), ('frost', 3), ('ember', 3), ('crimson', 3)]
    start, at = {}, 0
    for n, l in ramps:
        start[n] = at
        at += l
    done = []
    for key, rows in small.ART.items():
        rows = [r.strip() for r in rows.strip().splitlines()]
        if len(rows) != 12 or any(len(r) != 12 for r in rows):
            raise SystemExit(f'{key}: not 12 x 12 ({[len(r) for r in rows]})')
        a = np.zeros((12, 12, 4), np.uint8)
        for y, r in enumerate(rows):
            for x, ch in enumerate(r):
                c = small.LEGEND[ch]
                if c:
                    a[y, x] = (*PAL[start[c[0]] + c[1]].astype(int), 255)
        f = Path(args.out) / f'{key}.png'
        f.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(a).save(f)
        done.append((key.split('/')[1], Image.fromarray(a)))
    print(f'{len(done)} hand-pixelled icons -> {args.out}')
    if args.review:
        contact(done, args.review, scale=8)


def cmd_sheet(args):
    src = Path(args.src)
    items = [(f.stem, Image.open(f).convert('RGBA')) for fam in args.families.split(',') for f in sorted((src / fam).glob('*.png'))]
    contact(items, args.out, scale=args.scale, width=args.width, label=not args.bare)
    print(f'{len(items)} icons -> {args.out}')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    b = sub.add_parser('build')
    b.add_argument('spec')
    b.add_argument('--out', required=True)
    b.add_argument('--only')
    b.add_argument('--review')
    b.set_defaults(fn=cmd_build)
    p = sub.add_parser('pack')
    p.add_argument('--src', required=True)
    p.add_argument('--out', default='assets/v2')
    p.add_argument('--skip', help='comma-separated families or keys to leave out (they stay legacy)')
    p.set_defaults(fn=cmd_pack)
    m = sub.add_parser('small')
    m.add_argument('--out', required=True)
    m.add_argument('--review')
    m.set_defaults(fn=cmd_small)
    c = sub.add_parser('sheet')
    c.add_argument('--src', required=True)
    c.add_argument('--families', required=True)
    c.add_argument('--out', required=True)
    c.add_argument('--scale', type=int, default=3)
    c.add_argument('--width', type=int, default=1900)
    c.add_argument('--bare', action='store_true')
    c.set_defaults(fn=cmd_sheet)
    args = ap.parse_args()
    args.fn(args)


if __name__ == '__main__':
    main()
