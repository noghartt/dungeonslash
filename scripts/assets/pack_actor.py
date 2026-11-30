#!/usr/bin/env python3
"""Pack v2 actor sprite sheets (docs/ASSETS_V2.md §2.1) from image-to-video clips of a sprite on a green screen.

Subcommands
  extract <video.mp4> <frames_dir> [--fps N]   video -> numbered PNG frames (ffmpeg via nix shell when not on PATH)
  index <frames_dir> <out.png> [--every K]     contact sheet of raw frames with their indices (to pick / retime)
  pack <manifest.json> [--out assets/v2/actors] [--review DIR]
                                               build r1..r4.png (+ .emit.png) and actor.json for one creature
                                               (+ a contact sheet and upscaled GIFs per clip and rank in DIR)
  lineup <review_dir> <actor_dir>...           lineup.png + review.html over several packed actors

The manifest (scripts/assets/manifests/actors/<id>.json) holds the provenance of the generation AND the pack
parameters under "pack" (frame paths relative to "root", the creature's raw folder in local/assets-v2/):

  "pack": {
    "root": "local/assets-v2/enemies/<id>",   relative to --local (the main checkout) or absolute
    "canvas": 1024,                 every frame is fitted to canvas x canvas first (the still's size)
    "still": "still.png",           alignment reference = the first frame of every clip
    "footY": 940, "anchorX": 547,   foot line and the point between the feet, canvas px
    "headY": 302,                   top of the head (not the weapon): figure height = footY - headY
    "headBox": [x0, y0, x1, y1],    head region of the still, matched over a scale sweep by align "track"
    "palette": {"size": 32, "keep": []},   sub-palette of palette-v2 per creature (most used on the still)
    "grade": {"sat": 0.6, "db": -0.01},    optional Oklab grade before quantising (sat, da, db, dL, contrast)
    "glow": {"box": [...], "minL": 0.6, "minC": 0.09, "colors": ["ffb35c", "fff0a8"], "lights": [...]},
    "minBlob": 400,                 drop silhouette specks smaller than this (canvas px) before pixelizing
    "clips": {
      "idle":   {"frames": "clips/idle/frames", "pick": [0, 5, 10], "fps": 8, "loop": true, "align": "hold",
                 "blend": true, "stable": 0.04},
      "attack": {"frames": "...", "pick": [0, 12, "repair/mid.png", 39], "fps": 10, "impactFrame": 2,
                 "align": "hold", "fix": {"2": 1.04}},
      "dying":  {"frames": "...", "pick": [...], "fps": 10, "align": "track", "holdFrom": 6}
    }
  }

Additive options (expansion phase; every default unchanged):
    "dist": {"1": 2.0},             per-rank authoring distance (size-2 bosses stand at 2.0 at rank 1; the hero's
                                    summoned ally at 1.15): target height = heightUnits * 343 / dist, written to
                                    actor.json as ranks.<r>.dist
    "glow": {..., "hue": [a, b], "hueTol": 0.6}   glow pixels by Oklab hue direction (violet, teal...) instead of
                                    the default warm test; "glows": [cfg, ...] several glow regions, each with its
                                    own box / hue / colours ("glow" alone = one region); "recolor": false (= "preserveColor": true) keeps the
                                    quantised colours of the glow pixels (a spell flame's gradient) and only marks them
    clip "synth": rows made in code from one reduced cel (pixel-exact, no re-quantisation, no boiling):
      {"synth": "breath", "src": "still" | {"clip": name, "k": i}, "frames": 8, "fps": 6, "loop": true,
       "amp": 2, "pivot": 0.5, "sway": 1, "ramp": 0.2}
          the rows above pivot (fraction of the figure height) rise by up to amp px (at rank 1, scaled per rank,
          at least 1 px) and lean by up to sway px at the top, a cosine cycle over the loop
      {"synth": "flinch", "src": ..., "frames": 4, "fps": 10, "lean": 0.07, "squash": 0.03, "flash": "f5efda"}
          thrown back at frame 0 (the top leans away by lean x height, the body squashes), the rim flashes, then
          home in the remaining frames
      {"synth": "seq", "seq": [["attack", 0], ["attack", 3], ...]}   a row made of other rows' frames (retimed,
          reused: a caster whose every skill is a spell plays its spell row as attack and cast)
      {"synth": "shimmer", "src": ..., "frames": 6, "colors": [hex, ...], "speed": 1, "band": 2}
          the figure holds still while its emissive pixels (a halo of fire, candle flames) lick upward
    "fit": true                     frames smaller than the canvas (a portrait clip) are scaled up to it first
    clip "ground": k                from pick k on, each frame is moved down until its lowest pixel sits on the foot
                                    line (a body the video model laid down further back, floating above the floor)
    clip "keyLoose": true           also key the yellow-green fringe a soft glow leaves on the green screen
    clip "drop": [{"box": [...], "maxC", "minL", "maxL", "hue": [a, b], "maxBlue"}]   the tan / olive ring of a
                                    spell orb's glow is background (pixels in the box meeting every test)
    clip "hidden": true            processed (a source for synth rows) but not written as a row of its own
    clip "grade": {...}            the clip's own colour grade instead of the pack's (a spell's tinted light on the robe)

Clip options: pick = raw frame indices (0-based) or a path under root (a repaired frame in the clip's video
coordinates); align = "hold" (camera only: the clip's first frame matched to the still by its whole silhouette, held
for the clip), "track" (plus a per-frame body scale: headBox / trackBox matched over smin..smax, median-smoothed;
"holdFrom": k keeps the last value from pick k on; "useShift" + "scaleBlend" re-seat the legs on the foot line and
undo only part of the scale), "none"; fix = {"k": scale} or {"k": [scale, tx, ty]} per pick; blend = average each pick
with its neighbours; stable = hysteresis in Oklab (loops: against frame 0, else the previous frame) so calm clips do
not boil; glowBox / glowUntil = where / until which pick the glow (emissive) detection runs; despeckle = minimum blob
size in rank-1 output pixels.

Pipeline per frame: chroma key (despill, 1 px erosion, speck removal) -> stabilise (above) -> optional grade ->
for every rank ONE fixed grid anchored at the feet (cell = figure height / target height, target = heightUnits *
343 / dist) -> per cell: coverage >= 0.5 makes it opaque, colour = nearest sub-palette colour to the cell's mean
Oklab -> orphan / hole cleanup, despeckle -> glow pixels forced to the glow colours and written to the emissive mask.
Every rank is re-pixelized from the canvas-resolution frames (never shrunk from rank 1). The cell of a rank is the
union of every frame's bounding box (anchor centred horizontally), the same for every clip.
"""
import argparse, glob, json, os, shutil, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
try:
    from scipy.ndimage import label as _label
except ImportError:  # despeckling at canvas resolution is skipped without scipy (the per-rank pass still runs)
    _label = None

HERE = os.path.dirname(os.path.abspath(__file__))
PALETTE = os.path.join(HERE, 'palette-v2.hex')
FOCAL = 343
DIST = {1: 1.5, 2: 2.5, 3: 3.5, 4: 4.5}
CLIP_ORDER = ['idle', 'attack', 'hit', 'dying', 'cast', 'block', 'dodge']
BG = (19, 17, 26)


# ---- colour ------------------------------------------------------------------------------------------------------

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


def load_palette(path=PALETTE):
    hexes = open(path).read().split()
    return hexes, np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in hexes], float)


def nearest(lab, lab_pal):
    """Index of the nearest palette colour for every Oklab vector (N, 3)."""
    out = np.empty(len(lab), int)
    for i in range(0, len(lab), 65536):
        d = ((lab[i:i + 65536, None, :] - lab_pal[None]) ** 2).sum(-1)
        out[i:i + 65536] = d.argmin(-1)
    return out


# ---- frames ------------------------------------------------------------------------------------------------------

def ffmpeg():
    return ['ffmpeg'] if shutil.which('ffmpeg') else ['nix', 'shell', 'nixpkgs#ffmpeg', '-c', 'ffmpeg']


def cmd_extract(a):
    os.makedirs(a.frames, exist_ok=True)
    vf = ['-vf', f'fps={a.fps}'] if a.fps else []
    subprocess.run([*ffmpeg(), '-loglevel', 'error', '-y', '-i', a.video, *vf, os.path.join(a.frames, 'f%03d.png')], check=True)
    n = len(glob.glob(os.path.join(a.frames, '*.png')))
    w, h = Image.open(os.path.join(a.frames, 'f001.png')).size
    print(f'{n} frames {w}x{h} -> {a.frames}')


def cmd_index(a):
    files = sorted(glob.glob(os.path.join(a.frames, '*.png')))[::a.every]
    th = a.thumb
    cols = a.cols
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * th, rows * (th + 14)), (30, 30, 30))
    d = ImageDraw.Draw(sheet)
    for i, f in enumerate(files):
        im = Image.open(f).convert('RGB')
        im.thumbnail((th, th))
        x, y = (i % cols) * th, (i // cols) * (th + 14)
        sheet.paste(im, (x, y + 14))
        d.text((x + 3, y + 1), str(i * a.every), fill=(255, 255, 0))
    sheet.save(a.out)
    print(f'{len(files)} thumbs -> {a.out}')


def key_green(rgb, min_blob=0, loose=False):
    """Binary mask (True = subject) of an RGB uint8 frame on a green screen, plus despilled colours. loose: also key
    the yellow-green a soft glow (a spell orb's halo) leaves where it fades into the green screen."""
    r, g, b = (rgb[..., i].astype(int) for i in range(3))
    key = (g > r + 38) & (g > b + 38) & (g > 90)
    if loose:
        key |= (g >= r - 12) & (g > b + 30) & (g > 70)
    mask = ~key
    # 1 px erosion removes the green fringe the video codec smears into the silhouette edge
    m = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3))
    mask = np.array(m) > 127
    if min_blob and _label is not None:      # drop stray specks (spray, dust) smaller than min_blob canvas px
        lab, n = _label(mask, structure=np.ones((3, 3)))
        if n > 1:
            sizes = np.bincount(lab.ravel())
            small = sizes < min_blob
            small[0] = False
            mask &= ~small[lab]
    out = rgb.copy()
    lim = np.maximum(r, b) + 6
    out[..., 1] = np.minimum(g, lim).astype(np.uint8)       # despill: green never above max(r, b)
    return mask, out


FIT = False   # pack "fit": true -- frames smaller than the canvas (a portrait clip) are scaled UP to fill it


def load_frame(path, canvas):
    im = Image.open(path).convert('RGB')
    if FIT and max(im.size) < canvas:
        k = canvas / max(im.size)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    if im.size != (canvas, canvas):
        # keep aspect: the still and clips are square; anything else is letterboxed onto green
        im.thumbnail((canvas, canvas), Image.LANCZOS)
        bg = Image.new('RGB', (canvas, canvas), (0, 255, 0))
        bg.paste(im, ((canvas - im.width) // 2, (canvas - im.height) // 2))
        im = bg
    return np.array(im)


# ---- stabilisation -----------------------------------------------------------------------------------------------

def scaled(mask_or_rgb, s, cx, cy, resample=Image.NEAREST):
    """Magnify an image by s about (cx, cy)."""
    im = Image.fromarray(mask_or_rgb)
    W, H = im.size
    return np.array(im.transform((W, H), Image.AFFINE, (1 / s, 0, cx - cx / s, 0, 1 / s, cy - cy / s), resample=resample))


def match(mask, T, center, d=2, smin=0.85, smax=1.2, maxshift=90):
    """Best (s, tx, ty): the frame mask magnified by s about center and shifted by t best matches the +-1 template T
    (T is already downsampled by d). FFT cross-correlation for every scale of the sweep."""
    m = mask[::d, ::d].astype(np.uint8) * 255
    cx, cy = center[0] / d, center[1] / d
    H, W = m.shape
    P = 2 ** int(np.ceil(np.log2(max(H, W) * 1.5)))
    FT = np.fft.rfft2(T, (P, P))
    best = (-1e18, 1.0, 0, 0)
    ms = maxshift // d
    for s in np.arange(smin, smax + 1e-6, 0.01):
        G = (scaled(m, s, cx, cy) > 127).astype(float)
        corr = np.fft.irfft2(FT * np.conj(np.fft.rfft2(G, (P, P))), (P, P))
        win = np.concatenate([corr[:ms + 1], corr[-ms:]], 0)
        win = np.concatenate([win[:, :ms + 1], win[:, -ms:]], 1)
        k = win.argmax()
        iy, ix = divmod(k, win.shape[1])
        ty = iy if iy <= ms else iy - (2 * ms + 1)
        tx = ix if ix <= ms else ix - (2 * ms + 1)
        if win.flat[k] > best[0]:
            best = (win.flat[k], s, tx * d, ty * d)
    return float(best[1]), int(best[2]), int(best[3])


def box_template(ref_mask, box, d=2):
    """+1 on the reference silhouette, -1 on its background, inside box only."""
    x0, y0, x1, y1 = box
    T = np.zeros_like(ref_mask, float)
    T[y0:y1, x0:x1] = np.where(ref_mask[y0:y1, x0:x1], 1.0, -1.0)
    return T[::d, ::d]


def apply(rgb, mask, s, tx, ty, foot):
    cx, cy = foot
    W = rgb.shape[1]; H = rgb.shape[0]
    # out(q) = in(c + (q - t - c) / s)
    coef = (1 / s, 0, cx - (tx + cx) / s, 0, 1 / s, cy - (ty + cy) / s)
    rgb2 = np.array(Image.fromarray(rgb).transform((W, H), Image.AFFINE, coef, resample=Image.BILINEAR))
    m2 = np.array(Image.fromarray(mask.astype(np.uint8) * 255).transform((W, H), Image.AFFINE, coef, resample=Image.BILINEAR)) > 127
    return rgb2, m2


# ---- pixelization ------------------------------------------------------------------------------------------------

class Grid:
    """Fixed grid of one rank: output pixel (i, j) covers canvas x in [ax + (i - AX) c, ax + (i - AX + 1) c)."""

    def __init__(self, c, anchor_x, foot_y, canvas):
        self.c = c
        self.ax, self.fy = anchor_x, foot_y
        # grid covering the whole canvas, anchor on a cell boundary
        self.AX = int(np.ceil(anchor_x / c))
        self.AY = int(np.ceil(foot_y / c))
        self.w = self.AX + int(np.ceil((canvas - anchor_x) / c))
        self.h = self.AY + int(np.ceil((canvas - foot_y) / c))
        xs = np.floor((np.arange(canvas) - anchor_x) / c).astype(int) + self.AX
        ys = np.floor((np.arange(canvas) - foot_y) / c).astype(int) + self.AY
        self.cell = (ys[:, None] * self.w + xs[None, :]).ravel()
        self.n = self.w * self.h

    def reduce(self, lab, mask, glow, lab_pal, cov=0.5, glow_cov=0.12, ref=None, delta=0.0, band=0.2):
        """Per output pixel: opaque when the silhouette covers >= cov of the cell; colour = nearest palette colour
        to the cell's mean Oklab. With ref (an earlier frame's index map, same palette) the frame is quantised with
        hysteresis: a cell keeps the ref colour when that is within delta of the best match, and keeps the ref
        coverage when its own coverage is within band of the threshold (kills boiling in calm clips)."""
        cell = self.cell
        cnt = np.bincount(cell, minlength=self.n).astype(float)
        m = mask.ravel().astype(float)
        on = np.bincount(cell, weights=m, minlength=self.n)
        frac = on / np.maximum(cnt, 1)
        sums = [np.bincount(cell, weights=lab[..., k].ravel() * m, minlength=self.n) for k in range(3)]
        mean = np.stack(sums, -1) / np.maximum(on, 1)[:, None]
        opaque = frac >= cov
        if ref is not None:
            r = ref.ravel()
            amb = np.abs(frac - cov) < band
            opaque = np.where(amb, r >= 0, opaque) & (on > 0)
        idx = np.full(self.n, -1, int)
        idx[opaque] = nearest(mean[opaque], lab_pal)
        if ref is not None and delta > 0:
            r = ref.ravel()
            both = opaque & (r >= 0)
            m = mean[both]
            d_best = np.sqrt(((m - lab_pal[idx[both]]) ** 2).sum(-1))
            d_ref = np.sqrt(((m - lab_pal[r[both]]) ** 2).sum(-1))
            keep = d_ref <= d_best + delta
            sel = np.nonzero(both)[0][keep]
            idx[sel] = r[sel]
        g = None
        if glow is not None:
            gf = np.bincount(cell, weights=glow.ravel().astype(float), minlength=self.n) / np.maximum(cnt, 1)
            g = (gf >= glow_cov).reshape(self.h, self.w)
        return idx.reshape(self.h, self.w), g


    def cover(self, m, cov=0.12):
        """Output pixels where a canvas-resolution mask covers at least cov of the cell."""
        cnt = np.bincount(self.cell, minlength=self.n).astype(float)
        f = np.bincount(self.cell, weights=m.ravel().astype(float), minlength=self.n) / np.maximum(cnt, 1)
        return (f >= cov).reshape(self.h, self.w)


def glow_masks(mask, lab, cfgs, spec, k):
    """One canvas-resolution glow mask per glow config (None where the clip turns it off)."""
    out = []
    for gi, cfg in enumerate(cfgs):
        box = spec.get('glowBox', cfg['box']) if gi == 0 else spec.get('glowBoxes', {}).get(str(gi), cfg['box'])
        if not box or k >= spec.get('glowUntil', 1 << 30):
            out.append(None)
            continue
        out.append(glow_mask(mask, lab, dict(cfg, box=box)))
    return out


# ---- rows made in code -------------------------------------------------------------------------------------------

def warp(idx, emit, foot_y, fn):
    """Remap a reduced cel pixel-exactly: out(y, x) = in(fn(y, x)) (nearest), for the index and emissive maps."""
    H, W = idx.shape
    ys, xs = np.mgrid[0:H, 0:W]
    sy, sx = fn(ys.astype(float), xs.astype(float))
    sy = np.rint(sy).astype(int)
    sx = np.rint(sx).astype(int)
    ok = (sy >= 0) & (sy < H) & (sx >= 0) & (sx < W)
    o = np.full_like(idx, -1)
    e = np.full_like(emit, -1)
    o[ok] = idx[sy[ok], sx[ok]]
    e[ok] = emit[sy[ok], sx[ok]]
    return o, e


def drop_fringe(mask, rgb, lab, rules):
    """The fringe a soft glow leaves on the green screen (the tan / olive ring round a spell orb) is background: in
    each rule's box, the pixels meeting every test given (maxC / minL / maxL in Oklab, "hue": [a, b] degrees,
    "maxBlue": the sRGB blue channel at most) leave the mask."""
    mask = mask.copy()
    for dr in rules:
        x0, y0, x1, y1 = dr['box']
        sub = lab[y0:y1, x0:x1]
        hit = (np.hypot(sub[..., 1], sub[..., 2]) < dr.get('maxC', 9)) & (sub[..., 0] > dr.get('minL', 0.0)) \
            & (sub[..., 0] < dr.get('maxL', 9))
        if 'hue' in dr:
            hdeg = np.degrees(np.arctan2(sub[..., 2], sub[..., 1])) % 360
            hit &= (hdeg >= dr['hue'][0]) & (hdeg <= dr['hue'][1])
        if 'maxBlue' in dr:
            hit &= rgb[y0:y1, x0:x1, 2] <= dr['maxBlue']
        mask[y0:y1, x0:x1] &= ~hit
    return mask


def synth_rows(P, reduced, grid, k_rank, fig_px, pal, lab_full, hexes):
    """Rows of the manifest made in code ("synth": breath / flinch / seq), then every row in sheet order with the
    hidden source rows dropped. k_rank = this rank's figure height / rank 1's (amplitudes are rank-1 px)."""
    clips = P['clips']
    out = {}
    order = [c for c in CLIP_ORDER if c in clips] + [c for c in clips if c not in CLIP_ORDER]

    def src_of(spec):
        s = spec.get('src', 'still')
        if s == 'still':
            return reduced['@still'][0]
        return reduced[s['clip']][s.get('k', 0)]

    fy = grid.AY                       # foot row of the grid (the reduced maps are the whole grid)
    for name in order:
        spec = clips[name]
        kind = spec.get('synth')
        if not kind:
            out[name] = reduced[name]
            continue
        if kind == 'seq':
            out[name] = [reduced[c][i] if c in reduced else out[c][i] for c, i in spec['seq']]
            continue
        idx0, em0 = src_of(spec)
        n = spec.get('frames', 8 if kind == 'breath' else 4)
        rows = []
        if kind == 'breath':
            amp = max(1.0, spec.get('amp', 2.0) * k_rank)
            sway = spec.get('sway', 0.0) * k_rank
            pivot = fy - spec.get('pivot', 0.5) * fig_px
            ramp = max(1.0, spec.get('ramp', 0.2) * fig_px)
            top = fy - fig_px
            for f in range(n):
                ph = 0.5 - 0.5 * np.cos(2 * np.pi * f / n)          # 0 -> 1 -> 0 over the loop
                b = np.round(amp * ph)
                sw = np.round(sway * np.sin(2 * np.pi * f / n))
                def fn(y, x, b=b, sw=sw):
                    w = np.clip((pivot - y) / ramp, 0, 1)            # 0 below the pivot, 1 a ramp above it
                    lean = np.clip((pivot - y) / max(1.0, pivot - top), 0, 1)
                    return y + b * w, x - sw * lean
                rows.append(warp(idx0, em0, fy, fn))
        elif kind == 'flinch':
            lean = spec.get('lean', 0.07) * fig_px
            squash = spec.get('squash', 0.03) * fig_px
            steps = spec.get('steps', [1.0, 0.6, 0.25, 0.0])[:n]
            flash = hexes.index(spec.get('flash', 'f5efda').lower())
            for f, a in enumerate(steps):
                dx = np.round(lean * a)
                dy = np.round(squash * a)
                def fn(y, x, dx=dx, dy=dy):
                    h = np.clip((fy - y) / fig_px, 0, 1.5)
                    return fy - (fy - y) * (fig_px / max(1.0, fig_px - dy)), x + dx * h
                i2, e2 = warp(idx0, em0, fy, fn)
                if f == 0 and spec.get('flash', 'f5efda'):
                    # the lit rim of the silhouette (edges facing up / the key light's left) catches the blow's flash
                    op = i2 >= 0
                    Pd = np.pad(op, 1)
                    rim = op & ~(Pd[:-2, 1:-1] & Pd[1:-1, :-2])
                    i2 = i2.copy()
                    i2[rim & (e2 < 0)] = flash
                rows.append((i2, e2))
        elif kind == 'shimmer':
            # the figure holds still while its glowing pixels (a halo of fire, candle flames) lick upward: bands over
            # the given colours that rise one pixel a frame
            cols = [hexes.index(h.lower()) for h in spec.get('colors', ['ff7a36', 'ffb35c', 'fff0a8', 'ffb35c'])]
            for f in range(n):
                i2, e2 = idx0.copy(), em0.copy()
                ys, xs = np.nonzero(e2 >= 0)
                t = (ys + f * spec.get('speed', 1) + (xs * 7) % 5) // spec.get('band', 2)
                v = np.array(cols)[t % len(cols)]
                i2[ys, xs] = v
                e2[ys, xs] = v
                rows.append((i2, e2))
        else:
            raise SystemExit(f'unknown synth "{kind}" for clip {name}')
        out[name] = rows
    return {k: v for k, v in out.items() if not clips[k].get('hidden')}


def cleanup(idx):
    """Remove orphan opaque pixels (no 4-neighbour) and fill 1-pixel holes (4 opaque neighbours)."""
    op = idx >= 0
    p = np.pad(op, 1)
    n4 = p[:-2, 1:-1].astype(int) + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]
    out = idx.copy()
    out[op & (n4 == 0)] = -1
    holes = ~op & (n4 == 4)
    if holes.any():
        P = np.pad(idx, 1, constant_values=-1)
        neigh = np.stack([P[:-2, 1:-1], P[2:, 1:-1], P[1:-1, :-2], P[1:-1, 2:]], -1)
        out[holes] = neigh[holes].max(-1)
    return out


def despeckle(idx, min_px):
    """Drop 8-connected opaque blobs smaller than min_px pixels (stray specks the video model sprays around)."""
    if min_px <= 1:
        return idx
    op = idx >= 0
    seen = np.zeros_like(op)
    out = idx.copy()
    H, W = op.shape
    for y0, x0 in zip(*np.nonzero(op)):
        if seen[y0, x0]:
            continue
        stack = [(y0, x0)]; seen[y0, x0] = True; blob = []
        while stack:
            y, x = stack.pop(); blob.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < H and 0 <= xx < W and op[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True; stack.append((yy, xx))
        if len(blob) < min_px:
            ys, xs = zip(*blob)
            out[list(ys), list(xs)] = -1
    return out


def choose_subpalette(lab, mask, grid, lab_full, size, keep_idx):
    idx, _ = grid.reduce(lab, mask, None, lab_full)
    used = idx[idx >= 0]
    counts = np.bincount(used, minlength=len(lab_full))
    order = [i for i in np.argsort(-counts) if counts[i] > 0]
    chosen = list(dict.fromkeys(list(keep_idx) + order))[:max(size, len(keep_idx))]
    return sorted(chosen)


# ---- pack --------------------------------------------------------------------------------------------------------

def glow_mask(mask, lab, cfg):
    """Source pixels that glow: bright, warm and saturated inside the glow box (eyes)."""
    g = np.zeros(mask.shape, bool)
    x0, y0, x1, y1 = cfg['box']
    sub = lab[y0:y1, x0:x1]
    L, A, B = sub[..., 0], sub[..., 1], sub[..., 2]
    C = np.hypot(A, B)
    # Optional colour gates for non-amber emitters, e.g. a red votive and pearl-white eyes.
    if cfg.get('gates'):
        hits = np.zeros(L.shape, bool)
        for v in cfg['gates']:
            hits |= ((L >= v['minL']) & (A >= v.get('minA', -1)) & (A <= v.get('maxA', 1))
                     & (B >= v.get('minB', -1)) & (B <= v.get('maxB', 1)) & (C <= v.get('maxC', 1)))
        g[y0:y1, x0:x1] = hits & mask[y0:y1, x0:x1]
        return g
    if cfg.get('hue') is not None:
        # a cold or violet glow: the pixel's hue within hueTol (radians) of the asked Oklab direction
        ha = np.arctan2(cfg['hue'][1], cfg['hue'][0])
        dh = np.abs((np.arctan2(B, A) - ha + np.pi) % (2 * np.pi) - np.pi)
        warm = (dh <= cfg.get('hueTol', 0.6)) & (C >= cfg.get('minC', 0.09))
    else:
        warm = (B > 0.04) & (C >= cfg.get('minC', 0.09))
    sub_g = mask[y0:y1, x0:x1] & (L >= cfg.get('minL', 0.6)) & warm
    if _label is not None:
        # keep only small, hot blobs (eyes): rot patches are as warm but larger and duller
        lb, n = _label(sub_g, structure=np.ones((3, 3)))
        for i in range(1, n + 1):
            blob = lb == i
            if blob.sum() > cfg.get('maxBlob', 400) or L[blob].mean() < cfg.get('blobL', 0.72) \
                    or C[blob].max() < cfg.get('blobC', 0.14):
                sub_g[blob] = False
    g[y0:y1, x0:x1] = sub_g
    return g


def cmd_pack(a):
    man = json.load(open(a.manifest))
    P = man['pack']
    cid = man['id']
    root = P['root'] if os.path.isabs(P['root']) else os.path.join(a.local, P['root'])
    canvas = P.get('canvas', 1024)
    global FIT
    FIT = bool(P.get('fit'))
    hexes, pal = load_palette()
    lab_full = srgb_to_oklab(pal)
    foot = (P['anchorX'], P['footY'])
    fig_h = P['footY'] - P['headY']
    hu = man['heightUnits']
    dists = {r: float(P.get('dist', {}).get(str(r), DIST[r])) for r in DIST}
    targets = {r: hu * FOCAL / dists[r] for r in DIST}
    glow_cfg = P.get('glow')
    glow_cfgs = P.get('glows') or ([glow_cfg] if glow_cfg else [])
    spec_clip = lambda n: P['clips'][n]

    still_rgb = load_frame(os.path.join(root, P['still']), canvas)
    still_mask, still_rgb = key_green(still_rgb)
    ys, xs = np.nonzero(still_mask)
    full_box = (max(xs.min() - 40, 0), max(ys.min() - 40, 0), min(xs.max() + 40, canvas), min(ys.max() + 40, canvas))
    T_full = box_template(still_mask, full_box)
    T_head = box_template(still_mask, P['headBox']) if P.get('headBox') else None

    # 1. load, key and stabilise every picked frame (canvas resolution):
    #    camera = the clip's raw frame 0 (same pose as the still) matched to the still by its whole silhouette;
    #    body  = per frame (align "track"), the head box matched over a scale sweep: the video models shrink or grow
    #            the figure mid-action (feet unmoved), so the frame is re-scaled about the foot point to keep the
    #            head the size of the still's. "hold" = camera only (dying: the head leaves its box).
    clips = {}
    log = {}
    real = [c for c in CLIP_ORDER if c in P['clips']] + [c for c in P['clips'] if c not in CLIP_ORDER]
    for name in [c for c in real if 'synth' not in P['clips'][c]]:
        spec = P['clips'][name]
        files = sorted(glob.glob(os.path.join(root, spec['frames'], '*.png')))
        frames = []
        log[name] = []
        mode = spec.get('align', 'track')
        m0, _ = key_green(load_frame(files[spec.get('ref', 0)], canvas))
        cam = spec.get('camera') or (match(m0, T_full, foot, smin=0.8, smax=1.25) if mode != 'none' else (1.0, 0, 0))
        sb_list = []
        shifts = []
        raw = []
        for k, fi in enumerate(spec['pick']):
            if isinstance(fi, str):          # a repaired / hand-made frame (path under root), same video coordinates
                rgb = load_frame(os.path.join(root, fi), canvas)
            else:
                rgb = load_frame(files[fi], canvas)
            if spec.get('blend') and not isinstance(fi, str):            # average with neighbours (calm idle loops: less boiling)
                nb = [load_frame(files[j], canvas).astype(float) for j in (fi - 1, fi + 1) if 0 <= j < len(files)]
                rgb = ((rgb.astype(float) * 2 + sum(nb)) / (2 + len(nb))).round().astype(np.uint8)
            mask, rgb = key_green(rgb, spec.get('minBlob', P.get('minBlob', 400)), spec.get('keyLoose', False))
            if tuple(cam) != (1.0, 0, 0):
                rgb, mask = apply(rgb, mask, *cam, foot)
            sb = 1.0
            if 'holdFrom' in spec and k >= spec['holdFrom'] and sb_list:
                sb = sb_list[-1]             # the head left its box (lying on the floor): keep the last body scale
            elif mode == 'track' and (T_head is not None or 'trackBox' in spec):
                T = box_template(still_mask, spec['trackBox']) if 'trackBox' in spec else T_head
                sb, tx, ty = match(mask, T, foot, smin=spec.get('smin', P.get('smin', 0.85)),
                                   smax=spec.get('smax', P.get('smax', 1.2)), maxshift=spec.get('shift', P.get('headShift', 240)))
                if spec.get('useShift'):
                    # the legs moved (a step / a push-in of the camera): put them back on the feet line, and only
                    # partly undo the scale (scaleBlend) so the head keeps most of its size
                    sb = 1 + (sb - 1) * spec.get('scaleBlend', 1.0)
                    shifts.append((tx, ty))
            sb_list.append(sb)
            raw.append((rgb, mask))
        # smooth the body scale over time (median of 3) and apply manual fixes
        sbs = np.array(sb_list)
        if len(sbs) >= 3 and spec.get('smooth', True):
            hf = spec.get('holdFrom', len(sbs))
            sm = np.array([np.median(sbs[max(0, i - 1):min(i + 2, hf)]) for i in range(hf)])
            sbs = np.concatenate([sm, np.full(len(sbs) - hf, sm[-1] if hf else 1.0)])
        for k, ((rgb, mask), fi) in enumerate(zip(raw, spec['pick'])):
            sb = spec.get('fix', {}).get(str(k), float(sbs[k]))
            sb = float(sbs[k]) if isinstance(sb, list) else sb
            tx, ty = shifts[k] if shifts else (0, 0)
            fx = spec.get('fix', {}).get(str(k))
            if isinstance(fx, list):
                sb, tx, ty = fx
            if abs(sb - 1.0) > 1e-3 or tx or ty:
                rgb, mask = apply(rgb, mask, sb, tx, ty, foot)
            if 'ground' in spec and k >= spec['ground']:
                # a body lying down: the video model lays it further back (higher in the frame); put its lowest
                # pixel on the foot line, where the creature stands
                rows = np.nonzero(mask.any(1))[0]
                drop = foot[1] - int(rows.max()) if len(rows) else 0
                if drop > 0:
                    rgb, mask = apply(rgb, mask, 1.0, 0, drop, foot)
            log[name].append((fi, round(float(sb), 3)))
            lab = srgb_to_oklab(rgb)
            if spec.get('drop'):
                mask = drop_fringe(mask, rgb, lab, spec['drop'])
            lab_glow = lab
            if spec.get('grade', P.get('grade')):   # colour grade before quantising (e.g. greyer, colder flesh); a clip may have its own
                gr = spec.get('grade', P.get('grade'))
                lab = lab.copy()
                lab[..., 1:] *= gr.get('sat', 1.0)
                lab[..., 1] += gr.get('da', 0.0)
                lab[..., 2] += gr.get('db', 0.0)
                lab[..., 0] = lab[..., 0] * gr.get('contrast', 1.0) + gr.get('dL', 0.0)
            g = glow_masks(mask, lab_glow, glow_cfgs, spec, k)
            frames.append((lab, mask, g))
        clips[name] = frames
        print(f'{cid} {name}: camera {tuple(round(float(v), 3) for v in cam)}; body ' + ' '.join(f'{fi}:{s}' for fi, s in log[name]))

    # the still itself, keyed and graded like a frame: the source of synth rows with "src": "still"
    if any(c.get('synth') and c.get('src', 'still') == 'still' for c in P['clips'].values()):
        lab_s = srgb_to_oklab(still_rgb)
        if P.get('grade'):
            gr = P['grade']
            lab_s = lab_s.copy()
            lab_s[..., 1:] *= gr.get('sat', 1.0)
            lab_s[..., 1] += gr.get('da', 0.0)
            lab_s[..., 2] += gr.get('db', 0.0)
            lab_s[..., 0] = lab_s[..., 0] * gr.get('contrast', 1.0) + gr.get('dL', 0.0)
        clips['@still'] = [(lab_s, still_mask, glow_masks(still_mask, srgb_to_oklab(still_rgb), glow_cfgs, {}, 0))]

    # 2. per rank: sub-palette, grid, reduce, cell bounds
    out_dir = os.path.join(a.out, cid)
    os.makedirs(out_dir, exist_ok=True)
    keep = [hexes.index(h.lower()) for h in P.get('palette', {}).get('keep', [])]
    glow_cols_all = [[hexes.index(h.lower()) for h in gc.get('colors', [])] for gc in glow_cfgs]
    still_lab = srgb_to_oklab(still_rgb)
    if P.get('grade'):
        gr = P['grade']
        still_lab[..., 1:] *= gr.get('sat', 1.0)
        still_lab[..., 1] += gr.get('da', 0.0)
        still_lab[..., 2] += gr.get('db', 0.0)
        still_lab[..., 0] = still_lab[..., 0] * gr.get('contrast', 1.0) + gr.get('dL', 0.0)
    ranks_json = {}
    review = {}
    for r in DIST:
        c = fig_h / targets[r]
        grid = Grid(c, foot[0], foot[1], canvas)
        sub = choose_subpalette(still_lab, still_mask, grid, lab_full, P.get('palette', {}).get('size', 32), keep)
        lab_sub = lab_full[sub]
        reduced = {}
        for name, frames in clips.items():
            outs = []
            cspec = P['clips'].get(name, {})
            delta = cspec.get('stable', P.get('stable', 0.0))
            ref_local = None
            for fk, (lab, mask, gl) in enumerate(frames):
                idx, _ = grid.reduce(lab, mask, None, lab_sub, cov=P.get('coverage', 0.5),
                                     ref=ref_local if delta > 0 else None, delta=delta, band=cspec.get('band', 0.2))
                if delta > 0 and (ref_local is None or not cspec.get('loop')):
                    ref_local = idx          # loops: every frame against frame 0; others: against the previous frame
                idx = np.where(idx >= 0, np.array(sub)[np.maximum(idx, 0)], -1)
                idx = cleanup(idx)
                idx = despeckle(idx, int(round(cspec.get('despeckle', P.get('despeckle', 6)) * (targets[r] / targets[1]) ** 2)))
                emit = np.full(idx.shape, -1, int)
                for gi, g in enumerate(gl or []):
                    if g is None:
                        continue
                    gm = grid.cover(g, glow_cfgs[gi].get('cov', 0.12))
                    if not gm.any():
                        continue
                    glow_cols = glow_cols_all[gi]
                    gcol = glow_cols[0] if glow_cols else hexes.index('ffb35c')
                    core = glow_cols[1] if len(glow_cols) > 1 else gcol
                    gm &= idx >= 0
                    if glow_cfgs[gi].get('recolor', True) is False or glow_cfgs[gi].get('preserveColor'):
                        # keep the quantised colours (a flame's own gradient, a votive): only mark the pixels emissive
                        emit[gm] = idx[gm]
                        continue
                    idx[gm] = gcol
                    emit[gm] = gcol
                    # ranks 1-2: glow blobs wider than one pixel get the hot core colour in their centre
                    if r <= 2 and core != gcol:
                        P2 = np.pad(gm, 1)
                        inner = gm & P2[:-2, 1:-1] & P2[2:, 1:-1] & P2[1:-1, :-2] & P2[1:-1, 2:]
                        idx[inner] = core
                        emit[inner] = core
                outs.append((idx, emit))
            reduced[name] = outs
        reduced = synth_rows(P, reduced, grid, targets[r] / targets[1], targets[r], pal, lab_full, hexes)
        # union bbox over every frame, relative to the grid
        ys, xs = [], []
        for outs in reduced.values():
            for idx, _ in outs:
                yy, xx = np.nonzero(idx >= 0)
                if len(yy):
                    ys += [yy.min(), yy.max()]; xs += [xx.min(), xx.max()]
        y0, y1, x0, x1 = min(ys) - 1, max(ys) + 2, min(xs) - 1, max(xs) + 2
        # keep the anchor horizontally centred in the cell (the runtime centres billboards on anchorX anyway)
        half = max(grid.AX - x0, x1 - grid.AX)
        x0, x1 = grid.AX - half, grid.AX + half
        y1 = max(y1, grid.AY + 1)
        cw, ch = x1 - x0, y1 - y0
        cols = max(len(v) for v in reduced.values())
        names = list(reduced)
        sheet = np.zeros((len(names) * ch, cols * cw, 4), np.uint8)
        emit_sheet = np.zeros_like(sheet)
        any_emit = False
        for row, name in enumerate(names):
            for col, (idx, emit) in enumerate(reduced[name]):
                crop = idx[max(y0, 0):y1, max(x0, 0):x1]
                ecrop = emit[max(y0, 0):y1, max(x0, 0):x1]
                oy, ox = max(0, -y0), max(0, -x0)
                cell = np.zeros((ch, cw, 4), np.uint8)
                ecell = np.zeros((ch, cw, 4), np.uint8)
                op = crop >= 0
                cell[oy:oy + crop.shape[0], ox:ox + crop.shape[1]][op] = np.c_[pal[crop[op]].astype(np.uint8), np.full(op.sum(), 255, np.uint8)]
                eo = ecrop >= 0
                if eo.any():
                    any_emit = True
                    ecell[oy:oy + crop.shape[0], ox:ox + crop.shape[1]][eo] = np.c_[pal[ecrop[eo]].astype(np.uint8), np.full(eo.sum(), 255, np.uint8)]
                sheet[row * ch:(row + 1) * ch, col * cw:(col + 1) * cw] = cell
                emit_sheet[row * ch:(row + 1) * ch, col * cw:(col + 1) * cw] = ecell
        save_indexed(sheet, os.path.join(out_dir, f'r{r}.png'))
        spec = {'file': f'r{r}.png'}
        if any_emit:
            save_indexed(emit_sheet, os.path.join(out_dir, f'r{r}.emit.png'))
            spec['emit'] = f'r{r}.emit.png'
        spec.update({'cellW': int(cw), 'cellH': int(ch), 'anchorX': int(grid.AX - x0), 'anchorY': int(grid.AY - y0)})
        if dists[r] != DIST[r]:
            spec['dist'] = P['dist'][str(r)]      # as the manifest writes it (2 or 2.0)
        ranks_json[str(r)] = spec
        review[r] = (sheet, emit_sheet, cw, ch, names, {n: len(v) for n, v in reduced.items()})
        print(f'  rank {r}: figure {targets[r]:.0f} px, grid cell {c:.2f} canvas px, sprite cell {cw}x{ch}, '
              f'anchor ({spec["anchorX"]},{spec["anchorY"]}), {len(sub)} colours')

    clips_json = {}
    for row, name in enumerate(review[1][4]):
        spec = P['clips'][name]
        cj = {'row': row, 'frames': review[1][5][name], 'fps': spec.get('fps', 10)}
        if spec.get('loop'):
            cj['loop'] = True
        if 'impactFrame' in spec:
            cj['impactFrame'] = spec['impactFrame']
        clips_json[name] = cj
    actor = {'id': cid, 'heightUnits': hu, 'ranks': ranks_json, 'clips': clips_json}
    if P.get('lights') is not None:
        actor['lights'] = P['lights']
    elif glow_cfg and glow_cfg.get('lights'):
        actor['lights'] = glow_cfg['lights']
    with open(os.path.join(out_dir, 'actor.json'), 'w') as f:
        json.dump(actor, f, indent=1)
        f.write('\n')
    if a.review:
        write_review(cid, review, clips_json, a.review)
    print(f'wrote {out_dir}')


def save_indexed(rgba, path):
    """Save an RGBA array with binary alpha as an exact palette PNG (index 0 = transparent): ~4x smaller."""
    op = rgba[..., 3] > 0
    cols, inv = np.unique(rgba[op][:, :3], axis=0, return_inverse=True)
    if len(cols) > 255:
        Image.fromarray(rgba).save(path, optimize=True)
        return
    idx = np.zeros(rgba.shape[:2], np.uint8)
    idx[op] = inv.ravel() + 1
    im = Image.fromarray(idx, 'P')
    im.putpalette([0, 0, 0] + cols.astype(np.uint8).ravel().tolist())
    im.save(path, optimize=True, transparency=0)


# ---- review ------------------------------------------------------------------------------------------------------

def write_review(cid, review, clips_json, out):
    os.makedirs(out, exist_ok=True)
    # contact sheet: per rank a block (rows = clips), scaled so rank 1 is x2 and every rank keeps its relative size
    blocks = []
    for r, (sheet, emit, cw, ch, names, counts) in review.items():
        im = Image.fromarray(sheet)
        bg = Image.new('RGBA', im.size, BG + (255,))
        # cell borders for reading
        d = ImageDraw.Draw(bg)
        for i in range(0, im.width, cw):
            for j in range(0, im.height, ch):
                d.rectangle([i, j, i + cw - 1, j + ch - 1], outline=(32, 29, 44, 255))
        bg.alpha_composite(im)
        blocks.append((r, bg.convert('RGB')))
    scale = 2
    W = max(b.width for _, b in blocks) * scale + 40
    H = sum(b.height * scale + 30 for _, b in blocks) + 20
    cs = Image.new('RGB', (W, H), (10, 9, 14))
    d = ImageDraw.Draw(cs)
    y = 10
    for r, b in blocks:
        d.text((20, y), f'{cid} rank {r}  rows: {", ".join(review[r][4])}', fill=(220, 200, 150))
        cs.paste(b.resize((b.width * scale, b.height * scale), Image.NEAREST), (20, y + 16))
        y += b.height * scale + 30
    cs.save(os.path.join(out, f'{cid}_sheet.png'))
    # GIFs per clip and rank, upscaled to a common display size (rank 1 x3), on the dungeon-dark background
    for r, (sheet, emit, cw, ch, names, counts) in review.items():
        sc = max(2, int(round(3 * review[1][3] / ch)))
        for row, name in enumerate(names):
            fps = clips_json[name]['fps']
            ims = []
            for col in range(counts[name]):
                cell = Image.fromarray(sheet[row * ch:(row + 1) * ch, col * cw:(col + 1) * cw])
                bg = Image.new('RGBA', cell.size, BG + (255,))
                bg.alpha_composite(cell)
                ims.append(bg.convert('RGB').resize((cw * sc, ch * sc), Image.NEAREST))
            if name == 'dying':
                ims += [ims[-1]] * 6
            ims[0].save(os.path.join(out, f'{cid}_{name}_r{r}.gif'), save_all=True, append_images=ims[1:],
                        duration=int(1000 / fps), loop=0)


def cmd_lineup(a):
    """Review page for several packed actors: lineup.png (every actor at every rank, true relative size, x2, on a
    floor line, idle frame 0 / attack impact / last dying frame) and review.html linking the per-clip GIFs."""
    actors = [json.load(open(os.path.join(d, 'actor.json'))) | {'_dir': d} for d in a.actors]
    def cell(act, r, clip, col):
        sp = act['ranks'][str(r)]
        im = Image.open(os.path.join(act['_dir'], sp['file'])).convert('RGBA')
        row = act['clips'][clip]['row']
        return im.crop((col * sp['cellW'], row * sp['cellH'], (col + 1) * sp['cellW'], (row + 1) * sp['cellH'])), sp
    picks = [('idle', lambda c: 0), ('attack', lambda c: c.get('impactFrame', 0)), ('dying', lambda c: c['frames'] - 1)]
    sc, pad = 2, 12
    blocks = []
    for label, f in picks:
        row_ims = []
        for r in DIST:
            x = 0
            parts = []
            for act in actors:
                if label not in act['clips']:
                    continue
                im, sp = cell(act, r, label, f(act['clips'][label]))
                parts.append((x, im, sp)); x += sp['cellW'] + pad
            W = x
            H = max(sp['anchorY'] for _, _, sp in parts) + max(sp['cellH'] - sp['anchorY'] for _, _, sp in parts)
            base = max(sp['anchorY'] for _, _, sp in parts)
            canvas = Image.new('RGBA', (W, H + 4), BG + (255,))
            d = ImageDraw.Draw(canvas)
            d.line([0, base, W, base], fill=(40, 36, 52, 255))
            for x0, im, sp in parts:
                canvas.alpha_composite(im, (x0, base - sp['anchorY']))
            row_ims.append(canvas)
        blocks.append((label, row_ims))
    W = max(sum(i.width for i in rows) + pad * len(rows) for _, rows in blocks) * sc + 20
    H = sum(max(i.height for i in rows) * sc + 26 for _, rows in blocks) + 10
    out = Image.new('RGB', (W, H), (10, 9, 14))
    d = ImageDraw.Draw(out)
    y = 6
    for label, rows in blocks:
        d.text((10, y), f'{label}: ranks 1-4 (true relative size, x{sc}); ' + ', '.join(x['id'] for x in actors), fill=(220, 200, 150))
        x = 10
        h = max(i.height for i in rows)
        for im in rows:
            out.paste(im.convert('RGB').resize((im.width * sc, im.height * sc), Image.NEAREST), (x, y + 18 + (h - im.height) * sc))
            x += (im.width + pad) * sc
        y += h * sc + 26
    out.save(os.path.join(a.out, 'lineup.png'))
    html = ['<!doctype html><meta charset=utf-8><title>assets v2 enemies</title><style>body{background:#0b0a10;color:#cbbd98;'
            'font:14px sans-serif;margin:20px}img{image-rendering:pixelated;margin:4px;vertical-align:bottom}'
            'figure{display:inline-block;margin:6px}h2{margin-top:28px}</style>',
            '<h1>Assets v2 - Ossuary enemies</h1><p><img src="lineup.png"></p>']
    for act in actors:
        cid = act['id']
        html.append(f'<h2>{cid}</h2><p>clips: ' + ', '.join(f'{k} ({v["frames"]} f @ {v["fps"]} fps'
                    + (f', impact {v["impactFrame"]}' if 'impactFrame' in v else '') + ')' for k, v in act['clips'].items()) + '</p>')
        for clip in act['clips']:
            html.append('<div>' + ''.join(f'<figure><img src="{cid}_{clip}_r{r}.gif"><figcaption>{clip} r{r}</figcaption></figure>'
                                          for r in DIST) + '</div>')
        html.append(f'<p><img src="{cid}_sheet.png" width=1200></p>')
    open(os.path.join(a.out, 'review.html'), 'w').write('\n'.join(html))
    print(f'lineup.png + review.html -> {a.out}')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest='cmd', required=True)
    e = sp.add_parser('extract'); e.add_argument('video'); e.add_argument('frames'); e.add_argument('--fps', type=float)
    i = sp.add_parser('index'); i.add_argument('frames'); i.add_argument('out'); i.add_argument('--every', type=int, default=1)
    i.add_argument('--thumb', type=int, default=200); i.add_argument('--cols', type=int, default=10)
    p = sp.add_parser('pack'); p.add_argument('manifest'); p.add_argument('--out', default='assets/v2/actors')
    p.add_argument('--review')
    p.add_argument('--local', default=os.environ.get('DS_MAIN_CHECKOUT', '/Users/noghartt/www/dungeonslash'),
                   help='checkout holding local/assets-v2 (relative pack roots resolve against it)')
    lu = sp.add_parser('lineup'); lu.add_argument('out'); lu.add_argument('actors', nargs='+')
    a = ap.parse_args()
    {'extract': cmd_extract, 'index': cmd_index, 'pack': cmd_pack, 'lineup': cmd_lineup}[a.cmd](a)


if __name__ == '__main__':
    main()
