"""Frame 3 - First-person exploration: the Gallery of Loculi (the Ossuary), seen by the sexton.
A sphere-traced barrel-vaulted gallery whose bays are stacked with real (3-D) skulls and femur ends, lit warm by the
hero's bell-lantern and by tallow candles, fading through indigo to an iron gate with cold ghost-light behind it.
The view models (left hand + bell-lantern, right hand + sharpened spade) are relief sprites lit by the same lights."""
import numpy as np
from px import *
from paint2d import *
from rm import *
from fig import *
from viewmodels import *

rng = np.random.default_rng(3)
cv = Canvas()
cam = Camera(pos=(0.0, 1.55, 1.25), yaw=0.0, focal=343.0, cx=322.0, cy=170.0)
BAY, HALF, SPR, END_Z = 4.0, 1.6, 2.15, 22.0
LANT_W = np.array([-0.62, 1.18, 2.0])                  # the lantern in the world
GATE_S = cam.project((0.0, 1.3, END_Z))[:2]


def r_in(p):
    return np.where(p[:, 1] < SPR, np.abs(p[:, 0]), np.hypot(p[:, 0], p[:, 1] - SPR))


def d_shell(p):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    a = r_in(p) - HALF                                   # corridor air
    qzb, _ = rep(z - 4.0, BAY, 0, 4)
    b = sd_box3(np.stack([np.abs(x) - (HALF + 0.05), y - 1.08, qzb], 1), (0, 0, 0), (0.13, 0.90, 1.56))   # bone recesses
    cor = -np.minimum(a, b)
    room = np.minimum(np.minimum(3.2 - np.abs(x), 4.6 - y), END_Z + 7.5 - z)
    return np.where(z < END_Z + 0.3, cor, room)


def d_floor(p):
    return p[:, 1]


def d_ribs(p):
    qz, _ = rep(p[:, 2] - 2.0, BAY, 0, 5)
    rib = np.maximum(np.abs(qz) - 0.25, (HALF - 0.19) - r_in(p))
    plinth = np.maximum(np.maximum(np.abs(qz) - 0.31, (HALF - 0.25) - np.abs(p[:, 0])), p[:, 1] - 0.34)
    cap_ = np.maximum(np.maximum(np.abs(qz) - 0.30, (HALF - 0.24) - np.abs(p[:, 0])), np.abs(p[:, 1] - (SPR - 0.02)) - 0.07)
    return np.minimum(np.minimum(rib, plinth), cap_)


def _skull_cells(p):
    ax = np.abs(p[:, 0]); y = p[:, 1]; z = p[:, 2]
    side = (p[:, 0] > 0) * 1.0
    ky = np.clip(np.round((y - 0.50) / 0.50), 0, 2)
    qy = y - (0.50 + 0.50 * ky)
    off = 0.5 * np.mod(ky, 2)
    kz = np.round(z / 0.262 + off)
    qz = z - (kz - off) * 0.262
    hs = hash2(kz, ky + side * 7, 11)
    return ax, qy, qz, hs, ky, kz, side


def d_bones(p):
    ax, qy, qz, hs, ky, kz, side = _skull_cells(p)
    y = p[:, 1]; z = p[:, 2]
    cxs = HALF + 0.085 - 0.03 * hs
    qy = qy - 0.016 * (hash2(kz, ky + side * 7, 14) - .5) * 2
    sk = np.sqrt((ax - cxs) ** 2 + (qy * 1.04) ** 2 + (qz * 1.02) ** 2) - (0.110 + 0.012 * hs)
    kf = np.clip(np.round((y - 0.25) / 0.50), 0, 3); qyf = y - (0.25 + 0.5 * kf)
    up = (qyf > 0) * 1.0
    qyf2 = np.abs(qyf) - 0.060
    kzf = np.round(z / 0.118 + 0.5 * up); qzf = z - (kzf - 0.5 * up) * 0.118
    kn = np.sqrt((ax - (HALF + 0.11 - 0.03 * hash2(kzf, kf * 2 + up, 12))) ** 2 + qyf2 ** 2 + qzf ** 2) - 0.054
    d = np.minimum(sk, kn)
    qzb, _ = rep(z - 4.0, BAY, 0, 4)
    gone = hash2(kz, ky + side * 7, 13) < 0.07                      # a few skulls have been taken
    d = np.minimum(np.where(gone, 9.0, sk), kn)
    return np.maximum(np.maximum(d, np.abs(qzb) - 1.53), y - 1.96)


def d_end(p):
    wall = sd_box3(p, (0, 2.2, END_Z + 0.3), (2.4, 2.4, 0.32))
    arch = arch_profile(p[:, 0], p[:, 1], 1.15, 1.85, 1.15)
    return np.maximum(wall, -arch)


def d_gate(p):
    x, y, z = p[:, 0], p[:, 1], p[:, 2] - (END_Z + 0.3)
    qx, _ = rep(x, 0.215, -5, 5)
    bars = np.hypot(qx, z) - 0.024
    hb = np.minimum(np.hypot(y - 0.55, z), np.hypot(y - 1.72, z)) - 0.032
    d = np.minimum(bars, hb)
    return np.maximum(d, arch_profile(x, y, 1.15, 1.85, 1.15))


def d_statue(p):
    q = p - np.array([0.0, 0.0, END_Z + 4.2])
    plinth = sd_box3(q, (0, 0.5, 0), (0.42, 0.5, 0.42))
    body = sd_capsule3(q, (0, 1.05, 0), (0, 2.25, 0), 0.26)
    robe = sd_cone_y(q, (0, 1.0, 0), 0.45, 1.5)
    head = sd_sphere(q, (0, 2.62, 0), 0.17)
    arms = sd_capsule3(q, (-0.22, 2.2, -0.1), (0.0, 1.85, -0.3), 0.08)
    arms = np.minimum(arms, sd_capsule3(q, (0.22, 2.2, -0.1), (0.0, 1.85, -0.3), 0.08))
    return np.minimum(np.minimum(np.minimum(plinth, body), np.minimum(robe, head)), arms)


CANDLES = [(-1, 6.0), (1, 10.0), (-1, 14.0), (1, 18.0), (-1, 18.0), (1, 6.0)]


def candle_pos(side, z):
    return np.array([side * (HALF - 0.31), 1.62, z])


def d_candles(p):
    d = np.full(len(p), 9.0)
    for side, z in CANDLES:
        c = candle_pos(side, z)
        br = sd_box3(p, (side * (HALF - 0.27), 1.38, z), (0.10, 0.025, 0.10))
        wax = sd_cyl_y(p, (c[0], 1.48, z), 0.032, 0.085)
        wax2 = sd_cyl_y(p, (c[0] + 0.07 * side * -1, 1.45, z + 0.06), 0.026, 0.05)
        d = np.minimum(d, np.minimum(br, np.minimum(wax, wax2)))
    return d


DEBRIS_SK = [(0.98, 0.105, 3.25, 0.115), (-1.12, 0.10, 5.6, 0.11), (1.2, 0.10, 8.7, 0.11)]


def d_debris(p):
    d = np.full(len(p), 9.0)
    for (x, y, z, r) in DEBRIS_SK:
        d = np.minimum(d, sd_sphere(p, (x, y, z), r))
    for (a, b) in [((-1.15, 0.04, 2.5), (-0.72, 0.04, 2.72)), ((0.55, 0.035, 4.6), (0.95, 0.035, 4.35)), ((-0.9, 0.035, 7.2), (-1.3, 0.035, 7.5)),
                   ((1.05, 0.03, 2.3), (1.3, 0.03, 2.55))]:
        d = np.minimum(d, sd_capsule3(p, a, b, 0.036))
        d = np.minimum(d, np.minimum(sd_sphere(p, a, 0.055), sd_sphere(p, b, 0.055)))
    return d


sc = Scene()
sc.add(d_shell, 'shell').add(d_floor, 'floor').add(d_ribs, 'ribs').add(d_bones, 'bones')
sc.add(bounded(d_end, (0, 2.2, END_Z + 0.3), (2.5, 2.5, 0.4), 0.5), 'end').add(bounded(d_gate, (0, 1.4, END_Z + 0.3), (1.1, 1.5, 0.1), 0.4), 'gate')
sc.add(bounded(d_statue, (0, 1.5, END_Z + 4.2), (0.6, 1.6, 0.6), 0.5), 'statue')
sc.add(d_candles, 'candle').add(bounded(d_debris, (0, 0.1, 5.5), (1.5, 0.25, 3.6), 0.4), 'debris')


def paint():
    g = render(sc, cam, tmax=60.0, steps=200, ao=True, ao_scale=0.22)
    p, n, px_ = g.p, g.n, g.px
    N = len(p)
    alb = np.zeros((N, 3)); emis = np.zeros((N, 3)); spec = np.zeros(N)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    lod = lambda size: sat((px_ / size - 0.35) / 0.5)

    # ---- floor: worn flags, damp in the middle
    m = mat_mask(g, 'floor')
    tone, joint, hh = masonry(x + 0.13 * np.sin(z * 1.7), z, 0.80, 0.52, seed=30, px_u=np.maximum(px_, .012), px_v=np.maximum(px_ * 2.2, .02), jit=0.5)
    fl = mix(mix(C('stone5'), C('night4'), .35), mix(C('stone8'), C('bone2'), .35), sat(tone - 0.45))
    fl = np.where(joint[:, None] & (lod(0.5) < 0.9)[:, None], C('stone2'), fl)
    wear = np.exp(-(x / 0.75) ** 2) * (0.75 + 0.5 * fbm(x / 0.5, z / 1.4, 3, seed=31))
    fl = fl * (0.82 + 0.34 * wear[:, None])
    chip = (fbm(x / 0.07, z / 0.11, 2, seed=32) > 0.70) & (px_ < 0.03)
    fl = np.where(chip[:, None], fl * 0.72, fl)
    damp = smooth(0.52, 0.60, fbm(x / 1.1, z / 2.6, 3, seed=33)) * (z > 6)
    fl = fl * (1 - 0.35 * damp[:, None])
    alb[m] = fl[m]; spec[m] = (0.15 + 0.85 * damp[m])

    # ---- shell: ashlar walls, rougher voussoirs in the vault, the chamber beyond
    m = mat_mask(g, 'shell')
    ang = np.arctan2(y - SPR, x)
    uu = np.where(y < SPR, z, z); vv = np.where(y < SPR, y, SPR + (np.pi / 2 - np.abs(ang - np.pi / 2)) * HALF)
    tone, joint, hh = masonry(uu, vv, 0.62, 0.31, seed=40, px_u=np.maximum(px_ * 1.6, .012), px_v=np.maximum(px_, .012), jit=0.4)
    sh = mix(mix(C('stone5'), C('night4'), .3), mix(C('stone8'), C('bone2'), .3), sat(tone - 0.45))
    sh = np.where(joint[:, None] & (lod(0.31) < 0.9)[:, None], C('stone2'), sh)
    sh = mix(sh, np.broadcast_to(mix(C('stone6'), C('night4'), .3), sh.shape), lod(0.31) * 0.6)
    stain = fbm(z / 0.7, vv / 1.9, 4, seed=41)
    sh = sh * (0.72 + 0.5 * stain[:, None])
    chip = (fbm(uu / 0.06, vv / 0.06, 2, seed=43) > 0.69) & (px_ < 0.03)
    sh = np.where(chip[:, None], sh * 0.74, sh)
    sh = np.where(((y > SPR) & (fbm(z / 0.9, vv / 0.9, 3, seed=42) > 0.64))[:, None], sh * np.array([0.7, 0.86, 0.72]), sh)   # damp moss in the vault
    back = np.abs(x) > HALF + 0.12
    sh = np.where((back & (z < END_Z))[:, None], C('stone3'), sh)                   # the dark behind the bones
    alb[m] = sh[m]
    beyond = m & (z > END_Z + 0.5)
    alb[beyond] = mix(C('stone6'), C('teal3'), .4)

    # ---- ribs and pilasters: paler dressed stone with a chamfer line
    m = mat_mask(g, 'ribs')
    vv2 = np.where(y < SPR, y, SPR + (np.pi / 2 - np.abs(ang - np.pi / 2)) * HALF)
    tone, joint, hh = masonry(z * 0 + vv2, z, 0.42, 0.9, seed=50, px_u=np.maximum(px_, .012), px_v=np.maximum(px_, .012), jit=0.2)
    rb = mix(mix(C('stone6'), C('bone1'), .35), mix(C('stone9'), C('bone3'), .45), sat(tone - 0.45))
    rb = np.where(joint[:, None] & (lod(0.4) < 0.9)[:, None], C('stone3'), rb)
    rb = rb * (0.8 + 0.35 * fbm(z / 0.3, vv2 / 0.8, 3, seed=51)[:, None])
    alb[m] = rb[m]

    # ---- bones: skulls with sockets, nasal and teeth; femur ends with a dark pit
    m = mat_mask(g, 'bones')
    ax, qy, qz, hs, ky, kz, side = _skull_cells(p)
    is_sk = np.abs(qy) < 0.135
    bone = mix(mix(C('bone2'), C('rust3'), .25), mix(C('bone5'), C('bone4'), .5), hs)
    bone = bone * (0.85 + 0.3 * fbm(z / 0.05, y / 0.05, 2, seed=60)[:, None])
    face = is_sk & (ax < HALF + 0.085)
    sock = face & (np.hypot((np.abs(qz) - 0.040) / 0.031, (qy - 0.014) / 0.030) < 1)
    nasal = face & (np.abs(qz) < 0.018 * sat((qy + 0.055) / 0.03 * -1 + 1)) & (qy < -0.012) & (qy > -0.055)
    teeth = face & (qy < -0.066) & (qy > -0.098) & (np.mod(qz + 0.5, 0.02) < 0.007) & (np.abs(qz) < 0.06)
    jawl = face & (np.abs(qy + 0.064) < 0.006) & (np.abs(qz) < 0.075)
    crackb = is_sk & (hs > 0.6) & (np.abs(qz - 0.03 * np.sin(qy * 40 + hs * 9)) < 0.006) & (qy > 0.03)
    dark = (sock | nasal | teeth | jawl | crackb) & (px_ < 0.03)
    bone = np.where(dark[:, None], C('rust0'), bone)
    far_sock = face & (np.hypot(qz / 0.07, (qy - 0.005) / 0.04) < 1) & (px_ >= 0.03) & (px_ < 0.075)
    bone = np.where(far_sock[:, None], C('rust1'), bone)
    kn_pit = (~is_sk) & (ax < HALF + 0.075)
    bone = np.where((~is_sk)[:, None], bone * np.array([0.92, 0.88, 0.80]), bone)
    alb[m] = bone[m]

    m = mat_mask(g, 'end'); tone, joint, hh = masonry(x, y, 0.6, 0.3, seed=70, px_u=np.maximum(px_, .012), px_v=np.maximum(px_, .012))
    alb[m] = mix(C('stone5'), C('stone8'), sat(tone - 0.5))[m]
    alb[mat_mask(g, 'gate')] = C('stone3')
    alb[mat_mask(g, 'statue')] = mix(C('stone6'), C('teal3'), .3)
    m = mat_mask(g, 'candle'); alb[m] = np.where((y > 1.41)[:, None], C('bone5'), C('stone4'))[m]
    m = mat_mask(g, 'debris'); alb[m] = mix(C('bone3'), C('bone5'), fbm(x / 0.04, z / 0.04, 2, seed=80))[m]

    # ---- light: the lantern (warm, near), the candles, the ghost-light beyond the gate (cold, far)
    L = hemi(n, (0.050, 0.060, 0.115), (0.040, 0.045, 0.085)) * (0.25 + 0.75 * g.ao[:, None])
    L += light_point(p, n, LANT_W, (2.6, 1.55, 0.62), 2.3, wrap=0.25, scene=sc, k=7, steps=30) * (0.35 + 0.65 * g.ao[:, None])
    for side, zc in CANDLES:
        cp = candle_pos(side, zc) + np.array([0, 0.14, 0])
        L += light_point(p, n, cp, (1.9, 1.05, 0.38), 0.95, wrap=0.3) * (0.4 + 0.6 * g.ao[:, None])
    ghost = np.array([0.0, 2.1, END_Z + 2.6])
    L += light_point(p, n, ghost, (0.42, 1.25, 1.02), 7.5, wrap=0.2, scene=sc, k=10, steps=40)
    col = alb * L
    vdir = vnorm(p - cam.pos)
    refl = vdir - 2 * (vdir * n).sum(-1)[:, None] * n
    gdir = vnorm(ghost - p)
    sdot = np.clip((refl * gdir).sum(-1), 0, 1)
    sy0 = (g.idx // W).astype(float); sx0 = (g.idx % W).astype(float)
    dash = smooth(0.42, 0.58, fbm(sx0 / 9.0, sy0 / 1.3, 2, seed=90))            # the reflection breaks into horizontal dashes
    col += (spec * sdot ** 26 * dash)[:, None] * np.array([0.26, 0.85, 0.72]) * mat_mask(g, 'floor')[:, None]
    col *= (0.94 + 0.12 * vnoise(sx0 / 2.6, sy0 / 2.6, 91))[:, None]              # ragged band edges
    emis[beyond & (z > END_Z + 7.3)] = mix(C('teal4'), C('teal6'), sat(1.2 - np.hypot(x / 2.6, (y - 1.2) / 2.4)))[beyond & (z > END_Z + 7.3)]
    col += emis

    depth = (p - cam.pos) @ cam.f
    sx_ = (g.idx % W) + 0.5; sy_ = (g.idx // W) + 0.5
    near_gate = np.exp(-np.hypot((sx_ - GATE_S[0]) / 150.0, (sy_ - GATE_S[1]) / 110.0) ** 1.3)
    fogc = mix(mix(C('night2'), C('violet1'), .25), mix(C('teal3'), C('night4'), .35), near_gate)
    f = 1 - np.exp(-(depth / 19.0) ** 1.25)
    f = np.where(z > END_Z + 0.2, sat(f + 0.25), f)
    col = col * (1 - f[:, None]) + fogc * f[:, None]
    cv.rgb = to_image(g, col)
    cv.emis = to_image(g, emis * (1 - f[:, None]) * 0.6)
    cv.nodither[:] = True
    return g, depth


g, depth = paint()
D = to_image(g, depth, fill=1e9)

# ---- candle flames and their halos (2-D, sized by distance)
for side, zc in CANDLES:
    cp = candle_pos(side, zc) + np.array([0, 0.115, 0])
    sx_, sy_, sz_ = cam.project(cp)
    hgt = max(2.0, 0.085 / sz_ * cam.focal)
    fl = (np.hypot((X - sx_) / (hgt * 0.42), (Y - (sy_ - hgt * 0.5)) / hgt) < 1) & (D > sz_ - 0.3)
    core = (np.hypot((X - sx_) / (hgt * 0.22), (Y - (sy_ - hgt * 0.25)) / (hgt * 0.5)) < 1) & (D > sz_ - 0.3)
    cv.rgb[fl] = C('gold5'); cv.rgb[core] = C('gold7')
    cv.emis[fl] += C('gold5') * min(1.0, 4.0 / sz_ + 0.45)
# a little dust in the lantern light and the ghost-light: sparse motes
mx = rng.uniform(0, W, 70); my = rng.uniform(40, 300, 70)
for a, b in zip(mx, my):
    if rng.uniform() < np.exp(-np.hypot((a - GATE_S[0]) / 120, (b - GATE_S[1]) / 90)):
        cv.rgb[int(b), int(a)] = mix(C('teal5'), C('teal3'), rng.uniform())

# the nearest skulls at the frame's edges are held back a little, so the eye goes down the gallery
cv.mul(1 - 0.42 * sat((np.abs(X - 322) - 215) / 105.0) ** 1.3)

# ---- the sexton's hands
INK = C('stone1') * 0.9
AMB = (0.17, 0.125, 0.12)
left = Sprite()
sleeve_and_cuff(left, (-22, 348), (80, 233), r0=36, r1=23, seed=1, flip=-1)
FLX, FLY = bell_lantern(left, 107, 241, z0=10)
fist(left, 105, 219, np.pi / 2, z0=14, seed=2, flip=-1, r=7.4, spread=11.0, flen=23, n=3)
left.draw(cv, AMB, [dict(pos=(FLX, FLY, 46), radius=62, col=(2.3, 1.45, 0.55), wrap=0.25),
                    dict(dir=(0.45, -0.45, 0.78), col=(0.62, 0.42, 0.24), wrap=0.1),          # warm bounce off the bone wall
                    dict(dir=(0.88, -0.36, -0.30), col=(0.20, 0.52, 0.46), wrap=0.0)], outline=INK, seed=1)
right = Sprite(); head = Sprite()
sleeve_and_cuff(right, (668, 392), (574, 338), r0=40, r1=25, seed=11, flip=1)
SPD = spade(right, (508, 212), (466, 58), grip_len=195, seed=12, blade_w=34, head=head)
fist(right, 508 - SPD[0] * 116, 212 - SPD[1] * 116, np.arctan2(SPD[1], SPD[0]), z0=14, seed=13, flip=-1, r=7.6, spread=11.5, flen=25)
head.draw(cv, (0.24, 0.27, 0.34), [dict(dir=(-0.86, 0.28, 0.42), col=(0.60, 0.38, 0.16), wrap=0.1),
                                   dict(dir=(-0.45, -0.50, 0.74), col=(0.26, 0.46, 0.46), wrap=0.1),
                                   dict(dir=(-0.80, -0.50, -0.32), col=(0.30, 0.75, 0.66), wrap=0.0)], outline=INK, seed=3, bands=5)
right.draw(cv, AMB, [dict(dir=(-0.86, 0.28, 0.42), col=(1.25, 0.78, 0.32), wrap=0.15),
                     dict(dir=(-0.80, -0.50, -0.32), col=(0.24, 0.62, 0.55), wrap=0.0)], outline=INK, seed=2)

if __name__ == '__main__':
    finish(cv, '03-explore-ossuary-gallery', glow_sig=(1.5, 5, 14), glow_w=(0.8, 0.5, 0.35), floor=C('night1') * 0.5)
