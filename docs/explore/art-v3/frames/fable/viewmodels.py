"""viewmodels.py - the sexton's hands: a bell-lantern (left) and a sharpened grave spade or a sword (right).
Relief sprites (fig.py) built at their final pixel positions; the frame script lights them with its own lights."""
import numpy as np
from px import *
from fig import *

LEATHER_D = mix(C('rust1'), C('stone3'), .4)
LEATHER = mix(C('rust3'), C('stone4'), .35)
LEATHER_L = mix(C('rust4'), C('stone5'), .35)
WOOL = mix(C('night3'), C('night5'), .45)
BRASS = mix(C('gold3'), C('rust4'), .35)
IRON = mix(C('steel3'), C('stone4'), .4)


def sleeve_and_cuff(sp, a0, wrist, r0=34, r1=24, z0=0.0, seed=0, flip=1):
    """wool sleeve from the frame corner to the wrist, a leather cuff with a strap and rivets over its end"""
    ax, ay = a0; wx, wy = wrist
    dx, dy = wx - ax, wy - ay; ln = np.hypot(dx, dy); ux, uy = dx / ln, dy / ln
    m, h, t = cap(ax, ay, wx - ux * 12, wy - uy * 12, r0, r1)
    along = ((X - ax) * ux + (Y - ay) * uy)
    wr = 1.6 * np.sin(along / 5.5 + 2.0 * vnoise(X / 9.0, Y / 9.0, seed)) * (0.4 + 0.6 * vnoise(along / 14.0, 0 * X, seed + 1))
    weave = np.ones((H, W))
    sp.add(m, h + wr, WOOL * (0.8 + 0.4 * fbm(X / 6.0, Y / 6.0, 3, seed=seed + 2))[..., None] * weave[..., None], z0=z0)
    # cuff
    cx0, cy0 = wx - ux * 44, wy - uy * 44
    m2, h2, t2 = cap(cx0, cy0, wx - ux * 2, wy - uy * 2, r1 + 3.5, r1 - 2.5)
    gr = leather(seed + 3, 2.0, 2.0)
    sp.add(m2, h2 + 0.8 * gr, LEATHER * gr[..., None], z0=z0 + 2.5, spec=0.25, shin=10)
    al2 = ((X - cx0) * ux + (Y - cy0) * uy); ac2 = ((X - cx0) * -uy + (Y - cy0) * ux)
    strap = m2 & (np.abs(al2 - 9) < 4.0)
    sp.add(strap, h2 + 1.6, LEATHER_D * gr[..., None], z0=z0 + 2.6, spec=0.2)
    for k in (-0.62, -0.2, 0.25, 0.66):                           # rivets on the strap
        rx_ = cx0 + ux * 9 - uy * k * (r1 + 2); ry_ = cy0 + uy * 9 + ux * k * (r1 + 2)
        mr, hr = ell(rx_, ry_, 1.9, 1.9, 1.0)
        sp.add(mr & m2, hr + 2.0, BRASS * 1.25, z0=z0 + 4.4 + h2.max() * 0 + (h2 * mr).max(), spec=1.0, shin=24)
    stitch = m2 & (np.abs(ac2 * flip + (r1 - 7)) < 0.8) & (np.mod(al2, 5) < 3) & (al2 > 16)
    sp.tint(stitch, 0.55)
    edge = m2 & (np.abs(al2 - 41) < 1.6)
    sp.tint(edge, 0.6)
    return (ux, uy)


def fist(sp, cx, cy, ang, z0=6.0, seed=0, r=6.2, n=4, spread=10.2, flen=22, thumb=True, flip=1):
    """a gloved fist seen from the side: back pad, a stack of curled fingers across the grip, thumb over them.
    ang: direction of the gripped rod (radians, 0 = +x); fingers lie perpendicular to it."""
    rx, ry = np.cos(ang), np.sin(ang)              # along the rod
    fx, fy = -ry * flip, rx * flip                 # along the fingers (toward their tips)
    gr = leather(seed, 1.8, 1.8)
    # back of the hand
    pcx, pcy = cx - fx * 13, cy - fy * 13
    mp, hp = ell(pcx, pcy, 19, 23, 0.8, rot=ang + np.pi / 2)
    sp.add(mp, hp, LEATHER * gr[..., None], z0=z0, spec=0.2)
    for i in range(n):
        o = (i - (n - 1) / 2) * spread
        bx, by = cx + rx * o - fx * 9, cy + ry * o - fy * 9
        ex, ey = bx + fx * flen * (1 - 0.07 * abs(i - 1)), by + fy * flen * (1 - 0.07 * abs(i - 1))
        mf, hf, tf = cap(bx, by, ex, ey, r * (1.0 - 0.05 * i), r * 0.92 * (1.0 - 0.05 * i))
        tone = LEATHER_L if i % 2 == 0 else LEATHER
        sp.add(mf, hf * 1.15 + 0.5 * gr, tone * gr[..., None], z0=z0 + 5.0)
        sp.tint(mf & (np.abs(tf - 0.52) < 0.045), 0.62)             # the knuckle crease
        seam = mf & (np.abs(((X - bx) * rx + (Y - by) * ry)) < 0.7) & (np.mod((X - bx) * fx + (Y - by) * fy, 4) < 2) & (tf < 0.42)
        sp.tint(seam, 0.7)
    if thumb:
        o = -(n - 1) / 2 * spread - 5.5
        bx, by = cx + rx * o - fx * 14, cy + ry * o - fy * 14
        ex, ey = cx + rx * (o + 9) + fx * 9, cy + ry * (o + 9) + fy * 9
        mt, ht, tt = cap(bx, by, ex, ey, r * 1.12, r * 0.95)
        sp.add(mt, ht * 1.15 + 0.5 * gr, LEATHER_L * gr[..., None], z0=z0 + 7.5)
        sp.tint(mt & (np.abs(tt - 0.55) < 0.05), 0.65)


def bell_lantern(sp, cx, top, z0=10.0, scale=1.0):
    """a lantern under a brass bell: the sexton's one flame. returns (flame_x, flame_y)"""
    s = scale
    yy = (Y - top) / s; dx = (X - cx) / s

    def lathe(mask, hw, k=0.55):
        return np.where(mask, hw * np.sqrt(np.clip(1 - (dx / np.maximum(hw, 1e-6)) ** 2, 0, 1)) * k * s, 0)
    # the bail: two wires up to the grip
    for sgn in (-1, 1):
        mb, hb, _ = cap(cx + sgn * 21 * s, top + 9 * s, cx + sgn * 2 * s, top - 15 * s, 1.5 * s)
        sp.add(mb, hb, IRON * 0.9, z0=z0 - 1, spec=0.6, shin=16)
    # the bell (hood)
    hw = np.where(yy < 5, 5.0 + yy * 0.6, 8.0 + 24.0 * smooth(3, 23, yy) ** 0.85)
    hw = np.where(yy >= 23.5, 35.0, hw)
    hood = (np.abs(dx) < hw) & (yy >= 0) & (yy < 28)
    pat = 0.85 + 0.3 * fbm(X / 3.0, Y / 5.0, 3, seed=5)
    sp.add(hood, lathe(hood, hw), BRASS * pat[..., None], z0=z0 + 2, spec=0.9, shin=14)
    sp.tint(hood & ((np.abs(yy - 14.5) < 0.9) | (np.abs(yy - 18.5) < 0.9)), 0.55)        # engraved bands
    sp.tint(hood & (yy > 15.3) & (yy < 17.7) & (np.mod(dx + 40, 6) < 2.2), 0.6)            # tooth pattern between them
    sp.tint(hood & (yy >= 23.5) & (yy < 24.6), 0.6)
    knob, hk = ell(cx, top - 1.5 * s, 4.2 * s, 3.4 * s)
    sp.add(knob, hk, BRASS * 1.15, z0=z0 + 3, spec=1.0, shin=20)
    # the glass: flat emissive, banded by distance from the flame
    fx, fy = cx, top + 57 * s
    hwb = 29.5 - 3.5 * ((yy - 55) / 27.0) ** 2
    body = (np.abs(dx) < hwb) & (yy >= 28) & (yy < 82)
    dfl = np.hypot((X - fx) / s, (Y - fy) * 0.9 / s)
    gcol = np.where((dfl < 13)[..., None], C('gold6'), np.where((dfl < 21)[..., None], C('gold5'), np.where((dfl < 30)[..., None], C('gold4'), C('gold3'))))
    smoke = body & (yy < 40) & (fbm(X / 5.0, Y / 3.0, 3, seed=6) > 0.55)
    gcol = np.where(smoke[..., None], gcol * 0.72, gcol)
    sp.add(body, np.zeros((H, W)), gcol, z0=z0 + 1, flat=True, emis=gcol * 0.0)
    sp.emis[body] = gcol[body] * 0.75
    # candle and flame
    wax = (np.abs(dx) < 4.2) & (yy >= 66) & (yy < 80)
    sp.add(wax, np.zeros((H, W)), np.where((dx < -1)[..., None], C('bone6'), C('bone4')), z0=z0 + 1.2, flat=True)
    fl = np.hypot(dx / 4.6, (yy - 59) / 9.0) < 1
    fl &= (np.abs(dx) < 4.6 * sat((yy - 47) / 9.0))
    core = np.hypot(dx / 2.6, (yy - 61) / 5.5) < 1
    sp.add(fl, np.zeros((H, W)), C('gold7') * 0 + C('gold6'), z0=z0 + 1.3, flat=True); sp.emis[fl] = C('gold6')
    sp.add(core, np.zeros((H, W)), C('gold7'), z0=z0 + 1.4, flat=True); sp.emis[core] = C('gold7')
    # the cage: bars and hoops, dark against the light, the near ones catching a rim
    for th in (-74, -44, -15, 15, 44, 74):
        bxx = hwb * np.sin(np.radians(th))
        wbar = 1.6 * np.cos(np.radians(th)) + 0.55
        bar = body & (np.abs(dx - bxx) < wbar)
        sp.add(bar, np.where(bar, 1.2, 0), IRON * 0.55, z0=z0 + 4, spec=0.5, shin=10)
    sag = 2.6 * np.sqrt(np.clip(1 - (dx / np.maximum(hwb, 1e-6)) ** 2, 0, 1))
    for yc, th_ in ((29.5, 1.8), (54.0, 1.3), (80.0, 2.2)):
        hoop = (np.abs(dx) < hwb + 1.2) & (np.abs(yy - yc - sag + 1.2) < th_)
        sp.add(hoop, lathe(hoop, hwb + 1.2, 0.3) + 1.0, IRON * 0.7, z0=z0 + 4.5, spec=0.6, shin=12)
    # base dish and finial
    hwd = np.where(yy < 86, 32.5, 32.5 - (yy - 86) * 4.2)
    dish = (np.abs(dx) < hwd) & (yy >= 82) & (yy < 91)
    sp.add(dish, lathe(dish, hwd), BRASS * 0.9 * pat[..., None], z0=z0 + 3, spec=0.8, shin=14)
    fin, hf = ell(cx, top + 93.5 * s, 4.0 * s, 4.5 * s)
    sp.add(fin, hf, BRASS, z0=z0 + 3, spec=1.0, shin=18)
    return fx, fy


def spade(sp, socket, tip, grip_len=150, z0=4.0, seed=0, blade_w=24.0, head=None):
    """the sexton's spade, edge ground sharp: an ash haft, an iron socket with two rivets, a leaf blade with a rib."""
    sx, sy = socket; tx, ty = tip
    dx, dy = tx - sx, ty - sy; ln = np.hypot(dx, dy); ux, uy = dx / ln, dy / ln      # toward the tip
    vx, vy = -uy, ux
    al = (X - sx) * ux + (Y - sy) * uy; ac = (X - sx) * vx + (Y - sy) * vy
    # haft (toward the viewer it thickens)
    hx, hy = sx - ux * grip_len, sy - uy * grip_len
    mh, hh, th = cap(sx - ux * 2, sy - uy * 2, hx, hy, 5.0, 8.2)
    sp.add(mh, hh, mix(C('rust2'), C('rust4'), .45) * woodgrain(sx, sy, hx, hy, seed=seed, freq=0.7)[..., None], z0=z0, spec=0.15)
    sp.tint(mh & (fbm(al / 9.0, ac / 1.2, 3, seed=seed + 1) > 0.66), 0.7)
    # blade outline in blade space: t = al/ln (0 socket .. 1 tip)
    sp = head if head is not None else sp
    t = al / ln
    half = np.where(t < 0.06, 7.5,                                                 # socket neck
            np.where(t < 0.16, 7.5 + (blade_w - 7.5) * smooth(0.06, 0.16, t),      # shoulders (the treads)
            np.where(t < 0.62, blade_w * (1.0 + 0.05 * np.sin((t - 0.16) / 0.46 * np.pi)),
                     blade_w * (1 - smooth(0.62, 1.0, t)) ** 0.78)))
    persp = 1.0 - 0.34 * t                                                          # it points away: narrower at the tip
    half = half * persp
    nick = 2.2 * ((np.abs(t - 0.38) < 0.012) | (np.abs(t - 0.71) < 0.010)) * (ac < 0)          # two nicks in the working edge
    blade = (np.abs(ac) < half - nick) & (t > -0.02) & (t < 1.0)
    prof = np.clip(1 - np.abs(ac) / np.maximum(half, 1e-6), 0, 1)
    relief = 3.2 * prof ** 0.7 + 1.6 * np.exp(-(ac / 2.4) ** 2) * (t < 0.6)         # dished blade + central rib
    pit = fbm(X / 2.2, Y / 2.2, 3, seed=seed + 3)
    steel = mix(C('steel4'), C('steel6'), .4) * (0.92 + 0.16 * pit)[..., None]
    rust = (fbm(X / 6.0, Y / 9.0, 3, seed=seed + 4) > 0.62) & (prof > 0.15)
    steel = np.where(rust[..., None], mix(C('rust3'), C('steel3'), .45), steel)
    scratch = (np.abs(np.mod(ac * 0.8 + al * 0.35 + 3 * vnoise(al / 20.0, ac / 20.0, seed), 9.0) - 4.5) < 0.45) & (fbm(X / 12.0, Y / 12.0, 2, seed=seed + 8) > 0.5)
    steel = np.where((scratch & ~rust)[..., None], steel * 1.25, steel)
    steel = steel * np.where(ac > 1.2, 0.70, 1.0)[..., None]                          # the far plane of the dished blade
    sp.add(blade, relief, steel, z0=z0 + 1.5, spec=0.75, shin=10)
    bevel = blade & (half - np.abs(ac) < 2.6 * persp + 0.6) & (t > 0.17)
    sp.add(bevel, relief * 0 + 3.0 * prof, np.where((ac < 0)[..., None], C('steel7'), C('steel5')), z0=z0 + 1.6, spec=0.0)
    # tread lips on the shoulders, socket seam and rivets
    lip = blade & (t > 0.135) & (t < 0.175) & (np.abs(ac) > 8 * persp)
    sp.add(lip, relief + 1.6, mix(C('steel4'), C('steel5'), .5), z0=z0 + 1.7, spec=0.8, shin=12)
    sock = (np.abs(ac) < 7.2) & (t > -0.16) & (t < 0.07)
    sp.add(sock, 7.2 * np.sqrt(np.clip(1 - (ac / 7.2) ** 2, 0, 1)) * 0.7, mix(C('steel3'), C('steel4'), .5) * (0.85 + 0.3 * pit)[..., None], z0=z0 + 2.0, spec=0.7, shin=12)
    sp.tint(sock & (np.abs(t + 0.155) < 0.008), 0.55)
    for tt in (-0.10, -0.03):
        mr, hr = ell(sx + ux * tt * ln, sy + uy * tt * ln, 2.1, 2.1)
        sp.add(mr, hr + 5.6, mix(C('steel6'), C('steel5'), .5), z0=z0 + 2.2, spec=1.0, shin=24)
    # soil and old blood toward the tip
    soil = blade & (t > 0.72) & (fbm(X / 4.0, Y / 4.0, 3, seed=seed + 6) > 0.50) & ~bevel
    sp.tint(soil, np.array([0.62, 0.42, 0.36]) if False else 0.6)
    return (ux, uy)


def sword(sp, guard, tip, z0=4.0, seed=0, w0=9.0, w1=3.2, grip=46.0, head=None):
    """a sexton's sword: broad fullered blade, a brass cross with flared ends, a leather grip, a small bell for a pommel.
    guard/tip in pixels; it points away from the viewer, so it tapers hard. `head` = separate sprite for the steel."""
    gx, gy = guard; tx, ty = tip
    dx, dy = tx - gx, ty - gy; ln = np.hypot(dx, dy); ux, uy = dx / ln, dy / ln
    vx, vy = -uy, ux
    al = (X - gx) * ux + (Y - gy) * uy; ac = (X - gx) * vx + (Y - gy) * vy
    t = al / ln
    bs = head if head is not None else sp
    half = (w0 + (w1 - w0) * np.clip(t, 0, 1) ** 0.85) * np.where(t > 0.9, np.clip((1 - t) / 0.1, 0, 1) ** 0.7, 1.0)
    blade = (np.abs(ac) < half) & (t > 0.0) & (t < 1.0)
    prof = np.clip(1 - np.abs(ac) / np.maximum(half, 1e-6), 0, 1)
    relief = 2.6 * prof ** 0.8 - 1.5 * np.exp(-(ac / np.maximum(half * 0.22, 0.6)) ** 2) * (t < 0.72)      # diamond section, a fuller
    pit = fbm(X / 2.4, Y / 2.4, 3, seed=seed + 3)
    steel = mix(C('steel4'), C('steel6'), .45) * (0.93 + 0.14 * pit)[..., None]
    steel = steel * np.where(ac > 0.4, 0.66, 1.0)[..., None]
    stain = (fbm(al / 9.0, ac / 2.5, 3, seed=seed + 4) > 0.64) & (t > 0.3)
    steel = np.where(stain[..., None], mix(C('rust3'), C('steel3'), .5), steel)
    bs.add(blade, relief, steel, z0=z0 + 1.5, spec=0.8, shin=10)
    full = blade & (np.abs(ac) < np.maximum(half * 0.16, 0.7)) & (t < 0.72) & (t > 0.03)
    bs.add(full, None, mix(C('steel2'), C('steel3'), .5), top=True)
    bevel = blade & (half - np.abs(ac) < np.maximum(1.2, half * 0.2))
    bs.add(bevel, relief, np.where((ac < 0)[..., None], C('steel7'), C('steel5')), top=True)
    nick = blade & (ac < 0) & (half - np.abs(ac) < 2.2) & ((np.abs(t - 0.31) < 0.008) | (np.abs(t - 0.58) < 0.008))
    bs.add(nick, None, C('steel2'), top=True)
    # cross-guard
    gl = w0 * 3.4
    cross = (np.abs(ac) < gl) & (np.abs(al + 3.0) < 3.4 + 2.2 * smooth(gl * 0.7, gl, np.abs(ac)))
    pat = 0.88 + 0.24 * fbm(X / 2.5, Y / 2.5, 2, seed=seed + 5)
    sp.add(cross, pillow(cross, 3.0), BRASS * pat[..., None], z0=z0 + 5, spec=0.9, shin=14)
    sp.tint(cross & (np.abs(np.abs(ac) - gl * 0.72) < 0.8), 0.55)
    boss, hb = ell(gx - ux * 3, gy - uy * 3, 4.6, 4.6)
    sp.add(boss, hb, BRASS * 1.15, top=True, spec=1.0, shin=20)
    gem, hg = ell(gx - ux * 3, gy - uy * 3, 2.0, 2.0)
    sp.add(gem, hg, C('blood5'), top=True, spec=1.0, shin=30)
    # grip, bound in leather; the bell
    gex, gey = gx - ux * (grip + 6), gy - uy * (grip + 6)
    mg, hgp, tg = cap(gx - ux * 6, gy - uy * 6, gex, gey, w0 * 0.62, w0 * 0.72)
    wrap = 0.75 + 0.5 * (np.mod(tg * grip / 3.2 + ac * 0.25, 1.0) > 0.5)
    sp.add(mg, hgp, LEATHER_D * wrap[..., None], z0=z0 + 3)
    bcx, bcy = gex - ux * 5, gey - uy * 5
    mb, hb2 = ell(bcx, bcy, w0 * 0.9, w0 * 1.0, rot=np.arctan2(uy, ux))
    sp.add(mb, hb2, BRASS * pat[..., None], z0=z0 + 4, spec=1.0, shin=16)
    return (ux, uy)
