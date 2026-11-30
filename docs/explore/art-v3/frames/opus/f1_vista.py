"""Frame 1 — arrival vista: the gibbet road above Gravenhold, the Crimson Cathedral on its crag under the blood moon.

Native 640x360 grid, master palette. Refs: 02 (two lights at the two ends of the depth axis, the tiny lantern
figure, a path as the leading line), 04 (repoussoir framing, aerial perspective, glitter on water), 06 (backlit
castle on a crag against a torn red sky), 13 (far cathedral as a flat fog value, graveyard near, tree lace
against the sky).
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pix  # noqa: E402
from pix import C, smooth  # noqa: E402

OUT = os.path.dirname(os.path.abspath(__file__))
NAME = '01-vista-gibbet-road'

MOON = (414.0, 92.0, 27.0)  # x, y, r
HZ = 222  # crag foot / fog line


def thumb():
    pix.value_thumb(os.path.join(OUT, 'thumbs', '01-thumb.png'), [
        (45, [(0, 0), (640, 0), (640, 222), (0, 222)]),  # dark upper sky
        (120, [(250, 40), (600, 40), (640, 222), (220, 222)]),  # lit sky round the moon
        (230, [(390, 66), (440, 66), (440, 118), (390, 118)]),  # moon
        (40, [(170, 222), (200, 160), (250, 140), (290, 40), (330, 140), (370, 150), (400, 222)]),  # cathedral crag
        (140, [(0, 216), (640, 216), (640, 236), (0, 236)]),  # lit fog band
        (55, [(120, 236), (600, 236), (600, 280), (120, 280)]),  # village
        (150, [(250, 360), (420, 360), (345, 280), (335, 280)]),  # road
        (12, [(0, 262), (230, 282), (270, 360), (0, 360)]),  # knoll + gibbet
        (14, [(96, 280), (110, 280), (110, 90), (96, 90)]),
        (12, [(470, 360), (640, 360), (640, 0), (560, 40), (600, 200), (520, 300)]),  # dead tree + graves
    ])


# -------------------------------------------------------------------------------------------------- sky

def glow_field(X, Y):
    mx, my, mr = MOON
    d = np.hypot((X - mx) * 0.72, (Y - my) * 1.25)
    return np.clip(1.05 * np.exp(-d / 115.0) + 0.42 * np.exp(-d / 380.0), 0, 1)


SKY_RAMP = [(0.0, 'night.1'), (0.18, 'violet.1'), (0.34, 'violet.2'), (0.5, 'blood.3'), (0.64, 'blood.4'),
            (0.78, 'blood.6'), (0.9, 'blood.7'), (1.0, 'flesh.4')]


def sky(cv):
    X, Y = cv.X, cv.Y
    G = glow_field(X, Y)
    haze = pix.fbm(X / 90.0, Y / 14.0, 4, 5)  # the glow is uneven: lit haze in strata
    v = G * (0.82 + 0.3 * (haze - 0.5)) + 0.12 * smooth(120, HZ, Y) + 0.2 * np.exp(-np.abs(Y - 192) / 26.0)
    col = pix.lut(pix.ramp_lin(SKY_RAMP), v)
    cv.put(np.ones_like(X), col, dither=1.0)
    return col, G


def moon(cv):
    X, Y = cv.X, cv.Y
    mx, my, mr = MOON
    cv.glow(mx, my, mr * 1.9, 'blood.6', k=0.35, power=1.6, dither=0.9)
    m = cv.ellipse(mx, my, mr, mr)
    d = np.hypot(X - mx, Y - my) / mr
    m1 = pix.fbm((X - mx) / 9.0 + 3, (Y - my) / 9.0, 4, 3)
    m2 = pix.fbm((X - mx) / 4.0 + 7, (Y - my) / 4.0, 3, 8)
    limb = np.clip(1 - d ** 2, 0, 1) ** 0.4
    hi = np.clip(((X - mx) * 0.5 - (Y - my) * 0.8) / mr, 0, 1)  # brighter toward the upper right
    v = 0.5 + 0.3 * limb + 0.15 * hi - 0.22 * (m1 > 0.56) - 0.1 * (m2 > 0.62)
    col = pix.lut(pix.ramp_lin(['blood.5', 'blood.6', 'blood.7', 'rust.7', 'flesh.4']), np.round(np.clip(v, 0, 1) * 5) / 5)
    cv.put(m, col, dither=0.0, protect=1)


def clouds(cv, skycol, G):
    X, Y = cv.X, cv.Y
    mx, my, mr = MOON
    bands = [
        # yc, hh, sx, sy, threshold, seed, body / core colours, light offset
        dict(yc=200, hh=16, sx=70, sy=6, th=0.50, seed=11, body='violet.2', core='violet.1', off=3.0),
        dict(yc=166, hh=22, sx=75, sy=10, th=0.56, seed=23, body='stone.3', core='night.2', off=5.0),
        dict(yc=120, hh=30, sx=70, sy=13, th=0.53, seed=37, body='stone.3', core='night.2', off=6.0),
        dict(yc=60, hh=55, sx=60, sy=20, th=0.47, seed=51, body='night.3', core='night.2', off=7.0),
        dict(yc=8, hh=38, sx=80, sy=22, th=0.42, seed=61, body='night.2', core='night.1', off=6.0),
    ]
    lit_ramp = pix.ramp_lin([(0.0, 'violet.3'), (0.3, 'violet.3'), (0.55, 'blood.4'), (0.75, 'blood.6'),
                             (1.0, 'blood.7')])
    for L in bands:
        wx = pix.fbm(X / 45.0, Y / 20.0, 3, L['seed'] + 5) - 0.5
        wy = pix.fbm(X / 45.0 + 9, Y / 20.0, 3, L['seed'] + 6) - 0.5

        def dens(px, py):
            u = px / L['sx'] + wx * 1.2
            v = py / L['sy'] + wy * 0.6
            n = pix.fbm(u, v, 5, L['seed'])
            env = 1 - np.clip(np.abs(py - L['yc']) / L['hh'], 0, 1) ** 1.6
            return n * env + 0.14 * env

        D = dens(X, Y)
        dmoon = np.hypot(X - mx, Y - my)
        clear = smooth(mr * 1.05, mr * 1.9, dmoon)
        D = D * (0.35 + 0.65 * clear)
        dx = mx - X
        dy = my - Y
        dl = np.hypot(dx, dy) + 1e-6
        D2 = dens(X + dx / dl * L['off'], Y + dy / dl * L['off'])
        lit = smooth(0.0, 0.06, D - D2)  # faces turned to the moon
        Dup = dens(X, Y - 2.5)
        toprim = smooth(0.0, 0.04, D - Dup) * (1 - G * 0.8)  # cool moonlit tops, away from the glow
        m = smooth(L['th'], L['th'] + 0.01, D)
        thin = 1 - smooth(L['th'], L['th'] + 0.05, D)
        core = smooth(L['th'] + 0.06, L['th'] + 0.14, D)
        body = C(L['body']) * (1 - core[..., None]) + C(L['core']) * core[..., None]
        litc = pix.lut(lit_ramp, G * 1.05)
        a = np.clip(lit * (0.15 + 1.1 * G) + thin * G * 0.8, 0, 1)
        a = np.round(a * 3) / 3  # stepped light: 4 bands, built as clusters
        col = body * (1 - a[..., None]) + litc * a[..., None]
        tr = np.round(np.clip(toprim * 1.2, 0, 1) * 2) / 2 * (1 - a)
        col = col * (1 - tr[..., None]) + C('night.5>violet.4:0.4') * tr[..., None]
        cv.put(m, col, dither=0.0)
    # thin strata drawn across the glow and the lower half of the moon
    st = smooth(0.6, 0.63, pix.fbm(X / 70.0, Y / 2.2, 4, 91)) * np.exp(-np.abs(Y - 140) / 40.0) * smooth(150, 300, X)
    cv.put(st, pix.lut(pix.ramp_lin(['violet.2', 'blood.3', 'blood.4']), G))
    st2 = smooth(0.58, 0.6, pix.fbm(X / 50.0, Y / 1.6, 3, 93)) * np.exp(-((Y - (my + 12)) / 5.0) ** 2) * (np.abs(X - mx) < 90)
    cv.put(st2, C('blood.4'))


# -------------------------------------------------------------------------------------------------- far land

def far_land(cv):
    """Far ridges and the plain between the crag and Gravenhold: hedgerows, tree clumps, fields."""
    X, Y = cv.X, cv.Y
    top = 204 - 16 * pix.ridged(X / 60.0, 0.0 * X, 4, 3) - 2 * smooth(0.4, 0.7, pix.fbm(X / 2.5, Y / 2.5, 2, 40))
    ridge = smooth(-0.5, 0.5, Y - top)
    rn = pix.fbm(X / 3.0, Y / 2.0, 3, 41)
    cv.put(ridge, pix.lut(pix.ramp_lin(['night.2', 'night.3', 'night.4']), 0.45 + 0.3 * (rn - 0.5) - 0.2 * smooth(204, 230, Y)))
    # the plain: dark fields with hedgerows and clumps of trees catching a rim of red light
    plain = smooth(-0.5, 0.5, Y - 222 - 3 * pix.fbm(X / 20.0, 0 * X, 2, 5))
    fields = pix.worley(X / 26.0, Y / 5.0, 17)
    fv = 0.3 + 0.25 * fields[2] - 0.25 * (1 - smooth(0.0, 0.08, fields[1] - fields[0]))
    cv.put(plain, pix.lut(pix.ramp_lin(['night.1', 'night.2', 'night.2', 'night.3']), fv))
    clumps = smooth(0.6, 0.64, pix.fbm(X / 9.0, Y / 3.0, 4, 45)) * plain
    cv.put(clumps, C('night.1'))
    cv.put(pix.edge_toward(clumps, 0.4, -1, cv.s, 1.0) * 0.7, C('blood.3>night.4:0.5'))


def cathedral_polys():
    """Side elevation, apse left, west towers right. Returns (body polys, roof polys, pier polys)."""
    body, roof, piers = [], [], []
    base = 184
    # chevet: apse drum, radiating chapels, conical roof
    body.append([(198, base), (198, 146), (204, 138), (218, 136), (218, base)])
    body.append([(192, base), (192, 156), (196, 152), (200, 156), (200, base)])
    roof.append([(200, 139), (210, 124), (219, 124), (219, 137)])
    # aisles (lean-to roofs) and clerestory with the main roof
    body.append([(216, base), (216, 148), (300, 148), (300, base)])
    roof.append([(214, 150), (218, 142), (298, 142), (302, 150)])
    body.append([(218, 142), (218, 124), (298, 124), (298, 142)])
    roof.append([(218, 126), (224, 108), (296, 108), (298, 126)])
    for x in range(226, 296, 4):  # cresting on the ridge
        roof.append([(x - 0.5, 109), (x, 105.5), (x + 0.5, 109)])
    # buttress piers with pinnacles, and flyers to the clerestory
    for bx in list(range(222, 244, 10)) + list(range(266, 298, 10)):
        piers.append([(bx - 1.8, base), (bx - 1.8, 134), (bx, 128), (bx + 1.8, 134), (bx + 1.8, base)])
        piers.append([(bx - 0.7, 130), (bx, 118), (bx + 0.7, 130)])
        piers.append([(bx + 1.5, 140), (bx + 6, 128), (bx + 7.5, 129), (bx + 2.5, 143)])
    # transept gable facing us, with its own pinnacled corners
    body.append([(244, base), (244, 118), (256, 96), (268, 118), (268, base)])
    for px in (243, 267):
        piers.append([(px - 1.5, base), (px - 1.5, 116), (px, 104), (px + 1.5, 116), (px + 1.5, base)])
    # crossing tower and its needle (flèche)
    body.append([(250, 100), (250, 80), (262, 80), (262, 100)])
    roof.append([(249, 82), (256, 26), (263, 82)])
    roof.append([(255.4, 30), (256, 14), (256.6, 30)])
    for px in (249, 262):
        piers.append([(px - 0.8, 84), (px, 70), (px + 0.8, 84)])
    # west front: block, gable, two towers with belfries, octagons and crocketed spires
    body.append([(298, base), (298, 112), (338, 112), (338, base)])
    body.append([(304, 114), (318, 90), (332, 114)])
    for tx, top_y, sp in [(292, 94, 54), (330, 100, 46)]:
        w = 14
        body.append([(tx, base), (tx, top_y), (tx + w, top_y), (tx + w, base)])
        piers.append([(tx - 2, base), (tx - 2, top_y + 34), (tx, top_y + 28), (tx, base)])
        piers.append([(tx + w, base), (tx + w, top_y + 34), (tx + w + 2, top_y + 28), (tx + w + 2, base)])
        body.append([(tx + 2, top_y + 1), (tx + 2, top_y - 9), (tx + w - 2, top_y - 9), (tx + w - 2, top_y + 1)])
        roof.append([(tx + 1, top_y - 8), (tx + w / 2, top_y - 9 - sp), (tx + w - 1, top_y - 8)])
        for k in range(1, 8):
            f = k / 8.5
            yk = top_y - 9 - sp * f
            xl = tx + 1 + (w / 2 - 1) * f
            xr = tx + w - 1 - (w / 2 - 1) * f
            roof.append([(xl - 1.8, yk + 0.6), (xl, yk - 1.3), (xl + 0.5, yk + 1)])
            roof.append([(xr + 1.8, yk + 0.6), (xr, yk - 1.3), (xr - 0.5, yk + 1)])
        for px in (tx - 1, tx + w - 1):
            piers.append([(px, top_y + 1), (px + 1, top_y - 16), (px + 2, top_y + 1)])
    # a few houses and a tower on the crag shoulders
    for (hx, hy, w, h) in [(176, 204, 9, 7), (186, 196, 8, 8), (360, 192, 9, 8), (372, 200, 8, 7), (384, 208, 10, 6)]:
        body.append([(hx, hy + 8), (hx, hy), (hx + w / 2, hy - 4), (hx + w, hy), (hx + w, hy + 8)])
    body.append([(350, 192), (350, 162), (353, 157), (356, 162), (356, 192)])
    return body, roof, piers


def far_hills(cv):
    """Wooded hills left and right of the crag, in the lit haze: tree crowns as small clusters."""
    X, Y = cv.X, cv.Y
    for i, (base, amp, seed, col, tr) in enumerate([(196, 10, 3, 'night.4', 'violet.2>violet.3:0.6'),
                                                    (210, 8, 4, 'violet.2>violet.3:0.5', 'night.3')]):
        top = base - amp * pix.fbm(X / 70.0 + i * 7, 0.0 * X + i, 3, seed)
        crowns = 2.5 * smooth(0.35, 0.75, pix.fbm(X / 2.2, Y / 2.6, 2, seed + 40))
        m = smooth(-0.5, 0.5, Y - top + crowns)
        n = pix.fbm(X / 2.0, Y / 2.0, 3, seed + 9)
        col_a = C(col) * (1 - 0.18 * smooth(0.55, 0.7, n))[..., None]
        cv.put(m, col_a)


def crag_and_cathedral(cv):
    X, Y = cv.X, cv.Y
    # the crag: a hand-shaped outcrop, faceted, lit coral on the moon side
    crag_pts = [(150, 236), (168, 222), (180, 210), (190, 196), (198, 184), (206, 180), (214, 176), (224, 178), (236, 172),
                (300, 172), (318, 170), (340, 176), (352, 168), (360, 178), (372, 186), (384, 198), (398, 210),
                (414, 222), (430, 236)]
    crag = cv.poly(crag_pts)
    sh, cr = pix.facets(cv, (7.0, 5.0), light=(0.8, -0.6, 0.45), seed=5, tilt=1.1)
    flank = smooth(240, 380, X)
    v = 0.12 + 0.55 * sh * (0.35 + 0.65 * flank) - 0.12 * cr + 0.08 * smooth(212, 236, Y)
    col = pix.lut(pix.ramp_lin(['night.1', 'night.2', 'night.3', 'rust.2', 'blood.4', 'rust.4']), np.round(np.clip(v, 0, 1) * 6) / 6)
    cv.put(crag, col)
    cv.put(pix.edge_toward(crag, 0.2, -1, cv.s, 1.0) * 0.7 * smooth(260, 340, X), C('blood.5'))
    body, roof, piers = cathedral_polys()
    mb = cv.polys(body)
    mr = cv.polys(roof)
    mp = cv.polys(piers)
    allm = np.clip(mb + mr + mp, 0, 1)
    # backlit: flat dark-violet value lighter than the crag, string courses, bays
    hz = smooth(60, 200, Y)
    stone_n = pix.fbm(X / 1.5, Y / 1.0, 2, 44)
    cv.put(mb, pix.lut(pix.ramp_lin(['night.1', 'night.2', 'night.3', 'stone.3']), 0.3 + 0.4 * hz + 0.12 * (stone_n - 0.5)))
    course = (np.abs(((Y + 0.5) / 7.0) % 1.0 - 0.5) < 0.08) * mb * (stone_n > 0.45)
    cv.put(course * 0.5, C('night.1'))
    cv.put(mr, pix.lut(pix.ramp_lin(['night.1', 'night.2', 'night.3']), 0.25 + 0.35 * hz))
    cv.put(mp, pix.lut(pix.ramp_lin(['night.1', 'night.2', 'night.3']), 0.3 + 0.35 * hz))
    cv.put(pix.edge_toward(mp, 1.0, -0.2, cv.s, 1.0) * 0.7, C('night.4>blood.4:0.5'))
    cv.put(pix.edge_toward(allm, 1.0, -0.6, cv.s, 1.0) * 0.9, C('blood.5'))
    cv.put(pix.edge_toward(allm, -0.3, -1.0, cv.s, 1.0) * 0.6, C('night.5'))
    front = cv.polys([[(188, 200), (196, 184), (204, 178), (212, 172), (220, 176), (226, 186), (232, 200)],
                      [(330, 200), (336, 182), (342, 174), (350, 171), (356, 176), (362, 186), (368, 200)],
                      [(240, 200), (250, 178), (262, 175), (272, 180), (286, 176), (300, 180), (312, 176), (322, 200)]])
    sh2, cr2 = pix.facets(cv, (5.0, 4.0), light=(0.8, -0.6, 0.45), seed=9, tilt=1.1)
    v2 = 0.12 + 0.5 * sh2 * (0.35 + 0.65 * smooth(240, 380, X)) - 0.1 * cr2
    cv.put(front, pix.lut(pix.ramp_lin(['night.1', 'night.2', 'night.3', 'rust.2', 'blood.4']), np.round(np.clip(v2, 0, 1) * 5) / 5))
    cv.put(pix.edge_toward(front, 0.2, -1, cv.s, 1.0) * 0.6, C('blood.4'))


def fog_band(cv, skycol):
    X, Y = cv.X, cv.Y
    n = pix.fbm(X / 30.0, Y / 6.0, 4, 77)
    a = smooth(HZ - 8, HZ - 2, Y + (n - 0.5) * 14) * (1 - smooth(HZ, HZ + 6, Y + (n - 0.5) * 8))
    a2 = smooth(196, 200, Y + (n - 0.5) * 10) * (1 - smooth(200, 206, Y + (n - 0.5) * 6)) * smooth(0.4, 0.6, n)
    col = C('night.4') * 0.55 + skycol * 0.55
    cv.fog(np.round(np.maximum(a * 0.8, a2 * 0.6) * 3) / 3, col, dither=0.3)


def river(cv, skycol):
    X, Y = cv.X, cv.Y
    yr = 233 + 3 * np.sin(X / 90.0)
    m = smooth(-0.5, 0.5, Y - yr) * (1 - smooth(-0.5, 0.5, Y - yr - 5))
    # mirror: sky colour from above the horizon, broken into horizontal glints
    rip = pix.fbm(X / 14.0, Y * 1.5, 3, 4)
    refl = np.clip(np.exp(-np.abs(X - MOON[0]) / 40.0) * 1.4 + 0.25, 0, 1)
    col = C('night.3') * (1 - refl[..., None]) + C('blood.6') * refl[..., None]
    col = col * (0.6 + 0.6 * smooth(0.45, 0.6, rip))[..., None]
    cv.put(m, col)


def village(cv):
    X, Y = cv.X, cv.Y
    rng = np.random.default_rng(31)
    windows = []
    items = []
    for _ in range(150):
        y = rng.uniform(236, 288) ** 1.0
        t = (y - 236) / 52.0
        x = rng.uniform(118 + 20 * (1 - t), 612 - 10 * (1 - t))
        road_half = 6 + 14 * t
        if abs(x - 340) < road_half + 4:
            continue
        if y > 280 and (x < 230 or x > 470):
            continue
        items.append((y, x, t, 'tree' if rng.random() < 0.16 else 'house'))
    items.sort()
    for (by, x, t, kind) in items:
        s = 4.0 + 7.0 * t
        haze = (1 - t) * 0.4
        if kind == 'tree':
            r = s * rng.uniform(0.5, 0.9)
            m = np.clip(cv.ellipse(x, by - r, r, r * 1.1) * smooth(0.25, 0.4, pix.fbm(X / 2.0, Y / 2.0, 3, int(x))) * 1.6, 0, 1)
            col = C('night.1') * (1 - haze) + C('night.3') * haze
            cv.put(m, col)
            cv.put(pix.edge_toward(m, 0.5, -1, cv.s, 1.0) * 0.6, C('night.4'))
            continue
        w = s * rng.uniform(1.1, 2.0)
        h = s * rng.uniform(0.8, 1.4)
        rh = s * rng.uniform(0.6, 1.1)
        dep = s * rng.uniform(0.7, 1.5) * (1 if x > 340 else -1)
        gable = [(x, by), (x, by - h), (x + w / 2, by - h - rh), (x + w, by - h), (x + w, by)]
        if dep > 0:
            roof = [(x + w / 2, by - h - rh), (x + w / 2 + dep, by - h - rh - dep * 0.3), (x + w + dep, by - h - dep * 0.3), (x + w, by - h)]
            side = [(x + w, by), (x + w, by - h), (x + w + dep, by - h - dep * 0.3), (x + w + dep, by - dep * 0.3)]
        else:
            roof = [(x + w / 2, by - h - rh), (x + w / 2 + dep, by - h - rh + dep * 0.3), (x + dep, by - h + dep * 0.3), (x, by - h)]
            side = [(x, by), (x, by - h), (x + dep, by - h + dep * 0.3), (x + dep, by + dep * 0.3)]
        mw = cv.poly(gable)
        ms = cv.poly(side)
        mr = cv.poly(roof)
        def hz(c, k=1.0):
            return C(c) * (1 - haze * k) + C('night.4') * haze * k
        cv.put(ms, hz('night.1'))
        cv.put(mw, hz('night.2'))
        roofc = 'night.3' if rng.random() < 0.6 else 'stone.3'
        rn = pix.fbm(X / 1.5, Y / 1.0, 2, int(by * 7))
        cv.put(mr, hz(roofc) * (0.8 + 0.3 * rn)[..., None])
        cv.put(pix.edge_toward(np.clip(mw + mr, 0, 1), 0.4, -1, cv.s, 1.0) * 0.8, hz('blood.4>night.5:0.5', 0.5))
        if rng.random() < 0.5:
            cxh = x + w * rng.uniform(0.2, 0.8)
            ch = cv.rect(cxh - 0.7 - s * 0.08, by - h - rh - s * 0.25, cxh + 0.7 + s * 0.08, by - h - rh * 0.3)
            cv.put(ch, hz('night.1'))
        for _ in range(rng.integers(0, 3)):
            windows.append((x + rng.uniform(1.2, max(1.3, w - 1.2)), by - rng.uniform(1.2, max(1.3, h - 1.5)), int(t * 2.99)))
    # village church: tower, spire, nave
    ch = cv.polys([[(452, 250), (452, 214), (458, 208), (464, 214), (464, 250)], [(451, 215), (458, 176), (465, 215)],
                   [(464, 250), (464, 228), (474, 222), (486, 228), (486, 250)]])
    cv.put(ch, C('night.2') * 0.6 + C('night.4') * 0.4)
    cv.put(pix.edge_toward(ch, 0.4, -1, cv.s, 1.0) * 0.8, C('blood.4>night.5:0.5'))
    # gatehouse on the road
    gate = cv.polys([[(326, 288), (326, 262), (330, 256), (334, 262), (346, 262), (350, 256), (354, 262), (354, 288)]])
    cv.put(gate, C('night.1'))
    cv.put(pix.edge_toward(gate, 0.6, -1, cv.s, 1), C('night.4'))
    arch = cv.polys([[(336, 288), (336, 275), (340, 271), (344, 275), (344, 288)]])
    cv.put(arch, C('night.0'))
    return windows


def smoke(cv):
    X, Y = cv.X, cv.Y
    sm = 0.0 * X
    rng = np.random.default_rng(4)
    for _ in range(9):
        cx0 = rng.uniform(150, 590)
        y0 = rng.uniform(236, 262)
        hgt = rng.uniform(20, 45)
        dyv = np.clip((y0 - Y) / hgt, 0, 1)
        cxs = cx0 - (y0 - Y) * 0.6 - 6 * dyv ** 2 * 10
        w = 1.0 + 4.0 * dyv
        sm = np.maximum(sm, np.exp(-((X - cxs) / w) ** 2) * (Y < y0) * (1 - dyv) * 0.6)
    sm = sm * smooth(0.35, 0.65, pix.fbm(X / 5.0, Y / 3.0, 3, 5))
    cv.fog(sm, C('night.4>blood.4:0.3'), dither=0.9)


# -------------------------------------------------------------------------------------------------- near

def road(cv):
    X, Y = cv.X, cv.Y
    t = np.clip((Y - 286) / (360 - 286), 0, 1)
    cxr = 340 - 10 * np.sin(t * 3.0) - 34 * t ** 2
    half = 3.0 + 70 * t ** 1.5
    g_n = pix.fbm(X / 12.0, Y / 5.0, 4, 41)
    ground = smooth(282, 288, Y + (g_n - 0.5) * 5)
    gcol = pix.lut(pix.ramp_lin(['night.0', 'night.1', 'night.2', 'night.3']), 0.3 + 0.6 * (g_n - 0.5) + 0.25 * (1 - t))
    cv.put(ground, gcol)
    edge_n = pix.fbm(X / 4.0, Y / 2.0, 3, 8) - 0.5
    road_m = smooth(1.0, -1.0, np.abs(X - cxr) - half - edge_n * (2 + 6 * t)) * (Y > 286)
    F1, F2, cid, _, _ = pix.worley((X - cxr) / (2.0 + 9 * t), Y / (1.2 + 5 * t), 5)
    cob = smooth(0.02, 0.22, F2 - F1) * smooth(0.25, 0.6, t) + (1 - smooth(0.25, 0.6, t)) * 0.7
    rutx = (X - cxr) / (half + 1e-3)
    rut = np.exp(-((rutx - 0.36) / 0.1) ** 2) + np.exp(-((rutx + 0.36) / 0.1) ** 2)
    shade = 1 - np.abs(rutx) ** 3 * 0.6
    dust = pix.fbm(X / 6.0, Y / 2.0, 3, 77)
    v = (0.42 + 0.36 * cob * (0.6 + 0.4 * cid) + 0.2 * (dust - 0.5)) * shade - 0.12 * rut + 0.12 * (1 - t)
    col = pix.lut(pix.ramp_lin(['night.1', 'night.3', 'stone.3', 'stone.4', 'flesh.2>stone.5:0.5', 'flesh.2']), v)
    cv.put(road_m, col)
    return cxr


def knoll_and_gibbet(cv):
    X, Y = cv.X, cv.Y
    top = 262 + 30 * smooth(120, 300, X) + 5 * pix.fbm(X / 10.0, 0 * X, 3, 2)
    knoll = smooth(-0.5, 0.5, Y - top) * (X < 300 + 0.0 * X) * (1 - smooth(270, 300, X - (Y - 300) * 0.8))
    n = pix.fbm(X / 6.0, Y / 3.0, 4, 61)
    cv.put(knoll, pix.lut(pix.ramp_lin(['night.0', 'night.1', 'night.2', 'night.3']), 0.15 + 0.55 * (n - 0.4) + 0.2 * (1 - smooth(262, 320, Y))))
    cv.put(pix.edge_toward(knoll, 0.8, -1, cv.s, 1.0) * 0.8, C('night.4'))
    # the gibbet: post, arm, brace, chain, cage with a slumped body
    post = [(96, 276), (97, 96), (108, 92), (107, 276)]
    arm = [(92, 98), (196, 104), (198, 111), (108, 108)]
    brace = [(105, 150), (150, 108), (157, 109), (107, 160)]
    foot = [(88, 280), (92, 268), (112, 268), (116, 280)]
    m = cv.polys([post, arm, brace, foot])
    grain = pix.fbm(X / 1.2, Y / 16.0, 3, 8)
    cv.put(m, pix.lut(pix.ramp_lin(['night.0', 'night.1', 'rust.1', 'rust.2']), 0.35 + 0.5 * (grain - 0.5)))
    cv.put(pix.edge_toward(m, 1, -0.4, cv.s, 1.0), C('blood.4>night.5:0.4'))
    cv.put(cv.lines([[(189, 111), (189, 134)]], 1.0), C('night.0'))
    cx, cy = 189, 158
    cage_out = cv.ellipse(cx, cy, 12, 25)
    cage_in = cv.ellipse(cx, cy + 1, 10.6, 23.6)
    bars = (np.abs(((X - cx) / 3.4) % 1.0 - 0.5) > 0.33) * cage_in
    hoops = ((np.abs(Y - (cy - 10)) < 0.7) + (np.abs(Y - (cy + 13)) < 0.7)) * cage_in
    body = cv.polys([[(182, 142), (192, 140), (197, 154), (195, 176), (186, 180), (180, 163)]])
    head = cv.ellipse(185, 141, 3.6, 4.0)
    arm1 = cv.lines([[(194, 152), (200, 168), (199, 178)]], 1.5)
    cv.put(np.clip(body + head + arm1, 0, 1), C('night.1'))
    cagem = np.clip(cage_out - cage_in + bars + hoops, 0, 1) * (Y > cy - 25)
    cv.put(cagem, C('night.0'))
    cv.put(pix.edge_toward(np.clip(cagem + body + head + arm1, 0, 1), 1, -0.2, cv.s, 1.0) * 0.85, C('blood.4>stone.4:0.4'))
    cv.put(cv.lines([[(cx - 3, cy + 25), (cx, cy + 29), (cx + 3, cy + 25)]], 1.0), C('night.0'))


def dead_tree(cv, seed=3):
    X, Y = cv.X, cv.Y
    r = np.random.default_rng(seed)
    segs = []
    pix.branches(600, 330, -0.18, 90, 15, 6, r, spread=0.5, shrink=0.72, out=segs)
    pix.branches(606, 230, -1.0, 70, 8, 6, r, spread=0.55, shrink=0.72, droop=-0.03, out=segs)
    pix.branches(616, 150, -1.25, 90, 7, 6, r, spread=0.55, shrink=0.70, droop=-0.04, out=segs)
    pix.branches(640, 70, -1.5, 90, 7, 6, r, spread=0.5, shrink=0.72, droop=0.03, out=segs)
    pix.branches(640, 20, -1.8, 70, 5, 5, r, spread=0.5, shrink=0.72, droop=0.04, out=segs)
    m = pix.draw_segments(cv, segs)
    tsegs = [(600, 372, 602, 330, 26), (602, 330, 606, 290, 22), (606, 290, 612, 250, 18), (612, 250, 621, 210, 15),
             (621, 210, 633, 170, 12), (633, 170, 646, 130, 10), (598, 330, 572, 352, 9), (596, 360, 620, 366, 12)]
    trunk = pix.draw_segments(cv, tsegs)
    m = np.clip(m + trunk, 0, 1)
    n = pix.fbm(X / 1.5, Y / 8.0, 3, 5)
    cv.put(m, pix.lut(pix.ramp_lin(['night.0', 'night.1', 'night.2']), 0.3 + 0.5 * (n - 0.5)))
    cv.put(pix.edge_toward(m, -1, -0.5, cv.s, 1.0) * 0.8, C('blood.4>night.4:0.5'))
    # bark knots / vertical cracks on the trunk
    cr = (np.abs(((X + 6 * pix.fbm(X / 6, Y / 30, 2, 3)) / 5.0) % 1.0 - 0.5) < 0.08) * trunk
    cv.put(cr * 0.8, C('night.0'))


def graves_and_heath(cv):
    X, Y = cv.X, cv.Y
    top = 312 - 34 * smooth(420, 640, X) + 4 * pix.fbm(X / 9.0, 0 * X, 3, 4)
    slope = smooth(-0.5, 0.5, Y - top) * (X > 400 - (Y - 300) * 0.6)
    n = pix.fbm(X / 6.0, Y / 3.0, 4, 66)
    cv.put(slope, pix.lut(pix.ramp_lin(['night.0', 'night.1', 'night.2', 'night.3']), 0.25 + 0.5 * (n - 0.4)))
    stones, crosses = [], []
    for (sx, sy, w, h, lean) in [(452, 304, 10, 16, 0.12), (488, 296, 8, 14, -0.1), (522, 300, 13, 22, 0.16),
                                 (440, 330, 16, 28, -0.08), (556, 312, 9, 14, 0.3), (498, 330, 14, 24, 0.05)]:
        stones.append([(sx, sy), (sx + w, sy), (sx + w + lean * h, sy - h * 0.75), (sx + w * 0.5 + lean * h, sy - h),
                       (sx + lean * h, sy - h * 0.75)])
    for (cx, cy, h) in [(474, 292, 22), (540, 290, 18)]:
        crosses.append([(cx - 1.5, cy), (cx - 1.5, cy - h), (cx + 1.5, cy - h), (cx + 1.5, cy)])
        crosses.append([(cx - 6, cy - h + 5), (cx + 6, cy - h + 5), (cx + 6, cy - h + 8), (cx - 6, cy - h + 8)])
    sm = cv.polys(stones + crosses)
    sn = pix.fbm(X / 2.5, Y / 2.5, 3, 9)
    cv.put(sm, pix.lut(pix.ramp_lin(['night.0', 'night.2', 'stone.2', 'stone.3']), 0.35 + 0.5 * (sn - 0.5)))
    cv.put(pix.edge_toward(sm, -0.5, -1, cv.s, 1.0), C('stone.4>blood.5:0.35'))
    # lichen clusters on the stones
    # boulders with moonlit tops (left and right of the road)
    rocks = []
    for (rx, ry, rw, rh) in [(232, 344, 22, 14), (206, 356, 30, 16), (420, 350, 26, 16), (452, 362, 36, 18), (262, 330, 10, 6),
                             (402, 326, 9, 5), (30, 330, 30, 18), (60, 350, 36, 20)]:
        pts = []
        for k in range(12):
            a_ = k / 12 * 2 * np.pi
            rr = 1 + 0.18 * np.sin(3 * a_ + rx) + 0.1 * np.cos(5 * a_ + ry)
            pts.append((rx + np.cos(a_) * rw * rr, ry + np.sin(a_) * rh * rr * (0.7 if np.sin(a_) < 0 else 1.0)))
        rocks.append(pts)
    rm = cv.polys(rocks)
    h, nrm = pix.volume(rm, cv.s, radius=7)
    lam = pix.lambert(nrm, (0.4, -1.0, 0.7))
    rn = pix.fbm(X / 3.0, Y / 2.0, 4, 31)
    v = 0.1 + 0.55 * lam + 0.25 * (rn - 0.5)
    cv.put(rm, pix.lut(pix.ramp_lin(['night.0', 'night.1', 'night.2', 'night.3', 'stone.4', 'flesh.2>stone.5:0.5']), np.round(v * 5) / 5))
    # heath: bracken patches (rust) and grass blades, dark with lit tips
    br = smooth(0.5, 0.6, pix.fbm(X / 20.0, Y / 7.0, 4, 70)) * smooth(296, 320, Y)
    cv.put(br * (1 - rm) * 0.5, C('rust.1'))
    segs = []
    r = np.random.default_rng(9)
    tufts = [(r.uniform(-5, 645), r.uniform(294, 372)) for _ in range(160)]
    for _ in range(1500):
        tx_, ty_ = tufts[r.integers(len(tufts))]
        x = tx_ + r.normal(0, 4)
        yb = ty_ + r.normal(0, 1.5)
        tt = np.clip((yb - 286) / 74, 0, 1)
        if abs(x - (340 - 10 * np.sin(tt * 3.0) - 34 * tt ** 2)) < 3 + 62 * tt ** 1.6 + 2:
            continue
        h_ = r.uniform(3, 11) * (0.5 + (yb - 290) / 60)
        a_ = r.normal(0.1, 0.3)
        segs.append([(x, yb), (x + np.sin(a_) * h_, yb - np.cos(a_) * h_)])
    gm = cv.lines(segs, 1.0)
    cv.put(gm, C('night.1'))
    tips = []
    for sg in segs[::4]:
        (x0, y0), (x1, y1) = sg
        tips.append([(x1 - (x1 - x0) * 0.3, y1 - (y1 - y0) * 0.3), (x1, y1)])
    cv.put(cv.lines(tips, 1.0) * 0.85, C('night.3'))
    cv.fog(smooth(330, 362, Y) * 0.45, C('night.0'))


def details(g: pix.Grid, windows):
    r = np.random.default_rng(5)
    for (x, y, ri) in windows:
        x, y = int(x), int(y)
        if r.random() < 0.3 or not g.get(x, y).startswith(('night', 'violet')):
            continue
        c = ['gold.3', 'gold.4', 'gold.5'][ri]
        g.px(x, y, c)
        if ri == 2 and r.random() < 0.6:
            g.px(x, y + 1, 'gold.4')
    for (x, y) in [(451, 226), (452, 226), (451, 236), (466, 236), (472, 236)]:
        g.px(x, y, 'gold.4')
    # cathedral lancets glowing red, rose window
    for (x, y) in [(220, 132), (230, 132), (240, 132), (276, 132), (286, 132), (256, 108), (300, 120), (300, 140),
                   (330, 120), (334, 140), (342, 116), (342, 136), (296, 98), (338, 104)]:
        g.px(x, y, 'blood.5'); g.px(x, y + 1, 'blood.4'); g.px(x, y + 2, 'blood.3')
    for (dx, dy, c) in [(0, 0, 'blood.7'), (-1, 0, 'blood.5'), (1, 0, 'blood.5'), (0, -1, 'blood.5'), (0, 1, 'blood.5'),
                        (-1, -1, 'blood.3'), (1, 1, 'blood.3'), (1, -1, 'blood.3'), (-1, 1, 'blood.3')]:
        g.px(315 + dx, 115 + dy, c)
    # the lantern-bearer on the road, walking toward the gate (hooded cloak, staff, lantern in the right hand)
    fx, fy = 344, 312
    fig = ['...kk...',
           '..kkkk..',
           '..kkkk..',
           '..kkkkk.',
           '.kkkkkk.',
           '.kkkkkkk',
           '.kkkkkk.',
           '.kkkkkk.',
           'kkkkkkk.',
           'kkkkkkk.',
           '.kkkkk..',
           '.kk.kk..',
           '.k...k..']
    g.sprite(fx - 4, fy - 13, fig, {'k': 'night.0'})
    for (x, y) in [(fx - 1, fy - 13), (fx, fy - 13), (fx + 1, fy - 12), (fx + 2, fy - 9), (fx + 3, fy - 8)]:
        g.px(x, y, 'violet.3')
    g.vline(fx - 5, fy - 16, fy, 'rust.2')
    g.px(fx - 5, fy - 17, 'rust.3')
    lx, ly = fx + 4, fy - 6
    g.px(lx, ly - 2, 'night.0'); g.px(lx, ly - 1, 'gold.3'); g.px(lx, ly, 'gold.7'); g.px(lx + 1, ly, 'gold.6')
    g.px(lx, ly + 1, 'gold.5'); g.px(lx + 1, ly + 1, 'gold.4'); g.px(lx - 1, ly, 'gold.4')
    for (dx, dy, c) in [(-4, 1, 'rust.3'), (-3, 1, 'rust.4'), (-2, 1, 'rust.4'), (-1, 1, 'rust.5'), (0, 1, 'rust.5'), (1, 1, 'rust.5'),
                        (2, 1, 'rust.6'), (3, 1, 'rust.6'), (4, 1, 'rust.7'), (5, 1, 'rust.6'), (6, 1, 'rust.5'), (7, 1, 'rust.4'),
                        (8, 1, 'rust.3'), (1, 2, 'rust.3'), (2, 2, 'rust.4'), (3, 2, 'rust.5'), (4, 2, 'rust.5'), (5, 2, 'rust.4'),
                        (6, 2, 'rust.3'), (5, 0, 'rust.5'), (6, 0, 'rust.4'), (7, 0, 'rust.3'), (6, -1, 'rust.3'), (2, 3, 'rust.3'),
                        (3, 3, 'rust.3'), (4, 3, 'rust.3')]:
        g.px(fx + dx, fy + dy, c)
    g.px(fx + 3, fy - 7, 'rust.4'); g.px(fx + 3, fy - 5, 'rust.3')  # cloak edge lit by the lantern
    # crows: two over the crag, two on the gibbet arm
    for (x, y) in [(214, 64), (226, 56), (232, 66), (160, 84)]:
        g.px(x - 2, y - 1, 'night.0'); g.px(x - 1, y, 'night.0'); g.px(x, y, 'night.0'); g.px(x + 1, y, 'night.0'); g.px(x + 2, y - 1, 'night.0')
    for (x, y) in [(132, 100), (150, 101)]:
        g.sprite(x, y - 3, ['.kk.', 'kkkk', '.kk.', '.k..'], {'k': 'night.0'})
    # a handful of stars in the dark top-left sky
    r2 = np.random.default_rng(12)
    for _ in range(30):
        x, y = int(r2.uniform(5, 260)), int(r2.uniform(3, 70))
        if g.get(x, y) in ('night.1', 'night.0', 'violet.1', 'night.2'):
            g.px(x, y, 'stone.5' if r2.random() < 0.7 else 'night.7')


def main():
    os.makedirs(os.path.join(OUT, 'thumbs'), exist_ok=True)
    thumb()
    cv = pix.Canvas(bg='night.1')
    skycol, G = sky(cv)
    moon(cv)
    clouds(cv, skycol, G)
    cv.glow(MOON[0], MOON[1], MOON[2] * 2.0, 'blood.5', k=0.25, power=2.5, dither=0.8)
    far_land(cv)
    # far_hills(cv)  (superseded by far_land)
    crag_and_cathedral(cv)
    fog_band(cv, skycol)
    windows = village(cv)
    smoke(cv)
    road(cv)
    knoll_and_gibbet(cv)
    dead_tree(cv)
    graves_and_heath(cv)
    ind, d = pix.finish(cv)
    g = pix.Grid(ind)
    details(g, windows)
    pix.save(g.ind, NAME)


if __name__ == '__main__':
    main()
