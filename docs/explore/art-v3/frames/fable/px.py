"""px.py - the painter's core for the six v3 reference frames (Fable).

"Paint, then pixelate": a scene is painted as float RGB at the native 640x360 grid (hard-edged masks, smooth light),
then quantized to the master palette (src/render/pixel/palette.ts) with ordered dither only where a dither mask
allows it, then cleaned of orphan pixels. Focal details are placed afterwards as palette colours.

Needs numpy, scipy, Pillow:
  nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy p.scipy p.pillow])' -c python3 ...
"""
import os, re
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

W, H = 640, 360
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../../..'))
Y, X = np.mgrid[0:H, 0:W].astype(np.float64)
X += 0.5
Y += 0.5


# ---------------------------------------------------------------------------------------------- palette
def _load_palette():
    src = open(os.path.join(ROOT, 'src/render/pixel/palette.ts')).read()
    body = src[src.index('export const RAMPS'):src.index('} as const')]
    ramps = {}
    for name, cols in re.findall(r'^\s{2}(\w+):\s*\[(.*?)\]', body, re.S | re.M):
        hexes = re.findall(r'#([0-9a-fA-F]{6})', cols)
        ramps[name] = np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in hexes], np.float64) / 255.0
    return ramps


RAMPS = _load_palette()
RAMP_NAMES = list(RAMPS)
PAL = np.concatenate([RAMPS[n] for n in RAMP_NAMES])  # (92,3) float 0..1
PAL_NAMES = [f'{n}{i}' for n in RAMP_NAMES for i in range(len(RAMPS[n]))]


def C(ref):
    """'night3' / 'blood.6' -> float rgb (3,)"""
    m = re.match(r'([a-z]+)\.?(\d+)$', ref)
    return RAMPS[m.group(1)][int(m.group(2))].copy()


def CI(ref):
    """palette index of 'night3'"""
    return PAL_NAMES.index(ref.replace('.', ''))


def ramp(name, t):
    """sample a ramp continuously, t in 0..1 (linear between steps) -> rgb array (...,3)"""
    r = RAMPS[name]
    t = np.clip(np.asarray(t, np.float64), 0, 1) * (len(r) - 1)
    i = np.clip(np.floor(t).astype(int), 0, len(r) - 2)
    f = (t - i)[..., None]
    return r[i] * (1 - f) + r[i + 1] * f


# ---------------------------------------------------------------------------------------------- colour maths
def srgb2lin(c):
    c = np.asarray(c, np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(c, 0, None)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


_M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566],
                [0.0883024619, 0.2817188376, 0.6299787005]])
_M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099],
                [0.0259040371, 0.7827717662, -0.8086757660]])


def oklab(rgb):
    lms = np.cbrt(srgb2lin(np.clip(rgb, 0, 1)) @ _M1.T)
    return lms @ _M2.T


def lstar(rgb):
    lin = srgb2lin(np.clip(rgb, 0, 1))
    y = lin @ np.array([0.2126, 0.7152, 0.0722])
    f = np.where(y > 216 / 24389, np.cbrt(y), (24389 / 27 * y + 16) / 116)
    return 116 * f - 16


def lum(rgb):
    return rgb @ np.array([0.30, 0.59, 0.11])


def mix(a, b, t):
    t = np.asarray(t, np.float64)
    if (t.ndim == 2 and t.shape[-1] != 1) or (t.ndim == 1 and t.shape[0] != 3):
        t = t[..., None]          # a field of weights (image or per-hit list) over rgb
    return a * (1 - t) + b * t


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0 + 1e-12), 0, 1)
    return t * t * (3 - 2 * t)


def sat(x):
    return np.clip(x, 0, 1)


# ---------------------------------------------------------------------------------------------- noise
def _hash(ix, iy, seed):
    ix = np.asarray(ix).astype(np.int64).astype(np.uint32)
    iy = np.asarray(iy).astype(np.int64).astype(np.uint32)
    h = ix * np.uint32(374761393) + iy * np.uint32(668265263) + np.uint32((seed * 2246822519 + 3266489917) & 0xFFFFFFFF)
    h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
    h = h ^ (h >> np.uint32(16))
    return h.astype(np.float64) / 4294967295.0


def hash2(ix, iy, seed=0):
    return _hash(ix, iy, seed)


def vnoise(x, y, seed=0):
    x = np.asarray(x, np.float64); y = np.asarray(y, np.float64)
    x0 = np.floor(x); y0 = np.floor(y)
    fx = x - x0; fy = y - y0
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    a = _hash(x0, y0, seed); b = _hash(x0 + 1, y0, seed)
    c = _hash(x0, y0 + 1, seed); d = _hash(x0 + 1, y0 + 1, seed)
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(x, y, octaves=5, lac=2.0, gain=0.5, seed=0):
    s = 0.0; a = 1.0; tot = 0.0
    for o in range(octaves):
        s = s + a * vnoise(x, y, seed + o * 17)
        tot += a; a *= gain
        x = x * lac + 13.7; y = y * lac + 7.3
    return s / tot


def voronoi(x, y, seed=0, jitter=1.0):
    """-> F1, F2, cell hash (0..1), and offsets (dx, dy) to the nearest feature point"""
    x = np.asarray(x, np.float64); y = np.asarray(y, np.float64)
    x0 = np.floor(x); y0 = np.floor(y)
    f1 = np.full(x.shape, 9.0); f2 = np.full(x.shape, 9.0)
    cid = np.zeros(x.shape); bdx = np.zeros(x.shape); bdy = np.zeros(x.shape)
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            cx = x0 + i; cy = y0 + j
            px = cx + 0.5 + (_hash(cx, cy, seed) - 0.5) * jitter
            py = cy + 0.5 + (_hash(cx, cy, seed + 101) - 0.5) * jitter
            dx = px - x; dy = py - y
            d = np.sqrt(dx * dx + dy * dy)
            nearer = d < f1
            f2 = np.where(nearer, f1, np.minimum(f2, d))
            cid = np.where(nearer, _hash(cx, cy, seed + 202), cid)
            bdx = np.where(nearer, dx, bdx); bdy = np.where(nearer, dy, bdy)
            f1 = np.where(nearer, d, f1)
    return f1, f2, cid, bdx, bdy


def blur(a, sigma):
    if a.ndim == 3:
        return np.stack([ndi.gaussian_filter(a[..., k], sigma, mode='nearest') for k in range(a.shape[2])], -1)
    return ndi.gaussian_filter(a, sigma, mode='nearest')


# ---------------------------------------------------------------------------------------------- 2-D shapes
def sd_circle(x, y, cx, cy, r):
    return np.hypot(x - cx, y - cy) - r


def sd_ellipse(x, y, cx, cy, rx, ry):
    k = np.hypot((x - cx) / rx, (y - cy) / ry)
    return (k - 1) * min(rx, ry)


def sd_box(x, y, cx, cy, hx, hy, r=0.0):
    dx = np.abs(x - cx) - hx + r; dy = np.abs(y - cy) - hy + r
    return np.hypot(np.maximum(dx, 0), np.maximum(dy, 0)) + np.minimum(np.maximum(dx, dy), 0) - r


def sd_seg(x, y, ax, ay, bx, by, ra, rb=None):
    """capsule from a to b with radius ra -> rb (tapered). returns (sd, t along 0..1)"""
    if rb is None:
        rb = ra
    pax = x - ax; pay = y - ay; bax = bx - ax; bay = by - ay
    h = np.clip((pax * bax + pay * bay) / (bax * bax + bay * bay + 1e-12), 0, 1)
    d = np.hypot(pax - bax * h, pay - bay * h)
    return d - (ra + (rb - ra) * h), h


def poly_mask(pts, w=W, h=H):
    im = Image.new('1', (w, h), 0)
    ImageDraw.Draw(im).polygon([(float(px), float(py)) for px, py in pts], fill=1)
    return np.asarray(im, bool)


def line_mask(pts, width=1, w=W, h=H):
    im = Image.new('1', (w, h), 0)
    ImageDraw.Draw(im).line([(float(px), float(py)) for px, py in pts], fill=1, width=width)
    return np.asarray(im, bool)


def dilate(m, n=1):
    return ndi.binary_dilation(m, iterations=n)


def erode(m, n=1):
    return ndi.binary_erosion(m, iterations=n)


def outline_of(m):
    """1-px ring just outside mask m (4-neighbourhood)"""
    return ndi.binary_dilation(m, structure=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], bool)) & ~m


def shift(a, dx, dy, fill=0):
    out = np.full_like(a, fill)
    h, w = a.shape[:2]
    xs0, xs1 = max(0, -dx), min(w, w - dx)
    ys0, ys1 = max(0, -dy), min(h, h - dy)
    if xs0 < xs1 and ys0 < ys1:
        out[ys0 + dy:ys1 + dy, xs0 + dx:xs1 + dx] = a[ys0:ys1, xs0:xs1]
    return out


# ---------------------------------------------------------------------------------------------- canvas
class Canvas:
    def __init__(self, base=None, w=W, h=H):
        self.w, self.h = w, h
        self.rgb = np.zeros((h, w, 3)) if base is None else np.broadcast_to(np.asarray(base, float), (h, w, 3)).copy()
        self.dmask = np.zeros((h, w))      # where ordered dither is allowed (0..1)
        self.emis = np.zeros((h, w, 3))    # emissive, blurred into a glow at the end
        self.keep = np.zeros((h, w), bool)  # pixels the despeckle pass must not touch
        self.nodither = np.zeros((h, w), bool)  # flat-cluster areas: never dithered, even under a glow
        self.glow_dither = 0.9

    def fill(self, mask, col, dither=None):
        self.rgb[mask] = col[mask] if getattr(col, 'ndim', 1) == 3 else col
        if dither is not None:
            self.dmask[mask] = dither

    def over(self, alpha, col):
        a = np.clip(alpha, 0, 1)[..., None]
        self.rgb = self.rgb * (1 - a) + col * a

    def mul(self, f):
        self.rgb = self.rgb * (f[..., None] if getattr(f, 'ndim', 0) == 2 else f)

    def add(self, col):
        self.rgb = self.rgb + col

    def screen(self, col):
        self.rgb = 1 - (1 - np.clip(self.rgb, 0, 1)) * (1 - np.clip(col, 0, 1))


def glow(emis, sigmas=(2, 6, 18), weights=(0.6, 0.35, 0.25)):
    out = np.zeros_like(emis)
    for s, wgt in zip(sigmas, weights):
        out += blur(emis, s) * wgt
    return out


# ---------------------------------------------------------------------------------------------- quantize
_BAYER4 = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], np.float64)
_BAYER8 = np.array([[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38],
                    [60, 28, 52, 20, 62, 30, 54, 22], [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25],
                    [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]], np.float64)
_PLAB = oklab(PAL)
_QW = np.array([1.0, 1.35, 1.35])  # weight chroma a little: keep the hue of a coloured dark


def _nearest(flat, plab, ban=None):
    out = np.empty(len(flat), np.int64)
    for s in range(0, len(flat), 60000):
        d = (((flat[s:s + 60000, None, :] - plab[None]) * _QW) ** 2).sum(-1)
        if ban is not None:
            d[np.arange(d.shape[0]), ban[s:s + 60000]] = 1e9
        out[s:s + 60000] = d.argmin(1)
    return out


def quantize(rgb, dmask=None, pal=PAL, bayer=4):
    h, w = rgb.shape[:2]
    plab = oklab(pal)
    flat = oklab(rgb).reshape(-1, 3)
    i1 = _nearest(flat, plab)
    if dmask is None or not (dmask > 0).any():
        return i1.reshape(h, w)
    t2 = flat + (flat - plab[i1]) * 1.2
    i2 = _nearest(t2, plab, ban=i1)
    v = plab[i2] - plab[i1]
    f = np.clip(((flat - plab[i1]) * v).sum(-1) / ((v * v).sum(-1) + 1e-12), 0, 1)
    B = (_BAYER4 + 0.5) / 16 if bayer == 4 else (_BAYER8 + 0.5) / 64
    n = B.shape[0]
    yy, xx = np.mgrid[0:h, 0:w]
    thr = B[yy % n, xx % n].ravel()
    use2 = (f * np.clip(dmask.ravel(), 0, 1)) > thr
    return np.where(use2, i2, i1).reshape(h, w)


def despeckle(idx, skip=None, passes=2):
    """replace orphan pixels (no 4-neighbour of the same colour) by the commonest colour around them"""
    idx = idx.copy()
    for _ in range(passes):
        p = np.pad(idx, 1, mode='edge')
        n4 = [p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]]
        orphan = np.ones(idx.shape, bool)
        for nb in n4:
            orphan &= nb != idx
        if skip is not None:
            orphan &= ~skip
        n8 = n4 + [p[:-2, :-2], p[:-2, 2:], p[2:, :-2], p[2:, 2:]]
        st = np.stack(n8)
        cnt = np.zeros(st.shape, np.int32)
        for k in range(8):
            cnt += (st == st[k][None])
        cnt[4:] -= 0  # 4-neighbours and diagonals weigh the same
        best = np.take_along_axis(st, cnt.argmax(0)[None], 0)[0]
        idx[orphan] = best[orphan]
    return idx


def stats(idx_or_rgb, crop=None):
    rgb = PAL[idx_or_rgb] if idx_or_rgb.ndim == 2 else idx_or_rgb
    if crop:
        x0, y0, x1, y1 = crop
        rgb = rgb[y0:y1, x0:x1]
    L = lstar(rgb)
    return dict(med=float(np.median(L)), p5=float(np.quantile(L, .05)), p95=float(np.quantile(L, .95)),
                lt4=float((L < 4).mean() * 100), lt10=float((L < 10).mean() * 100), lt25=float((L < 25).mean() * 100),
                ncol=int(len(np.unique(idx_or_rgb))) if idx_or_rgb.ndim == 2 else -1)


def save_idx(idx, name, scale2=True, quiet=False, crop=None):
    rgb8 = np.round(PAL[idx] * 255).astype(np.uint8)
    im = Image.fromarray(rgb8, 'RGB')
    path = os.path.join(HERE, name + '.png')
    im.save(path)
    if scale2:
        im.resize((im.width * 2, im.height * 2), Image.NEAREST).save(os.path.join(HERE, name + '@2x.png'))
    if not quiet:
        s = stats(idx, crop)
        print(f"{name}: median L*={s['med']:.1f}  p5={s['p5']:.1f}  p95={s['p95']:.1f}  <4:{s['lt4']:.1f}%  "
              f"<10:{s['lt10']:.1f}%  <25:{s['lt25']:.1f}%  colours={s['ncol']}")
    return path


def finish(cv, name, glow_sig=(1.5, 5, 16), glow_w=(0.7, 0.4, 0.28), floor=None, post=None, despeck=True, crop=None,
           bayer=4):
    """glow -> tone floor -> quantize (dither where cv.dmask) -> despeckle -> post(idx) -> save"""
    rgb = cv.rgb.copy()
    if cv.emis.any():
        g = glow(cv.emis, glow_sig, glow_w)
        rgb = 1 - (1 - np.clip(rgb, 0, 1)) * (1 - np.clip(g, 0, 1))  # screen
        cv.dmask = np.maximum(cv.dmask, smooth(0.02, 0.12, lum(g)) * cv.glow_dither)
    if floor is not None:  # lift the darkest darks toward a coloured dark: out = floor + (1-floor) * x
        rgb = floor + (1 - floor) * rgb
    rgb = np.clip(rgb, 0, 1)
    cv.dmask = np.where(cv.nodither, 0, cv.dmask)
    cv.final = rgb
    idx = quantize(rgb, cv.dmask, bayer=bayer)
    if despeck:
        idx = despeckle(idx, skip=(cv.dmask > 0.05) | cv.keep)
    if post is not None:
        idx = post(idx) if post(idx) is not None else idx
    save_idx(idx, name, crop=crop)
    return idx


def save_thumb(val, name):
    """val: (90,160) float 0..1 value plan -> greyscale PNG x4 (not a frame; a planning sheet)"""
    steps = np.array([0.03, 0.10, 0.20, 0.34, 0.52, 0.75])
    q = steps[np.abs(val[..., None] - steps[None, None]).argmin(-1)]
    im = Image.fromarray(np.round(q * 255).astype(np.uint8), 'L').resize((640, 360), Image.NEAREST)
    im.save(os.path.join(HERE, name + '.png'))


# ---------------------------------------------------------------------------------------------- index-space pixel placement
def put(idx, x, y, ref):
    if 0 <= x < idx.shape[1] and 0 <= y < idx.shape[0]:
        idx[int(y), int(x)] = CI(ref) if isinstance(ref, str) else ref


def put_rows(idx, x, y, rows, key):
    """stamp a tiny hand-made bitmap: rows of chars, key maps char -> palette ref ('.' = skip)"""
    for j, row in enumerate(rows):
        for i, ch in enumerate(row):
            if ch != '.' and ch != ' ':
                put(idx, x + i, y + j, key[ch])


if __name__ == '__main__':
    for n in RAMP_NAMES:
        print(f'{n:7s}', ' '.join(f'{v:5.1f}' for v in lstar(RAMPS[n])))
