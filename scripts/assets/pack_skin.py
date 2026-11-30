#!/usr/bin/env python3
"""The UI skin of assets v2 (owner: icons-ui): assets/v2/ui/{ui.json,skin.png}, read by src/render/v2/icons.ts and
shown by src/ui/art (`--ds-skin-*`). Every v2 frame keeps the SLICES of the procedural frame it replaces and every
image its size, so the theme's box model never changes; the art is

  * cut from two generated sheets (Codex gpt-image-2, on chroma green): window frames (iron, stone, bone,
    parchment, blood, the grand modal frame) and widgets (slot socket, grid cell, portrait frame, wax seal,
    corner bracket, tooltip frame, dividers, button plate), reduced so that their corner ornament is exactly the
    slice, their centres replaced by a calm tiling fill that text can sit on;
  * states (hover, pressed, valid, invalid, rarity lines…) derived on the palette's ramps;
  * the smallest pieces (bars, inputs, header, scroll bar) are the procedural geometry on the v2 colour plan:
    cold indigo iron (the `night` ramp) instead of grey steel, the v2 accent ramps in the meters;
  * the empty-slot ghosts are the silhouettes of the v2 item icons.

usage (repository root):
  nix develop -c node scripts/assets/dump_legacy_skin.mjs LEGACY_DIR
  /tmp/ppa-venv/bin/python scripts/assets/pack_skin.py --frames u1/sheet.png --widgets u2/sheet.png \
      --legacy LEGACY_DIR --items 1X_DIR/item [--out assets/v2] [--review review.png]
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

import pack_icons as P

PAL = P.PAL.astype(np.uint8)
RAMPS = [('stone', 11), ('bone', 8), ('blood', 8), ('rust', 8), ('flesh', 6), ('gold', 8), ('sick', 8), ('violet', 7), ('teal', 8),
         ('steel', 9), ('night', 10), ('frost', 3), ('ember', 3), ('crimson', 3)]
START, LEN = {}, {}
_at = 0
for _n, _l in RAMPS:
    START[_n], LEN[_n] = _at, _l
    _at += _l
RAMP_OF = [n for n, l in RAMPS for _ in range(l)]
STEP_OF = [i for n, l in RAMPS for i in range(l)]
LUT = {tuple(int(v) for v in c): i for i, c in enumerate(PAL)}


def col(name, i):
    return tuple(int(v) for v in PAL[START[name] + max(0, min(LEN[name] - 1, i))])


INK = col('stone', 0)


def rgba(c):
    return (*c, 255)


def new(w, h, fill=None):
    a = np.zeros((h, w, 4), np.uint8)
    if fill is not None:
        a[:] = rgba(fill)
    return a


def index_of(a):
    """palette index per pixel (-1 where transparent)."""
    out = np.full(a.shape[:2], -1, int)
    for y, x in zip(*np.nonzero(a[..., 3])):
        out[y, x] = LUT[tuple(int(v) for v in a[y, x, :3])]
    return out


def remap(a, fn, mask=None):
    """Recolour on the ramps: fn(ramp, step) -> (ramp, step) | None (keep)."""
    out = a.copy()
    idx = index_of(a)
    for y, x in zip(*np.nonzero(idx >= 0)):
        if mask is not None and not mask[y, x]:
            continue
        r = fn(RAMP_OF[idx[y, x]], STEP_OF[idx[y, x]])
        if r is not None:
            out[y, x, :3] = col(*r)
    return out


def shift(a, d, mask=None, only=None):
    return remap(a, lambda r, s: (r, s + d) if (only is None or r in only) else None, mask)


def swap(a, table, mask=None):
    """table: {ramp: (ramp2, delta)}; steps are scaled between ramps of different length."""
    def fn(r, s):
        if r not in table:
            return None
        r2, d = table[r]
        return (r2, round(s * (LEN[r2] - 1) / (LEN[r] - 1)) + d)
    return remap(a, fn, mask)


def rect_line(a, inset, c, sides='tblr'):
    h, w = a.shape[:2]
    out = a.copy()
    if 't' in sides:
        out[inset, inset:w - inset] = rgba(c)
    if 'b' in sides:
        out[h - 1 - inset, inset:w - inset] = rgba(c)
    if 'l' in sides:
        out[inset:h - inset, inset] = rgba(c)
    if 'r' in sides:
        out[inset:h - inset, w - 1 - inset] = rgba(c)
    return out


def hashn(x, y, seed):
    v = (x * 374761393 + y * 668265263 + seed * 2147483647) & 0xffffffff
    v = ((v ^ (v >> 13)) * 1274126177) & 0xffffffff
    return ((v ^ (v >> 16)) & 0xffff) / 65535.0


def speckle(base, light, dark, seed, pl=0.08, pd=0.05):
    """A calm tiling fill: one colour with sparse lighter and darker pixels (text sits on it)."""
    def fn(x, y):
        n = hashn(x, y, seed)
        return light if n < pl else dark if n > 1 - pd else base
    return fn


def ramps(*names):
    """Palette indices of these ramps (`stone:0-5` = a part of one)."""
    out = []
    for n in names:
        name, _, part = n.partition(':')
        lo, hi = (int(v) for v in part.split('-')) if part else (0, LEN[name] - 1)
        out += list(range(START[name] + lo, START[name] + hi + 1))
    return out


# material plans: what a generated piece may be painted with (the generator's iron drifts violet and pink)
IRON_PLAN = ramps('stone:0-3', 'night', 'steel')
BRASS_PLAN = ramps('stone:0-3', 'night', 'steel', 'gold', 'rust')
BONE_PLAN = ramps('stone:0-3', 'night:0-3', 'bone', 'rust:0-4')
PARCH_PLAN = ramps('stone:0-2', 'bone', 'rust')
BLOOD_PLAN = ramps('stone:0-3', 'night', 'steel', 'blood', 'crimson')


def reduce(crop, w, h, **kw):
    o = dict(margin=0, outline=False, square=True, fit=(w, h), speckle=0.09, ramps=IRON_PLAN)
    o.update(kw)
    return np.array(P.reduce_icon(crop, w, h, **o))


def lum(a):
    return a[..., 0] * 0.3 + a[..., 1] * 0.5 + a[..., 2] * 0.2


def nine(crop, n, c, fill, band=None, keep=28, **kw):
    """A generated square frame -> an n x n border-image source with slice c: the frame reduced to n, every
    pixel inside the band that is as dark as the frame's own centre replaced by the tiling `fill` (period n-2c,
    phase at the slice), so the edge slices and the centre carry one continuous calm ground."""
    a = reduce(crop, n, n, **kw)
    t = n - 2 * c
    if band is None:  # the band ends where the middle column turns as dark as the centre
        mid = lum(a)[:, n // 2]
        centre = lum(a)[n // 2 - 2:n // 2 + 2, n // 2 - 2:n // 2 + 2].mean()
        band = next((y for y in range(1, n // 2) if mid[y] <= centre + 6 and mid[y + 1] <= centre + 6), c)
    centre_l = lum(a)[n // 2 - 3:n // 2 + 3, n // 2 - 3:n // 2 + 3].max()
    for y in range(band, n - band):
        for x in range(band, n - band):
            corner = (x < c or x >= n - c) and (y < c or y >= n - c)
            if corner and lum(a[y:y + 1, x:x + 1])[0, 0] > centre_l + keep:
                continue  # ornament reaching into the field
            a[y, x] = rgba(fill((x - c) % t, (y - c) % t))
    return a


def straighten(a, c, rivet=True):
    """Make the four edge slices straight bars: every row of the top / bottom edge (every column of the left /
    right edge) takes its most common colour between the corners, so the tile repeats without dashes; the rivet
    in the middle of each edge is kept (a 3 x 3 patch of the generated art)."""
    n = a.shape[0]
    src = a.copy()
    mid = n // 2

    def mode(v):
        cols, cnt = np.unique(v.reshape(-1, 4), axis=0, return_counts=True)
        return cols[cnt.argmax()]
    for i in range(c):
        a[i, c:n - c] = mode(src[i, c + 2:n - c - 2])
        a[n - 1 - i, c:n - c] = mode(src[n - 1 - i, c + 2:n - c - 2])
        a[c:n - c, i] = mode(src[c + 2:n - c - 2, i])
        a[c:n - c, n - 1 - i] = mode(src[c + 2:n - c - 2, n - 1 - i])
    if rivet:
        b = c // 2
        for cy, cx in ((b - 1, mid), (n - 1 - b + 1, mid), (mid, b - 1), (mid, n - 1 - b + 1)):
            a[cy - 1:cy + 2, cx - 1:cx + 2] = src[cy - 1:cy + 2, cx - 1:cx + 2]
    return a


def tile_centre(a, c, fill):
    """Replace the centre of a 9-slice source by the fill (frames that are all field: buttons, slots)."""
    n_h, n_w = a.shape[:2]
    for y in range(c, n_h - c):
        for x in range(c, n_w - c):
            a[y, x] = rgba(fill(x - c, y - c))
    return a


def flip2(a):
    return a[::-1, ::-1].copy()


def silhouette(item, k):
    """Empty-slot ghost: the item's silhouette at 1/k, carved into the plate (dark upper-left edge, lit lower-right)."""
    on_full = np.array(item.convert('RGBA'))[..., 3] > 0
    ys, xs = np.nonzero(on_full)
    on_full = on_full[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = -(-on_full.shape[0] // k), -(-on_full.shape[1] // k)
    pad = np.zeros((h * k, w * k), bool)
    pad[:on_full.shape[0], :on_full.shape[1]] = on_full
    on = pad.reshape(h, k, w, k).sum((1, 3)) * 2 >= k * k
    g = new(w + 2, h + 2)
    at = lambda x, y: 0 <= x < w and 0 <= y < h and on[y, x]
    for y in range(h):
        for x in range(w):
            if not at(x, y):
                continue
            c = col('stone', 0) if (not at(x, y - 1) or not at(x - 1, y)) else col('night', 3) if (not at(x, y + 1) or not at(x + 1, y)) else col('night', 1)
            g[y + 1, x + 1] = rgba(c)
    return g


GHOSTS = {'head': ('iron_sallet', 2), 'chest': ('plate_cuirass', 2), 'hands': ('plate_gauntlets', 2), 'legs': ('plate_greaves', 2),
          'feet': ('worn_boots', 2), 'neck': ('rosary', 2), 'medallion': ('medallion_of_saints', 2), 'ring1': ('iron_band', 2),
          'ring2': ('signet_ring', 2), 'mainHand': ('rusted_shortsword', 1), 'offHand': ('kite_shield', 2), 'belt': ('leather_belt', 2),
          'backpack': ('satchel', 2), 'pouch': ('reliquary_pouch', 2), 'scroll': ('scroll_pyre', 2), 'prosthetic-arm': ('hook_hand', 2),
          'prosthetic-leg': ('peg_leg', 2), 'prosthetic-eye': ('glass_eye', 2), 'belt-slot': ('blood_vial', 2)}

RARITY = {'common': ('bone', 4), 'magic': ('teal', 6), 'rare': ('gold', 6), 'cursed': ('violet', 6), 'relic': ('rust', 7)}

# cold indigo iron instead of grey steel; the stone darks stay
IRON = {'steel': ('night', 0)}

BARS = {  # fill profile top -> bottom (7 rows), back profile, glint
    'hp': ([('crimson', 1), ('crimson', 1), ('crimson', 0), ('blood', 4), ('blood', 4), ('blood', 3), ('blood', 2)], ('blood', 0), ('crimson', 2)),
    'essence': ([('teal', 7), ('teal', 6), ('teal', 5), ('teal', 5), ('teal', 4), ('teal', 3), ('teal', 2)], ('teal', 0), ('frost', 2)),
    'stress': ([('violet', 6), ('violet', 5), ('violet', 5), ('violet', 4), ('violet', 4), ('violet', 3), ('violet', 2)], ('violet', 0), ('violet', 6)),
    'xp': ([('gold', 6), ('gold', 5), ('gold', 5), ('gold', 4), ('gold', 4), ('gold', 3), ('gold', 2)], ('gold', 0), ('gold', 7)),
    'light': ([('ember', 2), ('ember', 2), ('ember', 1), ('ember', 1), ('gold', 4), ('ember', 0), ('gold', 2)], ('rust', 0), ('gold', 7)),
    'atb': ([('bone', 6), ('bone', 5), ('bone', 5), ('bone', 4), ('bone', 4), ('bone', 3), ('bone', 2)], ('night', 1), ('bone', 7)),
}


def bar_strip(kind, part, h):
    prof, back, glint = BARS[kind]
    g = new(8, h)
    for y in range(h):
        if part == 'fill':
            g[y, :] = rgba(col(*prof[min(len(prof) - 1, y * len(prof) // h)]))
        else:  # a dark glass tube: darker in the middle, a faint lower lip
            g[y, :] = rgba(col(back[0], back[1] + (1 if y == 0 or y >= h - 1 else 0)))
    if part == 'fill' and h > 3:
        g[1, 2:4] = rgba(col(*glint))
        g[h - 2, 6] = rgba(col(*prof[-1]))
    return g


def build(args):
    frames_src = dict(zip(['panel-iron', 'panel-stone', 'panel-bone', 'panel-parchment', 'panel-blood', 'modal'], P.cut_sheet(args.frames, 2, 3)))
    widgets = dict(zip(['slot', 'cell', 'portrait', 'seal', 'corner', 'tooltip', 'divider', 'divider-bone', 'button'], P.cut_sheet(args.widgets, 3, 3)))
    legacy_meta = json.loads((Path(args.legacy) / 'meta.json').read_text())

    def legacy(name):
        m = legacy_meta[name]
        return np.fromfile(Path(args.legacy) / f'{name}.rgba', dtype=np.uint8).reshape(m['h'], m['w'], 4).copy()

    frames, images = {}, {}
    night = lambda i: col('night', i)
    stone = lambda i: col('stone', i)
    field = speckle(night(1), night(2), night(0), 7, 0.025, 0.02)

    # ---- window frames (size, slice, band: the frame's own thickness inside the slice) ---------------------------
    frames['panel-iron'] = straighten(nine(frames_src['panel-iron'], 44, 8, field, band=5, gain=1.2), 8)
    frames['panel'] = frames['panel-iron']
    frames['panel-stone'] = nine(frames_src['panel-stone'], 42, 8, speckle(night(1), night(2), stone(1), 11, 0.025, 0.02), band=7, gain=1.1)
    frames['panel-bone'] = nine(frames_src['panel-bone'], 46, 9, speckle(stone(1), night(1), stone(0), 13, 0.035, 0.03), band=6, ramps=BONE_PLAN)
    parch = reduce(frames_src['panel-parchment'], 48, 48, tan=0.9, ramps=PARCH_PLAN)
    pf = speckle(col('bone', 5), col('bone', 6), col('bone', 4), 17, 0.05, 0.04)
    for y in range(5, 43):
        for x in range(5, 43):
            parch[y, x] = rgba(pf(x - 6, y - 6))
    frames['panel-parchment'] = parch
    frames['panel-blood'] = nine(frames_src['panel-blood'], 46, 8, speckle(col('blood', 1), col('blood', 2), col('blood', 0), 19, 0.025, 0.02), band=6, ramps=BLOOD_PLAN)
    frames['modal'] = nine(frames_src['modal'], 54, 12, speckle(stone(1), night(1), stone(0), 23, 0.035, 0.03), band=7, ramps=BRASS_PLAN)

    # ---- widgets -------------------------------------------------------------------------------------------------
    slot = shift(reduce(widgets['slot'], 30, 30), -2)
    slot = tile_centre(slot, 5, speckle(stone(1), night(1), stone(0), 29, 0.02, 0.02))
    frames['slot'] = slot
    frames['slot-hover'] = rect_line(tile_centre(shift(slot, 1), 5, lambda x, y: night(1)), 4, col('gold', 3))
    frames['slot-valid'] = rect_line(slot, 4, col('sick', 5))
    frames['slot-invalid'] = rect_line(slot, 4, col('crimson', 0))
    blocked = shift(slot, -1)
    for y in range(5, 25):
        for x in range(5, 25):
            if (x + y) % 4 == 0:
                blocked[y, x] = rgba(night(2))
    frames['slot-blocked'] = blocked

    cell = reduce(widgets['cell'], 24, 24)
    cell[1:23, 1:23] = rgba(stone(1))
    for y in range(1, 23):
        for x in range(1, 23):
            cell[y, x] = rgba(speckle(stone(1), night(1), stone(1), 31, 0.035, 0)(x, y))
    cell[0, :] = cell[:, 0] = rgba(night(2))
    cell[23, :] = cell[:, 23] = rgba(INK)
    for x, y in ((2, 2), (21, 2), (2, 21), (21, 21)):
        cell[y, x] = rgba(night(3))
    images['cell'] = cell

    def cell_state(fill, line):
        c = cell.copy()
        c[1:23, 1:23] = rgba(fill)
        return rect_line(c, 1, line)
    images['cell-hover'] = cell_state(night(1), col('gold', 3))
    images['cell-valid'] = cell_state(col('sick', 1), col('sick', 5))
    images['cell-invalid'] = cell_state(col('blood', 1), col('crimson', 0))
    occ = cell.copy()
    occ[1:23, 1:23] = rgba(night(1))
    for x, y in ((2, 2), (21, 2), (2, 21), (21, 21)):
        occ[y, x] = rgba(night(3))
    images['cell-occupied'] = occ

    tip = reduce(widgets['tooltip'], 36, 36, ramps=BONE_PLAN)
    tip = tile_centre(tip, 5, lambda x, y: stone(0))
    # the generated line is bone: recolour it per rarity (the plain tooltip keeps the bone line, a step down)
    frames['tooltip'] = shift(tip, -1, only={'bone'})
    for r, (ramp_, step) in RARITY.items():
        frames[f'tooltip-{r}'] = swap(tip, {'bone': (ramp_, step - LEN[ramp_] + 1), 'flesh': (ramp_, step - LEN[ramp_] + 1)})

    btn = reduce(widgets['button'], 36, 16)
    plate = lambda base: speckle(base, base, base, 0)
    btn = tile_centre(btn, 4, lambda x, y: night(2))
    frames['btn'] = btn
    frames['btn-hover'] = rect_line(tile_centre(shift(btn, 1), 4, lambda x, y: night(3)), 3, col('gold', 3))
    frames['btn-pressed'] = tile_centre(shift(flip2(btn), -1), 4, lambda x, y: night(1))
    frames['btn-disabled'] = tile_centre(swap(shift(btn, -2), {'night': ('stone', 0), 'steel': ('stone', 0)}), 4, lambda x, y: stone(2))
    red = {'night': ('blood', 0), 'steel': ('blood', 0), 'stone': ('blood', -1)}
    prim = tile_centre(swap(btn, red), 4, lambda x, y: col('blood', 4))
    prim = rect_line(prim, 1, col('gold', 4), 'tl')
    prim = rect_line(prim, 1, col('gold', 2), 'br')
    frames['btn-primary'] = prim
    frames['btn-primary-hover'] = rect_line(tile_centre(prim.copy(), 4, lambda x, y: col('crimson', 0)), 1, col('gold', 6))
    frames['btn-primary-pressed'] = tile_centre(flip2(prim), 4, lambda x, y: col('blood', 3))
    danger = tile_centre(swap(btn, red), 4, lambda x, y: col('blood', 2))
    frames['btn-danger'] = danger
    frames['btn-danger-hover'] = rect_line(tile_centre(danger.copy(), 4, lambda x, y: col('blood', 3)), 3, col('crimson', 1))
    frames['btn-selected'] = rect_line(rect_line(tile_centre(btn.copy(), 4, lambda x, y: night(3)), 1, col('gold', 5)), 2, col('gold', 3))

    tab = btn[:12].copy()
    frames['tab'] = tile_centre_open(shift(tab, -1), night(1))
    frames['tab-hover'] = tile_centre_open(tab.copy(), night(2))
    act = tile_centre_open(shift(tab, 1), night(3))
    act[1, 2:-2] = rgba(col('gold', 5))
    frames['tab-active'] = act

    seal = reduce(widgets['seal'], 13, 13, sharpen=0.9, ramps=ramps('stone:0-2', 'blood', 'crimson'))
    images['seal'] = seal
    for r, (ramp_, step) in RARITY.items():
        d = step - 6
        images[f'seal-{r}'] = swap(seal, {'blood': (ramp_, d), 'crimson': (ramp_, d + 1)})
    images['corner'] = swap(legacy('corner'), IRON)  # (the generated bracket is mush at 9 px)
    for name, src in (('divider', widgets['divider']), ('divider-bone', widgets['divider-bone'])):
        rod = np.array(src.convert('RGBA'))
        ys, xs = np.nonzero(rod[..., 3])
        rod = rod[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        hh, ww = rod.shape[:2]
        # the shaft between the knobs (a plain run left of the centre stud) -> the 16 x 5 tile; a knob -> the 7 x 7 cap
        shaft = Image.fromarray(rod[:, int(ww * 0.22):int(ww * 0.38)])
        tile = new(16, 5)
        plan = BONE_PLAN if 'bone' in name else IRON_PLAN
        thin = np.array(P.reduce_icon(shaft, 16, 3, margin=0, outline=False, square=True, fit=(16, 3), ramps=plan))
        tile[1:4] = thin
        tile[0, :] = tile[4, :] = 0
        images[name] = tile
        knob = Image.fromarray(rod[:, :hh])
        images[f'{name}-cap'] = np.array(P.reduce_icon(knob, 7, 7, margin=0, outline=False, fit=(7, 7), sharpen=1.0, ramps=plan))

    for size in (32, 48, 64):
        images[f'portrait-frame-{size}'] = reduce(widgets['portrait'], size, size, ramps=BRASS_PLAN)

    # ---- the smallest pieces: the procedural geometry on the v2 colour plan ----------------------------------------
    for name in ('panel-dark', 'panel-plain', 'header', 'bar', 'input', 'well'):
        frames[name] = swap(legacy(name), IRON)
    for name in ('bar-notch', 'scroll-thumb', 'scroll-track'):
        images[name] = swap(legacy(name), IRON)
    bands = legacy('light-bands')
    images['light-bands'] = swap(bands, {'rust': ('rust', 0), 'gold': ('gold', 0)})
    for kind in BARS:
        for suffix, h in (('', 7), ('-tall', 9), ('-thin', 4)):
            images[f'bar-{kind}-fill{suffix}'] = bar_strip(kind, 'fill', h)
            images[f'bar-{kind}-back{suffix}'] = bar_strip(kind, 'back', h)

    # ---- ghosts: silhouettes of the v2 item icons -------------------------------------------------------------------
    for gid, (item, k) in GHOSTS.items():
        f = Path(args.items) / f'{item}.png'
        if f.exists():
            images[f'ghost-{gid}'] = silhouette(Image.open(f), k)

    # ---- check against the procedural skin, pack -------------------------------------------------------------------
    doc_frames, doc_images, tiles = {}, {}, []
    for name, a in frames.items():
        m = legacy_meta[name]
        tb, lr = m['slice'][0] + m['slice'][2], m['slice'][1] + m['slice'][3]
        if a.shape[0] <= tb or a.shape[1] <= lr:
            raise SystemExit(f'{name}: {a.shape[1]}x{a.shape[0]} leaves no centre for slices {m["slice"]}')
        tiles.append((f'f:{name}', Image.fromarray(a)))
    for name, a in images.items():
        m = legacy_meta.get(name)
        if m and not name.startswith('ghost-') and (a.shape[1], a.shape[0]) != (m['w'], m['h']):
            raise SystemExit(f'{name}: {a.shape[1]}x{a.shape[0]}, the procedural image is {m["w"]}x{m["h"]}')
        tiles.append((f'i:{name}', Image.fromarray(a)))
    for key, im in tiles:
        P.check_art(key, im)
    seen, uniq, alias = {}, [], {}
    for key, im in tiles:  # identical pictures share a rectangle (panel = panel-iron)
        sig = (im.size, im.tobytes())
        if sig in seen:
            alias[key] = seen[sig]
        else:
            seen[sig] = key
            uniq.append((key, im))
    atlas, pos = P.shelf_pack(uniq, 256)
    out = Path(args.out) / 'ui'
    out.mkdir(parents=True, exist_ok=True)
    P.save_png(atlas, out / 'skin.png')
    for key, _ in tiles:
        r = ['skin', *pos[alias.get(key, key)]]
        name = key[2:]
        if key.startswith('f:'):
            m = legacy_meta[name]
            doc_frames[name] = {'at': r, 'slice': m['slice'], 'fill': m['fill'], 'repeat': m['repeat'], 'pad': m['pad']}
        else:
            doc_images[name] = r
    doc = {'note': 'assets v2 UI skin (scripts/assets/pack_skin.py); frames keep the slices of the procedural frames, images their sizes',
           'sheets': {'skin': 'skin.png'}, 'frames': doc_frames, 'images': doc_images}
    (out / 'ui.json').write_text(json.dumps(doc, indent=1) + '\n')
    print(f'skin.png {atlas.size[0]}x{atlas.size[1]}: {len(doc_frames)} frames, {len(doc_images)} images -> {out}')
    if args.review:
        review(frames, images, legacy_meta, args.review)


def tile_centre_open(a, c):
    """A tab (open bottom, slices 4 4 0 4): the field runs to the bottom edge."""
    a[4:, 4:-4] = rgba(c)
    return a


def draw_nine(dst, a, sl, x, y, w, h, fill=True):
    """Paint a 9-slice the way CSS border-image `repeat` does (tiles from the area's start; good enough to review)."""
    t, r, b, l = sl
    sh, sw = a.shape[:2]

    def put(dx, dy, src):
        hh, ww = src.shape[:2]
        if hh <= 0 or ww <= 0:
            return
        m = src[..., 3] > 0
        dst[dy:dy + hh, dx:dx + ww][m] = src[m]

    def tiled(dx, dy, ww, hh, src):
        th, tw = src.shape[:2]
        if th <= 0 or tw <= 0:
            return
        for yy in range(0, hh, th):
            for xx in range(0, ww, tw):
                put(dx + xx, dy + yy, src[:min(th, hh - yy), :min(tw, ww - xx)])
    if fill:
        tiled(x + l, y + t, w - l - r, h - t - b, a[t:sh - b, l:sw - r])
    tiled(x + l, y, w - l - r, t, a[:t, l:sw - r])
    tiled(x + l, y + h - b, w - l - r, b, a[sh - b:, l:sw - r])
    tiled(x, y + t, l, h - t - b, a[t:sh - b, :l])
    tiled(x + w - r, y + t, r, h - t - b, a[t:sh - b, sw - r:])
    put(x, y, a[:t, :l])
    put(x + w - r, y, a[:t, sw - r:])
    put(x, y + h - b, a[sh - b:, :l])
    put(x + w - r, y + h - b, a[sh - b:, sw - r:])


def review(frames, images, meta, path, scale=3):
    W, H = 640, 1200
    dst = np.zeros((H, W, 4), np.uint8)
    dst[:] = rgba(col('stone', 1))
    x = y = 6
    rowh = 0

    def place(w, h):
        nonlocal x, y, rowh
        if x + w > W - 6:
            x, y, rowh = 6, y + rowh + 6, 0
        at = (x, y)
        x += w + 6
        rowh = max(rowh, h)
        return at
    sizes = {'panel-iron': (96, 60), 'panel-stone': (96, 60), 'panel-bone': (96, 60), 'panel-parchment': (96, 60), 'panel-blood': (96, 60), 'modal': (110, 70),
             'panel-dark': (40, 24), 'panel-plain': (40, 24), 'header': (120, 22), 'bar': (60, 9), 'input': (60, 16), 'well': (40, 24)}
    for name, a in frames.items():
        if name == 'panel':
            continue
        w, h = sizes.get(name, (60, 20) if name.startswith(('btn', 'tab')) else (44, 44) if name.startswith('slot') else (70, 40))
        px, py = place(w, h)
        draw_nine(dst, a, meta[name]['slice'], px, py, w, h, meta[name]['fill'])
    for name, a in images.items():
        h, w = a.shape[:2]
        rep = 6 if name.startswith('bar-') and 'notch' not in name else 3 if name in ('divider', 'divider-bone', 'scroll-thumb', 'scroll-track') else 2 if name.startswith('cell') else 1
        vert = name.startswith('scroll')
        px, py = place(w * (1 if vert else rep), h * (rep if vert or name.startswith('cell') else 1))
        for j in range(rep if vert or name.startswith('cell') else 1):
            for i in range(1 if vert else rep):
                m = a[..., 3] > 0
                dst[py + j * h:py + j * h + h, px + i * w:px + i * w + w][m] = a[m]
    out = Image.fromarray(dst[:y + rowh + 6]).convert('RGB')
    out = out.resize((out.width * scale, out.height * scale), Image.NEAREST)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    out.save(path)
    print('review ->', path, out.size)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--frames', required=True)
    ap.add_argument('--widgets', required=True)
    ap.add_argument('--legacy', required=True)
    ap.add_argument('--items', required=True)
    ap.add_argument('--out', default='assets/v2')
    ap.add_argument('--review')
    build(ap.parse_args())
