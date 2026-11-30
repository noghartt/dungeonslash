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
  pack_viewmodel.py straighten SRC OUT --pivot X,Y --to X,Y (--below X0,Y0,X1,Y1 | --poly "x,y ...") --ycut Y
      a sword drawn with its hilt bent at the fist: turn the blade of the hi-res source until its axis runs through
      the pommel (blade, guard, grip and pommel on one line), before `still`
  pack_viewmodel.py blade SPRITE OUT --root X,Y --tip X,Y [--half W] [--rim-lit HEX]
      redraw a straight blade on the 1x sprite: straight edges, a straight taper, one unbroken rim per edge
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
            em = None
            if isinstance(i, dict):  # a frame made in code: moved, turned, with drawn effects (see build_frame)
                f, em = build_frame(frames, i, k, spec)
            else:
                f = frames[i].copy() if isinstance(i, int) else shift(frames[i[0]], i[1], i[2])
            sm = (c.get('smear') or [None] * len(seq))[k] if k < len(c.get('smear') or []) else None
            gl = (c.get('glint') or [])[k] if k < len(c.get('glint') or []) else None
            if gl:
                f = draw_glint(f, gl)
            if sm:
                f, m = draw_smear(f, sm)
                em = m if em is None else (em | m)
            if em is not None and em.any():
                smears[(name, k)] = em
            fr.append(f)
        layers[name] = fr
    # union bbox of every frame, extended to the corner
    allop = np.zeros((SCREEN_H, SCREEN_W), bool)
    for fr in layers.values():
        for f in fr:
            allop |= f[..., 3] > 0
    ys, xs = np.nonzero(allop)
    x0, x1, y0 = xs.min(), xs.max() + 1, ys.min()
    if corner.endswith('-left'):
        x0 = 0
    elif corner.endswith('-right'):
        x1 = SCREEN_W
    y1 = SCREEN_H
    if corner.startswith('top'):  # hangs from the top edge (a brow coming down): the frame ends at its lowest ink
        y0, y1 = 0, ys.max() + 1
    fw, fh = int(x1 - x0), int(y1 - y0)
    # a centred model keeps its place: the runtime centres the frame, offsetX moves it back where it was drawn
    off_x = int(x0) - int(np.floor((SCREEN_W - fw) / 2 + 0.5)) if corner.endswith('-center') else 0
    ncol = max(len(fr) for fr in layers.values())
    sheet = np.zeros((fh * len(layers), fw * ncol, 4), np.uint8)
    emit = np.zeros_like(sheet)
    meta = {'id': spec['id'], 'hand': spec['hand'], 'corner': corner, 'file': 'sheet.png', 'emit': 'sheet.emit.png',
            'frameW': fw, 'frameH': fh, 'offsetX': off_x, 'offsetY': 0, 'clips': {}}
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
        if c.get('mirrored'):  # frames painted for the other hand and flipped (true or frame indices): the runtime
            info['mirrored'] = c['mirrored']  # turns their light (src/render/scenes/fp/v2-view-art.ts)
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
    save = save_indexed if spec.get('indexed') else (lambda a, p: Image.fromarray(a).save(p, optimize=True))
    save(sheet, os.path.join(out, 'sheet.png'))
    if emit[..., 3].any():
        save(emit, os.path.join(out, 'sheet.emit.png'))
    else:
        meta.pop('emit')
        if os.path.exists(os.path.join(out, 'sheet.emit.png')):
            os.remove(os.path.join(out, 'sheet.emit.png'))
    if light and light.get('fixed'):
        # screen points -> frame points
        light = dict(light, fixed={k: [[x - int(x0), y - int(y0)] for x, y in v] for k, v in light['fixed'].items()})
    if light:
        # the light sits on the flame: a default point (the idle's first frame) and, per clip, one point per frame
        first = next((p for pts in track.values() for p in pts if p), light.get('at', [fw // 2, fh // 2]))
        L = {'x': first[0], 'y': first[1], 'color': light['color'], 'radius': light['radius'], 'flicker': light['flicker']}
        for k in ('kind', 'hero'):
            if light.get(k) is not None:
                L[k] = light[k]
        if light.get('fixed'):  # a light that does not ride a flame colour: its own points per clip (frame pixels)
            first = light['fixed'].get('idle', [[fw // 2, fh // 2]])[0]
            L['x'], L['y'] = first
            track = {k: v for k, v in light['fixed'].items()}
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


# ---- frames made in code (viewmodels2): keyframed transforms of a layer and drawn effects --------------------------------
#
# A seq entry may be an object instead of an index:
#   {"f": 2,                      the frame (index into "frames") it starts from
#    "rot": -12, "pivot": [x, y],  turn it (degrees, clockwise on screen) about a screen point (scale2x x2, nearest,
#                                  centre sample: RotSprite-like, no new colours)
#    "dx": 0, "dy": 8,             then shift it by whole pixels
#    "extend": ["right", ...],     then continue the cut limb to the screen edge again (as `place --extend`)
#    "glint": {...},               a glint along a lit edge, as the "glint" list does
#    "behind": {"f": 0, ...},      another layer (same object form) drawn UNDER this one (an arm crossing a weapon)
#    "glow": {"colors": [..], "shift": 1, "box": [x0, y0, x1, y1]}   those colours a step brighter/darker on
#                                  their ramp (a pulse), only inside the box (emissive)
#    "flame": {"base": [x, y], "h": 30, "w": 7, "phase": 0, "clear": [x0, y0, x1, y1], "clear_colors": [..]}
#                                  a drawn flame of tongues (emissive) after clearing the still's own flame
#    "flash": {"at": [x, y], "r": 16, "dir": deg, "seed": 1}  a muzzle flash (emissive)
#    "smoke": {"at": [x, y], "r": 10, "age": 0..1, "seed": 1}    a dithered smoke puff, drifting up
#    "streak": {"tip": [x, y], "to": [x, y], "width": 8, "fade": false}  thrust speed lines behind a point
#    "orb": {"at": [x, y], "r": 6, "ramp": "violet", "seed": 1}   a crackling orb of light (emissive)
#    "smear": {...},               a swept arc as the "smear" list does
#    "parts": [{"box": [x0, y0, x1, y1], "rot": 4, "pivot": [x, y], "dx": 0, "dy": 0}, ...]
#                                  move only what lies in a box (a censer swinging under the fist, a jaw)
#    "recolor": {"from": "violet", "to": "gold"}   a ramp's colours mapped onto another ramp (a spell's element)
#    "extend_runs": true,          continue every limb cut by the lowest row to the bottom edge, run by run (two arms)
#    "hide": true}                 an empty frame (the hand is away)

RAMP_INDEX = {}


def _ramps():
    if not RAMP_INDEX:
        hexes = open(PALETTE).read().split()
        start = 0
        for name, n in RAMP_SIZES:
            for i in range(n):
                RAMP_INDEX[hex_rgb(hexes[start + i])] = (name, i, [hex_rgb(h) for h in hexes[start:start + n]])
            start += n
    return RAMP_INDEX


def ramp_rgb(name, i):
    hexes = open(PALETTE).read().split()
    start = 0
    for nm, n in RAMP_SIZES:
        if nm == name:
            return hex_rgb(hexes[start + max(0, min(n - 1, i))])
        start += n
    raise KeyError(name)


def scale2x(img):
    """EPX / Scale2x on an RGBA array (exact colours, smooth diagonals)."""
    H, W = img.shape[:2]
    key = img.view(np.uint32).reshape(H, W) if img.flags['C_CONTIGUOUS'] else np.ascontiguousarray(img).view(np.uint32).reshape(H, W)
    p = np.pad(key, 1, mode='edge')
    A, B, C, D, E = p[:-2, 1:-1], p[1:-1, 2:], p[1:-1, :-2], p[2:, 1:-1], p[1:-1, 1:-1]
    # A up, B right, C left, D down
    e0 = np.where((C == A) & (C != D) & (A != B), A, E)
    e1 = np.where((A == B) & (A != C) & (B != D), B, E)
    e2 = np.where((D == C) & (D != B) & (C != A), C, E)
    e3 = np.where((B == D) & (B != A) & (D != C), D, E)
    out = np.zeros((H * 2, W * 2), np.uint32)
    out[0::2, 0::2], out[0::2, 1::2], out[1::2, 0::2], out[1::2, 1::2] = e0, e1, e2, e3
    return out.view(np.uint8).reshape(H * 2, W * 2, 4)


def rotate_layer(img, deg, pivot):
    """Turn a layer about a screen point (clockwise on screen for deg > 0) the RotSprite way, without new colours."""
    if not deg:
        return img.copy()
    big = scale2x(scale2x(np.ascontiguousarray(img)))
    k = 4
    H, W = img.shape[:2]
    th = np.deg2rad(deg)
    c, s = np.cos(th), np.sin(th)
    yy, xx = np.mgrid[0:H, 0:W]
    # sample the 4x upscale at the centre of each output pixel, rotated back
    px, py = (xx + 0.5) - pivot[0], (yy + 0.5) - pivot[1]
    sx = (c * px + s * py + pivot[0]) * k
    sy = (-s * px + c * py + pivot[1]) * k
    ix, iy = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (ix >= 0) & (ix < W * k) & (iy >= 0) & (iy < H * k)
    out = np.zeros_like(img)
    out[ok] = big[iy[ok], ix[ok]]
    out[out[..., 3] < 255] = 0
    return out


def draw_flame(img, fl):
    """A torch flame of curved tongues from a fuel bed at `base` (screen px), `h` tall: emissive."""
    import math
    from PIL import ImageDraw
    out = img.copy()
    if fl.get('clear'):
        x0, y0, x1, y1 = fl['clear']
        cols = np.array([hex_rgb(c) for c in fl.get('clear_colors', [])]) if fl.get('clear_colors') else None
        reg = out[y0:y1, x0:x1]
        hit = reg[..., 3] > 0
        if cols is not None:
            hit &= (reg[..., None, :3] == cols[None, None]).all(-1).any(-1)
        reg[hit] = 0
    layer = Image.new('RGBA', (img.shape[1], img.shape[0]), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x, y = fl['base']
    H = fl.get('h', 30); Wd = fl.get('w', 6.0)
    t = fl.get('phase', 0) * math.pi / 4

    def tongue(dx, h, w, start, tip, outer, inner, core=None):
        for i in range(int(h)):
            q = i / h
            cx = x + dx + tip * q * q + math.sin(start + t - q * 5) * w * q * (1 - q) * 2
            radius = max(.1, w * (1 - q) ** .78 * (.50 + .60 * math.sin(min(1, q * 2) * math.pi * .78)))
            left, right = round(cx - radius), round(cx + radius)
            d.line((left, y - i, right, y - i), fill=outer)
            if right - left >= 2:
                d.line((left + 1, y - i, right - 1, y - i), fill=inner)
            if core and right - left >= 5 and q < .55:
                d.line((left + 3, y - i, right - 3, y - i), fill=core)

    k = H / 16.0
    tongue(-3 * k, H * .62 + 2 * k * math.sin(t), Wd * .7, 1, (-3 + 2 * math.cos(t)) * k, '#c42f27', '#e8462a')
    tongue(2.5 * k, H * .8 + 2 * k * math.cos(t), Wd * .82, 3, 4 * k * math.sin(t + 1), '#e8462a', '#ff7a36')
    tongue(0, H + 2 * k * math.sin(t), Wd, 0, 3 * k * math.cos(t), '#ff7a36', '#eba52e', '#f8cf58')
    tongue(-.5 * k, H * .6 + 1.7 * k * math.cos(t), Wd * .62, 1, 2 * k * math.sin(t), '#f8cf58', '#fff0a8', '#f5efda')
    for j in range(fl.get('embers', 3)):
        n = (fl.get('phase', 0) + 3 * j) % 8
        if n < 6:
            ex = x + (-1 if j % 2 else 1) * (4 + 2 * n + j) * k / 2
            ey = y - H * .7 - n * 2.5 * k - j * 3
            d.point((round(ex), round(ey)), fill='#ffb35c' if n < 3 else '#e8462a')
    fla = np.array(layer)
    m = fla[..., 3] > 0
    out[m] = fla[m]
    return out, m


def draw_glow(img, gl):
    """Shift the listed colours (inside `box`) along their ramps by `shift` steps: a pulse of what glows."""
    rx = _ramps()
    out = img.copy()
    x0, y0, x1, y1 = gl.get('box', [0, 0, img.shape[1], img.shape[0]])
    reg = out[y0:y1, x0:x1]
    cols = [hex_rgb(c) for c in gl['colors']]
    mask = np.zeros(img.shape[:2], bool)
    for col in cols:
        hit = (reg[..., 3] > 0) & (reg[..., :3] == col).all(-1)
        if not hit.any():
            continue
        name, i, ramp = rx[col]
        new = ramp[max(0, min(len(ramp) - 1, i + gl.get('shift', 1)))]
        reg[hit, :3] = new
        mask[y0:y1, x0:x1] |= hit
    return out, mask


def _rng(seed):
    return np.random.default_rng(seed)


def draw_flash(img, fl):
    """A muzzle flash: a white-gold core and ember spikes thrown along `dir` (degrees, 0 = right, 90 = down)."""
    H, W = img.shape[:2]
    out = img.copy()
    cx, cy = fl['at']; r = fl.get('r', 16); a0 = np.deg2rad(fl.get('dir', -90))
    g = _rng(fl.get('seed', 1))
    yy, xx = np.mgrid[:H, :W]
    dx, dy = xx - cx, yy - cy
    dist = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx)
    # spikes: a few rays, the longest along the barrel
    rays = [(a0, 1.0)] + [(a0 + g.uniform(-1.3, 1.3), g.uniform(.35, .7)) for _ in range(6)]
    reach = np.zeros((H, W))
    for a, L in rays:
        da = np.angle(np.exp(1j * (ang - a)))
        reach = np.maximum(reach, r * L * np.clip(1 - np.abs(da) / 0.32, 0, 1))
    body = r * 0.42 * (1 + 0.6 * np.clip(np.cos(ang - a0), 0, 1))
    lvl = np.maximum(reach, body)
    on = dist <= lvl
    q = np.where(lvl > 0, dist / np.maximum(lvl, 1e-6), 1)
    cols = [hex_rgb(c) for c in ('#f5efda', '#fff0a8', '#f8cf58', '#ffb35c', '#ff7a36', '#e8462a')]
    band = np.clip((q * len(cols)).astype(int), 0, len(cols) - 1)
    m = on
    out[m, :3] = np.array(cols, np.uint8)[band[m]]; out[m, 3] = 255
    return out, m


def draw_smoke(img, sm):
    """A dithered puff of pale smoke that rises and thins with `age` (0..1), behind nothing: drawn over."""
    H, W = img.shape[:2]
    out = img.copy()
    g = _rng(sm.get('seed', 3))
    cx, cy = sm['at']; r = sm.get('r', 10); age = sm.get('age', 0.3)
    yy, xx = np.mgrid[:H, :W]
    m = np.zeros((H, W), bool)
    for _ in range(5):
        ox, oy = g.uniform(-r, r) * (0.5 + age), g.uniform(-r, 0) * (0.5 + age) - age * r * 1.5
        rr = r * (0.45 + 0.5 * age) * g.uniform(0.6, 1.0)
        m |= np.hypot(xx - (cx + ox), yy - (cy + oy)) <= rr
    dith = ((xx + yy) % 2 == 0) if age < 0.5 else (((xx + yy) % 2 == 0) & ((xx // 2 + yy) % 3 != 0))
    m &= dith
    out[m, :3] = hex_rgb('#8f8892') if age < 0.5 else hex_rgb('#736c78'); out[m, 3] = 255
    return out


def draw_streak(img, st):
    """Thrust speed lines: dithered steel streaks from `tip` back toward `to`, behind the subject (emissive)."""
    H, W = img.shape[:2]
    out = img.copy()
    t0 = np.array(st['tip'], float); t1 = np.array(st['to'], float)
    d = t1 - t0; L = np.linalg.norm(d); u = d / L; n = np.array([-u[1], u[0]])
    wd = st.get('width', 8)
    m = np.zeros((H, W), bool); band = np.zeros((H, W), int)
    g = _rng(st.get('seed', 5))
    for j, off in enumerate(np.linspace(-wd / 2, wd / 2, st.get('lines', 4))):
        ln = L * g.uniform(0.45, 1.0)
        for s in np.arange(0, ln, 0.5):
            p = t0 + u * s + n * off
            x, y = int(round(p[0])), int(round(p[1]))
            if 0 <= x < W and 0 <= y < H and img[y, x, 3] == 0:
                q = s / ln
                if st.get('fade') and (x + y) % 2:
                    continue
                if q > 0.6 and (x + y) % 2:
                    continue
                m[y, x] = True; band[y, x] = min(len(SMEAR_COLORS) - 1, int(q * len(SMEAR_COLORS)) + (2 if st.get('fade') else 0))
    cols = np.array([hex_rgb(c) for c in SMEAR_COLORS], np.uint8)
    out[m, :3] = cols[band[m]]; out[m, 3] = 255
    return out, m


def draw_orb(img, ob):
    """A crackling orb of light: a hot core, a ramp of its colour and a few sparks (emissive)."""
    H, W = img.shape[:2]
    out = img.copy()
    cx, cy = ob['at']; r = ob.get('r', 6); ramp = ob.get('ramp', 'violet')
    g = _rng(ob.get('seed', 7))
    yy, xx = np.mgrid[:H, :W]
    dist = np.hypot(xx - cx, yy - cy)
    wob = 1 + 0.18 * np.sin(np.arctan2(yy - cy, xx - cx) * 5 + ob.get('seed', 7))
    on = dist <= r * wob
    n = dict(RAMP_SIZES)[ramp]
    q = np.clip(dist / np.maximum(r * wob, 1e-6), 0, 1)
    m = on.copy()
    for yv, xv in zip(*np.nonzero(on)):
        qq = q[yv, xv]
        col = hex_rgb('#f5efda') if qq < 0.3 else ramp_rgb(ramp, n - 1 - int((qq - 0.3) / 0.7 * 3))
        out[yv, xv, :3] = col; out[yv, xv, 3] = 255
    for _ in range(ob.get('sparks', 5)):
        a = g.uniform(0, 2 * np.pi); L = r * g.uniform(1.3, 2.2)
        for s in np.arange(r * 0.9, L, 0.7):
            x, y = int(round(cx + np.cos(a) * s + g.uniform(-0.6, 0.6))), int(round(cy + np.sin(a) * s))
            if 0 <= x < W and 0 <= y < H:
                out[y, x, :3] = ramp_rgb(ramp, n - 1); out[y, x, 3] = 255; m[y, x] = True
    return out, m


def extend_runs(img, k=12):
    """Continue every limb cut by the lowest opaque row down to the screen's bottom, each run of that row along its own
    slope (two forearms leaving the bottom edge apart, a sleeve lifted off the edge by a shift)."""
    a = img.copy()
    op = a[..., 3] > 0
    ys = np.nonzero(op.any(1))[0]
    if not len(ys):
        return a
    y0 = ys.max()
    if y0 >= a.shape[0] - 1 or y0 < k:
        return a
    xs = np.nonzero(op[y0])[0]
    for r in np.split(xs, np.nonzero(np.diff(xs) > 1)[0] + 1):
        if len(r) < 3:
            continue
        lo, hi = r.min(), r.max() + 1
        up = np.nonzero(op[y0 - k, max(0, lo - 30):hi + 30])[0] + max(0, lo - 30)
        sl = (r.mean() - up.mean()) / k if len(up) else 0
        seg = a[y0, lo:hi].copy()
        for i, y in enumerate(range(y0 + 1, a.shape[0])):
            d = int(round((i + 1) * sl))
            x0, x1 = lo + d, hi + d
            c0, c1 = max(0, x0), min(a.shape[1], x1)
            if c1 > c0:
                a[y, c0:c1] = np.where(a[y, c0:c1, 3:4] > 0, a[y, c0:c1], seg[c0 - x0:c1 - x0])
    return a


def move_parts(img, parts):
    """Cut each box out, turn / shift what was in it, paste it back over the rest."""
    out = img.copy()
    pieces = []
    for p in parts:
        x0, y0, x1, y1 = p['box']
        piece = np.zeros_like(img)
        piece[y0:y1, x0:x1] = img[y0:y1, x0:x1]
        out[y0:y1, x0:x1] = 0
        if p.get('rot'):
            piece = rotate_layer(piece, p['rot'], p.get('pivot', [(x0 + x1) / 2, y0]))
        if p.get('dx') or p.get('dy'):
            piece = shift(piece, int(p.get('dx', 0)), int(p.get('dy', 0)))
        pieces.append(piece)
    for piece in pieces:
        m = piece[..., 3] > 0
        out[m] = piece[m]
    return out


def recolor(img, rc):
    """Map the colours of ramp `from` onto ramp `to` (same relative step): a violet spell made gold."""
    rx = _ramps()
    out = img.copy()
    n_to = dict(RAMP_SIZES)[rc['to']]
    op = out[..., 3] > 0
    cols = {tuple(c) for c in out[op][:, :3]}
    for col in cols:
        info = rx.get(col)
        if not info or info[0] != rc['from']:
            continue
        name, i, ramp = info
        j = round(i * (n_to - 1) / max(1, len(ramp) - 1)) + rc.get('bias', 0)
        m = op & (out[..., :3] == col).all(-1)
        out[m, :3] = ramp_rgb(rc['to'], j)
    return out


def build_frame(frames, e, k, spec):
    """One frame from a seq object (see above): (rgba layer, emissive mask of what was drawn)."""
    f = frames[e.get('f', 0)]
    if e.get('parts'):
        f = move_parts(f, e['parts'])
    if e.get('rot'):
        f = rotate_layer(f, e['rot'], e.get('pivot', [SCREEN_W, SCREEN_H]))
    else:
        f = f.copy()
    if e.get('dx') or e.get('dy'):
        f = shift(f, int(e.get('dx', 0)), int(e.get('dy', 0)))
    for side in e.get('extend', []):
        f = extend_edge(f, side)
    if e.get('extend_runs'):
        f = extend_runs(f)
    if e.get('behind'):
        b, bm = build_frame(frames, e['behind'], k, spec)
        top = f[..., 3] > 0
        b[top] = f[top]
        f = b
        em = bm & ~top
    else:
        em = np.zeros(f.shape[:2], bool)
    if e.get('glint'):  # reflected light sliding up a lit edge (not emissive)
        f = draw_glint(f, e['glint'])
    if e.get('glow'):
        for gl in (e['glow'] if isinstance(e['glow'], list) else [e['glow']]):
            f, m = draw_glow(f, gl); em |= m
    if e.get('flame'):
        for fl in (e['flame'] if isinstance(e['flame'], list) else [e['flame']]):
            f, m = draw_flame(f, fl); em |= m
    if e.get('streak'):
        f, m = draw_streak(f, e['streak']); em |= m
    if e.get('smear'):
        f, m = draw_smear(f, e['smear']); em |= m
    if e.get('orb'):
        f, m = draw_orb(f, e['orb']); em |= m
    if e.get('smoke'):
        f = draw_smoke(f, e['smoke'])
    if e.get('flash'):
        f, m = draw_flash(f, e['flash']); em |= m
    if e.get('recolor'):
        f = recolor(f, e['recolor'])
    if e.get('hide'):
        f = np.zeros_like(f); em[:] = False
    return f, em


def save_indexed(arr, path):
    """An RGBA array of palette colours as an indexed PNG (exact colours, index 0 transparent): ~3x smaller."""
    hexes = open(PALETTE).read().split()
    pal = [(0, 0, 0)] + [hex_rgb(h) for h in hexes]
    lut = {c: i for i, c in enumerate(pal) if i}
    H, W = arr.shape[:2]
    key = (arr[..., 0].astype(np.int64) << 16) | (arr[..., 1].astype(np.int64) << 8) | arr[..., 2]
    idx = np.zeros((H, W), np.uint8)
    op = arr[..., 3] > 0
    keys = {(r << 16) | (g << 8) | b: i for (r, g, b), i in lut.items()}
    uk, inv = np.unique(key[op], return_inverse=True)
    missing = [hex(int(u)) for u in uk if int(u) not in keys]
    if missing:
        raise SystemExit(f'{path}: off-palette colours {missing[:5]}')
    idx[op] = np.array([keys[int(u)] for u in uk], np.uint8)[inv]
    im = Image.fromarray(idx, 'P')
    flat = []
    for c in pal:
        flat += list(c)
    im.putpalette(flat + [0] * (768 - len(flat)))
    im.save(path, optimize=True, transparency=0)


def shift(img, dx, dy):
    out = np.zeros_like(img)
    H, W = img.shape[:2]
    if abs(dx) >= W or abs(dy) >= H:
        return out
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
    ox, oy = meta.get('offsetX', 0), meta.get('offsetY', 0)
    hz = meta['corner'].split('-')[1]
    x = ox if hz == 'left' else SCREEN_W - fw - ox if hz == 'right' else int(np.floor((SCREEN_W - fw) / 2 + 0.5)) + ox
    y = oy if meta['corner'].startswith('top') else SCREEN_H - fh - oy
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


# ---- swords: one straight object, clean edges ------------------------------------------------------------------------
#
# Image models draw a first-person sword with its hilt BENT at the fist: the grip below the fist and the pommel run
# steeper than the blade (the longsword, the shortsword, the stiletto, the ritual dagger and the bastard sword all
# came out so, 10-18 px off at 1x). A sword is one rigid straight thing, so its projection is one straight line:
# `straighten` turns the blade (with its crossguard or not) of the hi-res source about the point where it leaves the
# guard until its axis runs through the pommel. Pixelizing a thin lit edge at a slant breaks it into dashes and
# stair-steps: `blade` redraws a straight blade's outline on the 1x sprite (straight edges, a straight taper into the
# point, one unbroken rim line per edge) and keeps the painted inside.

def blade_axis(rgb, ycut, ytop=0):
    """The blade's centre line in a green-screen source: a line through the midpoints of the subject's rows between
    ytop and ycut (only blade there; the point's first 8 % skipped). A point on it and its unit direction (down)."""
    m = ~green_key(rgb)
    rows = [y for y in range(max(0, ytop), min(ycut, m.shape[0])) if m[y].any()]
    rows = rows[int(len(rows) * 0.08):]
    ys, mids = [], []
    for y in rows:
        xs = np.nonzero(m[y])[0]
        ys.append(y); mids.append((xs.min() + xs.max()) / 2)
    a, b = np.polyfit(ys, mids, 1)
    yc = float(np.mean(ys))
    d = np.array([a, 1.0])
    return np.array([a * yc + b, yc]), d / np.linalg.norm(d)


def cmd_straighten(a):
    """Turn the blade of a hi-res source about --pivot so its axis runs through --to (the pommel's centre)."""
    rgb = np.array(Image.open(a.src).convert('RGB'))
    P = a.pad_top
    if P:  # the turned point may rise above the picture
        rgb = np.concatenate([np.full((P, rgb.shape[1], 3), (0, 255, 0), np.uint8), rgb], 0)
    H, W, _ = rgb.shape
    key = green_key(rgb)
    px, py = map(float, a.pivot.split(',')); py += P
    tx, ty = map(float, a.to.split(',')); ty += P
    _, d = blade_axis(rgb, a.ycut + P, a.ytop + P)
    want = np.array([tx - px, ty - py])
    ang = np.degrees(np.arctan2(want[1], want[0]) - np.arctan2(d[1], d[0]))
    yy, xx = np.mgrid[:H, :W]
    if a.poly:  # the blade is what lies inside this polygon
        from PIL import ImageDraw
        pm = Image.new('L', (W, H), 0)
        ImageDraw.Draw(pm).polygon([(float(p.split(',')[0]), float(p.split(',')[1]) + P) for p in a.poly.split()], fill=255)
        above = np.array(pm) > 0
    else:  # the blade is what lies above the line through two points (the top edge of the crossguard)
        x0, y0, x1, y1 = map(float, a.below.split(',')); y0 += P; y1 += P
        above = (yy - y0) * (x1 - x0) - (xx - x0) * (y1 - y0) < 0
        if x1 < x0:
            above = ~above
    piece = ~key & above
    rgba = np.zeros((H, W, 4), np.uint8)
    rgba[..., :3] = rgb; rgba[..., 3] = np.where(piece, 255, 0)
    rot = np.array(Image.fromarray(rgba).rotate(-ang, resample=Image.BICUBIC, center=(px, py)))
    cover = rot[..., 3] >= 128
    out = rgb.copy()
    out[above] = (0, 255, 0)  # the old blade and its spill fringe
    out[cover] = rot[cover, :3]
    # close the slivers the turn opens where the blade meets the guard: a keyed pixel near the pivot with subject on
    # both sides (left / right or above / below, within --close-n px) takes its darkest subject neighbour (the outline)
    for _ in range(3):
        sub = ~green_key(out)
        fill = []
        for yv, xv in zip(*np.nonzero(~sub & (np.hypot(xx - px, yy - py) < a.close_r))):
            def any_(dy, dx):
                return any(sub[yv + dy * i, xv + dx * i] for i in range(1, a.close_n + 1)
                           if 0 <= yv + dy * i < H and 0 <= xv + dx * i < W)
            if (any_(0, -1) and any_(0, 1)) or (any_(-1, 0) and any_(1, 0)):
                nb = [out[y2, x2] for y2 in range(yv - 1, yv + 2) for x2 in range(xv - 1, xv + 2)
                      if 0 <= y2 < H and 0 <= x2 < W and sub[y2, x2]]
                if nb:
                    fill.append((yv, xv, min(nb, key=lambda c: int(c[0]) + int(c[1]) + int(c[2]))))
        for yv, xv, c in fill:
            out[yv, xv] = c
        if not fill:
            break
    Image.fromarray(out).save(a.out)
    print(f'blade turned {ang:.2f} deg about {px:.0f},{py:.0f} onto {tx:.0f},{ty:.0f}; piece {piece.sum()} px')


def _robust_line(u, v, iters=3, k=1.5):
    m = np.ones(len(u), bool)
    a, b = 0.0, float(np.median(v))
    for _ in range(iters):
        if m.sum() < 3:
            break
        a, b = np.polyfit(u[m], v[m], 1)
        r = np.abs(v - (a * u + b))
        m = r <= max(k, np.percentile(r, 75))
    return a, b


def cmd_blade(a):
    """Redraw a straight blade on a 1x sprite along --root (its centre at the crossguard) -> --tip: the blade's pixels
    (opaque, within --half px of the axis, beyond --from px of the root) are measured across the axis, each edge is
    fitted with a straight line over the body and a straight taper into the point; inside the fitted outline the
    painted colours stay (pixels newly inside take their neighbour's toward the axis or the root), outside is cleared,
    and the outermost pixels of each edge become one unbroken rim in that edge's rim colour (the commonest bright
    colour the painting had there, or --rim-lit / --rim-dark). Guard, hand and sleeve are not touched."""
    img = np.array(Image.open(a.sprite).convert('RGBA'))
    H, W = img.shape[:2]
    R = np.array(list(map(float, a.root.split(','))))
    T = np.array(list(map(float, a.tip.split(','))))
    L = np.linalg.norm(T - R)
    u_hat = (T - R) / L
    v_hat = np.array([-u_hat[1], u_hat[0]])
    yy, xx = np.mgrid[:H, :W]
    Pt = np.stack([xx + 0.5 - R[0], yy + 0.5 - R[1]], -1)
    U, V = Pt @ u_hat, Pt @ v_hat
    op = img[..., 3] > 0
    corr = (U >= a.u0) & (U <= L + 2) & (np.abs(V) <= a.half)
    blade = op & corr
    us, vmin, vmax = [], [], []
    for u in np.arange(a.u0, L - 1, 1.0):
        sel = blade & (U >= u) & (U < u + 1)
        if sel.any():
            us.append(u + 0.5); vmin.append(V[sel].min() - 0.5); vmax.append(V[sel].max() + 0.5)
    us, vmin, vmax = map(np.array, (us, vmin, vmax))
    width = vmax - vmin
    body_w = np.median(width[: max(3, len(width) // 3)])
    if a.taper is None:  # the taper starts where the blade is first clearly narrower than its body
        sm = np.convolve(width, np.ones(5) / 5, mode='same')
        t_idx = np.argmax((sm < 0.82 * body_w) & (us > 0.3 * L))
        u_t = us[t_idx] if t_idx > 0 else 0.75 * L
    else:
        u_t = a.taper * L
    body = (us <= u_t) & (us > a.u0 + 1)
    al, bl = _robust_line(us[body], vmin[body])
    ar, br = _robust_line(us[body], vmax[body])

    def edge(u, a_, b_):
        vt = a_ * u_t + b_
        return np.where(u <= u_t, a_ * u + b_, vt * (L - u) / max(1e-6, L - u_t))

    e_neg, e_pos = edge(U, al, bl), edge(U, ar, br)
    inside = corr & (U <= L) & (V >= e_neg) & (V <= e_pos)
    inside |= corr & (U > u_t) & (U <= L + 0.3) & (np.abs(V) <= 0.62)  # the point stays solid to its end
    out = img.copy()
    clear = corr & op & ~inside & (U > a.u0)
    out[clear] = 0
    new = inside & ~op
    for y, x in zip(*np.nonzero(new)):
        steps = ([-np.sign(V[y, x]) * v_hat] if abs(V[y, x]) > 0.25 else []) + [-u_hat]
        for step in steps:
            hit = next(((y2, x2) for k in range(1, 5)
                        for x2, y2 in [(int(np.floor(x + 0.5 + step[0] * k)), int(np.floor(y + 0.5 + step[1] * k)))]
                        if 0 <= x2 < W and 0 <= y2 < H and img[y2, x2, 3] > 0 and inside[y2, x2]), None)
            if hit:
                out[y, x] = img[hit]
                break
    ins = (out[..., 3] > 0) & inside
    pad = np.pad(inside | (U <= a.u0), 1)  # the root is not an edge
    rim = np.zeros_like(inside)
    face = np.zeros((H, W))
    sides = []
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        o = ~pad[1 + dy:1 + dy + H, 1 + dx:1 + dx + W]
        sides.append((dy, dx, o))
        rim |= o
    rim &= ins & (U > a.u0)
    for dy, dx, o in sides:
        face += np.where(o & rim, dx * v_hat[0] + dy * v_hat[1], 0)
    rgb = img[..., :3].astype(int)

    def commonest_bright(m):
        cols = rgb[m & op]
        if not len(cols):
            return np.array([0, 0, 0])
        lu = cols @ np.array([0.3, 0.59, 0.11])
        vals, cnt = np.unique(cols[lu >= np.percentile(lu, 60)], axis=0, return_counts=True)
        return vals[cnt.argmax()]

    c_neg = commonest_bright(corr & (V < e_neg + 2.0) & (V > e_neg - 1.5) & (U > a.u0))
    c_pos = commonest_bright(corr & (V > e_pos - 2.0) & (V < e_pos + 1.5) & (U > a.u0))
    lum = lambda c: float(c @ np.array([0.3, 0.59, 0.11]))
    warm = lambda c: c[0] > c[2] + 20
    lit_neg = warm(c_neg) or (not warm(c_pos) and lum(c_neg) > lum(c_pos))
    if a.rim_lit:
        (c_neg if lit_neg else c_pos)[:] = hex_rgb(a.rim_lit)
    if a.rim_dark:
        (c_pos if lit_neg else c_neg)[:] = hex_rgb(a.rim_dark)
    lit_c = c_neg if lit_neg else c_pos
    for m, c in ((rim & (face < 0), c_neg), (rim & (face > 0), c_pos), (rim & (face == 0), lit_c)):
        out[m, :3] = c; out[m, 3] = 255  # edge on both sides (the last pixels of the point) catches the light
    hole = inside & (out[..., 3] == 0) & (U > a.u0)  # where the painting had broken up: its side's rim
    for m, c in ((hole & (V < -0.25), c_neg), (hole & (V > 0.25), c_pos), (hole & (np.abs(V) <= 0.25), lit_c)):
        out[m, :3] = c; out[m, 3] = 255
    Image.fromarray(out).save(a.out)
    print(f'blade {L:.0f} px, body width {body_w:.1f}, taper from {u_t / L:.2f}; rims '
          f'{"#%02x%02x%02x" % tuple(c_neg)} / {"#%02x%02x%02x" % tuple(c_pos)}; cleared {int(clear.sum())}, '
          f'added {int(new.sum())}')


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
    s = sub.add_parser('straighten'); s.add_argument('src'); s.add_argument('out')
    s.add_argument('--pivot', required=True, help='X,Y where the blade leaves the crossguard (on its axis)')
    s.add_argument('--to', required=True, help="X,Y the axis must run through (the pommel's centre)")
    s.add_argument('--below', help='X0,Y0,X1,Y1: the blade is what lies above this line (the top of the guard)')
    s.add_argument('--poly', help='"x,y x,y ...": the blade is what lies inside this polygon')
    s.add_argument('--ycut', type=int, required=True, help='rows above this are blade only (measures its axis)')
    s.add_argument('--ytop', type=int, default=0); s.add_argument('--pad-top', type=int, default=0)
    s.add_argument('--close-n', type=int, default=6); s.add_argument('--close-r', type=float, default=110)
    s = sub.add_parser('blade'); s.add_argument('sprite'); s.add_argument('out')
    s.add_argument('--root', required=True); s.add_argument('--tip', required=True)
    s.add_argument('--half', type=float, default=12); s.add_argument('--from', dest='u0', type=float, default=3)
    s.add_argument('--taper', type=float); s.add_argument('--rim-lit'); s.add_argument('--rim-dark')
    a = ap.parse_args()
    {'still': cmd_still, 'place': cmd_place, 'compose': cmd_compose, 'video': cmd_video, 'frames': cmd_frames,
     'pack': cmd_pack, 'review': cmd_review, 'straighten': cmd_straighten, 'blade': cmd_blade}[a.cmd](a)


if __name__ == '__main__':
    main()
