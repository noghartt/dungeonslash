#!/usr/bin/env python3
"""Hero view models of the v2 set (docs/ASSETS_V2.md §2.3): stills and video frames -> 1x screen layers -> sheet.

The view models are authored in SCREEN space: every frame is a 640x360 RGBA layer of the game frame (the hand hangs
from a bottom corner, the rest transparent). The packer crops the union of all frames of all clips to one cell
anchored at the corner, lays the clips out as rows, writes the emissive mask (flame and lit glass) and the JSON.

usage:
  pack_viewmodel.py still SRC OUT --cell C [--crop x0,y0,x1,y1] [--palette P]
      green-screen still -> 1x pixel art (fixed grid of C source px per pixel, grid phase searched, mode per cell)
  pack_viewmodel.py place SPRITE OUT --at X,Y [--extend left|right|bottom ...]
      put a 1x sprite on a transparent 640x360 screen layer at X,Y (its top-left)
  pack_viewmodel.py video MP4 OUTDIR [--fps N]
      extract the frames of a clip (ffmpeg) into OUTDIR/raw/
  pack_viewmodel.py frames RAWDIR OUTDIR --cell C [--colors-from PNG ...] [--extra-colors HEX,...]
      full-screen green video frames -> 1x 640x360 layers (one grid for all frames, palette restricted to the
      colours of the reference stills plus extras so frames stay stable)
  pack_viewmodel.py pack SPEC.json [--review DIR --backdrop PNG [--hud PNG]]
      assemble assets/v2/viewmodels/<id>/{sheet.png, sheet.emit.png, viewmodel.json} (+ per-clip contact sheets)
  pack_viewmodel.py review MODEL_DIR... --out DIR --backdrop PNG [--hud PNG]
      read the PACKED models back and play each clip over a game frame while the other hands idle (x2 GIFs)

SPEC.json (one per view model, scripts/assets/manifests/viewmodels/<id>.pack.json; frame paths relative to "root"):
  { "id": "lantern", "hand": "off", "corner": "bottom-left", "out": "assets/v2/viewmodels/lantern", "root": "...",
    "clips": {
      "idle":  { "frames": ["a.png", ...], "seq": [0, 1, [0, dx, dy], ...], "fps": 8, "loop": true,
                 "glint": [null, {"line": [x0,y0,x1,y1], "t": 0.4, "len": 16, "width": 8}, ...] },
      "slash": { ..., "impactFrame": 4, "smear": [null, ..., {"path": [[x,y],[cx,cy],[x,y]], "pivot": [x,y], "width": 30}] },
      "raise_light": { ..., "hold": true },
      "walk":  { "derive": {"clip": "idle", "frames": [...], "offsets": [[dx,dy], ...], "extend": ["left"]}, "fps": 10 } },
    "emissive": { "colors": ["#fff0a8", ...], "near": ["#fff0a8"], "rx": 24, "ry": 24, "dy": -1 },
    "light": { "color": "#ffb35c", "radius": 3, "flicker": 0.25, "kind": "lantern", "hero": true, "track": ["#fff0a8"] } }
  seq entries index "frames" (a [i, dx, dy] entry shifts that frame by whole pixels); smear / glint lists run along seq.
"""
import argparse, glob, json, os, subprocess, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
PALETTE = os.path.join(HERE, 'palette-v2.hex')
SCREEN_W, SCREEN_H = 640, 360


# ---- colour ---------------------------------------------------------------------------------------------------------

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


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


RAMP_SIZES = [('stone', 11), ('bone', 8), ('blood', 8), ('rust', 8), ('flesh', 6), ('gold', 8), ('sick', 8), ('violet', 7),
              ('teal', 8), ('steel', 9), ('night', 10), ('frost', 3), ('ember', 3), ('crimson', 3)]


def load_palette(path=PALETTE, ramps=None):
    """The v2 palette, or only some of its ramps: 'stone,rust,gold:3-7' (name or name:lo-hi, inclusive)."""
    hexes = open(path).read().split()
    if not ramps:
        return np.array([hex_rgb(h) for h in hexes], float)
    start, spans = 0, {}
    for name, n in RAMP_SIZES:
        spans[name] = (start, n); start += n
    keep = []
    for part in ramps.split(','):
        name, _, rng = part.partition(':')
        s, n = spans[name]
        lo, hi = (map(int, rng.split('-')) if rng else (0, n - 1))
        keep += hexes[s + lo:s + hi + 1]
    return np.array([hex_rgb(h) for h in keep], float)


def nearest_index(rgb, pal, chunk=1 << 18):
    """Index of the nearest palette colour (Oklab) for every pixel of an (..., 3) array."""
    lab_pal = srgb_to_oklab(pal)
    flat = rgb.reshape(-1, 3).astype(float)
    out = np.empty(len(flat), np.int32)
    for i in range(0, len(flat), chunk):
        lab = srgb_to_oklab(flat[i:i + chunk])
        out[i:i + chunk] = ((lab[:, None, :] - lab_pal[None]) ** 2).sum(-1).argmin(-1)
    return out.reshape(rgb.shape[:-1])


def green_key(rgb):
    r, g, b = rgb[..., 0].astype(int), rgb[..., 1].astype(int), rgb[..., 2].astype(int)
    # the flat #00FF00 ground and its spill on the edges
    return ((g > r + 40) & (g > b + 40)) | ((g > 150) & (r < 120) & (b < 120))


def despill(rgb):
    """Remove the green screen's spill from the subject's edges and motion-blurred parts (green never leads)."""
    out = rgb.astype(int).copy()
    cap = np.minimum(np.maximum(out[..., 0], out[..., 2]), (out[..., 0] + out[..., 2]) // 2 + 10)
    out[..., 1] = np.minimum(out[..., 1], cap)
    return out


def reduce_grid(idx, cell, ox=0.0, oy=0.0, n_colors=None):
    """Mode of palette indices (-1 = transparent) per cell of a fixed grid (cell size `cell`, phase ox/oy)."""
    H, W = idx.shape
    w = int(np.floor((W - ox) / cell)); h = int(np.floor((H - oy) / cell))
    ys = np.floor((np.arange(H) - oy) / cell).astype(int)
    xs = np.floor((np.arange(W) - ox) / cell).astype(int)
    valid = (ys[:, None] >= 0) & (ys[:, None] < h) & (xs[None, :] >= 0) & (xs[None, :] < w)
    cellid = (np.clip(ys, 0, h - 1)[:, None] * w + np.clip(xs, 0, w - 1)[None, :])
    k = (n_colors or int(idx.max()) + 1) + 1
    counts = np.zeros((h * w, k), np.int32)
    np.add.at(counts, (cellid[valid], idx[valid] + 1), 1)
    out = counts.argmax(1) - 1
    # a cell is opaque when at least ~45 % of it is subject (keeps thin blade edges, drops spill)
    opaque_share = 1 - counts[:, 0] / np.maximum(1, counts.sum(1))
    out = np.where(opaque_share >= 0.45, np.where(out < 0, (counts[:, 1:].argmax(1)), out), -1)
    return out.reshape(h, w)


def grid_phase(rgb, cell, steps=6):
    """Grid phase that best matches the source's own pixel blocks (least colour variance inside cells)."""
    lum = rgb.astype(float).mean(-1)
    best = (1e18, 0.0, 0.0)
    for oy in np.linspace(0, cell, steps, endpoint=False):
        for ox in np.linspace(0, cell, steps, endpoint=False):
            H, W = lum.shape
            ys = np.floor((np.arange(H) - oy) / cell).astype(int); xs = np.floor((np.arange(W) - ox) / cell).astype(int)
            # variance proxy: sum of squared differences between neighbours that fall in the same cell
            same_x = xs[1:] == xs[:-1]; same_y = ys[1:] == ys[:-1]
            dx = (np.diff(lum, axis=1) ** 2)[:, same_x].sum(); dy = (np.diff(lum, axis=0) ** 2)[same_y, :].sum()
            if dx + dy < best[0]:
                best = (dx + dy, float(ox), float(oy))
    return best[1], best[2]


def to_rgba(out, pal):
    h, w = out.shape
    img = np.zeros((h, w, 4), np.uint8)
    op = out >= 0
    img[op, :3] = pal[out[op]].astype(np.uint8); img[op, 3] = 255
    return img


def despeckle(img, passes=1):
    """Drop isolated single opaque pixels and fill single holes (video noise), keep everything else."""
    a = img[..., 3] > 0
    for _ in range(passes):
        p = np.pad(a, 1)
        n = sum(np.roll(np.roll(p, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)[1:-1, 1:-1]
        lonely = a & (n <= 1)
        hole = ~a & (n >= 7)
        img[lonely] = 0
        if hole.any():
            # fill a hole with the most common neighbour colour
            ys, xs = np.nonzero(hole)
            for y, x in zip(ys, xs):
                nb = [tuple(img[yy, xx]) for yy in range(max(0, y - 1), min(img.shape[0], y + 2))
                      for xx in range(max(0, x - 1), min(img.shape[1], x + 2)) if img[yy, xx, 3]]
                if nb:
                    img[y, x] = max(set(nb), key=nb.count)
        a = img[..., 3] > 0
    return img


# ---- commands -------------------------------------------------------------------------------------------------------

def cmd_still(a):
    pal = load_palette(a.palette, a.ramps)
    im = np.array(Image.open(a.src).convert('RGB'))
    if a.crop:
        x0, y0, x1, y1 = map(int, a.crop.split(','))
        im = im[y0:y1, x0:x1]
    key = green_key(im)
    idx = np.where(key, -1, nearest_index(im, pal))
    ox, oy = (0.0, 0.0) if a.no_phase else grid_phase(im, a.cell)
    out = reduce_grid(idx, a.cell, ox, oy, len(pal))
    img = to_rgba(out, pal)
    if a.despeckle:
        img = despeckle(img)
    Image.fromarray(img).save(a.out)
    used = len(np.unique(out[out >= 0]))
    print(f'{a.src} -> {img.shape[1]}x{img.shape[0]} (cell {a.cell}, phase {ox:.1f},{oy:.1f}), {used} colours')


def cmd_place(a):
    spr = Image.open(a.sprite).convert('RGBA')
    x, y = map(int, a.at.split(','))
    layer = Image.new('RGBA', (SCREEN_W, SCREEN_H), (0, 0, 0, 0))
    layer.paste(spr, (x, y), spr)
    arr = np.array(layer)
    for side in a.extend or []:
        arr = extend_edge(arr, side)
    Image.fromarray(arr).save(a.out)
    print(f'placed {a.sprite} at {x},{y} -> {a.out}')


def extend_edge(arr, side):
    """Continue a cut limb to the screen edge: repeat its outermost opaque row/column outward (a sleeve)."""
    al = arr[..., 3] > 0
    side, _, slope = side.partition(':')
    slope = float(slope or 0)  # px sideways per row (a diagonal arm: -1 runs down-left)
    if side == 'bottom':
        ys = np.nonzero(al.any(1))[0]
        if len(ys) and ys[-1] < SCREEN_H - 1:
            last = arr[ys[-1]].copy()
            for i, y in enumerate(range(ys[-1] + 1, SCREEN_H)):
                d = int(round((i + 1) * slope))
                row = np.zeros_like(last)
                if d >= 0:
                    row[d:] = last[:SCREEN_W - d] if d else last
                else:
                    row[:d] = last[-d:]
                arr[y] = row
    elif side in ('left', 'right'):
        xs = np.nonzero(al.any(0))[0]
        if not len(xs):
            return arr
        edge = xs[0] if side == 'left' else xs[-1]
        last = arr[:, edge].copy()
        cols = range(edge - 1, -1, -1) if side == 'left' else range(edge + 1, SCREEN_W)
        for i, x in enumerate(cols):
            d = int(round((i + 1) * slope))  # px down per column (a diagonal arm)
            col = np.zeros_like(last)
            if d >= 0:
                col[d:] = last[:SCREEN_H - d] if d else last
            else:
                col[:d] = last[-d:]
            arr[:, x] = np.where(arr[:, x, 3:4] > 0, arr[:, x], col)
    return arr


def cmd_compose(a):
    """Screen layers -> the image-to-video input: a region of the screen, nearest-upscaled, on flat #00FF00."""
    x0, y0, x1, y1 = map(int, a.region.split(','))
    acc = np.zeros((SCREEN_H, SCREEN_W, 4), np.uint8)
    for p in a.layers:
        im = np.array(Image.open(p).convert('RGBA'))
        m = im[..., 3] > 0
        acc[m] = im[m]
    reg = acc[y0:y1, x0:x1]
    k = a.scale
    big = np.repeat(np.repeat(reg, k, 0), k, 1)
    out = np.zeros(big.shape[:2] + (3,), np.uint8); out[:] = (0, 255, 0)
    m = big[..., 3] > 0
    out[m] = big[m, :3]
    Image.fromarray(out).save(a.out)
    print(f'region {x0},{y0}..{x1},{y1} x{k} -> {out.shape[1]}x{out.shape[0]} {a.out}')


def cmd_video(a):
    raw = os.path.join(a.outdir, 'raw')
    os.makedirs(raw, exist_ok=True)
    vf = f'fps={a.fps}' if a.fps else 'null'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', a.mp4, '-vf', vf, os.path.join(raw, 'f%03d.png')], check=True)
    print(f'{len(glob.glob(os.path.join(raw, "*.png")))} frames -> {raw}')


def cmd_frames(a):
    pal_all = load_palette(a.palette)
    if a.colors_from:
        keep = set()
        for p in a.colors_from:
            im = np.array(Image.open(p).convert('RGBA'))
            keep |= {tuple(c) for c in im[im[..., 3] > 0][:, :3]}
        for h in (a.extra_colors or '').split(','):
            if h:
                keep.add(hex_rgb(h))
        if a.exclude_ramps:
            keep -= {tuple(int(v) for v in c) for c in load_palette(a.palette, a.exclude_ramps)}
        pal = np.array(sorted(keep), float)
    else:
        pal = pal_all
    files = sorted(glob.glob(os.path.join(a.rawdir, '*.png')))
    os.makedirs(a.outdir, exist_ok=True)
    rx0, ry0, rx1, ry1 = map(int, a.region.split(',')) if a.region else (0, 0, SCREEN_W, SCREEN_H)
    for k, f in enumerate(files):
        im = np.array(Image.open(f).convert('RGB'))
        H, W, _ = im.shape
        cell = W / (rx1 - rx0) if a.cell is None else a.cell
        key = green_key(im)
        idx = np.where(key, -1, nearest_index(despill(im), pal))
        out = reduce_grid(idx, cell, 0.0, 0.0, len(pal))
        img = to_rgba(out, pal)
        if a.despeckle:
            img = despeckle(img)
        layer = np.zeros((SCREEN_H, SCREEN_W, 4), np.uint8)
        hh, ww = min(ry1 - ry0, img.shape[0]), min(rx1 - rx0, img.shape[1])
        layer[ry0:ry0 + hh, rx0:rx0 + ww] = img[:hh, :ww]
        for side in a.extend or []:
            layer = extend_edge(layer, side)
        Image.fromarray(layer).save(os.path.join(a.outdir, os.path.basename(f)))
    print(f'{len(files)} frames -> {a.outdir} ({len(pal)} colours)')


# ---- pack -----------------------------------------------------------------------------------------------------------

def emissive_mask(img, spec):
    """Flame and lit glass: the listed colours, within `radius` px of the brightest `near` cluster of the frame."""
    if not spec:
        return np.zeros(img.shape[:2], bool)
    rgb = img[..., :3]; op = img[..., 3] > 0
    cols = np.array([hex_rgb(c) for c in spec['colors']])
    hit = op & (rgb[..., None, :] == cols[None, None]).all(-1).any(-1)
    near = np.array([hex_rgb(c) for c in spec.get('near', [])]) if spec.get('near') else None
    if near is not None and len(near):
        core = op & (rgb[..., None, :] == near[None, None]).all(-1).any(-1)
        if core.any():
            cy, cx = flame_point(core)
            yy, xx = np.mgrid[:img.shape[0], :img.shape[1]]
            rx, ry = spec.get('rx', spec.get('radius', 30)), spec.get('ry', spec.get('radius', 30))
            hit &= ((xx - cx) / rx) ** 2 + ((yy - cy - spec.get('dy', 0)) / ry) ** 2 <= 1
        else:
            hit[:] = False
    return hit


def flame_point(core):
    """Centre of the largest cluster of `core` pixels (the flame), robust to stray bright pixels."""
    ys, xs = np.nonzero(core)
    if not len(ys):
        return None
    # densest 9x9 window
    H, W = core.shape
    c = np.pad(core.astype(np.int32), 5).cumsum(0).cumsum(1)
    s = c[9:, 9:] - c[:-9, 9:] - c[9:, :-9] + c[:-9, :-9]
    y, x = np.unravel_index(s.argmax(), s.shape)
    win = core[max(0, y - 6):y + 7, max(0, x - 6):x + 7]
    wy, wx = np.nonzero(win)
    return float(wy.mean() + max(0, y - 6)), float(wx.mean() + max(0, x - 6))


def cmd_pack(a):
    spec = json.load(open(a.spec))
    root = os.path.expanduser(spec.get('root', os.path.dirname(os.path.abspath(a.spec))))
    rel = lambda p: p if os.path.isabs(p) else os.path.join(root, p)
    corner = spec['corner']
    clips = spec['clips']
    layers = {}
    smears = {}
    for name, c in clips.items():
        if 'derive' in c:
            # a clip made from another one: its frames shifted by whole pixels (walk bob), the cut limb re-extended
            d = c['derive']
            src = layers[d['clip']]
            fr = []
            for i, (dx, dy) in zip(d['frames'], d['offsets']):
                f = shift(src[i], dx, dy)
                for side in d.get('extend', []):
                    f = extend_edge(f, side)
                fr.append(f)
            layers[name] = fr
            continue
        frames = [np.array(Image.open(rel(f)).convert('RGBA')) for f in c['frames']]
        seq = c.get('seq', list(range(len(frames))))
        fr = []
        for k, i in enumerate(seq):
            f = frames[i].copy() if isinstance(i, int) else shift(frames[i[0]], i[1], i[2])
            sm = (c.get('smear') or [None] * len(seq))[k] if k < len(c.get('smear') or []) else None
            gl = (c.get('glint') or [])[k] if k < len(c.get('glint') or []) else None
            if gl:
                f = draw_glint(f, gl)
            if sm:
                f, m = draw_smear(f, sm)
                smears[(name, k)] = m
            fr.append(f)
        layers[name] = fr
    # union bbox of every frame, extended to the corner
    allop = np.zeros((SCREEN_H, SCREEN_W), bool)
    for fr in layers.values():
        for f in fr:
            allop |= f[..., 3] > 0
    ys, xs = np.nonzero(allop)
    x0, x1, y0 = xs.min(), xs.max() + 1, ys.min()
    if corner == 'bottom-left':
        x0 = 0
    elif corner == 'bottom-right':
        x1 = SCREEN_W
    y1 = SCREEN_H
    fw, fh = int(x1 - x0), int(y1 - y0)
    ncol = max(len(fr) for fr in layers.values())
    sheet = np.zeros((fh * len(layers), fw * ncol, 4), np.uint8)
    emit = np.zeros_like(sheet)
    meta = {'id': spec['id'], 'hand': spec['hand'], 'corner': corner, 'file': 'sheet.png', 'emit': 'sheet.emit.png',
            'frameW': fw, 'frameH': fh, 'offsetX': 0, 'offsetY': 0, 'clips': {}}
    if 'deckLift' in spec:  # false: authored for the whole 640x360 frame, the HUD deck covers the sleeves (no lift)
        meta['deckLift'] = spec['deckLift']
    light = spec.get('light')
    track = {}
    for row, (name, fr) in enumerate(layers.items()):
        c = clips[name]
        info = {'row': row, 'frames': len(fr), 'fps': c['fps']}
        if c.get('loop'):
            info['loop'] = True
        if c.get('impactFrame') is not None:
            info['impactFrame'] = c['impactFrame']
        if c.get('hold'):
            info['hold'] = True
        meta['clips'][name] = info
        pts = []
        for col, f in enumerate(fr):
            cell = f[y0:y1, x0:x1]
            sheet[row * fh:(row + 1) * fh, col * fw:(col + 1) * fw] = cell
            em = emissive_mask(cell, spec.get('emissive'))
            if (name, col) in smears:
                em |= smears[(name, col)][y0:y1, x0:x1]
            e = cell.copy(); e[~em] = 0
            emit[row * fh:(row + 1) * fh, col * fw:(col + 1) * fw] = e
            if light and light.get('track'):
                tc = light['track'] if isinstance(light['track'], list) else [light['track']]
                tc = np.array([hex_rgb(c) for c in tc])
                core = (cell[..., 3] > 0) & (cell[..., None, :3] == tc[None, None]).all(-1).any(-1)
                p = flame_point(core)
                pts.append([round(p[1]), round(p[0])] if p else None)
        if pts:
            track[name] = pts
    out = spec['out'] if os.path.isabs(spec['out']) else os.path.join(os.getcwd(), spec['out'])
    os.makedirs(out, exist_ok=True)
    Image.fromarray(sheet).save(os.path.join(out, 'sheet.png'), optimize=True)
    if emit[..., 3].any():
        Image.fromarray(emit).save(os.path.join(out, 'sheet.emit.png'), optimize=True)
    else:
        meta.pop('emit')
    if light:
        # the light sits on the flame: a default point (the idle's first frame) and, per clip, one point per frame
        first = next((p for pts in track.values() for p in pts if p), light.get('at', [fw // 2, fh // 2]))
        L = {'x': first[0], 'y': first[1], 'color': light['color'], 'radius': light['radius'], 'flicker': light['flicker']}
        for k in ('kind', 'hero'):
            if light.get(k) is not None:
                L[k] = light[k]
        if track:
            L['track'] = {k: [p if p else first for p in v] for k, v in track.items()}
        meta['lights'] = [L]
    with open(os.path.join(out, 'viewmodel.json'), 'w') as f:
        f.write(json_compact(meta) + '\n')
    print(f'{spec["id"]}: {len(layers)} clips, frame {fw}x{fh} at screen x {x0}..{x1}, y {y0}..{y1} -> {out}')
    if a.review:
        review(spec, layers, (x0, y0, x1, y1), a.review, a.backdrop, a.hud, meta)


SMEAR_COLORS = ['#eef0f0', '#c6cacf', '#9aa0a9', '#9aa0a9', '#727985', '#535965']  # steel 8..4: rim -> inner


def draw_smear(img, sm):
    """A swept pixel smear (classic fast-blade arc) behind the blade, between two blade poses.

    sm = {"from": [hilt_x, hilt_y, tip_x, tip_y], "to": [...], "r": [0.45, 1.0], "fade": false}
    The arc covers the outer part (r) of the blade swept from `from` to `to`; the leading half is solid, the
    trailing half checker-dithered, the oldest quarter gone (`fade`: only a sparse remnant near the end pose).
    """
    H, W = img.shape[:2]
    if 'path' in sm:
        return draw_path_smear(img, sm)
    (ah, at), (bh, bt) = [(np.array(p[:2], float), np.array(p[2:], float)) for p in (sm['from'], sm['to'])]
    la, lb = np.linalg.norm(at - ah), np.linalg.norm(bt - bh)
    L = sm.get('len', max(la, lb))
    ga, gb = np.arctan2(*(at - ah)[::-1]), np.arctan2(*(bt - bh)[::-1])
    if sm.get('dir'):  # force the turning direction (+1 clockwise on screen, -1 counter-clockwise)
        d = (gb - ga) % (2 * np.pi)
        gb = ga + (d if sm['dir'] > 0 else d - 2 * np.pi)
    else:
        gb = ga + (gb - ga + np.pi) % (2 * np.pi) - np.pi
    r0, r1 = sm.get('r', [0.45, 1.0])
    t_cov = np.full((H, W), -1.0); r_cov = np.zeros((H, W))
    steps = int(max(40, abs(gb - ga) * L * 1.5))
    for t in np.linspace(0, 1, steps):
        h = ah + (bh - ah) * t
        g = ga + (gb - ga) * t
        # a crescent: full width at the leading end, tapering to the tip's rim at the trailing end
        rs = r1 - (r1 - r0) * t ** sm.get('taper', 0.8)
        for r in np.arange(rs, r1, 0.5 / L):
            x = int(round(h[0] + np.cos(g) * r * L)); y = int(round(h[1] + np.sin(g) * r * L))
            if 0 <= x < W and 0 <= y < H and t > t_cov[y, x]:
                t_cov[y, x] = t; r_cov[y, x] = (r - r0) / max(1e-6, r1 - r0)
    yy, xx = np.mgrid[:H, :W]
    on = t_cov >= 0
    lo = sm.get('min_t', 0.3)
    solid = t_cov >= sm.get('solid_t', 0.6)
    dith = (t_cov >= lo) & ~solid & ((xx + yy) % 2 == 0)
    keep = on & (solid | dith)
    if sm.get('fade'):
        keep = on & (t_cov >= sm.get('min_t', 0.6)) & ((xx + yy) % 2 == 0) & ((xx // 2 + yy) % 3 != 0)
    band = np.clip((1 - r_cov) * len(SMEAR_COLORS), 0, len(SMEAR_COLORS) - 1).astype(int)  # outer rim brightest
    if sm.get('fade'):
        band = np.clip(band + 1, 0, len(SMEAR_COLORS) - 1)
    cols = np.array([hex_rgb(c) for c in SMEAR_COLORS], np.uint8)
    out = img.copy()
    put = keep & (img[..., 3] == 0)  # behind the blade and arm
    out[put, :3] = cols[band[put]]; out[put, 3] = 255
    return out, put


def draw_glint(img, gl):
    """A glint sliding along a lit edge: the lit pixels near a line, in a window around `t` (0 hilt .. 1 tip), turn to
    the brightest steps of their hue (warm edge -> gold 7 / wax white, cold rim -> steel 7-8).

    gl = {"line": [x0, y0, x1, y1], "t": 0.4, "len": 14, "width": 3, "min_luma": 70}
    """
    out = img.copy()
    x0, y0, x1, y1 = gl['line']
    d = np.array([x1 - x0, y1 - y0], float); L = np.linalg.norm(d); u = d / L
    H, W = img.shape[:2]
    yy, xx = np.mgrid[:H, :W]
    px, py = xx - x0, yy - y0
    along = px * u[0] + py * u[1]
    across = np.abs(px * u[1] - py * u[0])
    win = np.abs(along - gl['t'] * L) <= gl.get('len', 14) / 2
    near = across <= gl.get('width', 3)
    rgb = img[..., :3].astype(int)
    luma = rgb @ np.array([0.3, 0.59, 0.11])
    lit = (img[..., 3] > 0) & (luma >= gl.get('min_luma', 70))
    hot = win & near & lit
    core = hot & (np.abs(along - gl['t'] * L) <= gl.get('len', 14) / 5)
    warm = rgb[..., 0] > rgb[..., 2]
    for m, wc, cc in ((hot & ~core, '#fff0a8', '#c6cacf'), (core, '#f5efda', '#eef0f0')):
        out[m & warm, :3] = hex_rgb(wc)
        out[m & ~warm, :3] = hex_rgb(cc)
    return out


def draw_path_smear(img, sm):
    """Smear along the blade tip's path: a quadratic curve P0 -> C -> P1 (P1 = the tip now), a crescent that is
    `width` px thick at the leading end and thins to nothing at the trailing end, filled toward `pivot` (the hilt).

    sm = {"path": [[x0, y0], [cx, cy], [x1, y1]], "pivot": [x, y], "width": 24, "fade": false}
    """
    H, W = img.shape[:2]
    P0, C, P1 = (np.array(p, float) for p in sm['path'])
    pv = np.array(sm['pivot'], float)
    wmax = sm.get('width', 24)
    t_cov = np.full((H, W), -1.0); d_cov = np.zeros((H, W))
    n = int(np.linalg.norm(P1 - P0) * 3 + 60)
    for t in np.linspace(0, 1, n):
        p = (1 - t) ** 2 * P0 + 2 * (1 - t) * t * C + t ** 2 * P1
        inward = pv - p
        inward /= max(1e-6, np.linalg.norm(inward))
        thick = wmax * t ** sm.get('taper', 1.2)
        for s in np.arange(0, max(1.0, thick), 0.5):
            q = p + inward * s
            x, y = int(round(q[0])), int(round(q[1]))
            if 0 <= x < W and 0 <= y < H and t > t_cov[y, x]:
                t_cov[y, x] = t; d_cov[y, x] = s / max(1.0, thick)
    yy, xx = np.mgrid[:H, :W]
    on = t_cov >= 0
    if sm.get('fade'):
        keep = on & (t_cov >= sm.get('min_t', 0.5)) & ((xx + yy) % 2 == 0)
    else:
        solid = t_cov >= sm.get('solid_t', 0.45)
        keep = on & (solid | ((t_cov >= sm.get('min_t', 0.15)) & ((xx + yy) % 2 == 0)))
    band = np.clip(d_cov * len(SMEAR_COLORS), 0, len(SMEAR_COLORS) - 1).astype(int)  # the tip's rim brightest
    if sm.get('fade'):
        band = np.clip(band + 2, 0, len(SMEAR_COLORS) - 1)
    cols = np.array([hex_rgb(c) for c in SMEAR_COLORS], np.uint8)
    out = img.copy()
    put = keep & (img[..., 3] == 0)
    out[put, :3] = cols[band[put]]; out[put, 3] = 255
    return out, put


def shift(img, dx, dy):
    out = np.zeros_like(img)
    H, W = img.shape[:2]
    ys, yd = (slice(0, H - dy), slice(dy, H)) if dy >= 0 else (slice(-dy, H), slice(0, H + dy))
    xs, xd = (slice(0, W - dx), slice(dx, W)) if dx >= 0 else (slice(-dx, W), slice(0, W + dx))
    out[yd, xd] = img[ys, xs]
    return out


def json_compact(o, ind=0):
    """JSON with one line per clip / light (readable diffs, small file)."""
    if isinstance(o, dict) and ind < 1:
        items = [f'  "{k}": {json_compact(v, ind + 1)}' for k, v in o.items()]
        return '{\n' + ',\n'.join(items) + '\n}'
    if isinstance(o, dict) and ind == 1 and any(isinstance(v, dict) for v in o.values()):
        items = [f'    "{k}": {json.dumps(v, separators=(", ", ": "))}' for k, v in o.items()]
        return '{\n' + ',\n'.join(items) + '\n  }'
    return json.dumps(o, separators=(', ', ': '))


def review(spec, layers, box, outdir, backdrop, hud, meta):
    """Each clip over a game frame (HUD on top, as in the game), x2 GIF + a contact sheet per clip."""
    os.makedirs(outdir, exist_ok=True)
    bg = np.array(Image.open(backdrop).convert('RGBA').resize((SCREEN_W, SCREEN_H), Image.LANCZOS)) if backdrop else \
        np.full((SCREEN_H, SCREEN_W, 4), (12, 16, 32, 255), np.uint8)
    hudimg = hudmask = None
    if hud:
        hudimg = np.array(Image.open(hud).convert('RGBA').resize((SCREEN_W, SCREEN_H), Image.LANCZOS))
        hudmask = (np.abs(hudimg[..., :3].astype(int) - bg[..., :3].astype(int)).sum(-1) > 40)
    for name, fr in layers.items():
        fps = meta['clips'][name]['fps']
        imgs = []
        for f in fr:
            o = bg.copy()
            m = f[..., 3] > 0
            o[m] = f[m]
            if hudmask is not None:
                o[hudmask] = hudimg[hudmask]
            imgs.append(Image.fromarray(o).convert('RGB').resize((SCREEN_W * 2, SCREEN_H * 2), Image.NEAREST))
        imgs[0].save(os.path.join(outdir, f'{spec["id"]}_{name}.gif'), save_all=True, append_images=imgs[1:],
                     duration=int(1000 / fps), loop=0)
        # contact sheet: the frames at 1x, 3 per row (under 2000 px)
        cols = min(3, len(imgs)); rows = (len(imgs) + cols - 1) // cols
        sh = Image.new('RGB', (cols * SCREEN_W, rows * SCREEN_H))
        for i, im in enumerate(imgs):
            sh.paste(im.resize((SCREEN_W, SCREEN_H), Image.NEAREST), ((i % cols) * SCREEN_W, (i // cols) * SCREEN_H))
        sh.save(os.path.join(outdir, f'{spec["id"]}_{name}_sheet.png'))
    print(f'review -> {outdir}')


def load_model(d):
    meta = json.load(open(os.path.join(d, 'viewmodel.json')))
    sheet = np.array(Image.open(os.path.join(d, meta['file'])).convert('RGBA'))
    fw, fh = meta['frameW'], meta['frameH']
    x = meta.get('offsetX', 0) if meta['corner'] == 'bottom-left' else SCREEN_W - fw - meta.get('offsetX', 0)
    y = SCREEN_H - fh - meta.get('offsetY', 0)
    def frame(clip, k):
        c = meta['clips'][clip]
        return sheet[c['row'] * fh:(c['row'] + 1) * fh, k * fw:(k + 1) * fw]
    return meta, frame, (x, y)


def cmd_review(a):
    """Read the PACKED models back (sheet + json) and play every clip of each over a game frame while the other hands
    idle, HUD on top: <out>/<id>_<clip>.gif (x2) — the check that the pack is what the runtime will draw."""
    models = [load_model(d) for d in a.models]
    os.makedirs(a.out, exist_ok=True)
    bg = np.array(Image.open(a.backdrop).convert('RGBA').resize((SCREEN_W, SCREEN_H), Image.LANCZOS))
    hudimg = hudmask = None
    if a.hud:
        hudimg = np.array(Image.open(a.hud).convert('RGBA').resize((SCREEN_W, SCREEN_H), Image.LANCZOS))
        hudmask = np.abs(hudimg[..., :3].astype(int) - bg[..., :3].astype(int)).sum(-1) > 40
    tick = 1000 / 24

    def at(meta, clip, t_ms):
        c = meta['clips'][clip]
        k = int(t_ms * c['fps'] / 1000)
        return k % c['frames'] if c.get('loop') else min(k, c['frames'] - 1)

    for mi, (meta, frame, (mx, my)) in enumerate(models):
        for clip, c in meta['clips'].items():
            shared = clip if clip == 'walk' else 'idle'  # the other hands walk along, else idle
            dur = c['frames'] * 1000 / c['fps'] + (0 if c.get('loop') else 400)
            if c.get('loop'):  # a whole number of every loop on screen, so the GIF loops seamlessly
                for m2, _, _ in models:
                    c2 = m2['clips'].get(clip if m2 is meta else shared)
                    if c2 and c2.get('loop'):
                        dur = np.lcm(int(round(dur)), int(round(c2['frames'] * 1000 / c2['fps'])))
            imgs = []
            for i in range(int(dur / tick)):
                t = i * tick
                o = bg.copy()
                for mj, (m2, f2, (x2, y2)) in enumerate(models):
                    cl = clip if mj == mi else (shared if shared in m2['clips'] else 'idle')
                    f = f2(cl, at(m2, cl, t))
                    m = f[..., 3] > 0
                    sub = o[y2:y2 + f.shape[0], x2:x2 + f.shape[1]]
                    sub[m] = f[m]
                if hudmask is not None:
                    o[hudmask] = hudimg[hudmask]
                imgs.append(Image.fromarray(o).convert('RGB').resize((SCREEN_W * a.scale, SCREEN_H * a.scale), Image.NEAREST))
            name = os.path.join(a.out, f'{meta["id"]}_{clip}.gif')
            imgs[0].save(name, save_all=True, append_images=imgs[1:], duration=round(tick), loop=0)
            print(name, len(imgs), 'frames')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('still'); s.add_argument('src'); s.add_argument('out'); s.add_argument('--cell', type=float, required=True)
    s.add_argument('--crop'); s.add_argument('--palette', default=PALETTE); s.add_argument('--no-phase', action='store_true')
    s.add_argument('--despeckle', action='store_true'); s.add_argument('--ramps')
    s = sub.add_parser('place'); s.add_argument('sprite'); s.add_argument('out'); s.add_argument('--at', required=True)
    s.add_argument('--extend', action='append')
    s = sub.add_parser('video'); s.add_argument('mp4'); s.add_argument('outdir'); s.add_argument('--fps', type=int)
    s = sub.add_parser('frames'); s.add_argument('rawdir'); s.add_argument('outdir'); s.add_argument('--cell', type=float)
    s.add_argument('--colors-from', action='append'); s.add_argument('--extra-colors'); s.add_argument('--palette', default=PALETTE)
    s.add_argument('--despeckle', action='store_true'); s.add_argument('--region'); s.add_argument('--extend', action='append')
    s.add_argument('--exclude-ramps', help='drop these ramps from the colours (e.g. teal,sick: spill shows up as them)')
    s = sub.add_parser('compose'); s.add_argument('out'); s.add_argument('layers', nargs='+'); s.add_argument('--region', required=True)
    s.add_argument('--scale', type=int, default=3)
    s = sub.add_parser('review'); s.add_argument('models', nargs='+'); s.add_argument('--out', required=True)
    s.add_argument('--backdrop', required=True); s.add_argument('--hud'); s.add_argument('--scale', type=int, default=2)
    s = sub.add_parser('pack'); s.add_argument('spec'); s.add_argument('--review'); s.add_argument('--backdrop'); s.add_argument('--hud')
    a = ap.parse_args()
    {'still': cmd_still, 'place': cmd_place, 'compose': cmd_compose, 'video': cmd_video, 'frames': cmd_frames,
     'pack': cmd_pack, 'review': cmd_review}[a.cmd](a)


if __name__ == '__main__':
    main()
