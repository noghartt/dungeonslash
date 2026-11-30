#!/usr/bin/env python3
"""Packer of the v2 full-screen scenes (assets/v2/scenes/<id>/): title, village, map, loading, interiors.

  still   <src> <out.png> [--size 640x360] [--gain 1] [--dither 0.5] [--ramps a,b] [--chroma] [--crop x,y,w,h]
          a generated image -> true 1x pixel art on palette-v2 (box reduce, Oklab nearest, optional ordered
          dither between the two nearest colours where the picture is a slow gradient)
  loop    <frames dir> <base.png> <out dir> --frames a,b,c… [--eps 0.02] [--thresh 0.03] [--per 6]
          video frames (already extracted, any size) -> the same grid and palette as base.png, temporally
          stabilised (a pixel changes only when the clip really moves there), written as DELTA sheets
          `loop-<n>.png` (rows of frames; transparent = the base still shows)
  mask    <base.png> <polygons.json> <out ids.png>   building masks from polygons (+ sky subtraction)
  build   --raw <dir of raw material> [--out assets/v2] [--only title,village] [--review <dir>]
          every scene from the recipe (`pack`) of its manifest in scripts/assets/manifests/scenes/<id>.json
  gif     <out.gif> <frames…> [--scale 2] [--ms 100]
  strip   <out.png> <frames…> [--cols 6] [--scale 1]
  preview <png> <out.png> [--scale 2]

python: /tmp/ppa-venv/bin/python (numpy, pillow).
"""
import argparse, glob, json, os, sys
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
PALETTE = os.path.join(HERE, 'palette-v2.hex')
# ramps of palette-v2.hex in file order (src/render/pixel/palette.ts)
RAMPS = [('stone', 11), ('bone', 8), ('blood', 8), ('rust', 8), ('flesh', 6), ('gold', 8), ('sick', 8), ('violet', 7),
         ('teal', 8), ('steel', 9), ('night', 10), ('frost', 3), ('ember', 3), ('crimson', 3)]
BAYER4 = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], float) / 16 + 1 / 32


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


def load_palette(ramps=None, drop=None):
    """(rgb uint8 [n,3], oklab [n,3], names). `ramps`: only these; `drop`: without these (e.g. sick,teal)."""
    cols = [[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in open(PALETTE).read().split()]
    names = []
    for name, n in RAMPS:
        names += [name] * n
    assert len(names) == len(cols), (len(names), len(cols))
    keep = [i for i, nm in enumerate(names) if (not ramps or nm in ramps) and not (drop and nm in drop)]
    rgb = np.array([cols[i] for i in keep], np.uint8)
    return rgb, srgb_to_oklab(rgb), [names[i] for i in keep]


def to_palette(rgb, pal, lab_pal, dither=0.0, chroma_weight=1.0, yx=None):
    """Float RGB [h,w,3] -> palette index [h,w]. With `dither`, a pixel that lies between its two nearest colours
    is ordered-dithered between them (strength 0..1: 1 = the full span between the two)."""
    h, w, _ = rgb.shape
    lab = srgb_to_oklab(np.clip(rgb, 0, 255))
    wts = np.array([1.0, chroma_weight, chroma_weight])
    d = (((lab[:, :, None, :] - lab_pal[None, None]) * wts) ** 2).sum(-1)
    order = np.argsort(d, -1)[..., :2]
    first, second = order[..., 0], order[..., 1]
    if dither <= 0:
        return first
    d1 = np.sqrt(np.take_along_axis(d, first[..., None], -1)[..., 0])
    d2 = np.sqrt(np.take_along_axis(d, second[..., None], -1)[..., 0])
    # position between the two (0 = on the first, 0.5 = halfway)
    t = d1 / np.maximum(1e-9, d1 + d2)
    th = np.tile(BAYER4, (h // 4 + 1, w // 4 + 1))[:h, :w] if yx is None else BAYER4[yx[0] % 4, yx[1] % 4][None, :]
    # only dither between neighbours of similar value (a gradient), never across an edge between materials
    close = np.sqrt((((lab_pal[first] - lab_pal[second]) * wts) ** 2).sum(-1)) < 0.09
    use_second = close & (t * 2 * dither > th)
    return np.where(use_second, second, first)


def reduce_box(im, size):
    return np.asarray(im.convert('RGB').resize(size, Image.Resampling.BOX), float)


def save_indexed(idx, pal, path, alpha=None):
    """An 8-bit palette PNG (index 255 = transparent) on the whole given palette: small files."""
    data = np.where(alpha, idx, 255).astype(np.uint8) if alpha is not None else idx.astype(np.uint8)
    im = Image.fromarray(data, 'P')
    table = np.zeros((256, 3), np.uint8)
    table[:len(pal)] = pal
    im.putpalette(table.ravel().tolist())
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    if alpha is not None:
        im.save(path, optimize=True, transparency=255)
    else:
        im.save(path, optimize=True)


def preview(src, out, scale=2):
    im = Image.open(src).convert('RGBA')
    bg = Image.new('RGBA', im.size, (255, 0, 255, 255))
    bg.alpha_composite(im)
    bg.convert('RGB').resize((im.width * scale, im.height * scale), Image.NEAREST).save(out)


def cmd_still(a):
    im = Image.open(a.src).convert('RGBA')
    if a.crop:
        x, y, w, h = [int(v) for v in a.crop.split(',')]
        im = im.crop((x, y, x + w, y + h))
    size = tuple(int(v) for v in a.size.split('x'))
    alpha = None
    if a.chroma:
        px = np.asarray(im).astype(int)
        key = (px[..., 1] > px[..., 0] + 40) & (px[..., 1] > px[..., 2] + 40)
        if getattr(a, 'fit', None):                   # the subject alone, stretched to the size (a sheet of vellum)
            ys, xs = np.nonzero(~key)
            im = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
            px = np.asarray(im).astype(int)
            key = (px[..., 1] > px[..., 0] + 40) & (px[..., 1] > px[..., 2] + 40)
        m = Image.fromarray((~key * 255).astype(np.uint8)).resize(size, Image.Resampling.BOX)
        alpha = np.asarray(m) >= 128
        # keep green out of the averaged edge cells: fill keyed pixels with the mean of the kept ones
        px = px[..., :3].astype(float)
        px[key] = px[~key].mean(0) if (~key).any() else 0
        im = Image.fromarray(px.astype(np.uint8))
    rgb = reduce_box(im, size) * a.gain
    if getattr(a, 'shift', None):
        # move the picture down by dy px: the rows that fall off the bottom are lost, the top is the sky mirrored
        dy = int(a.shift)
        pad = rgb[:dy][::-1].copy()
        for x, w, dx in (getattr(a, 'pad_fix', None) or []):   # a spire that touched the top edge: sky from beside it
            pad[:, x:x + w] = pad[:, x + dx:x + dx + w]
        rgb = np.concatenate([pad, rgb[:rgb.shape[0] - dy]], 0)
    if a.gamma != 1:
        rgb = 255 * (np.clip(rgb, 0, 255) / 255) ** a.gamma
    pal, lab_pal, _ = load_palette(a.ramps.split(',') if a.ramps else None, a.drop.split(',') if a.drop else None)
    idx = to_palette(rgb, pal, lab_pal, a.dither)
    save_indexed(idx, pal, a.out, alpha)
    used = len(np.unique(idx if alpha is None else idx[alpha]))
    print(f'{a.src} -> {a.out} {size[0]}x{size[1]}, {used} colours')
    if a.preview:
        preview(a.out, a.preview, a.scale)


def box_blur(x, r):
    if r <= 0:
        return x
    k = 2 * r + 1
    p = np.pad(x, ((r, r), (r, r), (0, 0)), mode='edge')
    c = np.cumsum(np.cumsum(np.pad(p, ((1, 0), (1, 0), (0, 0))), 0), 1)
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


def rects(text):
    return [[int(v) for v in r.split(',')] for r in text.split(';')] if text else []


def cmd_loop(a):
    from PIL import ImageFilter
    base = np.asarray(Image.open(a.base).convert('RGB'))
    H, W, _ = base.shape
    pal, lab_pal, _ = load_palette(None, a.drop.split(',') if a.drop else None)
    files = sorted(glob.glob(os.path.join(a.frames_dir, '*.png')))
    pick = [int(v) for v in a.frames.split(',')] if a.frames else list(range(len(files)))
    rgb_seq = [reduce_box(Image.open(files[k]), (W, H)) * a.gain for k in pick]
    lab_seq = np.stack([srgb_to_oklab(np.clip(f, 0, 255)) for f in rgb_seq])   # [n,h,w,3]
    n = len(pick)
    # 1. where does the clip really move? the temporal range of the (spatially smoothed) frames per pixel
    sm = np.stack([box_blur(f, a.blur) for f in lab_seq])
    rng = np.sqrt(((sm.max(0) - sm.min(0)) ** 2).sum(-1))
    moving = rng > a.thresh
    for x, y, w, h in rects(a.also):                 # rects where a lower threshold counts (thin twigs)
        moving[y:y + h, x:x + w] |= (rng > a.thresh2)[y:y + h, x:x + w]
    if a.grow:                                       # grown a little so its edge does not sparkle
        moving = np.asarray(Image.fromarray((moving * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * a.grow + 1))) > 0
    if a.region:
        keep = np.zeros_like(moving)
        for x, y, w, h in rects(a.region):
            keep[y:y + h, x:x + w] = True
        moving &= keep
    for x, y, w, h in rects(a.exclude):
        moving[y:y + h, x:x + w] = False
    print(f'moving pixels: {moving.mean() * 100:.1f}% of the frame')
    # 2. the base still is the truth where nothing moves; moving pixels take the clip's own colour
    #    (`--absolute`) or the still plus what the clip adds to its first frame
    base_f = base.astype(float)
    ref = rgb_seq[0]
    idx_base = to_palette(base_f, pal, lab_pal, 0)
    assert (pal[idx_base] == base).all(), 'base.png is not on the palette'
    my, mx = np.nonzero(moving)
    src = np.stack([(rgb_seq[i] if a.absolute else base_f + (rgb_seq[i] - ref))[my, mx] for i in range(n)])  # [n,m,3]
    lab_m = lab_seq[:, my, mx]
    # 3. hysteresis: a pixel keeps its colour until the clip has moved away (in Oklab, by `eps`) from what it showed
    #    when the pixel last changed, so the quantiser's own flicker at band and dither edges never shows. Frame 0
    #    is the base still; a pixel that comes back to its first value shows the base again; a second lap makes
    #    the loop cyclic.
    cur = idx_base[my, mx].copy()
    anchor = lab_m[0].copy()
    out = np.zeros((n, len(my)), np.int64)
    for lap in range(2):
        for i in range(n):
            far = np.sqrt(((lab_m[i] - anchor) ** 2).sum(-1)) > a.eps
            home = np.sqrt(((lab_m[i] - lab_m[0]) ** 2).sum(-1)) <= a.eps * 0.5
            sel = np.nonzero(far)[0]
            if len(sel):
                q = to_palette(src[i][sel][None], pal, lab_pal, a.dither, yx=(my[sel], mx[sel]))[0]
                cur[sel] = np.where(home[sel], idx_base[my[sel], mx[sel]], q)
                anchor[sel] = lab_m[i][sel]
            out[i] = cur
    frames = np.repeat(idx_base[None], n, 0)
    frames[:, my, mx] = out
    os.makedirs(a.out, exist_ok=True)
    for old in glob.glob(os.path.join(a.out, 'loop-*.png')):
        os.remove(old)
    per = a.per
    sheets, changed = [], []
    for s0 in range(0, n, per):
        part = frames[s0:s0 + per]
        sheet = np.concatenate(list(part), 1)
        diff = np.concatenate([f != idx_base for f in part], 1)
        changed += [float((f != idx_base).mean()) for f in part]
        name = f'loop-{s0 // per}.png'
        save_indexed(sheet, pal, os.path.join(a.out, name), diff)
        sheets.append(name)
    step = float((frames != np.roll(frames, 1, 0)).mean())
    meta = {'files': sheets, 'frames': n, 'perFile': per, 'frameW': W, 'frameH': H, 'picked': pick,
            'changed': round(float(np.mean(changed)), 4), 'moving': round(float(moving.mean()), 4), 'perFrameChange': round(step, 4)}
    json.dump(meta, open(os.path.join(a.out, 'loop.meta.json'), 'w'), indent=1)
    print(json.dumps({k: v for k, v in meta.items() if k != 'picked'}))
    if a.gif:
        ims = [Image.fromarray(pal[f]).resize((W * a.scale, H * a.scale), Image.NEAREST) for f in frames]
        ims[0].save(a.gif, save_all=True, append_images=ims[1:], duration=a.ms, loop=0)
    if a.mask_out:
        Image.fromarray((moving * 255).astype(np.uint8)).save(a.mask_out)
    return meta


def cmd_mask(a):
    """ids.png of a street of buildings: polygons (generous toward the sky) minus the flooded sky, painted back
    to front; one palette colour per building. Returns {'ids.<building>': '#rrggbb'}."""
    base = np.asarray(Image.open(a.base).convert('RGB'))
    H, W, _ = base.shape
    spec = json.load(open(a.polygons))
    dy = getattr(a, 'dy', 0) or 0
    ids = np.zeros((H, W), np.uint8)
    sky = None
    if spec.get('sky'):
        sk = dict(spec['sky'])
        for key in ('also', 'never'):
            sk[key] = [[r[0], r[1] + dy, r[2], r[3]] for r in sk.get(key, [])]
        if 'maxY' in sk:
            sk['maxY'] += dy
        sky = flood_sky(base, sk)
    order = spec['order']
    for n, bid in enumerate(order, 1):
        m = poly_mask((W, H), [[[p[0], p[1] + dy] for p in poly] for poly in spec['buildings'][bid]['polygons']])
        if sky is not None and not spec['buildings'][bid].get('keepSky'):
            m &= ~sky
        ids[m] = n
    pal, _, _ = load_palette()
    marks = spec.get('colors') or ['7e121a', 'a66c3d', 'cf7a1c', '9da347', '874f96', '4e967f', '727985', '506682']
    idx = np.zeros((H, W), np.int64)
    colors = {}
    for n, bid in enumerate(order, 1):
        c = hex_rgb(marks[n - 1])
        ci = int(np.argmin(((pal.astype(int) - np.array(c)) ** 2).sum(-1)))
        assert list(pal[ci]) == c, f'mask colour {marks[n - 1]} is not on the palette'
        idx[ids == n] = ci
        colors[f'ids.{bid}'] = '#' + marks[n - 1]
        ys, xs = np.nonzero(ids == n)
        print(bid, marks[n - 1], 'bbox', xs.min(), ys.min(), xs.max(), ys.max(), 'px', len(xs))
    save_indexed(idx, pal, a.out, ids > 0)
    if a.preview:
        rgb = pal[idx]
        ov = np.where((ids > 0)[..., None], base * 0.55 + rgb * 0.45, base * 0.8)
        Image.fromarray(ov.astype(np.uint8)).resize((W * 2, H * 2), Image.NEAREST).save(a.preview)
    return colors


def flood_sky(base, spec):
    """The sky of a picture: flood from the top edge through `dark` (or `red`: a moon) pixels. The sky is a LARGE
    area: a leak through a mortar joint or a dark window would need a channel `core` px wide, so only the eroded
    mask is flooded and the result grown back into it."""
    from collections import deque
    from PIL import ImageFilter
    H, W, _ = base.shape
    lab = srgb_to_oklab(base.astype(float))
    like = lab[..., 0] < spec.get('maxL', 0.33)
    if spec.get('land'):                              # hulls of dark silhouettes: in them darkness is not sky
        like &= ~poly_mask((W, H), spec['land'])
    if spec.get('red'):                               # a blood moon is sky too: red hue up to this lightness
        like |= (lab[..., 1] > spec['red'].get('minA', 0.06)) & (lab[..., 0] < spec['red'].get('maxL', 0.65)) & (lab[..., 0] > spec['red'].get('minL', 0.0))
    for x, y, w, h in spec.get('also', []):
        like[y:y + h, x:x + w] = True
    for x, y, w, h in spec.get('never', []):
        like[y:y + h, x:x + w] = False
    k = 2 * spec.get('core', 2) + 1
    core = np.asarray(Image.fromarray((like * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(k))) > 0 if k > 1 else like
    seen = np.zeros((H, W), bool)
    dq = deque((0, x) for x in range(W) if core[0, x])
    for _, x in list(dq):
        seen[0, x] = True
    maxY = spec.get('maxY', H)
    while dq:
        y, x = dq.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < min(H, maxY) and 0 <= xx < W and core[yy, xx] and not seen[yy, xx]:
                seen[yy, xx] = True
                dq.append((yy, xx))
    if k > 1:
        seen = (np.asarray(Image.fromarray((seen * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(k))) > 0) & like
    return seen


def poly_mask(size, polygons):
    img = Image.new('L', size, 0)
    d = ImageDraw.Draw(img)
    for poly in polygons:
        d.polygon([tuple(p) for p in poly], fill=255)
    return np.asarray(img) > 0


def hex_rgb(h):
    h = h.lstrip('#')
    return [int(h[i:i + 2], 16) for i in (0, 2, 4)]


def write_zones(base_png, spec, out, preview=None):
    """zones.png: one palette colour per named zone (flooded sky and / or polygons), transparent elsewhere.
    Later zones paint over earlier ones. Returns {name: '#rrggbb'}."""
    base = np.asarray(Image.open(base_png).convert('RGB'))
    H, W, _ = base.shape
    pal, _, _ = load_palette()
    idx = np.zeros((H, W), np.int64)
    on = np.zeros((H, W), bool)
    sky = flood_sky(base, spec['sky']) if spec.get('sky') else None
    colors = {}
    for name, z in spec['zones'].items():
        m = np.zeros((H, W), bool)
        if z.get('sky'):
            m |= sky
        if z.get('polygons'):
            pm = poly_mask((W, H), z['polygons'])
            m = (m & pm) if z.get('sky') else pm
        if z.get('notSky') and sky is not None:
            m &= ~sky
        for x, y, w, h in z.get('never', []):
            m[y:y + h, x:x + w] = False
        c = hex_rgb(z['color'])
        ci = int(np.argmin(((pal.astype(int) - np.array(c)) ** 2).sum(-1)))
        assert list(pal[ci]) == c, f'zone colour {z["color"]} is not on the palette'
        idx[m] = ci
        on |= m
        colors[name] = '#' + z['color'].lstrip('#')
        ys, xs = np.nonzero(m)
        print(f'zone {name}: {len(xs)} px' + (f', bbox {xs.min()},{ys.min()}..{xs.max()},{ys.max()}' if len(xs) else ''))
    save_indexed(idx, pal, out, on)
    if preview:
        rgb = pal[idx]
        ov = np.where(on[..., None], base * 0.5 + rgb * 0.5, base * 0.8)
        Image.fromarray(ov.astype(np.uint8)).resize((W * 2, H * 2), Image.NEAREST).save(preview)
    return colors


def find_lights(base_png, spec):
    """Small warm lit windows of a still: connected groups of bright gold / ember pixels inside `rects`, as
    [x, y, w, h] boxes (at most `max`), largest first."""
    base = np.asarray(Image.open(base_png).convert('RGB')).astype(int)
    H, W, _ = base.shape
    r, g, b = base[..., 0], base[..., 1], base[..., 2]
    warm = (r > spec.get('minR', 150)) & (g > spec.get('minG', 70)) & (b < g) & (r > g)
    ok = np.zeros((H, W), bool)
    for x, y, w, h in spec['rects']:
        ok[y:y + h, x:x + w] = True
    for x, y, w, h in spec.get('never', []):
        ok[y:y + h, x:x + w] = False
    warm &= ok
    seen = np.zeros((H, W), bool)
    boxes = []
    for y0, x0 in zip(*np.nonzero(warm)):
        if seen[y0, x0]:
            continue
        stack = [(y0, x0)]
        seen[y0, x0] = True
        xs, ys = [], []
        while stack:
            y, x = stack.pop()
            xs.append(x); ys.append(y)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < H and 0 <= xx < W and warm[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
        if spec.get('minPx', 1) <= len(xs) <= spec.get('maxPx', 60):
            boxes.append([int(min(xs)), int(min(ys)), int(max(xs) - min(xs) + 1), int(max(ys) - min(ys) + 1), len(xs)])
    boxes.sort(key=lambda b: (-b[4], b[1], b[0]))
    return [b[:4] for b in boxes[:spec.get('max', 96)]]


# ---- build: the whole pack of scenes from the manifests' recipes ---------------------------------------------------

MANIFESTS = os.path.join(HERE, 'manifests', 'scenes')


class NS(dict):
    __getattr__ = dict.get


def still(raw, r, out, size):
    """One still by its recipe {src, size?, crop?, gain?, gamma?, dither?, drop?, ramps?, chroma?, fit?}."""
    a = NS(src=os.path.join(raw, r['src']), out=out, size=r.get('size', size), crop=r.get('crop'), gain=r.get('gain', 1.0),
           gamma=r.get('gamma', 1.0), dither=r.get('dither', 0.0), drop=r.get('drop'), ramps=r.get('ramps'), chroma=r.get('chroma', False),
           preview=None, scale=2, fit=r.get('fit'), shift=r.get('shift'), pad_fix=r.get('padFix'))
    cmd_still(a)


def write_scene(out_dir, scene):
    with open(os.path.join(out_dir, 'scene.json'), 'w') as f:
        json.dump(scene, f, indent=1)
        f.write('\n')


def cmd_build(a):
    only = a.only.split(',') if a.only else None
    for path in sorted(glob.glob(os.path.join(MANIFESTS, '*.json'))):
        m = json.load(open(path))
        if 'pack' not in m or (only and m['id'] not in only):
            continue
        sid, pk = m['id'], m['pack']
        out = os.path.join(a.out, 'scenes', sid)
        os.makedirs(out, exist_ok=True)
        size = pk.get('size', '640x360')
        scene = {'id': sid, 'images': {}}
        for name, r in pk.get('stills', {}).items():
            still(a.raw, r, os.path.join(out, name + '.png'), size)
            scene['images'][name] = name + '.png'
        # `dy`: everything below was measured on the unshifted picture (stills carry the same `shift`)
        dy = pk.get('dy', 0)
        down = lambda r: [r[0], r[1] + dy, *r[2:]]
        marks = {k: [down(p) for p in v] for k, v in pk.get('marks', {}).items()}
        colors = dict(pk.get('colors', {}))
        if pk.get('zones'):
            colors.update(write_zones(os.path.join(out, 'base.png'), pk['zones'], os.path.join(out, 'zones.png'),
                                      os.path.join(a.review, f'{sid}-zones.png') if a.review else None))
            scene['images']['zones'] = 'zones.png'
        if pk.get('buildings'):
            ns = NS(base=os.path.join(out, 'base.png'), polygons=os.path.join(MANIFESTS, pk['buildings']), out=os.path.join(out, 'ids.png'),
                    preview=os.path.join(a.review, f'{sid}-ids.png') if a.review else None, dy=dy)
            colors.update(cmd_mask(ns))
            scene['images']['ids'] = 'ids.png'
        for name, spec in pk.get('lights', {}).items():
            spec = {**spec, 'rects': [down(r) for r in spec['rects']], 'never': [down(r) for r in spec.get('never', [])]}
            marks[name] = find_lights(os.path.join(out, spec.get('image', 'base') + '.png'), spec)
            print(f'{sid}: {len(marks[name])} {name}')
        if pk.get('loop'):
            lp = pk['loop']
            ns = NS(frames_dir=os.path.join(a.raw, lp['frames']), base=os.path.join(out, 'base.png'), out=out, frames=','.join(str(v) for v in lp['pick']),
                    absolute=lp.get('absolute', True), dither=lp.get('dither', 0.0), drop=lp.get('drop'), thresh=lp.get('thresh', 0.03),
                    blur=lp.get('blur', 2), grow=lp.get('grow', 1), eps=lp.get('eps', 0.02), also=lp.get('also'), thresh2=lp.get('thresh2', 0.01),
                    per=lp.get('per', 6), gain=lp.get('gain', 1.0), region=lp.get('region'), exclude=lp.get('exclude'),
                    gif=os.path.join(a.review, f'{sid}-loop.gif') if a.review else None, mask_out=os.path.join(a.review, f'{sid}-loop-moving.png') if a.review else None,
                    scale=2, ms=round(1000 / lp['fps']))
            meta = cmd_loop(ns)
            os.remove(os.path.join(out, 'loop.meta.json'))
            scene['loop'] = {'files': meta['files'], 'frames': meta['frames'], 'perFile': meta['perFile'], 'fps': lp['fps'], 'frameW': meta['frameW'], 'frameH': meta['frameH']}
        if marks:
            scene['marks'] = marks
        if colors:
            scene['colors'] = colors
        write_scene(out, scene)
        total = sum(os.path.getsize(f) for f in glob.glob(os.path.join(out, '*')))
        print(f'== {sid}: {len(scene["images"])} stills{", loop " + str(scene["loop"]["frames"]) + " frames" if "loop" in scene else ""}, {total // 1024} KB')


def cmd_gif(a):
    files = [f for pat in a.frames for f in sorted(glob.glob(pat))]
    ims = [Image.open(f).convert('RGB') for f in files]
    if a.crop:
        x, y, w, h = [int(v) for v in a.crop.split(',')]
        ims = [im.crop((x, y, x + w, y + h)) for im in ims]
    ims = [im.resize((im.width * a.scale, im.height * a.scale), Image.NEAREST) for im in ims]
    ims[0].save(a.out, save_all=True, append_images=ims[1:], duration=a.ms, loop=0)
    print(f'{a.out}: {len(ims)} frames')


def cmd_strip(a):
    files = [f for pat in a.frames for f in sorted(glob.glob(pat))]
    if a.every > 1:
        files = files[::a.every]
    ims = [Image.open(f).convert('RGB') for f in files]
    if a.crop:
        x, y, w, h = [int(v) for v in a.crop.split(',')]
        ims = [im.crop((x, y, x + w, y + h)) for im in ims]
    if a.scale != 1:
        ims = [im.resize((int(im.width * a.scale), int(im.height * a.scale)), Image.NEAREST) for im in ims]
    cols = min(a.cols, len(ims))
    rows = (len(ims) + cols - 1) // cols
    w, h = ims[0].size
    sheet = Image.new('RGB', (cols * w + (cols - 1) * 2, rows * h + (rows - 1) * 2), (40, 0, 40))
    for i, im in enumerate(ims):
        sheet.paste(im, ((i % cols) * (w + 2), (i // cols) * (h + 2)))
    sheet.save(a.out)
    print(f'{a.out}: {len(ims)} frames {sheet.size}')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('still'); s.add_argument('src'); s.add_argument('out')
    s.add_argument('--size', default='640x360'); s.add_argument('--gain', type=float, default=1.0)
    s.add_argument('--gamma', type=float, default=1.0)
    s.add_argument('--dither', type=float, default=0.0); s.add_argument('--ramps'); s.add_argument('--drop')
    s.add_argument('--chroma', action='store_true'); s.add_argument('--crop'); s.add_argument('--preview'); s.add_argument('--shift', type=int); s.add_argument('--fit', action='store_true')
    s.add_argument('--scale', type=int, default=2); s.set_defaults(fn=cmd_still)
    s = sub.add_parser('loop'); s.add_argument('frames_dir'); s.add_argument('base'); s.add_argument('out')
    s.add_argument('--frames'); s.add_argument('--eps', type=float, default=0.02); s.add_argument('--thresh', type=float, default=0.03)
    s.add_argument('--also'); s.add_argument('--thresh2', type=float, default=0.01)
    s.add_argument('--blur', type=int, default=2); s.add_argument('--grow', type=int, default=1)
    s.add_argument('--per', type=int, default=6); s.add_argument('--gain', type=float, default=1.0)
    s.add_argument('--dither', type=float, default=0.0); s.add_argument('--drop'); s.add_argument('--absolute', action='store_true')
    s.add_argument('--region'); s.add_argument('--exclude'); s.add_argument('--gif'); s.add_argument('--mask-out')
    s.add_argument('--scale', type=int, default=2); s.add_argument('--ms', type=int, default=125); s.set_defaults(fn=cmd_loop)
    s = sub.add_parser('mask'); s.add_argument('base'); s.add_argument('polygons'); s.add_argument('out'); s.add_argument('--preview'); s.add_argument('--dy', type=int, default=0); s.set_defaults(fn=cmd_mask)
    s = sub.add_parser('build'); s.add_argument('--raw', required=True); s.add_argument('--out', default='assets/v2'); s.add_argument('--only'); s.add_argument('--review'); s.set_defaults(fn=cmd_build)
    s = sub.add_parser('gif'); s.add_argument('out'); s.add_argument('frames', nargs='+'); s.add_argument('--scale', type=int, default=2)
    s.add_argument('--ms', type=int, default=100); s.add_argument('--crop'); s.set_defaults(fn=cmd_gif)
    s = sub.add_parser('strip'); s.add_argument('out'); s.add_argument('frames', nargs='+'); s.add_argument('--cols', type=int, default=6)
    s.add_argument('--scale', type=float, default=1); s.add_argument('--every', type=int, default=1); s.add_argument('--crop'); s.set_defaults(fn=cmd_strip)
    s = sub.add_parser('preview'); s.add_argument('src'); s.add_argument('out'); s.add_argument('--scale', type=int, default=2)
    s.set_defaults(fn=lambda a: preview(a.src, a.out, a.scale))
    a = ap.parse_args()
    a.fn(a)


if __name__ == '__main__':
    main()
