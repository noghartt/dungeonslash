"""enemies.py - the Crimson Cathedral's parish as relief sprites (fig.py), each built at its final size and pose.

  cultist  - a masked parishioner: cowl, porcelain mask with one bleeding eye, knife raised, the other hand reaching
  zealot   - a flagellant with a bell worn as a helm, scourge swung overhead
  priest   - mitre and cope, a chalice of light held up before the glass

Fractions f are heights above the feet in units of the figure's height (f=1 is the crown of the head)."""
import numpy as np
from px import *
from fig import *

CRIMSON = mix(C('blood4'), C('blood5'), .5)
CRIMSON_D = mix(C('blood2'), C('blood3'), .6)
SKIN = mix(C('flesh4'), C('bone4'), .35)
INKV = mix(C('stone0'), C('violet0'), .5)


def column(xa, ya, xb, yb, hwa, hwb, curve=1.0, rag=0.0, seed=0, rag_w=6.0):
    """a tapered upright mass from (xa,ya) top to (xb,yb) bottom. -> mask, u (0..1 across), v (0..1 down), axis, hw"""
    v = (Y - ya) / (yb - ya + 1e-9)
    axis = xa + (xb - xa) * v
    hw = hwa + (hwb - hwa) * np.clip(v, 0, 1) ** curve
    bot = yb
    if rag:
        tri = np.abs(np.mod(X / rag_w + 3 * vnoise(X / 9.0, 0 * X, seed), 1.0) - 0.5) * 2
        bot = yb - rag * tri * (0.4 + 0.9 * vnoise(X / 4.0, 0 * X, seed + 1))
    m = (np.abs(X - axis) < hw) & (Y >= ya) & (Y < bot)
    u = (X - axis) / (2 * np.maximum(hw, 1e-6)) + 0.5
    return m, u, np.clip(v, 0, 1), axis, hw


def drape(sp, m, u, v, hw, col, z0, seed, n=6, depth=2.4, bulge=0.45, tone=0.12, wobble=0.25):
    relief = hw * np.sqrt(np.clip(1 - (2 * u - 1) ** 2, 0, 1)) * bulge + folds(u, v, n=n, depth=depth, seed=seed, wobble=wobble)
    cloth = col * (1 - tone / 2 + tone * fbm(X / 3.0, Y / 6.0, 3, seed=seed + 5))[..., None]
    return sp.add(m, relief, cloth, z0=z0)


def limb(sp, a, b, ra, rb, col, z0, rings=0.0, seed=0, **kw):
    m, h, t = cap(a[0], a[1], b[0], b[1], ra, rb)
    if rings:
        h = h + rings * np.sin(t * np.hypot(b[0] - a[0], b[1] - a[1]) / 2.2 + 2 * vnoise(X / 6.0, Y / 6.0, seed))
    alb = col if np.ndim(col) == 3 else np.broadcast_to(col, (H, W, 3)) * (0.94 + 0.12 * fbm(X / 2.5, Y / 2.5, 2, seed=seed + 1))[..., None]
    sp.add(m, h, alb, z0=z0, **kw)
    return m, t


def claw_hand(sp, c, ang, size, col, z0, spread=0.36, nails=True, curl=0.0):
    """an open, reaching hand: palm and four fingers fanned around `ang` (radians), thumb to the side"""
    mp, hp = ell(c[0], c[1], size * 0.95, size * 0.8, 0.8, rot=ang)
    sp.add(mp, hp, col, z0=z0)
    for i in range(4):
        a = ang + (i - 1.5) * spread
        bx, by = c[0] + np.cos(a) * size * 0.7, c[1] + np.sin(a) * size * 0.7
        ln = size * (1.25 - 0.12 * abs(i - 1.2))
        mx, my = bx + np.cos(a) * ln * 0.55, by + np.sin(a) * ln * 0.55
        a2 = a + curl
        ex, ey = mx + np.cos(a2) * ln * 0.55, my + np.sin(a2) * ln * 0.55
        limb(sp, (bx, by), (mx, my), size * 0.24, size * 0.21, col, z0 + 0.5)
        limb(sp, (mx, my), (ex, ey), size * 0.21, size * 0.15, col, z0 + 0.8)
        if nails and size > 5:
            mn, hn = ell(ex + np.cos(a2) * size * 0.1, ey + np.sin(a2) * size * 0.1, size * 0.14, size * 0.14)
            sp.add(mn, hn, C('rust1'), z0=z0 + 1.2)
    a = ang - 2.0 * spread - 0.5
    bx, by = c[0] + np.cos(a) * size * 0.6, c[1] + np.sin(a) * size * 0.6
    limb(sp, (bx, by), (bx + np.cos(a + 0.5) * size * 0.9, by + np.sin(a + 0.5) * size * 0.9), size * 0.27, size * 0.2, col, z0 + 0.4)


def cultist(sp, x0, feet, Hh, seed=0):
    y = lambda f: feet - f * Hh
    # --- robe: skirt, then torso over it (he leans into the lunge: the axis runs from the left foot up to the right)
    m, u, v, axis, hw = column(x0 + 0.02 * Hh, y(0.57), x0 - 0.035 * Hh, y(0.015), 0.105 * Hh, 0.205 * Hh, curve=0.8, rag=0.05 * Hh, seed=seed)
    drape(sp, m, u, v, hw, CRIMSON, 0.0, seed, n=6, depth=0.022 * Hh, bulge=0.35)
    knee = m & (np.hypot((X - (x0 + 0.055 * Hh)) / (0.07 * Hh), (Y - y(0.30)) / (0.10 * Hh)) < 1)          # the forward knee under the cloth
    sp.z[knee] += 3.0
    sp.tint(m & (u > 0.70) & (v > 0.3), 0.72); sp.tint(m & (u < 0.12), 0.8)
    m2, u2, v2, axis2, hw2 = column(x0 + 0.04 * Hh, y(0.815), x0 + 0.02 * Hh, y(0.555), 0.132 * Hh, 0.108 * Hh)
    drape(sp, m2, u2, v2, hw2, CRIMSON, 4.0, seed + 1, n=4, depth=0.012 * Hh, bulge=0.4)
    for fx in (-0.085, 0.075):
        mf, hf = ell(x0 + fx * Hh, y(0.012), 0.045 * Hh, 0.018 * Hh)
        sp.add(mf, hf, C('rust1'), z0=-1.0)
    # --- stole with gold orphreys and a sigil
    sx = x0 + 0.035 * Hh - (Y - y(0.8)) * 0.085
    st = (m | m2) & (np.abs(X - sx) < 0.034 * Hh) & (Y < y(0.11)) & (Y > y(0.80))
    sp.add(st, np.where(st, 1.0, 0), CRIMSON_D * 0.85, top=True)
    trim = st & (np.abs(np.abs(X - sx) - 0.028 * Hh) < max(0.8, 0.006 * Hh))
    sp.add(trim, np.where(trim, 1.2, 0), mix(C('gold3'), C('gold4'), .5), top=True, spec=0.8, shin=10)
    fringe = m & (np.abs(X - sx) < 0.034 * Hh) & (Y >= y(0.11)) & (Y < y(0.085)) & (np.mod(X, 3) < 2)
    sp.add(fringe, None, C('gold3'), top=True)
    rr_ = np.hypot(X - sx, (Y - y(0.40)))
    ring = st & (rr_ < 0.021 * Hh) & (rr_ > 0.012 * Hh)
    sp.add(ring, np.where(ring, 1.0, 0), C('gold4'), top=True, spec=0.9)
    drop = st & (np.hypot(X - sx, (Y - y(0.397)) * 0.8) < 0.008 * Hh)
    sp.add(drop, None, C('blood6'), top=True, flat=True)
    # --- rope belt, a hand-bell and a vial hanging from it
    belt = (m | m2) & (np.abs(Y - y(0.56) - 0.012 * Hh * np.sin((X - x0) / (0.06 * Hh))) < 0.015 * Hh)
    sp.add(belt, np.where(belt, 1.5, 0), np.where((np.mod(X + Y, 4) < 2)[..., None], C('bone4'), C('bone2')), top=True)
    bx, by = x0 - 0.065 * Hh, y(0.475)
    sp.add(line_mask([(bx, y(0.55)), (bx, by)], 1), None, C('bone2'), top=True)
    mb, ub, vb, ab, hb = column(bx, by, bx, by + 0.062 * Hh, 0.012 * Hh, 0.034 * Hh, curve=0.7)
    sp.add(mb, hb * np.sqrt(np.clip(1 - (2 * ub - 1) ** 2, 0, 1)) * 0.7, mix(C('gold3'), C('gold4'), .5), top=True, spec=1.0, shin=14)
    vx, vy = x0 + 0.10 * Hh, y(0.50)
    sp.add(line_mask([(vx, y(0.55)), (vx, vy)], 1), None, C('bone2'), top=True)
    mv, hv = ell(vx, vy + 0.03 * Hh, 0.015 * Hh, 0.028 * Hh)
    sp.add(mv, hv, C('blood5'), top=True, spec=1.0, shin=20)
    ZT = float(sp.z[sp.mask].max()) + 2
    # --- the reaching arm (screen right): wide sleeve, a pale clawing hand
    S, E, Wr = (x0 + 0.150 * Hh, y(0.775)), (x0 + 0.245 * Hh, y(0.665)), (x0 + 0.315 * Hh, y(0.585))
    limb(sp, S, E, 0.050 * Hh, 0.050 * Hh, CRIMSON, ZT, rings=0.9, seed=seed + 3)
    limb(sp, E, Wr, 0.050 * Hh, 0.066 * Hh, CRIMSON, ZT + 4, rings=1.0, seed=seed + 4)
    hang, uh, vh, ah, hh = column(E[0] + 0.035 * Hh, E[1] + 0.02 * Hh, E[0] + 0.02 * Hh, E[1] + 0.19 * Hh, 0.050 * Hh, 0.020 * Hh, rag=0.03 * Hh, seed=seed + 5)
    drape(sp, hang, uh, vh, hh, CRIMSON * 0.8, ZT - 3, seed + 6, n=3, depth=0.01 * Hh)
    cuff, hc = ell(Wr[0] + 0.012 * Hh, Wr[1] + 0.012 * Hh, 0.046 * Hh, 0.058 * Hh, 0.3, rot=0.9)
    sp.add(cuff, hc, CRIMSON_D * 0.45, top=True)                                          # the dark mouth of the sleeve
    limb(sp, (Wr[0] + 0.01 * Hh, Wr[1] + 0.012 * Hh), (Wr[0] + 0.04 * Hh, Wr[1] + 0.036 * Hh), 0.024 * Hh, 0.026 * Hh, SKIN, ZT + 30)
    claw_hand(sp, (Wr[0] + 0.060 * Hh, Wr[1] + 0.058 * Hh), 0.75, 0.040 * Hh, SKIN, ZT + 31, spread=0.44, curl=0.55)
    # --- the knife arm (screen left), raised: the sleeve has slid to the elbow, the forearm is bound
    S, E, Wr = (x0 - 0.085 * Hh, y(0.785)), (x0 - 0.215 * Hh, y(0.885)), (x0 - 0.165 * Hh, y(1.06))
    limb(sp, S, E, 0.052 * Hh, 0.056 * Hh, CRIMSON, ZT - 1, rings=0.9, seed=seed + 7)
    hang, uh, vh, ah, hh = column(E[0] - 0.01 * Hh, E[1] - 0.02 * Hh, E[0] + 0.03 * Hh, E[1] + 0.20 * Hh, 0.058 * Hh, 0.024 * Hh, rag=0.035 * Hh, seed=seed + 8)
    drape(sp, hang, uh, vh, hh, CRIMSON * 0.85, ZT - 4, seed + 9, n=3, depth=0.012 * Hh)
    fm, ft = limb(sp, E, Wr, 0.030 * Hh, 0.024 * Hh, SKIN, ZT + 1)
    sp.tint(fm & (np.abs(np.mod(ft * 8.0, 1.0) - 0.5) < 0.09) & (ft > 0.2) & (ft < 0.9), 0.62)           # linen bindings
    kx, ky = Wr[0] + 0.005 * Hh, Wr[1] - 0.012 * Hh
    tipx, tipy = kx + 0.225 * Hh, ky + 0.075 * Hh
    blade = poly_mask([(kx, ky - 0.016 * Hh), (kx + 0.10 * Hh, ky - 0.034 * Hh), (kx + 0.185 * Hh, ky + 0.0 * Hh), (tipx, tipy),
                       (kx + 0.15 * Hh, ky + 0.040 * Hh), (kx + 0.07 * Hh, ky + 0.022 * Hh), (kx, ky + 0.016 * Hh)])
    sp.add(blade, ridge(blade, kx, ky, tipx - 0.03 * Hh, tipy - 0.03 * Hh, 0.03 * Hh, 2.0), mix(C('steel5'), C('steel6'), .5), z0=ZT + 2, spec=1.0, shin=8)
    edge_ = blade & ~shift(blade, 0, -1)
    sp.add(edge_, np.where(edge_, 1.0, 0), C('steel8'), top=True, flat=True)
    bl = blade & (X > kx + 0.12 * Hh) & (fbm(X / 3.0, Y / 3.0, 2, seed=seed + 10) > 0.45) & ~edge_
    sp.add(bl, None, C('blood5'), top=True)
    mfi, hfi = ell(Wr[0], Wr[1] - 0.006 * Hh, 0.030 * Hh, 0.030 * Hh)
    sp.add(mfi, hfi, SKIN, z0=ZT + 5)
    for k in range(3):
        mk, hk = ell(Wr[0] - 0.012 * Hh + k * 0.014 * Hh, Wr[1] - 0.010 * Hh + k * 0.004 * Hh, 0.009 * Hh, 0.018 * Hh)
        sp.add(mk, hk + 1.0, SKIN * 1.05, top=True)
    # --- mantle over the shoulders
    mm_, hm = ell(x0 + 0.035 * Hh, y(0.795), 0.175 * Hh, 0.058 * Hh, 0.9)
    mm_ &= Y > y(0.845)
    sp.add(mm_, hm + folds((X - x0) / (0.36 * Hh) + 0.5, sat((Y - y(0.85)) / (0.1 * Hh)), 5, 0.9, seed + 11), CRIMSON * 0.9, z0=ZT + 8)
    mtrim = mm_ & ~shift(mm_, 0, -max(1, int(0.012 * Hh))) & (Y > y(0.795))
    sp.add(mtrim, np.where(mtrim, 1.0, 0), C('gold3'), top=True, spec=0.7)
    # --- hood, the dark inside it, the mask
    hx, hy = x0 + 0.05 * Hh, y(0.905)
    mh, hh_ = ell(hx, hy, 0.102 * Hh, 0.120 * Hh, 0.55, rot=-0.12)
    peak = poly_mask([(hx - 0.075 * Hh, hy - 0.07 * Hh), (hx - 0.05 * Hh, hy - 0.150 * Hh), (hx + 0.04 * Hh, hy - 0.10 * Hh)])
    sp.add(mh | peak, np.where(mh, hh_, 1.0) + 0.5 * np.sin((X - hx) / (0.02 * Hh) + (Y - hy) / (0.05 * Hh)), CRIMSON * 0.95, z0=ZT + 14)
    cav, hcv = ell(hx + 0.012 * Hh, hy + 0.014 * Hh, 0.070 * Hh, 0.090 * Hh)
    sp.add(cav, None, mix(C('violet0'), C('blood0'), .5), top=True, flat=True)
    fx_, fy_ = hx + 0.014 * Hh, hy + 0.024 * Hh
    taper = 1 - 0.34 * smooth(0, 0.07 * Hh, Y - fy_)
    mk_ = (np.hypot((X - fx_) / (0.053 * Hh * taper), (Y - fy_) / (0.076 * Hh)) < 1)
    sp.add(mk_, 0.045 * Hh * np.sqrt(np.clip(1 - ((X - fx_) / (0.053 * Hh)) ** 2 - ((Y - fy_) / (0.076 * Hh)) ** 2, 0, 1)), mix(C('bone5'), C('bone6'), .5), top=True, spec=0.4, shin=8)
    sp.tint(mk_ & (Y < fy_ - 0.042 * Hh), 0.6)                                           # the cowl's shadow on the brow
    eyes = []
    for sgn in (-1, 1):
        me, he = ell(fx_ + sgn * 0.023 * Hh, fy_ - 0.012 * Hh, 0.015 * Hh, 0.011 * Hh, rot=sgn * 0.25)
        sp.add(me, None, mix(C('stone0'), C('blood0'), .5), top=True, flat=True)
        eyes.append((fx_ + sgn * 0.023 * Hh, fy_ - 0.012 * Hh))
    tear = mk_ & (np.abs(X - (fx_ - 0.023 * Hh) - 0.6 * np.sin(Y / 3.0)) < max(0.8, 0.005 * Hh)) & (Y > fy_ - 0.002 * Hh) & (Y < fy_ + 0.062 * Hh)
    sp.add(tear, None, C('blood6'), top=True, flat=True)
    mouth = mk_ & (np.abs(Y - (fy_ + 0.042 * Hh)) < max(0.6, 0.004 * Hh)) & (np.abs(X - fx_) < 0.016 * Hh)
    sp.add(mouth, None, C('rust1'), top=True, flat=True)
    crack = mk_ & (np.abs(X - (fx_ + 0.02 * Hh) - (Y - fy_) * 0.35) < 0.6) & (Y > fy_ + 0.005 * Hh) & (Y < fy_ + 0.05 * Hh)
    sp.tint(crack, 0.5)
    return dict(eyes=eyes, knife_tip=(tipx, tipy))


def zealot(sp, x0, feet, Hh, seed=0):
    y = lambda f: feet - f * Hh
    BRONZE = mix(C('gold2'), C('rust4'), .45)
    # legs and feet
    for sgn, fx in ((-1, -0.075), (1, 0.085)):
        limb(sp, (x0 + fx * Hh, y(0.30)), (x0 + fx * 1.25 * Hh, y(0.03)), 0.04 * Hh, 0.03 * Hh, SKIN * 0.9, 0.0)
        mf, hf = ell(x0 + fx * 1.3 * Hh + sgn * 0.01 * Hh, y(0.012), 0.045 * Hh, 0.02 * Hh)
        sp.add(mf, hf, SKIN * 0.8, z0=0.5)
    # skirt, torn
    m, u, v, axis, hw = column(x0 + 0.01 * Hh, y(0.53), x0, y(0.14), 0.118 * Hh, 0.20 * Hh, curve=0.8, rag=0.08 * Hh, seed=seed, rag_w=5.0)
    drape(sp, m, u, v, hw, CRIMSON, 2.0, seed, n=6, depth=0.022 * Hh)
    # torso, bare: ribs, a rope crossed over the chest, old stripes
    mt, ut, vt, at, hwt = column(x0 + 0.02 * Hh, y(0.80), x0 + 0.01 * Hh, y(0.51), 0.150 * Hh, 0.110 * Hh, curve=1.2)
    relief = hwt * np.sqrt(np.clip(1 - (2 * ut - 1) ** 2, 0, 1)) * 0.5
    relief += 0.012 * Hh * np.exp(-((vt - 0.22) / 0.16) ** 2) * (1 - np.abs(2 * ut - 1) ** 2)                 # chest
    relief -= 0.006 * Hh * (np.abs(np.mod(vt * 7.5, 1.0) - 0.5) < 0.16) * (vt > 0.42) * (np.abs(2 * ut - 1) > 0.25)   # ribs
    sp.add(mt, relief, SKIN * (0.9 + 0.2 * fbm(X / 3.0, Y / 3.0, 2, seed=seed + 2))[..., None], z0=4.0)
    sp.tint(mt & (np.abs(2 * ut - 1) < 0.035) & (vt > 0.15), 0.72)                                             # sternum line
    for k, sl in enumerate((0.55, -0.6, 0.35)):
        stripe = mt & (np.abs((X - at) - sl * (Y - y(0.66 - 0.05 * k))) < max(0.7, 0.007 * Hh)) & (fbm(X / 4.0, Y / 4.0, 2, seed=seed + 3 + k) > 0.38)
        sp.add(stripe, None, C('blood5'), top=True)
    rope = mt & (np.abs((X - at) + 0.9 * (Y - y(0.66))) < 0.014 * Hh)
    sp.add(rope, np.where(rope, 1.2, 0), np.where((np.mod(X - Y, 3) < 1.5)[..., None], C('bone4'), C('bone2')), top=True)
    belt = (m | mt) & (np.abs(Y - y(0.52)) < 0.02 * Hh)
    sp.add(belt, np.where(belt, 1.6, 0), np.where((np.mod(X + Y, 4) < 2)[..., None], C('bone4'), C('bone2')), top=True)
    ZT = float(sp.z[sp.mask].max()) + 2
    # arms: one swings the scourge overhead, one is flung wide
    S, E, Wr = (x0 - 0.135 * Hh, y(0.775)), (x0 - 0.235 * Hh, y(0.915)), (x0 - 0.150 * Hh, y(1.07))
    limb(sp, S, E, 0.045 * Hh, 0.038 * Hh, SKIN, ZT)
    limb(sp, E, Wr, 0.036 * Hh, 0.030 * Hh, SKIN, ZT + 1)
    mfi, hfi = ell(Wr[0], Wr[1], 0.036 * Hh, 0.036 * Hh)
    sp.add(mfi, hfi, SKIN, z0=ZT + 2)
    hand_ = Wr
    S, E, Wr2 = (x0 + 0.155 * Hh, y(0.77)), (x0 + 0.27 * Hh, y(0.68)), (x0 + 0.36 * Hh, y(0.74))
    limb(sp, S, E, 0.045 * Hh, 0.038 * Hh, SKIN, ZT)
    limb(sp, E, Wr2, 0.036 * Hh, 0.030 * Hh, SKIN, ZT + 1)
    claw_hand(sp, (Wr2[0] + 0.03 * Hh, Wr2[1] - 0.01 * Hh), -0.5, 0.034 * Hh, SKIN, ZT + 2, spread=0.5, nails=False)
    # shoulders
    for sx_ in (-0.14, 0.16):
        ms, hs = ell(x0 + sx_ * Hh, y(0.785), 0.052 * Hh, 0.046 * Hh)
        sp.add(ms, hs, SKIN, z0=ZT + 1)
    # the bell he wears: crown loop, shoulder, a flaring skirt of bronze down to the collar-bones, an eye-slit
    bx, bt, bb = x0 + 0.02 * Hh, y(1.0), y(0.795)
    vv = (Y - bt) / (bb - bt)
    hwb = np.where(vv < 0.12, 0.035 * Hh + vv / 0.12 * 0.03 * Hh, 0.065 * Hh + 0.07 * Hh * smooth(0.1, 0.95, vv) ** 1.2)
    hwb = np.where(vv > 0.9, 0.15 * Hh, hwb)
    mb = (np.abs(X - bx) < hwb) & (vv >= 0) & (vv < 1)
    pat = 0.85 + 0.3 * fbm(X / 2.5, Y / 4.0, 3, seed=seed + 6)
    sp.add(mb, hwb * np.sqrt(np.clip(1 - ((X - bx) / np.maximum(hwb, 1e-6)) ** 2, 0, 1)) * 0.6, BRONZE * pat[..., None], z0=ZT + 6, spec=0.9, shin=12)
    sp.tint(mb & ((np.abs(vv - 0.30) < 0.02) | (np.abs(vv - 0.82) < 0.022)), 0.55)
    verd = mb & (fbm(X / 2.0, Y / 5.0, 3, seed=seed + 7) > 0.64) & (vv > 0.35)
    sp.add(verd, None, mix(C('teal3'), C('rust3'), .5), over=True)
    loop = (np.abs(np.hypot(X - bx, Y - (bt - 0.012 * Hh)) - 0.022 * Hh) < max(1.0, 0.009 * Hh))
    sp.add(loop, np.where(loop, 1.5, 0), BRONZE, z0=ZT + 6, spec=0.8)
    slit = mb & (np.abs(vv - 0.56) < 0.035) & (np.abs(X - bx) < 0.075 * Hh)
    sp.add(slit, None, mix(C('stone0'), C('blood0'), .5), top=True, flat=True)
    drip = mb & (np.abs(X - (bx - 0.03 * Hh)) < 0.7) & (vv > 0.59) & (vv < 0.8)
    sp.add(drip, None, C('blood5'), top=True, flat=True)
    clap, hcl = ell(bx, bb + 0.012 * Hh, 0.016 * Hh, 0.02 * Hh)
    sp.add(clap, hcl, C('steel3'), z0=ZT + 5)
    # scourge: handle and knotted tails streaming back over the head
    hx2, hy2 = hand_[0] + 0.05 * Hh, hand_[1] - 0.07 * Hh
    limb(sp, (hand_[0] - 0.02 * Hh, hand_[1] + 0.03 * Hh), (hx2, hy2), 0.012 * Hh, 0.012 * Hh, C('rust3'), ZT + 3)
    tails = np.zeros((H, W), bool); knots = []
    for k in range(5):
        pts = []
        for tt in np.linspace(0, 1, 14):
            px_ = hx2 + tt * (0.34 + 0.03 * k) * Hh
            py_ = hy2 - np.sin(tt * np.pi * (0.75 + 0.05 * k)) * (0.10 + 0.022 * k) * Hh + tt * tt * (0.16 - 0.03 * k) * Hh
            pts.append((px_, py_))
        tails |= line_mask(pts, 1)
        knots.append(pts[-1]); knots.append(pts[9])
    sp.add(tails, None, C('bone5'), z0=3.0, flat=True)
    for (kx, ky) in knots:
        mk, hk = ell(kx, ky, max(1.2, 0.011 * Hh), max(1.2, 0.011 * Hh))
        sp.add(mk, None, C('blood6'), z0=3.2, flat=True)
    return dict(slit=(bx, bt + 0.56 * (bb - bt)))


def priest(sp, x0, feet, Hh, seed=0):
    y = lambda f: feet - f * Hh
    GOLD = mix(C('gold3'), C('gold4'), .5)
    m, u, v, axis, hw = column(x0, y(0.80), x0, y(0.0), 0.15 * Hh, 0.30 * Hh, curve=0.9)
    drape(sp, m, u, v, hw, CRIMSON, 0.0, seed, n=7, depth=0.03 * Hh)
    inner = m & (np.abs(X - x0) < hw * 0.30)
    sp.add(inner, folds(u, v, 3, 0.5, seed + 1) + 1.0, mix(C('bone4'), C('flesh3'), .5), top=True)          # the alb under the cope
    orph = m & (np.abs(np.abs(X - x0) - hw * 0.36) < max(1.0, 0.022 * Hh))
    sp.add(orph, np.where(orph, 1.0, 0), GOLD, top=True, spec=0.8)
    ZT = float(sp.z[sp.mask].max()) + 2
    # arms up in a V, the chalice between the hands
    for sgn in (-1, 1):
        S, E, Wr = (x0 + sgn * 0.13 * Hh, y(0.77)), (x0 + sgn * 0.26 * Hh, y(0.86)), (x0 + sgn * 0.10 * Hh, y(1.06))
        limb(sp, S, E, 0.06 * Hh, 0.06 * Hh, CRIMSON, ZT)
        limb(sp, E, Wr, 0.055 * Hh, 0.035 * Hh, CRIMSON * 0.9, ZT + 1)
        mh_, hh_ = ell(Wr[0], Wr[1], 0.03 * Hh, 0.03 * Hh)
        sp.add(mh_, hh_, SKIN, z0=ZT + 3)
    # head, veil, mitre
    mh_, hh_ = ell(x0, y(0.865), 0.062 * Hh, 0.072 * Hh)
    sp.add(mh_, hh_, SKIN * 0.95, z0=ZT + 6)
    eyes = mh_ & (np.abs(Y - y(0.872)) < max(0.6, 0.008 * Hh)) & (np.abs(np.abs(X - x0) - 0.026 * Hh) < max(0.6, 0.012 * Hh))
    sp.add(eyes, None, C('stone0'), top=True, flat=True)
    beard = mh_ & (Y > y(0.845))
    sp.add(beard & ~eyes, None, mix(C('stone7'), C('bone3'), .5), top=True)
    mit = poly_mask([(x0 - 0.075 * Hh, y(0.91)), (x0 - 0.065 * Hh, y(1.0)), (x0 - 0.03 * Hh, y(1.085)), (x0, y(1.02)), (x0 + 0.03 * Hh, y(1.085)),
                     (x0 + 0.065 * Hh, y(1.0)), (x0 + 0.075 * Hh, y(0.91))])
    sp.add(mit, pillow(mit, max(1.5, 0.02 * Hh)), CRIMSON * 1.05, z0=ZT + 12)
    band = mit & ((np.abs(Y - y(0.925)) < max(0.8, 0.012 * Hh)) | (np.abs(X - x0) < max(0.6, 0.008 * Hh)))
    sp.add(band, np.where(band, 1.0, 0), GOLD, top=True, spec=0.9)
    # chalice
    cx_, cy_ = x0, y(1.13)
    cup = poly_mask([(cx_ - 0.05 * Hh, cy_ - 0.05 * Hh), (cx_ + 0.05 * Hh, cy_ - 0.05 * Hh), (cx_ + 0.025 * Hh, cy_ + 0.01 * Hh), (cx_ + 0.008 * Hh, cy_ + 0.02 * Hh),
                      (cx_ + 0.008 * Hh, cy_ + 0.05 * Hh), (cx_ - 0.008 * Hh, cy_ + 0.05 * Hh), (cx_ - 0.008 * Hh, cy_ + 0.02 * Hh), (cx_ - 0.025 * Hh, cy_ + 0.01 * Hh)])
    sp.add(cup, pillow(cup, 2.0), mix(C('gold4'), C('gold5'), .5), z0=ZT + 14, spec=1.0)
    glowm = (np.hypot(X - cx_, (Y - (cy_ - 0.055 * Hh)) * 1.6) < 0.045 * Hh)
    sp.add(glowm, None, C('blood7'), top=True, flat=True)
    sp.emis[glowm] = mix(C('blood7'), C('gold6'), .4)
    return dict(chalice=(cx_, cy_ - 0.055 * Hh))
