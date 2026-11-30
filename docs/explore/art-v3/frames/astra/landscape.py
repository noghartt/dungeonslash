from studio import *
from headland import headland


def heavens(mx, my, r, cool=False):
    day = bands(clip(Y / 207, 0, 1), 9, True)
    d = np.hypot(X - mx, Y - my)
    halo = bands(np.exp(-d / (r * 1.7)), 9, True)
    maria = noise(X / 11 + Y / 18, Y / 9) * 0.64 + noise(X / 6, Y / 5) * 0.36
    lunar = np.select([maria < 0.33, maria < 0.52], [0.76, 0.87], default=1.02)
    # A horizontal atmosphere in perspective. Light the sunward edge, not a ring round every blob.
    sky = rgb("182539" if cool else "34273d") + F(day) * (
        rgb("8faaa8" if cool else "e68768") - rgb("182539" if cool else "34273d")
    )
    sky += F(halo) * rgb("374e56" if cool else "994432")
    sky = np.where(F(d < r), F(lunar) * rgb("e3e7cd" if cool else "ffac73"), sky)
    for i in range(3):
        v = Y / (1 + Y * 0.003)
        u = X / (1 + Y * 0.003)
        o = [39, 93, 5][i] + (8 if cool else 0)
        k = [1, 1.64, 2.3][i]
        uu = u / (62 * k)
        vv = v / (7.4 * k)
        wr = noise(uu * 1.9 + o, vv * 0.9) * 1.35
        ss = (
            noise(uu * 1.3 + wr + o, vv + wr) * 0.48
            + noise(uu * 3 + wr * 1.6, vv * 2.4 + o) * 0.26
            + noise(uu * 6 + wr, vv * 4.6 + o) * 0.135
            + noise(uu * 15 + o, vv * 10) * 0.085
            + noise(uu * 32, vv * 18) * 0.04
        )
        thr = 0.52 + 0.09 * i + 0.22 * np.exp(-((d / (r * 1.18)) ** 2))
        a = (ss > thr + 0.018) & ((ss > thr + 0.058) | (i == 0) | (Y < 83))
        rel = clip((ss - np.roll(ss, 3, axis=0)) * 0.95 + 0.4 - (ss - thr) * 2.4, 0, 1)
        base = rgb(["657981", "4b6171", "2e4056"][i] if cool else ["a56369", "744252", "3c344a"][i])
        col = base + F(np.select([rel < 0.17, rel < 0.36, rel < 0.55], [0, 0.18, 0.40], default=0.72)) * rgb(
            "657a83" if cool else "cf906f"
        )
        sky = np.where(F(a), col, sky)
    im.paste(image(sky))


def hills(base, amp, c, i):
    x = np.arange(W)
    shape = base + amp * (
        noise(x / 143, i) * 1.1 + noise(x / 44, i + 1) * 0.5 + noise(x / 10, i + 2) * 0.18 - 0.8
    )
    dep = Y - shape[None, :]
    seam = noise(X / 23 + Y / 26, Y / 47 + i) - 0.5
    fac = np.where(seam + np.maximum(0, np.gradient(shape)[None, :]) * 0.33 > 0.25, 1.08, 0.91)
    im.paste(image(rgb(c) * F(fac)), (0, 0), Image.fromarray((dep >= 0).astype("uint8") * 255))
    return shape


def pine(x, y, h, c):
    c = rgb(c)
    line([(x, y), (x - 1, y - h)], c * 0.7, max(1, h * 0.017))
    lean = U(-0.04, 0.04) * h
    for i in range(int(h * 0.9) + 8):
        z = U(0.12, 1)
        yy = y - h * z
        w = h * (1 - z) ** 0.62 * 0.15 * U(0.35, 1.3)
        side = R.choice([-1, 1])
        xx = x + lean * z**2
        end = xx + w * side
        ey = yy + h * 0.055 * U(0.2, 1.5)
        poly(
            [
                (xx, yy - h * 0.025),
                (xx + w * side * 0.72, ey),
                (end, ey - h * 0.035),
                (end + side * 0.8, ey),
                (xx, yy + h * 0.07),
            ],
            c * (1.08 if side < 0 and i % 4 == 1 else 0.83),
        )


def tree(x, y, h, ang, dark, leaf, depth=6):
    dark = rgb(dark)
    leaf = rgb(leaf)

    def grow(x, y, le, a, w, d):
        ex = x + cos(a) * le
        ey = y + sin(a) * le
        mx = (x + ex) * 0.5 + U(-0.09, 0.09) * le
        my = (y + ey) * 0.5
        limb((x, y), (mx, my), w, w * 0.79, dark)
        limb((mx, my), (ex, ey), w * 0.82, w * 0.58, dark)
        line([(x - w * 0.52, y), (mx - w * 0.5, my), (ex - w * 0.27, ey)], dark * 1.4, max(0.7, w * 0.12))
        if w > 2:
            for j in range(int(w * 2.3)):
                f = U(-0.76, 0.76)
                tt = U(0, 0.7)
                end = min(1, tt + U(0.09, 0.45))
                pt = lambda t: (
                    x + (ex - x) * t + w * f * (1 - t * 0.4) + sin(t * 8 + j) * w * 0.07,
                    y + (ey - y) * t,
                )
                line([pt(tt), pt((tt + end) / 2), pt(end)], dark * U(0.64, 1.22), max(1, w * 0.075))
        if d > 0:
            grow(ex, ey, le * U(0.63, 0.84), a + U(-0.37, 0.34), w * 0.65, d - 1)
            grow(
                mx + (ex - mx) * 0.65,
                my + (ey - my) * 0.65,
                le * U(0.57, 0.79),
                a + R.choice([-1, 1]) * U(0.46, 1.04),
                w * 0.54,
                d - 1,
            )
        if d <= 2:
            rr = max(2, le * 1.17)
            ax = ex + U(-0.3, 0.3) * rr
            ay = ey
            # Each spray has a spine and two ranks of toothed leaves. Adjacent
            # leaves join into a single unlit lobe; only sun-facing tips are cut out.
            inward = 1 if ex < 320 else -1
            shadow = mix(leaf, "1a1925", 0.57)
            body = leaf * 0.89
            light = mix(leaf, "c4b16b", 0.32)
            rim = mix(leaf, "f3bc86", 0.59)
            # Large interlocked shadow tiles, then two- or three-pixel leaf lips
            # at the perimeter. Interior stays merged in the near silhouette.
            for j in range(6):
                lx = ax + cos(j * 1.05) * rr * 0.29
                ly = ay + sin(j * 1.05) * rr * 0.21
                tw = rr * 0.39
                th = rr * 0.27
                poly(
                    [
                        (lx - tw, ly),
                        (lx - tw * 0.83, ly - th * 0.65),
                        (lx - tw * 0.31, ly - th * 0.65),
                        (lx - tw * 0.15, ly - th),
                        (lx + tw * 0.48, ly - th),
                        (lx + tw * 0.73, ly - th * 0.48),
                        (lx + tw, ly - th * 0.4),
                        (lx + tw * 0.81, ly + th * 0.44),
                        (lx + tw * 0.38, ly + th * 0.48),
                        (lx + tw * 0.2, ly + th),
                        (lx - tw * 0.54, ly + th * 0.7),
                    ],
                    shadow if j > 2 else body * 0.76,
                )
            for j in range(max(3, int(rr * 0.55))):
                az = U(-pi, pi)
                reach = rr * U(0.48, 1.1)
                sx = ax + cos(az) * reach * 0.28
                sy = ay + sin(az) * reach * 0.23
                dx = cos(az) * reach
                dy = sin(az) * reach * 0.59
                sgn = 1 if dx > 0 else -1
                line([(sx, sy), (sx + 0.65 * dx, sy + 0.47 * dy), (sx + dx, sy + dy)], shadow)
                for k in range(5):
                    t = 0.30 + k * 0.158
                    lx = sx + t * dx
                    ly = sy + t * dy
                    v = max(2.4, rr * (0.267 - 0.08 * t))
                    f = sgn * v
                    up = 1 if k % 2 else -1
                    # Steps (not ellipses) leave sky holes between branching shoots.
                    blade = [
                        (0, 0),
                        (0.28, -0.31),
                        (0.24, -0.59),
                        (0.56, -0.59),
                        (0.57, -0.82),
                        (0.81, -0.72),
                        (1.18, -0.89),
                        (1.05, -0.48),
                        (1.09, -0.30),
                        (0.86, -0.23),
                        (0.81, 0.02),
                        (0.60, -0.02),
                        (0.43, 0.15),
                    ]
                    poly([(lx + b * f, ly - c * up * v) for b, c in blade], body if sin(az) < 0.35 else shadow)
                    if sin(az) < 0.31 and sgn == inward and k % 2 == 0:
                        line(
                            [
                                (lx + f * 0.57, ly + up * v * 0.82),
                                (lx + f * 0.80, ly + up * v * 0.72),
                                (lx + f * 1.18, ly + up * v * 0.89),
                            ],
                            rim if k == 4 else light,
                            max(1, v * 0.21),
                        )

    grow(x, y, h * 0.32, ang, h * 0.046, depth)


def grass(x, y, w, h, c, n, toward=0):
    c = rgb(c)
    xx, yy = U(x - w, x + w), U(y - h, y + h)
    v = U(2, 7)
    lean = U(-2, 3) + toward
    poly(
        [
            (xx - v, yy),
            (xx - v * 0.6, yy - v * 0.36),
            (xx - v * 0.26, yy - v * 0.31),
            (xx - v * 0.56 + lean, yy - v * 0.92),
            (xx, yy - v * 0.37),
            (xx + v * 0.14 + lean, yy - 1.24 * v),
            (xx + v * 0.36, yy - v * 0.33),
            (xx + v + lean, yy - v * 0.72),
            (xx + v * 0.52, yy),
        ],
        c * 0.80,
    )
    if n > 1:
        line([(xx, yy - v * 0.32), (xx + lean, yy - v * 0.93)], c * 1.17)


def house(x, y, s, c, steeple=False):
    w = U(12, 21) * s
    h = U(14, 25) * s
    t = y - h
    d = w * 0.68
    c = rgb(c)
    peak = t - U(0.6, 1.3) * w
    shade([(x - w, y), (x - w, t), (x, peak), (x + w, t), (x + w, y)], c, "rock")
    shade([(x + w, t), (x + w + d, t - d * 0.4), (x + w + d, y - d * 0.4), (x + w, y)], c * 0.74)
    shade(
        [(x, peak), (x + d, peak - d * 0.38), (x + w + d + 2, t - d * 0.38), (x + w + 2, t + 1)],
        c * 1.13,
        "rock",
    )
    line([(x - w - 2, t + 1), (x, peak), (x + w + 2, t + 1)], c * 0.62, 1.4 * s)
    for xx in [-0.6, 0, 0.62]:
        line([(x + w * xx, t + 1), (x + w * xx, y)], c * 0.6, s)
        line(
            [(x + w * xx - 1, t + h * 0.22), (x + w * xx - 1, t + h * 0.48)],
            R.choice(["bd884e", "8b6050", "e1a765", "373b4b"]),
            max(1, 2 * s),
        )
    if s > 0.38:
        line([(x - w * 0.93, t + h * 0.5), (x + w * 0.83, t + h * 0.5)], c * 0.63, max(1, s * 1.4))
        line([(x - w * 0.8, t + h * 0.47), (x - w * 0.32, t + h * 0.84)], c * 0.62)
        line([(x + w * 0.61, t - w * 0.96), (x + w * 0.61, t - w * 1.31)], c * 0.65, max(1, s * 3))
        line([(x + w * 0.59, t - w * 1.32), (x + w * 0.75, t - w * 1.32)], c * 1.35)
        for j in range(5):
            px = x + w * 0.52 + j * w * 0.062
            py = peak + w * 0.35 + j * w * 0.074
            line([(px, py), (px + w * 0.26, py - w * 0.09)], c * 0.79)
    if steeple:
        top = peak - 19 * s
        poly(
            [
                (x - 3 * s, peak + 4 * s),
                (x - 3 * s, top),
                (x, top - 19 * s),
                (x + 4 * s, top),
                (x + 5 * s, peak + 4 * s),
            ],
            c * 0.75,
        )
        line([(x - 3 * s, top), (x, top - 18 * s)], c * 1.4, s)


def citadel(x, y, s):
    c = rgb("4d4856")
    shade(
        [
            (x - 53 * s, y),
            (x - 52 * s, y - 36 * s),
            (x - 22 * s, y - 48 * s),
            (x + 52 * s, y - 30 * s),
            (x + 55 * s, y),
        ],
        c,
    )
    for dx, hh, ww in [(-49, 48, 7), (-30, 62, 9), (28, 70, 10), (47, 48, 7), (1, 98, 13), (-12, 58, 7)]:
        xx = x + dx * s
        t = y - hh * s
        w = ww * s
        shade([(xx - w, y), (xx - w, t), (xx + w, t), (xx + w, y)], c * (1 + dx * 0.002), "column")
        poly(
            [
                (xx - w * 1.3, t),
                (xx - w * 0.6, t - 5 * s),
                (xx, t - w * 2.6),
                (xx + w * 0.6, t - 5 * s),
                (xx + w * 1.24, t),
            ],
            c * 0.72,
        )
        line([(xx, t - w * 3.25), (xx, t - w * 2)], c * 0.7)
        for z in [2, 9, 25, 32]:
            line([(xx - w, t + z * s), (xx + w, t + z * s)], c * 1.33, s)
        for k in [-0.52, 0, 0.52]:
            line([(xx + k * w, t + 13 * s), (xx + k * w, t + 22 * s)], c * 0.48, 2 * s)


def boulder(x, y, s, c):
    c = rgb(c)
    pts = [
        (x - s, y - s * 0.13),
        (x - s * 0.66, y - s * 0.65),
        (x - s * 0.1, y - s * 0.87),
        (x + s * 0.62, y - s * 0.59),
        (x + s, y - s * 0.14),
        (x + s * 0.62, y),
        (x - s * 0.16, y + s * 0.07),
    ]
    shade(pts, c * 0.72)
    shade(
        [pts[0], pts[1], pts[2], pts[3], (x + s * 0.23, y - s * 0.33), (x - s * 0.48, y - s * 0.22)], c * 1.18
    )
    line([pts[1], pts[2], (x + s * 0.35, y - s * 0.71)], c * 1.33, max(1, s * 0.06))
    for j in range(int(s)):
        xx = x + U(-0.56, 0.42) * s
        yy = y - U(0.32, 0.56) * s
        line([(xx, yy), (xx + U(1, s * 0.16), yy - 0.9)], c * U(0.8, 1.3))


def vista():
    reset(145)
    heavens(296, 79, 32)
    hills(156, 35, "787282", 2)
    hills(171, 45, "666170", 51)
    ridge = hills(190, 53, "545464", 77)
    # A tilted fault lifts the town's keep above the fields, its exposed strata follow the slope.
    hill = 174 - 30 * np.exp(-(((X - 411) / 88) ** 2)) + 8 * np.sin(X / 45) + 4 * (noise(X / 18, 2) - 0.5)
    k = np.where(noise(X / 48 + Y / 36, Y / 25) > 0.52, 1.04, 0.88)
    im.paste(image(rgb("695961") * F(k)), (0, 0), Image.fromarray((Y > hill).astype("uint8") * 255))
    headland()
    for i in range(210):
        x = U(0, 640)
        pine(x, ridge[min(639, int(x))] + U(-1, 11), U(4, 19), "505565")
    mist = np.exp(-(((Y - 193 - 8 * np.sin(X / 68)) / 14) ** 2)) * 0.47
    overlay("aa9090", mist)
    bank = hills(224, 43, "45474d", 9)
    for i, y in enumerate(sorted(U(196, 225) for j in range(43))):
        x = U(62, 597)
        s = 0.30 + (y - 196) * 0.012
        poly(
            [
                (x - 12 * s, y - 1),
                (x + 10 * s, y - 3 * s),
                (x + 19 * s, y + 3 * s),
                (x + 6 * s, y + 4 * s),
                (x - 9 * s, y + 2 * s),
            ],
            "534c55",
        )
        house(x, y, s, mix("82717b", "584e5b", (y - 196) / 29), i % 14 == 0)
    hills(261, 72, "353a38", 93)
    for i in range(29):
        x = U(-15, 655)
        pine(x, U(230, 273), U(16, 65), R.choice(["353c40", "3e4443", "38413e"]))
    # sunken wagon track: the wheel ruts are drawn around its winding centre line
    for yy in range(237, 360):
        z = (yy - 237) / 123
        mid = 333 - 97 * z + 21 * sin(z * 6)
        w = 3 + z**1.5 * 97
        line([(mid - w, yy), (mid + w, yy)], mix("847575", "544748", round(z * 6) / 6))
        for k in [-0.64, 0.56]:
            line([(mid + w * k, yy), (mid + w * (k + 0.10), yy)], mix("75666b", "413940", round(z * 6) / 6))
    for j in range(470):
        yy = U(239, 365)
        z = (yy - 237) / 123
        mid = 333 - 97 * z + 21 * sin(z * 6)
        w = 3 + z**1.5 * 97
        xx = mid + U(-0.95, 0.95) * w
        sz = (0.7 + z * 6) * U(0.3, 1.2)
        hh = max(1, sz * 0.44)
        c = R.choice(["746166", "685a60", "5e5056", "867277"])
        poly(
            [
                (xx - sz, yy),
                (xx - sz * 0.62, yy - hh),
                (xx + sz * 0.45, yy - hh),
                (xx + sz, yy - hh * 0.4),
                (xx + sz * 0.6, yy + hh * 0.3),
            ],
            c,
        )
        if j % 4 == 0:
            line([(xx - sz * 0.6, yy - hh), (xx + sz * 0.16, yy - hh)], "a18a81")
    for j in range(510):
        x = U(0, 640)
        y = U(244, 368)
        z = (y - 237) / 123
        m = 333 - 97 * z + 21 * sin(z * 6)
        if abs(x - m) < 6 + z**1.5 * 100:
            continue
        grass(x, y, 3, 2, R.choice(["66563f", "45483d", "5b5742"]), 3)
    for j in range(90):
        yy = U(250, 364)
        z = (yy - 237) / 123
        m = 333 - 97 * z + 21 * sin(z * 6)
        k = R.choice([-1, 1])
        xx = m + k * (z**1.5 * 100 + U(4, 125))
        s = U(1.2, 14) * z
        boulder(xx, yy, s, R.choice(["56534d", "514e50", "645950"]))
        grass(xx + s * 0.7, yy + 1, 3, 1, "625e47", 4)
    for x, y, h in [(33, 309, 198), (80, 277, 94), (566, 276, 122), (608, 318, 205)]:
        pine(x, y, h, "282d33")
    R.seed(314)
    tree(-20, 389, 365, -1.31, "3d3034", "404834")
    tree(656, 365, 309, -1.93, "382b34", "4a4732")
    # gibbet landmark above the hamlet
    limb((495, 254), (492, 183), 3.8, 3, "5e4840")
    limb((487, 181), (526, 180), 2.8, 2.1, "665049")
    line([(493, 199), (513, 181)], "4e3e3a", 4)
    chain((519, 181), (519, 201), 0, 0.7)
    oval(519, 204, 2, 3, "403c40")
    # a lone bearer, feet actually on the track
    limb((320, 265), (318, 275), 1.6, 1, "292a31")
    limb((323, 265), (325, 274), 1.5, 1, "302d31")
    shade([(316, 256), (320, 251), (324, 253), (328, 268), (316, 268)], "4b3841", "cloth")
    orb(320, 251, 3, 3.7, "44373a")
    line([(325, 256), (331, 260)], "42393b", 2)
    glow(332, 265, 13, 14, "d68b4c", 0.35)
    flame(332, 265, 0.53)
