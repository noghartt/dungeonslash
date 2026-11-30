"""paint2d.py - 2-D matte generators: clouds, masonry, shingles, cobbles, foliage, grass, rims.
Everything returns fields on the native 640x360 grid (masks are hard; light is smooth) for px.Canvas."""
import numpy as np
from px import *


def rim(mask, lx, ly, n=1):
    """pixels of `mask` whose neighbour toward the light (lx,ly in px, e.g. (1,-1) = up-right) is outside it"""
    out = np.zeros_like(mask)
    for k in range(1, n + 1):
        out |= mask & ~shift(mask, -int(round(lx * k)), -int(round(ly * k)))
    return out


def core_shadow(mask, lx, ly, n=1):
    """the edge away from the light"""
    return rim(mask, -lx, -ly, n)


def cloud_field(seed, sx, sy, warp=1.2, octaves=6, x=None, y=None):
    x = X if x is None else x; y = Y if y is None else y
    u = x / sx; v = y / sy
    wx = fbm(u * 0.55, v * 0.55, 4, seed=seed + 50); wy = fbm(u * 0.55 + 9.1, v * 0.55 + 3.3, 4, seed=seed + 60)
    return fbm(u + warp * (wx - .5) * 2, v + warp * (wy - .5) * 2, octaves, seed=seed)


def lit_clouds(dens, thr, light_xy, reach, soft=0.10, k_dir=7.0, step=5.0):
    """Back-lit cloud deck. dens: noise field; thr: coverage threshold (array or float).
    -> mask, brightness 0..1 (thin edges and the light-facing side glow; cores stay dark), thickness 0..1"""
    e = dens - thr
    mask = e > 0
    thick = sat(e / soft)
    dx = light_xy[0] - X; dy = light_xy[1] - Y
    dist = np.hypot(dx, dy) + 1e-6
    prox = np.exp(-dist / reach)
    sxp = np.clip(X + dx / dist * step, 0, W - 1).astype(int); syp = np.clip(Y + dy / dist * step, 0, H - 1).astype(int)
    facing = sat((e - e[syp, sxp]) * k_dir)      # density falls off toward the light -> this side faces it
    b = prox * (0.85 * (1 - thick) ** 1.6 + 0.75 * facing * (0.35 + 0.65 * (1 - thick))) + 0.10 * prox
    return mask, sat(b), thick


def gradient(t, stops):
    """piecewise-linear colour gradient. stops: [(t, rgb), ...] ascending"""
    t = np.asarray(t, np.float64)
    out = np.zeros(t.shape + (3,))
    out[...] = stops[0][1]
    for (t0, c0), (t1, c1) in zip(stops[:-1], stops[1:]):
        k = np.clip((t - t0) / (t1 - t0 + 1e-12), 0, 1)[..., None]
        seg = (t >= t0)[..., None]
        out = np.where(seg, c0 * (1 - k) + c1 * k, out)
    return out


def trap_uv(xa, ta, ba, xb, tb, bb):
    """an upright quad seen obliquely (vertical edges at xa and xb with top/bottom ta,ba and tb,bb).
    -> mask, u (0..1 along it, perspective-correct), v (0..1 top to bottom)"""
    s = (X - xa) / (xb - xa)
    top = ta + (tb - ta) * s; bot = ba + (bb - ba) * s
    m = (s >= 0) & (s <= 1) & (Y >= top) & (Y <= bot)
    ha = ba - ta; hb = bb - tb
    u = s * hb / ((1 - s) * ha + s * hb + 1e-9)
    v = (Y - top) / (bot - top + 1e-9)
    return m, u, v


def blocks(u, v, bw, bh, seed=0, stagger=0.5, jit=0.0):
    """running-bond masonry in (u,v). -> id hash 0..1, edge distances (du, dv in 0..0.5 of the block), row, col"""
    row = np.floor(v / bh)
    off = (np.mod(row, 2) * stagger + (hash2(row, 0, seed + 5) - .5) * jit) * bw
    col = np.floor((u + off) / bw)
    fu = (u + off) / bw - col; fv = v / bh - row
    return hash2(col, row, seed), fu, fv, row, col


def masonry(u, v, bw, bh, seed=0, mortar=1.0, px_u=1.0, px_v=1.0, jit=0.3):
    """-> tone multiplier (per-block jitter, dark joints, top-edge light, bottom-edge shade). px_* = pixel size in u/v"""
    h, fu, fv, row, col = blocks(u, v, bw, bh, seed, jit=jit)
    tone = 0.78 + 0.44 * h
    joint = (fu * bw < mortar * px_u) | (fv * bh < mortar * px_v)
    top = (~joint) & (fv * bh < (mortar + 1) * px_v)
    bot = (~joint) & ((1 - fv) * bh < 1.0 * px_v)
    tone = np.where(top, tone * 1.22, tone)
    tone = np.where(bot, tone * 0.82, tone)
    tone = np.where(joint, 0.45, tone)
    chip = hash2(col * 7 + 3, row * 5 + 1, seed + 9) > 0.93   # a few missing / sunk blocks
    tone = np.where(chip & ~joint, tone * 0.55, tone)
    return tone, joint, h


def shingles(u, v, sw, sh, seed=0):
    """roof courses: v down the slope. -> tone, lower-edge shadow mask"""
    row = np.floor(v / sh)
    col = np.floor((u + np.mod(row, 2) * sw * 0.5) / sw)
    h = hash2(col, row, seed)
    fv = v / sh - row; fu = (u + np.mod(row, 2) * sw * 0.5) / sw - col
    tone = 0.8 + 0.4 * h
    edge = fv > 1 - 1.0 / sh
    gap = fu < 1.0 / sw
    tone = np.where(edge, 0.5, tone)
    tone = np.where(gap & ~edge, tone * 0.75, tone)
    tone = np.where(hash2(col, row, seed + 3) > 0.94, tone * 0.5, tone)   # slipped slates
    return tone, edge


def ground_uv(vp_x, vp_y, cam_h=1.0, focal=340.0, x=None, y=None):
    """screen -> ground plane (u across, z depth) for rows below the horizon vp_y. -> u, z, valid"""
    x = X if x is None else x; y = Y if y is None else y
    dy = np.maximum(y - vp_y, 0.35)
    z = cam_h * focal / dy
    u = (x - vp_x) * z / focal
    return u, z, y > vp_y


def cobbles(u, z, size=0.22, seed=0, focal=340.0):
    """voronoi setts on the ground plane. -> tone (per-stone), gap mask, far-edge highlight mask, lod (0 near..1 far)"""
    f1, f2, cid, dx, dy = voronoi(u / size, z / (size * 1.15), seed)
    pxw = z / focal / size                       # one screen pixel in cell units (horizontal)
    gapw = np.maximum(0.10, 1.1 * pxw)
    gap = (f2 - f1) < gapw
    lod = sat((pxw - 0.25) / 0.45)
    tone = 0.75 + 0.5 * cid
    hi = (~gap) & (dy < -0.12) & ((f2 - f1) < gapw + 0.22)    # the edge toward the far light
    return tone, gap, hi, lod, cid


def leaf_clusters(seed, n, region_fn, size=(2, 5), rng=None):
    """scatter small blobby leaf clusters. region_fn(x,y)->weight 0..1 decides where. -> label map (0 none, 1..3 tone)"""
    rng = rng or np.random.default_rng(seed)
    lab = np.zeros((H, W), np.int8)
    tries = 0; placed = 0
    while placed < n and tries < n * 30:
        tries += 1
        x = rng.uniform(0, W); y = rng.uniform(0, H)
        wgt = region_fn(x, y)
        if rng.uniform() > wgt:
            continue
        r = rng.uniform(*size)
        x0, x1 = int(max(0, x - r - 1)), int(min(W, x + r + 2)); y0, y1 = int(max(0, y - r - 1)), int(min(H, y + r + 2))
        if x0 >= x1 or y0 >= y1:
            continue
        xx = X[y0:y1, x0:x1]; yy = Y[y0:y1, x0:x1]
        m = (np.abs(xx - x) / (r * 1.25) + np.abs(yy - y) / (r * 0.8)) < 1.0 + 0.25 * rng.uniform(-1, 1)
        lab[y0:y1, x0:x1][m] = rng.integers(1, 4)
        placed += 1
    return lab


def grass(seed, base_y_fn, x0, x1, n, hmin=3, hmax=9, lean=0.5, rng=None):
    """blades as 1-px strokes. -> mask, tip mask"""
    rng = rng or np.random.default_rng(seed)
    m = np.zeros((H, W), bool); tip = np.zeros((H, W), bool)
    for _ in range(n):
        x = rng.uniform(x0, x1); y = base_y_fn(x) + rng.uniform(-1.5, 1.5)
        hgt = rng.uniform(hmin, hmax); ln = rng.uniform(-lean, lean)
        for k in range(int(hgt)):
            xi = int(x + ln * k * k / max(1.0, hgt)); yi = int(y - k)
            if 0 <= xi < W and 0 <= yi < H:
                m[yi, xi] = True
                if k >= int(hgt) - 2:
                    tip[yi, xi] = True
    return m, tip
