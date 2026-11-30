"""Frame 3 — first-person exploration: the gallery of loculi in the Ossuary.

A barrel-vaulted catacomb walled with skulls and femur courses, loculi with shrouded dead, candle niches on
alternating bays, a teal ghost-light behind an iron gate at the far end (the lit far plane). The hero holds a
brass lantern in the left hand (the only warm light) and a longsword in the right, foreshortened toward the gate.

Native 640x360, master palette. Technique: rt.py ray caster with procedural skull/femur relief in (u, v)
(tangent-space normals from analytic bumps), lantern + candle point lights, teal far light, backlit fog; view
models painted as 2-D volumes (distance-transform normals) lit by the lantern with a teal rim, details placed on
the final grid. Refs: 03 (crawler framing, lantern and dagger), 09 (sword toward the far landmark), 07 (blade as a
leading line), 11 (candles), Mournfall (fidelity hierarchy: calm world < figures < view model).
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pix  # noqa: E402
import rt  # noqa: E402
from pix import C, smooth  # noqa: E402

OUT = os.path.dirname(os.path.abspath(__file__))
NAME = '03-explore-ossuary-gallery'

WALL, VAULT, FLOOR, GATE, ENDW, NICHE, SHROUD, RIB = range(8)
HW = 1.0  # half width
WALL_H = 1.55
ZG = 13.0  # gate
EYE = (0.0, 0.55, -0.2)
LANTERN = np.array([-0.5, 0.36, 0.45])
GHOST = np.array([0.0, 0.9, ZG + 1.6])
BAYL = 2.0
CANDLES = []  # filled in build()


def thumb():
    pix.value_thumb(os.path.join(OUT, 'thumbs', '03-thumb.png'), [
        (35, [(0, 0), (640, 0), (640, 360), (0, 360)]),
        (60, [(0, 30), (250, 140), (250, 230), (0, 330)]),  # warm-lit left wall
        (40, [(640, 30), (390, 140), (390, 230), (640, 330)]),
        (200, [(300, 150), (340, 150), (340, 205), (300, 205)]),  # ghost light behind the gate
        (120, [(40, 200), (200, 200), (200, 360), (40, 360)]),  # lantern
        (150, [(390, 120), (410, 120), (560, 360), (500, 360)]),  # blade
        (8, [(560, 250), (640, 250), (640, 360), (560, 360)]),  # glove
    ])


def niche_cut(z, y):
    """Loculi (low) and candle niches (higher, alternate bays) cut into the side walls."""
    zz = (z - 1.0) % BAYL - BAYL / 2
    bay = np.floor((z - 1.0) / BAYL)
    inb = (z > 0.4) & (z < ZG - 0.4)
    loc = (np.abs(zz) < 0.62) & (y > 0.12) & (y < 0.5)
    r = 0.13
    cand = (np.abs(zz) < r) & (y > 0.78) & (y < 0.98 + np.sqrt(np.maximum(0, r * r - zz * zz))) & (bay % 2 == 0)
    return inb & (loc | cand)


def gate_cut(x, y):
    """Iron gate: vertical bars every 0.14 with two cross bars and spear points; holes everywhere else."""
    bar = np.abs(((x + 0.08) % 0.16) - 0.08) < 0.034
    cross = (np.abs(y - 0.35) < 0.035) | (np.abs(y - 1.25) < 0.035)
    top = y < 1.55 + 0.05 * np.cos(x * 6)
    arch = (x ** 2 + np.maximum(0, y - 1.0) ** 2 * 1.0) < 1.0
    solid = (bar | cross) & top & arch
    return ~solid


def build():
    sc = rt.Scene()
    sc.plane(1, 0.0, (-HW - 0.5, -2), (HW + 0.5, ZG + 4), FLOOR)
    for s in (-1, 1):
        sc.plane(0, s * HW, (0, -2), (WALL_H, ZG), WALL, cut=lambda y, z: niche_cut(z, y))
        sc.plane(0, s * (HW + 0.34), (0, -2), (WALL_H, ZG), NICHE)  # niche backs (loculi hold the shrouds)
        for k in range(7):
            zc = 1.0 + k * BAYL
            if zc > ZG - 0.5:
                break
            # loculus box sides: top / bottom shelves and end faces
            sc.plane(1, 0.5, (min(s * HW, s * (HW + 0.34)), zc - 0.62), (max(s * HW, s * (HW + 0.34)), zc + 0.62), NICHE)
            sc.plane(1, 0.12, (min(s * HW, s * (HW + 0.34)), zc - 0.62), (max(s * HW, s * (HW + 0.34)), zc + 0.62), NICHE)
            for e in (-0.62, 0.62):
                sc.plane(2, zc + e, (min(s * HW, s * (HW + 0.34)), 0.12), (max(s * HW, s * (HW + 0.34)), 0.5), NICHE)
            # transverse ribs (bone arches) at each bay boundary
            zr = zc + BAYL / 2
            sc.box((s * HW - 0.08 if s > 0 else -HW - 0.0, 0, zr - 0.1), (HW + 0.0 if s > 0 else -HW + 0.08, WALL_H, zr + 0.1), RIB)
            if k % 2 == 0 and zc > 2.5:
                CANDLES.append((s * (HW + 0.06), 0.86, zc))
    sc.vault(HW, WALL_H, HW * 1.05, -2, ZG, VAULT)
    sc.plane(2, ZG, (-HW, 0), (HW, WALL_H + HW), GATE, cut=gate_cut)
    sc.plane(2, ZG + 3.2, (-HW - 1, 0), (HW + 1, 3), ENDW)
    sc.plane(0, -HW - 0.6, (0, ZG), (3, ZG + 3.2), ENDW)
    sc.plane(0, HW + 0.6, (0, ZG), (3, ZG + 3.2), ENDW)
    sc.plane(1, 2.6, (-HW - 1, ZG), (HW + 1, ZG + 3.2), ENDW)
    return sc


# ---------------------------------------------------------------------------------------------------------------
# bone relief in (u, v): returns height h (0..1), local gradient (dh/du, dh/dv), albedo value and a material mask

def skull_wall(u, v, seed=0):
    """Paris-catacomb courses: a row of skulls (0.18 tall) over two rows of femur ends seen end-on (0.06 each)."""
    sk_h, kn_h = 0.18, 0.058
    course = sk_h + 2 * kn_h
    cv_ = np.floor(v / course)
    fv = v - cv_ * course
    is_skull = fv >= 2 * kn_h
    # skulls
    sw = 0.155
    su = u / sw + 0.5 * (cv_ % 2)
    si = np.floor(su)
    jit = pix.hash01(si.astype(np.int64), cv_.astype(np.int64), seed)
    jit2 = pix.hash01(si.astype(np.int64), cv_.astype(np.int64), seed + 5)
    lx = (su - si - 0.5) * sw + (jit2 - 0.5) * 0.012
    ly = (fv - 2 * kn_h - sk_h / 2) * 1.0
    rx, ry = 0.068 + 0.006 * jit, 0.08
    r2 = (lx / rx) ** 2 + (ly / ry) ** 2
    cran = r2 < 1
    hs = np.sqrt(np.clip(1 - r2, 0, 1))
    eye = (((np.abs(lx) - 0.028) / 0.02) ** 2 + ((ly - 0.004) / 0.019) ** 2) < 1
    nose = (np.abs(lx) < 0.009 * (1 - (ly + 0.028) / 0.022)) & (ly < -0.006) & (ly > -0.03)
    teeth_band = (ly < -0.04) & (ly > -0.062) & (np.abs(lx) < 0.032)
    gaps = teeth_band & (np.abs(((lx + 0.1) % 0.0095) - 0.00475) < 0.0012)
    hole = eye | nose | gaps
    sval = 0.6 + 0.25 * (jit - 0.5) + 0.25 * (hs - 0.5)
    sval = np.where(hole, 0.0, sval)
    sval = np.where(teeth_band & ~gaps, sval * 0.85, sval)
    hsk = np.where(hole, 0.1, hs) * cran
    # femur ends: packed round knobs, two offset rows
    kr = np.floor(fv / kn_h)
    ky = fv - kr * kn_h - kn_h / 2
    kw = 0.062
    ku = u / kw + 0.5 * ((kr + cv_) % 2)
    ki = np.floor(ku)
    kx = (ku - ki - 0.5) * kw
    kj = pix.hash01(ki.astype(np.int64), (cv_ * 3 + kr).astype(np.int64), seed + 3)
    krad = 0.026 + 0.004 * kj
    kr2 = (kx / krad) ** 2 + (ky / (krad * 0.92)) ** 2
    hb = np.sqrt(np.clip(1 - kr2, 0, 1))
    # the marrow hollow in some ends
    hollow = (kr2 < 0.12) & (kj > 0.55)
    bval = 0.5 + 0.22 * (kj - 0.5) + 0.25 * (hb - 0.5)
    bval = np.where(hollow, 0.12, bval)
    h = np.where(is_skull, hsk, hb * (kr2 < 1))
    val = np.where(is_skull, np.where(cran, sval, 0.1), np.where(kr2 < 1, bval, 0.1))
    return h, val


def bump_normal(h_fn, u, v, base_n, tu, tv, eps=0.003, k=0.03):
    h0, val = h_fn(u, v)
    hu, _ = h_fn(u + eps, v)
    hv, _ = h_fn(u, v + eps)
    du = (hu - h0) / eps * k
    dv = (hv - h0) / eps * k
    n = base_n - tu * du[..., None] - tv * dv[..., None]
    return rt.norm(n), h0, val


def shade(G, D):
    P, N, M, UV = G['P'], G['N'], G['mat'], G['uv']
    u, v = UV[..., 0], UV[..., 1]
    col = np.zeros(P.shape)
    Nn = N.copy()
    alb = np.zeros(P.shape)
    # skull walls (x-planes: u = z, v = y) and the rib arches
    wm = (M == WALL)
    if wm.any():
        tu = np.zeros(P.shape)
        tu[..., 2] = 1
        tv = np.zeros(P.shape)
        tv[..., 1] = 1
        n2, h, val = bump_normal(skull_wall, u, v, N, tu, tv)
        far = smooth(2.8, 6.0, G['t'])  # beyond ~5 cells a skull is < 3 px: fold the relief into a calm value
        n2 = rt.norm(n2 * (1 - far[..., None]) + N * far[..., None])
        val = val * (1 - far) + (0.42 + 0.08 * (pix.fbm(u * 1.2, v * 3.0, 2, 44) - 0.5)) * far
        Nn = np.where(wm[..., None], n2, Nn)
        bone = pix.lut(pix.ramp_lin(['stone.1', 'bone.0', 'bone.1', 'bone.2', 'bone.3', 'bone.4']), val)
        alb = np.where(wm[..., None], bone, alb)
    rm = (M == RIB)
    if rm.any():
        # rib arches: stacked femurs seen end-on (rows of round knobs)
        rowr = np.floor(v / 0.13)
        uu = u / 0.1 + 0.5 * (rowr % 2)
        mort = (np.minimum(uu % 1, 1 - uu % 1) < 0.12) | (np.minimum((v / 0.13) % 1, 1 - (v / 0.13) % 1) < 0.1)
        bid = pix.hash01(np.floor(uu).astype(np.int64), rowr.astype(np.int64), 2)
        hval = 0.35 + 0.2 * (bid - 0.5) - 0.2 * mort
        alb = np.where(rm[..., None], pix.lut(pix.ramp_lin(['stone.1', 'stone.3', 'stone.5', 'bone.2']), hval), alb)
    vm = (M == VAULT)
    if vm.any():
        bw = 0.3
        row = np.floor(v / 0.16)
        uu = u / bw + 0.5 * (row % 2)
        bid = pix.hash01(np.floor(uu).astype(np.int64), row.astype(np.int64), 9)
        mort = (np.minimum(uu % 1, 1 - uu % 1) * bw < 0.02) | (np.minimum((v / 0.16) % 1, 1 - (v / 0.16) % 1) * 0.16 < 0.016)
        sv = 0.45 + 0.25 * (bid - 0.5) - 0.3 * mort + 0.15 * (pix.fbm(u * 8, v * 8, 2, 3) - 0.5)
        alb = np.where(vm[..., None], pix.lut(pix.ramp_lin(['stone.2', 'stone.4', 'stone.6', 'bone.2']), sv), alb)
    fm = (M == FLOOR)
    if fm.any():
        F1, F2, cid, _, _ = pix.worley(P[..., 0] / 0.22, P[..., 2] / 0.22, 4)
        gap = smooth(0.0, 0.1, F2 - F1)
        dirt = pix.fbm(P[..., 0] * 3, P[..., 2] * 3, 3, 8)
        fv = 0.22 + 0.12 * gap * (0.6 + 0.4 * cid) + 0.2 * (dirt - 0.5)
        # scattered bone chips
        chips = (pix.fbm(P[..., 0] * 22, P[..., 2] * 22, 2, 33) > 0.86) & (gap > 0.5)
        fcol = pix.lut(pix.ramp_lin(['stone.3', 'stone.4', 'stone.5', 'rust.3>stone.6:0.5', 'stone.7']), fv)
        fcol = np.where(chips[..., None], C('bone.3'), fcol)
        alb = np.where(fm[..., None], fcol, alb)
    nm = (M == NICHE)
    if nm.any():
        alb = np.where(nm[..., None], C('stone.2') * (0.8 + 0.4 * pix.fbm(u * 10, v * 10, 2, 4))[..., None], alb)
        # shrouded dead on the loculi shelves: on the niche back plane, a lumpy wrapped body
        zz = (u - 1.0) % BAYL - BAYL / 2
        lump = (np.abs(zz) < 0.56) & (v > 0.12) & (v < 0.2 + 0.2 * np.sqrt(np.clip(1 - (zz / 0.56) ** 2, 0, 1)) + 0.05 * np.sin(zz * 30) * (zz > 0.2))
        isback = np.abs(np.abs(P[..., 0]) - (HW + 0.34)) < 0.01
        wrap = 0.55 + 0.25 * np.sin(zz * 70 + v * 20) * 0.5 + 0.2 * (v - 0.2) * 3
        sh_col = pix.lut(pix.ramp_lin(['bone.0', 'bone.1', 'bone.2', 'bone.3']), wrap)
        alb = np.where((nm & lump & isback)[..., None], sh_col, alb)
    gm = (M == GATE)
    alb = np.where(gm[..., None], C('steel.2'), alb)
    em = (M == ENDW)
    alb = np.where(em[..., None], pix.lut(pix.ramp_lin(['stone.2', 'stone.4', 'bone.2']), 0.5 + 0.3 * (pix.fbm(u * 4, v * 4, 3, 5) - 0.5)), alb)
    # lights
    Gn = dict(G)
    Gn['N'] = Nn
    amb = np.array([0.38, 0.38, 0.6])
    lit = np.broadcast_to(amb, P.shape).copy()
    lit += rt.point_light(Gn, LANTERN, np.array([1.0, 0.6, 0.26]), k=11.0, radius=0.65, wrap=0.1)
    lit += rt.point_light(Gn, LANTERN, np.array([0.8, 0.5, 0.25]), k=0.7, radius=2.2, wrap=0.3)
    lit += rt.point_light(Gn, GHOST, np.array([0.3, 0.95, 0.85]), k=9.0, radius=2.4, wrap=0.2)
    for c in CANDLES:
        lit += rt.point_light(Gn, c, np.array([1.0, 0.55, 0.2]), k=0.9, radius=0.35, wrap=0.0)
    col = alb * lit
    col = np.where((G['t'] >= rt.INF / 2)[..., None], C('night.1'), col)
    return col


def render(cv):
    cam = rt.Camera(cv, EYE, pitch=0.0, cy=176)
    sc = build()
    G = sc.trace(cam.O, cam.D)
    col = shade(G, cam.D)
    t = np.where(G['t'] < rt.INF / 2, G['t'], 30.0)
    # fog: indigo, backlit teal toward the gate
    toward = np.exp(-np.hypot(cam.D[..., 0] * 9, (cam.D[..., 1] - 0.03) * 9))
    fc = pix.lut(pix.ramp_lin(['night.3', 'night.3', 'teal.2', 'teal.3']), 0.15 + 0.75 * toward)
    f = (1 - np.exp(-t / 7.5)) * 0.9
    col = col * (1 - f[..., None]) + fc * f[..., None]
    # the ghost-light's halo through the gate
    gx, gy, _ = cam.project(GHOST)
    halo = np.exp(-np.hypot(cv.X - gx, (cv.Y - gy) * 1.3) / 16.0) * (t > ZG + 0.5)
    col += (halo * 0.45)[..., None] * C('teal.6')
    cv.rgb = col
    cv.dith = np.clip(f * 0.6 * (t > 4) + halo * 0.8, 0, 1)
    return cam, G


def candles(cv, cam):
    """Candle stubs in the niches: wax, flame, a little glow (flames placed on the grid later)."""
    flames = []
    for (x, y, z) in CANDLES:
        cx, cy, d = cam.project((x - np.sign(x) * 0.08, y, z))
        k = cam.f / d
        for j, (ox, hgt) in enumerate([(-0.05, 0.06), (0.0, 0.09), (0.045, 0.045)]):
            px_, py_, _ = cam.project((x - np.sign(x) * 0.1, y, z + ox))
            w = max(0.8, 0.014 * k)
            hh = hgt * k
            m = cv.rect(px_ - w, py_ - hh, px_ + w, py_)
            cv.put(m, C('bone.4') * 1.0)
            cv.put(pix.edge_toward(m, -np.sign(x), 0, cv.s, 1.0) * m, C('bone.6'))
            flames.append((px_, py_ - hh, max(1, int(round(0.03 * k)))))
            cv.glow(px_, py_ - hh - 1, min(18, 0.12 * k + 3), 'gold.4', k=0.3, power=2.0, dither=0.8)
    return flames


# ---------------------------------------------------------------------------------------------------------------
# view models

def put_shaded(cv, m, n, ramp_, lights, amb=0.08, steps=6, rimdir=None, rimcol=None, rimk=0.9):
    v = pix.lit_value(n, lights, amb)
    cv.put(m, pix.lut(ramp_, np.round(np.clip(v, 0, 1) * steps) / steps))
    if rimdir is not None:
        cv.put(pix.edge_toward(m, rimdir[0], rimdir[1], cv.s, 1.0) * m * rimk, C(rimcol))


LEATHER = ['rust.0', 'rust.1', 'rust.2', 'rust.3', 'rust.4', 'rust.5', 'gold.4']
WOOL = ['night.0', 'night.1', 'night.2', 'stone.2', 'rust.2', 'rust.3']
BRASS = ['gold.0', 'gold.1', 'gold.2', 'gold.3', 'gold.4', 'gold.5', 'gold.6']
STEEL = ['steel.0', 'steel.1', 'steel.2', 'steel.3', 'steel.4', 'steel.6', 'steel.7']


def lantern_vm(cv):
    X, Y = cv.X, cv.Y
    cx = 112  # lantern axis
    up_light = [((0.15, 1.0, 0.45), 0.85), ((0.6, -0.3, 0.5), 0.12)]  # from the lantern below, faint fill from the gate
    cv.glow(cx, 268, 56, 'gold.4', k=0.3, power=2.2, dither=0.9)
    # --- the coat sleeve: a heavy wool sleeve with a turned-back cuff, from the lower-left corner
    m, n = pix.capsule(cv, (-30, 380), (70, 232), 46, 30)
    folds = 0.2 * np.sin((X * 0.55 - Y * 0.85) / 6.0 + 2.5 * pix.fbm(X / 25, Y / 25, 2, 3))
    wool = 0.08 * (pix.fbm(X / 2.0, Y / 2.0, 2, 41) - 0.5)
    v = pix.lit_value(n, [((0.5, 0.6, 0.6), 0.6), ((0.7, -0.4, 0.4), 0.15)], 0.05) + folds * n[..., 2] + wool
    cv.put(m, pix.lut(pix.ramp_lin(WOOL), np.round(np.clip(v, 0, 1) * 6) / 6))
    cv.put(pix.edge_toward(m, 0.6, -1, cv.s, 1.0) * m, C('teal.2'))
    mc, nc = pix.capsule(cv, (46, 262), (82, 218), 30, 26)
    put_shaded(cv, mc, nc, pix.ramp_lin(WOOL), [((0.5, 0.8, 0.5), 0.75)], 0.08, 6, (0.6, -1), 'teal.3')
    cv.put(cv.lines([[(52, 284), (104, 220)]], 1.2) * mc, C('night.0'))  # cuff seam
    # --- the gloved fist round the bail ring
    mw, nw = pix.capsule(cv, (78, 222), (100, 200), 15, 14)  # wrist
    put_shaded(cv, mw, nw, pix.ramp_lin(LEATHER), up_light, 0.05, 6)
    mh, nh = pix.blob(cv, 108, 190, 21, 15, rot=-0.5)  # back of the hand
    put_shaded(cv, mh, nh, pix.ramp_lin(LEATHER), up_light, 0.05, 6, (0.4, -1), 'teal.3', 0.8)
    for j in range(4):  # curled fingers, front of the fist
        fy = 176 + j * 7.5
        mf, nf = pix.capsule(cv, (112 + j * 1.5, fy), (128 - j * 0.5, fy + 4), 4.4, 4.0)
        put_shaded(cv, mf, nf, pix.ramp_lin(LEATHER), up_light, 0.08, 6)
        cv.put(pix.edge_toward(mf, 0.2, 1, cv.s, 0.8) * mf, C('rust.0'))
        cv.put(cv.ellipse(126 - j * 0.5, fy + 2.5, 1.3, 1.0) * mf, C('rust.5'))  # knuckle catch-light
    mt, nt = pix.capsule(cv, (96, 200), (120, 207), 5.2, 4.2)  # thumb under, toward the lantern
    put_shaded(cv, mt, nt, pix.ramp_lin(LEATHER), up_light, 0.1, 6)
    cv.put(cv.lines([[(92, 186), (104, 178)], [(90, 194), (106, 184)]], 0.7) * mh, C('rust.1'))  # glove seams
    # --- the lantern: bail, cap, cage, glass, base
    bail = cv.lines([[(cx - 19, 226), (cx - 16, 206), (cx - 6, 196), (cx + 6, 196), (cx + 16, 206), (cx + 19, 226)]], 1.8)
    cv.put(bail * (1 - mt), C('gold.2'))
    cv.put(pix.edge_toward(bail, 0, 1, cv.s, 0.6) * bail * (1 - mt), C('gold.5'))
    mcap, ncap = pix.capsule(cv, (cx, 212), (cx, 226), 9, 24)
    put_shaded(cv, mcap * (Y > 210), ncap, pix.ramp_lin(BRASS), [((0.1, 0.9, 0.4), 0.3), ((-0.4, -0.6, 0.6), 0.5)], 0.15, 6)
    vents = (np.abs(((X - cx) / 4.0) % 1.0 - 0.5) < 0.18) * (np.abs(Y - 220) < 2.2) * (np.abs(X - cx) < 14)
    cv.put(vents, C('gold.6'))
    mr = np.clip(cv.ellipse(cx, 207, 6, 4) - cv.ellipse(cx, 207, 3.6, 2.2), 0, 1)
    cv.put(mr, C('gold.3'))
    body = cv.poly([(cx - 24, 230), (cx + 24, 230), (cx + 21, 298), (cx - 21, 298)])
    cv.put(body, C('gold.1'))
    gd = np.hypot((X - cx) / 15.0, (Y - 272) / 24.0)
    glass = cv.poly([(cx - 20, 236), (cx + 20, 236), (cx + 17, 293), (cx - 17, 293)])
    cv.put(glass, pix.lut(pix.ramp_lin(['gold.3', 'gold.4', 'gold.5', 'gold.6', 'gold.7']), np.round(np.clip(1.05 - gd * 0.55, 0, 1) * 5) / 5), protect=1)
    cv.put(glass * smooth(248, 237, Y) * 0.9, C('gold.2'))  # soot
    cv.put(cv.lines([[(cx + 12, 242), (cx + 9, 286)]], 0.8) * glass, C('bone.6'))  # reflection streak on the glass
    bars = cv.lines([[(cx, 232), (cx, 296)], [(cx - 22, 232), (cx - 19, 296)], [(cx + 22, 232), (cx + 19, 296)],
                     [(cx - 21, 264), (cx + 21, 264)]], 1.6)
    cv.put(bars, C('gold.1'))
    cv.put(pix.edge_toward(bars, -1, 0, cv.s, 0.6) * bars, C('gold.4'))
    fl = cv.poly([(cx - 4, 282), (cx - 5, 274), (cx - 2, 265), (cx, 256), (cx + 2, 265), (cx + 5, 274), (cx + 4, 282)])
    cv.put(fl, C('gold.7'), protect=1)
    cv.put(cv.ellipse(cx, 277, 2.2, 3.6), C('bone.7'), protect=1)
    cv.put(cv.rect(cx - 3, 282, cx + 3, 290), C('bone.4'))
    mb, nb = pix.capsule(cv, (cx - 22, 302), (cx + 22, 302), 6, 6)
    put_shaded(cv, mb, nb, pix.ramp_lin(BRASS), [((0.0, -1.0, 0.4), 0.7), ((0.3, 0.5, 0.6), 0.15)], 0.12, 6)
    mf2, nf2 = pix.capsule(cv, (cx - 14, 310), (cx + 14, 310), 3.5, 3.5)
    put_shaded(cv, mf2, nf2, pix.ramp_lin(BRASS), [((0.0, -1.0, 0.4), 0.5)], 0.08, 6)


def sword_vm(cv):
    X, Y = cv.X, cv.Y
    gx, gy = 508, 266  # guard centre
    tx, ty = 394, 116  # tip
    d = np.array([tx - gx, ty - gy], float)
    L = np.hypot(*d)
    dn = d / L
    pn = np.array([-dn[1], dn[0]])  # normal to the left of the blade direction

    def at(t, w):
        return (gx + d[0] * t + pn[0] * w, gy + d[1] * t + pn[1] * w)

    lamp_dir = (-1.0, 0.35, 0.45)
    # --- blade: two bevels (warm toward the lantern, cold toward the gate), a fuller, an edge glint
    blade = cv.poly([at(0, -8.5), at(0.84, -5.5), at(1.0, 0), at(0.84, 5.5), at(0, 8.5)])
    rel_x, rel_y = X - gx, Y - gy
    along = (rel_x * dn[0] + rel_y * dn[1]) / L
    across = (rel_x * pn[0] + rel_y * pn[1]) / (8.5 - 3 * np.clip(along, 0, 1))
    warm = np.clip(across, 0, 1)   # the bevel facing the lantern side
    cold = np.clip(-across, 0, 1)
    cv.put(blade, C('steel.3'))
    wv = np.round(np.clip(0.3 + 0.7 * warm * (1.1 - along * 0.7), 0, 1) * 4) / 4
    cv.put(blade * (across > 0), pix.lut(pix.ramp_lin(['steel.3', 'steel.5', 'rust.5', 'gold.5', 'gold.6']), wv))
    cvv = np.round(np.clip(0.2 + 0.8 * cold * (0.3 + 0.8 * along), 0, 1) * 4) / 4
    cv.put(blade * (across <= 0), pix.lut(pix.ramp_lin(['steel.2', 'steel.3', 'teal.3', 'teal.4', 'teal.6']), cvv))
    fuller = cv.poly([at(0.03, -1.8), at(0.6, -1.1), at(0.64, 0), at(0.6, 1.1), at(0.03, 1.8)])
    cv.put(fuller, C('steel.1'))
    cv.put(pix.edge_toward(fuller, pn[0], pn[1], cv.s, 0.7) * fuller, C('steel.5'))
    edge = pix.edge_toward(blade, pn[0], pn[1], cv.s, 0.8) * (along < 0.97) * (along > 0.04)
    cv.put(edge, C('gold.6'))
    cedge = pix.edge_toward(blade, -pn[0], -pn[1], cv.s, 0.8) * (along > 0.3)
    cv.put(cedge * 0.9, C('teal.5'))
    # engraved runes in the fuller near the hilt
    for j in range(5):
        t0 = 0.08 + j * 0.07
        p = at(t0, 0)
        cv.put(cv.ellipse(p[0], p[1], 1.0, 1.0), C('gold.3'))
    # --- guard: a crossbar with ball quillons, ricasso block
    gp0 = (gx + 32 * pn[0], gy + 32 * pn[1])
    gp1 = (gx - 32 * pn[0], gy - 32 * pn[1])
    mg, ng = pix.capsule(cv, gp0, gp1, 4.2, 4.6)
    put_shaded(cv, mg, ng, pix.ramp_lin(STEEL), [(lamp_dir, 0.7), ((0.4, -0.8, 0.5), 0.25)], 0.08, 6)
    for e, gp in ((1, gp0), (-1, gp1)):
        mq, nq = pix.blob(cv, gp[0], gp[1], 6, 6)
        put_shaded(cv, mq, nq, pix.ramp_lin(STEEL), [(lamp_dir, 0.7), ((0.4, -0.8, 0.5), 0.25)], 0.08, 6)
    mrc, nrc = pix.blob(cv, gx, gy, 9, 7, rot=np.arctan2(dn[1], dn[0]))
    put_shaded(cv, mrc, nrc, pix.ramp_lin(BRASS), [(lamp_dir, 0.8)], 0.1, 6)
    # --- grip (leather wrap) and pommel, running back toward the lower right, mostly hidden by the fist
    pm = (gx - dn[0] * 74, gy - dn[1] * 74)
    mgr, ngr = pix.capsule(cv, (gx - dn[0] * 6, gy - dn[1] * 6), pm, 5.5, 5.5)
    wrap = (np.abs(((along * L) / 4.0) % 1.0 - 0.5) < 0.18)
    put_shaded(cv, mgr, ngr, pix.ramp_lin(LEATHER), [(lamp_dir, 0.6)], 0.1, 5)
    cv.put(mgr * wrap, C('rust.0'))
    mp, npm = pix.blob(cv, pm[0], pm[1], 9, 8)
    put_shaded(cv, mp, npm, pix.ramp_lin(BRASS), [(lamp_dir, 0.7), ((0.3, -0.9, 0.4), 0.3)], 0.1, 6)
    # --- the fist round the grip, seen from the palm side (ref 07): four finger bands, the thumb over the top
    fc = (gx - dn[0] * 30, gy - dn[1] * 30)
    L_ = [(lamp_dir, 0.75), ((0.5, -0.8, 0.4), 0.12)]
    # wrist and bracer first (behind), to the lower-right corner
    wr0 = (fc[0] + pn[0] * 16 - dn[0] * 26, fc[1] + pn[1] * 16 - dn[1] * 26)
    mwr, nwr = pix.capsule(cv, wr0, (690, 430), 24, 46)
    put_shaded(cv, mwr, nwr, pix.ramp_lin(LEATHER), [(lamp_dir, 0.5), ((0.3, -0.9, 0.4), 0.12)], 0.04, 6, (-0.4, -1), 'teal.2')
    for j in range(2):
        a0 = (wr0[0] - dn[0] * (34 + j * 30), wr0[1] - dn[1] * (34 + j * 30))
        s0 = (a0[0] + pn[0] * 40, a0[1] + pn[1] * 40)
        s1 = (a0[0] - pn[0] * 40, a0[1] - pn[1] * 40)
        st = cv.lines([[s0, s1]], 4.5) * mwr
        cv.put(st, C('rust.1'))
        cv.put(pix.edge_toward(st, dn[0], dn[1], cv.s, 0.7) * st, C('rust.4'))
        bk = (a0[0] - pn[0] * 4, a0[1] - pn[1] * 4)
        cv.put(cv.rect(bk[0] - 3, bk[1] - 3, bk[0] + 3, bk[1] + 3) * mwr, C('gold.4'))
        cv.put(cv.rect(bk[0] - 1, bk[1] - 1, bk[0] + 1, bk[1] + 1) * mwr, C('gold.1'))
    # steel cuff plate over the wrist
    cuff = cv.poly([(wr0[0] + pn[0] * 26 + dn[0] * 4, wr0[1] + pn[1] * 26 + dn[1] * 4), (wr0[0] - pn[0] * 22 + dn[0] * 4, wr0[1] - pn[1] * 22 + dn[1] * 4),
                    (wr0[0] - pn[0] * 30 - dn[0] * 22, wr0[1] - pn[1] * 30 - dn[1] * 22), (wr0[0] + pn[0] * 32 - dn[0] * 22, wr0[1] + pn[1] * 32 - dn[1] * 22)])
    h_, ncf = pix.volume(cuff, cv.s, radius=9)
    put_shaded(cv, cuff, ncf, pix.ramp_lin(STEEL), [(lamp_dir, 0.7), ((0.3, -0.9, 0.4), 0.2)], 0.05, 6, (0.2, -1), 'teal.4')
    cv.put(cv.lines([[(wr0[0] + pn[0] * 28 - dn[0] * 9, wr0[1] + pn[1] * 28 - dn[1] * 9),
                      (wr0[0] - pn[0] * 26 - dn[0] * 9, wr0[1] - pn[1] * 26 - dn[1] * 9)]], 1.0) * cuff, C('gold.3'))
    # palm heel (right side of the grip)
    mpl, npl = pix.blob(cv, fc[0] + pn[0] * 15 - dn[0] * 6, fc[1] + pn[1] * 15 - dn[1] * 6, 15, 22, rot=np.arctan2(dn[1], dn[0]))
    put_shaded(cv, mpl, npl, pix.ramp_lin(LEATHER), L_, 0.05, 6)
    for j in range(4):
        r = 5.6 - 0.35 * j
        c = (fc[0] + dn[0] * (12 - j * 10.5), fc[1] + dn[1] * (12 - j * 10.5))
        p0 = (c[0] + pn[0] * 14, c[1] + pn[1] * 14)
        pm_ = (c[0] - pn[0] * 2 - dn[0] * 2, c[1] - pn[1] * 2 - dn[1] * 2)
        p1 = (c[0] - pn[0] * 13 - dn[0] * 1, c[1] - pn[1] * 13 - dn[1] * 1)
        for (q0, q1, rr0, rr1) in ((p0, pm_, r, r * 0.95), (pm_, p1, r * 0.95, r * 0.8)):
            mfj, nfj = pix.capsule(cv, q0, q1, rr0, rr1)
            put_shaded(cv, mfj, nfj, pix.ramp_lin(LEATHER), L_, 0.06, 6)
        cv.put(pix.edge_toward(np.clip(pix.capsule(cv, p0, pm_, r, r)[0] + pix.capsule(cv, pm_, p1, r, r * 0.8)[0], 0, 1),
                               -dn[0], -dn[1], cv.s, 0.8), C('rust.0'))
        cv.put(cv.ellipse(pm_[0] + dn[0] * 1.5 - pn[0] * 1, pm_[1] + dn[1] * 1.5 - pn[1] * 1, 1.6, 1.2), C('rust.5'))  # knuckle light
    # the thumb wraps over the top finger toward the guard
    t0 = (fc[0] + pn[0] * 16 + dn[0] * 10, fc[1] + pn[1] * 16 + dn[1] * 10)
    t1 = (fc[0] - pn[0] * 3 + dn[0] * 22, fc[1] - pn[1] * 3 + dn[1] * 22)
    mth, nth = pix.capsule(cv, t0, t1, 6.2, 5.0)
    put_shaded(cv, mth, nth, pix.ramp_lin(LEATHER), L_, 0.08, 6, (0.4, -1), 'teal.3', 0.7)
    cv.put(cv.ellipse(t1[0] - dn[0] * 1, t1[1] - dn[1] * 1, 2.2, 1.6), C('rust.4'))
    # stitched seam along the glove's palm side
    cv.put(cv.lines([[(fc[0] + pn[0] * 24 + dn[0] * 8, fc[1] + pn[1] * 24 + dn[1] * 8),
                      (fc[0] + pn[0] * 22 - dn[0] * 26, fc[1] + pn[1] * 22 - dn[1] * 26)]], 0.7) * mpl, C('rust.0'))
    return (gx, gy), (tx, ty), pm


def details(g, flames, hilt, tip):
    # candle flames on the grid (bright, tiny, with the cold edge removed)
    for (x, y, s) in flames:
        x, y = int(round(x)), int(round(y))
        g.px(x, y - 1, 'gold.6'); g.px(x, y - 2, 'gold.7')
        if s > 1:
            g.px(x, y - 3, 'gold.6'); g.px(x - 1, y - 1, 'gold.5'); g.px(x + 1, y - 1, 'gold.5'); g.px(x, y - 4, 'gold.4')
    # tip glint and a star on the guard
    tx, ty = tip
    g.px(tx, ty, 'teal.7'); g.px(tx + 1, ty + 1, 'teal.6')
    hx, hy = hilt
    for (dx, dy, c) in [(0, 0, 'bone.7'), (-1, 0, 'gold.6'), (1, 0, 'gold.6'), (0, -1, 'gold.6'), (0, 1, 'gold.6')]:
        g.px(hx - 3 + dx, hy - 3 + dy, c)
    # lantern rivets
    for (x, y) in [(89, 232), (135, 232), (112, 232), (92, 299), (132, 299), (112, 300)]:
        g.px(x, y, 'gold.6')


def main():
    thumb()
    cv = pix.Canvas()
    cam, G = render(cv)
    flames = candles(cv, cam)
    lantern_vm(cv)
    hilt, tip, pommel = sword_vm(cv)
    ind, d = pix.finish(cv)
    g = pix.Grid(ind)
    details(g, flames, hilt, tip)
    pix.save(g.ind, NAME)


if __name__ == '__main__':
    main()
