"""Frame 2 — great hall: the sunken nave of the Drowned Abbey.

A 28-cell nave flooded to the pew backs; the vault broke in two places and the moon falls through in shafts; at the
far end a vesica window (the Abbey's mandorla) backlights a colossal drowned saint whose head and hands break the
water; a drowned monk with the one red lamp wades between the pews for scale.

Native 640x360, master palette restricted to teal / night / steel / stone / sick / bone + two blood steps.
Technique: rt.py ray caster (piers, arcades, pointed vault with holes, end wall with the vesica, water mirror,
sky-hole-tested moon key, ray-marched shafts, backlit fog), then 2-D painted figures and vines, pix quantizer.
Refs: 10 (god rays, colossal figure), 14 (drowned ruins, teal, one red, hanging vines, mirror), 13 (flat far value).
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pix  # noqa: E402
import rt  # noqa: E402
from pix import C, smooth  # noqa: E402

OUT = os.path.dirname(os.path.abspath(__file__))
NAME = '02-hall-sunken-nave'

STONE, PIER, VAULT, WATER, PEW, ENDW, AISLE, AISLE_CEIL = range(8)
NAVE_W = 4.0
SPRING = 9.4
APEX = 13.0
ZEND = 30.0
BAY = 3.0
Z0 = 1.5  # first pier
MOON_DIR = rt.norm(np.array([0.55, -1.0, 0.42]))
EYE = (0.0, 1.2, -2.0)
PITCH = 0.2


def thumb():
    pix.value_thumb(os.path.join(OUT, 'thumbs', '02-thumb.png'), [
        (30, [(0, 0), (640, 0), (640, 360), (0, 360)]),
        (60, [(150, 40), (490, 40), (420, 250), (220, 250)]),  # vault receding
        (210, [(300, 90), (340, 90), (350, 200), (290, 200)]),  # vesica window (lit far plane)
        (150, [(250, 0), (300, 0), (360, 250), (330, 250)]),  # shaft
        (150, [(380, 0), (420, 0), (410, 250), (390, 250)]),
        (70, [(290, 150), (350, 150), (360, 260), (280, 260)]),  # saint (backlit mid value)
        (25, [(0, 250), (640, 250), (640, 360), (0, 360)]),  # water
        (90, [(300, 260), (340, 260), (350, 360), (290, 360)]),  # reflection of the window
        (10, [(0, 0), (110, 0), (110, 360), (0, 360)]),  # near piers
        (10, [(530, 0), (640, 0), (640, 360), (530, 360)]),
    ])


HOLES = [(-1.4, 7.6, 0.45, 0.35), (0.6, 8.8, 0.5, 0.45), (-0.2, 10.4, 0.7, 0.45), (1.3, 11.6, 0.4, 0.35),
         (-1.6, 16.2, 0.6, 0.5), (0.4, 17.6, 0.8, 0.55), (-0.6, 19.6, 0.45, 0.4), (1.6, 21.0, 0.35, 0.3)]


def holes_soft(x, z):
    """0..1: how open the roof is above (x, z), with streaks (beam density)."""
    n = pix.fbm(x * 1.6, z * 1.6, 3, 7) - 0.5
    o = np.zeros(np.shape(x))
    for (hx, hz, rx, rz) in HOLES:
        d = (((x - hx) / rx) ** 2 + ((z - hz) / rz) ** 2) - (1 + n * 1.2)
        o = np.maximum(o, smooth(0.6, -0.4, d))
    streak = 0.35 + 0.65 * smooth(0.35, 0.65, pix.fbm(x * 5.0, z * 5.0, 2, 19))
    return o * streak


def holes_xz(x, z):
    """Where the vault fell in: a few jagged openings (also used for the moon's visibility)."""
    n = pix.fbm(x * 2.6, z * 2.6, 4, 7) - 0.5
    out = np.zeros(np.shape(x), bool)
    for (hx, hz, rx, rz) in HOLES:
        out |= (((x - hx) / rx) ** 2 + ((z - hz) / rz) ** 2) < 1 + n * 2.0
    return out


def pointed(zz, y, w, spring, rise):
    """Inside a pointed arch of half-width w springing at `spring` with apex at spring + rise."""
    e = (rise * rise - w * w) / (2 * w)
    R = w + e
    inside_arc = ((np.abs(zz) + e) ** 2 + np.maximum(0, y - spring) ** 2) < R * R
    return (np.abs(zz) < w) & (y >= 0) & ((y < spring) | inside_arc)


def arcade_cut(z, y):
    """Pointed arcade arches between the piers, triforium openings, clerestory lancet pairs."""
    zz = (z - Z0) % BAY - BAY / 2  # 0 at the middle of a bay
    inb = (z > Z0) & (z < ZEND - 1)
    arch = pointed(zz, y, BAY / 2 - 0.42, 4.2, 2.1)
    tri = (np.abs(((zz + BAY / 2) % 0.5) - 0.25) < 0.14) & (y > 6.8) & (y < 7.5) & (np.abs(zz) < BAY / 2 - 0.5)
    lanc = pointed(np.abs(zz) - 0.42, y - 7.85, 0.26, 1.0, 0.4)
    return inb & (arch | tri | lanc)


def vesica(x, y, cx=0.0, cy=8.6, hw=2.3, hh=4.6):
    """Mandorla: the intersection of two circles."""
    r = (hh * hh + hw * hw) / (2 * hw)
    d1 = (x - (cx + (r - hw))) ** 2 + (y - cy) ** 2
    d2 = (x - (cx - (r - hw))) ** 2 + (y - cy) ** 2
    return (d1 < r * r) & (d2 < r * r)


def end_cut(x, y):
    v = vesica(x, y)
    mull = (np.abs(np.abs(x) - 0.78) < 0.07) & (y < 10.6)
    mid = (np.abs(x) < 0.07) & (y < 9.6)
    trans = (np.abs(y - 7.2) < 0.07)
    qf = np.abs(np.hypot(x, y - 11.3) - 0.62) < 0.07
    return (v & ~mull & ~mid & ~trans & ~qf) | vesica(x, y, -3.1, 9.2, 0.42, 1.6) | vesica(x, y, 3.1, 9.2, 0.42, 1.6)


def outer_cut(z, y):
    zz = (z - Z0) % BAY - BAY / 2
    return pointed(zz, y - 1.2, 0.42, 2.0, 0.5) & (z > Z0) & (z < ZEND - 1)


def build():
    sc = rt.Scene()
    sc.plane(1, 0.0, (-6.5, -3), (6.5, ZEND + 3), WATER)
    for s in (-1, 1):
        sc.plane(0, s * NAVE_W, (0, -3), (SPRING, ZEND), STONE, cut=lambda y, z: arcade_cut(z, y))
        sc.plane(0, s * 7.5, (0, -3), (6.2, ZEND), AISLE, cut=lambda y, z: outer_cut(z, y))
        sc.plane(1, 6.2, (-7.5 if s < 0 else NAVE_W, -3), (-NAVE_W if s < 0 else 7.5, ZEND), AISLE_CEIL)
        for k in range(10):
            z = Z0 + k * BAY
            sc.cyl(s * NAVE_W, z, 0.38, 0, 6.3, PIER)
            for dz in (-0.36, 0.36):
                sc.cyl(s * NAVE_W, z + dz, 0.12, 0, 6.3, PIER)
            sc.cyl(s * (NAVE_W - 0.42), z, 0.17, 0, SPRING + 0.4, PIER)  # vaulting shaft up the wall
        rr = np.random.default_rng(4 + s)
        for k in range(16):
            z = 3.0 + k * 1.15
            if z > 22 or rr.random() < 0.25:
                continue
            x0, x1 = (-3.4, -0.8) if s < 0 else (0.8, 3.4)
            if rr.random() < 0.3:  # broken pew
                x1 = x0 + (x1 - x0) * rr.uniform(0.3, 0.7)
            sc.box((x0, -0.1, z), (x1, 0.16 + 0.05 * rr.random(), z + 0.09), PEW)
    sc.vault(NAVE_W, SPRING, APEX - SPRING, -3, ZEND, VAULT, cut=holes_xz)
    sc.plane(2, ZEND, (-NAVE_W, 0), (NAVE_W, APEX), ENDW, cut=end_cut)
    return sc


def sky_col(D):
    """What is seen through the broken roof and the windows: moonlit cloud haze, pale teal-pearl."""
    up = np.clip(D[..., 1], 0, 1)
    n = pix.fbm(D[..., 0] * 6 + 3, D[..., 2] * 3, 4, 3)
    centre = np.exp(-np.hypot(D[..., 0] * 9, (D[..., 1] - 0.28) * 5))  # the far window is the brightest thing
    v = 0.45 + 0.3 * n + 0.1 * up + 0.35 * centre
    return pix.lut(pix.ramp_lin(['teal.3', 'teal.4', 'teal.5', 'teal.6', 'teal.7', 'night.9']), v)


def albedo(G):
    M, uv, P, N = G['mat'], G['uv'], G['P'], G['N']
    u, v = uv[..., 0], uv[..., 1]
    y = P[..., 1]
    col = np.zeros(P.shape)
    # ashlar blocks
    bw, bh = 0.46, 0.23
    row = np.floor(v / bh)
    uu = u / bw + 0.5 * (row % 2)
    bid = pix.hash01(np.floor(uu).astype(np.int64), row.astype(np.int64), 3)
    fu = uu - np.floor(uu)
    fv = v / bh - row
    mortar = (np.minimum(fu, 1 - fu) * bw < 0.035) | (np.minimum(fv, 1 - fv) * bh < 0.03)
    grain = pix.fbm(u * 9, v * 9, 3, 5)
    runoff = smooth(0.62, 0.8, pix.fbm(u * 2.0, v * 0.2, 3, 13)) * smooth(0.4, 0.6, pix.fbm(u * 0.3, v * 0.3, 2, 14))
    big = pix.fbm(u * 0.35, v * 0.5, 3, 29)
    sval = 0.46 + 0.1 * (bid - 0.5) + 0.14 * (grain - 0.5) - 0.08 * mortar - 0.16 * runoff + 0.34 * (big - 0.5)
    stone_ramp = pix.ramp_lin(['steel.1', 'steel.2', 'night.4', 'steel.4', 'teal.4>steel.5:0.5'])
    stone = pix.lut(stone_ramp, sval)
    # tide: algae below the old waterline, a pale salt crust band at it, darker wet stone near the water
    tide = 1.55 + 0.12 * pix.fbm(u * 2, 0 * u, 2, 9)
    algae = smooth(tide, tide - 0.25, y) * smooth(0.45, 0.7, pix.fbm(u * 6, y * 10, 3, 17))
    stone = stone * (1 - algae[..., None]) + C('sick.2') * algae[..., None]
    crust = smooth(0.06, 0.0, np.abs(y - tide)) * smooth(0.35, 0.55, pix.fbm(u * 14, y * 30, 2, 4))
    stone = stone * (1 - crust[..., None] * 0.7) + C('teal.5') * (crust[..., None] * 0.7)
    wet = smooth(1.0, 0.0, y)
    stone = stone * (1 - 0.45 * wet)[..., None]
    col = np.where(np.isin(M, [STONE, PIER, ENDW, AISLE])[..., None], stone, col)
    # pier shafts: vertical roll mouldings
    flute = np.abs(np.sin(u * np.pi / 0.21))
    pier = stone * (0.75 + 0.35 * flute)[..., None]
    col = np.where((M == PIER)[..., None], pier, col)
    # vault: webbing courses + ribs (transverse at the piers, diagonals across each bay)
    zb = (u - Z0) / BAY
    fz = zb - np.round(zb)
    arc = v / 3.4
    diag = np.minimum(np.abs(fz - arc * 0.5 + 0.5 * np.sign(fz) * 0), 1)
    rib = (np.abs(fz) < 0.04) | (np.abs(np.abs(fz) - np.abs((arc % 1.0) - 0.5)) < 0.035)
    web = pix.lut(pix.ramp_lin(['night.2', 'steel.2', 'night.4', 'steel.4']), 0.45 + 0.3 * (pix.fbm(u * 3, v * 3, 3, 21) - 0.5) - 0.15 * (np.abs(((v / 0.3) % 1) - 0.5) < 0.06))
    ribc = C('steel.4')
    vault = np.where(rib[..., None], ribc, web)
    # broken masonry round the holes: dark ragged rims
    hx_ = P[..., 0]
    hz_ = P[..., 2]
    near_hole = np.zeros(hx_.shape)
    nn = pix.fbm(hx_ * 2.6, hz_ * 2.6, 4, 7) - 0.5
    for (hx, hz, rx, rz) in HOLES:
        d = (((hx_ - hx) / rx) ** 2 + ((hz_ - hz) / rz) ** 2) - (1 + nn * 2.0)
        near_hole = np.maximum(near_hole, smooth(1.6, 0.0, d))
    vault = vault * (1 - 0.6 * near_hole)[..., None]
    col = np.where((M == VAULT)[..., None], vault, col)
    col = np.where((M == PEW)[..., None], pix.lut(pix.ramp_lin(['rust.0', 'rust.1', 'rust.2']), 0.5 + 0.4 * (pix.fbm(u * 20, v * 2, 2, 3) - 0.5)), col)
    col = np.where((M == AISLE_CEIL)[..., None], C('night.2'), col)
    return col


def light(G, O):
    P, N, M = G['P'], G['N'], G['mat']
    amb = np.array([0.26, 0.38, 0.44])
    lit = np.broadcast_to(amb, P.shape).copy()
    # higher = closer to the broken roof: a little more sky
    lit *= (0.75 + 0.35 * np.clip(P[..., 1] / APEX, 0, 1))[..., None]
    lit += (np.clip(N[..., 1], 0, 1) * 0.18)[..., None] * np.array([0.6, 0.9, 1.0])
    vis = rt.sky_visible(P, MOON_DIR, APEX, holes_xz)
    ndl = np.clip((N * -MOON_DIR).sum(-1) * 0.8 + 0.2, 0, 1)
    lit += (vis * ndl * 2.4)[..., None] * np.array([0.85, 1.0, 1.0])
    lit += rt.point_light(G, (0, 7.0, ZEND - 0.8), np.array([0.55, 1.0, 1.0]), k=2.6, radius=9.0)
    lit += rt.point_light(G, MONK_LAMP, np.array([2.4, 0.35, 0.25]), k=1.0, radius=1.0)
    for s in (-1, 1):
        for kb in range(9):
            zc = Z0 + BAY / 2 + kb * BAY
            lit += rt.point_light(G, (s * 6.6, 2.6, zc), np.array([0.5, 0.95, 1.0]), k=1.1, radius=1.6)
    return lit


MONK = (1.5, 0.0, 13.0)
MONK_LAMP = (1.82, 0.95, 12.8)


def shade(G, O, D):
    col = albedo(G) * light(G, O)
    hitnone = G['t'] >= rt.INF / 2
    col = np.where(hitnone[..., None], sky_col(D) * 1.0, col)
    # emissive glow inside the vesica window (the far light) handled by sky_col for rays through the end wall
    return col


def fog_col(D):
    toward = np.clip((D[..., 2] - 0.85) / 0.15, 0, 1) * np.exp(-((D[..., 0] / max(1e-3, 1)) ** 2) * 30)
    up = np.clip(D[..., 1] * 2, 0, 1)
    base = pix.lut(pix.ramp_lin(['night.2', 'night.3', 'teal.3', 'teal.4']), 0.25 + 0.55 * toward + 0.2 * up)
    return base


def render(cv):
    cam = rt.Camera(cv, EYE, pitch=PITCH)
    sc = build()
    G = sc.trace(cam.O, cam.D)
    D = cam.D
    col = shade(G, cam.O, D)
    t = np.where(G['t'] < rt.INF / 2, G['t'], 60.0)
    # water: mirror with ripple, darker, broken into horizontal streaks
    wm = G['mat'] == WATER
    P = G['P']
    rip = (pix.fbm(P[..., 0] * 1.5, P[..., 2] * 9.0, 4, 31) - 0.5)
    R = D.copy()
    R[..., 1] = -R[..., 1]
    R[..., 0] += rip * 0.05
    R[..., 1] += np.abs(rip) * 0.03
    R = rt.norm(R)
    O2 = P + R * 1e-3
    G2 = sc.trace(O2, R, skip_mats=(WATER,))
    col2 = shade(G2, O2, R)
    t2 = np.where(G2['t'] < rt.INF / 2, G2['t'], 60.0)
    f2 = 1 - np.exp(-(t + t2) / 20.0)
    col2 = col2 * (1 - f2[..., None]) + fog_col(R) * f2[..., None]
    streak = smooth(0.25, 0.75, pix.fbm(P[..., 0] * 0.8, P[..., 2] * 14.0, 3, 41))
    wvis = rt.sky_visible(P, MOON_DIR, APEX, holes_xz) * (0.5 + 0.5 * streak)
    wcol = C('night.1') * 0.6 + col2 * (0.35 + 0.4 * streak)[..., None] + (wvis * 0.6)[..., None] * C('teal.5')
    col = np.where(wm[..., None], wcol, col)
    # distance fog toward a backlit haze
    f = 1 - np.exp(-t / 22.0)
    emis = (G['t'] >= rt.INF / 2)
    fk = np.where(emis, 0.25, 0.85)
    col = col * (1 - (f * fk)[..., None]) + fog_col(D) * (f * fk)[..., None]
    # the vesica glows: a bloom round the far window
    wx, wy, _ = cam.project((0, 8.6, ZEND))
    bloom = np.exp(-np.hypot((cv.X - wx) / 1.0, (cv.Y - wy) / 1.6) / 38.0)
    col += (bloom * 0.12)[..., None] * C('teal.6')
    # volumetric shafts through the broken vault
    def dens(Q):
        l = -MOON_DIR
        tt = (APEX - Q[..., 1]) / l[1]
        return holes_soft(Q[..., 0] + l[0] * tt, Q[..., 2] + l[2] * tt) * (0.45 + 0.55 * np.clip(1 - Q[..., 1] / APEX, 0, 1))
    sh = rt.march_shafts(cam.O, D, t, MOON_DIR, APEX, lambda x, z: np.ones(np.shape(x), bool), steps=64, t_end=34.0,
                         density=dens)
    col += (sh * 0.26)[..., None] * C('teal.6>teal.5:0.4')
    cv.rgb = col
    dith = np.clip(sh * 0.4, 0, 1) * 0.9 + 0.5 * (G['t'] >= rt.INF / 2) + 0.6 * f * (1 - wm)
    cv.dith = np.clip(dith, 0, 1)
    return cam, G


def saint(cv, cam):
    """Colossal drowned saint at the far end: only the veiled head and the two raised hands break the water."""
    X, Y = cv.X, cv.Y
    sx, sy, sz = cam.project((0.0, 0.0, 27.0))
    k = cam.f / sz  # px per world unit at the saint's depth

    def W(x, y):
        return (sx + x * k, sy - y * k)

    above = smooth(sy + 0.5, sy - 0.5, Y)
    # head, tilted a little, veiled; chin under water
    hx, hy = W(0.25, 1.1)
    head = cv.ellipse(hx, hy, 1.7 * k, 2.3 * k) * above
    veil = np.clip(cv.poly([W(-2.3, 0.0), W(-2.15, 2.3), W(-1.55, 3.9), W(-0.25, 4.6), W(1.2, 4.3), W(2.25, 3.0), W(2.7, 1.2),
                            W(2.75, 0.0)]) * above, 0, 1)
    face = cv.ellipse(hx + 0.15 * k, hy + 0.05 * k, 1.15 * k, 1.6 * k) * above
    hands = []
    for (s, lift, tilt) in ((-1, 6.4, -0.12), (1, 5.4, 0.1)):
        bx = s * 3.3
        fore = cv.poly([W(bx - 0.55, 0), W(bx - 0.5 + tilt * 3, lift - 2.2), W(bx + 0.5 + tilt * 3, lift - 2.2), W(bx + 0.6, 0)])
        px_ = bx + tilt * 3
        palm = cv.poly([W(px_ - 0.62, lift - 2.4), W(px_ - 0.7, lift - 0.9), W(px_ - 0.55, lift - 0.2), W(px_ + 0.55, lift - 0.15),
                        W(px_ + 0.7, lift - 0.9), W(px_ + 0.6, lift - 2.4)])
        fingers = sum(cv.poly([W(px_ - 0.55 + j * 0.37, lift - 0.4), W(px_ - 0.5 + j * 0.37, lift + 0.75 - abs(j - 1.5) * 0.25),
                               W(px_ - 0.3 + j * 0.37, lift + 0.85 - abs(j - 1.5) * 0.25), W(px_ - 0.24 + j * 0.37, lift - 0.4)])
                      for j in range(4))
        th = -s
        thumb = cv.poly([W(px_ + th * 0.55, lift - 2.0), W(px_ + th * 1.05, lift - 1.2), W(px_ + th * 1.1, lift - 0.7),
                         W(px_ + th * 0.85, lift - 0.65), W(px_ + th * 0.6, lift - 1.2)])
        hands.append(np.clip(fore + palm + fingers + thumb, 0, 1) * above)
    hands = np.clip(hands[0] + hands[1], 0, 1)
    stain = smooth(0.5, 0.7, pix.fbm(X / 2.5, Y / 10.0, 3, 77))
    parts = []
    for m, rad, base_v in ((veil, 9.0, 0.3), (hands, 4.0, 0.36)):
        h, n = pix.volume(m, cv.s, radius=rad)
        lam = pix.lambert(n, (-0.6, -0.5, 0.6))
        v = base_v + 0.4 * lam
        col = pix.lut(pix.ramp_lin(['night.2', 'steel.2', 'teal.2', 'teal.3', 'steel.5', 'teal.5']), v)
        col = col * (1 - 0.3 * stain[..., None]) + C('teal.2') * (0.3 * stain[..., None])
        # folds of the veil: vertical grooves
        if m is veil:
            fold = np.abs(np.sin((X - hx) / (0.33 * k) + 2 * pix.fbm(X / 6, Y / 12, 2, 4))) < 0.25
            col = col * (1 - 0.3 * fold[..., None])
        cv.put(m, col)
        rimm = np.clip(pix.edge_toward(m, 0.0, -1.0, cv.s, 1.0) + pix.edge_toward(m, 0.8, -0.6, cv.s, 1.0) * 0.6, 0, 1) * m
        cv.put(rimm * 0.85, C('teal.6'))
        parts.append(m)
    # the face: eyes closed, water to the lips, an algae tear
    h, n = pix.volume(face, cv.s, radius=5.0)
    lam = pix.lambert(n, (-0.6, -0.4, 0.7))
    cv.put(face, pix.lut(pix.ramp_lin(['steel.2', 'teal.3', 'steel.4', 'teal.5', 'steel.6']), 0.2 + 0.6 * lam))
    fx, fy = hx + 0.15 * k, hy + 0.05 * k
    for dx in (-0.48, 0.48):
        cv.put(cv.ellipse(fx + dx * k, fy - 0.2 * k, 0.3 * k, 0.8) * above, C('night.2'))
        cv.put(cv.ellipse(fx + dx * k, fy - 0.55 * k, 0.32 * k, 0.6) * above, C('steel.5'))
    cv.put(cv.ellipse(fx, fy + 0.45 * k, 0.13 * k, 0.55 * k) * above, C('steel.3'))
    cv.put(cv.lines([[(fx - 0.48 * k, fy), (fx - 0.55 * k, fy + 0.6 * k), (fx - 0.5 * k, fy + 1.3 * k)]], 0.9) * above, C('sick.3'))
    # reflection in the black water: mirrored, darker, broken by ripples
    allm = np.clip(veil + hands + face, 0, 1)
    my = (2 * sy - Y)
    rip = (pix.fbm(X / 30.0, Y / 1.2, 3, 5) - 0.5) * 6
    refl = pix.shifted(allm, 0, 0, cv.s)
    from scipy import ndimage as ndi
    coords = np.stack([np.clip(my * cv.s - 0.5, 0, cv.ph - 1), np.clip((X + rip) * cv.s - 0.5, 0, cv.pw - 1)])
    refl = ndi.map_coordinates(allm, coords, order=0) * (Y > sy + 0.5) * smooth(sy + 60, sy + 5, Y)
    refl *= smooth(0.3, 0.5, pix.fbm(X / 40.0, Y / 1.5, 2, 8))
    cv.put(refl * 0.8, C('night.2>teal.2:0.5'))
    # foam where it breaks the surface
    foam = (np.abs(Y - sy) < 1.0) * (pix.fbm(X / 2.0, Y, 2, 9) > 0.45) * smooth(0.3, 0.6, pix.shifted(allm, 0, -1.5, cv.s) + pix.shifted(allm, 2, -1, cv.s) + pix.shifted(allm, -2, -1, cv.s))
    cv.put(foam, C('teal.5'))
    return W


def monk(cv, cam):
    X, Y = cv.X, cv.Y
    sx, sy, sz = cam.project(MONK)
    k = cam.f / sz
    def W(x, y):
        return (sx + x * k, sy - y * k)
    body = cv.poly([W(-0.26, -0.05), W(-0.28, 0.35), W(-0.22, 0.62), W(-0.12, 0.8), W(0.0, 0.86), W(0.13, 0.8), W(0.22, 0.6),
                    W(0.27, 0.33), W(0.26, -0.05)])
    hood = cv.poly([W(-0.13, 0.62), W(-0.12, 0.84), W(0.02, 0.95), W(0.14, 0.84), W(0.13, 0.62)])
    arm = cv.lines([[W(0.18, 0.55), W(0.32, 0.5), W(0.38, 0.58)]], 0.09 * k + 0.6)
    m = np.clip(body + hood + arm, 0, 1) * (Y < sy)
    cv.put(m, C('night.1'))
    cv.put(pix.edge_toward(m, 1, -0.2, cv.s, 1.0) * 0.9, C('blood.4'))
    cv.put(pix.edge_toward(m, -1, -0.5, cv.s, 1.0) * 0.6, C('teal.3'))
    lx, ly, lz = cam.project(MONK_LAMP)
    cv.glow(lx, ly, 6, 'blood.6', k=0.5, power=1.6, dither=0.6)
    cv.glow(lx, ly, 2.5, 'blood.7', k=1.0, power=1.2, dither=0.0)
    # its reflection in the water below
    cv.glow(lx, sy + (sy - ly) * 0.9, 6, 'blood.4', k=0.35, power=1.6, dither=0.9, squash=2.5)
    return (lx, ly)


def vines(cv):
    """Hanging vines from the near broken vault (top corners), ref-14's top repoussoir."""
    X, Y = cv.X, cv.Y
    r = np.random.default_rng(3)
    segs, leaves = [], []
    for _ in range(26):
        side = r.choice([-1, 1])
        x0 = (r.uniform(0, 150) if side < 0 else r.uniform(490, 640))
        y0 = -2
        L = r.uniform(40, 220) * (1 - abs(x0 - 320) / 420)
        x = x0
        pts = [(x, y0)]
        for j in range(int(L / 6)):
            x += np.sin(j * 0.7 + x0) * 0.6 + r.normal(0, 0.25)
            pts.append((x, y0 + (j + 1) * 6))
            if r.random() < 0.55:
                leaves.append((x + r.choice([-1.5, 1.5]), y0 + (j + 1) * 6 + r.uniform(-2, 2)))
        segs.append(pts)
    m = cv.lines(segs, 1.0)
    cv.put(m, C('night.1'))
    lm = np.zeros_like(X)
    for (lx, ly) in leaves:
        lm = np.maximum(lm, cv.ellipse(lx, ly, 1.8, 1.2))
    cv.put(lm, C('sick.1'))
    cv.put(pix.edge_toward(lm, 0.3, -1, cv.s, 0.6) * lm, C('sick.3'))


def floaters(cv, cam):
    """Floating weed and debris near the camera: horizontal clusters (ref-14)."""
    X, Y = cv.X, cv.Y
    hz = cam.project((0, 0, 400))[1]
    near = smooth(hz + 30, 360, Y)
    n = pix.fbm(X / 16.0, Y / 2.0, 4, 61)
    m = smooth(0.66, 0.68, n) * near
    cv.put(m, pix.lut(pix.ramp_lin(['sick.1', 'sick.2', 'sick.3']), pix.fbm(X / 3, Y / 1.5, 2, 5)))
    cv.put(pix.edge_toward(m, 0, -1, cv.s, 1.0) * m, C('sick.4'))


def details(g, cam, lamp):
    lx, ly = int(round(lamp[0])), int(round(lamp[1]))
    g.px(lx, ly, 'blood.7'); g.px(lx, ly - 1, 'bone.6'); g.px(lx, ly + 1, 'blood.5')
    g.px(lx - 1, ly, 'blood.5'); g.px(lx + 1, ly, 'blood.5'); g.px(lx, ly - 2, 'night.1')


def main():
    thumb()
    cv = pix.Canvas()
    cam, G = render(cv)
    saint(cv, cam)
    lamp = monk(cv, cam)
    floaters(cv, cam)
    vines(cv)
    allowed = pix.subpalette('teal', 'night', 'steel', 'stone', 'sick', 'bone', 'blood.4', 'blood.5', 'blood.6', 'blood.7',
                             'rust.0', 'rust.1', 'rust.2')
    ind, d = pix.finish(cv, allowed=allowed)
    g = pix.Grid(ind)
    details(g, cam, lamp)
    pix.save(g.ind, NAME)


if __name__ == '__main__':
    main()
