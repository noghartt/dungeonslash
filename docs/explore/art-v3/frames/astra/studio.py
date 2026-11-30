"""Small native-grid painting desk. All coordinates are final display pixels."""

from pathlib import Path
from PIL import Image, ImageDraw
import numpy as np, random, math, re
from math import sin, cos, pi, sqrt

D = Path(__file__).resolve().parent
W, H = 640, 360
Y, X = np.mgrid[:H, :W]
A = np.array
clip = np.clip
R = random.Random()
U = R.uniform
ri = R.randint
im = Image.new("RGB", (W, H))
pen = ImageDraw.Draw(im)
actor_matte = np.zeros((H, W), bool)


def rgb(c):
    return A(c if not isinstance(c, str) else tuple(bytes.fromhex(c.lstrip("#"))), float)


def color(c):
    return tuple(clip(c, 0, 255).astype("uint8")) if not isinstance(c, str) else "#" + c.lstrip("#")


def mix(a, b, t):
    return rgb(a) * (1 - t) + rgb(b) * t


def poly(ps, c):
    pen.polygon([(round(x), round(y)) for x, y in ps], fill=color(c))


def line(ps, c, w=1):
    pen.line([(round(x), round(y)) for x, y in ps], fill=color(c), width=max(1, round(w)))


def oval(x, y, rx, ry, c):
    pen.ellipse((round(x - rx), round(y - ry), round(x + rx), round(y + ry)), fill=color(c))


def reset(seed):
    R.seed(seed)
    actor_matte.fill(False)
    im.paste((20, 22, 29), (0, 0, W, H))


def hash2(x, y):
    v = np.sin(x * 127.1 + y * 311.7 + 13.1) * 43758.5453
    return v - np.floor(v)


def noise(x, y):
    i = np.floor(x)
    j = np.floor(y)
    u = x - i
    v = y - j
    u = u * u * (3 - 2 * u)
    v = v * v * (3 - 2 * v)
    return (hash2(i, j) * (1 - u) + hash2(i + 1, j) * u) * (1 - v) + (
        hash2(i, j + 1) * (1 - u) + hash2(i + 1, j + 1) * u
    ) * v


# Air alone uses this lattice. A 14%-wide transition occupies the edge of a
# band; the rest of the band is one value. Solids never share a screen texture.
BAYER = A([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])[Y % 4, X % 4] / 16


def bands(a, n, edge=False):
    return np.floor(a * n + 0.5 + ((BAYER - 0.5) * 0.14 if edge else 0)) / n


def cel(k, cuts=(0.63, 0.85, 1.08), values=(0.49, 0.72, 0.97, 1.26)):
    return A(values)[np.digitize(k, cuts)]


def lift(before, ink, rim, direction=1, box=None):
    """One-pixel contour and broken light on an actor only, never on scenery.
    Take the matte before / after painting; internal details stay native.
    direction=1 puts incident light on the right, -1 on the left.
    """
    art = np.asarray(im).copy()
    on = np.any(art != before, axis=2)
    if box:
        l, t, r, b = box
        on &= (X >= l) & (X < r) & (Y >= t) & (Y < b)
    near = np.roll(on, 1, 0) | np.roll(on, -1, 0) | np.roll(on, 1, 1) | np.roll(on, -1, 1)
    edge = on & ~np.roll(on, -direction, 1)
    light = edge & (~np.roll(on, 1, 0) | np.roll(edge, 1, 0) & np.roll(edge, 2, 0))
    art[near & ~on] = rgb(ink)
    art[light] = art[light] * 0.40 + rgb(rim) * 0.60
    im.paste(image(art))
    actor_matte[:] |= on | near
    return on | near


F = lambda a: a[..., None]


def image(a):
    return Image.fromarray(clip(a, 0, 255).astype("uint8"))


def overlay(c, a):
    a = bands(a, 24, True)
    im.paste(image(np.asarray(im) * (1 - F(a)) + rgb(c) * F(a)))


def glow(x, y, rx, ry, c, power=0.5):
    a = np.exp(-(((X - x) / rx) ** 2) - ((Y - y) / ry) ** 2) * power
    overlay(c, a)


def shade(ps, c, mode="rock", v=1, phase=None):
    """Bbox-local relief field. Clipped edges but continuous surface across each stone/fold."""
    x, y = np.transpose(ps)
    l, t, r, b = (
        max(0, int(min(x))),
        max(0, int(min(y))),
        min(W, math.ceil(max(x)) + 1),
        min(H, math.ceil(max(y)) + 1),
    )
    if l >= r or t >= b:
        return
    x0, x1 = min(x), max(x)
    y0, y1 = min(y), max(y)
    u = (X[t:b, l:r] - x0) / max(1, x1 - x0)
    z = (Y[t:b, l:r] - y0) / max(1, y1 - y0)
    phase = U(-1, 1) if phase is None else phase
    if mode == "rock":
        # Lip, bed and broken arris. No variation across the bed of the stone.
        k = np.select(
            [z < 0.08 + 0.035 * u, z > 0.90 - 0.055 * u, (u > 0.84 + 0.12 * z) & (z > 0.36 + phase * 0.15)],
            [1.14, 0.68, 0.81],
            default=0.96,
        )
    elif mode == "column":
        k = np.select([u < 0.12, u < 0.28, u < 0.53, u < 0.80], [0.75, 1.29, 1.04, 0.76], default=0.52)
    elif mode == "cloth":
        # The warp opens from the shoulder towards the hem. Each pinch has
        # a flat key plane, a narrow return and a much larger unlit trough.
        p = (u - 0.34) / (z * 0.81 + 0.59) + 0.14 * z + 0.10 * np.sin(z * 3 + phase)
        k = cel(
            np.cos(p * 15 + phase) * 0.35 + 0.8 + 0.09 * (1 - u), (0.58, 0.81, 1.08), (0.50, 0.72, 0.94, 1.19)
        )
    elif mode == "plate":
        p = u + 0.31 * z - 0.09 * np.sin(pi * z)
        k = np.select(
            [p < 0.19, p < 0.38, p < 0.46, p < 0.76, p < 1.05], [0.66, 1.15, 1.52, 0.98, 0.66], default=0.47
        )
    elif mode == "bark":
        k = cel(np.sin(22 * u + 2 * np.sin(z * 4)) * 0.22 + 0.85, (0.73, 0.88), (0.68, 0.82, 1.04))
    else:
        k = np.ones_like(u)
    a = F(k * v) * rgb(c)
    mask = Image.new("L", (r - l, b - t))
    ImageDraw.Draw(mask).polygon([(round(xx - l), round(yy - t)) for xx, yy in ps], fill=255)
    im.paste(image(a), (l, t), mask)


def limb(a, b, r1, r2, c, metal=False):
    """Tapered turning surface, elliptical caps and off-axis highlight."""
    x, y = a
    dx = b[0] - x
    dy = b[1] - y
    le = math.hypot(dx, dy) or 1
    nx = -dy / le
    ny = dx / le
    pad = max(r1, r2) + 2
    l = max(0, int(min(x, b[0]) - pad))
    t = max(0, int(min(y, b[1]) - pad))
    r = min(W, math.ceil(max(x, b[0]) + pad))
    bot = min(H, math.ceil(max(y, b[1]) + pad))
    if l >= r or t >= bot:
        return
    xx = X[t:bot, l:r] - x
    yy = Y[t:bot, l:r] - y
    p = (xx * dx + yy * dy) / le
    v = clip(p / le, 0, 1)
    rad = r1 + (r2 - r1) * v
    q = (xx * nx + yy * ny) / np.maximum(0.65, rad)
    d = q * q + ((p - le * v) / np.maximum(0.65, rad * 0.53)) ** 2
    turn = np.sqrt(np.maximum(0, 1 - d))
    k = (
        0.44
        + 0.53 * turn
        + 0.23 * q * (-nx * 0.8 - ny * 0.6)
        + (0.62 * np.maximum(0, 1 - abs(q + 0.47) * 3.4) ** 3 if metal else 0.12 * turn)
    )
    k = cel(k, (0.65, 0.86, 1.14), (0.49, 0.72, 0.97, 1.36))
    im.paste(image(rgb(c) * F(k)), (l, t), Image.fromarray((d <= 1).astype("uint8") * 255))


def orb(x, y, rx, ry, c, metal=False):
    if rx <= 0 or ry <= 0:
        return
    l = max(0, int(x - rx))
    r = min(W, math.ceil(x + rx) + 1)
    t = max(0, int(y - ry))
    b = min(H, math.ceil(y + ry) + 1)
    if l >= r or t >= b:
        return
    u = (X[t:b, l:r] - x) / rx
    v = (Y[t:b, l:r] - y) / ry
    rr = u * u + v * v
    z = np.sqrt(np.maximum(0, 1 - rr))
    dot = clip(-u * 0.48 - v * 0.6 + z * 0.62, 0, 1)
    k = cel(dot, (0.25, 0.64, 0.93), (0.51, 0.77, 1.04, 1.48 if metal else 1.18))
    im.paste(image(F(k) * rgb(c)), (l, t), Image.fromarray((rr <= 1).astype("uint8") * 255))


def cord(ps, c, dark="251e24", w=2):
    line(ps, dark, w + 2)
    line(ps, c, w)


def chain(a, b, slack, s, c="887b61"):
    x, y = a
    dx = b[0] - x
    dy = b[1] - y
    n = max(2, int(math.hypot(dx, dy) / max(2, s * 4)))
    last = a
    for i in range(1, n + 1):
        t = i / n
        pt = (x + t * dx, y + t * dy + slack * sin(t * pi))
        line([last, pt], "23222b", s * 2.4)
        line([last, ((pt[0] + last[0]) * 0.5, (pt[1] + last[1]) * 0.5)], c, s)
        last = pt


def flame(x, y, s=1):
    for w, h, dx, col in [(3, 10, 1, "aa4415"), (2, 8, -1, "f5a831"), (1.3, 5, 0, "fff0be")]:
        poly(
            [
                (x - w * s, y),
                (x - w * 0.8 * s, y - h * 0.45 * s),
                (x + dx * s, y - h * s),
                (x + w * s, y - h * 0.3 * s),
                (x + w * s, y),
            ],
            col,
        )


def candle(x, y, s=1):
    h = U(7, 19) * s
    limb((x, y), (x, y - h), 2.4 * s, 2 * s, "c0a27b")
    line([(x - s, y - h), (x - s, y - h * 0.5)], "dcc29a", s)
    flame(x, y - h, s * 0.7)


def brick(u, v, bw, bh):
    row = np.floor(v / bh)
    uu = u / bw + row * 0.5 + 0.1 * hash2(row, 0)
    col = np.floor(uu)
    vv = v / bh - row
    uu = uu - col
    j = hash2(row, col)
    x = uu * bw
    y = vv * bh
    # A mason's mark, not a surface of scalar noise: joint, light top bevel,
    # cleaved lower corner. Each flag presents a calm uninterrupted face.
    face = 0.89 + 0.047 * np.floor(j * 4)
    # Only the end of a course flakes. The broken positive and negative
    # clusters echo the joint without roughening the whole wall panel.
    sx = np.floor(x / 2)
    spall = (np.floor(hash2(sx, row + col * 2) * 3) + np.maximum(0, 0.35 - uu) * 5) * 0.63
    cut = (j > 0.44) & (uu > j * 0.36) & (uu < j * 0.54 + 0.2)
    depth = np.where(cut, spall, 0)
    crack = ((1 - uu) * bw + (1 - vv) * bh < (1.1 + j * bh * 0.25)) | ((y > bh - depth - 1.3) & cut)
    lip = (y < 1.55 + depth) & (uu < 0.20 + j * 0.64)
    joint = (x < 0.66) | (y < 0.63) | ((x + y) < 1.8)
    return np.select([joint, lip, crack], [face * 0.55, face * 1.18, face * 0.79], default=face)


def backdrop(vx, hy, cold, lit, wall=True):
    g = np.exp(-(((X - vx) / 165) ** 2) - ((Y - hy + 25) / 150) ** 2) * 0.94
    k = brick(X, Y, 52, 18) if wall else 1
    im.paste(image((rgb(cold) + F(bands(g, 16, True)) * (rgb(lit) - rgb(cold))) * F(k)))


def floor(vx, hy, cold, lit):
    y = np.maximum(1, Y - hy)
    z = 9800 / y
    u = (X - vx) * z / 270
    d = clip(y / (360 - hy), 0, 1)
    g = np.exp(-(((X - vx) / (50 + y * 0.9)) ** 2))
    k = brick(u, z, 29, 14)
    k = 1 + (k - 1) * clip(y / 27, 0.05, 1)
    # Sample the incident level at each flag's centre; the seam defines
    # the value boundary, not a circular screen-space paint bucket.
    row = np.floor(z / 14)
    zs = (row + 0.5) * 14
    offset = row * 0.5 + 0.1 * hash2(row, 0)
    us = (np.floor(u / 29 + offset) + 0.5 - offset) * 29
    yc = clip(9800 / zs, 0, H - hy)
    xc = us * 270 / zs
    gi = np.exp(-((xc / (55 + yc * 0.93)) ** 2)) * (1 - yc / (360 - hy) * 0.68)
    a = (rgb(cold) + F(gi) * (rgb(lit) - rgb(cold))) * F(k)
    im.paste(image(a[hy + 1 :]), (0, hy + 1))


def water(hy, c):
    a = np.asarray(im)
    yy = Y[hy:] - hy
    xx = X[hy:]
    band = np.floor(yy / (1.75 + yy * 0.016))
    wave = noise(xx / 41, band * 0.86) * 2 - 1
    shift = np.round(wave * (2 + yy * 0.094))
    ref = a[
        clip((hy - 1 - yy * 0.92 + shift * 0.24).astype(int), 0, H - 1),
        clip((xx + shift).astype(int), 0, W - 1),
    ]
    trough = (wave < -0.37) & (noise(xx / 21, band * 0.49) > 0.44)
    t = np.where(trough, 0.13, 0.74) * (1 - 0.29 * yy / max(1, H - hy))
    t = np.round(t * 14) / 14
    im.paste(image(F(t) * ref + F(1 - t) * rgb(c)), (0, hy))


def climate_palette(a):
    # Learn the transitional sky/patina ramps without letting the rarest colour
    # (a one-pixel wick) disappear in median cut. Work on occupied 5-bit bins.
    ar = np.asarray(a).reshape(-1, 3)
    key = (ar // 8).astype(int) @ A([1024, 32, 1])
    keys, count = np.unique(key, return_counts=True)
    pts = np.stack(
        [np.bincount(key, weights=ar[:, i], minlength=32768)[keys] / count for i in range(3)], axis=1
    )
    weight = count**0.68
    metric = A([0.98, 1.2, 1.0])
    cs = [pts[count.argmax()]]
    ds = np.full(len(pts), 1e10)
    for j in range(63):
        ds = np.minimum(ds, (((pts - cs[-1]) * metric) ** 2).sum(axis=1))
        cs.append(pts[(ds * weight**0.38).argmax()])
    cs = A(cs)
    for j in range(7):
        ids = ((((pts[:, None] - cs[None, :]) * metric) ** 2).sum(axis=2)).argmin(axis=1)
        for k in range(64):
            sel = ids == k
            if sel.any():
                cs[k] = np.average(pts[sel], axis=0, weights=weight[sel])
    pp = Image.new("P", (1, 1))
    cc = cs.round().astype("uint8").tolist()
    pp.putpalette(sum(cc + [cc[0]] * 192, []))
    return a.quantize(palette=pp, dither=Image.Dither.NONE)


def saves(name):
    hexes = re.findall(
        r"'\#([\da-f]{6})'", (D.parents[4] / "src/render/pixel/palette.ts").read_text().split("} as const")[0]
    )
    pal = Image.new("P", (1, 1))
    colors = [list(bytes.fromhex(h)) for h in hexes]
    pal.putpalette(sum(colors + [colors[0]] * (256 - len(colors)), []))
    # Split exposure by depth and source. Four scenes need close transitional hues (coral,
    # storm-blue or petrol); their final 64-swatch proposals are measured from these plates.
    i = int(name[:2])
    a = np.asarray(im).astype(float)
    edge = clip(((X - 320) / 360) ** 2 + ((Y - 170) / 325) ** 2, 0, 1)
    v = 1 - edge * 0.32
    if i == 1:
        v *= 1 - 0.18 * clip((Y - 230) / 120, 0, 1)
        a *= A([1.075, 0.94, 0.99])
        a += F(clip((215 - Y) / 130, 0, 1)) * A([5, -3, 1])
    if i in (2, 5):
        warm = clip((a[:, :, 0] - a[:, :, 1]) / 47, 0, 1)
        a *= A([0.74, 1.03, 1.07]) + F(warm) * A([0.49, -0.05, -0.12])
        v = (1 - 0.46 * edge) * (0.67 + 0.32 * np.exp(-(((X - 349) / 162) ** 2)))
        a += A([-4, 1, 3])
    if i == 3:
        v *= (
            0.73
            + 0.23 * np.exp(-(((X - 345) / 115) ** 2))
            + 0.29 * np.exp(-(((X - 112) / 115) ** 2) - ((Y - 275) / 85) ** 2)
        )
        a *= A([1.01, 0.95, 0.95])
    if i == 4:
        v *= 0.88 + 0.21 * np.exp(-(((X - 331) / 154) ** 2))
        a *= A([1.035, 0.91, 0.97])
        v = np.where((Y <= 16) | (Y >= 290), 1, v)
    if i == 6:
        v *= 0.74 + 0.34 * np.exp(-(((X - 343) / 125) ** 2) - ((Y - 255) / 100) ** 2)
        a += F(clip((Y - 175) / 95, 0, 1)) * A([5, -1, -5])
        a *= A([1.035, 0.97, 0.98])
    # Don't flatten the keyed actor ramps into the colour of the room. The
    # local edge light, penumbra and accent clusters are already authored.
    if i in (4, 5, 6):
        v = np.where(actor_matte, 0.99 if i != 5 else 0.95, v)
    if i == 6:
        b = np.asarray(im, dtype=float)
        hot = clip((b[:, :, 0] - b[:, :, 2] - 8) / 60, 0, 1)
        a += F((1 - hot) * (1 - actor_matte)) * A([-4, 0, 9])
    v = np.maximum(v, np.minimum(1, a.max(axis=2) / 246) * 0.93)
    a = image(a * F(v))
    q = (
        climate_palette(a) if i in (1, 2, 5, 6) else a.quantize(palette=pal, dither=Image.Dither.NONE)
    ).convert("RGB")
    q.save(D / (name + ".png"))
    q.resize((1280, 720), Image.Resampling.NEAREST).save(D / (name + "@2x.png"))
