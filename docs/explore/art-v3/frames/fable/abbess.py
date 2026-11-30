"""abbess.py - the Tidebound Abbess as one large relief sprite: a drowned veil over a face, a yoke of bells across
her shoulders, a red votive lamp held up in one hand, an anchor carried crown-up in the other."""
import numpy as np
from px import *
from fig import *
from enemies import column, drape, limb, claw_hand

HABIT = mix(C('teal1'), C('night2'), .5) * 1.25
HABIT_L = mix(C('teal2'), C('night3'), .5) * 1.2
LINEN = mix(C('teal7'), C('bone5'), .45)
IRONV = mix(C('steel3'), C('teal2'), .4)
BRONZE = mix(C('teal4'), C('gold2'), .45)
PALE = mix(C('teal6'), C('flesh4'), .5)


def bell(sp, cx, top, r, z0, seed=0):
    yy = Y - top
    hw = np.where(yy < r * 0.25, r * 0.28 + yy * 0.5, r * 0.40 + r * 0.62 * smooth(r * 0.2, r * 1.5, yy) ** 0.9)
    hw = np.where(yy > r * 1.5, r * 1.08, hw)
    m = (np.abs(X - cx) < hw) & (yy >= 0) & (yy < r * 1.72)
    pat = 0.85 + 0.3 * fbm(X / 2.5, Y / 4.0, 3, seed=seed)
    sp.add(m, hw * np.sqrt(np.clip(1 - ((X - cx) / np.maximum(hw, 1e-6)) ** 2, 0, 1)) * 0.6, BRONZE * pat[..., None], z0=z0, spec=0.8, shin=12)
    sp.tint(m & ((np.abs(yy - r * 0.62) < 0.8) | (np.abs(yy - r * 1.42) < 0.9)), 0.55)
    verd = m & (fbm(X / 2.2, Y / 6.0, 3, seed=seed + 1) > 0.60)
    sp.add(verd, None, mix(C('teal5'), C('teal4'), .5) * pat[..., None], over=True)
    clap, hc = ell(cx, top + r * 1.80, r * 0.2, r * 0.22)
    sp.add(clap, hc, IRONV, z0=z0 - 0.5)
    return m


def chain(sp, pts, z0, w=1):
    m = line_mask(pts, w)
    al = X * 0.7 + Y * 0.7
    sp.add(m, np.where(m, 0.8, 0), np.where((np.mod(X + Y, 4) < 2)[..., None], IRONV * 1.2, IRONV * 0.6), z0=z0, spec=0.6)
    return m


def abbess(sp, cx=326.0, wl=298.0, seed=0):
    """cx: her axis; wl: the waterline on screen. -> dict of anchors (lamp, eyes, bells, anchor)"""
    info = {}
    # ---- the habit: one great wet column of cloth, widening into the water
    m, u, v, axis, hw = column(cx, 122, cx - 4, wl + 26, 92, 132, curve=0.9)
    drape(sp, m, u, v, hw, HABIT, 0.0, seed, n=9, depth=6.5, bulge=0.22, tone=0.18, wobble=0.9)
    sp.spec[m] = 0.55; sp.shin[m] = 5.0
    wet = m & (fbm(X / 3.0, Y / 22.0, 3, seed=seed + 1) > 0.60)
    sp.tint(wet, 1.35)
    # scapular down the front, a little paler, edged
    sc_ = m & (np.abs(X - (cx - 2)) < 34 + (Y - 122) * 0.05) & (Y > 150)
    sp.add(sc_, folds((X - cx + 36) / 72.0, sat((Y - 150) / 150.0), 4, 3.0, seed + 2) + 0.8, HABIT_L * 1.15, top=True, spec=0.5, shin=5)
    sp.tint(sc_ & (np.abs(np.abs(X - (cx - 2)) - (32 + (Y - 122) * 0.05)) < 1.0), 0.55)
    # a rope of net-floats and shells across the breast
    for k in range(13):
        t = k / 12.0
        px_ = cx - 62 + 124 * t; py_ = 176 + 26 * np.sin(t * np.pi)
        mb, hb = ell(px_, py_, 3.2 if k % 3 else 4.4, 3.0 if k % 3 else 4.2)
        sp.add(mb & m, hb, (mix(C('bone4'), C('teal5'), .4) if k % 3 else mix(C('bone6'), C('teal7'), .4)), top=True, spec=0.9, shin=14)
    ZT = float(sp.z[sp.mask].max()) + 3
    # ---- the yoke and its bells (behind the head, over the shoulders)
    yk = (np.abs(Y - (112 + ((X - cx) / 150.0) ** 2 * 9)) < 7.0) & (X > cx - 158) & (X < cx + 156)
    grain = 0.8 + 0.4 * fbm(X / 14.0, Y / 1.5, 3, seed=seed + 3)
    sp.add(yk, pillow(yk, 3.0), mix(C('rust2'), C('teal1'), .45) * grain[..., None], z0=ZT)
    for bx in (cx - 152, cx - 112, cx + 104, cx + 150):
        band = yk & (np.abs(X - bx) < 4)
        sp.add(band, np.where(band, 4.0, 0), IRONV, top=True, spec=0.8)
    info['bells'] = []
    for (bx, ln, r, sd) in [(cx - 146, 30, 16, 1), (cx - 114, 70, 12, 2), (cx + 112, 48, 14, 3)]:
        yb = 119 + ((bx - cx) / 150.0) ** 2 * 9
        chain(sp, [(bx, yb), (bx, yb + ln)], ZT + 40)
        bell(sp, bx, yb + ln, r, ZT + 41, seed=seed + 10 + sd)
        info['bells'].append((bx, yb + ln, r))
    # ---- the arm that holds the anchor (screen right), crown-up like a crozier
    S, E, Wr = (cx + 80, 146), (cx + 122, 214), (cx + 140, 260)
    limb(sp, S, E, 27, 23, HABIT * 1.15, ZT + 2, rings=0.5, seed=seed + 4)
    limb(sp, E, Wr, 23, 27, HABIT * 1.15, ZT + 6, rings=0.6, seed=seed + 5)
    hang, uh, vh, ah, hh = column(E[0] + 8, E[1] + 6, E[0] + 16, wl + 8, 26, 16, rag=10, seed=seed + 6, rag_w=7)
    drape(sp, hang, uh, vh, hh, HABIT * 0.9, ZT + 1, seed + 7, n=3, depth=2.2)
    ax_, top_ = cx + 166.0, 120.0
    shank = cap(ax_, top_ + 6, ax_ - 22, wl + 30, 4.6, 5.4)
    pat = 0.8 + 0.4 * fbm(X / 3.0, Y / 3.0, 3, seed=seed + 8)
    IRUST = mix(C('steel3'), C('rust2'), .4)
    sp.add(shank[0], shank[1], IRUST * pat[..., None], z0=ZT + 50, spec=0.5)
    ang = np.arctan2(Y - (top_ + 46), X - ax_)
    rr = np.hypot((X - ax_) / 1.0, (Y - (top_ + 46)) / 0.86)
    arms = (np.abs(rr - 44) < 5.2) & (Y < top_ + 34) & (np.abs(X - ax_) < 43)
    sp.add(arms, pillow(arms, 4.0), IRUST * pat[..., None], z0=ZT + 50, spec=0.5)
    for sgn in (-1, 1):
        fl = poly_mask([(ax_ + sgn * 30, top_ + 20), (ax_ + sgn * 50, top_ + 16), (ax_ + sgn * 44, top_ + 46), (ax_ + sgn * 36, top_ + 36)])
        sp.add(fl, pillow(fl, 3.0), IRUST * pat[..., None], z0=ZT + 51, spec=0.6)
    crown, hcw = ell(ax_, top_ + 3, 7, 6)
    sp.add(crown, hcw, IRUST * 1.1, z0=ZT + 52, spec=0.7)
    barn = (shank[0] | arms) & (fbm(X / 2.0, Y / 2.0, 2, seed=seed + 9) > 0.66)
    sp.add(barn, None, mix(C('teal5'), C('bone4'), .5), over=True)
    info['anchor'] = (ax_, top_)
    fistm, fh = ell(Wr[0] + 8, Wr[1] - 7, 10.5, 10)
    sp.add(fistm, fh, PALE, z0=ZT + 56)
    for k in range(4):
        mk, hk, _ = cap(Wr[0] + 0 + k * 1.0, Wr[1] - 17 + k * 6.0, Wr[0] + 22 + k * 0.6, Wr[1] - 19 + k * 6.0, 3.2, 2.8)
        sp.add(mk, hk, PALE * (1.0 if k % 2 else 0.9), z0=ZT + 58)
    cuffm, hcf = ell(Wr[0] + 2, Wr[1] - 3, 18, 23, 0.35, rot=0.3)
    sp.add(cuffm & ~fistm, hcf, HABIT * 0.5, z0=ZT + 54)
    # ---- the lamp arm (screen left): elbow out, the hand raised before her breast, the lamp hanging under it
    S, E, Wr = (cx - 78, 146), (cx - 116, 218), (cx - 70, 172)
    limb(sp, S, E, 27, 24, HABIT * 1.15, ZT + 2, rings=0.5, seed=seed + 11)
    hang, uh, vh, ah, hh = column(E[0] + 6, E[1] - 16, E[0] + 14, wl + 2, 34, 18, rag=12, seed=seed + 12, rag_w=7)
    drape(sp, hang, uh, vh, hh, HABIT * 0.95, ZT + 3, seed + 13, n=5, depth=3.0)
    limb(sp, E, Wr, 24, 19, HABIT * 1.2, ZT + 30, rings=0.6, seed=seed + 14)
    cuffm, hcf = ell(Wr[0] + 4, Wr[1] - 6, 17, 20, 0.35, rot=-0.5)
    sp.add(cuffm, hcf, HABIT * 0.5, z0=ZT + 60)
    hx, hy = Wr[0] + 12, Wr[1] - 16
    limb(sp, (Wr[0] + 6, Wr[1] - 8), (hx, hy), 7.5, 8.5, PALE, ZT + 62)
    for k in range(4):                                         # long fingers closed on the lamp's ring
        mk, hk, _ = cap(hx - 6 + k * 4.4, hy - 5, hx - 7 + k * 4.6, hy + 9 + (1.5 - abs(k - 1.5)) * 2, 2.5, 2.1)
        sp.add(mk, hk, PALE * (1.0 if k % 2 else 0.88), z0=ZT + 66)
        sp.tint(mk & (np.abs(Y - (hy + 2)) < 0.7), 0.6)
    lx, ly = hx + 1.0, hy + 50.0
    chain(sp, [(hx + 1, hy + 9), (lx, ly - 20)], ZT + 64)
    # the lamp: an iron cage round a cup of red glass
    capm = poly_mask([(lx - 12, ly - 15), (lx, ly - 25), (lx + 12, ly - 15)])
    sp.add(capm, pillow(capm, 2.0), IRONV, z0=ZT + 70, spec=0.8)
    glass, hg = ell(lx, ly, 15.0, 17.0)
    dl = np.hypot(X - lx, (Y - ly - 3) * 0.9)
    gc = np.where((dl < 4.5)[..., None], C('gold7'), np.where((dl < 7.5)[..., None], C('gold5'), np.where((dl < 11.5)[..., None], C('blood7'), C('blood6'))))
    sp.add(glass, None, gc, z0=ZT + 68, flat=True); sp.emis[glass] = gc[glass] * 0.9
    for xo in (-14.5, -8, 0, 8, 14.5):
        bar = glass & (np.abs(X - lx - xo * (1 - 0.010 * (Y - ly) ** 2 / 17)) < 0.9)
        sp.add(bar, None, IRONV * 0.5, top=True, flat=True); sp.emis[bar] = 0
    base = (np.abs(X - lx) < 11) & (np.abs(Y - (ly + 17.5)) < 2.2)
    sp.add(base, np.where(base, 2.0, 0), IRONV, z0=ZT + 70, spec=0.8)
    info['lamp'] = (lx, ly)
    # ---- wimple: the white linen at throat and breast
    gm_ = (np.hypot((X - cx) / 50.0, (Y - 128) / 42.0) < 1) & (Y > 106)
    sp.add(gm_, pillow(gm_, 10.0, 6.0) + folds((X - cx + 50) / 100.0, sat((Y - 106) / 64.0), 5, 1.3, seed + 15), LINEN * (0.85 + 0.3 * fbm(X / 6.0, Y / 9.0, 3, seed=seed + 16))[..., None], z0=ZT + 20)
    sp.tint(gm_ & (fbm(X / 4.0, Y / 14.0, 3, seed=seed + 17) > 0.62), 0.72)
    # ---- the veil: black cloth over the head, falling to the shoulders
    vm, uv_, vv_, av, hv = column(cx, 30, cx, 150, 34, 62, curve=0.6)
    top_e, hte = ell(cx, 62, 43, 40, 0.5)
    veil = (vm & (Y > 62)) | top_e
    veil &= ~((np.abs(X - cx) < 30 + (Y - 100) * 0.35) & (Y > 100))            # open at the front, showing the wimple
    sp.add(veil, np.where(top_e, hte, 6.0) + folds(sat((X - cx + 62) / 124.0), sat((Y - 30) / 120.0), 8, 2.4, seed + 18), HABIT * 0.95, z0=ZT + 26, spec=0.6, shin=5)
    ZH = float(sp.z[veil].max()) + 1
    # ---- the face under wet linen: brow, sockets, the ridge of a nose, a mouth; pearls at the brow
    fx, fy = cx + 1.0, 78.0
    fm = np.hypot((X - fx) / 25.5, (Y - fy) / 33.0) < 1
    taper = 1 - 0.30 * smooth(0, 30, Y - fy)
    fm &= np.abs(X - fx) < 25.5 * taper + 0.5
    g = lambda cx_, cy_, sx_, sy_: np.exp(-(((X - cx_) / sx_) ** 2 + ((Y - cy_) / sy_) ** 2))
    relief = 15.0 * np.sqrt(np.clip(1 - ((X - fx) / 27.0) ** 2 - ((Y - fy) / 35.0) ** 2, 0, 1))
    relief += -5.0 * g(fx - 10.5, fy - 5, 6.5, 5.5) - 5.0 * g(fx + 10.5, fy - 5, 6.5, 5.5)         # sockets
    relief += 3.6 * np.exp(-((X - fx) / 2.6) ** 2) * smooth(fy - 12, fy + 6, Y) * smooth(fy + 11, fy + 5, Y)   # nose
    relief += -3.4 * g(fx, fy + 17, 8.0, 3.2) + 1.6 * g(fx, fy + 24, 9, 4)                          # mouth, chin
    relief += 0.9 * np.sin((X - fx) / 2.3 + 1.2 * np.sin(Y / 9.0))                                   # the cloth's own pleats
    sp.add(fm, relief, LINEN * (0.92 + 0.16 * fbm(X / 5.0, Y / 9.0, 3, seed=seed + 19))[..., None], z0=ZH, spec=0.35, shin=6)
    sock = fm & ((np.hypot((X - fx + 10.5) / 6.2, (Y - fy + 5) / 4.6) < 1) | (np.hypot((X - fx - 10.5) / 6.2, (Y - fy + 5) / 4.6) < 1))
    sp.tint(sock, 0.52)
    sp.tint(fm & (np.hypot((X - fx) / 7.5, (Y - fy - 17) / 2.6) < 1), 0.55)
    sp.tint(fm & (np.abs(X - fx + 16 - 2 * np.sin(Y / 5.0)) < 0.7) & (Y > fy + 2), 0.7)              # a run of water
    sp.tint(fm & (np.abs(X - fx - 14 - 2 * np.sin(Y / 6.0 + 1)) < 0.7) & (Y > fy - 2), 0.7)
    band = (np.abs(Y - (fy - 26) + ((X - fx) / 16.0) ** 2) < 4.2) & (np.abs(X - fx) < 31)
    sp.add(band, np.where(band, 2.2, 0), LINEN * 1.12, z0=ZH + 14, spec=0.3)
    info['pearls'] = [(fx - 24 + k * 6.0, fy - 26 + ((-24 + k * 6.0) / 16.0) ** 2) for k in range(9)]
    for (px_, py_) in info['pearls']:
        mp_, hp_ = ell(px_, py_, 2.3, 2.3)
        sp.add(mp_, hp_ + 3.0, mix(C('bone6'), C('teal7'), .5), z0=ZH + 15, spec=1.0, shin=20)
    info['eyes'] = [(fx - 10.5, fy - 5), (fx + 10.5, fy - 5)]
    info['face'] = (fx, fy)
    return info
