"""Frame 4 — battle: the nave of the Crimson Cathedral.

Four enemies at the game's four rank distances (194 / 130 / 83 / 65 px): a blood cultist lunging with a sickle
knife (rank 1), an executioner shouldering a cleaver-axe (rank 2), a flagellant zealot in a bell helm whipping
(rank 3), the crimson priest at the altar raising the chalice (rank 4). The far plane is the apse: three red
lancets and a rose burning behind the altar; a cold moon shaft crosses the mid-ground; the hero's torch (left)
and flanged mace (right) rise from the HUD. HUD bands (y 0-16, 290-360) are plain dark iron strips.

Native 640x360, master palette. Technique: rt.py nave (piers, arcades, vault, emissive stained glass behind
lancet/rose holes, a carpet, banners, an altar) + figs.py painted figures lit by the torch with a red rim from
the apse, depth fog per rank, contact shadows, then the view models and the HUD strips.
Refs: 01 / Mournfall (enemies at ranks, emissive on the axis, fidelity hierarchy), 11 (candle-lit hall, enemy
lit by its own and the scene's light), 06 (a red glow in the far opening).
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
NAME = '04-battle-crimson-nave'

FLOOR, WALL, PIER, VAULT, ENDW, GLASS, ALTAR, BANNER, CLOTH = range(9)
HW = 3.2
SPRING = 5.8
APEX = 8.8
ZE = 17.0
BAY = 2.5
EYE = (0.0, 0.5, 0.0)
HORIZON = 172
TORCH = np.array([-0.42, 0.42, 0.35])
ALTAR_Z = 15.2
SHAFT_WIN = (6.6, 7.1, 4.1, 5.2)  # z0, z1, y0, y1 of the clerestory window on the right wall
SHAFT_DIR = rt.norm(np.array([-0.62, -0.75, -0.25]))  # light travels left, down, slightly away


def thumb():
    pix.value_thumb(os.path.join(OUT, 'thumbs', '04-thumb.png'), [
        (30, [(0, 16), (640, 16), (640, 290), (0, 290)]),
        (150, [(295, 60), (345, 60), (345, 165), (295, 165)]),  # red lancets / rose (lit far plane)
        (90, [(380, 40), (420, 40), (300, 290), (250, 290)]),  # cold shaft
        (70, [(170, 92), (310, 92), (310, 286), (170, 286)]),  # cultist rank 1 (lit by the torch)
        (55, [(360, 110), (440, 110), (440, 241), (360, 241)]),  # executioner
        (45, [(255, 140), (300, 140), (300, 221), (255, 221)]),  # zealot
        (60, [(320, 145), (342, 145), (342, 210), (320, 210)]),  # priest
        (15, [(0, 0), (640, 0), (640, 16), (0, 16)]),
        (15, [(0, 290), (640, 290), (640, 360), (0, 360)]),
        (110, [(40, 180), (120, 180), (120, 290), (40, 290)]),  # torch
    ])


def pointed(zz, y, w, spring, rise):
    e = (rise * rise - w * w) / (2 * w)
    R = w + e
    return (np.abs(zz) < w) & (y >= 0) & ((y < spring) | (((np.abs(zz) + e) ** 2 + np.maximum(0, y - spring) ** 2) < R * R))


def arcade_cut(z, y):
    zz = (z - 1.0) % BAY - BAY / 2
    inb = (z > 1.0) & (z < ZE - 1)
    arch = pointed(zz, y, BAY / 2 - 0.4, 2.8, 1.5)
    lanc = pointed(zz, y - 4.1, 0.3, 0.9, 0.4)
    return inb & (arch | lanc)


def apse_cut(x, y):
    lancets = pointed(x, y - 1.4, 0.36, 2.6, 0.5) | pointed(x - 1.15, y - 1.7, 0.3, 2.0, 0.42) | pointed(x + 1.15, y - 1.7, 0.3, 2.0, 0.42)
    rose = np.hypot(x, y - 5.6) < 1.05
    return lancets | rose


def banner_cut(x, y, x0, x1, ytop, ybot):
    """Hole everywhere but the banner (swallowtail bottom)."""
    w = x1 - x0
    u = (x - x0) / w
    tail = ybot + 0.35 * (1 - np.abs(u - 0.5) * 2)
    return ~((u >= 0) & (u <= 1) & (y <= ytop) & (y >= tail))


def build():
    sc = rt.Scene()
    sc.plane(1, 0.0, (-HW - 2, -1), (HW + 2, ZE + 3), FLOOR)
    for s in (-1, 1):
        sc.plane(0, s * HW, (0, -1), (SPRING, ZE), WALL, cut=lambda y, z: arcade_cut(z, y))
        sc.plane(0, s * (HW + 2.2), (0, -1), (3.4, ZE), WALL)
        sc.plane(1, 3.4, (-HW - 2.2 if s < 0 else HW, -1), (-HW if s < 0 else HW + 2.2, ZE), VAULT)
        for k in range(7):
            z = 1.0 + k * BAY
            if z > ZE - 0.5:
                break
            sc.cyl(s * HW, z, 0.34, 0, SPRING + 0.2, PIER)
            sc.cyl(s * (HW - 0.3), z, 0.12, 0, SPRING + 0.8, PIER)
    # banners hanging in the arcade, facing the nave axis (z-planes)
    for (zb, s) in [(6.0, -1), (8.5, 1), (11.0, -1)]:
        x0, x1 = (s * 2.85, s * 2.2) if s < 0 else (2.2, 2.85)
        x0, x1 = min(x0, x1), max(x0, x1)
        sc.plane(2, zb, (x0, 2.0), (x1, 4.7), BANNER, cut=lambda x, y, x0=x0, x1=x1: banner_cut(x, y, x0, x1, 4.7, 2.0))
    sc.vault(HW, SPRING, APEX - SPRING, -1, ZE, VAULT)
    sc.plane(2, ZE, (-HW, 0), (HW, APEX), ENDW, cut=apse_cut)
    sc.plane(2, ZE + 0.35, (-HW, 0), (HW, APEX), GLASS)
    sc.box((-1.3, 0, ALTAR_Z - 0.45), (1.3, 0.95, ALTAR_Z + 0.45), ALTAR)
    sc.box((-1.5, 0, ALTAR_Z - 0.8), (1.5, 0.18, ALTAR_Z + 0.8), ALTAR)  # step
    return sc


def glass_col(P):
    """Stained glass: crimson panes in dark leading, a few gold and violet pieces, brighter at the centre."""
    x, y = P[..., 0], P[..., 1]
    F1, F2, cid, _, _ = pix.worley(x / 0.16, y / 0.2, 11)
    lead = (F2 - F1) < 0.1
    rose = np.hypot(x, y - 5.6)
    ang = np.arctan2(y - 5.6, x)
    spokes = (np.abs(((ang / (2 * np.pi) * 12) % 1.0) - 0.5) < 0.07) & (rose < 1.05)
    ring = np.abs(rose - 0.5) < 0.05
    v = 0.55 + 0.35 * cid - 0.25 * np.clip(rose - 0.2, 0, 1) * (rose < 1.1)
    col = pix.lut(pix.ramp_lin(['blood.3', 'blood.4', 'blood.5', 'blood.6', 'blood.7']), v)
    gold = (cid > 0.9)
    vio = (cid < 0.08)
    col = np.where(gold[..., None], C('gold.5'), col)
    col = np.where(vio[..., None], C('violet.4'), col)
    col = np.where((lead | spokes | ring)[..., None], C('blood.1'), col)
    centre = np.exp(-np.hypot(x, (y - 5.6)) / 0.4) * (rose < 1.05)
    col = col + (centre * 1.2)[..., None] * C('gold.6')
    return col * 2.2


def shaft_visible(P):
    l = -SHAFT_DIR
    t = (HW - P[..., 0]) / (l[0] + 1e-9)
    z = P[..., 2] + l[2] * t
    y = P[..., 1] + l[1] * t
    z0, z1, y0, y1 = SHAFT_WIN
    return (t > 0) & (z > z0) & (z < z1) & (y > y0) & (y < y1)


def albedo(G):
    M, uv, P, N = G['mat'], G['uv'], G['P'], G['N']
    u, v = uv[..., 0], uv[..., 1]
    col = np.zeros(P.shape)
    # dark stone (violet-grey), fine ashlar
    row = np.floor(v / 0.28)
    uu = u / 0.55 + 0.5 * (row % 2)
    bid = pix.hash01(np.floor(uu).astype(np.int64), row.astype(np.int64), 3)
    mort = (np.minimum(uu % 1, 1 - uu % 1) * 0.55 < 0.025) | (np.minimum((v / 0.28) % 1, 1 - (v / 0.28) % 1) * 0.28 < 0.02)
    big = pix.fbm(u * 0.4, v * 0.4, 3, 9)
    sv = 0.5 + 0.12 * (bid - 0.5) - 0.12 * mort + 0.25 * (big - 0.5)
    stone = pix.lut(pix.ramp_lin(['stone.3', 'stone.5', 'stone.6', 'stone.8', 'stone.9']), sv)
    col = np.where(np.isin(M, [WALL, ENDW])[..., None], stone, col)
    flute = np.abs(np.sin(u * np.pi / 0.18))
    col = np.where((M == PIER)[..., None], stone * (0.7 + 0.4 * flute)[..., None], col)
    # vault: ribs + webbing
    zb = (u - 1.0) / BAY
    fz = zb - np.round(zb)
    arc = v / 2.9
    rib = (np.abs(fz) < 0.035) | (np.abs(np.abs(fz) - np.abs((arc % 1.0) - 0.5)) < 0.03)
    web = pix.lut(pix.ramp_lin(['stone.3', 'stone.4', 'stone.6']), 0.5 + 0.3 * (pix.fbm(u * 3, v * 3, 3, 21) - 0.5))
    vault = np.where(rib[..., None], C('stone.8'), web)
    col = np.where((M == VAULT)[..., None], vault, col)
    # floor: black and red marble lozenges, a crimson runner down the axis with a gold border
    x, z = P[..., 0], P[..., 2]
    a = (x + z) / 0.7
    b = (x - z) / 0.7
    chk = ((np.floor(a) + np.floor(b)) % 2 == 0)
    marb = pix.fbm(x * 4, z * 4, 3, 5)
    fl = np.where(chk[..., None], pix.lut(pix.ramp_lin(['stone.1', 'stone.3', 'stone.5']), 0.4 + 0.5 * (marb - 0.5)),
                  pix.lut(pix.ramp_lin(['blood.0', 'blood.1', 'blood.3']), 0.4 + 0.5 * (marb - 0.5)))
    grout = (np.minimum(a % 1, 1 - a % 1) < 0.04) | (np.minimum(b % 1, 1 - b % 1) < 0.04)
    fl = np.where(grout[..., None], C('stone.0'), fl)
    runner = np.abs(x) < 0.7
    border = runner & (np.abs(np.abs(x) - 0.64) < 0.03)
    weave = 0.5 + 0.2 * np.sin(z * 60) * 0.3 + 0.25 * (pix.fbm(x * 8, z * 3, 2, 8) - 0.5)
    rc = pix.lut(pix.ramp_lin(['blood.0', 'blood.1', 'blood.2', 'blood.3']), weave)
    # motif: a gold lozenge every 1.5 units on the runner
    mot = (np.abs(x) * 1.2 + np.abs(((z + 0.5) % 1.0) - 0.5) * 0.9) < 0.12
    rc = np.where(mot[..., None], C('gold.3'), rc)
    fl = np.where(runner[..., None], rc, fl)
    fl = np.where(border[..., None], C('gold.3'), fl)
    col = np.where((M == FLOOR)[..., None], fl, col)
    # banners: crimson cloth, gold sigil (an open hand over a drop), dark fringe
    bu = (P[..., 0] - np.round(P[..., 0] / 3) * 3)
    by = P[..., 1]
    cloth = pix.lut(pix.ramp_lin(['blood.1', 'blood.3', 'blood.4', 'blood.5']), 0.55 + 0.25 * np.sin(P[..., 0] * 40) * 0.5)
    xc = np.where(P[..., 0] > 0, P[..., 0] - 2.525, P[..., 0] + 2.525)
    sig = (np.hypot(xc, by - 3.4) < 0.16) & ~(np.hypot(xc, by - 3.4) < 0.1)
    drop = (np.abs(xc) < 0.06 * (by - 3.0) / 0.3) & (by > 3.0) & (by < 3.3)
    cloth = np.where((sig | drop)[..., None], C('gold.4'), cloth)
    cloth = np.where((np.abs(by - 4.55) < 0.05)[..., None], C('gold.3'), cloth)
    col = np.where((M == BANNER)[..., None], cloth, col)
    # altar: stone block draped with a crimson cloth and a gold band
    alt = np.where((P[..., 1] > 0.55)[..., None], pix.lut(pix.ramp_lin(['blood.2', 'blood.4']), 0.5), C('stone.3'))
    alt = np.where((np.abs(P[..., 1] - 0.6) < 0.04)[..., None], C('gold.4'), alt)
    col = np.where((M == ALTAR)[..., None], alt, col)
    return col


def shade(G, D):
    P, N, M = G['P'], G['N'], G['mat']
    alb = albedo(G)
    amb = np.array([0.62, 0.45, 0.82])
    lit = np.broadcast_to(amb, P.shape).copy()
    lit *= (0.7 + 0.5 * np.clip(P[..., 1] / APEX, 0, 1))[..., None]
    # the apse glass lights the far nave red
    lit += rt.point_light(G, (0, 4.0, ZE - 3.0), np.array([1.6, 0.25, 0.2]), k=2.0, radius=6.0, wrap=0.4)
    lit += rt.point_light(G, (0, 6.0, ZE - 2.0), np.array([1.4, 0.4, 0.2]), k=1.0, radius=5.0, wrap=0.4)
    # sconces on every second pier
    for k in range(0, 6, 2):
        for s in (-1, 1):
            z = 1.0 + k * BAY + (BAY if s > 0 else 0)
            lit += rt.point_light(G, (s * (HW - 0.45), 2.6, z - 0.2), np.array([1.0, 0.55, 0.22]), k=2.2, radius=1.1, wrap=0.2)
    # altar candles
    for cx in (-1.0, -0.6, 0.6, 1.0):
        lit += rt.point_light(G, (cx, 1.25, ALTAR_Z - 0.5), np.array([1.0, 0.6, 0.25]), k=0.8, radius=0.9)
    # the hero's torch (near, warm)
    lit += rt.point_light(G, TORCH, np.array([1.0, 0.55, 0.22]), k=3.2, radius=1.6, wrap=0.2)
    # cold moon shaft from the right clerestory
    vis = shaft_visible(P)
    ndl = np.clip((N * -SHAFT_DIR).sum(-1), 0, 1)
    lit += (vis * ndl * 2.2)[..., None] * np.array([0.55, 0.75, 1.0])
    col = alb * lit
    gm = (M == GLASS)
    col = np.where(gm[..., None], glass_col(P), col)
    col = np.where((G['t'] >= rt.INF / 2)[..., None], C('night.0'), col)
    return col


def render(cv):
    cam = rt.Camera(cv, EYE, pitch=0.0, cy=HORIZON)
    sc = build()
    G = sc.trace(cam.O, cam.D)
    col = shade(G, cam.D)
    t = np.where(G['t'] < rt.INF / 2, G['t'], 40.0)
    # fog: violet, warmed and lifted toward the apse
    toward = np.exp(-np.hypot(cam.D[..., 0] * 6, (cam.D[..., 1] - 0.12) * 5))
    fc = pix.lut(pix.ramp_lin(['violet.2', 'violet.2', 'blood.3', 'blood.4']), 0.2 + 0.7 * toward)
    f = (1 - np.exp(-t / 16.0)) * 0.8
    emis = G['mat'] == GLASS
    f = np.where(emis, f * 0.3, f)
    col = col * (1 - f[..., None]) + fc * f[..., None]
    # moon shaft volume
    def dens(Q):
        # dust streaks along the beam, fading as it falls away from the window
        l = -SHAFT_DIR
        tt = (HW - Q[..., 0]) / l[0]
        wz = Q[..., 2] + l[2] * tt
        wy = Q[..., 1] + l[1] * tt
        streak = 0.3 + 0.7 * smooth(0.35, 0.7, pix.fbm(wz * 9.0, wy * 3.0, 2, 4))
        return streak * np.clip(1.0 - tt / 7.0, 0.15, 1.0)
    acc = np.zeros(t.shape)
    steps = 48
    tm = np.minimum(t, 20.0)
    for i in range(steps):
        tt = (i + 0.5) / steps * tm
        Q = cam.O + cam.D * tt[..., None]
        acc += shaft_visible(Q) * dens(Q) * (tm / steps)
    col += (acc * 0.09)[..., None] * np.array([0.35, 0.5, 0.75])
    # red bloom round the apse glass
    gx, gy, _ = cam.project((0, 4.0, ZE))
    bloom = np.exp(-np.hypot(cv.X - gx, (cv.Y - gy) * 0.8) / 45.0)
    col += (bloom * 0.1)[..., None] * C('blood.6')
    cv.rgb = col
    cv.dith = np.clip(acc * 0.3 + 0.5 * f * (t > 6) + bloom * 0.6, 0, 1)
    return cam, G


if __name__ == '__main__' and 'envonly' in sys.argv:
    cv = pix.Canvas()
    render(cv)
    ind, d = pix.finish(cv)
    pix.save(ind, NAME)
    sys.exit(0)


# ---------------------------------------------------------------------------------------------------------------
# the enemies (painted back to front)

ROBE = ['night.0', 'blood.0', 'blood.1', 'blood.2', 'blood.3', 'blood.4', 'blood.5', 'blood.6']
SKIN = ['night.1', 'flesh.0', 'flesh.1', 'flesh.2', 'flesh.3', 'flesh.4']
PALE = ['night.1', 'flesh.1', 'flesh.2', 'flesh.3', 'flesh.4', 'bone.6']
STEELR = ['steel.0', 'steel.1', 'steel.2', 'steel.4', 'steel.5', 'steel.7']
LEATH = ['night.0', 'rust.0', 'rust.1', 'rust.2', 'rust.3', 'rust.4']
IRON = ['night.0', 'steel.0', 'steel.1', 'steel.2', 'steel.3', 'steel.5']
GOLDR = ['gold.0', 'gold.1', 'gold.2', 'gold.3', 'gold.5', 'gold.6']
HOOD = ['night.0', 'night.1', 'violet.1', 'violet.2', 'stone.4', 'stone.6']


def priest(cv):
    f = figs.Fig(cv, 338, 210, 66, key=(-0.4, 0.2, 0.8), key_k=0.45, rim=(0.0, -1.0), rimcol='blood.6', amb=0.1,
                 fog=0.3, fogcol='blood.2')
    body = f.poly([(-0.2, 0.0), (-0.16, 0.45), (-0.13, 0.66), (0.13, 0.66), (0.16, 0.45), (0.2, 0.0)])
    f.shade(body, ROBE, radius=0.08, extra=f.folds(0.0, 0.05, 3, 0.14))
    band = f.poly([(-0.035, 0.0), (-0.03, 0.64), (0.03, 0.64), (0.035, 0.0)]) * body
    f.shade(band, GOLDR, radius=0.02, rim=False)
    f.flat(f.poly([(-0.12, 0.5), (0.12, 0.5), (0.12, 0.47), (-0.12, 0.47)]) * body, 'gold.3')
    for s in (-1, 1):
        m, n = f.cap((s * 0.12, 0.62), (s * 0.1, 0.92), 0.045, 0.035)
        f.shade(m, ROBE, n=n)
    mit = f.poly([(-0.08, 0.66), (-0.09, 0.8), (-0.03, 0.97), (0.0, 1.0), (0.03, 0.97), (0.09, 0.8), (0.08, 0.66)])
    f.shade(mit, ROBE, radius=0.03)
    f.flat(f.poly([(-0.006, 0.7), (-0.006, 0.97), (0.006, 0.97), (0.006, 0.7)]) * mit, 'gold.4')
    f.flat(f.cv.ellipse(*f.P(0.0, 0.73), 0.045 * f.h, 0.03 * f.h) * mit, 'night.0')  # face in shadow
    # the chalice raised above the head, glowing
    cup = f.poly([(-0.06, 1.0), (0.06, 1.0), (0.035, 0.95), (0.008, 0.93), (0.008, 0.88), (0.03, 0.86), (-0.03, 0.86),
                  (-0.008, 0.88), (-0.008, 0.93), (-0.035, 0.95)])
    f.shade(cup, GOLDR, radius=0.015, rim=False, key_k=0.8)
    x, y = f.P(0, 1.01)
    cv.glow(x, y, 16, 'blood.6', k=0.5, power=2.0, dither=0.8)
    f.shadow(0.3, 0.5)
    return f, (x, y)


def zealot(cv):
    f = figs.Fig(cv, 498, 221, 86, key=(-0.5, 0.1, 0.8), key_k=0.55, rim=(0.3, -1.0), rimcol='blood.6', amb=0.12,
                 fog=0.2, fogcol='violet.2')
    f.terminator = 0.3
    # back leg straight and planted, the front leg striding with a bent knee
    for (hip, knee, foot) in [((-0.05, 0.48), (-0.11, 0.25), (-0.17, 0.03)), ((0.06, 0.47), (0.18, 0.28), (0.21, 0.03))]:
        m, n = f.cap(hip, knee, 0.05, 0.04)
        f.shade(m, SKIN, n=n)
        m, n = f.cap(knee, foot, 0.04, 0.035)
        f.shade(m, SKIN, n=n)
    f.lean = (0.48, 0.16)  # the body leans into the swing
    loin = f.poly([(-0.13, 0.52), (0.13, 0.52), (0.1, 0.33), (0.02, 0.3), (-0.08, 0.34)])
    f.shade(loin, ['night.0', 'bone.0', 'bone.1', 'bone.2', 'bone.3'], radius=0.03, extra=f.folds(0.1, 0.03, 9, 0.15))
    # torso, bare and scourged
    torso = f.poly([(-0.12, 0.5), (-0.15, 0.62), (-0.19, 0.76), (-0.12, 0.8), (0.12, 0.8), (0.18, 0.75), (0.14, 0.62), (0.12, 0.5)])
    f.shade(torso, SKIN, radius=0.07)
    welts = (np.abs(((cv.X * 0.6 + cv.Y) / 3.2) % 1.0 - 0.5) < 0.08) * torso * (pix.fbm(cv.X / 3, cv.Y / 3, 2, 5) > 0.4)
    cv.put(welts, C('blood.4'))
    # left arm down holding a rope of beads; right arm raised with the scourge
    m, n = f.cap((0.15, 0.76), (0.2, 0.56), 0.045, 0.038)
    f.shade(m, SKIN, n=n)
    m, n = f.cap((0.2, 0.56), (0.22, 0.42), 0.036, 0.03)
    f.shade(m, SKIN, n=n)
    m, n = f.cap((-0.15, 0.77), (-0.27, 0.95), 0.045, 0.036)
    f.shade(m, SKIN, n=n)
    m, n = f.cap((-0.27, 0.95), (-0.22, 1.1), 0.036, 0.03)
    f.shade(m, SKIN, n=n)
    # scourge: short handle + cords whipping in an arc to the right
    m, n = f.cap((-0.22, 1.1), (-0.18, 1.16), 0.018, 0.016)
    f.shade(m, LEATH, n=n)
    segs = []
    for j in range(4):
        pts = [f.P(-0.18 + 0.0, 1.16)]
        for k in range(1, 9):
            a = k / 8
            pts.append(f.P(-0.18 + a * (0.34 + j * 0.04), 1.16 + 0.12 * np.sin(a * 3.0) - a * (0.18 + j * 0.06)))
        segs.append(pts)
    cords = cv.lines(segs, 0.9)
    f.flat(cords, 'rust.2')
    for s in segs:
        x, y = s[-1]
        f.flat(cv.ellipse(x, y, 1.4, 1.4), 'steel.4')
    # the bell helm: an iron bell over the head, a slit, a crown of nails
    bell = f.poly([(-0.1, 0.79), (-0.095, 0.86), (-0.08, 0.94), (-0.05, 0.99), (0.05, 0.99), (0.08, 0.94), (0.095, 0.86),
                   (0.1, 0.79), (0.125, 0.765), (-0.125, 0.765)])
    f.shade(bell, IRON, radius=0.04, key_k=0.7)
    f.flat(f.poly([(-0.006, 0.8), (-0.006, 0.93), (0.006, 0.93), (0.006, 0.8)]) * bell, 'night.0')
    f.flat(f.poly([(-0.004, 0.87), (0.004, 0.87), (0.004, 0.84), (-0.004, 0.84)]) * bell, 'blood.6')
    for j in range(5):
        x0 = -0.045 + j * 0.0225
        m, n = f.cap((x0, 0.99), (x0 * 1.3, 1.04), 0.006, 0.003)
        f.shade(m, IRON, n=n, rim=False)
    m, n = f.cap((0.0, 1.0), (0.0, 1.03), 0.012, 0.012)
    f.shade(m, IRON, n=n)
    f.shadow(0.3, 0.6)
    return f


def executioner(cv):
    f = figs.Fig(cv, 404, 241, 132, key=(-0.6, 0.1, 0.75), key_k=0.6, rim=(0.5, -1.0), rimcol='blood.6', amb=0.1,
                 fog=0.1, fogcol='violet.2')
    f.terminator = 0.3
    # weight on his left leg (screen right, straight under the hip); the right leg out and bent
    for (hip, knee, foot) in [((-0.09, 0.42), (-0.21, 0.22), (-0.27, 0.04)), ((0.07, 0.44), (0.085, 0.22), (0.075, 0.04))]:
        m, n = f.cap(hip, knee, 0.07, 0.055)
        f.shade(m, LEATH, n=n)
        m, n = f.cap(knee, foot, 0.055, 0.06)
        f.shade(m, ['night.0', 'stone.1', 'stone.2', 'stone.4', 'stone.5'], n=n)
        boot = f.blob((foot[0] + 0.01, 0.025), 0.07, 0.03)
        f.shade(boot[0], ['night.0', 'stone.1', 'stone.2', 'stone.4'], n=boot[1])
    f.lean = (0.42, -0.14)  # hips tilt, the torso leans toward the axe
    # the apron: heavy leather from the chest to the knees, stained
    apron = f.poly([(-0.15, 0.68), (0.15, 0.68), (0.19, 0.4), (0.17, 0.2), (-0.17, 0.2), (-0.19, 0.4)])
    stain = smooth(0.55, 0.62, pix.fbm(cv.X / 6, cv.Y / 9, 3, 13)) * 0.25
    f.shade(apron, LEATH, radius=0.08, extra=f.folds(0.0, 0.06, 4, 0.12))
    cv.put(apron * stain * 4 * (cv.Y > f.P(0, 0.45)[1]), C('blood.2'))
    # torso: broad, bare shoulders and belly above the apron bib
    torso = f.poly([(-0.18, 0.62), (-0.24, 0.74), (-0.26, 0.82), (-0.14, 0.88), (0.14, 0.88), (0.26, 0.82), (0.24, 0.74), (0.18, 0.62)])
    pecs = -0.12 * (np.abs(cv.X - f.P(0, 0)[0]) < 1.0) - 0.1 * smooth(2.0, 0.0, np.abs(cv.Y - f.P(0, 0.79)[1]))
    f.shade(torso, SKIN, radius=0.12, extra=pecs)
    f.flat(cv.lines([[f.P(-0.16, 0.84), f.P(-0.04, 0.77)]], 1.0) * torso, 'flesh.4')
    f.shade(f.poly([(-0.13, 0.7), (0.13, 0.7), (0.15, 0.6), (-0.15, 0.6)]), LEATH, radius=0.04)
    # chain belt with a hook
    chain = (np.abs(cv.Y - f.P(0, 0.47)[1]) < 1.4) * apron * ((np.floor(cv.X / 3) % 2) == 0)
    f.flat(chain, 'steel.4')
    # arms up to the haft on his right shoulder (screen left)
    m, n = f.cap((-0.22, 0.82), (-0.3, 0.68), 0.07, 0.06)
    f.shade(m, SKIN, n=n)
    m, n = f.cap((-0.3, 0.68), (-0.18, 0.86), 0.055, 0.045)
    f.shade(m, SKIN, n=n)
    m, n = f.cap((0.22, 0.82), (0.12, 0.66), 0.07, 0.06)
    f.shade(m, SKIN, n=n)
    m, n = f.cap((0.12, 0.66), (-0.08, 0.84), 0.055, 0.045)
    f.shade(m, SKIN, n=n)
    # the cleaver-axe: haft across the shoulder, a huge square blade up behind his head (left)
    m, n = f.cap((0.12, 0.72), (-0.34, 1.02), 0.022, 0.022)
    f.shade(m, LEATH, n=n)
    blade = f.poly([(-0.28, 0.98), (-0.47, 0.86), (-0.56, 1.02), (-0.4, 1.17)])
    f.shade(blade, STEELR, radius=0.05, key_k=0.7)
    hole = cv.ellipse(*f.P(-0.385, 1.06), 0.022 * f.h, 0.022 * f.h)
    f.flat(hole, 'night.1')
    edge = pix.edge_toward(blade, -0.6, 0.3, cv.s, 1.0) * blade
    f.flat(edge, 'steel.7')
    rust_ = smooth(0.58, 0.62, pix.fbm(cv.X / 2, cv.Y / 2, 2, 31)) * blade
    f.flat(rust_, 'blood.2', 0.8)
    for s in (-1, 1):  # fists on the haft
        b = f.blob((-0.18 if s < 0 else -0.08, 0.87 if s < 0 else 0.84), 0.04, 0.035)
        f.shade(b[0], SKIN, n=b[1])
    # the hood: black leather sack with eye holes, a rope at the neck
    hood = f.poly([(-0.09, 0.86), (-0.1, 0.95), (-0.07, 1.03), (0.0, 1.06), (0.07, 1.03), (0.1, 0.95), (0.09, 0.86)])
    f.shade(hood, HOOD, radius=0.04, key_k=0.6)
    for s in (-1, 1):
        f.flat(cv.ellipse(*f.P(s * 0.035, 0.97), 0.02 * f.h, 0.012 * f.h), 'night.0')
        x, y = f.P(s * 0.035, 0.97)
        f.flat(cv.ellipse(x, y, 0.8, 0.8), 'blood.6')
    f.flat(cv.lines([[f.P(-0.08, 0.88), f.P(0.08, 0.88)]], 1.2), 'rust.3')
    f.shadow(0.4, 0.6)
    return f


def cultist(cv):
    f = figs.Fig(cv, 226, 286, 194, key=(-0.85, 0.05, 0.5), key_k=0.85, rim=(0.6, -1.0), rimcol='blood.6', amb=0.06)
    f.terminator = 0.32
    X, Y = cv.X, cv.Y
    # feet under the ragged hem
    for s in (-1, 1):
        b = f.blob((s * 0.1 + 0.03, 0.02), 0.05, 0.018)
        f.shade(b[0], PALE, n=b[1])
    # the robe: flared, leaning toward the hero (right), ragged hem
    hem = [(-0.34, 0.03), (-0.28, 0.0), (-0.2, 0.035), (-0.12, 0.005), (-0.03, 0.03), (0.06, 0.0), (0.15, 0.03), (0.24, 0.005), (0.32, 0.04)]
    robe = f.poly(hem + [(0.27, 0.3), (0.2, 0.52), (0.25, 0.7), (0.12, 0.79), (-0.05, 0.8), (-0.17, 0.75), (-0.2, 0.52), (-0.26, 0.28)])
    folds = f.folds(-0.15, 0.09, 7, 0.24) * (0.25 + 0.75 * smooth(f.P(0, 0.6)[1], f.P(0, 0.3)[1], Y))
    folds = folds + 0.08 * (pix.fbm(X / 2.5, Y / 5.0, 2, 77) - 0.5) - 0.18 * smooth(f.P(0, 0.2)[1], f.P(0, 0.0)[1], Y)
    f.shade(robe, ROBE, radius=0.22, extra=folds, steps=7)
    # trim and blood at the hem
    trim = robe * (Y > f.P(0, 0.08)[1]) * (Y < f.P(0, 0.05)[1] + 3)
    f.flat(trim * 0.0, 'blood.1')
    gore = smooth(0.66, 0.7, pix.fbm(X / 7, Y / 5, 3, 41)) * robe * (Y > f.P(0, 0.16)[1])
    f.flat(gore, 'blood.5', 0.8)
    # rope belt, knotted, with a hanging sigil
    belt = f.poly([(-0.2, 0.53), (0.21, 0.55), (0.21, 0.525), (-0.2, 0.505)])
    f.shade(belt, ['rust.0', 'rust.2', 'rust.3', 'bone.2'], radius=0.01)
    m, n = f.cap((0.05, 0.52), (0.07, 0.38), 0.008, 0.008)
    f.shade(m, ['rust.0', 'rust.2', 'rust.3', 'bone.2'], n=n, rim=False)
    sig = f.blob((0.07, 0.36), 0.022, 0.022)
    f.shade(sig[0], GOLDR, n=sig[1], rim=False)
    # the reaching arm (his left, screen right), foreshortened toward us: wide sleeve then a big clawed hand
    m, n = f.cap((0.17, 0.72), (0.3, 0.6), 0.07, 0.09)
    f.shade(m, ROBE, n=n, extra=0.05)
    cuff = f.blob((0.31, 0.595), 0.05, 0.075, 0.4)
    f.shade(cuff[0], ['night.0', 'blood.0', 'blood.1', 'blood.2'], n=cuff[1], rim=False)
    palm = f.blob((0.36, 0.58), 0.058, 0.052, 0.3)
    f.shade(palm[0], PALE, n=palm[1])
    for j, (ax, ay) in enumerate([(0.44, 0.65), (0.468, 0.6), (0.468, 0.55), (0.44, 0.505)]):
        m, n = f.cap((0.38, 0.58 + (1.5 - j) * 0.02), (ax, ay), 0.014, 0.009)
        f.shade(m, PALE, n=n)
        x, y = f.P(ax, ay)
        f.flat(cv.ellipse(x + 1, y, 1.5, 1.0), 'bone.5')  # nails
    m, n = f.cap((0.33, 0.55), (0.37, 0.5), 0.015, 0.011)
    f.shade(m, PALE, n=n)
    # the hood: peaked, deep; the face in shadow, a screaming jaw, two red eyes
    hood = f.poly([(-0.14, 0.74), (-0.15, 0.84), (-0.1, 0.94), (-0.02, 1.01), (0.04, 1.0), (0.1, 0.93), (0.15, 0.84), (0.16, 0.74), (0.02, 0.71)])
    f.shade(hood, ROBE, radius=0.05, extra=f.folds(0.3, 0.04, 5, 0.12))
    opening = f.poly([(-0.07, 0.76), (-0.075, 0.84), (-0.04, 0.9), (0.02, 0.915), (0.075, 0.87), (0.085, 0.79), (0.04, 0.745)])
    f.flat(opening, 'night.0')
    face = f.poly([(-0.05, 0.775), (-0.058, 0.83), (-0.045, 0.875), (0.0, 0.89), (0.05, 0.88), (0.065, 0.835), (0.06, 0.785), (0.01, 0.758)])
    f.shade(face, PALE, radius=0.025, rim=False, lights=[((-0.3, 0.8, 0.5), 0.75)], extra=-0.1)
    for ex in (-0.025, 0.035):  # sunken sockets
        f.flat(f.blob((ex, 0.852), 0.019, 0.013)[0], 'night.1')
    f.flat(cv.lines([[f.P(-0.04, 0.875), f.P(-0.008, 0.865)], [f.P(0.05, 0.873), f.P(0.018, 0.865)]], 1.0), 'night.1')  # brows
    mouth = f.poly([(-0.024, 0.792), (-0.026, 0.82), (0.0, 0.83), (0.034, 0.822), (0.036, 0.794), (0.006, 0.78)])
    f.flat(mouth, 'night.0')
    for tx in (-0.014, -0.002, 0.01, 0.022):
        x, y = f.P(tx, 0.826)
        f.flat(cv.rect(x - 0.6, y, x + 0.6, y + 2.2), 'bone.5')
    for tx in (-0.008, 0.006, 0.02):
        x, y = f.P(tx, 0.79)
        f.flat(cv.rect(x - 0.6, y - 2.0, x + 0.6, y), 'bone.4')
    blood_paint = cv.lines([[f.P(-0.045, 0.86), f.P(-0.03, 0.79)], [f.P(0.055, 0.86), f.P(0.045, 0.79)]], 1.4)
    f.flat(blood_paint * face, 'blood.5')
    f.flat(pix.edge_toward(face, 0, -1, cv.s, 2.0) * face, 'night.1', 0.7)  # the hood's shadow on the brow
    eyes = []
    for ex in (-0.025, 0.035):
        eyes.append(f.P(ex, 0.852))
    # the raised arm (his right, screen left) with the sickle knife over the head
    m, n = f.cap((-0.15, 0.74), (-0.24, 0.92), 0.07, 0.06)
    f.shade(m, ROBE, n=n, extra=0.05)
    m, n = f.cap((-0.24, 0.92), (-0.25, 1.0), 0.055, 0.05)
    f.shade(m, ROBE, n=n)
    drape = f.poly([(-0.3, 1.0), (-0.33, 0.9), (-0.32, 0.8), (-0.27, 0.7), (-0.22, 0.74), (-0.2, 0.86), (-0.21, 0.98)])
    f.shade(drape, ROBE, radius=0.03, extra=f.folds(0.25, 0.035, 12, 0.18) - 0.1)
    f.flat(pix.edge_toward(drape, 0, 1, cv.s, 1.0) * drape, 'blood.1')
    fist = f.blob((-0.25, 1.02), 0.04, 0.035)
    f.shade(fist[0], PALE, n=fist[1])
    m, n = f.cap((-0.25, 1.04), (-0.24, 1.08), 0.014, 0.014)
    f.shade(m, LEATH, n=n)
    ang = np.linspace(np.pi * 1.05, np.pi * 0.25, 16)
    outer = [f.P(-0.13 + 0.12 * np.cos(a), 1.06 + 0.1 * np.sin(a)) for a in ang]
    inner = [f.P(-0.13 + 0.09 * np.cos(a), 1.075 + 0.07 * np.sin(a)) for a in ang[::-1]]
    sickle = cv.poly(outer + inner)
    f.shade(sickle, STEELR, radius=0.01, key_k=0.6)
    f.flat(pix.edge_toward(sickle, 0, 1, cv.s, 0.8) * sickle, 'steel.7')
    # the torch warms his near side; the rose window behind him draws a hot rim on the far side and the hood
    tx_, ty_ = 100, 190
    warm = np.clip(1 - np.hypot(X - tx_, Y - ty_) / 260.0, 0, 1)
    near_edge = pix.edge_toward(f.all, -1.0, 0.2, cv.s, 2.0) * f.all
    cv.put(near_edge * smooth(0.2, 0.45, warm), C('rust.5'))
    cv.put(pix.edge_toward(f.all, -1.0, 0.2, cv.s, 1.0) * f.all * smooth(0.35, 0.55, warm), C('gold.4'))
    far_rim = pix.edge_toward(f.all, 0.7, -0.7, cv.s, 1.0) * f.all
    cv.put(far_rim, C('blood.6'))
    cv.put(pix.edge_toward(f.all, 0.2, -1.0, cv.s, 1.0) * f.all * (Y < f.P(0, 0.85)[1]), C('gold.5'))
    f.shadow(0.42, 0.7)
    return f, eyes


def torch_vm(cv):
    X, Y = cv.X, cv.Y
    fx, fy = 100, 150
    put = lambda m, n, ramp, L, amb=0.08: cv.put(m, pix.lut(pix.ramp_lin(ramp), np.round(np.clip(pix.lit_value(n, L, amb), 0, 1) * 6) / 6))
    # the forearm first (behind the fist): dark wool sleeve, a turned cuff, lit from above by the torch
    m, n = pix.capsule(cv, (fx + 30, fy + 118), (-40, 400), 22, 46)
    folds = 0.12 * np.sin((X * 0.7 + Y * 0.7) / 5.0 + 2 * pix.fbm(X / 20, Y / 20, 2, 3))
    v = pix.lit_value(n, [((0.2, -1.0, 0.5), 0.55)], 0.05) + folds * n[..., 2]
    cv.put(m, pix.lut(pix.ramp_lin(['night.0', 'night.1', 'night.2', 'stone.2', 'rust.2', 'rust.3']), np.round(np.clip(v, 0, 1) * 5) / 5))
    cv.put(pix.edge_toward(m, 0.4, -1, cv.s, 1.0) * m, C('rust.3'))
    mc, nc = pix.capsule(cv, (fx + 36, fy + 116), (fx + 14, fy + 142), 22, 24)
    vc = pix.lit_value(nc, [((0.2, -1.0, 0.5), 0.6)], 0.06)
    cv.put(mc, pix.lut(pix.ramp_lin(['night.0', 'night.1', 'night.2', 'stone.3', 'rust.3']), np.round(np.clip(vc, 0, 1) * 5) / 5))
    cv.put(pix.edge_toward(mc, 0.4, -1, cv.s, 1.0) * mc, C('rust.4'))
    cv.put(cv.lines([[(fx + 10, fy + 120), (fx + 50, fy + 104)]], 1.2) * mc, C('night.0'))
    # glow and flame
    cv.glow(fx, fy + 10, 90, 'gold.3', k=0.16, power=2.4, dither=0.9)
    cv.glow(fx, fy + 8, 22, 'gold.5', k=0.3, power=2.2, dither=0.6)
    n1 = pix.fbm(X / 6.0, Y / 9.0, 3, 5)
    shape = np.hypot((X - fx) / (12 + 6 * smooth(fy + 20, fy - 30, Y)), (Y - fy - 10) / 34.0) + (n1 - 0.5) * 0.7
    fl = smooth(1.0, 0.9, shape) * (Y < fy + 34)
    core = smooth(0.6, 0.5, shape + 0.15 * (fy + 10 - Y) / 30.0)
    cv.put(fl, pix.lut(pix.ramp_lin(['gold.3', 'gold.4', 'gold.5', 'gold.6']), 0.3 + 0.7 * (1 - np.clip(shape, 0, 1))), protect=1)
    cv.put(core * fl, C('gold.7'), protect=1)
    cv.put(smooth(0.35, 0.25, shape) * fl, C('bone.7'), protect=1)
    # head of the torch: pitch-soaked rags bound to the stave
    head = pix.capsule(cv, (fx - 2, fy + 34), (fx + 4, fy + 56), 13, 11)
    put(head[0], head[1], ['night.0', 'rust.0', 'rust.1', 'rust.2', 'gold.3', 'gold.5'], [((0.0, -1.0, 0.4), 0.9)])
    wraps = (np.abs(((Y - X * 0.3) / 5.0) % 1.0 - 0.5) < 0.12) * head[0]
    cv.put(wraps, C('night.0'))
    stave = pix.capsule(cv, (fx + 4, fy + 56), (fx + 30, fy + 150), 6, 7)
    put(stave[0], stave[1], ['night.0', 'rust.0', 'rust.1', 'rust.2', 'rust.4'], [((-0.3, -1.0, 0.4), 0.7)])
    # the gloved fist round the stave: back of the hand, four fingers wrapping across, the thumb over
    fist = pix.blob(cv, fx + 28, fy + 98, 20, 17, 0.9)
    put(fist[0], fist[1], LEATH, [((-0.1, -1.0, 0.5), 0.8)])
    for j in range(4):
        m, n = pix.capsule(cv, (fx + 6 + j * 2.0, fy + 84 + j * 8.0), (fx + 40 - j * 1.0, fy + 86 + j * 8.5), 4.6, 4.2)
        put(m, n, LEATH, [((-0.1, -1.0, 0.5), 0.85)])
        cv.put(pix.edge_toward(m, 0, 1, cv.s, 0.7) * m, C('rust.0'))
        cv.put(cv.ellipse(fx + 8 + j * 2.0, fy + 83 + j * 8.0, 1.6, 1.2), C('rust.5'))  # knuckle light from the flame
    mt, nt = pix.capsule(cv, (fx + 40, fy + 84), (fx + 16, fy + 78), 5.0, 4.2)
    put(mt, nt, LEATH, [((-0.1, -1.0, 0.5), 0.9)])
    cv.put(pix.edge_toward(mt, 0, -1, cv.s, 0.8) * mt, C('rust.5'))


def mace_vm(cv):
    X, Y = cv.X, cv.Y
    put = lambda m, n, ramp, L, amb=0.08: cv.put(m, pix.lut(pix.ramp_lin(ramp), np.round(np.clip(pix.lit_value(n, L, amb), 0, 1) * 6) / 6))
    hx, hy = 566, 196  # mace head
    L = [((-1.0, 0.3, 0.5), 0.75), ((0.3, -1.0, 0.3), 0.2)]
    haft = pix.capsule(cv, (hx + 6, hy + 22), (610, 300), 7, 8)
    put(haft[0], haft[1], STEELR, L)
    rings = (np.abs(((Y + X * 0.6) / 6.0) % 1.0 - 0.5) < 0.12) * haft[0] * (Y > 250)
    cv.put(rings, C('rust.2'))
    core = pix.blob(cv, hx, hy, 17, 20)
    put(core[0], core[1], STEELR, L)
    for j in range(7):  # flanges round the head
        a = j / 7 * 2 * np.pi
        dx, dy = np.cos(a), np.sin(a) * 0.9
        fl = cv.poly([(hx + dx * 8 - dy * 5, hy + dy * 8 + dx * 5), (hx + dx * 30, hy + dy * 30 - 3), (hx + dx * 27 + dy * 5, hy + dy * 27 + 6),
                      (hx + dx * 8 + dy * 5, hy + dy * 8 - dx * 5)])
        h_, nf = pix.volume(fl, cv.s, 3)
        put(fl, nf, STEELR, L, 0.12)
        cv.put(pix.edge_toward(fl, -1, -0.3, cv.s, 0.7) * fl, C('gold.5'))
    cap = pix.blob(cv, hx - 2, hy - 22, 6, 7)
    put(cap[0], cap[1], GOLDR, L)
    # fist and gauntlet
    fist = pix.blob(cv, 598, 274, 24, 19, -0.9)
    put(fist[0], fist[1], LEATH, L)
    for j in range(4):
        m, n = pix.capsule(cv, (580 + j * 5, 254 + j * 8), (612 + j * 2, 248 + j * 9), 5.2, 4.8)
        put(m, n, LEATH, L)
        cv.put(pix.edge_toward(m, 0.3, 1, cv.s, 0.7) * m, C('rust.0'))
    g = pix.capsule(cv, (620, 292), (700, 380), 30, 44)
    put(g[0], g[1], IRON, L)
    cv.put(pix.edge_toward(g[0], -0.4, -1, cv.s, 1.0) * g[0], C('gold.3'))


def hud(g):
    """Plain dark iron strips: top y 0-16, bottom y 290-360, riveted, a hairline of tarnished gold."""
    g.rect(0, 0, 640, 16, 'stone.1')
    g.rect(0, 290, 640, 360, 'stone.1')
    g.hline(0, 639, 15, 'stone.0')
    g.hline(0, 639, 14, 'gold.1')
    g.hline(0, 639, 0, 'stone.2')
    g.hline(0, 639, 290, 'gold.1')
    g.hline(0, 639, 291, 'stone.3')
    g.hline(0, 639, 292, 'stone.0')
    g.hline(0, 639, 359, 'stone.0')
    for x in range(8, 640, 32):
        for y in (7, 300, 352):
            g.px(x, y, 'stone.3'); g.px(x + 1, y, 'stone.2'); g.px(x, y + 1, 'stone.0'); g.px(x + 1, y + 1, 'stone.0')
    # panel seams on the bottom strip
    for x in (160, 480):
        g.vline(x, 293, 358, 'stone.0')
        g.vline(x + 1, 293, 358, 'stone.2')


def main():
    thumb()
    cv = pix.Canvas()
    cam, G = render(cv)
    pr, chalice = priest(cv)
    zealot(cv)
    executioner(cv)
    cu, eyes = cultist(cv)
    torch_vm(cv)
    mace_vm(cv)
    ind, d = pix.finish(cv)
    g = pix.Grid(ind)
    for (x, y) in eyes:
        g.px(x, y, 'blood.7'); g.px(x + 1, y, 'blood.5')
    cx, cy = int(chalice[0]), int(chalice[1])
    g.px(cx, cy - 1, 'blood.7'); g.px(cx - 1, cy - 1, 'blood.6'); g.px(cx + 1, cy - 1, 'blood.6')
    hud(g)
    pix.save(g.ind, NAME)


if __name__ == '__main__' and 'envonly' not in sys.argv:
    main()
