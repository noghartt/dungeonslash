"""Frame 1 - Arrival vista: the Gate Road into Gravenhold, the Crimson Cathedral on its crag against the blood moon.

Sky, moon and clouds are a 2-D painting; the town, road, crag and cathedral are sphere-traced (rm.py) so that the
moon really back-lights them: lit roof planes, long shadows on the cobbles, a specular 'moon road' on the wet setts,
depth haze that converges on the sky colour. Windows, figure, crows and glass are placed as palette pixels."""
import sys
import numpy as np
from px import *
from paint2d import *
from rm import *
from fig import *
from enemies import column, drape, limb

rng = np.random.default_rng(7)
cv = Canvas()
HOR = 246
EYE = 4.6
cam = Camera(pos=(0, EYE, 0), yaw=0.0, focal=480.0, cx=318.0, cy=float(HOR))
MOON = (438.0, 100.0, 55.0)
MOON_DIR = vnorm(np.array([(MOON[0] - cam.cx) / cam.focal, (cam.cy - MOON[1]) / cam.focal, 1.0]))

# =================================================================== sky (2-D)
t = sat(Y / HOR)
wob = (fbm(X / 150.0, Y / 34.0, 3, seed=1) - .5) * 0.14
md = np.hypot(X - MOON[0], Y - MOON[1])
mm = md < MOON[2]
sky = gradient(t + wob, [(0.0, mix(C('violet1'), C('violet2'), .4)), (0.14, C('violet2')), (0.36, mix(C('violet2'), C('violet3'), .6)),
                         (0.56, mix(C('violet3'), C('violet4'), .35)), (0.80, mix(C('violet4'), C('blood4'), .45)), (0.93, mix(C('flesh2'), C('blood5'), .55)),
                         (1.0, mix(C('flesh3'), C('blood6'), .5))])
halo = np.exp(-md / 75.0)
sky = 1 - (1 - sky) * (1 - C('blood4') * halo[..., None] * 0.9)
cv.rgb[:] = sky

n1 = fbm(X / 26.0, Y / 22.0, 5, seed=3); n2 = fbm(X / 8.0, Y / 8.0, 3, seed=8)
mcol = np.where((n1 > 0.53)[..., None], C('blood5'), C('blood6'))
mcol = np.where(((n1 < 0.43) & (n2 > 0.40))[..., None], C('blood7'), mcol)
mcol = np.where(((n1 > 0.60) & (n2 < 0.5))[..., None], C('blood4'), mcol)
for (cx_, cy_, r_) in [(-20, -22, 5), (14, -30, 3.5), (26, 6, 6), (-6, 20, 4), (-30, 8, 3)]:      # craters
    dcr = np.hypot(X - MOON[0] - cx_, Y - MOON[1] - cy_)
    mcol = np.where((dcr < r_)[..., None], C('blood5'), mcol)
    mcol = np.where(((dcr < r_) & (dcr > r_ - 1.3) & (Y - MOON[1] - cy_ > 0.2 * r_))[..., None], C('blood7'), mcol)
mlimb = md / MOON[2]
mcol = np.where(((mlimb > 0.90) & ((X - MOON[0]) * 0.8 + (Y - MOON[1]) > 0.55 * MOON[2]))[..., None], C('blood4'), mcol)
cv.fill(mm, mcol)
cv.emis[mm] = C('blood5') * 0.5

# clouds: big coherent masses that flow up to the right; noise only shapes their edges
_a = np.radians(-11.0)
Xr = X * np.cos(_a) - Y * np.sin(_a); Yr = X * np.sin(_a) + Y * np.cos(_a)


def billow(seed, sx, sy, octaves=4):
    u = Xr / sx; v = Yr / sy
    s = 0; a = 1; tot = 0
    for o in range(octaves):
        s = s + a * np.abs(2 * vnoise(u, v, seed + o * 13) - 1); tot += a; a *= 0.5; u = u * 2.03 + 5.1; v = v * 2.03 + 1.7
    return 1 - s / tot        # rounded tops, sharp creases


def cloud_e(seed, sx, sy, thr, detail=0.20):
    shape = fbm(Xr / sx, Yr / sy, 3, seed=seed)
    return shape + detail * (billow(seed + 7, sx * 0.30, sy * 0.36) - 0.55) - thr


def big_only(m, area=36):
    lab, nlab = ndi.label(m)
    if nlab == 0:
        return m
    sizes = ndi.sum(m, lab, np.arange(1, nlab + 1))
    keep_ = np.concatenate([[False], sizes >= area])
    return keep_[lab]


clear = np.exp(-(md / 80.0) ** 2)
low = sat((Y - 135) / 95.0)                                           # the bank above the horizon
zone = np.exp(-(md / 215.0) ** 2)                                     # the lit sheet lives round the moon and in the low bank
dxm = MOON[0] - X; dym = MOON[1] - Y
sxp = np.clip(X + dxm / (md + 1e-6) * 5, 0, W - 1).astype(int); syp = np.clip(Y + dym / (md + 1e-6) * 5, 0, H - 1).astype(int)

def lit_edge(mask, sigma=4.0):
    """depth inside the mask (px) and how squarely the nearest edge faces the moon (-1..1)"""
    d_in = ndi.distance_transform_edt(mask)
    gy_, gx_ = np.gradient(blur(mask.astype(float), sigma))
    nn = np.hypot(gx_, gy_) + 1e-6
    return d_in, (-gx_ * dxm - gy_ * dym) / (nn * (md + 1e-6))


def paint_deck(mask, body, prox, w_near, w_far, rim_stops, glow_stops):
    """a cloud deck: flat body, then a lit band a few pixels deep on the side that faces the moon, then its soft inner glow"""
    d_in, face = lit_edge(mask)
    wdt = w_far + (w_near - w_far) * prox
    wob_ = 1.0 + 0.5 * (vnoise(X / 9.0, Y / 9.0, 77) - .5)                    # the band breathes a little, it is not a stroke
    col = body.copy()
    inner_ = mask & (d_in <= wdt * 2.8 * wob_) & (face > -0.05)
    col = np.where(inner_[..., None], gradient(prox, glow_stops), col)
    rim_ = mask & (d_in <= wdt * wob_) & (face > 0.22)
    col = np.where(rim_[..., None], gradient(prox, rim_stops), col)
    cv.fill(mask, col)


SEED_A = int(__import__('os').environ.get('F1_SEEDA', '11')); SEED_B = int(__import__('os').environ.get('F1_SEEDB', '53'))
# the lit sheet behind: a few broad banks, paler than the sky, rose toward the moon, each with a burning edge
eA = cloud_e(SEED_A, 300, 70, 0.485 + 0.24 * clear - 0.10 * low + 0.10 * (1 - zone) * (1 - low), detail=0.10)
mA = big_only((eA > 0) & ~mm, 420)                                   # only the big banks stay
proxA = np.exp(-md / 185.0)
lumpA = 0.10 * smooth(0.50, 0.56, fbm(Xr / 60.0, Yr / 20.0, 4, seed=SEED_A + 5))      # a second tone inside the banks
bodyA = gradient(proxA + 0.12 * low + lumpA, [(0.0, mix(C('violet3'), C('violet2'), .35)), (0.24, C('violet3')), (0.42, C('violet4')), (0.66, C('violet5'))])
paint_deck(mA, bodyA, proxA, 9.0, 3.5,
           [(0.0, C('violet4')), (0.20, C('violet5')), (0.34, C('blood5')), (0.50, C('blood6')), (0.74, C('blood7'))],
           [(0.0, C('violet4')), (0.28, C('violet5')), (0.46, mix(C('blood4'), C('violet5'), .4)), (0.62, C('blood5')), (0.84, C('blood6'))])

# the dark deck in front: large masses; the edges that face the moon catch fire, less and less with distance
corner = sat((np.abs(X - 350) - 100) / 250) * 0.9 + sat((125 - Y) / 125) * 0.6
eB = cloud_e(SEED_B, 250, 66, 0.585 - 0.13 * corner + 0.24 * np.exp(-(np.hypot(X - MOON[0] + 30, Y - MOON[1]) / 120.0) ** 2) + 0.13 * sat((Y - 140) / 70), detail=0.18)
mB = big_only((eB > 0) & ~(md < MOON[2] - 2), 160)
proxB = np.exp(-md / 150.0)
bodyB = np.broadcast_to(mix(C('night2'), C('violet1'), .55), cv.rgb.shape).copy()
inner = (eB > 0.09) & (billow(31, 46, 17) > 0.60)                     # lumps inside the dark deck, one step up
bodyB = np.where(inner[..., None], mix(C('night3'), C('violet2'), .6), bodyB)
paint_deck(mB, bodyB, np.exp(-md / 220.0), 11.0, 1.2,
           [(0.0, mix(C('night3'), C('violet2'), .5)), (0.30, C('violet3')), (0.48, mix(C('violet4'), C('blood4'), .5)), (0.64, C('blood5')), (0.84, C('blood6'))],
           [(0.0, mix(C('night2'), C('violet1'), .55)), (0.32, mix(C('night3'), C('violet2'), .6)), (0.55, mix(C('violet3'), C('blood3'), .4)), (0.82, C('blood4'))])

for (yc, x0, x1, th, sd) in [(121, 384, 486, 3.4, 5), (137, 404, 520, 2.6, 9), (84, 462, 540, 2.2, 13)]:   # bars over the disc
    wb = yc + 3.5 * np.sin(X / 23.0 + sd) + 4 * (fbm(X / 30.0, Y / 9.0, 3, seed=sd) - .5)
    tt = th * (0.35 + 0.9 * fbm(X / 18.0, 0 * Y + sd, 3, seed=sd + 1)) * smooth(x0, x0 + 26, X) * (1 - smooth(x1 - 30, x1, X))
    bar = np.abs(Y - wb) < tt
    cv.fill(bar & mm, np.broadcast_to(mix(C('violet2'), C('blood3'), .5), cv.rgb.shape))
    cv.fill(bar & ~mm, np.broadcast_to(C('blood5'), cv.rgb.shape))
    cv.fill((np.abs(Y - wb + tt) < 0.8) & (tt > 0.9) & ~mm, np.broadcast_to(C('blood6'), cv.rgb.shape))
sky_img = cv.rgb.copy()
fog_src = blur(sky_img, 22)
fogcol = fog_src[np.minimum(np.arange(H), HOR - 10)][:, :, :] * 1.0
fogcol = mix(fogcol, np.broadcast_to(mix(C('violet4'), C('flesh2'), .30), fogcol.shape), 0.8)

# =================================================================== the world (3-D)
A_ = np.radians(24.0)
CRAG_H = 31.0
CO = np.array([18.7, CRAG_H, 170.0])                    # west front, on the crag top
LX = np.array([np.cos(A_), 0, np.sin(A_)]); LZ = np.array([-np.sin(A_), 0, np.cos(A_)])
CRAG_C = (CO[0] + 31 * LX[0], CO[2] + 31 * LX[2])


def to_local(p):
    q = p - CO
    return np.stack([q @ LX, q[:, 1], q @ LZ], 1)


def ground_h(x, z):
    rx = x - 0.35 * np.sin(z * 0.11)
    hill = 3.0 * smooth(33.0, 7.0, z + 2.5 * (fbm(x / 6.0, z / 9.0, 2, seed=205) - .5)) * (1 - 0.35 * smooth(9, 30, np.abs(x)))
    bank = (0.30 * smooth(2.5, 3.5, np.abs(rx)) + 0.22 * (fbm(x / 1.6, z / 1.6, 3, seed=206) - .5) * smooth(2.6, 3.4, np.abs(rx))) * smooth(40, 28, z)
    base = hill + bank - 0.10 * np.exp(-(rx / 1.6) ** 2) * 0 + 8.0 * smooth(92, 170, z) + 0.6 * (fbm(x / 14.0, z / 14.0, 3, seed=200) - .5) * smooth(86, 100, z)
    qx = (x - CRAG_C[0]) * np.cos(A_) + (z - CRAG_C[1]) * np.sin(A_)
    qz = -(x - CRAG_C[0]) * np.sin(A_) + (z - CRAG_C[1]) * np.cos(A_)
    r = np.sqrt((qx / 39.0) ** 2 + (qz / 19.0) ** 2)
    rn = r + 0.34 * (fbm(x / 20.0, z / 20.0, 4, seed=201) - .5) * 2 * smooth(0.9, 1.3, r)
    hc = CRAG_H * (1 - sat((rn - 1.0) / 0.80)) ** 1.25
    ridged = 1 - np.abs(2 * fbm(x / 12.0, z / 12.0, 3, seed=202) - 1)
    hc = hc - 7.0 * (1 - ridged) * smooth(1.0, 1.25, r) * (hc > 0.3)                      # gullies between rock ribs
    hc = np.where(r < 1.0, CRAG_H, np.maximum(hc, 0))
    return np.maximum(base, hc)


def d_ground(p):
    return (p[:, 1] - ground_h(p[:, 0], p[:, 2])) * 0.42


HOUSES = [  # xc, zc, hx, hz, wall_h, roof_h, ridge axis, lit-window bias
    (-8.3, 39.5, 3.5, 3.4, 6.0, 3.6, 'z', 0.55), (-8.0, 47.7, 3.2, 3.1, 7.6, 4.0, 'x', 0.35), (-8.5, 57.0, 3.7, 3.9, 5.2, 3.4, 'z', 0.5),
    (-8.2, 66.5, 3.4, 3.4, 6.6, 3.8, 'x', 0.4), (-8.6, 76.0, 3.8, 3.9, 5.0, 3.2, 'z', 0.5),
    (8.8, 37.7, 3.6, 3.2, 6.8, 3.8, 'x', 0.45), (9.0, 47.0, 3.8, 3.9, 5.4, 3.4, 'z', 0.5), (8.6, 56.2, 3.4, 3.1, 7.8, 4.2, 'x', 0.35),
    (9.2, 65.7, 4.0, 4.1, 5.6, 3.4, 'z', 0.5), (8.8, 76.0, 3.6, 3.9, 6.2, 3.6, 'x', 0.45),
]
GATE_Z = 84.0
TOWN_Z0 = 92.0
NLY = 2.8            # the near-left house stands on the rise


def house_fn(xc, zc, hx, hz, wh, rh, ax, jetty=0.35):
    sgn = -1.0 if xc < 0 else 1.0

    def wall(p):
        lo = sd_box3(p, (xc, 1.35, zc), (hx, 1.35, hz))
        up = sd_box3(p, (xc - sgn * jetty * 0.5, 2.7 + (wh - 2.7) / 2, zc), (hx + jetty * 0.5, (wh - 2.7) / 2, hz + 0.12))
        ch = sd_box3(p, (xc + sgn * hx * 0.5, wh + rh * 0.9, zc + hz * 0.45), (0.38, rh * 0.75, 0.38))
        return np.minimum(np.minimum(lo, up), ch)

    def roof(p):
        if ax == 'x':
            return sd_prism_x(p, (xc - sgn * jetty * 0.5, wh, zc), hz + 0.55, rh, hx + jetty * 0.5 + 0.3)
        return sd_prism_z(p, (xc - sgn * jetty * 0.5, wh, zc), hx + jetty * 0.5 + 0.55, rh, hz + 0.4)
    return wall, roof


def row_fn(side, kind):
    fns = [house_fn(*h[:7])[0 if kind == 'wall' else 1] for h in HOUSES if (h[0] < 0) == (side < 0)]

    def f(p):
        d = fns[0](p)
        for g_ in fns[1:]:
            d = np.minimum(d, g_(p))
        return d
    return bounded(f, (side * 8.8, 6, 57.5), (5.6, 7, 23.5), margin=0.8)


# the near house that frames the view on the left (on the rise), and the gibbet on the right
def d_nl_wall(p):
    lo = sd_box3(p, (-9.6, NLY / 2 + 1.4, 8.6), (4.0, NLY / 2 + 1.4, 4.5))
    up = sd_box3(p, (-9.35, NLY + 4.9, 8.6), (4.25, 2.1, 4.7))
    st = sd_box3(p, (-5.3, NLY + 0.3, 11.2), (0.5, 0.25, 0.8))
    return np.minimum(np.minimum(lo, up), st)


def d_nl_roof(p):
    return sd_prism_x(p, (-9.35, NLY + 7.0, 8.6), 5.2, 4.4, 4.6)


def d_sign(p):
    br = sd_box3(p, (-4.4, NLY + 4.75, 13.0), (0.75, 0.035, 0.035))
    bd = sd_box3(p, (-4.25, NLY + 4.12, 13.0), (0.46, 0.50, 0.04))
    return np.minimum(br, bd)


GIB = (7.43, 11.5)        # gibbet post (x, z)


def d_gibbet(p):
    gy = 2.7
    post = sd_capsule3(p, (GIB[0], gy - 1, GIB[1]), (GIB[0], gy + 9.2, GIB[1]), 0.17)
    arm = sd_capsule3(p, (GIB[0] + 0.5, gy + 7.6, GIB[1]), (GIB[0] - 1.65, gy + 7.6, GIB[1]), 0.12)
    brace = sd_capsule3(p, (GIB[0], gy + 6.3, GIB[1]), (GIB[0] - 1.1, gy + 7.6, GIB[1]), 0.09)
    chain = sd_capsule3(p, (GIB[0] - 1.27, gy + 7.6, GIB[1]), (GIB[0] - 1.27, gy + 6.75, GIB[1]), 0.035)
    d = np.minimum(np.minimum(post, arm), np.minimum(brace, chain))
    # the cage: hoops and staves round a man-shaped void
    q = p - np.array([GIB[0] - 1.27, gy + 5.7, GIB[1]])
    rad = np.hypot(q[:, 0], q[:, 2])
    prof = 0.36 * np.sqrt(np.clip(1 - (q[:, 1] / 1.08) ** 2, 0, 1)) + 0.05
    shell = np.abs(rad - prof) - 0.022
    ang = np.arctan2(q[:, 2], q[:, 0])
    staves = np.maximum(shell, np.abs(np.mod(ang / (2 * np.pi) * 8, 1.0) - 0.5) * 2 * np.pi / 8 * rad - 0.022)
    hoops = np.maximum(shell, np.abs(np.mod(q[:, 1] + 0.2, 0.5) - 0.25) - 0.022)
    cage = np.maximum(np.minimum(staves, hoops), np.abs(q[:, 1]) - 1.08)
    body = np.minimum(sd_capsule3(q, (0, -0.75, 0), (0, 0.25, 0), 0.17), sd_sphere(q, (0.03, 0.55, 0), 0.14))
    return np.minimum(d, np.minimum(cage, body))


def d_wall_r(p):
    """a dry-stone wall down the right of the road, broken in places"""
    gy = ground_h(p[:, 0], p[:, 2])
    top = gy + 0.95 + 0.25 * (fbm(p[:, 2] / 1.7, 0 * p[:, 2], 3, seed=210) - .5) - 1.2 * (fbm(p[:, 2] / 5.0, 0 * p[:, 2] + 3, 2, seed=211) > 0.66)
    d = np.maximum(np.maximum(np.abs(p[:, 0] - 3.9) - 0.32, p[:, 1] - top), np.maximum(3.0 - p[:, 2], p[:, 2] - 30.0))
    return d * 0.6


def d_gate(p):
    p = p - np.array([0, 0, GATE_Z - 63.0])
    wall = sd_box3(p, (0, 2.5, 63.0), (34, 2.5, 0.7))
    tower = sd_box3(p, (0, 5.2, 63.0), (3.6, 5.2, 1.7))
    qx, _i = rep(p[:, 0], 1.3, -3, 3)
    mer = np.maximum(np.maximum(np.abs(qx) - 0.38, np.abs(p[:, 1] - 10.9) - 0.5), np.maximum(np.abs(p[:, 2] - 63.0) - 1.7, np.abs(p[:, 0]) - 3.8))
    cot = sd_prism_x(p, (0, 10.4, 63.0), 1.1, 3.4, 0.5)
    body = np.minimum(np.minimum(np.minimum(wall, tower), mer), cot)
    arch = arch_profile(p[:, 0], p[:, 1], 1.55, 2.7, 1.9)
    bell = np.maximum(np.hypot(p[:, 0], p[:, 1] - 11.4) - 0.52, np.abs(p[:, 2] - 63.0) - 0.8)
    return np.maximum(np.maximum(body, -arch), -bell)


def d_town(p):
    """a repeated block of houses climbing toward the crag (hash-sized, on the rising ground)"""
    cs = 9.5
    ix = np.round(p[:, 0] / cs); iz = np.round((p[:, 2] - TOWN_Z0) / cs)
    iz = np.clip(iz, 0, 9)
    cx_ = ix * cs + (hash2(ix, iz, 301) - .5) * 3.0; cz_ = iz * cs + TOWN_Z0 + (hash2(ix, iz, 302) - .5) * 3.0
    hx = 2.3 + 1.6 * hash2(ix, iz, 303); hz = 2.3 + 1.6 * hash2(ix, iz, 304)
    wh = 3.6 + 3.4 * hash2(ix, iz, 305); rh = 2.4 + 1.6 * hash2(ix, iz, 306)
    gy = ground_h(cx_, cz_)
    q = np.stack([p[:, 0] - cx_, p[:, 1] - gy, p[:, 2] - cz_], 1)
    box = sd_box3(q, (0, 0, 0), np.stack([hx, wh, hz], 1))
    alongx = hash2(ix, iz, 307) > 0.5
    zz = np.where(alongx, np.abs(q[:, 2]), np.abs(q[:, 0])); hw = np.where(alongx, hz, hx) + 0.4
    ll = np.where(alongx, np.abs(q[:, 0]) - hx - 0.3, np.abs(q[:, 2]) - hz - 0.3)
    y = q[:, 1] - wh
    roof = np.maximum(np.maximum((zz * rh + y * hw - hw * rh) / np.hypot(rh, hw), -y), ll)
    d = np.minimum(box, roof)
    skip = (np.abs(cx_) < 5.5) | (hash2(ix, iz, 308) < 0.12)        # the road stays open; a few empty plots
    d = np.where(skip, 9.0, d)
    lim = cs * 0.5 - np.maximum(np.abs(p[:, 0] - ix * cs), np.abs(p[:, 2] - TOWN_Z0 - iz * cs)) + 0.6   # stay inside the cell
    return np.minimum(d, np.maximum(lim, 0.25))


def d_cath(p):
    q = to_local(p)
    x, y, z = q[:, 0], q[:, 1], q[:, 2]
    az = np.abs(z)
    nave = sd_box3(q, (30, 8.5, 0), (30, 8.5, 5.0))
    nroof = sd_prism_x(q, (30, 17, 0), 5.6, 5.5, 30.4)
    aisle = sd_box3(q, (31, 4.2, 0), (27, 4.2, 10.0))
    aroof = np.maximum(np.maximum((az - 4.5) * 0.35 + (y - 8.4) * 0.94 - 1.9, np.abs(x - 31) - 27.3), np.maximum(4.6 - az, np.maximum(az - 10.3, 8.0 - y)))   # lean-to roofs (bounded: it was an endless slab)
    trans = sd_box3(q, (38, 8.5, 0), (5.0, 8.5, 15.0))
    troof = sd_prism_z(q, (38, 17, 0), 5.6, 5.5, 15.3)
    fl_b = sd_box3(q, (38, 21, 0), (1.5, 5.0, 1.5))
    fl_s = sd_pyramid(q, (38, 26, 0), 1.9, 22.0)
    apse = sd_cyl_y(q, (60, 8.5, 0), 5.0, 8.5)
    aps_r = sd_cone_y(q, (60, 17, 0), 5.6, 5.5)
    amb = sd_cyl_y(q, (60, 4.2, 0), 10.0, 4.2)
    # west towers: the south one whole, the north one a broken stump with a crane
    ts = sd_box3(q, (2.5, 15, -8.6), (4.2, 15, 4.2))
    ts_s = sd_pyramid(q, (2.5, 30, -8.6), 4.5, 22.0)
    qp = q.copy(); qp[:, 0] = np.abs(qp[:, 0] - 2.5) - 3.6; qp[:, 2] = np.abs(qp[:, 2] + 8.6) - 3.6
    pin = sd_pyramid(qp, (0, 30, 0), 0.8, 6.0)
    tn = sd_box3(q, (2.5, 12.5, 8.6), (4.2, 12.5, 4.2))
    jag = y - (23.0 + 3.0 * np.sin(x * 1.3 + 0.4) * np.sin(z * 1.1) + 1.6 * np.sin(x * 2.9 + z * 2.3))
    tn = np.maximum(tn, jag * 0.5)
    crane = np.minimum(sd_capsule3(q, (4.8, 21, 6.6), (4.8, 34, 6.6), 0.24), sd_capsule3(q, (4.8, 33.4, 6.6), (-4.5, 30.0, 2.5), 0.22))
    crane = np.minimum(crane, sd_capsule3(q, (-4.3, 30.0, 2.6), (-4.3, 25.5, 2.6), 0.1))
    gab = sd_box3(q, (0.8, 8.5, 0), (0.8, 8.5, 4.6))
    # buttresses along both flanks: pier, pinnacle, flyer
    qx, i_ = rep(x - 7.5, 5.8, 0, 9)
    pier = np.maximum(np.maximum(np.abs(qx) - 0.55, np.abs(az - 10.6) - 1.0), y - 12.5)
    qb = np.stack([qx, y, az - 10.6], 1)
    ppin = sd_pyramid(qb, (0, 12.5, 0), 0.75, 3.6)
    t_ = np.clip((az - 5.0) / 5.6, 0, 1)
    fly = np.maximum(np.maximum(np.abs(qx) - 0.3, np.abs(y - (15.4 - 3.4 * t_)) - 0.42), np.maximum(az - 10.6, 5.0 - az))
    butt = np.minimum(np.minimum(pier, ppin), fly)
    butt = np.where(np.abs(x - 38) < 6.4, 9.0, butt)
    d = nave
    for o in (nroof, aisle, aroof, trans, troof, fl_b, fl_s, apse, aps_r, amb, ts, ts_s, pin, tn, crane, gab, butt):
        d = np.minimum(d, o)
    return d


_cc = CO + LX * 30 + np.array([0, 22, 0])
sc = Scene()
sc.add(d_ground, 'ground')
sc.add(d_nl_wall, 'nl_wall').add(d_nl_roof, 'nl_roof').add(d_sign, 'sign')
sc.add(bounded(d_gibbet, (GIB[0] - 0.6, 6.5, GIB[1]), (1.9, 5.6, 0.6), margin=0.5), 'gibbet').add(bounded(d_wall_r, (3.9, 2.0, 16.5), (0.5, 3.0, 14), margin=0.6), 'wall_r')
sc.add(row_fn(-1, 'wall'), 'row_wall').add(row_fn(-1, 'roof'), 'row_roof')
sc.add(row_fn(1, 'wall'), 'row_wall').add(row_fn(1, 'roof'), 'row_roof')
sc.add(bounded(d_gate, (0, 7, GATE_Z), (35, 8, 2.2), margin=0.8), 'gate')
sc.add(bounded(d_town, (0, 12, TOWN_Z0 + 42), (130, 16, 48), margin=1.5), 'town')
sc.add(bounded(d_cath, _cc, (52, 32, 44), margin=1.5), 'cath')

FIG_W = np.array([-1.0, float(ground_h(np.array([-1.0]), np.array([12.5]))[0]), 12.5])                    # the lantern-bearer on the road
fsx, fsy, _z = cam.project(FIG_W)
FIG = (int(round(fsx)), int(round(fsy)))


def paint():
    g = render(sc, cam, tmax=380.0, steps=420, ao=True, ao_scale=0.5)
    p, n, px_ = g.p, g.n, g.px
    N = len(p)
    alb = np.zeros((N, 3)); emis = np.zeros((N, 3)); spec = np.zeros(N)
    u, v, ax = planar_uv(p, n)
    lod = lambda size: sat((px_ / size - 0.35) / 0.5)      # 0 = feature resolved, 1 = smaller than a pixel

    # ---- ground: road setts, verges, far slopes and the crag's rock
    m = mat_mask(g, 'ground')
    x, z = p[:, 0], p[:, 2]
    rx = x - 0.35 * np.sin(z * 0.11)
    road_w = 2.7 + 0.25 * np.sin(z * 0.21)
    is_road = m & (np.abs(rx) < road_w) & (z < GATE_Z + 3)
    f1_, f2_, cid, cdx, cdz = voronoi(x / 0.25, z / 0.29, seed=101)
    gapw = np.maximum(0.11, 1.2 * px_ / 0.25)
    gap = (f2_ - f1_) < gapw
    l_ = lod(0.25)
    sett = mix(mix(C('stone5'), C('night4'), .4), mix(C('stone8'), C('night6'), .35), cid)
    sett = np.where((gap & (l_ < 0.7))[:, None], C('stone2'), sett)
    sett = mix(sett, np.broadcast_to(mix(C('stone6'), C('violet3'), .4), sett.shape), l_ * 0.75)
    wet = smooth(0.46, 0.60, fbm(x / 1.3, z / 3.4, 4, seed=102))
    rut = (np.abs(np.abs(rx) - 0.72) < 0.07 + 0.012 * z / 5) & (hash2(np.floor(z / 0.9), 0, 104) > 0.2)
    sett = np.where(rut[:, None], sett * 0.6, sett)
    worn = np.exp(-(rx / 1.1) ** 2)                                    # the trodden middle is paler
    sett = sett * (0.85 + 0.3 * worn[:, None])
    alb[is_road] = sett[is_road]
    spec[is_road] = (0.12 + 0.88 * wet[is_road]) * np.where(gap[is_road], 0.3, 1.0)
    bump_x = np.where(gap, 0, cdx); bump_z = np.where(gap, 0, cdz)
    verge = m & ~is_road & (z < GATE_Z + 3)
    vt = fbm(x / 0.7, z / 1.2, 4, seed=110)
    tuft = (fbm(x / 0.16, z / 0.5, 2, seed=114) > 0.62) & (px_ < 0.06)
    va = mix(mix(C('stone3'), C('sick1'), .5), mix(C('stone5'), C('sick3'), .45), sat(vt * 1.7 - 0.45))
    va = np.where(tuft[:, None], mix(C('sick2'), C('stone3'), .3), va)
    alb[verge] = va[verge]
    far = m & (z >= GATE_Z + 3)
    hgt = p[:, 1]
    strata = (np.mod(hgt * 0.8 + 1.5 * fbm(x / 9.0, z / 9.0, 3, seed=111), 1.0) < 0.30)
    fr1, fr2, rid, _a, _b = voronoi((x * LX[0] + z * LX[2]) / 6.5, hgt / 3.0, seed=112)
    rock = mix(mix(C('stone5'), C('violet2'), .4), mix(C('stone8'), C('violet4'), .4), rid)
    rock = np.where(strata[:, None], rock * 0.70, rock)
    rock = np.where(((fr2 - fr1) < 0.08)[:, None], rock * 0.6, rock)
    steep = n[:, 1] < 0.75
    turf = mix(mix(C('stone4'), C('sick2'), .4), mix(C('stone6'), C('violet3'), .5), fbm(x / 6.0, z / 6.0, 3, seed=113))
    alb[far] = np.where(steep[:, None], rock, turf)[far]

    # ---- walls: stone below, timber and plaster above; windows by a hashed grid
    def facade(mask, seed, lit_bias, y0=0.0, storey_y=2.75):
        if not mask.any():
            return
        uu, vv = u[mask], v[mask] - y0; pp = px_[mask]; nn = n[mask]
        tone, joint, _h = masonry(uu, vv, 0.62, 0.30, seed=seed, mortar=1.0, px_u=np.maximum(pp, 0.02), px_v=np.maximum(pp, 0.02))
        lm = sat((pp / 0.30 - 0.4) / 0.5)
        stone = mix(C('stone5'), mix(C('stone8'), C('night5'), .3), sat(tone - 0.5))
        stone = mix(stone, np.broadcast_to(mix(C('stone6'), C('night4'), .3), stone.shape), lm)
        cellu = 1.15
        pan = hash2(np.floor(uu / cellu), np.floor((vv - storey_y) / 1.25), seed + 3)
        plaster = mix(mix(C('stone7'), C('rust4'), .25), mix(C('bone2'), C('stone8'), .5), pan)
        stain = fbm(uu / 0.9, vv / 2.5, 4, seed=seed + 4)
        plaster = plaster * (0.72 + 0.4 * stain[:, None])
        fu = np.mod(uu / cellu, 1.0); fv = np.mod((vv - storey_y) / 1.25, 1.0)
        tw = np.maximum(0.11, 1.1 * pp / cellu)
        diag = (hash2(np.floor(uu / cellu), np.floor((vv - storey_y) / 1.25), seed + 5) > 0.6) & (np.abs(fu - fv) < tw * 1.2)
        timber = (fu < tw) | (fv < tw * 0.9) | diag
        plaster = np.where(timber[:, None], mix(C('rust1'), C('stone3'), .5), plaster)
        a = np.where((vv < storey_y)[:, None], stone, plaster)
        a = np.where((np.abs(vv - storey_y) < np.maximum(0.10, pp))[:, None], C('rust1') * 0.9, a)      # the bressummer
        wu = 2.3
        iu = np.floor(uu / wu); fuw = uu / wu - iu
        em = np.zeros_like(a)
        for (ya, yb, st) in ((1.05, 2.15, 0), (3.55, 4.85, 1), (5.9, 6.9, 2)):
            inw = (fuw > 0.30) & (fuw < 0.70) & (vv > ya) & (vv < yb) & (np.abs(nn[:, 1]) < 0.3)
            inw &= hash2(iu, st, seed + 6) > (0.25 if st < 2 else 0.6)
            lit = hash2(iu, st, seed + 7) < lit_bias
            bw = np.maximum(0.035, pp / wu)
            frame = inw & ((fuw < 0.30 + bw) | (fuw > 0.70 - bw) | (vv > yb - np.maximum(0.07, pp)) | (vv < ya + np.maximum(0.07, pp)))
            mull = inw & (pp < 0.06) & ((np.abs(np.mod((fuw - 0.30) / 0.40 * 3, 1.0) - 0.5) > 0.5 - 0.07) | (np.abs(np.mod((vv - ya) / (yb - ya) * 3, 1.0) - 0.5) > 0.5 - 0.06))
            a = np.where(inw[:, None], np.where(lit[:, None], C('gold5'), C('night2')), a)
            cen = sat(1 - 0.45 * np.hypot((fuw - 0.5) / 0.2, (vv - (ya + yb) / 2) / (0.5 * (yb - ya))))
            glow_ = inw & lit & ~frame & ~mull
            em = np.where(glow_[:, None], mix(C('gold3'), C('gold6'), cen), em)
            a = np.where((frame | mull)[:, None], C('rust1'), a)
        alb[mask] = a
        emis[mask] = np.maximum(emis[mask], em)

    nlw = mat_mask(g, 'nl_wall')
    facade(nlw, 400, 0.0, y0=NLY)
    alb[nlw & (p[:, 1] < NLY + 0.05)] = mix(C('stone5'), C('night4'), .3)        # plinth on the slope
    rw = mat_mask(g, 'row_wall')
    facade(rw & (p[:, 0] < 0), 420, 0.5)
    facade(rw & (p[:, 0] > 0), 430, 0.45)
    # the framing window of the near house, lit, with leaded panes
    mk = nlw & (ax == 0)
    du = p[:, 2] - 10.3; dv = p[:, 1] - (NLY + 4.9)
    inw = mk & (np.abs(du) < 0.95) & (np.abs(dv) < 0.85)
    frm = mk & (np.abs(du) < 1.09) & (np.abs(dv) < 0.99) & ~inw
    lead = inw & ((np.mod(du + 10, 0.32) < np.maximum(0.045, px_)) | (np.mod(dv + 10, 0.42) < np.maximum(0.045, px_)) | (np.abs(du) < 0.05))
    cen = sat(1.15 - np.hypot(du / 1.15, (dv + 0.25) / 1.0))
    alb[inw] = C('gold4'); emis[inw & ~lead] = (mix(C('gold3'), C('gold6'), cen) * 1.1)[inw & ~lead]
    alb[lead] = C('rust1'); alb[frm] = mix(C('rust2'), C('stone4'), .5)
    ind = mk & (np.abs(p[:, 2] - 11.2) < 0.55) & (p[:, 1] < NLY + 2.3) & (p[:, 1] > NLY)
    alb[ind] = np.where((np.mod(p[:, 2], 0.22) < np.maximum(0.03, px_))[:, None], C('stone2'), mix(C('rust2'), C('stone4'), .5))[ind]

    # ---- roofs: slate courses
    for name, seed in (('nl_roof', 500), ('row_roof', 520), ('town', 530)):
        mk = mat_mask(g, name)
        if name == 'town':
            wallpart = mk & (np.abs(n[:, 1]) < 0.3)
            pan = hash2(np.round(p[:, 0] / 9.5), np.round(p[:, 2] / 9.5), 531)
            alb[wallpart] = mix(mix(C('stone5'), C('violet2'), .3), mix(C('stone7'), C('rust3'), .3), pan)[wallpart]
            wu_ = np.where(ax == 0, p[:, 2], p[:, 0])
            hg = p[:, 1] - ground_h(np.round(p[:, 0] / 9.5) * 9.5, np.round((p[:, 2] - TOWN_Z0) / 9.5) * 9.5 + TOWN_Z0)
            lw = wallpart & (np.mod(wu_, 2.6) < 0.9) & (np.mod(hg, 2.7) > 1.1) & (np.mod(hg, 2.7) < 2.2) & \
                (hash2(np.floor(wu_ / 2.6), np.floor(hg / 2.7) + np.round(p[:, 2] / 9.5) * 7, 532) < 0.20)
            emis[lw] = C('gold5') * 0.95; alb[lw] = C('gold4')
            mk = mk & ~wallpart
        along = np.where(np.abs(n[:, 0]) > np.abs(n[:, 2]), p[:, 2], p[:, 0])
        down = p[:, 1] * 1.45
        row_ = np.floor(-down / 0.34); col_ = np.floor((along / 0.34 + np.mod(row_, 2) * 0.5))
        hh_ = hash2(col_, row_, seed)
        fv_ = -down / 0.34 - row_
        l2 = lod(0.34)
        sl = mix(mix(C('stone5'), C('night3'), .4), mix(C('stone8'), C('night5'), .4), hh_)
        sl = np.where(((fv_ > 1 - np.maximum(0.22, px_ / 0.34)) & (l2 < 0.8))[:, None], C('stone2'), sl)
        sl = mix(sl, np.broadcast_to(mix(C('stone6'), C('night4'), .4), sl.shape), l2 * 0.8)
        moss = fbm(along / 1.6, down / 1.2, 3, seed=seed + 1) > 0.63
        sl = np.where(moss[:, None], sl * np.array([0.8, 0.95, 0.75]), sl)
        alb[mk] = sl[mk]
    alb[mat_mask(g, 'sign')] = mix(C('rust2'), C('stone4'), .4)
    alb[mat_mask(g, 'gibbet')] = mix(C('rust2'), C('stone4'), .6)
    mk = mat_mask(g, 'wall_r')
    w1, w2, wid, _a, _b = voronoi(p[:, 2] / 0.42, p[:, 1] / 0.26, seed=540)
    wa = mix(mix(C('stone6'), C('violet3'), .3), mix(C('stone9'), C('night6'), .3), wid)
    wa = np.where(((w2 - w1) < np.maximum(0.12, 1.2 * px_ / 0.3))[:, None], C('stone2'), wa)
    alb[mk] = wa[mk]

    # ---- gate: big ashlar
    mk = mat_mask(g, 'gate')
    tone, joint, _h = masonry(u, v, 0.9, 0.45, seed=600, px_u=np.maximum(px_, 0.02), px_v=np.maximum(px_, 0.02))
    ga = mix(mix(C('stone5'), C('violet2'), .3), mix(C('stone8'), C('violet4'), .3), sat(tone - 0.5))
    ga = mix(ga, np.broadcast_to(mix(C('stone6'), C('violet3'), .3), ga.shape), lod(0.45) * 0.8)
    alb[mk] = ga[mk]

    # ---- cathedral: dark dressed stone, lead roofs, red glass (local coordinates)
    mk = mat_mask(g, 'cath')
    q = to_local(p)
    qn = np.stack([n @ LX, n[:, 1], n @ LZ], 1)
    is_roof = (qn[:, 1] > 0.25)
    ca = np.where(is_roof[:, None], mix(C('stone5'), C('night4'), .5), mix(C('stone7'), C('violet3'), .3))
    course = (np.mod(q[:, 1], 2.1) < np.maximum(0.25, px_ * 0.9)) & ~is_roof
    ca = np.where(course[:, None], ca * 0.8, ca)
    seam = is_roof & (np.mod(q[:, 0] + q[:, 2], 1.9) < np.maximum(0.25, px_ * 0.8))
    ca = np.where(seam[:, None], ca * 0.82, ca)
    alb[mk] = ca[mk]
    flank = mk & (np.abs(qn[:, 2]) > 0.7)                 # walls facing south / north
    bx, _i = rep(q[:, 0] - 10.4, 5.8, 0, 8)
    cler = flank & (np.abs(np.abs(q[:, 2]) - 5.0) < 0.6) & (arch_profile(bx, q[:, 1], 0.95, 13.6, 1.8) < 0) & (q[:, 1] > 9.6)
    aisl = flank & (np.abs(np.abs(q[:, 2]) - 10.0) < 0.6) & (arch_profile(bx, q[:, 1], 1.0, 5.6, 1.6) < 0) & (q[:, 1] > 1.8)
    tr_end = mk & (np.abs(np.abs(q[:, 2]) - 15.0) < 0.6) & (np.abs(qn[:, 2]) > 0.7)
    tr_win = tr_end & ((arch_profile(q[:, 0] - 38, q[:, 1], 1.5, 11.5, 2.6) < 0) & (q[:, 1] > 4.0) |
                       (arch_profile(np.abs(q[:, 0] - 38) - 3.2, q[:, 1], 0.6, 8.5, 1.4) < 0) & (q[:, 1] > 4.0))
    west = mk & (qn[:, 0] < -0.7)
    rose = west & (np.hypot(q[:, 2], q[:, 1] - 11.2) < 2.6) & (q[:, 0] < 1.0)
    ym = np.mod(q[:, 1] - 4.0, 8.6)
    w_lan = west & (np.abs(q[:, 2]) > 5.6) & (arch_profile(np.abs(q[:, 2]) - 8.6, ym, 0.5, 4.2, 1.2) < 0) & (ym > 0.9) & (q[:, 1] > 4)
    t_lan = flank & (np.abs(np.abs(q[:, 2]) - 12.8) < 0.7) & (q[:, 0] < 7) & (arch_profile(q[:, 0] - 2.5, ym, 0.5, 4.2, 1.2) < 0) & (ym > 0.9) & (q[:, 1] > 4)
    portal = west & (arch_profile(q[:, 2], q[:, 1], 1.7, 3.0, 2.4) < 0) & (q[:, 0] < 1.0)
    apse_w = mk & (q[:, 0] > 60.5) & (np.abs(qn[:, 1]) < 0.3) & (np.mod(np.arctan2(q[:, 2], q[:, 0] - 60) * 5.0, 1.0) < 0.38) & (q[:, 1] > 9.6) & (q[:, 1] < 15.2)
    glass = cler | aisl | tr_win | w_lan | t_lan | apse_w
    alb[glass] = C('blood3'); emis[glass] = C('blood4') * 0.9
    emis[cler | tr_win] = C('blood6') * 1.0
    alb[rose] = C('blood4'); emis[rose] = C('blood6') * 1.15
    alb[portal] = C('blood3'); emis[portal] = mix(C('blood6'), C('gold4'), .45) * 1.2

    # ---- light
    nb = n.copy()
    kb = 0.55 * (1 - lod(0.25))
    nb[is_road, 0] += (-bump_x * kb)[is_road]; nb[is_road, 2] += (-bump_z * kb)[is_road]
    nb = vnorm(nb)
    moon_c = np.array([1.30, 0.50, 0.42]) * 1.25
    L = hemi(n, (0.36, 0.28, 0.56), (0.13, 0.08, 0.14)) * (0.30 + 0.70 * g.ao[:, None])
    L += light_dir(p, nb, MOON_DIR, moon_c, wrap=0.08, scene=sc, maxt=80.0, k=9.0, steps=44)
    L += light_point(p, n, FIG_W + np.array([0.48, 1.25, 0.15]), (3.0, 1.7, 0.62), 1.5, wrap=0.4)
    for (pos, col, rad) in [((-4.4, NLY + 4.6, 10.3), (1.4, 0.8, 0.3), 1.6), ((0.0, 5.4, GATE_Z - 1.6), (1.3, 0.75, 0.3), 1.8),
                            ((-4.2, 1.8, 40.5), (1.2, 0.7, 0.28), 1.6), ((4.6, 1.9, 47.5), (1.2, 0.7, 0.28), 1.6),
                            ((-4.4, 1.8, 57.5), (1.2, 0.7, 0.28), 1.5), ((4.6, 1.9, 65.5), (1.2, 0.7, 0.28), 1.5)]:
        L += light_point(p, n, pos, col, rad, wrap=0.3)
    farm = smooth(86, 120, (p - cam.pos) @ cam.f)[:, None]
    L += light_dir(p, n, (-0.62, 0.42, -0.66), (0.30, 0.30, 0.56), wrap=0.1) * farm * np.where(mat_mask(g, 'cath'), 1.9, 1.0)[:, None]
    L[nlw] *= 0.5                                   # the framing house stays in shade
    L[mat_mask(g, 'gibbet')] *= 0.55
    col = alb * L
    vdir = vnorm(p - cam.pos)
    refl = vdir - 2 * (vdir * nb).sum(-1)[:, None] * nb
    sdot = np.clip((refl * MOON_DIR).sum(-1), 0, 1)
    sp = spec * (sdot ** 40) * 1.5 + spec * (sdot ** 8) * 0.16
    col += sp[:, None] * np.array([1.0, 0.36, 0.30]) * is_road[:, None]
    col += emis

    # ---- haze: by distance, thicker in the hollow below the crag; it converges on the sky colour
    depth = (p - cam.pos) @ cam.f
    fogc_px = fogcol.reshape(-1, 3)[g.idx]
    f_d = 1 - np.exp(-(depth / 700.0) ** 1.1)
    low = np.exp(-np.maximum(p[:, 1] - 2.0, 0) / 11.0)
    f_h = 0.42 * smooth(70, 170, depth) * low * (0.8 + 0.4 * (fbm(p[:, 0] / 40.0, p[:, 1] / 4.0, 3, seed=700) - .5))
    f = sat(f_d + f_h)
    col = col * (1 - f[:, None]) + fogc_px * f[:, None]

    img = to_image(g, col)
    cv.rgb = np.where(g.hit[..., None], img, cv.rgb)
    cv.emis *= (~g.hit)[..., None]
    cv.emis += to_image(g, emis * (1 - f[:, None]) * 0.55)
    cv.nodither = g.hit | mm | mA | mB
    cv.dmask[:] = 0
    cv.mask_cath = to_image(g, mat_mask(g, 'cath').astype(float)) > 0.5
    cv.mask_far = to_image(g, (mat_mask(g, 'ground') & (p[:, 2] > 120)).astype(float)) > 0.5
    return g, depth, f


g, depth, fogf = paint()
D = to_image(g, depth, fill=1e9)
for yy in range(HOR + 2, H):                      # grazing rays that slipped past the ground: take the row above
    miss = ~g.hit[yy]
    cv.rgb[yy, miss] = cv.rgb[yy - 1, miss]; D[yy, miss] = D[yy - 1, miss]

# =================================================================== 2-D passes over the render
# the moon rims what stands against it: the cathedral's and the crag's edges that face the disc
cm = cv.mask_cath
core = cm & (lum(cv.emis) < 0.04)
cv.rgb = np.where(core[..., None], cv.rgb * (1 - 0.52 * smooth(MOON[2] + 16, MOON[2] - 6, md))[..., None], cv.rgb)
r1 = rim(cm, 1, -1) | rim(cm, 0, -1)
near_m = np.exp(-md / 70.0)
cv.fill(r1 & (near_m > 0.18), np.broadcast_to(mix(C('violet4'), C('blood4'), .5), cv.rgb.shape))
cv.fill(r1 & (near_m > 0.42), np.broadcast_to(C('blood5'), cv.rgb.shape))
cv.fill(rim(cm, 1, 0) & (near_m > 0.5) & ~r1, np.broadcast_to(C('blood4'), cv.rgb.shape))
edge_on_moon = cm & (md < MOON[2] - 1) & (~shift(cm, 1, 0) | ~shift(cm, -1, 0) | ~shift(cm, 0, 1)) & core
cv.fill(edge_on_moon, np.broadcast_to(mix(C('violet1'), C('blood1'), .5), cv.rgb.shape))      # and a dark contour against the disc
# the cathedral's hill: a slope that comes down on both sides behind the roofs (2-D, over the far ground)
_hx = [120, 170, 220, 262, 300, 332, 352, 388, 430, 500, 522, 548, 578, 610, 640]
_hy = [262, 250, 236, 219, 199, 181, 170, 170, 170, 170, 172, 186, 206, 230, 250]
ht = np.interp(X, _hx, _hy)
off_church = sat((346 - X) / 14.0) + sat((X - 524) / 14.0)                    # beyond the walls the ridge is a line of trees
ht = ht + 3.0 * (fbm(X / 30.0, 0 * X, 3, seed=300) - .5) - off_church * 7.0 * sat((fbm(X / 7.0, 0 * X, 3, seed=301) - 0.38) * 3.0)
hillR = (Y > ht) & ((D > 88) | ~g.hit) & ~cm & (Y < HOR + 14)
old_crag = (D > 88) & (D < 1e8) & ~cm & (Y <= ht)                      # what the traced plateau showed above the slope: back to sky
cv.rgb = np.where(old_crag[..., None], sky_img, cv.rgb); cv.emis[old_crag] = 0; D = np.where(old_crag, 1e9, D)
dt_ = sat((Y - ht) / 62.0)
hcol = np.broadcast_to(mix(C('night2'), C('violet2'), .55), cv.rgb.shape).copy()
clump = fbm(X / 11.0, Y / 5.0, 3, seed=302)                                                 # orchards and yews on the slope, two tones
hcol = np.where((clump > 0.56)[..., None], mix(C('night2'), C('violet1'), .5), hcol)
hcol = np.where(((clump < 0.40) & (dt_ > 0.15))[..., None], mix(C('violet2'), C('violet3'), .45), hcol)
rock = (Y - ht < 6 + 5 * fbm(X / 9.0, 0 * X, 2, seed=303)) & (X > 340) & (X < 530)          # the rock the walls stand on
crackr = np.abs(np.mod(X + 2.5 * fbm(X / 5.0, Y / 9.0, 2, seed=304) * 3, 9.0) - 4.5) < 0.6
hcol = np.where(rock[..., None], np.where(crackr[..., None], mix(C('night2'), C('violet1'), .5), mix(C('night3'), C('violet3'), .5)), hcol)
cv.rgb = np.where(hillR[..., None], hcol, cv.rgb); cv.emis[hillR] = 0
D = np.where(hillR, 150.0, D)
ridge_px = hillR & ~shift(hillR, 0, 1) & ~shift(cm, 0, 1)
cv.rgb[ridge_px & (X > 500)] = mix(C('violet4'), C('blood4'), .45)                          # the moon along the hill's shoulder
cv.rgb[ridge_px & (X < 350)] = C('violet3')
HILL_W = []
for k, (y_off, n_) in enumerate(((16, 9), (30, 11), (44, 12))):                              # terraces of small houses climbing to the close
    for i in range(n_):
        hx_ = int(205 + (i + rng.uniform(0.1, 0.9)) * (430.0 / n_))
        hy_ = int(np.interp(hx_, _hx, _hy) + y_off + rng.integers(-2, 3))
        w_ = int(rng.integers(6, 11)); hh_ = int(rng.integers(4, 7))
        roof_ = poly_mask([(hx_ - 1, hy_ - hh_), (hx_ + w_ / 2, hy_ - hh_ - rng.integers(3, 6)), (hx_ + w_ + 1, hy_ - hh_)])
        body_ = (X >= hx_) & (X < hx_ + w_) & (Y >= hy_ - hh_) & (Y < hy_)
        ok_ = hillR & (roof_ | body_)
        tone_ = mix(mix(C('night2'), C('violet1'), .5), mix(C('violet2'), C('violet3'), .5), 0.25 + 0.2 * k)
        cv.rgb[ok_ & body_] = tone_; cv.rgb[ok_ & roof_] = tone_ * 0.82
        cv.rgb[ok_ & roof_ & ~shift(roof_, -1, 1)] = mix(C('violet4'), C('blood4'), .4) if hx_ > 380 else C('violet3')
        if rng.uniform() < 0.45 and hillR[min(H - 1, hy_ - 2), min(W - 1, hx_ + 2)]:
            HILL_W.append((hx_ + int(rng.integers(1, w_ - 2)), hy_ - int(rng.integers(2, hh_))))
road2d = line_mask([(322, 240), (296, 226), (340, 213), (312, 202), (350, 190), (346, 178)], 1) & hillR
cv.rgb[road2d] = mix(C('violet4'), C('flesh1'), .35)
for (wx_, wy_) in HILL_W:
    cv.emis[wy_, wx_] += C('gold5') * 0.7
# the fog band at the hill's foot: lighter than the ground, the street's roofs cut against it
bandc = mix(mix(C('violet5'), C('flesh2'), .5), mix(C('flesh3'), C('violet5'), .4), np.exp(-np.abs(X - MOON[0]) / 170.0))
band = np.exp(-((Y - (HOR - 10)) / 15.0) ** 2) * (0.80 + 0.5 * (fbm(X / 80.0, Y / 7.0, 4, seed=71) - .5))
band += 0.6 * smooth(0.50, 0.60, fbm(X / 60.0 + 3, Y / 6.0, 4, seed=72)) * np.exp(-((Y - (HOR - 30)) / 9.0) ** 2)
band = sat(band * 1.2) * smooth(88, 135, D) * 0.92
cv.over(band, bandc)
cv.nodither &= ~((band > 0.1) & (band < 0.75))
cv.dmask = np.maximum(cv.dmask, 0.7 * ((band > 0.1) & (band < 0.75)))
# chimney smoke, lit from behind
for (wx, wy, wz, sd) in [(-6.6, 12.6, 41.0, 1), (6.9, 11.2, 48.8, 2), (-6.7, 10.8, 58.7, 3), (7.3, 12.6, 57.6, 4)]:
    sx_, sy_, sz_ = cam.project((wx, wy, wz))
    k = sat((sy_ - Y) / 70.0)
    axis = sx_ + 26 * k ** 1.3 + 5 * np.sin(k * 9 + sd)
    wid = 1.5 + 9 * k
    dens = np.exp(-((X - axis) / wid) ** 2) * (Y < sy_) * (1 - k) ** 0.8 * smooth(0.36, 0.56, fbm(X / 7.0, Y / 9.0 + sd, 3, seed=80 + sd))
    cv.over(sat(dens * 1.5) * (D > sz_) * 0.8, mix(C('violet3'), C('blood4'), 0.35 + 0.4 * k[..., None]))

# the lit haze beyond the gate shows through its arch: the far light on the road's axis
gx_, gy_, _gz = cam.project((0.0, 0.0, GATE_Z))
arch2d = (D > GATE_Z + 1.2) & (np.abs(X - gx_) < 10) & (Y < gy_ + 1) & (Y > gy_ - 28)
cv.over(0.8 * arch2d, mix(C('flesh3'), C('violet5'), .45))
# grass along the brow of the rise and the banks: blades cut against what lies beyond
gmask = to_image(g, (mat_mask(g, 'ground') & (g.p[:, 2] < 34) & (np.abs(g.p[:, 0] - 0.35 * np.sin(g.p[:, 2] * 0.11)) > 2.75)).astype(float)) > 0.5
brow = gmask & ~shift(gmask, 0, 1)
by, bx = np.nonzero(brow)
gcol = mix(C('sick1'), C('stone2'), .5)
for k in rng.permutation(len(bx))[:int(len(bx) * 0.8)]:
    hgt = int(rng.integers(2, 8)); ln = rng.uniform(-0.6, 0.6)
    for j in range(hgt):
        xi = int(bx[k] + ln * j * j / hgt); yi = by[k] - j
        if 0 <= xi < W and 0 <= yi < H:
            cv.rgb[yi, xi] = gcol if j < hgt - 1 else mix(C('sick2'), C('blood3'), .35)
            cv.emis[yi, xi] = 0
# the lantern-bearer going down into the town: cloak and hood from behind, a lantern on his staff
FH = 1.78 / FIG_W[2] * cam.focal
fx0, fy0 = float(FIG[0]), float(FIG[1])
trav = Sprite()
CLOAK = mix(C('stone4'), C('night3'), .5)
m_, u_, v_, ax_, hw_ = column(fx0, fy0 - 0.80 * FH, fx0 - 1, fy0 - 0.02 * FH, 0.13 * FH, 0.20 * FH, curve=0.8, rag=0.04 * FH, seed=3)
drape(trav, m_, u_, v_, hw_, CLOAK, 0.0, 3, n=5, depth=0.02 * FH, bulge=0.4)
for fxo in (-0.06, 0.07):
    mf_, hf_ = ell(fx0 + fxo * FH, fy0 - 0.012 * FH, 0.045 * FH, 0.02 * FH)
    trav.add(mf_, hf_, C('stone2'), z0=-1)
mc_, hc_ = ell(fx0, fy0 - 0.77 * FH, 0.17 * FH, 0.07 * FH)
trav.add(mc_, hc_, CLOAK * 1.05, z0=8)
mh_, hh_ = ell(fx0 + 0.01 * FH, fy0 - 0.90 * FH, 0.085 * FH, 0.105 * FH)
trav.add(mh_, hh_, CLOAK * 0.95, z0=10)
pk = poly_mask([(fx0 - 0.05 * FH, fy0 - 0.97 * FH), (fx0 + 0.02 * FH, fy0 - 1.04 * FH), (fx0 + 0.07 * FH, fy0 - 0.95 * FH)])
trav.add(pk, pillow(pk, 2.0), CLOAK * 0.95, z0=10)
limb(trav, (fx0 + 0.12 * FH, fy0 - 0.72 * FH), (fx0 + 0.22 * FH, fy0 - 0.56 * FH), 0.05 * FH, 0.045 * FH, CLOAK, 9)
stf = line_mask([(fx0 + 0.26 * FH, fy0 - 0.02 * FH), (fx0 + 0.23 * FH, fy0 - 1.12 * FH)], 2)
trav.add(stf, np.where(stf, 1.0, 0), C('rust2'), z0=12)
hook = line_mask([(fx0 + 0.23 * FH, fy0 - 1.12 * FH), (fx0 + 0.31 * FH, fy0 - 1.10 * FH), (fx0 + 0.31 * FH, fy0 - 1.02 * FH)], 1)
trav.add(hook, None, C('stone2'), z0=12)
LNX, LNY = fx0 + 0.31 * FH, fy0 - 0.95 * FH
lb = (np.abs(X - LNX) < 0.045 * FH) & (np.abs(Y - LNY) < 0.065 * FH)
trav.add(lb, None, C('gold6'), z0=13, flat=True); trav.emis[lb] = C('gold6')
core_ = (np.abs(X - LNX) < 0.02 * FH) & (np.abs(Y - LNY - 0.01 * FH) < 0.035 * FH)
trav.add(core_, None, C('gold7'), z0=13.5, flat=True); trav.emis[core_] = C('gold7')
capm = (np.abs(X - LNX) < 0.06 * FH) & (np.abs(Y - (LNY - 0.075 * FH)) < 0.018 * FH)
trav.add(capm | ((np.abs(X - LNX) < 0.06 * FH) & (np.abs(Y - (LNY + 0.07 * FH)) < 0.012 * FH)), None, C('stone2'), z0=14, flat=True)
shm = np.hypot((X - fx0 + 0.18 * FH) / (0.42 * FH), (Y - fy0 - 1) / (0.05 * FH)) < 1
cv.rgb[shm] *= 0.55                                                     # his shadow, thrown away from the lantern
trav.draw(cv, (0.11, 0.09, 0.15), [dict(pos=(LNX, LNY, 14), radius=0.6 * FH, col=(2.4, 1.4, 0.55), wrap=0.2),
                                   dict(dir=(0.70, -0.45, -0.55), col=(1.0, 0.30, 0.26), wrap=0.0)], outline=C('stone1'), seed=9, bands=5)

vig = 1 - 0.20 * sat((np.hypot((X - 380) / 430.0, (Y - 150) / 300.0) - 0.78) * 2)
cv.mul(vig)


def post(idx):
    for (wx_, wy_) in HILL_W:
        put(idx, wx_, wy_, 'gold5')
    for (bx, by) in [(346, 58), (356, 50), (338, 70), (508, 44), (520, 52), (310, 96), (486, 30)]:
        put_rows(idx, bx, by, ['k.k', '.k.'] if (bx + by) % 3 else ['kkk', '.k.'], dict(k='stone1'))
    # the sexton's guild sign: a spade and a bell
    sx_, sy_, _z = cam.project((-4.25, NLY + 4.12, 13.0))
    put_rows(idx, int(sx_) - 12, int(sy_) - 13, [
        '....ss..........bb....',
        '....ss.........bbbb...',
        '....ss........bbbbbb..',
        '....ss........bBbbbb..',
        '....ss........bBbbbb..',
        '....ss.......bbBbbbbb.',
        '....ss.......bbbbbbbb.',
        '....ss......bbbbbbbbbb',
        '....ss..........bb....',
        '...ssss.........bb....',
        '..ssssss..............',
        '..sSssss..............',
        '..sSssss..............',
        '..sSssss..............',
        '..ssssss..............',
        '...ssss...............',
        '....ss................',
    ], dict(s='steel4', S='steel6', b='gold3', B='gold5'))
    # a crow on the gibbet arm
    ax_, ay_, _z = cam.project((GIB[0] - 0.6, 2.7 + 7.72, GIB[1]))
    put_rows(idx, int(ax_) - 3, int(ay_) - 6, ['..kk..', '.kkkk.', 'okkkk.', '.kkkkk', '.kkkkk', '..kkkk', '..k.kk'], dict(k='stone1', o='stone4'))
    # tracery of the west rose
    rx_, ry_, _z = cam.project(CO + np.array([0, 11.2, 0]) - LX * 0.2)
    rx_, ry_ = int(round(rx_)), int(round(ry_))
    for a_ in range(8):
        for r_ in (1, 2, 3):
            put(idx, int(round(rx_ + np.cos(a_ * np.pi / 4) * r_ * 0.8)), int(round(ry_ + np.sin(a_ * np.pi / 4) * r_ * 1.15)), 'blood3')
    put(idx, rx_, ry_, 'gold5')
    return idx


if __name__ == '__main__':
    finish(cv, __import__('os').environ.get('F1_OUT', '01-vista-gate-road'), post=post, glow_sig=(1.2, 4, 12), glow_w=(0.8, 0.45, 0.3), floor=C('night1') * 0.72)
