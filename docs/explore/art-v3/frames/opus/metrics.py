"""Value metrics for the frames (same L* maths as docs/explore/art-v3/opus/measure.py and bands.py).

usage: metrics.py FILE.png [--stage]   (--stage crops the battle HUD bands: y 16..290)
Prints: median L*, % < L* 4 (near-black), % < L* 10, p95, top/bottom, edge/centre, notan bands, colours used,
brightest-2% centroid.
"""
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from pix import lab_from_lin, srgb2lin  # noqa: E402


def metrics(path, stage=False):
    im = np.asarray(Image.open(path).convert('RGB'))
    if stage:
        im = im[16:290]
    L = lab_from_lin(srgb2lin(im / 255.0))[..., 0]
    H, W = L.shape
    b = np.digitize(L, [10, 20, 35, 55])
    bands = [round(float((b == i).mean()) * 100) for i in range(5)]
    e = int(W * 0.12)
    edges = np.concatenate([L[:, :e].ravel(), L[:, W - e:].ravel()]).mean()
    centre = L[int(H * 0.2):int(H * 0.8), W // 3:2 * W // 3].mean()
    top = L[:H // 3].mean()
    bottom = L[2 * H // 3:].mean()
    thr = np.quantile(L, 0.98)
    ys, xs = np.nonzero(L >= thr)
    cols = len(np.unique(im.reshape(-1, 3), axis=0))
    return dict(median=round(float(np.median(L)), 1), nearblack_lt4=round(float((L < 4).mean()) * 100, 1),
                lt10=round(float((L < 10).mean()) * 100, 1), p95=round(float(np.quantile(L, 0.95)), 1),
                top_bottom=round(float(top / max(bottom, 1e-6)), 2), edge_centre=round(float(edges / centre), 2),
                bands=bands, colours=cols, bright2_xy=(int(xs.mean()), int(ys.mean())))


if __name__ == '__main__':
    stage = '--stage' in sys.argv
    for p in [a for a in sys.argv[1:] if not a.startswith('--')]:
        print(p.split('/')[-1], metrics(p, stage))
