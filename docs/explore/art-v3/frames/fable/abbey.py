"""abbey.py - the Drowned Abbey's nave as a scene: flooded nave (nave.py), the colossal saint, the fallen bell, pews,
materials, light (moon through the fallen vault and through the right-hand windows, the east window, the Abbess's
lamp), black water that mirrors it (second trace), and marched moon shafts. Used by the great hall and the boss frame.
Call setup(camera) first."""
import numpy as np
from px import *
from paint2d import *
from rm import *
from nave import *

cam = None
EAST_S = None
cv = None
BELL_ON = True
HERO_LANTERN = True
STUMP = None                      # (x, z) of a broken pier beside the camera, or None
LANT_OFF = np.array([-0.7, -0.8, 1.2])
LANT_COL = (2.6, 1.5, 0.55); LANT_R = 2.6


def setup(camera, canvas, bell=True, hero_lantern=True, stump=None, lantern=None):
    """lantern = (offset from the camera, colour, radius) of the hero's own light"""
    global cam, EAST_S, cv, BELL_ON, HERO_LANTERN, STUMP, LANT_OFF, LANT_COL, LANT_R
    cam = camera; cv = canvas; BELL_ON = bell; HERO_LANTERN = hero_lantern; STUMP = stump
    if lantern is not None:
        LANT_OFF, LANT_COL, LANT_R = np.asarray(lantern[0], float), lantern[1], lantern[2]
    EAST_S = cam.project((0.0, 9.5, P.zend))[:2]
    build()


P = NaveP(n=5, open_bays=(2, 3), a=4.8)
WL = 1.25                                                  # water level
ZS = P.zend - 5.2                                          # the saint
MOON = vnorm(np.array([0.72, 0.62, 0.20]))
ABBESS = np.array([-3.55, 7.45, ZS - 1.75])


def d_statue(p):
    q = p - np.array([0.0, 0.0, ZS])
    robe = np.maximum(sd_cone_y(q, (0, -1.0, 0), 2.5, 17.5), q[:, 1] - 9.7)
    fold = 0.10 * np.sin(np.arctan2(q[:, 2], q[:, 0]) * 9.0 + q[:, 1] * 0.5) * smooth(9.5, 4.0, q[:, 1])
    robe = robe + fold
    sh = sd_capsule3(q, (-1.3, 9.4, 0), (1.3, 9.4, 0), 0.9)
    head = sd_sphere(q, (0, 11.3, -0.25), 0.95)
    veil = sd_sphere(q * np.array([1, 0.86, 1]), (0, 11.55 * 0.86, 0.25), 1.28)
    ua = sd_capsule3(q, (-1.6, 9.2, 0), (-2.5, 7.5, -0.5), 0.55)
    fa = sd_capsule3(q, (-2.5, 7.5, -0.5), (-3.4, 7.15, -1.6), 0.42)
    hand = sd_box3(q, (-3.6, 7.05, -1.85), (0.62, 0.15, 0.62), r=0.12)
    fing = sd_capsule3(q, (-4.1, 7.1, -2.2), (-4.35, 7.5, -2.5), 0.14)
    stump = sd_capsule3(q, (1.6, 9.2, 0), (2.1, 7.9, -0.5), 0.55)                        # the other arm is broken off
    halo = np.maximum(np.abs(np.hypot(q[:, 0], q[:, 1] - 11.5) - 1.85) - 0.2, np.abs(q[:, 2] - 0.9) - 0.09)
    halo = np.maximum(halo, -(q[:, 0] - 0.9 + (q[:, 1] - 12.6) * 0.8))                     # a bite gone from the halo
    d = smin(robe, sh, 0.5)
    for o in (head, veil, ua, fa, hand, fing, stump, halo):
        d = np.minimum(d, o)
    return d


BELL_C = np.array([-2.75, 1.85, 1.7]); _ba = np.radians(-22.0)


def d_bell(p):
    q = p - BELL_C
    lx = q[:, 0] * np.cos(_ba) + q[:, 1] * np.sin(_ba)       # across
    ly = -q[:, 0] * np.sin(_ba) + q[:, 1] * np.cos(_ba)      # along the bell's axis (crown up)
    hgt = 1.2 - ly                                            # 0 at the crown .. 2.4 at the lip
    rad = np.hypot(lx, q[:, 2])
    prof = 0.42 + 0.95 * smooth(0.1, 2.2, hgt) ** 1.5 + 0.16 * smooth(2.0, 2.4, hgt)
    d = np.maximum((rad - prof) * 0.62, np.maximum(-hgt, hgt - 2.4))
    crown = np.maximum(np.abs(np.hypot(lx, ly - 1.42) - 0.24) - 0.085, np.abs(q[:, 2]) - 0.085)
    band = np.maximum((rad - prof - 0.05) * 0.62, np.minimum(np.abs(hgt - 2.05), np.abs(hgt - 0.75)) - 0.07)
    return np.minimum(np.minimum(d, crown), band)


def d_pews(p):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    qz, i = rep(z - 6.4, 1.9, 0, 8)
    ax = np.abs(x)
    gone = hash2(i, (x > 0) * 1.0, 21) < 0.2
    back = np.maximum(np.maximum(np.abs(ax - 2.6) - 1.35, np.abs(qz) - 0.06), y - (1.72 - 0.30 * hash2(i, (x > 0) * 1.0, 22)))
    seat = np.maximum(np.maximum(np.abs(ax - 2.6) - 1.35, np.abs(qz + 0.28) - 0.24), np.abs(y - 1.0) - 0.05)
    end = np.maximum(np.maximum(np.abs(np.abs(ax - 2.6) - 1.32) - 0.06, np.abs(qz + 0.2) - 0.36), y - 1.9)
    d = np.minimum(np.minimum(back, seat), end)
    return np.where(gone, 9.0, d)


def d_stump(p):
    """a pier broken off a little above the water, its upper drums lying beside it"""
    sx, sz = STUMP
    x, y, z = p[:, 0] - sx, p[:, 1], p[:, 2] - sz
    r = np.hypot(x, z)
    top = 2.62 + 0.10 * x - 0.06 * z + 0.20 * np.floor(3 * fbm(p[:, 0] / 0.45, p[:, 2] / 0.45, 2, seed=170)) / 3.0      # broken off in steps
    core = np.maximum(r - 0.80, y - top) * 0.8
    base = np.maximum(r - (1.00 - 0.18 * smooth(1.3, 1.9, y)), y - 1.9)
    q = np.stack([x - 1.35, y - 1.55, z + 0.55], 1)                                 # a fallen drum, lying on its side
    c, s_ = np.cos(0.5), np.sin(0.5)
    ax = q[:, 0] * c + q[:, 2] * s_; pr = np.hypot(q[:, 1], -q[:, 0] * s_ + q[:, 2] * c)
    drum = np.maximum(pr - 0.62, np.abs(ax) - 0.42)
    blk = sd_box3(p, (sx - 1.0, 1.35, sz - 1.1), (0.45, 0.32, 0.36), r=0.05)
    return np.minimum(np.minimum(core, base), np.minimum(drum, blk))


sc = None
MATS = None


def build():
    global sc, MATS
    sc = Scene()
    sc.add(lambda p: d_nave(p, P), 'nave').add(lambda p: d_piers(p, P), 'piers').add(lambda p: d_ribs(p, P), 'ribs')
    sc.add(bounded(d_statue, (-1.0, 6.5, ZS - 0.6), (3.8, 7.2, 2.6), 0.8), 'statue')
    if BELL_ON:
        sc.add(bounded(d_bell, BELL_C, (1.9, 2.0, 1.9), 0.6), 'bell')
    sc.add(bounded(d_pews, (0, 1.2, 14.0), (4.1, 1.0, 8.6), 0.6), 'pews')
    if STUMP is not None:
        sc.add(bounded(d_stump, (STUMP[0] + 0.2, 1.8, STUMP[1] - 0.2), (2.3, 1.8, 2.0), 0.5), 'stump')
    MATS = sc.mats()



def in_cler(z, y):
    """is (z, y) on the arcade wall inside a clerestory window?"""
    qz, _ = rep(z - P.z0 - P.bay / 2, P.bay, 0, P.n - 1)
    hw = P.bay / 2 - P.pw - 0.55
    return (arch_profile(qz, y, hw, P.vs - 1.3, 2.0) < 0) & (y > P.asp + P.ar + 1.3) & (np.abs(qz) > 0.09)


def moon_through_window(q):
    """a point of the nave is lit if its path to the moon crosses the right-hand wall inside a window"""
    tx = (P.a - q[:, 0]) / MOON[0]
    c = q + MOON * tx[:, None]
    return (q[:, 0] < P.a - 0.2) & (q[:, 0] > -P.a - 0.3) & in_cler(c[:, 2], c[:, 1])


def is_mat(mid, name):
    return np.isin(mid, [i for i, m in enumerate(MATS) if m == name])


def fog_colour(sx, sy):
    near = np.exp(-np.hypot((sx - EAST_S[0]) / 120.0, (sy - EAST_S[1]) / 150.0) ** 1.3)
    return mix(mix(C('teal1'), C('night2'), .45), mix(C('teal5'), C('night7'), .35), near)


def shade(p, n, mid, px_, ao, shadows=True):
    N = len(p)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    alb = np.zeros((N, 3)); emis = np.zeros((N, 3))
    u, v, ax = planar_uv(p, n)
    lod = lambda size: sat((px_ / size - 0.35) / 0.5)
    tide = WL + 2.3 + 0.8 * (fbm(u / 1.6, 0 * u, 3, seed=5) - .5) + 0.25 * (fbm(u / 0.3, 0 * u, 2, seed=6) - .5)

    def stone(seed, bw=1.0, bh=0.5, lo=('stone5', 'teal2', .30), hi=('stone8', 'night6', .30)):
        tone, joint, hh = masonry(u, v, bw, bh, seed=seed, px_u=np.maximum(px_, .02), px_v=np.maximum(px_, .02), jit=0.35)
        a = mix(mix(C(lo[0]), C(lo[1]), lo[2]), mix(C(hi[0]), C(hi[1]), hi[2]), sat(tone - 0.45))
        a = np.where((joint & (lod(bh) < 0.9))[:, None], C('stone2'), a)
        a = mix(a, np.broadcast_to(mix(C('stone6'), C('teal3'), .3), a.shape), lod(bh) * 0.7)
        st = fbm(u / 1.3, v / 3.5, 4, seed=seed + 1)
        a = a * (0.70 + 0.5 * st[:, None])
        wet = v < tide                                             # below the tide line: dark, green
        a = np.where(wet[:, None], a * np.array([0.62, 0.80, 0.70]), a)
        barn = wet & (fbm(u / 0.09, v / 0.09, 2, seed=seed + 2) > 0.68) & (px_ < 0.035) & (v > tide - 1.4)
        a = np.where(barn[:, None], mix(C('teal4'), C('bone3'), .4), a)
        drip = (~wet) & (fbm(u / 0.22, v / 3.0, 3, seed=seed + 3) > 0.66) & (v < tide + 3.0)
        a = np.where(drip[:, None], a * 0.78, a)
        return a

    m = is_mat(mid, 'nave')
    a = stone(100)
    vault = m & (y > P.vs + 0.1) & (np.abs(x) < P.a + 0.1)
    web = mix(mix(C('stone6'), C('teal3'), .35), mix(C('stone8'), C('night6'), .4), fbm(z / 2.2, x / 1.2, 4, seed=110))
    web = np.where((np.abs(np.mod(z - P.z0, P.bay) - P.bay / 2) < 0.08)[:, None] | (np.abs(x) < 0.07)[:, None], web * 0.6, web)
    a = np.where(vault[:, None], web, a)
    floor = m & (n[:, 1] > 0.7) & (y < 0.3)
    a = np.where(floor[:, None], mix(C('stone3'), C('teal1'), .5), a)
    alb[m] = a[m]
    gw, gm = glass_clerestory(p, P)
    gw &= m; gm &= m
    pane = hash2(np.floor(z / 0.45), np.floor(y / 0.6), 120)
    emis[gw] = (mix(C('night3'), C('teal3'), .5) * (0.35 + 0.5 * pane[:, None]) * np.where(x > 0, 1.5, 0.7)[:, None])[gw]
    alb[gw] = C('night2'); emis[gm] = 0; alb[gm] = C('stone2')
    ge, gt = glass_east(p, P, lancets=(-2.9, 0.0, 2.9), hw=1.05, sill=3.6, spring=11.2, rise=2.2, rose=(15.6, 1.7))
    ge &= m; gt &= m
    pe = hash2(np.floor(x / 0.42), np.floor(y / 0.55), 121)
    emis[ge] = (mix(mix(C('teal6'), C('night8'), .5), C('teal7'), sat(1.2 - np.abs(y - 9.5) / 6.5)) * (0.72 + 0.35 * pe[:, None]))[ge]
    alb[ge] = C('teal4'); emis[gt] = 0; alb[gt] = C('stone2')

    m = is_mat(mid, 'piers')
    drum = (np.mod(y, 0.95) < np.maximum(0.05, px_))
    pa = mix(mix(C('stone6'), C('teal2'), .25), mix(C('stone9'), C('bone3'), .35), fbm(np.arctan2(z, x) * 3, y / 1.7, 3, seed=130))
    pa = np.where(drum[:, None], pa * 0.6, pa)
    pa = np.where((y < tide)[:, None], pa * np.array([0.5, 0.72, 0.6]), pa)
    alb[m] = pa[m]
    m = is_mat(mid, 'stump')
    if m.any():                                                    # pale dressed stone in courses, chipped; the broken top is rubble core
        ang_ = np.arctan2(z - STUMP[1], x - STUMP[0])
        on_pier = np.hypot(x - STUMP[0], z - STUMP[1]) < 1.05
        uu_ = np.where(on_pier, ang_ * 0.82, u); vv_ = np.where(on_pier, y, v)
        tone, joint, hh = masonry(uu_, vv_, 0.52, 0.40, seed=175, px_u=np.maximum(px_, .008), px_v=np.maximum(px_, .008), jit=0.3)
        sa2 = mix(mix(C('stone6'), C('bone2'), .35), mix(C('stone9'), C('bone4'), .45), sat(tone - 0.45))
        sa2 = np.where(joint[:, None], C('stone2'), sa2)
        sa2 = sa2 * (0.74 + 0.42 * fbm(uu_ / 0.5, vv_ / 0.9, 4, seed=176))[:, None]
        chip = fbm(uu_ / 0.055, vv_ / 0.055, 2, seed=177) > 0.68
        sa2 = np.where(chip[:, None], sa2 * 0.70, sa2)
        topf = n[:, 1] > 0.6
        c1, c2, cid_, _a, _b = voronoi(x / 0.16, z / 0.16, seed=178)
        rub = mix(mix(C('stone5'), C('bone1'), .3), mix(C('stone8'), C('bone3'), .4), cid_)
        rub = np.where(((c2 - c1) < 0.12)[:, None], C('stone2'), rub)
        sa2 = np.where(topf[:, None], rub, sa2)
        wetl = y < WL + 0.32 + 0.12 * fbm(uu_ / 0.2, 0 * uu_, 2, seed=179)
        sa2 = np.where(wetl[:, None], sa2 * np.array([0.45, 0.58, 0.56]), sa2)
        alb[m] = sa2[m]
    m = is_mat(mid, 'ribs'); alb[m] = (mix(C('stone7'), C('bone3'), .35) * (0.75 + 0.4 * fbm(x / 0.5, y / 0.5, 3, seed=131))[:, None])[m]
    m = is_mat(mid, 'pews'); alb[m] = (mix(C('rust2'), C('teal2'), .45) * (0.7 + 0.6 * fbm(x / 0.9, y / 0.08, 3, seed=140))[:, None])[m]
    m = is_mat(mid, 'statue')
    sa = mix(mix(C('stone5'), C('teal3'), .4), mix(C('stone8'), C('teal5'), .3), fbm(x / 0.9, y / 2.2, 4, seed=150))
    sa = np.where((fbm(x / 0.5, y / 4.0, 3, seed=151) > 0.62)[:, None], sa * np.array([0.6, 0.8, 0.65]), sa)   # weed and runs of green
    sa = np.where((np.mod(y, 1.15) < np.maximum(0.07, px_))[:, None], sa * 0.6, sa)                     # it is built of drums
    alb[m] = sa[m]
    m = is_mat(mid, 'bell')
    ba = mix(mix(C('teal3'), C('steel3'), .5), mix(C('teal5'), C('steel5'), .45), fbm(x / 0.5, y / 0.35, 4, seed=160))
    ba = np.where((fbm(x / 0.10, y / 0.45, 3, seed=161) > 0.62)[:, None], mix(C('teal6'), C('teal4'), .4), ba)   # verdigris runs
    ba = np.where((y < WL + 0.5 + 0.2 * fbm(x / 0.3, z / 0.3, 2, seed=162))[:, None], ba * np.array([0.5, 0.7, 0.6]), ba)
    alb[m] = ba[m]

    L = hemi(n, (0.150, 0.235, 0.255), (0.060, 0.100, 0.110)) * (0.30 + 0.70 * ao[:, None])
    mc = np.array([0.80, 1.12, 1.02]) * 1.5
    L += light_dir(p, n, MOON, mc, wrap=0.05, scene=sc if shadows else None, maxt=30.0, k=12, steps=36)
    L += light_dir(p, n, MOON, mc * 0.9, wrap=0.05) * moon_through_window(p)[:, None]
    L += light_point(p, n, (0.0, 9.0, P.zend - 1.2), np.array([0.55, 0.98, 0.92]) * 3.2, 9.0, wrap=0.4)
    L += light_point(p, n, ABBESS + np.array([0.3, 1.0, -0.3]), (2.8, 0.35, 0.28), 1.3, wrap=0.4)
    if HERO_LANTERN:
        L += light_point(p, n, cam.pos + LANT_OFF, LANT_COL, LANT_R, wrap=0.3, scene=sc if shadows else None, k=7, steps=24)      # the hero's own lantern
    col = alb * L + emis
    return col, emis


def fogged(col, depth, sx, sy):
    f = 1 - np.exp(-(depth / 44.0) ** 1.15)
    return col * (1 - f[:, None]) + fog_colour(sx, sy) * f[:, None], f


def sky_colour(rd):
    k = sat(rd[:, 1] * 1.2)
    s = mix(mix(C('teal4'), C('night6'), .5), mix(C('night4'), C('teal3'), .5), k)
    cl = fbm(rd[:, 0] / (rd[:, 1] + 0.3) * 2.2, rd[:, 2] / (rd[:, 1] + 0.3) * 2.2, 4, seed=8)
    return np.where((cl > 0.55)[:, None], mix(C('night7'), C('teal5'), .5), s)


def paint():
    g = render(sc, cam, tmax=80.0, steps=220, ao=True, ao_scale=0.5)
    rd = g.rd.reshape(-1, 3)
    n_all = W * H
    sx = (np.arange(n_all) % W) + 0.5; sy = (np.arange(n_all) // W) + 0.5
    out = np.zeros((n_all, 3)); em_img = np.zeros((n_all, 3))
    hit = g.hit.reshape(-1); t = g.t.reshape(-1)
    # dry scene
    col, emis = shade(g.p, g.n, g.mid, g.px, g.ao)
    dep = (g.p - cam.pos) @ cam.f
    colf, f = fogged(col, dep, sx[g.idx], sy[g.idx])
    out[g.idx] = colf; em_img[g.idx] = emis * (1 - f[:, None]) * 0.6
    miss = ~hit
    out[miss] = sky_colour(rd[miss])
    # water: reflect, trace again, shade, break into dashes
    tw = np.where(rd[:, 1] < -1e-4, (WL - cam.pos[1]) / np.minimum(rd[:, 1], -1e-4), 1e9)
    water = (tw < t) & (tw < 79)
    wi = np.nonzero(water)[0]
    wp = cam.pos + rd[wi] * tw[wi, None]
    rip = (vnoise(sx[wi] / 13.0, sy[wi] / 1.15, 31) - .5) * 2
    rip2 = (vnoise(sx[wi] / 5.0 + 9, sy[wi] / 2.3, 32) - .5) * 2
    rr = rd[wi].copy(); rr[:, 1] = -rr[:, 1]
    rr[:, 0] += 0.030 * rip + 0.012 * rip2; rr[:, 1] *= (1 + 0.22 * rip2 + 0.12 * rip)
    rr = vnorm(rr)
    o2 = wp + np.array([0, 0.02, 0])
    t2, hit2 = march(sc, o2, rr, tmax=70.0, steps=140, focal=cam.focal)
    p2 = o2 + rr * t2[:, None]
    refl = np.zeros((len(wi), 3))
    h2 = np.nonzero(hit2)[0]
    if len(h2):
        hh = np.maximum(0.004, 0.8 * (tw[wi][h2] + t2[h2]) / cam.focal)
        n2 = normals(sc, p2[h2], hh)
        mid2 = sc.ident(p2[h2])
        c2, e2 = shade(p2[h2], n2, mid2, (tw[wi][h2] + t2[h2]) / cam.focal, np.ones(len(h2)), shadows=True)
        c2f, f2 = fogged(c2, tw[wi][h2] + t2[h2], sx[wi][h2], sy[wi][h2])
        refl[h2] = c2f
        em_img[wi[h2]] = e2 * (1 - f2[:, None]) * 0.35
    refl[~hit2] = sky_colour(rr[~hit2])
    F = 0.42 + 0.5 * (1 - np.clip(-rd[wi, 1], 0, 1)) ** 4
    base = mix(C('teal0'), C('night1'), .5) * 0.9
    wc = base * (1 - F[:, None]) + refl * F[:, None] * 0.88
    wf = 1 - np.exp(-(tw[wi] / 60.0) ** 1.1)
    wc = wc * (1 - wf[:, None]) + fog_colour(sx[wi], sy[wi]) * wf[:, None]
    out[wi] = wc
    cv.rgb = out.reshape(H, W, 3)
    cv.emis = em_img.reshape(H, W, 3)
    cv.water = water.reshape(H, W)
    cv.tw = np.where(water, tw, 1e9).reshape(H, W)
    cv.nodither[:] = True
    cv.m_statue = to_image(g, is_mat(g.mid, 'statue').astype(float)) > 0.5
    D = np.where(water, tw, np.where(hit, (rd @ cam.f) * t, 1e9)).reshape(H, W)
    return g, D, rd


def shafts(D, RD, strength=1.0):

    # ---- moon shafts: march the view rays, a sample is lit if its path to the moon leaves through the fallen bays
    K = 40
    tmaxs = np.minimum(D.reshape(-1), 46.0)
    acc = np.zeros(W * H)
    e1 = vnorm(np.cross(MOON, [0, 0, 1.0])); e2 = np.cross(MOON, e1)
    for k in range(K):
        tk = (k + 0.5) / K * tmaxs
        q = cam.pos + RD * tk[:, None]
        tc = (P.vs + 2.4 - q[:, 1]) / MOON[1]
        c = q + MOON * tc[:, None]
        ib = np.floor((c[:, 2] - P.z0) / P.bay); zl = (c[:, 2] - P.z0) / P.bay - ib
        edge = 0.9 * (fbm(c[:, 0] / 1.3, c[:, 2] / 1.3, 3, seed=7) - .5)
        lit = np.isin(ib, P.open_bays) & (np.abs(c[:, 0]) < P.a - 0.55 + edge) & (zl > 0.07) & (zl < 0.93) & (np.abs(q[:, 0]) < P.a + 0.1) & (q[:, 1] > WL)
        streak = smooth(0.30, 0.62, fbm((q @ e1) / 0.55, (q @ e2) / 0.55, 3, seed=40))
        acc += (lit * streak * 0.8 + moon_through_window(q) * (q[:, 1] > WL) * 0.75) * (tmaxs / K)
    shaft = blur((acc * 0.040).reshape(H, W), 1.6)
    shaft = np.clip(shaft + 0.05 * (vnoise(X / 3.0, Y / 3.0, 77) - .5) * (shaft > 0.02), 0, 0.62)
    cv.rgb = cv.rgb + np.array([0.46, 0.84, 0.78]) * shaft[..., None] * strength
