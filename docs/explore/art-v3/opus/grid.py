#!/usr/bin/env python3
"""Pixel-grid estimate by autocorrelation of the edge signal, per tile.

For each 192x192 tile, s[x] = sum_y |dI/dx| (and the same along y). Its autocorrelation over lags 2..24 peaks at the
art-pixel period when the image is (possibly non-integer) upscaled pixel art. We report, over tiles with enough edges,
the median period, the share of tiles that agree with it (+-0.5 px), and the median peak prominence. True pixel art
upscaled uniformly: high agreement, high prominence. AI "pixel style" / painterly: low prominence, periods scatter.
"""
import sys, json
import numpy as np
from PIL import Image


def period(sig, maxlag=24):
    sig = sig - sig.mean()
    if np.allclose(sig, 0):
        return None, 0.0
    n = len(sig)
    f = np.fft.rfft(sig, 2 * n)
    ac = np.fft.irfft(f * np.conj(f))[:n]
    ac /= ac[0]
    lags = np.arange(1, min(maxlag, n // 3))
    vals = ac[lags]
    # first local max above the surrounding baseline
    best, prom = None, 0.0
    for i in range(1, len(lags) - 1):
        if vals[i] > vals[i - 1] and vals[i] >= vals[i + 1]:
            # parabolic refinement
            y0, y1, y2 = vals[i - 1], vals[i], vals[i + 1]
            d = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) if (y0 - 2 * y1 + y2) != 0 else 0
            p = lags[i] + d
            base = min(vals[: i + 1].min(), 0)
            pr = y1 - vals[max(0, i - int(lags[i] // 2))]
            if pr > 0.04:
                return float(p), float(pr)
            if pr > prom:
                best, prom = float(p), float(pr)
    return best, prom


def analyse(path, crop=None, tile=192):
    im = Image.open(path).convert('L')
    if crop:
        W, H = im.size
        x0, y0, x1, y1 = crop
        im = im.crop((int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H)))
    a = np.asarray(im).astype(np.float64)
    H, W = a.shape
    res = []
    for ty in range(0, H - tile + 1, tile // 2):
        for tx in range(0, W - tile + 1, tile // 2):
            t = a[ty : ty + tile, tx : tx + tile]
            dx = np.abs(np.diff(t, axis=1))
            dy = np.abs(np.diff(t, axis=0))
            if dx.mean() < 2.0:
                continue
            px, prx = period(dx.sum(axis=0))
            py, pry = period(dy.sum(axis=1))
            for p, pr in ((px, prx), (py, pry)):
                if p:
                    res.append((p, pr))
    if not res:
        return {'file': path.split('/')[-1], 'tiles': 0}
    ps = np.array([r[0] for r in res])
    prs = np.array([r[1] for r in res])
    strong = ps[prs > 0.04]
    med = float(np.median(strong)) if len(strong) else float(np.median(ps))
    agree = float((np.abs(ps - med) <= 0.5).mean())
    return {
        'file': path.split('/')[-1],
        'tiles': len(res),
        'period_median': round(med, 2),
        'agree_share': round(agree, 2),
        'prominence_median': round(float(np.median(prs)), 3),
        'strong_share': round(float((prs > 0.04).mean()), 2),
        'period_p25_p75': [round(float(np.quantile(ps, q)), 1) for q in (0.25, 0.75)],
    }


if __name__ == '__main__':
    jobs = json.loads(sys.argv[1])
    for j in jobs:
        print(json.dumps(analyse(j['path'], j.get('crop')) | {'label': j.get('label', '')}))
