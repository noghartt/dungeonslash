"""Frame 6 - Respite: the wayside shrine on the Gallows Road above Gravenhold.
Warm near, cold far: a campfire and a shrine of ex-votos (wax hands, hearts, legs, painted eyes hung as offerings,
from the shrine and from the old tree) against a moonlit valley of fog with the gallows on its hill.
Ground, shrine, tree and the sexton's kit are sphere-traced and lit by the fire (with shadows); sky, far valley,
foliage, flames and offerings are painted in 2-D; the hero's hands warm at the fire."""
import numpy as np
from px import *
from paint2d import *
from rm import *
from fig import *
from viewmodels import bell_lantern, LEATHER, LEATHER_L, LEATHER_D, WOOL
from enemies import claw_hand, limb

rng = np.random.default_rng(6)
cv = Canvas()
HOR = 176
cam = Camera(pos=(0.0, 1.3, 0.0), yaw=0.0, focal=360.0, cx=320.0, cy=float(HOR))
FIRE = np.array([-0.78, 0.0, 3.75])
SHR = np.array([1.42, 0.0, 4.0]); SYAW = np.radians(24.0)
TREE = np.array([-2.35, 0.0, 3.3])
SPADE = np.array([-1.62, 0.0, 3.45])
MOON = (240.0, 126.0, 21.0)
MOON_DIR = vnorm(np.array([(MOON[0] - cam.cx) / cam.focal, (cam.cy - MOON[1]) / cam.focal, 1.0]))

# =================================================================== sky and the cold valley (2-D)
t = sat(Y / 235.0)
sky = gradient(t + 0.10 * (fbm(X / 140.0, Y / 40.0, 3, seed=1) - .5), [(0.0, mix(C('night0'), C('night1'), .6)), (0.25, C('night1')), (0.50, C('night2')),
                                                                       (0.72, C('night3')), (0.88, mix(C('night4'), C('violet3'), .25)), (1.0, C('night5'))])
md = np.hypot(X - MOON[0], Y - MOON[1])
sky = 1 - (1 - sky) * (1 - C('night5') * np.exp(-md / 60.0)[..., None] * 0.8)
cv.rgb[:] = sky
mm = md < MOON[2]
n1 = fbm(X / 9.0, Y / 8.0, 4, seed=3)
cv.fill(mm, np.where((n1 > 0.55)[..., None], C('night8'), C('night9')))
cv.emis[mm] = C('night7') * 0.45
st = (hash2(X, Y, 5) > 0.9982) & (Y < 150) & ~mm
cv.rgb[st] = C('night7'); cv.rgb[st & (hash2(X, Y, 6) > 0.6)] = C('night5')


def billow(seed, sx, sy, octaves=4):
    u = X / sx; v = Y / sy
    s = 0; a = 1; tot = 0
    for o in range(octaves):
        s = s + a * np.abs(2 * vnoise(u, v, seed + o * 13) - 1); tot += a; a *= 0.5; u = u * 2.03 + 5.1; v = v * 2.03 + 1.7
    return 1 - s / tot


e = fbm(X / 170.0, Y / 40.0, 3, seed=11) + 0.20 * (billow(12, 50, 15) - 0.55) - (0.54 + 0.16 * np.exp(-(md / 30.0) ** 2) - 0.05 * sat((Y - 60) / 100.0))
cm = e > 0
th = sat(e / 0.10)
gl = sat(np.exp(-md / 95.0) * (1.25 - 1.0 * th) + 0.10)
ccol = gradient(gl, [(0.0, mix(C('night1'), C('night2'), .5)), (0.14, C('night2')), (0.28, C('night3')), (0.44, C('night4')), (0.62, C('night6')), (0.85, C('night8'))])
cv.fill(cm & ~mm, ccol)
# the valley: a far ridge with the gallows, fog banks, the village's roofs and a few windows
ridge = 170 - 16 * np.exp(-((X - 232) / 60.0) ** 2) - 6 * fbm(X / 70.0, 0 * X, 3, seed=20) - 2 * (hash2(np.floor(X / 3), 0, 21) > 0.6)
far = Y > ridge
cv.fill(far, np.broadcast_to(mix(C('night3'), C('night4'), .3), cv.rgb.shape))
gal = line_mask([(228, 156), (228, 112)], 2) | line_mask([(227, 113), (256, 113)], 2) | line_mask([(228, 124), (239, 113)], 1) | line_mask([(250, 113), (250, 123)], 1)
gal |= poly_mask([(248, 123), (253, 123), (254, 128), (254, 138), (251, 144), (249, 138), (247, 128)]) | line_mask([(220, 156), (238, 156)], 2)
cv.fill(gal, np.broadcast_to(mix(C('night1'), C('night2'), .5), cv.rgb.shape))
roofs = np.zeros((H, W), bool)
WIN = []
for (x0, w_, h_) in [(286, 16, 13), (300, 12, 18), (318, 18, 12), (338, 13, 16), (352, 16, 11), (270, 12, 9), (366, 14, 14), (128, 14, 10), (144, 10, 14)]:
    base = 196
    roofs |= poly_mask([(x0, base), (x0, base - h_ + 6), (x0 + w_ / 2, base - h_), (x0 + w_, base - h_ + 6), (x0 + w_, base)])
    if rng.uniform() < 0.7:
        WIN.append((x0 + int(rng.integers(2, w_ - 3)), base - h_ + 8 + int(rng.integers(0, 3))))
spire = poly_mask([(326, 196), (326, 172), (329, 158), (332, 172), (332, 196)])
cv.fill(roofs | spire, np.broadcast_to(mix(C('night3'), C('night2'), .5), cv.rgb.shape))
cv.fill(rim(roofs | spire, -1, -1), np.broadcast_to(C('night5'), cv.rgb.shape))
fogb = np.exp(-((Y - 196) / 16.0) ** 2) * (0.75 + 0.6 * (fbm(X / 80.0, Y / 7.0, 4, seed=22) - .5))
fogb += 0.7 * smooth(0.50, 0.62, fbm(X / 60.0 + 3, Y / 6.0, 4, seed=23)) * np.exp(-((Y - 178) / 8.0) ** 2)
fogb = sat(fogb) * (Y > 150)
fogcol = mix(C('night5'), C('night7'), 0.75 * np.exp(-np.abs(X - 240) / 150.0))
cv.over(fogb, fogcol)
cv.dmask[:] = 0
GRAVES = np.zeros((H, W), bool)
for (gx0, gy0, hh_, tilt) in [(548, 214, 30, -0.10), (584, 218, 24, 0.14), (612, 210, 34, 0.05), (520, 216, 16, 0.2)]:
    GRAVES |= line_mask([(gx0, gy0), (gx0 + tilt * hh_, gy0 - hh_)], 3) | line_mask([(gx0 + tilt * hh_ * 0.7 - 7, gy0 - hh_ * 0.7), (gx0 + tilt * hh_ * 0.7 + 7, gy0 - hh_ * 0.7 + 1.5 * tilt * 7)], 2)
for (wx, wy) in WIN:
    cv.emis[wy:wy + 2, wx:wx + 2] += C('gold5') * 0.7

# =================================================================== the hilltop (3-D)


def ground_h(x, z):
    h = 0.10 * (fbm(x / 1.3, z / 1.3, 3, seed=30) - .5) + 0.05 * (fbm(x / 0.3, z / 0.3, 2, seed=31) - .5)
    h += -0.35 * smooth(8.0, 13.0, z) * (z - 8.0) * 0.6                        # the hill falls away to the valley
    h += 0.5 * smooth(1.5, 4.5, x - 1.2) * smooth(3.0, 6.0, z)                 # a bank behind the shrine
    h -= 0.07 * np.exp(-((x - FIRE[0]) ** 2 + (z - FIRE[2]) ** 2) / 0.25)      # the fire pit
    return h


def d_ground(p):
    return (p[:, 1] - ground_h(p[:, 0], p[:, 2])) * 0.7


def shr_local(p):
    q = p - SHR
    c, s = np.cos(SYAW), np.sin(SYAW)
    return np.stack([q[:, 0] * c - q[:, 2] * s, q[:, 1], q[:, 0] * s + q[:, 2] * c], 1)


def d_shrine(p):
    q = shr_local(p)
    plinth = sd_box3(q, (0, 0.45, 0), (0.66, 0.50, 0.50))
    step = sd_box3(q, (0, 0.10, -0.62), (0.56, 0.12, 0.16))
    body = sd_box3(q, (0, 1.56, 0.02), (0.58, 0.64, 0.44))
    niche = np.maximum(arch_profile(q[:, 0], q[:, 1] - 0.98, 0.42, 0.66, 0.40), -(0.22 - q[:, 2]))   # carved from the front (-z)
    niche = np.maximum(niche, -(q[:, 1] - 0.98))
    body = np.maximum(body, -niche)
    roof = sd_prism_z(q, (0, 2.18, 0.0), 0.78, 0.52, 0.60)
    cross = np.minimum(sd_box3(q, (0, 2.94, 0), (0.035, 0.24, 0.035)), sd_box3(q, (0, 3.00, 0), (0.13, 0.035, 0.035)))
    shelf = sd_box3(q, (0, 0.965, -0.48), (0.50, 0.03, 0.10))
    saint = np.minimum(sd_capsule3(q, (0, 1.10, 0.06), (0, 1.44, 0.06), 0.085), sd_sphere(q, (0, 1.58, 0.05), 0.065))
    saint = np.minimum(saint, sd_cone_y(q, (0, 0.98, 0.06), 0.15, 0.55))
    d = np.minimum(np.minimum(plinth, step), np.minimum(np.minimum(body, roof), np.minimum(cross, shelf)))
    return np.minimum(d, saint)


def d_tree(p):
    q = p - TREE
    lean = q[:, 0] - 0.10 * q[:, 1] + 0.06 * np.sin(q[:, 1] * 1.3)
    r = np.hypot(lean, q[:, 2])
    ang = np.arctan2(q[:, 2], lean)
    rad = 0.52 + 0.30 * np.exp(-q[:, 1] / 0.5) + 0.05 * np.sin(ang * 7 + q[:, 1] * 0.8) + 0.035 * np.sin(ang * 13 - q[:, 1] * 2.1)
    trunk = (r - rad) * 0.7
    br = sd_capsule3(p, TREE + np.array([0.25, 2.55, 0.1]), TREE + np.array([2.3, 3.05, 0.5]), 0.17)
    br2 = sd_capsule3(p, TREE + np.array([2.3, 3.05, 0.5]), TREE + np.array([4.3, 2.95, 0.9]), 0.11)
    br3 = sd_capsule3(p, TREE + np.array([1.4, 2.85, 0.3]), TREE + np.array([2.0, 3.6, 0.2]), 0.08)
    return np.minimum(np.minimum(trunk, br), np.minimum(br2, br3))


def d_kit(p):
    # the spade, planted; the bedroll and the pack; the fire's stones and logs
    shaft = sd_capsule3(p, SPADE + np.array([0, 0.25, 0]), SPADE + np.array([0.05, 1.32, 0.03]), 0.024)
    grip = sd_capsule3(p, SPADE + np.array([-0.07, 1.33, 0.03]), SPADE + np.array([0.17, 1.33, 0.03]), 0.026)
    q = p - SPADE
    blade = np.maximum(np.maximum(np.abs(q[:, 0]) - 0.11 * (1 - 0.3 * sat((0.3 - q[:, 1]) / 0.3)), np.abs(q[:, 2]) - 0.012), np.abs(q[:, 1] - 0.16) - 0.17)
    roll = sd_capsule3(p, (0.75, 0.16, 2.35), (1.25, 0.16, 2.55), 0.16)
    pack = sd_box3(p, (1.45, 0.20, 2.75), (0.20, 0.22, 0.16), r=0.06)
    d = np.minimum(np.minimum(shaft, grip), np.minimum(blade, np.minimum(roll, pack)))
    a = np.arctan2(p[:, 2] - FIRE[2], p[:, 0] - FIRE[0])
    k = np.round(a / (2 * np.pi / 9))
    sa = k * (2 * np.pi / 9)
    sc_ = np.stack([FIRE[0] + np.cos(sa) * 0.44, 0 * sa + 0.07, FIRE[2] + np.sin(sa) * 0.44], 1)
    stones = np.linalg.norm((p - sc_) * np.array([1.0, 1.35, 1.0]), axis=1) - (0.105 + 0.03 * hash2(k, 0, 40))
    logs = np.minimum(sd_capsule3(p, FIRE + np.array([-0.30, 0.06, -0.10]), FIRE + np.array([0.26, 0.20, 0.10]), 0.06),
                      np.minimum(sd_capsule3(p, FIRE + np.array([0.28, 0.06, -0.14]), FIRE + np.array([-0.22, 0.22, 0.12]), 0.055),
                                 sd_capsule3(p, FIRE + np.array([0.0, 0.05, -0.30]), FIRE + np.array([0.04, 0.26, 0.20]), 0.05)))
    return np.minimum(d, np.minimum(stones, logs))


sc = Scene()
sc.add(d_ground, 'ground').add(bounded(d_shrine, SHR + np.array([0, 1.5, 0]), (1.0, 1.7, 1.0), 0.4), 'shrine')
sc.add(bounded(d_tree, TREE + np.array([1.9, 1.9, 0.4]), (3.0, 2.2, 1.3), 0.5), 'tree').add(d_kit, 'kit')


def paint():
    g = render(sc, cam, tmax=40.0, steps=260, ao=True, ao_scale=0.25)
    p, n, px_ = g.p, g.n, g.px
    N = len(p)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    alb = np.zeros((N, 3)); emis = np.zeros((N, 3))
    m = mat_mask(g, 'ground')
    earth = mix(mix(C('stone4'), C('rust2'), .45), mix(C('stone6'), C('rust4'), .4), fbm(x / 0.5, z / 0.5, 4, seed=50))
    grassy = smooth(0.42, 0.58, fbm(x / 0.9, z / 0.9, 3, seed=51) + 0.25 * sat(np.hypot(x - FIRE[0], z - FIRE[2]) / 2.5 - 0.5))
    turf = mix(mix(C('sick2'), C('stone4'), .45), mix(C('sick4'), C('stone6'), .4), fbm(x / 0.12, z / 0.3, 3, seed=52))
    ga = mix(earth, turf, grassy)
    leaf = (fbm(x / 0.06, z / 0.09, 2, seed=53) > 0.72) & (px_ < 0.02) & (fbm(x / 1.1, z / 1.1, 2, seed=54) > 0.45)
    ga = np.where(leaf[:, None], mix(C('rust4'), C('gold3'), hash2(np.floor(x / 0.07), np.floor(z / 0.1), 55)), ga)
    ash = np.hypot(x - FIRE[0], z - FIRE[2]) < 0.40
    ga = np.where(ash[:, None], mix(C('stone3'), C('stone6'), fbm(x / 0.05, z / 0.05, 2, seed=56)), ga)
    alb[m] = ga[m]
    m = mat_mask(g, 'shrine')
    q = shr_local(p)
    u_ = np.where(np.abs(n @ np.array([np.sin(-SYAW) * 0 + 1, 0, 0])) > 0.7, q[:, 2], q[:, 0])
    tone, joint, hh = masonry(u_, q[:, 1], 0.42, 0.21, seed=60, px_u=np.maximum(px_, .008), px_v=np.maximum(px_, .008), jit=0.4)
    sa = mix(mix(C('stone5'), C('night4'), .25), mix(C('stone9'), C('bone3'), .35), sat(tone - 0.45))
    sa = np.where(joint[:, None], C('stone2'), sa)
    sa = sa * (0.75 + 0.45 * fbm(u_ / 0.3, q[:, 1] / 0.5, 4, seed=61))[:, None]
    moss = (fbm(u_ / 0.12, q[:, 1] / 0.18, 3, seed=62) > 0.60) & (q[:, 1] < 0.9 + 0.3 * fbm(u_ / 0.3, 0 * u_, 2, seed=63))
    sa = np.where(moss[:, None], mix(C('sick3'), C('stone4'), .4), sa)
    roofm = (q[:, 1] > 2.16) & (n[:, 1] > 0.2)
    row_ = np.floor(q[:, 1] / 0.085); colr = np.floor(q[:, 2] / 0.13 + 0.5 * np.mod(row_, 2))
    slate = mix(mix(C('stone4'), C('night3'), .4), mix(C('stone7'), C('night5'), .4), hash2(colr, row_, 64))
    slate = np.where((np.mod(q[:, 1] / 0.085, 1.0) < 0.22)[:, None], C('stone2'), slate)
    sa = np.where(roofm[:, None], slate, sa)
    inn = (q[:, 2] > -0.41) & (np.abs(q[:, 0]) < 0.43) & (q[:, 1] > 0.99) & (q[:, 1] < 2.1) & (arch_profile(q[:, 0], q[:, 1] - 0.98, 0.43, 0.66, 0.41) < 0.02)             # inside the niche: sooty plaster, a painted back
    back = mix(mix(C('rust3'), C('blood3'), .4), mix(C('rust5'), C('gold3'), .4), fbm(q[:, 0] / 0.2, q[:, 1] / 0.2, 3, seed=65))
    sa = np.where(inn[:, None], back, sa)
    saintm = inn & (np.hypot(q[:, 0], q[:, 2] - 0.06) < 0.19) & (q[:, 2] < 0.19)
    sa = np.where(saintm[:, None], mix(C('bone3'), C('bone5'), fbm(q[:, 0] / 0.05, q[:, 1] / 0.1, 2, seed=66)), sa)
    wax = (np.abs(q[:, 1] - 0.99) < 0.05) & (q[:, 2] < -0.36)
    sa = np.where(wax[:, None], mix(C('bone4'), C('bone6'), fbm(q[:, 0] / 0.04, q[:, 2] / 0.04, 2, seed=67)), sa)
    alb[m] = sa[m]
    m = mat_mask(g, 'tree')
    qt = p - TREE
    bark = mix(mix(C('stone3'), C('rust1'), .5), mix(C('stone6'), C('rust3'), .5), fbm(np.arctan2(qt[:, 2], qt[:, 0]) * 2.2, qt[:, 1] / 1.6, 4, seed=70))
    furrow = np.abs(np.mod(np.arctan2(qt[:, 2], qt[:, 0]) * 3.0 + 0.5 * np.sin(qt[:, 1] * 1.7) + 0.7 * fbm(qt[:, 1] / 0.5, 0 * x, 2, seed=71), 1.0) - 0.5) < 0.12
    bark = np.where(furrow[:, None], C('stone1') * 1.3, bark)
    alb[m] = bark[m]
    m = mat_mask(g, 'kit')
    ka = np.broadcast_to(mix(C('rust3'), C('rust4'), .5), (N, 3)).copy()
    nearf = np.hypot(x - FIRE[0], z - FIRE[2]) < 0.62
    ka = np.where(nearf[:, None], np.where((y > 0.14)[:, None] & (np.hypot(x - FIRE[0], z - FIRE[2]) < 0.36)[:, None], mix(C('stone2'), C('rust2'), .5), mix(C('stone6'), C('stone8'), hash2(np.floor(x / 0.2), np.floor(z / 0.2), 80))), ka)
    isblade = (np.abs(x - SPADE[0]) < 0.13) & (np.abs(z - SPADE[2]) < 0.05) & (y < 0.36) & ~nearf
    ka = np.where(isblade[:, None], mix(C('steel4'), C('steel6'), fbm(x / 0.03, y / 0.03, 2, seed=81)), ka)
    roll = (x > 0.5) & (z < 2.8) & ~nearf
    ka = np.where(roll[:, None], np.where((np.mod(x * 9 + z * 5, 1.0) < 0.3)[:, None], mix(C('violet3'), C('stone5'), .5), mix(C('stone5'), C('night4'), .4)), ka)
    packm = (x > 1.2) & (z > 2.55) & (z < 3.0) & (y < 0.5) & ~nearf
    ka = np.where(packm[:, None], mix(C('rust2'), C('rust4'), fbm(x / 0.06, y / 0.06, 2, seed=82)), ka)
    alb[m] = ka[m]

    fire_p = FIRE + np.array([0, 0.42, 0])
    L = hemi(n, (0.060, 0.075, 0.130), (0.035, 0.035, 0.055)) * (0.30 + 0.70 * g.ao[:, None])
    L += light_dir(p, n, MOON_DIR, (0.30, 0.42, 0.60), wrap=0.1, scene=sc, maxt=12.0, k=8, steps=30)
    flick = 0.9 + 0.2 * vnoise((g.idx % W) / 3.0, (g.idx // W) / 3.0, 90)
    L += light_point(p, n, fire_p, (4.6, 2.4, 0.80), 1.55, wrap=0.3, scene=sc, k=7, steps=34) * flick[:, None]
    cs_, sn_ = np.cos(-SYAW), np.sin(-SYAW)
    for (lx_, ly_, lz_, k_) in ((0.0, 1.20, -0.34, 1.0), (0.0, 0.5, -0.80, 0.6)):          # candles in the niche and at the foot
        sh_c = SHR + np.array([lx_ * cs_ - lz_ * sn_, ly_, lx_ * sn_ + lz_ * cs_])
        L += light_point(p, n, sh_c, np.array([2.6, 1.5, 0.55]) * k_, 0.5, wrap=0.5)
    L += light_point(p, n, SPADE + np.array([0.20, 1.02, 0.0]), (1.3, 0.8, 0.3), 0.5, wrap=0.4)
    col = alb * L
    hot = mat_mask(g, 'kit') & (np.hypot(x - FIRE[0], z - FIRE[2]) < 0.36) & (y > 0.03)                    # the logs glow where they burn
    ember = hot & (fbm(x / 0.04, y / 0.04 + z / 0.05, 2, seed=91) > 0.52)
    emis[ember] = mix(C('blood6'), C('gold5'), fbm(x / 0.03, z / 0.03, 2, seed=92))[ember]
    col += emis
    depth = (p - cam.pos) @ cam.f
    f = (1 - np.exp(-(depth / 26.0) ** 1.4)) * 0.9
    col = col * (1 - f[:, None]) + C('night4') * f[:, None]
    sy0 = (g.idx // W).astype(float); sx0 = (g.idx % W).astype(float)
    col *= (0.93 + 0.14 * vnoise(sx0 / 2.6, sy0 / 2.6, 93))[:, None]
    img = to_image(g, col)
    cv.rgb = np.where(g.hit[..., None], img, cv.rgb)
    cv.emis = np.where(g.hit[..., None], to_image(g, emis * 0.8), cv.emis)
    cv.nodither[:] = True
    return g, depth


g, depth = paint()
D = to_image(g, depth, fill=1e9)
M_tree = to_image(g, mat_mask(g, 'tree').astype(float)) > 0.5
M_ground = to_image(g, mat_mask(g, 'ground').astype(float)) > 0.5
gv = GRAVES & (D > 9.0)
cv.rgb[gv] = mix(C('night1'), C('stone2'), .5); cv.rgb[rim(gv, -1, -1)] = C('night4'); cv.emis[gv] = 0

# =================================================================== 2-D passes
# grass on the brow and round the stones: blades against the valley's fog, the near ones catching the fire
fsx, fsy, fsz = cam.project(FIRE)
brow = M_ground & ~shift(M_ground, 0, 1) & (Y < 250)
by, bx = np.nonzero(brow)
for k in rng.permutation(len(bx))[:int(len(bx) * 0.9)]:
    hgt = int(rng.integers(2, 9)); ln = rng.uniform(-0.7, 0.7)
    for j in range(hgt):
        xi = int(bx[k] + ln * j * j / hgt); yi = by[k] - j
        if 0 <= xi < W and 0 <= yi < H:
            cv.rgb[yi, xi] = mix(C('sick1'), C('night2'), .5) if j < hgt - 1 else mix(C('sick3'), C('rust4'), sat(1.2 - abs(xi - fsx) / 160.0))
            cv.emis[yi, xi] = 0
gy_, gx_ = np.nonzero(M_ground & (Y > 250) & (hash2(X, Y, 100) > 0.985))
for k in range(len(gx_)):
    hgt = int(rng.integers(3, 8)); ln = rng.uniform(-0.8, 0.8)
    wgt = np.exp(-np.hypot(gx_[k] - fsx, (gy_[k] - fsy) * 2) / 150.0)
    for j in range(hgt):
        xi = int(gx_[k] + ln * j * j / hgt); yi = gy_[k] - j
        if 0 <= xi < W and 0 <= yi < H and M_ground[yi, xi]:
            cv.rgb[yi, xi] = mix(mix(C('sick1'), C('stone2'), .5), mix(C('sick4'), C('gold3'), .45), wgt * (0.4 + 0.6 * j / hgt))

# the old tree's leaves: dark masses with holes of sky, the under-sides lit by the fire
cy_top = 20 + 24 * np.exp(-((X - 90) / 130.0) ** 2) + 9 * np.sin(X / 47.0)
dens = fbm(X / 34.0, Y / 22.0, 4, seed=120)
mass = (Y < cy_top + 46 * (dens - 0.28) * (1 - sat((X - 440) / 110.0))) & (X < 560)
mass |= (Y < 16 + 30 * (fbm(X / 50.0, 0 * X, 3, seed=121) - .3)) & (X < 600)
canopy = lambda x, y: float(mass[int(min(H - 1, max(0, y - 5))), int(min(W - 1, max(0, x)))] or mass[int(min(H - 1, max(0, y))), int(min(W - 1, max(0, x)))]) * 0.9
lab = leaf_clusters(7, 3200, canopy, size=(1.6, 4.0), rng=rng)
lit_w = sat(1.2 - np.hypot((X - fsx) / 300.0, (Y - fsy) / 250.0))
has = (lab > 0) | erode(mass, 2)
under = has & ~shift(has, 0, -1)                                        # the lower edge of a mass or cluster
lcol = np.where((lab == 1)[..., None], mix(C('stone1'), C('night1'), .5), np.where((lab == 2)[..., None], mix(C('stone1'), C('rust1'), .5), mix(C('rust1'), C('rust2'), .5)))
lcol = np.where((erode(mass, 2) & (lab == 0))[..., None], mix(C('stone1'), C('night1'), .6), lcol)
pick = hash2(np.floor(X / 2), np.floor(Y / 2), 122)
lcol = np.where(((lab == 3) & (lit_w > 0.30) & (pick > 0.35))[..., None], mix(C('rust3'), C('rust4'), .5), lcol)
lcol = np.where(((lab >= 2) & (lit_w > 0.50) & (pick > 0.72))[..., None], mix(C('rust5'), C('gold3'), .4), lcol)
lcol = np.where((under & (lit_w > 0.25) & (pick > 0.3))[..., None], mix(C('rust4'), C('gold4'), sat(lit_w * 1.2)[..., None] * 0.6), lcol)
cv.rgb = np.where(has[..., None], lcol, cv.rgb); cv.emis[has] = 0
lab = has.astype(np.int8)
for k in range(26):                                                     # a few leaves coming down through the firelight
    lx_ = int(rng.uniform(120, 560)); ly_ = int(rng.uniform(70, 300))
    w_ = float(lit_w[ly_, lx_])
    c_leaf = mix(C('rust2'), C('gold4'), sat(w_ * 1.3) * 0.7) if w_ > 0.2 else C('stone2')
    for (dx_, dy_) in ((0, 0), (1, 0), (1, 1)) if k % 2 else ((0, 0), (1, 0), (0, 1), (-1, 1)):
        cv.rgb[min(H - 1, ly_ + dy_), min(W - 1, max(0, lx_ + dx_))] = c_leaf
# a warm rim on the trunk and the branch, toward the fire
tr = rim(M_tree, 1, 0) | rim(M_tree, 1, 1)
cv.rgb[tr & (lit_w > 0.2)] = mix(C('rust4'), C('gold3'), .45)
cv.rgb[rim(M_tree, 0, 1) & (X > 130) & (lab == 0)] = mix(C('rust4'), C('gold4'), .4)
cv.rgb[rim(M_tree, -1, -1) & (X < 330) & (lab == 0)] = C('night4')              # and a cold one toward the moon

# ---- the offerings: wax hands, hearts, legs, painted eyes on cords from the branch and in the shrine
KEY = dict(o='stone1', L='bone6', l='bone5', m='bone4', d='bone2', r='rust2', R='blood6', b='blood4', B='blood2', w='bone7', i='night4', p='stone0',
           c='rust1', g='gold4')
HAND = ['..o.o.o....', '.olololo...', '.olololoo..', '.olololmlo.', '.olololmlo.', '.ollllmmlo.', 'oollllmmmo.', 'olllllmmmo.', 'ollllmmmdo.',
        '.ollmmmmdo.', '.olmmmmddo.', '..ommmddo..', '..ommmddo..', '..omrrrdo..', '..ommmddo..', '...ooooo...']
HEART = ['.oo...oo.', 'oRRo.oRRo', 'oRRRoRRbo', 'oRRRRRbbo', 'oRRRRbbbo', '.oRRbbBo.', '..oRbBo..', '...obo...', '....o....']
EYE = ['...ooooo...', '.oowwwwwoo.', 'owwwiiiwwwo', 'owwiipiiwwo', 'owwwiiiwmmo', '.oommmmmoo.', '...ooooo...']
LEG = ['.oooo..', '.ollmo.', '.ollmo.', '.ollmo.', '.ollmo.', '.olmmo.', '.olmmo.', '.olmdo.', '.olmdo.', '.olmdo.', '.olmdo.', '.olmdo.', '.ollmo.',
       'oolmmoo', 'ollmmmdo', 'ollmmddo', '.oooooo.']
ARM = ['.ooo.', 'olmo.', 'olmo.', 'olmo.', 'olmo.', 'olmdo', 'olmdo', '.olmo', '.olmo', '.olmo', '.olmo', 'ollmo', 'ollmo', 'olomo', 'ooooo']
SMALL_HAND = ['.o.o.o.', 'ololoo.', 'olololo', 'olllmlo', 'ollmmdo', '.olmdo.', '.olmdo.', '..ooo..']
SMALL_HEART = ['.o.o.', 'oRoRo', 'oRRbo', '.oRo.', '..o..']
SMALL_EYE = ['.ooooo.', 'owwiwwo', 'owipiwo', '.ooooo.']
SMALL_LEG = ['.oo.', 'olmo', 'olmo', 'olmo', 'olmo', 'olmo', 'ollo', 'ollmo', '.ooo']
HANG = []    # (x, branch_y, cord_len, bitmap)
bsx0, bsy0, _ = cam.project(TREE + np.array([0.6, 2.50, 0.2])); bsx1, bsy1, _ = cam.project(TREE + np.array([4.2, 2.86, 0.9]))
for i, (fx_, ln, bm) in enumerate([(0.06, 30, LEG), (0.17, 52, HAND), (0.28, 26, HEART), (0.38, 66, EYE), (0.50, 40, ARM), (0.60, 20, HEART),
                                   (0.70, 58, HAND), (0.81, 32, EYE), (0.92, 46, LEG)]):
    HANG.append((int(bsx0 + (bsx1 - bsx0) * fx_), int(bsy0 + (bsy1 - bsy0) * fx_) + 4, ln, bm))
for (hx, hy, ln, bm) in HANG:
    cord = line_mask([(hx, hy - 6), (hx + 1, hy + ln)], 1)
    cv.rgb[cord] = C('rust1'); cv.emis[cord] = 0

# ---- the fire: tongues of flame from noise, hottest at the heart; sparks; a little smoke
fw, fh = 34.0, 70.0
u = (X - fsx) / fw; v = (fsy - 6 - Y) / fh
warp = 0.22 * (fbm(u * 2.2 + 3, v * 3.0 + 1.0, 3, seed=110) - .5) * (0.3 + v)
uu = u + warp + 0.10 * np.sin(v * 9.0 + 1.0) * v
shape = (1 - sat(v)) ** 0.9 * (1 - (np.abs(uu) / (0.95 * (1 - 0.75 * sat(v)) + 0.05)) ** 1.6)
shape += 0.42 * (fbm(uu * 3.2, v * 3.6 - 1.7, 3, seed=111) - 0.55)
fmask = (shape > 0.10) & (v > -0.12) & (v < 1.05)
fcol = gradient(sat(shape), [(0.10, C('blood4')), (0.18, C('blood6')), (0.28, C('gold4')), (0.40, C('gold5')), (0.55, C('gold6')), (0.72, C('gold7'))])
front = fmask & (D > fsz - 0.45)
cv.rgb[front] = fcol[front]; cv.emis[front] = fcol[front] * 0.8
for k in range(46):
    a = rng.uniform(); px_ = fsx + rng.normal(0, 16) + 34 * a * np.sin(a * 5 + k); py_ = fsy - 46 - a * 150 + rng.normal(0, 6)
    if 0 <= int(py_) < H and 0 <= int(px_) < W:
        cv.rgb[int(py_), int(px_)] = C('gold6') if a < 0.3 else C('gold4') if a < 0.6 else C('blood6')
        cv.emis[int(py_), int(px_)] += C('gold4') * (0.6 - 0.5 * a)
sm = smooth(0.52, 0.64, fbm((X - fsx) / 26.0 + (fsy - Y) / 120.0, (fsy - Y) / 34.0, 4, seed=112)) * np.exp(-((X - fsx - (fsy - Y) * 0.16) / (14 + (fsy - Y) * 0.16)) ** 2) * sat((fsy - 70 - Y) / 40.0) * sat((Y - 60) / 60.0)
cv.over(0.38 * sm * (lab == 0), mix(C('violet3'), C('rust3'), .35))

# ---- candles on the shrine's shelf and at its foot
CANDS = []
c_, s_ = np.cos(-SYAW), np.sin(-SYAW)
for (lx, ly, lz) in [(-0.42, 1.02, -0.50), (-0.30, 1.06, -0.47), (-0.18, 1.02, -0.52), (-0.02, 1.08, -0.48), (0.12, 1.03, -0.51), (0.26, 1.07, -0.47), (0.40, 1.02, -0.50),
                     (-0.5, 0.26, -0.70), (-0.36, 0.30, -0.66), (0.3, 0.27, -0.72), (0.46, 0.25, -0.66), (0.0, 0.26, -0.74)]:
    wpos = SHR + np.array([lx * c_ - lz * s_, ly, lx * s_ + lz * c_])
    CANDS.append(cam.project(wpos))
for (px_, py_, pz_) in CANDS:
    cv.emis[int(py_) - 4:int(py_) - 1, int(px_):int(px_) + 2] += C('gold5') * 0.8

WAX = mix(C('bone4'), C('bone5'), .5)
off = Sprite()
BIG = []
for (ox, oy0, ln, kind) in [(150, 52, 74, 'hand'), (604, 26, 64, 'heart'), (560, 34, 96, 'leg'), (356, 30, 44, 'hand2')]:
    cord = line_mask([(ox, oy0), (ox, oy0 + ln)], 1)
    cv.rgb[cord] = C('rust1'); cv.emis[cord] = 0
    oy = oy0 + ln
    if kind.startswith('hand'):
        sz = 8.5 if kind == 'hand' else 7.0
        limb(off, (ox, oy), (ox, oy + sz * 1.3), sz * 0.55, sz * 0.62, WAX, 2.0)
        claw_hand(off, (ox, oy + sz * 2.1), np.pi / 2, sz, WAX, 3.0, spread=0.24, nails=False, curl=0.15)
    elif kind == 'heart':
        for sg in (-1, 1):
            mh_, hh_ = ell(ox + sg * 5.2, oy + 6, 6.6, 6.6)
            off.add(mh_, hh_, C('blood5'), z0=2.0, spec=0.8, shin=10)
        tri = poly_mask([(ox - 11.5, oy + 8), (ox + 11.5, oy + 8), (ox, oy + 23)])
        off.add(tri, pillow(tri, 5.0), C('blood5'), z0=2.0, spec=0.6)
    else:
        limb(off, (ox, oy), (ox + 2, oy + 20), 5.4, 4.6, WAX, 2.0)
        limb(off, (ox + 2, oy + 20), (ox + 1, oy + 40), 4.4, 3.2, WAX, 2.2)
        mf_, hf_ = ell(ox + 5, oy + 43, 7.5, 3.6)
        off.add(mf_, hf_, WAX, z0=2.4)
off.draw(cv, (0.085, 0.085, 0.13), [dict(pos=(fsx, fsy - 30, 30), radius=230, col=(2.3, 1.3, 0.5), wrap=0.2),
                                    dict(dir=(-0.6, -0.5, -0.4), col=(0.25, 0.35, 0.5), wrap=0.0)], outline=C('stone1'), seed=8, bands=5)

vig = 1 - 0.30 * sat(np.hypot((X - 330) / 420.0, (Y - 190) / 280.0) - 0.62) * 1.6
cv.mul(np.clip(vig, 0.5, 1))

# ---- the sexton's lantern hung on the spade (turned low), and his hands held to the fire
spx, spy, spz = cam.project(SPADE + np.array([0.19, 1.30, 0.03]))
lan = Sprite()
LFX, LFY = bell_lantern(lan, spx + 1, spy + 5, z0=5, scale=0.42)
lan.draw(cv, (0.10, 0.09, 0.10), [dict(dir=(0.75, 0.35, 0.55), col=(1.5, 0.85, 0.3), wrap=0.2)], outline=C('stone1'), seed=4)
INK = C('stone1') * 0.9
hands = Sprite()
GLV = mix(C('rust2'), C('stone4'), .4)
HY = -16
for sgn, hx0 in ((-1, 196), (1, 316)):
    wr = (hx0 + sgn * 24, 374 + HY)
    m_, h_, t_ = cap(hx0 + sgn * 54, 440, wr[0], wr[1] - 6, 32, 22)
    hands.add(m_, h_, WOOL * (0.85 + 0.3 * fbm(X / 6.0, Y / 6.0, 3, seed=7))[..., None], z0=0)
    pm, ph = ell(hx0 + sgn * 7, 343 + HY, 22, 25, 0.7, rot=sgn * 0.25)
    hands.add(pm, ph, GLV * leather(8, 2, 2)[..., None], z0=10)
    for i in range(4):
        a = -np.pi / 2 - sgn * (-0.36 + i * 0.22)
        bx_, by_ = hx0 + sgn * (-12 + i * 11.6), 325 + HY - (1.5 - abs(i - 1.5)) * 3.5
        ln = 34 - abs(i - 1.3) * 5.5
        mx_, my_ = bx_ + np.cos(a) * ln * 0.55, by_ + np.sin(a) * ln * 0.55
        ex_, ey_ = mx_ + np.cos(a + sgn * 0.14) * ln * 0.5, my_ + np.sin(a + sgn * 0.14) * ln * 0.5
        for (pa, pb, ra, rb) in (((bx_, by_), (mx_, my_), 4.9, 4.5), ((mx_, my_), (ex_, ey_), 4.5, 3.6)):
            fm_, fh_, ft_ = cap(pa[0], pa[1], pb[0], pb[1], ra, rb)
            hands.add(fm_, fh_ * 1.2, GLV * (1.0 if i % 2 else 0.9) * leather(9 + i, 2, 2)[..., None], z0=14 + i * 0.1)
    tb = (hx0 - sgn * 18, 341 + HY); te = (hx0 - sgn * 36, 322 + HY)
    fm_, fh_, ft_ = cap(tb[0], tb[1], te[0], te[1], 6.0, 4.6)
    hands.add(fm_, fh_ * 1.2, GLV * leather(13, 2, 2)[..., None], z0=13)
hm = hands.draw(cv, (0.075, 0.065, 0.080), [dict(dir=(0.0, 0.55, 0.80), col=(0.42, 0.24, 0.11), wrap=0.2)], outline=INK, seed=6, bands=4)
hr = hm & (~shift(hm, 0, 1) | ~shift(hm, 1, 0) | ~shift(hm, -1, 0)) & (Y < 345 + HY)        # the fire is beyond them: it edges every finger
hw_ = sat(1.25 - np.hypot((X - fsx) / 190.0, (Y - fsy) / 120.0))
cv.rgb[hr & (hw_ > 0.15)] = mix(C('rust4'), C('rust5'), .5)
cv.rgb[hr & (hw_ > 0.45)] = mix(C('gold4'), C('rust5'), .5)
cv.rgb[hr & (hw_ > 0.75)] = C('gold5')


def post(idx):
    for (hx, hy, ln, bm) in HANG:
        w_ = max(len(r) for r in bm)
        put_rows(idx, hx - w_ // 2, hy + ln, bm, KEY)
    # in the shrine: small offerings pinned round the saint
    c0x, c0y, _ = cam.project(SHR + np.array([0 * c_ + 0.44 * s_ * 0, 1.55, -0.44]))
    nx0, ny0, _ = cam.project(SHR + np.array([-0.36 * c_ + 0.44 * s_, 1.95, -0.36 * s_ - 0.44 * c_]))
    nx1, ny1, _ = cam.project(SHR + np.array([0.36 * c_ + 0.44 * s_, 1.95, 0.36 * s_ - 0.44 * c_]))
    items = [SMALL_HAND, SMALL_HEART, SMALL_EYE, SMALL_LEG, SMALL_HEART, SMALL_HAND, SMALL_EYE]
    for i, bm in enumerate(items):
        fx_ = (i + 0.5) / len(items)
        px_ = int(nx0 + (nx1 - nx0) * fx_); py_ = int(ny0 + (ny1 - ny0) * fx_) + 6 + (i % 3) * 7
        for yy in range(int(ny0 + (ny1 - ny0) * fx_) + 2, py_):
            put(idx, px_, yy, 'rust1')
        put_rows(idx, px_ - len(bm[0]) // 2, py_, bm, KEY)
    hx_, hy_, _ = cam.project(SHR + np.array([0.06 * s_, 1.60, -0.06 * c_ + 0.0]))
    for a_ in np.linspace(-2.6, -0.5, 9):                            # the saint's halo, a gold arc
        put(idx, int(round(hx_ + np.cos(a_) * 9)), int(round(hy_ + np.sin(a_) * 9)), 'gold4')
    for (px_, py_, pz_) in CANDS:                                    # flames
        put(idx, int(px_), int(py_) - 2, 'gold6'); put(idx, int(px_), int(py_) - 3, 'gold7'); put(idx, int(px_), int(py_) - 4, 'gold5')
        put(idx, int(px_), int(py_) - 1, 'bone6'); put(idx, int(px_), int(py_), 'bone5')
    for (wx, wy) in WIN:
        put(idx, wx, wy, 'gold5'); put(idx, wx + 1, wy, 'gold4'); put(idx, wx, wy + 1, 'gold4')
    for (bx_, by_) in [(196, 118), (206, 110), (262, 140), (180, 132)]:           # crows over the gallows
        put_rows(idx, bx_, by_, ['k.k', '.k.'], dict(k='night2'))
    return idx


if __name__ == '__main__':
    cv.glow_dither = 0.0
    finish(cv, '06-respite-wayside-shrine', post=post, glow_sig=(1.5, 5, 16), glow_w=(0.85, 0.5, 0.35), floor=C('night1') * 0.85)
