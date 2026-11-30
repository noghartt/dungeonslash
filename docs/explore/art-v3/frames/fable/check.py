"""Verify the six frames (size, palette-only, one pixel grid in the @2x) and measure them with the study's scripts
(docs/explore/art-v3/opus/measure.py and bands.py). Writes measurements.md and a contact sheet."""
import os, sys, json, glob, subprocess
sys.dont_write_bytecode = True      # do not leave a __pycache__ in opus/
import numpy as np
from PIL import Image
from px import PAL, HERE, lstar

OPUS = os.path.abspath(os.path.join(HERE, '../../opus'))
sys.path.insert(0, OPUS)
from measure import measure

frames = sorted(f for f in glob.glob(os.path.join(HERE, '0?-*.png')) if '@2x' not in f)
pal8 = {tuple(int(round(c * 255)) for c in p) for p in PAL}
rows = []
for f in frames:
    im = Image.open(f).convert('RGB'); a = np.asarray(im)
    assert im.size == (640, 360), (f, im.size)
    cols = {tuple(c) for c in np.unique(a.reshape(-1, 3), axis=0)}
    assert cols <= pal8, (f, 'off-palette colours', len(cols - pal8))
    b = np.asarray(Image.open(f.replace('.png', '@2x.png')).convert('RGB'))
    assert b.shape == (720, 1280, 3) and (b == np.repeat(np.repeat(a, 2, 0), 2, 1)).all(), (f, '@2x is not a clean nearest-neighbour double')
    crop = [0, 16 / 360, 1, 290 / 360] if '04-' in f else None           # the battle is measured on its stage (HUD bands cropped)
    m = measure(f, crop)
    L = lstar(a / 255.0)
    if crop:
        L = L[16:290]
    p = np.pad(a.astype(np.int32), ((1, 1), (1, 1), (0, 0)), mode='edge')
    orphan = np.ones(a.shape[:2], bool)
    for dy, dx in ((0, 1), (2, 1), (1, 0), (1, 2)):
        orphan &= (p[dy:dy + 360, dx:dx + 640] != a).any(-1)
    bands = np.digitize(L, [10, 20, 35, 55]); sh = [round(float((bands == i).mean()) * 100) for i in range(5)]
    H, W = L.shape
    central = L[int(H * 0.11):int(H * 0.64), W // 3:2 * W // 3]
    edges = np.concatenate([L[:, :int(W * .12)].ravel(), L[:, W - int(W * .12):].ravel()]).mean()
    rows.append(dict(name=os.path.basename(f), med=float(np.median(L)), lt4=float((L < 4).mean() * 100), lt10=float((L < 10).mean() * 100),
                     p95=float(np.quantile(L, .95)), ncol=len(cols), k=m['k_dE4'], c95=m['colours_95pct'], top25=m['detail_top25_share'], calm=m['calm_tiles'],
                     focal=m['focal_xy_pct'], bands=sh, edge_centre=float(edges / L[int(H * .2):int(H * .8), W // 3:2 * W // 3].mean()),
                     orphans=float(orphan.mean() * 100), centre_p98=float(np.quantile(central, .98)), grid=m['grid_p'], grid_score=m['grid_score']))
out = ['| Frame | median L\\* | < L\\* 4 | < L\\* 10 | p95 L\\* | bands % (<10, 10-20, 20-35, 35-55, >55) | edge / centre | colours used | colours for 95 % | k (dE<4) | '
       'busiest-25 % share | calm tiles | focal x,y % | orphan px % |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|']
for r in rows:
    out.append(f"| {r['name']} | {r['med']:.1f} | {r['lt4']:.1f} % | {r['lt10']:.1f} % | {r['p95']:.1f} | {r['bands']} | {r['edge_centre']:.2f} | {r['ncol']} | {r['c95']} | "
               f"{r['k']} | {r['top25']:.2f} | {r['calm']:.2f} | {r['focal'][0]}, {r['focal'][1]} | {r['orphans']:.2f} |")
open(os.path.join(HERE, 'measurements.md'), 'w').write('\n'.join(out) + '\n')
print('\n'.join(out))
sheet = Image.new('RGB', (640 * 2 + 12, 360 * 3 + 16), (5, 4, 8))
for i, f in enumerate(frames):
    sheet.paste(Image.open(f).convert('RGB'), (4 + (i % 2) * 644, 4 + (i // 2) * 364))
sheet.save(os.path.join(HERE, 'sheet.png'))
print('ok:', len(frames), 'frames, palette-only, 640x360, clean @2x')
