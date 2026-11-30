"""pix — a small paint-then-pixelate toolkit for the v3 reference frames (Opus).

Pipeline (per frame):
  1. paint in a float LINEAR-RGB buffer at S x the target grid (S = 2 by default, 1280x720 for a 640x360 frame),
     using value fields (noise that follows form, pseudo-normals from distance transforms, lights, fog, glows);
     every call takes coordinates in TARGET pixels, the buffer handles the supersampling;
  2. a parallel "dither allowance" field (0 = clean clusters, 1 = ordered dither allowed) is painted with the colour:
     sky, fog and glow falloffs carry it, surfaces do not;
  3. area-downsample to the target grid, quantize to the master palette in CIE Lab (2-colour ordered Bayer dither
     only where the allowance is > 0, between ramp neighbours), remove orphan pixels outside dither zones;
  4. hand-placed details on the final indexed grid (flames, eyes, glints, rivets) through `Grid`.

Nothing here reads reference images. Palette = src/render/pixel/palette.ts (parsed, the single source of truth).
"""
from __future__ import annotations

import os
import re

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..', '..'))

# ---------------------------------------------------------------------------------------------------------------
# palette


def load_ramps() -> dict[str, list[str]]:
    src = open(os.path.join(REPO, 'src/render/pixel/palette.ts')).read()
    body = src[src.index('export const RAMPS'):src.index('} as const')]
    ramps: dict[str, list[str]] = {}
    for m in re.finditer(r'(\w+):\s*\[([^\]]*)\]', body, re.S):
        ramps[m.group(1)] = re.findall(r"'(#[0-9a-fA-F]{6})'", m.group(2))
    return ramps


RAMPS = load_ramps()
NAMES: list[str] = []
HEX: list[str] = []
for _n, _r in RAMPS.items():
    for _i, _h in enumerate(_r):
        NAMES.append(f'{_n}.{_i}')
        HEX.append(_h)
PAL8 = np.array([[int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)] for h in HEX], np.uint8)
INDEX = {n: i for i, n in enumerate(NAMES)}


def srgb2lin(c):
    c = np.asarray(c, np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(np.asarray(c, np.float64), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def lab_from_lin(lin):
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = lin @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(np.maximum(xyz, 0)), (24389 / 27 * xyz + 16) / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


PAL_LIN = srgb2lin(PAL8 / 255.0)
PAL_LAB = lab_from_lin(PAL_LIN)


def C(ref: str | tuple, k: float = 1.0) -> np.ndarray:
    """Colour as LINEAR rgb. 'night.3', '#aabbcc', or a mix 'night.3>violet.2:0.4'. k scales (light energy)."""
    if isinstance(ref, (tuple, list, np.ndarray)):
        return np.asarray(ref, np.float64) * k
    if '>' in ref:
        a, rest = ref.split('>')
        b, t = rest.split(':')
        return (C(a) * (1 - float(t)) + C(b) * float(t)) * k
    if ref.startswith('#'):
        return srgb2lin(np.array([int(ref[1:3], 16), int(ref[3:5], 16), int(ref[5:7], 16)]) / 255.0) * k
    return PAL_LIN[INDEX[ref]] * k


def ramp_lin(stops: list, n: int = 256) -> np.ndarray:
    """A colour ramp (lookup table n x 3, linear rgb) through the given colour refs, evenly spaced (or (pos, ref))."""
    pts = []
    for i, s in enumerate(stops):
        if isinstance(s, tuple) and isinstance(s[0], (int, float)) and not isinstance(s[1], (int, float)):
            pts.append((float(s[0]), C(s[1])))
        else:
            pts.append((i / max(1, len(stops) - 1), C(s)))
    xs = np.array([p[0] for p in pts])
    cs = lin2srgb(np.array([p[1] for p in pts]))  # interpolate in sRGB: perceptually even steps
    t = np.linspace(0, 1, n)
    return srgb2lin(np.stack([np.interp(t, xs, cs[:, k]) for k in range(3)], -1))


def lut(table: np.ndarray, v) -> np.ndarray:
    v = np.clip(np.asarray(v), 0, 1)
    return table[(v * (len(table) - 1)).astype(np.int32)]


# ---------------------------------------------------------------------------------------------------------------
# noise (vectorised, deterministic)


def _hash(ix, iy, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + (seed * 982451653 + 1013904223)) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF) / 16777215.0


def hash01(ix, iy, seed=0):
    return _hash(np.asarray(ix), np.asarray(iy), seed)


def vnoise(x, y, seed=0):
    x = np.asarray(x, np.float64)
    y = np.asarray(y, np.float64)
    ix = np.floor(x)
    iy = np.floor(y)
    fx = x - ix
    fy = y - iy
    u = fx * fx * (3 - 2 * fx)
    v = fy * fy * (3 - 2 * fy)
    ix = ix.astype(np.int64)
    iy = iy.astype(np.int64)
    a = _hash(ix, iy, seed)
    b = _hash(ix + 1, iy, seed)
    c = _hash(ix, iy + 1, seed)
    d = _hash(ix + 1, iy + 1, seed)
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v


def fbm(x, y, octaves=5, seed=0, lac=2.0, gain=0.5):
    s = 0.0
    amp = 1.0
    norm = 0.0
    f = 1.0
    for o in range(octaves):
        s = s + amp * vnoise(x * f, y * f, seed + 17 * o)
        norm += amp
        amp *= gain
        f *= lac
    return s / norm


def ridged(x, y, octaves=5, seed=0):
    s = 0.0
    amp = 1.0
    norm = 0.0
    f = 1.0
    for o in range(octaves):
        n = 1 - np.abs(vnoise(x * f, y * f, seed + 31 * o) * 2 - 1)
        s = s + amp * n * n
        norm += amp
        amp *= 0.5
        f *= 2.03
    return s / norm


def worley(x, y, seed=0, jitter=0.9):
    """F1, F2, cell id (0..1), cell centre x, cell centre y."""
    x = np.asarray(x, np.float64)
    y = np.asarray(y, np.float64)
    ix = np.floor(x).astype(np.int64)
    iy = np.floor(y).astype(np.int64)
    F1 = np.full(x.shape, 9.0)
    F2 = np.full(x.shape, 9.0)
    cid = np.zeros(x.shape)
    ccx = np.zeros(x.shape)
    ccy = np.zeros(x.shape)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx = ix + dx
            cy = iy + dy
            px = cx + 0.5 + (_hash(cx, cy, seed) - 0.5) * jitter
            py = cy + 0.5 + (_hash(cx, cy, seed + 1) - 0.5) * jitter
            d = np.hypot(x - px, y - py)
            closer = d < F1
            F2 = np.where(closer, F1, np.minimum(F2, d))
            F1 = np.where(closer, d, F1)
            cid = np.where(closer, _hash(cx, cy, seed + 2), cid)
            ccx = np.where(closer, px, ccx)
            ccy = np.where(closer, py, ccy)
    return F1, F2, cid, ccx, ccy


def smooth(e0, e1, x):
    t = np.clip((np.asarray(x, np.float64) - e0) / (e1 - e0 + 1e-12), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------------------------------------------------------
# canvas


class Canvas:
    def __init__(self, w=640, h=360, s=2, bg='night.0'):
        self.w, self.h, self.s = w, h, s
        self.pw, self.ph = w * s, h * s
        self.rgb = np.zeros((self.ph, self.pw, 3)) + C(bg)
        self.dith = np.zeros((self.ph, self.pw))
        self.protect = np.zeros((self.ph, self.pw))
        ys, xs = np.mgrid[0:self.ph, 0:self.pw]
        self.X = (xs + 0.5) / s  # target-pixel coordinates of each paint sample
        self.Y = (ys + 0.5) / s

    # -- masks (float alpha at paint resolution, coordinates in target pixels) --
    def _blank(self, ss=1):
        return Image.new('L', (self.pw * ss, self.ph * ss), 0)

    def poly(self, pts, ss=2):
        im = self._blank(ss)
        k = self.s * ss
        ImageDraw.Draw(im).polygon([(x * k, y * k) for x, y in pts], fill=255)
        a = np.asarray(im, np.float64) / 255.0
        if ss > 1:
            a = a.reshape(self.ph, ss, self.pw, ss).mean(axis=(1, 3))
        return a

    def polys(self, list_of_pts, ss=2):
        im = self._blank(ss)
        k = self.s * ss
        d = ImageDraw.Draw(im)
        for pts in list_of_pts:
            d.polygon([(x * k, y * k) for x, y in pts], fill=255)
        a = np.asarray(im, np.float64) / 255.0
        if ss > 1:
            a = a.reshape(self.ph, ss, self.pw, ss).mean(axis=(1, 3))
        return a

    def ellipse(self, cx, cy, rx, ry):
        d = ((self.X - cx) / rx) ** 2 + ((self.Y - cy) / ry) ** 2
        edge = 1.0 / (self.s * max(1e-6, min(rx, ry)))
        return np.clip((1 - d) / (2 * edge) + 0.5, 0, 1)

    def rect(self, x0, y0, x1, y1):
        return self.poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])

    def lines(self, segs, width=1.0, ss=2):
        im = self._blank(ss)
        k = self.s * ss
        d = ImageDraw.Draw(im)
        for seg in segs:
            d.line([(x * k, y * k) for x, y in seg], fill=255, width=max(1, int(round(width * k))), joint='curve')
        a = np.asarray(im, np.float64) / 255.0
        if ss > 1:
            a = a.reshape(self.ph, ss, self.pw, ss).mean(axis=(1, 3))
        return a

    # -- compositing --
    def put(self, mask, col, dither=0.0, protect=None):
        m = np.clip(mask, 0, 1)[..., None]
        col = np.asarray(col, np.float64)
        self.rgb = self.rgb * (1 - m) + col * m
        if dither is not None:
            d = dither if np.ndim(dither) else float(dither)
            self.dith = self.dith * (1 - m[..., 0]) + d * m[..., 0]
        if protect is not None:
            self.protect = np.maximum(self.protect, (mask > 0.5) * protect)

    def add(self, light, mask=None, dither=None):
        """Additive light (linear)."""
        l = np.asarray(light, np.float64)
        if mask is not None:
            l = l * np.clip(mask, 0, 1)[..., None]
        self.rgb = self.rgb + l
        if dither is not None:
            lum = l.sum(-1) if l.ndim == 3 else None
            if lum is not None:
                self.dith = np.maximum(self.dith, np.clip(lum * 8, 0, 1) * dither)

    def glow(self, cx, cy, r, col, k=1.0, power=2.0, dither=0.7, squash=1.0):
        d = np.hypot(self.X - cx, (self.Y - cy) / squash) / r
        f = np.clip(1 - d, 0, 1) ** power
        self.rgb = self.rgb + (f[..., None] * C(col) * k)
        self.dith = np.maximum(self.dith, np.clip(f * 3, 0, 1) * dither * (f < 0.85))
        return f

    def fog(self, amount, col, dither=0.0):
        a = np.clip(amount, 0, 1)
        col = np.asarray(col, np.float64)
        self.rgb = self.rgb * (1 - a[..., None]) + col * a[..., None]
        if dither:
            self.dith = np.maximum(self.dith, dither * smooth(0.05, 0.4, a) * (1 - smooth(0.85, 1.0, a)))

    # -- output --
    def down(self):
        s = self.s
        rgb = self.rgb.reshape(self.h, s, self.w, s, 3).mean(axis=(1, 3))
        d = self.dith.reshape(self.h, s, self.w, s).mean(axis=(1, 3))
        p = self.protect.reshape(self.h, s, self.w, s).max(axis=(1, 3))
        return rgb, d, p


# ---------------------------------------------------------------------------------------------------------------
# quantisation

BAYER4 = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16.0 + 1 / 32


def _pairs(allowed: np.ndarray, extra=()):
    """Dither pairs: neighbours inside a ramp (i, i+1), plus close cross-ramp pairs."""
    out = []
    k = 0
    for n, r in RAMPS.items():
        for i in range(len(r) - 1):
            a, b = k + i, k + i + 1
            if allowed[a] and allowed[b]:
                out.append((a, b))
        k += len(r)
    for a in range(len(HEX)):
        for b in range(a + 1, len(HEX)):
            if allowed[a] and allowed[b] and (a, b) not in out:
                if np.linalg.norm(PAL_LAB[a] - PAL_LAB[b]) < 9:
                    out.append((a, b))
    for a, b in extra:
        out.append((INDEX[a], INDEX[b]))
    return np.array(out)


def quantize(lin_rgb, dith, allowed=None, lw=1.0, extra_pairs=()):
    """Return an index image (H, W) into the master palette.

    lin_rgb: (H, W, 3) linear rgb at the target grid. dith: (H, W) dither allowance 0..1.
    allowed: optional bool mask over the palette (a per-frame sub-palette). lw: weight of L* in the distance.
    """
    H, W, _ = lin_rgb.shape
    if allowed is None:
        allowed = np.ones(len(HEX), bool)
    lab = lab_from_lin(np.clip(lin_rgb, 0, 1)).reshape(-1, 3)
    w = np.array([lw, 1.0, 1.0])
    P = PAL_LAB.copy()
    P[~allowed] = 1e6
    out = np.zeros(len(lab), np.int32)
    single_d = np.zeros(len(lab))
    for i in range(0, len(lab), 65536):
        q = lab[i:i + 65536]
        d = (((q[:, None, :] - P[None]) * w) ** 2).sum(-1)
        out[i:i + 65536] = d.argmin(1)
        single_d[i:i + 65536] = np.sqrt(d.min(1))
    dd = dith.reshape(-1)
    sel = np.nonzero(dd > 0.02)[0]
    if len(sel):
        pairs = _pairs(allowed, extra_pairs)
        A = PAL_LAB[pairs[:, 0]] * w
        B = PAL_LAB[pairs[:, 1]] * w
        AB = B - A
        L2 = (AB ** 2).sum(-1)
        ys, xs = np.divmod(np.arange(H * W), W)
        thr_all = BAYER4[ys % 4, xs % 4]
        for i in range(0, len(sel), 32768):
            idx = sel[i:i + 32768]
            q = lab[idx] * w
            t = ((q[:, None, :] - A[None]) * AB[None]).sum(-1) / L2[None]
            t = np.clip(t, 0, 1)
            proj = A[None] + t[..., None] * AB[None]
            dist = np.sqrt(((q[:, None, :] - proj) ** 2).sum(-1))
            best = dist.argmin(1)
            bd = dist[np.arange(len(idx)), best]
            tb = t[np.arange(len(idx)), best]
            ok = bd < single_d[idx] * 0.85 + 0.5
            amt = dd[idx]
            thr = 0.5 + (thr_all[idx] - 0.5) * amt
            pick = np.where(tb > thr, pairs[best, 1], pairs[best, 0])
            out[idx] = np.where(ok, pick, out[idx])
    return out.reshape(H, W)


def cleanup(ind, dith, protect, passes=2, dither_cut=0.25):
    """Remove orphan pixels (no 4-neighbour of the same colour) outside dither zones and protected details."""
    ind = ind.copy()
    H, W = ind.shape
    for _ in range(passes):
        p = np.pad(ind, 1, mode='edge')
        n4 = [p[0:H, 1:W + 1], p[2:H + 2, 1:W + 1], p[1:H + 1, 0:W], p[1:H + 1, 2:W + 2]]
        same = np.zeros((H, W), bool)
        for n in n4:
            same |= n == ind
        orphan = ~same & (dith < dither_cut) & (protect < 0.5)
        if not orphan.any():
            break
        n8 = n4 + [p[0:H, 0:W], p[0:H, 2:W + 2], p[2:H + 2, 0:W], p[2:H + 2, 2:W + 2]]
        stack = np.stack(n8, -1)
        ys, xs = np.nonzero(orphan)
        for y, x in zip(ys, xs):
            vals, cnt = np.unique(stack[y, x], return_counts=True)
            # prefer the neighbour colour closest in value among the most common ones
            m = cnt.max()
            cands = vals[cnt == m]
            if len(cands) > 1:
                cands = cands[np.argsort(np.abs(PAL_LAB[cands, 0] - PAL_LAB[ind[y, x], 0]))]
            ind[y, x] = cands[0]
    return ind


class Grid:
    """The final indexed 640x360 grid: hand-placed details go here (palette names only)."""

    def __init__(self, ind):
        self.ind = ind

    def px(self, x, y, ref):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.ind.shape[1] and 0 <= y < self.ind.shape[0]:
            self.ind[y, x] = INDEX[ref]

    def get(self, x, y):
        return NAMES[self.ind[int(y), int(x)]]

    def rect(self, x0, y0, x1, y1, ref):
        self.ind[max(0, y0):max(0, y1), max(0, x0):max(0, x1)] = INDEX[ref]

    def hline(self, x0, x1, y, ref):
        for x in range(int(x0), int(x1) + 1):
            self.px(x, y, ref)

    def vline(self, x, y0, y1, ref):
        for y in range(int(y0), int(y1) + 1):
            self.px(x, y, ref)

    def sprite(self, x, y, rows: list[str], key: dict[str, str]):
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch in key:
                    self.px(x + i, y + j, key[ch])

    def shift(self, x, y, delta):
        """Move a pixel along its own ramp."""
        n = self.get(x, y)
        r, i = n.split('.')
        i = max(0, min(len(RAMPS[r]) - 1, int(i) + delta))
        self.px(x, y, f'{r}.{i}')


def to_image(ind, scale=1):
    im = Image.fromarray(PAL8[ind])
    if scale > 1:
        im = im.resize((im.width * scale, im.height * scale), Image.NEAREST)
    return im


def finish(cv: Canvas, allowed=None, lw=1.0, passes=2, dither_cut=0.25, extra_pairs=(), dark_cut=(8.0, 12.0)):
    rgb, d, p = cv.down()
    # style rule v3 #5: no ordered dither in surfaces darker than L* 10 (no speckle in the dark)
    Lt = lab_from_lin(np.clip(rgb, 0, 1))[..., 0]
    d = d * smooth(dark_cut[0], dark_cut[1], Lt)
    ind = quantize(rgb, d, allowed, lw, extra_pairs)
    ind = cleanup(ind, d, p, passes=passes, dither_cut=dither_cut)
    return ind, d


def save(ind, name, outdir=HERE, double_grid=False):
    """Save NAME.png (640x360) and NAME@2x.png. double_grid: ind is 320x180 and gets doubled to 640x360 first."""
    im = to_image(ind, 2 if double_grid else 1)
    im.save(os.path.join(outdir, f'{name}.png'))
    im.resize((im.width * 2, im.height * 2), Image.NEAREST).save(os.path.join(outdir, f'{name}@2x.png'))
    return im


def subpalette(*ramps_or_names) -> np.ndarray:
    """Allowed mask from ramp names ('night') and/or single colours ('blood.6')."""
    a = np.zeros(len(HEX), bool)
    for r in ramps_or_names:
        if '.' in r:
            a[INDEX[r]] = True
        else:
            for i in range(len(RAMPS[r])):
                a[INDEX[f'{r}.{i}']] = True
    return a


# ---------------------------------------------------------------------------------------------------------------
# shading helpers for figures and props (pseudo-volume from a silhouette)


def volume(mask, s, radius=6.0, profile='round'):
    """Height field and screen normals from a silhouette mask (paint res). radius in TARGET px (dome width)."""
    m = mask > 0.5
    dist = ndimage.distance_transform_edt(m) / s
    t = np.clip(dist / radius, 0, 1)
    if profile == 'round':
        h = np.sqrt(1 - (1 - t) ** 2)
    else:
        h = t
    h = ndimage.gaussian_filter(h, 0.6 * s)
    gy, gx = np.gradient(h * radius * s)
    nz = np.ones_like(h)
    n = np.stack([-gx, -gy, nz], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return h, n


def shifted(mask, dx, dy, s):
    """Mask shifted by (dx, dy) TARGET px (paint res arrays), zero fill."""
    return ndimage.shift(mask, (dy * s, dx * s), order=0, mode='constant', cval=0.0)


def edge_toward(mask, dx, dy, s, width=1.0):
    """The rim of a silhouette on the side facing direction (dx, dy): mask minus itself shifted away from it."""
    n = np.hypot(dx, dy) + 1e-9
    return np.clip(mask - shifted(mask, -dx / n * width, -dy / n * width, s), 0, 1)


def branches(x, y, ang, length, width, depth, rng, spread=0.5, shrink=0.72, droop=0.0, out=None):
    """Recursive branch segments [(x0, y0, x1, y1, w)] for trees, vines, cracks (angles in radians, 0 = up)."""
    if out is None:
        out = []
    if depth == 0 or length < 1.5:
        return out
    segs = max(2, int(length / 6))
    cx, cy, a = x, y, ang
    for _ in range(segs):
        a += rng.normal(0, 0.18) + droop
        nx = cx + np.sin(a) * length / segs
        ny = cy - np.cos(a) * length / segs
        out.append((cx, cy, nx, ny, width))
        cx, cy = nx, ny
        width = max(0.6, width * 0.93)
    n = 2 if rng.random() < 0.7 else 3
    for k in range(n):
        na = a + (k - (n - 1) / 2) * spread + rng.normal(0, 0.2)
        branches(cx, cy, na, length * (shrink + rng.normal(0, 0.06)), width * 0.68, depth - 1, rng, spread, shrink,
                 droop, out)
    return out


def draw_segments(cv, segs, ss=2):
    """Mask of tapered segments."""
    im = Image.new('L', (cv.pw * ss, cv.ph * ss), 0)
    d = ImageDraw.Draw(im)
    k = cv.s * ss
    for x0, y0, x1, y1, w in segs:
        ww = max(1, int(round(w * k)))
        d.line([(x0 * k, y0 * k), (x1 * k, y1 * k)], fill=255, width=ww)
        if ww > 3:
            r = ww / 2
            d.ellipse([x1 * k - r, y1 * k - r, x1 * k + r, y1 * k + r], fill=255)
    a = np.asarray(im, np.float64) / 255.0
    return a.reshape(cv.ph, ss, cv.pw, ss).mean(axis=(1, 3))


def value_thumb(path, shapes, bg=0):
    """160x90 value plan: shapes = [(grey 0..255, [(x, y), ...] in 640x360 coords)], painted in order."""
    im = Image.new('L', (160, 90), bg)
    d = ImageDraw.Draw(im)
    for g, pts in shapes:
        d.polygon([(x / 4, y / 4) for x, y in pts], fill=int(g))
    im.save(path)
    im.resize((640, 360), Image.NEAREST).save('/tmp/' + os.path.basename(path).replace('.png', '@4x.png'))
    return im


def facets(cv, scale=(8.0, 6.0), light=(0.5, -0.7, 0.5), seed=0, tilt=0.8, crack=0.12, base_n=None):
    """Faceted-rock shading: Voronoi cells, each a flat plane with its own normal, lit by `light`.
    Returns (shade 0..1, crack mask) at paint resolution. base_n optionally bends the facet normals (volume)."""
    F1, F2, cid, _, _ = worley(cv.X / scale[0], cv.Y / scale[1], seed)
    a = hash01((cid * 1e6).astype(np.int64), 7, seed) * 2 * np.pi
    t = hash01((cid * 1e6).astype(np.int64), 11, seed) * tilt
    n = np.stack([np.cos(a) * t, np.sin(a) * t, np.ones_like(a)], -1)
    if base_n is not None:
        n = n + base_n * 1.2
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    sh = lambert(n, light)
    cr = 1 - smooth(0.0, crack, F2 - F1)
    return sh, cr


def capsule(cv, p0, p1, r0, r1):
    """Tapered capsule (finger, grip, limb): returns (mask, normal) with a true cylindrical cross-section."""
    X, Y = cv.X, cv.Y
    x0, y0 = p0
    dx, dy = p1[0] - x0, p1[1] - y0
    L2 = dx * dx + dy * dy + 1e-9
    t = np.clip(((X - x0) * dx + (Y - y0) * dy) / L2, 0, 1)
    ox = X - (x0 + t * dx)
    oy = Y - (y0 + t * dy)
    dist = np.hypot(ox, oy)
    r = r0 + (r1 - r0) * t
    m = np.clip((r - dist) * cv.s + 0.5, 0, 1)
    q = np.clip(dist / np.maximum(r, 1e-6), 0, 1)
    nz = np.sqrt(np.clip(1 - q * q, 0, 1))
    n = np.stack([ox / np.maximum(r, 1e-6), oy / np.maximum(r, 1e-6), nz], -1)
    return m, n


def blob(cv, cx, cy, rx, ry, rot=0.0):
    """Ellipsoid (mask, normal), rotated by rot radians."""
    X, Y = cv.X - cx, cv.Y - cy
    c, s = np.cos(rot), np.sin(rot)
    u = (X * c + Y * s) / rx
    v = (-X * s + Y * c) / ry
    r2 = u * u + v * v
    m = np.clip((1 - r2) * min(rx, ry) * cv.s / 2 + 0.5, 0, 1)
    nz = np.sqrt(np.clip(1 - r2, 0, 1))
    nx = u * c - v * s
    ny = u * s + v * c
    n = np.stack([nx, ny, nz], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    return m, n


def lit_value(n, lights, amb=0.1):
    """Sum of lambert terms: lights = [((x, y, z), strength), ...] (screen-space directions TOWARD the light)."""
    v = amb
    for d, k in lights:
        v = v + lambert(n, d) * k
    return v


def lambert(n, ldir):
    l = np.asarray(ldir, np.float64)
    l = l / np.linalg.norm(l)
    return np.clip((n * l).sum(-1), 0, 1)


def rim(n, ldir, power=3.0):
    """Rim term: normals facing sideways toward a light behind the subject."""
    l = np.asarray(ldir, np.float64)[:2]
    l = l / (np.linalg.norm(l) + 1e-9)
    side = np.clip((n[..., :2] * l).sum(-1), 0, 1)
    edge = 1 - np.clip(n[..., 2], 0, 1)
    return np.clip(side * edge, 0, 1) ** (1 / power) * edge
