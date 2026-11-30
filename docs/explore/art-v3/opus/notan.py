#!/usr/bin/env python3
"""Notan sheet: each image reduced to 5 value bands of CIE L* (<10, 10-20, 20-35, 35-55, >55), 4 per row.
Usage: python3 notan.py out.png img1 img2 ...  (only commit sheets of OUR frames, never of reference images)."""
import os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure import srgb_to_lab

paths = sys.argv[2:]
out = sys.argv[1]
tiles = []
for p in paths:
    im = Image.open(p).convert('RGB')
    im.thumbnail((320, 320))
    L, _, _ = srgb_to_lab(np.asarray(im).astype(float))
    q = np.digitize(L, [10, 20, 35, 55])
    tiles.append(np.array([0, 60, 120, 185, 255], np.uint8)[q])
cols = 4
tw = max(t.shape[1] for t in tiles) + 10
th = max(t.shape[0] for t in tiles) + 10
rows = (len(tiles) + cols - 1) // cols
sheet = np.full((rows * th, min(cols, len(tiles)) * tw), 40, np.uint8)
for i, t in enumerate(tiles):
    r, c = divmod(i, cols)
    sheet[r * th : r * th + t.shape[0], c * tw : c * tw + t.shape[1]] = t
Image.fromarray(sheet).save(out)
