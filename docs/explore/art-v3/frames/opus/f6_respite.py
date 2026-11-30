"""Frame 6 — respite: the chapel of ex-votos on the gibbet road, a campfire, the cold night in the doorway.

A roofless wayside chapel outside Gravenhold. The left wall is hung with wax offerings on strings — arms, legs,
hearts, eyes, hands ("the body as an offering") — over a ledge of candles; the hero (the sexton: a candle on the
hat brim, a spade) sits with his back to us by the fire; through the pointed doorway the cold blue night: mist,
leaning graves, the far spire. Warm near light against a cold far one.

Native 640x360, master palette. Technique: rt.py room (walls, floor, a doorway cut, a broken vault open to the
sky) lit by the fire and the candles, a cold key through the doorway and the broken roof (visibility-tested), the
night outside as a painted backdrop looked up by ray direction; ex-votos painted as small lit volumes at projected
positions; the seated figure from figs.py. Refs: 12 (campfire, figure from behind, warm vs cool), 02 (the warm
lantern pool against the cold far end), 13 (graves and a far spire in mist).
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import figs  # noqa: E402
import pix  # noqa: E402
import rt  # noqa: E402
from pix import C, smooth  # noqa: E402

OUT = os.path.dirname(os.path.abspath(__file__))
NAME = '06-respite-ex-voto-chapel'

FLOOR, WALL, BACK, VAULT, LEDGE = range(5)
HW = 2.3
ZB = 6.0
WALL_H = 3.4
EYE = (1.05, 0.95, -0.6)
YAW = -0.24
FIRE = np.array([0.05, 0.3, 2.1])
MOON_DIR = rt.norm(np.array([0.25, -0.55, -1.0]))  # cold light pouring in through the door toward us


def thumb():
    pix.value_thumb(os.path.join(OUT, 'thumbs', '06-thumb.png'), [
        (30, [(0, 0), (640, 0), (640, 360), (0, 360)]),
        (80, [(0, 40), (230, 90), (230, 290), (0, 330)]),  # warm-lit ex-voto wall
        (130, [(330, 110), (420, 110), (420, 270), (330, 270)]),  # the cold doorway
        (90, [(250, 270), (520, 270), (600, 360), (200, 360)]),  # cold patch + warm floor
        (220, [(250, 260), (300, 260), (300, 320), (250, 320)]),  # fire
        (12, [(470, 200), (600, 200), (620, 360), (450, 360)]),  # seated figure (dark, rim lit)
    ])


def door_cut(x, y):
    """Pointed doorway in the back wall, and a broken patch high up."""
    w = 0.62
    spring = 1.75
    rise = 0.95
    e = (rise * rise - w * w) / (2 * w)
    R = w + e
    dx = x - 0.55
    door = (np.abs(dx) < w) & (y >= 0) & ((y < spring) | (((np.abs(dx) + e) ** 2 + np.maximum(0, y - spring) ** 2) < R * R))
    breach = (pix.fbm(x * 1.5, y * 1.5, 3, 5) + smooth(2.6, 3.6, y) * 0.45 + smooth(0.5, 2.0, x) * 0.15) > 1.02
    return door | breach


def vault_cut(x, z):
    return (pix.fbm(x * 0.7, z * 0.7, 3, 9) * 0.6 + 0.6 * np.exp(-((x - 0.6) ** 2 + (z - 4.2) ** 2) / 2.2)) > 0.72


def build():
    sc = rt.Scene()
    sc.plane(1, 0.0, (-HW - 1, -2), (HW + 1, ZB + 6), FLOOR)
    ragged = lambda y, z: y > WALL_H + 0.6 * pix.fbm(z * 1.3, 0 * z, 3, 4) - 0.2 + 0.5 * np.sin(z * 0.8) ** 2 - 0.9 * smooth(3.0, 6.0, z)
    sc.plane(0, -HW, (0, -2), (WALL_H + 1.0, ZB), WALL, cut=ragged)
    sc.plane(0, HW, (0, -2), (WALL_H + 1.0, ZB), WALL, cut=ragged)
    sc.plane(2, ZB, (-HW, 0), (HW, WALL_H + 1.4), BACK,
             cut=lambda x, y: door_cut(x, y) | (y > WALL_H - 0.3 - 0.9 * pix.fbm(x * 1.4, 0 * x, 3, 6) - 0.25 * np.abs(x - 0.4)))
    sc.box((-HW, 0.0, 0.4), (-HW + 0.16, 0.7, ZB - 0.2), LEDGE)  # the offering ledge along the left wall
    return sc


def outside(D):
    """The night beyond the doorway: deep blue sky, a pale moon, mist, graves, a spire, as seen along D."""
    az = np.arctan2(D[..., 0], D[..., 2])
    el = np.arcsin(np.clip(D[..., 1], -1, 1))
    sky = pix.lut(pix.ramp_lin(['night.4', 'night.3', 'night.2', 'night.1']), np.clip(el * 2.2 + 0.25, 0, 1))
    mx, my = 0.12, 0.3
    dm = np.hypot(az - mx, el - my)
    sky = sky + (np.exp(-dm / 0.12) * 0.35)[..., None] * C('night.7')
    moon = dm < 0.045
    sky = np.where(moon[..., None], C('night.9') * 1.0, sky)
    # clouds lit on the moon side
    cl = pix.fbm(az * 6, el * 16, 4, 3)
    clm = smooth(0.58, 0.6, cl) * (el > 0.12)
    sky = sky * (1 - clm[..., None]) + C('night.3') * clm[..., None] * (1 + 0.6 * np.exp(-dm / 0.15))[..., None]
    # far spire and roofs (flat value), mist band, near graves and a dead tree (dark)
    hz = 0.02
    spire = (np.abs(az + 0.06) < 0.012 * np.clip((0.2 - el) / 0.2, 0, 1) + 0.004) & (el < 0.2) & (el > hz)
    roofs = (el < hz + 0.03 + 0.025 * np.abs(np.sin(az * 40))) & (el > hz - 0.1)
    far = spire | roofs
    sky = np.where(far[..., None], C('night.3'), sky)
    mist = np.exp(-np.abs(el - hz) / 0.04)
    sky = sky * (1 - 0.6 * mist[..., None]) + C('night.5') * (0.6 * mist)[..., None]
    graves = np.zeros(az.shape, bool)
    for gx, gh, gw in [(-0.12, 0.06, 0.02), (0.02, 0.045, 0.016), (0.2, 0.07, 0.022), (0.3, 0.04, 0.018), (-0.25, 0.05, 0.02)]:
        graves |= (np.abs(az - gx) < gw) & (el < hz - 0.04 + gh) & (el > hz - 0.2)
        graves |= (np.abs(az - gx) < gw * 1.8) & (np.abs(el - (hz - 0.04 + gh * 0.7)) < 0.006)
    ground = el < hz - 0.04
    sky = np.where(ground[..., None], pix.lut(pix.ramp_lin(['night.1', 'night.2', 'night.3']), np.clip((el - hz + 0.3) * 3, 0, 1)), sky)
    sky = np.where(graves[..., None], C('night.1'), sky)
    return sky


def albedo(G):
    M, uv, P = G['mat'], G['uv'], G['P']
    u, v = uv[..., 0], uv[..., 1]
    row = np.floor(v / 0.3)
    uu = u / 0.42 + 0.5 * (row % 2)
    bid = pix.hash01(np.floor(uu).astype(np.int64), row.astype(np.int64), 3)
    mort = (np.minimum(uu % 1, 1 - uu % 1) * 0.42 < 0.025) | (np.minimum((v / 0.3) % 1, 1 - (v / 0.3) % 1) * 0.3 < 0.02)
    big = pix.fbm(u * 0.6, v * 0.6, 3, 11)
    sv = 0.5 + 0.12 * (bid - 0.5) - 0.09 * mort + 0.3 * (big - 0.5) + 0.08 * (pix.fbm(u * 6, v * 6, 2, 12) - 0.5)
    stone = pix.lut(pix.ramp_lin(['stone.2', 'stone.4', 'stone.5', 'stone.7', 'bone.3']), sv)
    # soot above the fire, wax drips under the ledge
    col = np.where(np.isin(M, [WALL, BACK])[..., None], stone, 0.0)
    x, z = P[..., 0], P[..., 2]
    F1, F2, cid, _, _ = pix.worley(x / 0.45, z / 0.45, 6)
    gap = smooth(0.0, 0.08, F2 - F1)
    fl = pix.lut(pix.ramp_lin(['stone.1', 'stone.3', 'stone.4', 'stone.6']), 0.25 + 0.4 * gap * (0.6 + 0.4 * cid) + 0.15 * (pix.fbm(x * 4, z * 4, 2, 4) - 0.5))
    moss = smooth(0.62, 0.68, pix.fbm(x * 2, z * 2, 3, 8)) * (1 - gap)
    fl = fl * (1 - moss[..., None]) + C('sick.2') * moss[..., None]
    col = np.where((M == FLOOR)[..., None], fl, col)
    col = np.where((M == VAULT)[..., None], pix.lut(pix.ramp_lin(['stone.1', 'stone.3', 'stone.4']), 0.5 + 0.3 * (pix.fbm(u * 3, v * 3, 2, 5) - 0.5)), col)
    wax = smooth(0.5, 0.65, pix.fbm(u * 6, v * 1.5, 3, 21)) * (P[..., 1] > 0.85)
    led = pix.lut(pix.ramp_lin(['stone.3', 'stone.5', 'stone.6', 'bone.3']), 0.45 + 0.35 * (pix.fbm(u * 5, v * 5, 2, 9) - 0.5))
    drips = (pix.fbm(u * 14, v * 2, 2, 22) > 0.6) & (P[..., 1] > 0.35)
    led = np.where(drips[..., None], C('bone.4'), led)
    led = np.where(wax[..., None] > 0.5, C('bone.4'), led)
    col = np.where((M == LEDGE)[..., None], led, col)
    return col


def door_visible(P):
    """Cold light through the doorway (and the breach): trace toward the moon to the back wall plane."""
    l = -MOON_DIR
    t = (ZB - P[..., 2]) / (l[2] + 1e-9)
    x = P[..., 0] + l[0] * t
    y = P[..., 1] + l[1] * t
    return (t > 0) & door_cut(x, y)


CANDLES = [(-HW + 0.1, 0.71, z) for z in (0.9, 1.15, 1.5, 1.9, 2.0, 2.6, 3.1, 3.3, 3.9, 4.5, 4.7, 5.3)]


def render(cv):
    cam = rt.Camera(cv, EYE, yaw=YAW, pitch=0.06, cy=186)
    sc = build()
    G = sc.trace(cam.O, cam.D)
    P, N = G['P'], G['N']
    alb = albedo(G)
    amb = np.array([0.1, 0.11, 0.2])
    lit = np.broadcast_to(amb, P.shape).copy()
    flick = 1.0
    lit += rt.point_light(G, FIRE, np.array([1.0, 0.55, 0.22]), k=9.0 * flick, radius=1.7, wrap=0.15)
    lit += rt.point_light(G, FIRE, np.array([0.9, 0.42, 0.16]), k=2.2, radius=5.0, wrap=0.3)
    for c in CANDLES:
        lit += rt.point_light(G, c, np.array([1.0, 0.6, 0.25]), k=0.35, radius=0.35, wrap=0.1)
    vis = door_visible(P)
    ndl = np.clip((N * -MOON_DIR).sum(-1), 0, 1)
    lit += (vis * ndl * 2.4)[..., None] * np.array([0.5, 0.7, 1.0])
    lit += (np.clip(P[..., 1] / (WALL_H + 1), 0, 1) ** 2 * 0.12)[..., None] * np.array([0.4, 0.55, 0.85])  # sky light on the high stones
    lit *= (1.0 - 0.45 * smooth(1.8, 3.6, P[..., 1]))[..., None]  # the tops of the walls fall into the dark
    col = alb * lit
    # the near frame is the darkest, calmest plane (except where the fire reaches it)
    fire_d = np.linalg.norm(P - FIRE, axis=-1)
    col = col * (0.55 + 0.45 * np.maximum(smooth(2.0, 5.0, G['t']), smooth(2.2, 1.0, fire_d)))[..., None]
    out = G['t'] >= rt.INF / 2
    col = np.where(out[..., None], outside(cam.D), col)
    t = np.where(out, 30.0, G['t'])
    f = (1 - np.exp(-t / 9.0)) * 0.3
    fc = np.broadcast_to(C('night.2'), col.shape)
    col = np.where(out[..., None], col, col * (1 - f[..., None]) + fc * f[..., None])
    # cold haze pouring in through the door
    acc = np.zeros(t.shape)
    steps = 40
    tm = np.minimum(t, 9.0)
    for i in range(steps):
        Q = cam.O + cam.D * ((i + 0.5) / steps * tm)[..., None]
        acc += door_visible(Q) * (Q[..., 2] < ZB) * (Q[..., 2] > 3.0) * (tm / steps)
    col += (acc * 0.012)[..., None] * np.array([0.4, 0.55, 0.85])
    # the fire's glow in the air
    fx, fy, _ = cam.project(FIRE)
    cv.rgb = col
    cv.dith = np.clip(acc * 0.4 + out * 0.6, 0, 1)
    cv.glow(fx, fy - 10, 150, 'gold.3', k=0.08, power=2.6, dither=0.6)
    return cam, G


# ---------------------------------------------------------------------------------------------------------------
# offerings

WAX = ['rust.1', 'rust.2', 'bone.1', 'bone.2', 'bone.3', 'bone.4', 'bone.5', 'bone.6']
SILVER = ['night.1', 'steel.2', 'steel.3', 'steel.5', 'steel.6', 'steel.7']


def exvotos(cv, cam):
    """Strings along the left wall with wax and silver offerings hanging from them, lit by the fire."""
    rng = np.random.default_rng(11)
    items = []
    for (y, z0, z1) in [(2.55, 0.2, 5.4), (1.9, 0.1, 5.4), (1.3, 0.3, 5.2)]:
        pts = []
        for z in np.linspace(z0, z1, 24):
            sag = 0.08 * np.sin((z - z0) / (z1 - z0) * np.pi * 3) ** 2
            pts.append(cam.project((-HW + 0.06, y - sag, z))[:2])
        cv.put(cv.lines([pts], 0.8), C('rust.1'))
        z = z0 + 0.25
        while z < z1 - 0.1:
            kind = rng.choice(['arm', 'leg', 'heart', 'eye', 'hand', 'heart', 'leg'])
            items.append((kind, y - 0.08 * np.sin((z - z0) / (z1 - z0) * np.pi * 3) ** 2, z, rng.random() < 0.25, rng.uniform(-0.3, 0.3)))
            z += rng.uniform(0.34, 0.5)
    items.sort(key=lambda it: -it[2])  # far first
    glints = []
    for kind, y, z, silver, tilt in items:
        x0, y0, d = cam.project((-HW + 0.07, y, z))
        k = cam.f / d  # px per unit
        s = k * 0.32  # offering size
        dist_fire = np.linalg.norm(np.array([-HW, y, z]) - FIRE)
        warm = np.clip(1.4 - dist_fire / 2.6, 0.15, 1.0)
        ramp = SILVER if silver else WAX
        Lw = [((0.8, 0.5, 0.6), 0.75 * warm), ((0.2, -0.8, 0.5), 0.1)]
        cv.put(cv.lines([[(x0, y0), (x0, y0 + s * 0.25)]], 0.7), C('rust.0'))
        cy = y0 + s * 0.25
        parts = []
        if kind == 'heart':
            a = pix.blob(cv, x0 - s * 0.16, cy + s * 0.32, s * 0.2, s * 0.22)
            b = pix.blob(cv, x0 + s * 0.16, cy + s * 0.32, s * 0.2, s * 0.22)
            tip = cv.poly([(x0 - s * 0.34, cy + s * 0.4), (x0 + s * 0.34, cy + s * 0.4), (x0, cy + s * 0.95)])
            m = np.clip(a[0] + b[0] + tip, 0, 1)
            _, n = pix.volume(m, cv.s, radius=max(1.0, s * 0.25))
            parts.append((m, n))
        elif kind == 'eye':
            m, n = pix.blob(cv, x0, cy + s * 0.35, s * 0.42, s * 0.24)
            parts.append((m, n))
        elif kind == 'leg':
            m1, n1 = pix.capsule(cv, (x0, cy + s * 0.1), (x0 + s * 0.05, cy + s * 0.75), s * 0.13, s * 0.09)
            m2, n2 = pix.capsule(cv, (x0 + s * 0.05, cy + s * 0.75), (x0 + s * 0.28, cy + s * 0.82), s * 0.08, s * 0.07)
            parts += [(m1, n1), (m2, n2)]
        elif kind == 'arm':
            m1, n1 = pix.capsule(cv, (x0, cy + s * 0.1), (x0 - s * 0.04, cy + s * 0.7), s * 0.1, s * 0.08)
            m2, n2 = pix.blob(cv, x0 - s * 0.05, cy + s * 0.82, s * 0.1, s * 0.13)
            parts += [(m1, n1), (m2, n2)]
        else:  # hand, fingers down
            m1, n1 = pix.blob(cv, x0, cy + s * 0.3, s * 0.16, s * 0.2)
            parts.append((m1, n1))
            for j in range(4):
                mj, nj = pix.capsule(cv, (x0 - s * 0.12 + j * s * 0.08, cy + s * 0.42), (x0 - s * 0.13 + j * s * 0.085, cy + s * 0.7), s * 0.035, s * 0.03)
                parts.append((mj, nj))
        for m, n in parts:
            v = pix.lit_value(n, Lw, 0.08)
            cv.put(m, pix.lut(pix.ramp_lin(ramp), np.round(np.clip(v, 0, 1) * 6) / 6))
        if kind == 'eye':
            ix, iy = x0 + s * 0.04, cy + s * 0.35
            cv.put(cv.ellipse(ix, iy, s * 0.13 + 0.4, s * 0.13 + 0.4), C('teal.3' if not silver else 'night.2'))
            cv.put(cv.ellipse(ix, iy, s * 0.05 + 0.3, s * 0.05 + 0.3), C('night.0'))
        if kind == 'heart' and not silver:
            cv.put(cv.ellipse(x0, cy + s * 0.5, s * 0.08 + 0.3, s * 0.1 + 0.3), C('blood.4'))  # a painted wound
        glints.append((x0 + s * 0.15, cy + s * 0.3, silver))
    return glints


def candles(cv, cam):
    flames = []
    for (x, y, z) in CANDLES:
        cx, cy, d = cam.project((x, y, z))
        k = cam.f / d
        h = k * (0.08 + 0.06 * ((z * 7) % 1))
        w = max(0.8, k * 0.018)
        m = cv.rect(cx - w, cy - h, cx + w, cy)
        cv.put(m, C('bone.5'))
        cv.put(pix.edge_toward(m, 1, 0, cv.s, 0.8) * m, C('bone.3'))
        flames.append((cx, cy - h))
        cv.glow(cx, cy - h - 1, min(14, 0.1 * k + 4), 'gold.4', k=0.3, power=2.0, dither=0.8)
    return flames


def fire(cv, cam):
    X, Y = cv.X, cv.Y
    fx, fy, d = cam.project(FIRE)
    k = cam.f / d
    gy = cam.project((FIRE[0], 0.0, FIRE[2]))[1]
    # stone ring and logs
    stones = []
    for j in range(9):
        a = j / 9 * 2 * np.pi
        sx, sy, sd = cam.project((FIRE[0] + np.cos(a) * 0.32, 0.04, FIRE[2] + np.sin(a) * 0.32))
        stones.append(pix.blob(cv, sx, sy, k * 0.07, k * 0.045))
    for m, n in stones:
        v = pix.lit_value(n, [((0.0, -1.0, 0.5), 0.8)], 0.08)
        cv.put(m, pix.lut(pix.ramp_lin(['stone.1', 'stone.3', 'rust.3', 'rust.5', 'gold.4']), np.round(np.clip(v, 0, 1) * 5) / 5))
    for (a0, a1) in [((-0.25, 0.05, -0.1), (0.2, 0.12, 0.1)), ((0.22, 0.05, -0.12), (-0.15, 0.14, 0.12)), ((0.0, 0.05, 0.25), (0.05, 0.16, -0.2))]:
        p0 = cam.project(FIRE + np.array([a0[0], a0[1] - 0.3, a0[2]]))
        p1 = cam.project(FIRE + np.array([a1[0], a1[1] - 0.3, a1[2]]))
        m, n = pix.capsule(cv, p0[:2], p1[:2], k * 0.05, k * 0.045)
        v = pix.lit_value(n, [((0.0, -1.0, 0.5), 0.6)], 0.05)
        cv.put(m, pix.lut(pix.ramp_lin(['night.0', 'rust.0', 'rust.1', 'gold.2', 'gold.4']), np.round(np.clip(v, 0, 1) * 4) / 4))
        cv.put(m * smooth(0.6, 0.7, pix.fbm(X / 2, Y / 2, 2, 5)), C('gold.5'))  # embers in the bark
    # the flames: tongues from a noise field, hot core
    fb = gy - k * 0.12
    hgt = k * 0.62
    n1 = pix.fbm(X / 5.0, (Y - fb) / 8.0 + 3, 4, 7)
    rel = (fb - Y) / hgt
    width = k * 0.26 * (1 - np.clip(rel, 0, 1)) ** 0.8
    shape = np.abs(X - fx - 4 * np.sin(rel * 5)) / (width + 1e-3) + (n1 - 0.5) * 1.3 + rel * 0.3
    flame = smooth(1.0, 0.85, shape) * (rel > -0.08) * (rel < 1.0)
    heat = np.clip(1.0 - shape * 0.8 - rel * 0.6, 0, 1)
    cv.put(flame, pix.lut(pix.ramp_lin(['gold.3', 'gold.4', 'gold.5', 'gold.6', 'gold.7', 'bone.7']), np.round(heat * 5) / 5), protect=1)
    cv.glow(fx, fb - hgt * 0.3, k * 0.5, 'gold.5', k=0.25, power=2.4, dither=0.7)
    # sparks rising
    rng = np.random.default_rng(3)
    sparks = [(fx + rng.normal(0, 10) + (fb - hgt - y) * 0.1, y) for y in rng.uniform(fb - hgt * 2.6, fb - hgt * 0.8, 18)]
    return sparks


def sexton(cv):
    """The hero, seated, from behind: hooded coat, a wide hat with a candle stub on the brim, a spade by him."""
    f = figs.Fig(cv, 540, 366, 210, key=(-0.9, 0.1, 0.4), key_k=0.75, rim=(-1.0, -0.3), rimcol='gold.5', amb=0.05)
    f.terminator = 0.52  # the fire, low on his left, draws a hard line down the coat
    X, Y = cv.X, cv.Y
    COAT = ['night.0', 'night.1', 'stone.1', 'rust.1', 'rust.2', 'rust.3', 'rust.4']
    # the spade leaning against the right wall
    m, n = f.cap((0.38, 0.0), (0.27, 0.95), 0.016, 0.014)
    f.shade(m, ['night.0', 'rust.0', 'rust.1', 'rust.3'], n=n)
    blade = f.poly([(0.36, 0.02), (0.44, 0.0), (0.45, -0.1), (0.36, -0.1)])
    f.shade(blade, ['night.0', 'steel.1', 'steel.2', 'steel.4'], radius=0.02)
    m, n = f.cap((0.25, 0.95), (0.31, 0.96), 0.014, 0.014)
    f.shade(m, ['night.0', 'rust.0', 'rust.1', 'rust.3'], n=n)
    # the coat: broad seated mass, folds, a satchel strap
    coat = f.poly([(-0.42, 0.0), (-0.4, 0.2), (-0.33, 0.42), (-0.26, 0.56), (-0.12, 0.62), (0.06, 0.62), (0.2, 0.55), (0.28, 0.4),
                   (0.33, 0.2), (0.36, 0.0)])
    f.shade(coat, COAT, radius=0.16, extra=f.folds(0.3, 0.16, 9, 0.05) + 0.03 * (pix.fbm(X / 4, Y / 6, 2, 4) - 0.5), steps=6)
    strap = cv.lines([[f.P(-0.24, 0.55), f.P(0.24, 0.18)]], 0.02 * f.h)
    f.flat(strap * coat, 'rust.1')
    f.flat(pix.edge_toward(strap * coat, -0.6, -0.8, cv.s, 1.0) * coat, 'rust.3')
    # the hood down on the shoulders and the hat: a wide brim, a low crown, a candle stub on the brim
    hood = f.poly([(-0.2, 0.56), (-0.16, 0.66), (-0.06, 0.7), (0.06, 0.69), (0.14, 0.64), (0.17, 0.56)])
    f.shade(hood, COAT, radius=0.04)
    head = f.blob((-0.02, 0.73), 0.075, 0.08)
    f.shade(head[0], COAT, n=head[1])
    brim = f.blob((-0.02, 0.775), 0.2, 0.045, 0.06)
    f.shade(brim[0], ['night.0', 'night.1', 'stone.1', 'stone.2', 'rust.2', 'rust.3'], n=brim[1])
    crown = f.poly([(-0.1, 0.79), (-0.09, 0.88), (0.06, 0.9), (0.075, 0.79)])
    f.shade(crown, ['night.0', 'night.1', 'stone.1', 'stone.2', 'rust.2'], radius=0.03)
    band = f.poly([(-0.1, 0.79), (0.075, 0.79), (0.075, 0.81), (-0.1, 0.81)]) * crown
    f.flat(band, 'rust.1')
    candle = f.poly([(-0.17, 0.79), (-0.15, 0.79), (-0.15, 0.85), (-0.17, 0.85)])
    f.shade(candle, WAX, radius=0.01, rim=False)
    wick = f.P(-0.16, 0.86)
    f.shadow(0.45, 0.5)
    return wick


def main():
    thumb()
    cv = pix.Canvas()
    cam, G = render(cv)
    glints = exvotos(cv, cam)
    flames = candles(cv, cam)
    sparks = fire(cv, cam)
    wick = sexton(cv)
    cv.glow(wick[0], wick[1] - 2, 10, 'gold.4', k=0.3, power=2.0, dither=0.8)
    ind, d = pix.finish(cv, dark_cut=(13.0, 17.0))
    g = pix.Grid(ind)
    for (x, y) in flames:
        x, y = int(round(x)), int(round(y))
        g.px(x, y - 1, 'gold.6'); g.px(x, y - 2, 'gold.7'); g.px(x, y - 3, 'gold.5')
    for (x, y) in sparks:
        g.px(x, y, 'gold.6' if y % 3 else 'gold.7')
    for (x, y, silver) in glints:
        g.px(x, y, 'steel.8' if silver else 'bone.7')
    x, y = int(round(wick[0])), int(round(wick[1]))
    g.px(x, y - 1, 'gold.6'); g.px(x, y - 2, 'gold.7'); g.px(x, y - 3, 'gold.5'); g.px(x, y, 'night.0')
    pix.save(g.ind, NAME)


if __name__ == '__main__':
    main()
