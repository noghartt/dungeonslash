#!/usr/bin/env python3
"""Art-direction measurements for the v3 study (reference images stay in /tmp; only numbers are reported).

For each image (optionally cropped to its play area, HUD excluded):
  * value structure: CIE L* percentiles, share of pixels with L* < 15 / 25 / 40, share >= 70
  * chroma: mean C*ab, share with C* > 35 ("saturated"), warm/cool split of chromatic pixels
  * palette: exact unique colours, colours covering 95 % of pixels, k for k-colour quantisation with mean dE < 4
  * pixel grid: best integer pixel size p (2..12) by edge-phase concentration; concentration 1.0 = perfect grid
  * detail clustering: edge energy share held by the busiest 25 % of 16x16 tiles (1.0 = all detail clustered)
  * focal: centroid (x %, y %) of the brightest 0.5 % of pixels
"""
import sys, json
import numpy as np
from PIL import Image


def srgb_to_lab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ M.T
    xyz /= np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    L = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return L, a, b


def grid_estimate(rgb):
    """Edge-phase concentration: for each candidate pixel size p, histogram the x positions (mod p) of strong
    horizontal colour changes (and y positions for vertical). A true integer-upscaled pixel image puts all edges on one
    phase. Returns (best_p, concentration, uniform_expectation)."""
    g = rgb.astype(np.int32)
    dx = np.abs(np.diff(g, axis=1)).sum(axis=2)  # change between x and x+1
    dy = np.abs(np.diff(g, axis=0)).sum(axis=2)
    ex = np.argwhere(dx > 24)[:, 1] + 1
    ey = np.argwhere(dy > 24)[:, 0] + 1
    best = (1, 0.0)
    res = {}
    for p in range(2, 13):
        hx = np.bincount(ex % p, minlength=p) if len(ex) else np.zeros(p)
        hy = np.bincount(ey % p, minlength=p) if len(ey) else np.zeros(p)
        cx = hx.max() / max(1, hx.sum())
        cy = hy.max() / max(1, hy.sum())
        conc = (cx + cy) / 2
        # normalise against the uniform expectation 1/p so bigger p is not favoured by chance
        score = (conc - 1 / p) / (1 - 1 / p)
        res[p] = round(float(score), 3)
    # the true pixel size is the largest p with a high score (multiples of the true size score too, divisors less)
    good = [p for p, s in res.items() if s > 0.6]
    if good:
        best_p = max(good)
    else:
        best_p = max(res, key=res.get)
    return best_p, res[best_p], res


def tile_cluster(L, tile=16):
    gx = np.abs(np.diff(L, axis=1))[:-1, :]
    gy = np.abs(np.diff(L, axis=0))[:, :-1]
    e = gx + gy
    h, w = e.shape
    th, tw = h // tile, w // tile
    e = e[: th * tile, : tw * tile].reshape(th, tile, tw, tile).sum(axis=(1, 3)).ravel()
    e = np.sort(e)[::-1]
    tot = e.sum()
    if tot <= 0:
        return 0.0, 0.0
    top = e[: max(1, len(e) // 4)].sum() / tot
    calm = (e < 0.15 * e.mean()).mean() if len(e) else 0.0  # share of near-flat tiles ("rest areas")
    return float(top), float(calm)


def palette_k(rgb, sample=120000):
    flat = rgb.reshape(-1, 3)
    if len(flat) > sample:
        idx = np.random.default_rng(1).choice(len(flat), sample, replace=False)
        flat = flat[idx]
    side = int(np.ceil(np.sqrt(len(flat))))
    pad = np.zeros((side * side, 3), np.uint8)
    pad[: len(flat)] = flat
    im = Image.fromarray(pad.reshape(side, side, 3))
    L0, a0, b0 = srgb_to_lab(np.asarray(im).astype(np.float64))
    for k in (8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256):
        q = im.quantize(colors=k, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
        L1, a1, b1 = srgb_to_lab(np.asarray(q).astype(np.float64))
        de = np.sqrt((L0 - L1) ** 2 + (a0 - a1) ** 2 + (b0 - b1) ** 2)[: len(flat) // side * side]
        if de.mean() < 4.0:
            return k
    return 257


def measure(path, crop=None, downscale=1):
    im = Image.open(path).convert('RGB')
    if downscale > 1:
        im = im.resize((im.width // downscale, im.height // downscale), Image.NEAREST)
    if crop:
        x0, y0, x1, y1 = crop  # fractions
        W, H = im.size
        im = im.crop((int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H)))
    rgb = np.asarray(im).astype(np.float64)
    L, a, b = srgb_to_lab(rgb)
    C = np.sqrt(a * a + b * b)
    hue = (np.degrees(np.arctan2(b, a)) + 360) % 360
    chrom = C > 12
    warm = chrom & ((hue < 100) | (hue > 330))
    cool = chrom & (hue >= 160) & (hue <= 320)
    u8 = np.asarray(im)
    flat = u8.reshape(-1, 3)
    cols, counts = np.unique(flat, axis=0, return_counts=True)
    counts = np.sort(counts)[::-1]
    cum = np.cumsum(counts) / counts.sum()
    n95 = int(np.searchsorted(cum, 0.95) + 1)
    bp, bs, allp = grid_estimate(u8)
    top, calm = tile_cluster(L)
    thr = np.quantile(L, 0.995)
    ys, xs = np.nonzero(L >= thr)
    H, W = L.shape
    sat = C > 35
    sat_hue = np.median(hue[sat]) if sat.any() else None
    return {
        'file': path.split('/')[-1],
        'size': f'{W}x{H}',
        'L_p5_p50_p95': [round(float(np.quantile(L, q)), 1) for q in (0.05, 0.5, 0.95)],
        'L_mean': round(float(L.mean()), 1),
        'dark_lt15': round(float((L < 15).mean()), 3),
        'dark_lt25': round(float((L < 25).mean()), 3),
        'lt40': round(float((L < 40).mean()), 3),
        'light_ge70': round(float((L >= 70).mean()), 3),
        'C_mean': round(float(C.mean()), 1),
        'sat_gt35': round(float(sat.mean()), 3),
        'sat_hue_median': None if sat_hue is None else round(float(sat_hue)),
        'warm_share_of_chromatic': round(float(warm.sum() / max(1, chrom.sum())), 2),
        'cool_share_of_chromatic': round(float(cool.sum() / max(1, chrom.sum())), 2),
        'unique_colours': int(len(cols)),
        'colours_95pct': n95,
        'k_dE4': palette_k(u8),
        'grid_p': bp,
        'grid_score': bs,
        'grid_scores': allp,
        'detail_top25_share': round(top, 2),
        'calm_tiles': round(calm, 2),
        'focal_xy_pct': [round(float(xs.mean() / W * 100)), round(float(ys.mean() / H * 100))],
    }


if __name__ == '__main__':
    jobs = json.loads(sys.argv[1])
    out = []
    for j in jobs:
        try:
            out.append(measure(j['path'], j.get('crop'), j.get('down', 1)) | {'label': j.get('label', '')})
        except Exception as e:  # noqa
            out.append({'file': j['path'], 'error': str(e)})
    print(json.dumps(out))
