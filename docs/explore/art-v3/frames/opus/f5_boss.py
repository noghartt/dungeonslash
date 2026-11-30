"""Frame 5 — boss reveal: the Tidebound Abbess rises in the flooded chapter of the Drowned Abbey.

She fills the frame: a drowned abbess in a black wet habit, her wimple and a bell-hung vesica veil (the Abbey's
mandorla) cut against a tall window of cold light; her raised hand holds the red lamp that lights her face from
the side; her other forearm is wound in the anchor chain whose fluke breaks the water; tentacles of the high tide
curl out of the hem; the Pearl of the Tide glows on her breast. Columns recede into teal fog; the water mirrors
the lamp and the window.

Native 640x360, master palette restricted to teal / night / steel / stone / bone / blood / gold. Technique: pure
2-D layered painting (no ray caster): fog planes and column silhouettes in 4 depth layers (ref 14), a backlit
window, a water mirror built by flipping the painted layers with ripple offsets, the figure built from figs.py
volumes lit by two lights (red lamp key, teal rim) and placed details. Refs: 11 (the enemy lit by its own light,
filling the frame), 14 (drowned ruins, layered fog, one red), 08 (a dark figure read against a light fog).
"""
import os
import sys

import numpy as np
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import figs  # noqa: E402
import pix  # noqa: E402
from pix import C, smooth  # noqa: E402

OUT = os.path.dirname(os.path.abspath(__file__))
NAME = '05-boss-tidebound-abbess'
WL = 292  # waterline (screen y)
WIN = (360, 150)  # window centre (behind her head)


def thumb():
    pix.value_thumb(os.path.join(OUT, 'thumbs', '05-thumb.png'), [
        (40, [(0, 0), (640, 0), (640, 292), (0, 292)]),
        (170, [(320, 20), (430, 20), (430, 250), (320, 250)]),  # window (backlight)
        (110, [(250, 0), (500, 0), (500, 292), (250, 292)]),  # lit fog round it
        (25, [(300, 30), (450, 30), (470, 120), (440, 292), (300, 292), (280, 120)]),  # the abbess (dark mass)
        (90, [(345, 90), (395, 90), (395, 150), (345, 150)]),  # face and wimple (lit red)
        (200, [(200, 150), (230, 150), (230, 185), (200, 185)]),  # the red lamp
        (15, [(0, 292), (640, 292), (640, 360), (0, 360)]),  # water
        (120, [(205, 300), (225, 300), (225, 360), (205, 360)]),  # lamp reflection
        (8, [(0, 0), (70, 0), (70, 360), (0, 360)]),  # near columns
        (8, [(590, 0), (640, 0), (640, 360), (590, 360)]),
    ])


def background(cv):
    X, Y = cv.X, cv.Y
    wx, wy = WIN
    d = np.hypot((X - wx) / 1.0, (Y - wy) / 1.7)
    # lit fog: brightest round the window, teal to deep night at the edges
    g = np.clip(1.1 * np.exp(-d / 150.0) + 0.15 * smooth(WL, 120, Y) * 0, 0, 1)
    col = pix.lut(pix.ramp_lin(['night.2', 'night.3', 'teal.1', 'teal.2', 'teal.3', 'teal.4']), g)
    cv.put(np.ones_like(X), col, dither=1.0)
    # the window: one great pointed opening behind her, tracery of two lancets and a vesica, glass pale
    hw = 104
    spring = 110
    e = ((spring - 6) ** 2 - hw * hw) / (2 * hw)
    R = hw + e
    arch = (((np.abs(X - wx) + e) ** 2 + np.minimum(0, Y - spring) ** 2) < R * R)
    win = (np.abs(X - wx) < hw) & (Y < 276) & ((Y >= spring) | arch)
    mull = (np.abs(X - wx) < 1.8) | (np.abs(np.abs(X - wx) - 52) < 1.4) & (Y > 130) | (np.abs(Y - 200) < 1.3) | (np.abs(Y - 252) < 1.3)
    ves = np.abs(np.hypot(X - wx, (Y - 76) * 0.7) - 34) < 1.5
    glass = pix.lut(pix.ramp_lin(['teal.2', 'teal.3', 'teal.4', 'teal.5', 'teal.6']), 0.3 + 0.6 * np.exp(-d / 80) + 0.15 * (pix.fbm(X / 5, Y / 7, 2, 3) - 0.5))
    quarry = (np.abs(((X + Y) / 9.0) % 1.0 - 0.5) < 0.07) | (np.abs(((X - Y) / 9.0) % 1.0 - 0.5) < 0.07)
    glass = glass * (1 - 0.35 * quarry[..., None])
    cv.put(win * (1 - (mull | ves) * 0.9), glass, dither=0.5)
    cv.put(win * (mull | ves) * 0.9, C('teal.2'))
    cv.glow(wx, wy, 120, 'teal.4', k=0.18, power=1.8, dither=1.0)
    # four depth layers of columns and broken arches, each a flat fog value (darker = nearer)
    rng = np.random.default_rng(5)
    layers = [(0.35, 'teal.3', 7, 0.6, 110), (0.55, 'teal.2', 12, 0.45, 110), (0.8, 'night.3', 20, 0.3, 110), (1.0, 'night.1', 40, 0.15, 0)]
    for (dep, colr, w, haze, gap) in layers:
        m = np.zeros_like(X)
        xs = np.arange(-40, 700, 70 + 120 * dep) + rng.uniform(-20, 20)
        for x0 in xs:
            if abs(x0 - wx) < gap:
                continue
            m = np.maximum(m, cv.rect(x0 - w / 2, 0, x0 + w / 2, WL + 2))
            # capitals and the springing of arches
            m = np.maximum(m, cv.rect(x0 - w * 0.8, 110 - 40 * dep, x0 + w * 0.8, 116 - 40 * dep))
        # arches between columns (only on the outer layers)
        if dep >= 0.55:
            for x0 in xs:
                x1 = x0 + 70 + 120 * dep
                if abs((x0 + x1) / 2 - wx) < gap:
                    continue
                cxm = (x0 + x1) / 2
                hw = (x1 - x0) / 2
                yy = 110 - 40 * dep
                arch = (np.abs(np.hypot(X - cxm, (Y - yy) * 1.2) - hw) < w * 0.5) * (Y < yy)
                m = np.maximum(m, arch * 1.0)
        # ragged broken tops and vines hanging from the arches
        tex = 0.06 * (pix.fbm(X / 3.0, Y / 8.0, 3, int(dep * 10)) - 0.5)
        lit = pix.edge_toward(m, -0.6, -0.3, cv.s, 1.0) * (1 - dep) * 0.8
        cv.put(m, C(colr) * (1 + tex)[..., None])
        cv.put(lit * m, C('teal.4'))
        cv.fog(m * 0 + smooth(WL, WL - 80, Y) * haze * 0.4 * m, C('teal.3'), dither=0.5)
    # hanging chains and vines from above (near layer)
    segs = []
    for x0 in (96, 140, 520, 560, 600):
        L = rng.uniform(60, 160)
        segs.append([(x0, -2), (x0 + rng.normal(0, 2), L)])
    cv.put(cv.lines(segs, 1.0), C('night.0'))


def water(cv, painted):
    """Mirror of everything above the waterline, darker, broken by horizontal ripples; plus lit streaks."""
    X, Y = cv.X, cv.Y
    below = Y > WL
    rip = (pix.fbm(X / 40.0, Y / 1.6, 3, 5) - 0.5) * 10 * smooth(WL, 360, Y)
    my = 2 * WL - Y
    coords = np.stack([np.clip(my * cv.s - 0.5, 0, cv.ph - 1), np.clip((X + rip) * cv.s - 0.5, 0, cv.pw - 1)])
    refl = np.stack([ndimage.map_coordinates(painted[..., k], coords, order=0) for k in range(3)], -1)
    streak = smooth(0.3, 0.7, pix.fbm(X / 26.0, Y / 1.3, 3, 9))
    k = (0.3 + 0.45 * streak) * smooth(360, WL, Y) ** 0.5
    col = C('night.0') * 0.8 + refl * k[..., None]
    cv.put(below * 1.0, col, dither=0.0)
    # the waterline foam and floating debris (horizontal strokes, ref 14)
    foam = (np.abs(Y - WL - 1) < 1.0) * (pix.fbm(X / 3.0, Y, 2, 4) > 0.5)
    cv.put(foam * 1.0, C('teal.4'))
    deb = smooth(0.7, 0.72, pix.fbm(X / 18.0, Y / 1.2, 3, 61)) * below * smooth(WL + 8, 360, Y)
    cv.put(deb, C('night.2'))
    cv.put(pix.edge_toward(deb, 0, -1, cv.s, 1.0) * deb, C('teal.3'))


LAMP = (262.0, 98.0)
HABIT = ['night.0', 'night.1', 'night.2', 'teal.1', 'teal.2', 'teal.3', 'steel.4']
LINEN = ['night.1', 'steel.2', 'steel.3', 'bone.2', 'bone.3', 'bone.4', 'bone.5']
DEAD = ['night.1', 'steel.2', 'steel.4', 'bone.3', 'bone.4', 'bone.5', 'flesh.4']
IRON = ['night.0', 'steel.0', 'steel.1', 'steel.2', 'steel.3', 'steel.5']
BRONZE = ['night.0', 'teal.1', 'teal.2', 'gold.1', 'gold.2', 'teal.4']


def abbess(cv):
    X, Y = cv.X, cv.Y
    lx, ly = LAMP
    f = figs.Fig(cv, 352, WL + 4, 286, key=(-0.85, 0.05, 0.5), key_k=0.5, rim=(0.3, -1.0), rimcol='teal.6', amb=0.06)

    def red_light(m):
        """Extra red key from the lamp, falling off with distance."""
        dl = np.hypot(X - lx, Y - ly)
        return np.clip(1.0 - dl / 300.0, 0, 1) ** 1.4

    # tentacles of the high tide curling out of the water round the hem (behind her)
    for (bx, h, curl, side) in [(-0.38, 0.22, 1.0, -1), (0.36, 0.3, -1.0, 1), (-0.22, 0.12, -1.0, -1), (0.5, 0.16, 1.0, 1)]:
        pts = []
        for k in range(14):
            a = k / 13
            pts.append((bx + side * 0.04 * np.sin(a * 3) + curl * 0.06 * a ** 2, a * h))
        for k in range(len(pts) - 1):
            r0 = 0.03 * (1 - k / 14) + 0.006
            m, n = f.cap(pts[k], pts[k + 1], r0, r0 * 0.9)
            f.shade(m, HABIT, n=n, rim_k=0.7)
        tip = pts[-1]
        m, n = f.cap(tip, (tip[0] + curl * 0.04, tip[1] - 0.03), 0.008, 0.004)
        f.shade(m, HABIT, n=n)
    # the habit: wide, wet, falling into the water
    f.rim = (0.0, -1.0)
    habit = f.poly([(-0.36, 0.0), (-0.3, 0.2), (-0.26, 0.4), (-0.25, 0.55), (-0.2, 0.64), (-0.1, 0.68), (0.1, 0.68), (0.2, 0.64),
                    (0.26, 0.55), (0.28, 0.4), (0.32, 0.2), (0.4, 0.0)])
    folds = f.folds(0.05, 0.07, 17, 0.2) * smooth(f.P(0, 0.55)[1], f.P(0, 0.25)[1], Y)
    sheen = 0.12 * smooth(0.6, 0.75, pix.fbm(X / 3.0, Y / 14.0, 3, 23))  # wet highlights in streaks
    v = f.shade(habit, HABIT, radius=0.2, extra=folds + sheen + 0.45 * red_light(habit) * (X < f.fx), steps=7)
    f.flat(pix.edge_toward(habit, 1.0, -0.2, cv.s, 1.0) * habit * (Y < f.P(0, 0.15)[1]), 'teal.5', 0.9)
    f.flat(pix.edge_toward(habit, -1.0, -0.2, cv.s, 1.0) * habit * (Y < f.P(0, 0.15)[1]), 'blood.4', 0.8)
    # the lamp's red on the folds that face it, the wet sheen on the others
    _, nh = pix.volume(habit, cv.s, radius=0.2 * f.h)
    face_lamp = pix.lambert(nh, (-0.9, -0.2, 0.4)) * red_light(habit)
    ridge = smooth(0.04, 0.14, folds)
    f.flat(habit * ridge * smooth(0.12, 0.22, face_lamp), 'blood.1', 0.9)
    f.flat(habit * ridge * smooth(0.25, 0.35, face_lamp), 'blood.2', 0.9)
    f.flat(habit * smooth(0.16, 0.2, folds) * smooth(0.38, 0.45, face_lamp), 'blood.4', 0.9)
    wet = habit * smooth(0.12, 0.2, folds) * smooth(0.55, 0.7, pix.fbm(X / 2.0, Y / 12.0, 3, 29)) * (X > f.fx - 20)
    f.flat(wet, 'teal.3', 0.9)
    # the scapular: a long pale band down the front, stained by the tide
    scap = f.poly([(-0.05, 0.0), (-0.05, 0.62), (0.05, 0.62), (0.055, 0.0)]) * habit
    f.shade(scap, ['night.1', 'night.2', 'steel.2', 'steel.3', 'bone.2', 'bone.3'], radius=0.03, extra=f.folds(0.0, 0.05, 3, 0.1) + 0.4 * red_light(scap) - 0.2, steps=6)
    tide = smooth(0.5, 0.65, pix.fbm(X / 4, Y / 3, 3, 8)) * scap * smooth(f.P(0, 0.35)[1], f.P(0, 0.1)[1], Y)
    f.flat(tide, 'teal.2', 0.8)
    # the chatelaine of bells at the belt
    belt = f.poly([(-0.25, 0.43), (0.27, 0.43), (0.27, 0.42), (-0.25, 0.42)]) * habit
    f.flat(belt, 'night.1', 0.8)
    bells = []
    for (bx, by, s) in [(-0.16, 0.37, 0.028), (-0.09, 0.33, 0.034), (0.14, 0.35, 0.03)]:
        f.flat(cv.lines([[f.P(bx, 0.42), f.P(bx, by + s)]], 0.8), 'night.0')
        b = f.poly([(bx - s * 0.5, by + s), (bx - s * 0.6, by + s * 0.2), (bx - s, by - s * 0.2), (bx + s, by - s * 0.2),
                    (bx + s * 0.6, by + s * 0.2), (bx + s * 0.5, by + s)])
        f.shade(b, BRONZE, radius=0.012, extra=0.3 * red_light(b), rim_k=0.9)
        bells.append(f.P(bx, by - s * 0.6))
    # the Pearl reliquary on her breast: a vesica of silver with a pale pearl
    rel = f.poly([(0.0, 0.47), (0.03, 0.52), (0.0, 0.57), (-0.03, 0.52)])
    f.shade(rel, IRON, radius=0.01)
    pearl = f.blob((0.0, 0.52), 0.013, 0.016)
    f.shade(pearl[0], ['teal.4', 'teal.5', 'teal.6', 'teal.7', 'night.9'], n=pearl[1], rim=False, key_k=0.6, extra=0.35)
    # left arm (screen right): down, forearm wound with the anchor chain into the water
    m, n = f.cap((0.22, 0.62), (0.3, 0.44), 0.06, 0.055)
    f.shade(m, HABIT, n=n, extra=folds * 0.3)
    m, n = f.cap((0.3, 0.44), (0.33, 0.3), 0.055, 0.05)
    f.shade(m, HABIT, n=n)
    hand = f.blob((0.335, 0.27), 0.035, 0.04)
    f.shade(hand[0], DEAD, n=hand[1])
    links = []
    for k in range(9):
        a = k / 8
        cx, cy = 0.31 + 0.02 * np.sin(k * 1.7), 0.44 - a * 0.18
        links.append((cx, cy))
    for k in range(18):
        a = k / 17
        links.append((0.335 + 0.02 * a + 0.015 * np.sin(k), 0.26 - a * 0.26))
    for k, (cx, cy) in enumerate(links):
        x, y = f.P(cx, cy)
        ring = np.clip(cv.ellipse(x, y, 4.2 if k % 2 else 2.4, 2.8 if k % 2 else 4.2) - cv.ellipse(x, y, 2.2 if k % 2 else 0.9, 1.1 if k % 2 else 2.2), 0, 1)
        f.shade(ring, IRON, radius=0.004, rim_k=0.6)
    # the anchor fluke breaking the water at the right
    fl = f.poly([(0.38, 0.0), (0.42, 0.07), (0.47, 0.1), (0.5, 0.08), (0.46, 0.05), (0.44, 0.0)])
    f.shade(fl, IRON, radius=0.02, rim_k=0.8)
    m, n = f.cap((0.4, 0.0), (0.37, 0.05), 0.012, 0.012)
    f.shade(m, IRON, n=n)
    # right arm (screen left) raised, the lamp held up beside her face: a wide dripping sleeve hangs from it
    m, n = f.cap((-0.19, 0.63), (-0.3, 0.6), 0.065, 0.058)
    f.shade(m, HABIT, n=n, extra=0.5 * red_light(m))
    m, n = f.cap((-0.3, 0.6), (-0.3, 0.74), 0.055, 0.045)
    f.shade(m, HABIT, n=n, extra=0.6 * red_light(m))
    sleeve = f.poly([(-0.25, 0.74), (-0.35, 0.76), (-0.4, 0.66), (-0.41, 0.52), (-0.38, 0.42), (-0.34, 0.47), (-0.33, 0.56), (-0.27, 0.6)])
    f.shade(sleeve, HABIT, radius=0.04, extra=f.folds(0.1, 0.035, 31, 0.18) + 0.6 * red_light(sleeve))
    drip = (pix.fbm(X / 1.5, Y / 30.0, 2, 3) > 0.62) * (Y > f.P(0, 0.42)[1]) * (Y < f.P(0, 0.3)[1]) * (np.abs(X - f.P(-0.385, 0)[0]) < 7)
    f.flat(drip, 'teal.3')
    hand = f.blob((-0.302, 0.77), 0.026, 0.024, 0.2)
    f.shade(hand[0], DEAD, n=hand[1], lights=[((-0.3, 0.9, 0.5), 0.9)], extra=0.1)
    for j in range(4):  # fingers curled round the lamp's ring
        m, n = f.cap((-0.322 + j * 0.012, 0.775), (-0.318 + j * 0.012, 0.745), 0.0075, 0.006)
        f.shade(m, DEAD, n=n, lights=[((-0.3, 0.9, 0.5), 0.9)], rim=False, extra=0.15)
        f.flat(pix.edge_toward(m, 0.3, 1, cv.s, 0.7) * m, 'blood.3')
    # the wimple and face, red-lit from the lamp side; then the bell-hung vesica veil behind the head
    veil = f.poly([(0.0, 1.03), (0.11, 0.96), (0.17, 0.85), (0.18, 0.74), (0.14, 0.64), (0.0, 0.6), (-0.14, 0.64), (-0.18, 0.74),
                   (-0.17, 0.85), (-0.11, 0.96)])
    veil_hole = f.poly([(0.0, 0.97), (0.085, 0.92), (0.13, 0.83), (0.135, 0.74), (0.1, 0.66), (0.0, 0.64), (-0.1, 0.66),
                        (-0.135, 0.74), (-0.13, 0.83), (-0.085, 0.92)])
    lace = (np.abs(((X + Y) / 4.0) % 1.0 - 0.5) < 0.12) | (np.abs(((X - Y) / 4.0) % 1.0 - 0.5) < 0.12)
    vm = np.clip(veil - veil_hole * (1 - lace) * 0.0, 0, 1)
    f.shade(vm, HABIT, radius=0.03, extra=0.3 * red_light(vm) - 0.05)
    mesh = ((np.abs(((X + Y) / 5.0) % 1.0 - 0.5) < 0.1) | (np.abs(((X - Y) / 5.0) % 1.0 - 0.5) < 0.1)) * vm * (1 - veil_hole)
    f.flat(mesh, 'teal.2', 0.8)
    f.flat(veil_hole * lace * 0.0, 'night.0')
    # the frame of the vesica: a wire of bronze with bells
    rim_pts = [(0.0, 1.03), (0.11, 0.96), (0.17, 0.85), (0.18, 0.74), (0.14, 0.64)]
    for side in (-1, 1):
        f.flat(cv.lines([[f.P(side * x, y) for (x, y) in rim_pts]], 1.4), 'gold.2')
        for (x, y) in rim_pts[1:4]:
            bx, by = side * (x + 0.012), y - 0.035
            s = 0.016
            b = f.poly([(bx - s * 0.5, by + s), (bx - s, by - s * 0.3), (bx + s, by - s * 0.3), (bx + s * 0.5, by + s)])
            f.shade(b, BRONZE, radius=0.006, extra=0.25 * red_light(b), rim_k=0.9)
            bells.append(f.P(bx, by - s * 0.5))
    # the wimple: an oval of wet linen round the face, in shadow, red on the lamp side, teal on the window side
    wimple, nwm = f.blob((0.0, 0.752), 0.088, 0.112)
    lampside = smooth(f.P(0.06, 0)[0], f.P(-0.09, 0)[0], X)
    f.shade(wimple, ['night.1', 'steel.1', 'steel.2', 'steel.3', 'bone.2', 'bone.3'], n=nwm, rim=False,
            lights=[((-0.9, 0.1, 0.45), 0.55)], extra=-0.12)
    f.flat(wimple * lampside * smooth(0.3, 0.9, pix.lambert(nwm, (-0.9, 0.1, 0.4))), 'blood.4', 0.75)
    f.flat(pix.edge_toward(wimple, 1, -0.3, cv.s, 1.0) * wimple, 'teal.5')
    face, nfc = f.blob((0.004, 0.748), 0.056, 0.074)
    f.shade(face, ['night.1', 'steel.2', 'steel.4', 'bone.3', 'bone.4', 'bone.5'], n=nfc, rim=False,
            lights=[((-0.9, 0.2, 0.5), 0.75)], extra=0.05)
    f.flat(face * lampside * smooth(0.45, 0.95, pix.lambert(nfc, (-0.9, 0.2, 0.5))), 'flesh.3', 0.6)
    f.flat(face * (1 - lampside) * smooth(0.6, 0.2, pix.lambert(nfc, (-0.9, 0.2, 0.5))), 'teal.2', 0.6)
    band = f.blob((0.004, 0.808), 0.06, 0.018)[0] * face
    f.flat(band, 'bone.3', 0.9)
    f.flat(pix.edge_toward(band, 0, 1, cv.s, 1.0) * band, 'steel.2')
    eyes = []
    for ex in (-0.022, 0.026):
        x, y = f.P(ex, 0.764)
        f.flat(cv.ellipse(x, y, 4.2, 2.2), 'steel.2')  # sunken lids
        f.flat(cv.lines([[(x - 3.5, y), (x, y + 1.4), (x + 3.5, y)]], 1.0), 'night.1')
        eyes.append((x, y))
        f.flat(cv.lines([[(x + 0.5, y + 2), (x + 1.0, y + 18)]], 0.8) * face, 'teal.4')
    x, y = f.P(0.006, 0.742)
    f.flat(cv.lines([[(x, y - 4), (x - 1.5, y + 2), (x + 1.5, y + 2.5)]], 0.9), 'steel.2')  # nose shadow
    x, y = f.P(0.004, 0.71)
    f.flat(cv.lines([[(x - 4.5, y), (x, y + 1.0), (x + 4.5, y)]], 1.0), 'night.1')
    return f, bells, eyes


def abbess_v2(cv):
    """Second pass: a shell crown, a readable drowned face, shoulders and arms with a silhouette, folds that catch
    her red lamp on the near side and the window's teal on the far side, a 1 px rim all round."""
    X, Y = cv.X, cv.Y
    lx, ly = LAMP
    f = figs.Fig(cv, 352, WL + 4, 286, key=(0.45, -0.55, 0.2), key_k=0.35, rim=(0.3, -1.0), rimcol='teal.6', amb=0.1)
    P = f.P
    dl = np.hypot(X - lx, Y - ly) + 1e-6
    redk = np.clip(1 - dl / 330.0, 0, 1) ** 1.2
    tl = np.stack([(lx - X) / dl * 0.85, (ly - Y) / dl * 0.85, np.full(X.shape, 0.55)], -1)
    tl /= np.linalg.norm(tl, axis=-1, keepdims=True)
    back = np.array([0.5, -0.6, 0.25])
    back /= np.linalg.norm(back)
    parts_all = np.zeros_like(X)

    def paint(m, n, ramp, base=0.0, extra=None, red=1.0, steps=6, rim=True):
        nonlocal parts_all
        e = 0.0 if extra is None else extra
        v = 0.1 + 0.32 * np.clip((n * back).sum(-1), 0, 1) + base + e
        cv.put(m, pix.lut(pix.ramp_lin(ramp), np.round(np.clip(v, 0, 1) * steps) / steps))
        ridge = 0 if extra is None else np.maximum(extra, 0)
        r = (np.clip((n * tl).sum(-1), 0, 1) * 0.7 + ridge * 0.5) * redk * red
        cv.put(m * smooth(0.3, 0.34, r), C('blood.1'))
        cv.put(m * smooth(0.42, 0.46, r), C('blood.2'))
        cv.put(m * smooth(0.54, 0.58, r), C('blood.3'))
        cv.put(m * smooth(0.68, 0.72, r), C('blood.5'))
        # the far side catches the window's cold light on the folds turned to it
        tb = (np.clip((n * back).sum(-1), 0, 1) * 0.8 + ridge * 0.6) * (1 - smooth(0.25, 0.55, redk))
        cv.put(m * smooth(0.5, 0.55, tb), C('teal.2'))
        cv.put(m * smooth(0.66, 0.7, tb), C('teal.3'))
        if rim:
            cv.put(pix.edge_toward(m, 0.5, -1.0, cv.s, 1.0) * m * 0.9, C('teal.5'))
            cv.put(pix.edge_toward(m, 1.0, 0.0, cv.s, 1.0) * m * 0.9 * (X > f.fx - 10), C('teal.4'))
            cv.put(pix.edge_toward(m, -1.0, -0.2, cv.s, 1.0) * m * smooth(0.15, 0.3, redk), C('blood.5'))
        parts_all = np.maximum(parts_all, m)

    HAB = ['night.0', 'night.1', 'night.2', 'teal.1', 'teal.2', 'teal.3', 'steel.4']
    # -- tentacles of the high tide curling out of the water round the hem (behind her)
    for (bx, h, curl, side) in [(-0.4, 0.24, 1.0, -1), (0.38, 0.3, -1.0, 1), (-0.25, 0.13, -1.0, -1), (0.52, 0.17, 1.0, 1)]:
        pts = [(bx + side * 0.04 * np.sin(a * 3) + curl * 0.06 * a ** 2, a * h) for a in np.linspace(0, 1, 14)]
        for k in range(13):
            r0 = 0.03 * (1 - k / 14) + 0.006
            m, n = f.cap(pts[k], pts[k + 1], r0, r0 * 0.9)
            paint(m, n, HAB, base=0.05, steps=5)
            if k % 2 == 0:
                x, y = P(*pts[k])
                cv.put(cv.ellipse(x - curl * 2, y, 1.2, 1.0) * m, C('teal.4'))  # suckers
    # -- the shell crown: a scallop fan of ribs behind the head, verdigris bronze, bells on its rim
    cx, cy = P(0.0, 0.845)
    R = 0.185 * f.h
    ang = np.arctan2(-(Y - cy), X - cx)
    rr = np.hypot(X - cx, Y - cy)
    ribs = 11
    phase = (ang - np.radians(12)) / np.radians(156) * ribs
    edge_r = R * (1.0 + 0.05 * np.cos(phase * 2 * np.pi)) * (1 - 0.12 * np.abs(ang - np.pi / 2) / (np.pi / 2))
    shell = ((rr < edge_r) & (ang > np.radians(12)) & (ang < np.radians(168)) & (rr > 0.03 * f.h)).astype(float)
    ridge = np.cos(phase * 2 * np.pi)
    growth = (np.abs(((rr / R) * 6) % 1.0 - 0.5) < 0.08) * 0.15
    sn = np.stack([np.cos(ang) * 0.5 * ridge, -np.sin(ang) * 0.5 * ridge, np.full(X.shape, 0.8)], -1)
    sn /= np.linalg.norm(sn, axis=-1, keepdims=True)
    paint(shell, sn, ['night.1', 'teal.1', 'teal.2', 'teal.3', 'steel.4', 'teal.5', 'bone.4'], base=0.12 + 0.12 * ridge - growth, steps=6)
    bells = []
    for j in range(1, ribs, 2):
        a_ = np.radians(12) + (j + 0.5) / ribs * np.radians(156)
        bx_ = cx + np.cos(a_) * R * 1.0
        by_ = cy - np.sin(a_) * R * 1.0
        s = 4.0
        b = cv.poly([(bx_ - s * 0.6, by_ + s * 1.4), (bx_ - s, by_ + s * 0.2), (bx_ - s * 0.5, by_ - s * 0.6),
                     (bx_ + s * 0.5, by_ - s * 0.6), (bx_ + s, by_ + s * 0.2), (bx_ + s * 0.6, by_ + s * 1.4)])
        _, nb = pix.volume(b, cv.s, radius=3)
        paint(b, nb, ['night.0', 'teal.1', 'gold.1', 'gold.2', 'gold.3', 'teal.4'], base=0.1, steps=5)
        bells.append((bx_, by_ - s * 0.2))
    # -- the veil behind the head, falling to the shoulders
    veil = f.poly([(-0.13, 0.86), (-0.17, 0.78), (-0.22, 0.66), (-0.26, 0.58), (0.26, 0.58), (0.22, 0.66), (0.17, 0.78), (0.13, 0.86), (0.0, 0.9)])
    _, nv = pix.volume(veil, cv.s, radius=0.05 * f.h)
    paint(veil, nv, HAB, base=-0.02, extra=f.folds(0.3, 0.035, 41, 0.1), steps=5)
    # -- the habit: shoulders, chest, a wide skirt into the water; broad folds
    habit = f.poly([(-0.37, 0.0), (-0.32, 0.18), (-0.27, 0.38), (-0.25, 0.5), (-0.23, 0.6), (-0.2, 0.655), (-0.1, 0.685),
                    (0.1, 0.685), (0.2, 0.655), (0.24, 0.6), (0.27, 0.5), (0.3, 0.38), (0.34, 0.18), (0.41, 0.0)])
    _, nh = pix.volume(habit, cv.s, radius=0.2 * f.h)
    folds = f.folds(0.06, 0.075, 17, 0.22) * (0.35 + 0.65 * smooth(f.P(0, 0.55)[1], f.P(0, 0.25)[1], Y))
    sheen = 0.1 * smooth(0.62, 0.75, pix.fbm(X / 3.0, Y / 16.0, 3, 23)) * (folds > 0.05)
    paint(habit, nh, HAB, base=0.0, extra=folds + sheen, steps=7)
    # scapular down the front: dirty linen, a pearl-and-vesica device stitched at the breast
    scap = f.poly([(-0.055, 0.0), (-0.055, 0.66), (0.055, 0.66), (0.06, 0.0)]) * habit
    _, nsc = pix.volume(scap, cv.s, radius=0.03 * f.h)
    paint(scap, nsc, ['night.1', 'night.2', 'steel.2', 'steel.3', 'bone.2', 'bone.3'], base=-0.02, extra=f.folds(0.0, 0.045, 3, 0.1), steps=5, rim=False)
    tide = smooth(0.5, 0.65, pix.fbm(X / 4, Y / 3, 3, 8)) * scap * smooth(f.P(0, 0.35)[1], f.P(0, 0.1)[1], Y)
    cv.put(tide, C('teal.2'))
    # belt and the chatelaine of bells
    belt = f.poly([(-0.27, 0.445), (0.29, 0.445), (0.29, 0.43), (-0.27, 0.43)]) * habit
    cv.put(belt, C('night.0'))
    cv.put(pix.edge_toward(belt, 0, -1, cv.s, 1.0) * belt, C('teal.3'))
    for (bx, by, s) in [(-0.17, 0.38, 0.028), (-0.1, 0.34, 0.034), (0.15, 0.36, 0.03)]:
        cv.put(cv.lines([[P(bx, 0.43), P(bx, by + s)]], 0.8), C('night.0'))
        b = f.poly([(bx - s * 0.5, by + s), (bx - s * 0.6, by + s * 0.2), (bx - s, by - s * 0.2), (bx + s, by - s * 0.2),
                    (bx + s * 0.6, by + s * 0.2), (bx + s * 0.5, by + s)])
        _, nb = pix.volume(b, cv.s, radius=3)
        paint(b, nb, ['night.0', 'teal.1', 'gold.1', 'gold.2', 'gold.3', 'teal.4'], base=0.1, steps=5)
        bells.append(P(bx, by - s * 0.6))
    # -- her left arm (screen right): a heavy sleeve from the shoulder out to the elbow, the forearm across the
    #    waist, a long pale hand holding the anchor chain
    m, n = f.cap((0.2, 0.635), (0.3, 0.46), 0.065, 0.06)
    paint(m, n, HAB, base=0.02, extra=0.08 * np.sin((Y - X) / 5.0) * 0.5)
    m, n = f.cap((0.3, 0.46), (0.14, 0.4), 0.058, 0.05)
    paint(m, n, HAB, base=0.03)
    cuff = f.blob((0.13, 0.4), 0.045, 0.05, 0.4)
    paint(cuff[0], cuff[1], HAB, base=0.05)
    hand = f.blob((0.085, 0.395), 0.032, 0.028, 0.3)
    paint(hand[0], hand[1], DEAD, base=0.15)
    for j in range(4):
        m, n = f.cap((0.07, 0.405 - j * 0.012), (0.04, 0.4 - j * 0.014), 0.008, 0.007)
        paint(m, n, DEAD, base=0.15, rim=False)
    # the chain from her fist down into the water, to the anchor
    links = [(0.05 + 0.02 * np.sin(k * 0.9), 0.39 - k * 0.022) for k in range(18)]
    for k, (ux, uy) in enumerate(links):
        x, y = P(ux + 0.01 * k * 0.6, uy)
        ring = np.clip(cv.ellipse(x, y, 3.8 if k % 2 else 2.2, 2.6 if k % 2 else 3.8) - cv.ellipse(x, y, 2.0 if k % 2 else 0.8, 1.0 if k % 2 else 2.0), 0, 1)
        _, nr = pix.volume(ring, cv.s, radius=1.5)
        paint(ring, nr, IRON, base=0.1, steps=4)
    fl = f.poly([(0.36, 0.0), (0.41, 0.075), (0.47, 0.105), (0.51, 0.085), (0.46, 0.05), (0.43, 0.0)])
    _, nfl = pix.volume(fl, cv.s, radius=4)
    paint(fl, nfl, IRON, base=0.12)
    # -- her right arm (screen left): raised, the forearm up, the lamp hanging from her fist; a wide sleeve
    #    hangs from the forearm, red on its inside
    m, n = f.cap((-0.19, 0.635), (-0.31, 0.6), 0.064, 0.058)
    paint(m, n, HAB, base=0.04)
    m, n = f.cap((-0.31, 0.6), (-0.305, 0.74), 0.052, 0.042)
    paint(m, n, HAB, base=0.06)
    sleeve = f.poly([(-0.27, 0.73), (-0.34, 0.75), (-0.39, 0.66), (-0.41, 0.54), (-0.39, 0.43), (-0.35, 0.46), (-0.33, 0.55), (-0.28, 0.6)])
    _, nsl = pix.volume(sleeve, cv.s, radius=0.035 * f.h)
    paint(sleeve, nsl, HAB, base=0.04, extra=f.folds(0.12, 0.035, 31, 0.16))
    drip = (pix.fbm(X / 1.5, Y / 30.0, 2, 3) > 0.62) * (Y > P(0, 0.43)[1]) * (Y < P(0, 0.3)[1]) * (np.abs(X - P(-0.39, 0)[0]) < 6)
    cv.put(drip, C('teal.3'))
    fist = f.blob((-0.302, 0.765), 0.028, 0.026, 0.2)
    paint(fist[0], fist[1], DEAD, base=0.18)
    for j in range(4):
        m, n = f.cap((-0.322 + j * 0.013, 0.775), (-0.318 + j * 0.013, 0.748), 0.0078, 0.0065)
        paint(m, n, DEAD, base=0.2, rim=False)
        cv.put(pix.edge_toward(m, 0.3, 1, cv.s, 0.7) * m, C('blood.3'))
    # -- the wimple and the drowned face
    wim, nwm = f.blob((0.0, 0.752), 0.098, 0.118)
    paint(wim, nwm, ['night.1', 'steel.2', 'steel.3', 'steel.4', 'bone.2', 'bone.3'], base=0.1, steps=5)
    face, nfc = f.blob((0.004, 0.748), 0.068, 0.088)
    lam = pix.lambert(nfc, (-0.75, 0.1, 0.65))  # the lamp, front-left: a curved terminator across the face
    v = 0.16 + 0.74 * lam
    cv.put(face, pix.lut(pix.ramp_lin(['night.1', 'teal.2', 'steel.3', 'steel.4', 'bone.2', 'bone.3', 'bone.4', 'bone.5']),
                         np.round(np.clip(v, 0, 1) * 7) / 7))
    cv.put(face * smooth(0.82, 0.88, lam), C('flesh.3'))      # warm where the lamp hits square
    cv.put(face * smooth(0.22, 0.12, lam), C('teal.2'))       # cold on the far cheek
    for cx_ in (-0.03, 0.036):  # hollow cheeks under the cheekbones
        x, y = P(cx_, 0.738)
        cv.put(cv.ellipse(x, y, 3.2, 4.5) * face * (lam < 0.75), C('steel.3'))
    cv.put(pix.edge_toward(face, 0.6, -0.8, cv.s, 1.0) * face, C('night.1'))  # the wimple's shadow on the face edge
    band = f.blob((0.004, 0.822), 0.072, 0.02)[0] * wim
    cv.put(band, C('bone.3'))
    cv.put(pix.edge_toward(band, 0, 1, cv.s, 1.0) * band, C('steel.2'))
    eyes = []
    for ex in (-0.027, 0.03):
        x, y = P(ex, 0.772)
        cv.put(cv.ellipse(x, y - 0.5, 5.2, 3.2), C('night.1'))          # sunken socket
        cv.put(cv.ellipse(x + 0.4, y, 2.4, 1.3), C('teal.5'))           # a blank drowned eye
        cv.put(cv.lines([[(x - 5, y - 3.5), (x + 4, y - 3.8)]], 0.9), C('night.1'))  # brow
        cv.put(cv.lines([[(x + 0.5, y + 3), (x + 1.2, y + 20)]], 0.8) * face, C('teal.4'))  # water running
        eyes.append((x, y))
    nx, ny = P(0.0, 0.75)
    cv.put(cv.lines([[(nx - 0.5, ny - 6), (nx - 1.0, ny + 2)]], 1.0), C('bone.5'))   # nose ridge lit by the lamp
    cv.put(cv.lines([[(nx + 1.5, ny - 4), (nx + 2.2, ny + 2), (nx - 1, ny + 3.5)]], 0.9), C('steel.2'))
    mx_, my_ = P(0.004, 0.714)
    cv.put(cv.ellipse(mx_, my_, 6.0, 1.6), C('night.0'))  # the mouth, a little open
    cv.put(cv.lines([[(mx_ - 5, my_ + 2.2), (mx_ + 5, my_ + 2.2)]], 0.7), C('steel.3'))
    for (bx, by) in [(0.045, 0.73), (0.052, 0.722), (0.06, 0.745), (0.075, 0.7)]:
        x, y = P(bx, by)
        cv.put(cv.ellipse(x, y, 1.1, 1.0), C('bone.4'))  # barnacles on the far cheek and wimple
    # -- the Pearl reliquary at the breast
    rel = f.poly([(0.0, 0.5), (0.032, 0.55), (0.0, 0.6), (-0.032, 0.55)])
    _, nr = pix.volume(rel, cv.s, radius=3)
    paint(rel, nr, IRON, base=0.15, steps=5)
    pearl = f.blob((0.0, 0.55), 0.014, 0.017)
    cv.put(pearl[0], pix.lut(pix.ramp_lin(['teal.4', 'teal.5', 'teal.6', 'teal.7']), pix.lambert(pearl[1], (-0.4, -0.6, 0.7))), protect=1)
    return f, bells, eyes


def lamp(cv):
    """The red lamp: an iron cage, red glass, a gold-white core; a red glow on everything near."""
    lx, ly = LAMP
    cv.glow(lx, ly, 120, 'blood.4', k=0.22, power=2.4, dither=0.9)
    cv.glow(lx, ly, 26, 'blood.6', k=0.35, power=2.2, dither=0.9)
    cage = cv.poly([(lx - 9, ly - 12), (lx + 9, ly - 12), (lx + 11, ly + 12), (lx - 11, ly + 12)])
    glass = cv.poly([(lx - 7, ly - 10), (lx + 7, ly - 10), (lx + 9, ly + 10), (lx - 9, ly + 10)])
    cv.put(cage, C('night.0'))
    gd = np.hypot((cv.X - lx) / 7.0, (cv.Y - ly - 1) / 9.0)
    cv.put(glass, pix.lut(pix.ramp_lin(['blood.4', 'blood.5', 'blood.6', 'blood.7', 'gold.6']), np.round(np.clip(1.1 - gd * 0.7, 0, 1) * 5) / 5), protect=1)
    bars = cv.lines([[(lx, ly - 11), (lx, ly + 11)], [(lx - 10, ly), (lx + 10, ly)]], 1.0)
    cv.put(bars * glass, C('blood.2'))
    cap = cv.poly([(lx - 10, ly - 12), (lx - 5, ly - 18), (lx + 5, ly - 18), (lx + 10, ly - 12)])
    cv.put(cap, C('steel.1'))
    cv.put(pix.edge_toward(cap, 0, 1, cv.s, 1.0) * cap, C('blood.5'))
    cv.put(cv.lines([[(lx, ly - 18), (lx, ly - 24)]], 1.2), C('steel.1'))
    base = cv.poly([(lx - 12, ly + 12), (lx + 12, ly + 12), (lx + 8, ly + 16), (lx - 8, ly + 16)])
    cv.put(base, C('steel.1'))
    cv.put(pix.edge_toward(base, 0, -1, cv.s, 1.0) * base, C('blood.5'))


def main():
    thumb()
    cv = pix.Canvas()
    background(cv)
    f, bells, eyes = abbess_v2(cv)
    lamp(cv)
    painted = cv.rgb.copy()
    water(cv, painted)
    # the lamp's reflection: a broken red column in the water
    lx, ly = LAMP
    X, Y = cv.X, cv.Y
    col_m = (np.abs(X - lx - (pix.fbm(X / 30, Y / 1.4, 2, 3) - 0.5) * 14) < 6 + (Y - WL) * 0.08) * (Y > WL + 2) \
        * smooth(0.35, 0.55, pix.fbm(X / 14.0, Y / 1.3, 3, 17))
    cv.put(col_m * smooth(360, WL, Y), C('blood.5'))
    wcol = (np.abs(X - WIN[0] - (pix.fbm(X / 30, Y / 1.4, 2, 5) - 0.5) * 16) < 26) * (Y > WL + 2) \
        * smooth(0.45, 0.6, pix.fbm(X / 18.0, Y / 1.2, 3, 27)) * smooth(360, WL, Y)
    cv.put(wcol * 0.8, C('teal.4'))
    allowed = pix.subpalette('teal', 'night', 'steel', 'stone', 'bone', 'blood', 'gold.0', 'gold.1', 'gold.2', 'gold.3',
                             'gold.5', 'gold.6', 'gold.7')
    ind, d = pix.finish(cv, allowed=allowed, dark_cut=(13.0, 17.0))
    g = pix.Grid(ind)
    # bell glints and the lamp core
    for (x, y) in bells:
        g.px(x, y, 'gold.5')
    g.px(lx, ly, 'gold.7'); g.px(lx, ly - 1, 'gold.6'); g.px(lx, ly + 1, 'blood.7')
    pix.save(g.ind, NAME)


if __name__ == '__main__':
    main()
