"""Frame 4 - Battle: Vespers in the Crimson Cathedral.
The nave is sphere-traced (nave.py): piers, banners, a gold-bordered runner, candle stands, the red glass over the
altar as the lit far plane. Three of the parish at three distances and in three poses (enemies.py), lit by the hero's
lantern from the front and rimmed by the glass behind. The hero's bell-lantern and sword frame the stage; the HUD bands
(y 0-16 and 290-360) are left as plain dark iron."""
import numpy as np
from px import *
from paint2d import *
from rm import *
from nave import *
from fig import *
from viewmodels import *
from enemies import *

rng = np.random.default_rng(4)
cv = Canvas()
P = NaveP(a=4.3, wt=0.9, b=8.6, ah=7.0, bay=5.5, n=5, z0=2.6, pw=0.8, asp=5.0, ar=2.6, vs=10.0, vr=4.5)
cam = Camera(pos=(0.0, 1.55, -1.0), yaw=0.0, focal=343.0, cx=320.0, cy=136.0)
EAST_S = cam.project((0.0, 6.5, P.zend))[:2]
STANDS = [(-2.15, 3.6), (2.15, 3.6), (-2.15, 8.2), (2.15, 8.2), (-2.15, 12.8), (2.15, 12.8), (-2.15, 17.4), (2.15, 17.4)]
LANT_W = cam.pos + np.array([-0.75, -0.30, 1.0])
ALTAR_Z = P.zend - 4.2


def d_stands(p):
    d = np.full(len(p), 9.0)
    for (sx, sz) in STANDS:
        q = p - np.array([sx, 0, sz])
        r = np.hypot(q[:, 0], q[:, 2])
        stem = np.maximum(r - 0.035, q[:, 1] - 1.42)
        foot = np.maximum(r - (0.22 - 0.5 * q[:, 1]), q[:, 1] - 0.3)
        dish = np.maximum(r - 0.17, np.abs(q[:, 1] - 1.43) - 0.025)
        knop = np.sqrt(r * r + (q[:, 1] - 0.85) ** 2) - 0.075
        cands = np.maximum(np.minimum(np.hypot(q[:, 0], q[:, 2]) - 0.03, np.hypot(np.abs(q[:, 0]) - 0.1, q[:, 2]) - 0.026), np.abs(q[:, 1] - 1.56) - 0.11)
        d = np.minimum(d, np.minimum(np.minimum(stem, foot), np.minimum(np.minimum(dish, knop), cands)))
    return d


def d_banners(p):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    qz, i = rep(z - P.z0, P.bay, 0, P.n)
    ax = np.abs(x)
    sway = 0.05 * np.sin(y * 2.3 + i * 1.7)
    tail = 2.1 + 0.35 * np.abs(qz) / 0.5                                 # swallow-tailed
    d = np.maximum(np.maximum(np.abs(ax - (P.a - 0.42) - sway) - 0.02, np.abs(qz) - 0.5), np.maximum(y - 6.3, tail - y))
    rod = np.maximum(np.hypot(ax - (P.a - 0.42), y - 6.32) - 0.04, np.abs(qz) - 0.62)
    return np.minimum(d * 0.8, rod)


def d_altar(p):
    q = p - np.array([0.0, 0.0, ALTAR_Z])
    s1 = sd_box3(q, (0, 0.14, 0.3), (2.9, 0.14, 2.0)); s2 = sd_box3(q, (0, 0.42, 0.7), (2.3, 0.14, 1.5))
    tab = sd_box3(q, (0, 1.1, 1.2), (1.45, 0.55, 0.55))
    rer = sd_box3(q, (0, 2.4, 2.1), (1.9, 1.85, 0.16))                    # reredos
    rtop = sd_prism_x(q, (0, 4.25, 2.1), 0.16, 1.1, 1.9) if False else sd_box3(q, (0, 4.5, 2.1), (0.5, 0.5, 0.16))
    cds = np.maximum(np.hypot(np.abs(np.abs(q[:, 0]) - 0.75) - 0.32, q[:, 2] - 1.2) - 0.035, np.abs(q[:, 1] - 2.05) - 0.42)
    d = np.minimum(np.minimum(s1, s2), np.minimum(np.minimum(tab, rer), np.minimum(rtop, cds)))
    return d


sc = Scene()
sc.add(lambda p: d_nave(p, P), 'nave').add(lambda p: d_piers(p, P), 'piers').add(lambda p: d_ribs(p, P), 'ribs')
sc.add(bounded(d_stands, (0, 0.9, 10.5), (2.5, 0.95, 7.3), 0.4), 'stands')
sc.add(d_banners, 'banners')
sc.add(bounded(d_altar, (0, 2.5, ALTAR_Z + 1.0), (3.0, 2.6, 2.4), 0.5), 'altar')


def paint():
    g = render(sc, cam, tmax=70.0, steps=220, ao=True, ao_scale=0.35)
    p, n, px_ = g.p, g.n, g.px
    N = len(p)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    alb = np.zeros((N, 3)); emis = np.zeros((N, 3)); spec = np.zeros(N)
    u, v, ax = planar_uv(p, n)
    lod = lambda size: sat((px_ / size - 0.35) / 0.5)
    m = mat_mask(g, 'nave')
    tone, joint, hh = masonry(u, v, 0.9, 0.45, seed=200, px_u=np.maximum(px_, .015), px_v=np.maximum(px_, .015), jit=0.35)
    a = mix(mix(C('stone5'), C('night3'), .35), mix(C('stone8'), C('night5'), .30), sat(tone - 0.45))
    a = np.where((joint & (lod(0.45) < 0.9))[:, None], C('stone2'), a)
    a = mix(a, np.broadcast_to(mix(C('stone6'), C('violet3'), .4), a.shape), lod(0.45) * 0.7)
    a = a * (0.72 + 0.5 * fbm(u / 1.2, v / 3.0, 4, seed=201)[:, None])
    soot = (v > 3.0) & (fbm(u / 0.5, v / 4.0, 3, seed=202) > 0.62)
    a = np.where(soot[:, None], a * 0.7, a)
    floor = m & (n[:, 1] > 0.7) & (y < 0.2)
    tx = np.floor(x / 0.72 + 0.5); tz = np.floor(z / 0.72)
    fx = np.mod(x / 0.72 + 0.5, 1.0); fz = np.mod(z / 0.72, 1.0)
    dark = np.mod(tx + tz, 2) > 0.5
    tile = np.where(dark[:, None], mix(C('stone4'), C('violet2'), .4), mix(C('stone8'), C('bone2'), .4)) * (0.82 + 0.3 * hash2(tx, tz, 203))[:, None]
    gl = np.maximum(0.03, px_ / 0.72)
    tile = np.where(((fx < gl) | (fz < gl * 1.6))[:, None] & (lod(0.72) < 0.8)[:, None], C('stone2'), tile)
    tile = tile * (0.75 + 0.4 * fbm(x / 0.9, z / 1.6, 3, seed=204))[:, None]
    run = floor & (np.abs(x) < 1.25)
    border = run & (np.abs(np.abs(x) - 1.08) < 0.05)
    lz = np.mod(z, 1.4) - 0.7
    motif = run & (np.abs(x) < 0.9) & (np.abs(np.abs(x) + np.abs(lz) * 0.9 - 0.52) < 0.045)
    carpet = mix(C('blood2'), C('blood3'), .55) * (0.75 + 0.4 * fbm(x / 0.3, z / 0.6, 3, seed=205))[:, None]
    carpet = np.where((border | motif)[:, None], mix(C('gold2'), C('gold3'), .6), carpet)
    worn = run & (fbm(x / 0.35, z / 1.2, 3, seed=206) > 0.68)
    carpet = np.where(worn[:, None], carpet * 0.6, carpet)
    stain = floor & (fbm(x / 0.8, z / 1.0, 3, seed=207) > 0.70) & (z < 9)
    tile = np.where(run[:, None], carpet, tile)
    tile = np.where(stain[:, None], mix(C('blood1'), C('blood2'), .5), tile)
    a = np.where(floor[:, None], tile, a)
    alb[m] = a[m]; spec[m & floor & ~run] = 0.5; spec[stain & m] = 1.0
    gw, gm = glass_clerestory(p, P); gw &= m; gm &= m
    pane = hash2(np.floor(z / 0.4), np.floor(y / 0.5), 210)
    emis[gw] = (mix(C('blood3'), C('blood5'), pane) * 0.9)[gw]; alb[gw] = C('blood1'); emis[gm] = 0; alb[gm] = C('stone1')
    ge, gt = glass_east(p, P, lancets=(-2.5, 0.0, 2.5), hw=0.95, sill=3.4, spring=7.6, rise=1.9, rose=(11.6, 1.5)); ge &= m; gt &= m
    pe = hash2(np.floor(x / 0.36), np.floor(y / 0.46), 211)
    fig_ = (np.abs(np.mod(x + 1.25, 2.5) - 1.25) < 0.33) & (y > 4.4) & (y < 6.9)             # saints in the lancets, darker
    ecol = mix(mix(C('blood5'), C('blood6'), pe), mix(C('gold5'), C('blood7'), .5), sat(1.15 - np.hypot(x / 3.2, (y - 7.3) / 4.2)) * (pe > 0.55))
    ecol = np.where(fig_[:, None], mix(C('blood3'), C('violet3'), .3) * (0.8 + 0.5 * pe[:, None]), ecol)
    emis[ge] = (ecol * 1.25)[ge]; alb[ge] = C('blood3'); emis[gt] = 0; alb[gt] = C('stone1')
    m = mat_mask(g, 'piers')
    pa = mix(mix(C('stone6'), C('violet3'), .35), mix(C('stone9'), C('bone3'), .3), fbm(np.arctan2(z, x) * 3, y / 1.5, 3, seed=220))
    pa = np.where((np.mod(y, 0.85) < np.maximum(0.045, px_))[:, None], pa * 0.6, pa)
    alb[m] = pa[m]
    m = mat_mask(g, 'ribs'); alb[m] = (mix(C('stone7'), C('violet4'), .3) * (0.75 + 0.4 * fbm(x / 0.5, y / 0.5, 3, seed=221))[:, None])[m]
    m = mat_mask(g, 'stands'); alb[m] = np.where((y > 1.46)[:, None], C('bone5'), mix(C('gold2'), C('rust3'), .5))[m]; spec[m & (y <= 1.46)] = 0.6
    m = mat_mask(g, 'banners')
    qz, ib = rep(z - P.z0, P.bay, 0, P.n)
    ba = mix(C('blood3'), C('blood5'), .5) * (0.75 + 0.4 * fbm(qz / 0.25, y / 0.9, 3, seed=230))[:, None]
    sig = (np.abs(np.hypot(qz, y - 4.6) - 0.28) < 0.05) | ((np.abs(qz) < 0.05) & (np.abs(y - 4.6) < 0.5)) | ((np.abs(y - 4.75) < 0.05) & (np.abs(qz) < 0.2))
    ba = np.where((sig | (np.abs(np.abs(qz) - 0.43) < 0.03) | (np.abs(y - 6.15) < 0.06))[:, None], mix(C('gold3'), C('gold4'), .5), ba)
    alb[m] = ba[m]
    m = mat_mask(g, 'altar')
    q = p - np.array([0, 0, ALTAR_Z])
    aa = mix(mix(C('stone6'), C('violet3'), .3), mix(C('stone8'), C('bone2'), .3), fbm(x / 0.6, y / 0.6, 3, seed=240))
    cloth = (q[:, 1] > 0.6) & (q[:, 1] < 1.7) & (q[:, 2] < 1.8)
    aa = np.where(cloth[:, None], np.where((np.abs(y - 1.0) < 0.06)[:, None] | (np.abs(np.abs(x) - 1.2) < 0.05)[:, None], C('gold4'), mix(C('blood4'), C('blood5'), .5)), aa)
    rer = q[:, 2] > 1.9
    aa = np.where(rer[:, None], np.where(((np.mod(x + 0.475, 0.95) < 0.07) | (np.abs(y - 3.9) < 0.07))[:, None], C('gold3'), mix(C('rust2'), C('blood2'), .5)), aa)
    cd = (np.abs(np.hypot(np.abs(np.abs(x) - 0.75) - 0.32, q[:, 2] - 1.2)) < 0.06) & (q[:, 1] > 1.6)
    aa = np.where(cd[:, None], C('bone5'), aa)
    alb[m] = aa[m]

    L = hemi(n, (0.150, 0.110, 0.200), (0.085, 0.060, 0.100)) * (0.30 + 0.70 * g.ao[:, None])
    L += light_point(p, n, (0.0, 6.5, P.zend - 1.2), (3.0, 0.60, 0.50), 6.0, wrap=0.3)
    L += light_point(p, n, (0.0, 3.0, ALTAR_Z + 0.6), (2.2, 1.2, 0.5), 2.6, wrap=0.3)
    for (sx, sz) in STANDS:
        L += light_point(p, n, (sx, 1.78, sz), (2.0, 1.12, 0.42), 1.25, wrap=0.3) * (0.4 + 0.6 * g.ao[:, None])
    L += light_point(p, n, LANT_W, (2.4, 1.45, 0.60), 2.2, wrap=0.25, scene=sc, k=7, steps=26)
    col = alb * L
    vdir = vnorm(p - cam.pos); refl = vdir - 2 * (vdir * n).sum(-1)[:, None] * n
    gdir = vnorm(np.array([0.0, 6.5, P.zend - 0.5]) - p)
    sdot = np.clip((refl * gdir).sum(-1), 0, 1)
    sy0 = (g.idx // W).astype(float); sx0 = (g.idx % W).astype(float)
    dash = smooth(0.40, 0.60, fbm(sx0 / 8.0, sy0 / 1.4, 2, seed=250))
    col += (spec * sdot ** 14 * dash)[:, None] * np.array([1.0, 0.24, 0.20]) * 0.8
    col *= (0.94 + 0.12 * vnoise(sx0 / 2.6, sy0 / 2.6, 251))[:, None]
    col += emis
    depth = (p - cam.pos) @ cam.f
    near_e = np.exp(-np.hypot((sx0 - EAST_S[0]) / 150.0, (sy0 - EAST_S[1]) / 120.0) ** 1.3)
    fogc = mix(mix(C('violet1'), C('night2'), .5), mix(C('blood3'), C('violet3'), .5), near_e)
    f = 1 - np.exp(-(depth / 30.0) ** 1.2)
    col = col * (1 - f[:, None]) + fogc * f[:, None]
    cv.rgb = to_image(g, col)
    cv.emis = to_image(g, emis * (1 - f[:, None]) * 0.55)
    cv.nodither[:] = True
    return g, depth


g, depth = paint()
D = to_image(g, depth, fill=1e9)


def fog_at(d, sx, sy):
    near_e = np.exp(-np.hypot((sx - EAST_S[0]) / 150.0, (sy - EAST_S[1]) / 120.0) ** 1.3)
    return mix(mix(C('violet1'), C('night2'), .5), mix(C('blood3'), C('violet3'), .5), near_e), 1 - np.exp(-(d / 30.0) ** 1.2)


# ---- flames on the stands and the altar
for (sx, sz) in STANDS + [(-1.07, ALTAR_Z + 1.2), (-0.43, ALTAR_Z + 1.2), (0.43, ALTAR_Z + 1.2), (1.07, ALTAR_Z + 1.2)]:
    top = 1.70 if sz < ALTAR_Z else 2.50
    for off in ((0.0,), (-0.1, 0.0, 0.1))[1 if sz < ALTAR_Z else 0]:
        px_, py_, pz_ = cam.project((sx + off, top + (0.0 if off == 0 else -0.03), sz))
        hgt = max(1.6, 0.09 / pz_ * cam.focal)
        fl = (np.hypot((X - px_) / max(0.8, hgt * 0.42), (Y - (py_ - hgt * 0.5)) / hgt) < 1) & (D > pz_ - 0.4)
        cv.rgb[fl] = C('gold6'); cv.emis[fl] += C('gold5') * min(1.0, 3.5 / pz_ + 0.4)
        cv.rgb[fl & (Y > py_ - hgt * 0.5)] = C('gold7')

# ---- the parish, far to near
INK = INKV


def stand(fn, wpos, seed, lantern=1.0, warm_extra=0.0, **kw):
    sx, sy, sz = cam.project(wpos)
    Hh = 1.8 / sz * cam.focal
    sp = Sprite()
    info = fn(sp, sx, sy, Hh, seed=seed)
    fc, fa = fog_at(sz, sx, sy - Hh / 2)
    sh = np.hypot((X - sx) / (Hh * 0.30), (Y - sy - 1) / (Hh * 0.045)) < 1
    cv.rgb[sh & (D > sz - 0.5)] *= 0.45                                          # contact shadow on the floor
    k = lantern
    lights = [dict(dir=(-0.50, 0.42, 0.76), col=(1.25 * k + warm_extra, 0.88 * k + warm_extra * 0.6, 0.55 * k + warm_extra * 0.25), wrap=0.15),
              dict(dir=(0.78, -0.34, -0.52), col=(1.25, 0.26, 0.22), wrap=0.0),
              dict(dir=(-0.78, -0.34, -0.52), col=(1.05, 0.22, 0.20), wrap=0.0)]
    sp.draw(cv, (0.085, 0.060, 0.105), lights, outline=INK * (1 - fa) + fc * fa, fog=(fc, fa * 0.85), seed=seed, **kw)
    return info, sp, (sx, sy, Hh)


pinfo, psp, pgeo = stand(priest, (0.42, 0.0, 8.6), 3, lantern=0.35, warm_extra=0.25)
cv.emis[int(pinfo['chalice'][1]) - 1:int(pinfo['chalice'][1]) + 2, int(pinfo['chalice'][0]) - 1:int(pinfo['chalice'][0]) + 2] += C('blood7') * 1.4
zinfo, zsp, zgeo = stand(zealot, (1.25, 0.0, 4.5), 2, lantern=0.62)
cinfo, csp, cgeo = stand(cultist, (-0.80, 0.0, 2.55), 1, lantern=1.0)

# ---- the hero's hands
AMB = (0.15, 0.11, 0.12)
left = Sprite()
sleeve_and_cuff(left, (-34, 306), (38, 176), r0=34, r1=22, seed=1, flip=-1)
FLX, FLY = bell_lantern(left, 66, 184, z0=10)
fist(left, 64, 163, np.pi / 2, z0=40, seed=2, flip=-1, r=7.0, spread=10.5, flen=22, n=3)
left.draw(cv, AMB, [dict(pos=(FLX, FLY, 46), radius=60, col=(2.3, 1.45, 0.55), wrap=0.25),
                    dict(dir=(0.45, -0.45, 0.78), col=(0.5, 0.34, 0.2), wrap=0.1),
                    dict(dir=(0.88, -0.30, -0.36), col=(0.95, 0.22, 0.2), wrap=0.0)], outline=INK, seed=1)
right = Sprite(); head = Sprite()
GU = (566.0, 244.0); TP = (497.0, 48.0)
sleeve_and_cuff(right, (672, 344), (606, 288), r0=38, r1=25, seed=11, flip=1)
SW = sword(right, GU, TP, seed=12, w0=13.5, w1=4.6, head=head)
fist(right, GU[0] - SW[0] * 26, GU[1] - SW[1] * 26, np.arctan2(SW[1], SW[0]), z0=40, seed=13, flip=-1, r=7.4, spread=11.0, flen=24)
head.draw(cv, (0.22, 0.22, 0.30), [dict(dir=(-0.86, 0.28, 0.42), col=(0.62, 0.40, 0.18), wrap=0.1),
                                   dict(dir=(-0.45, -0.50, 0.74), col=(0.34, 0.30, 0.42), wrap=0.1),
                                   dict(dir=(-0.80, -0.50, -0.32), col=(1.2, 0.3, 0.26), wrap=0.0)], outline=INK, seed=3, bands=5)
right.draw(cv, AMB, [dict(dir=(-0.86, 0.28, 0.42), col=(1.25, 0.78, 0.32), wrap=0.15),
                     dict(dir=(-0.80, -0.50, -0.32), col=(0.95, 0.22, 0.2), wrap=0.0)], outline=INK, seed=2)

# ---- HUD bands: plain dark iron
for (y0, y1) in ((0, 16), (290, 360)):
    band = (Y >= y0) & (Y < y1)
    tex = 0.96 + 0.08 * (fbm(X / 60.0, Y / 3.0, 2, seed=300) > 0.55)
    cv.rgb[band] = (mix(C('steel1'), C('stone2'), .5) * tex[..., None])[band]
    cv.emis[band] = 0
edge_c = C('steel3')
cv.rgb[15, :] = C('stone1'); cv.rgb[14, :] = edge_c
cv.rgb[290, :] = C('stone1'); cv.rgb[291, :] = edge_c; cv.rgb[292, :] = mix(C('steel2'), C('stone2'), .5)
cv.rgb[359, :] = C('stone1')
RIVETS = [(x_, y_) for x_ in range(8, 640, 78) for y_ in (7,)] + [(x_, y_) for x_ in (8, 632) for y_ in (300, 350)] + [(x_, 300) for x_ in range(86, 600, 78)]


def post(idx):
    for (rx, ry) in RIVETS:
        put_rows(idx, rx - 1, ry - 1, ['.h.', 'hmd', '.d.'], dict(h='steel4', m='steel3', d='stone1'))
    for (ex, ey) in cinfo['eyes']:                               # a wet glint in each eye-hole of the mask
        put(idx, int(ex), int(ey), 'blood6')
    bx, by = zinfo['slit']
    put(idx, int(bx) - 3, int(by), 'blood6'); put(idx, int(bx) + 3, int(by), 'blood6')
    return idx


if __name__ == '__main__':
    finish(cv, '04-battle-crimson-vespers', post=post, glow_sig=(1.5, 5, 14), glow_w=(0.8, 0.5, 0.35), floor=mix(C('violet0'), C('night1'), .5) * 0.55,
           crop=(0, 16, 640, 290))
