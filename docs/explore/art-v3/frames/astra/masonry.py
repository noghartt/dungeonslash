from studio import *
from stonecuts import tidepier, rafts, ledger, tapers


def column(x, base, top, w, c):
    c = rgb(c)
    h = base - top
    # turned stepped base/crochets, clustered colonnettes with stratified joints
    for dx, k in [(-0.64, 0.35), (0.65, 0.32), (0, 0.55)]:
        xx = x + dx * w
        ww = w * k
        shade(
            [(xx - ww, base), (xx - ww * 0.88, top), (xx + ww * 0.93, top), (xx + ww, base)],
            c * (1 - dx * 0.22),
            "column",
        )
    for i in range(max(1, int(h / max(11, w * 1.85)))):
        yy = top + i * max(11, w * 1.85)
        line([(x - w * 0.88, yy), (x - w * 0.48, yy + 1), (x + 0.14 * w, yy + 1), (x + w * 0.9, yy)], c * 0.64)
        if i % 3 != 1:
            line([(x - w * 0.48, yy + 2), (x + w * 0.07, yy + 2)], c * 1.16)
    for py, ww, hh in [
        (base, 1.5, 0.29),
        (base - 0.28 * w, 1.32, 0.22),
        (base - 0.52 * w, 1.14, 0.16),
        (base - 0.73 * w, 1.22, 0.16),
        (top + 0.85 * w, 1, 0.12),
        (top + 0.64 * w, 1.09, 0.27),
        (top + 0.4 * w, 1.23, 0.32),
        (top, 1.45, 0.27),
    ]:
        shade(
            [
                (x - w * ww, py - hh * w),
                (x - w * ww, py),
                (x, py + 0.13 * w),
                (x + ww * w, py),
                (x + ww * w, py - hh * w),
            ],
            c * 1.12,
            "column",
        )
        line(
            [(x - w * ww, py - hh * w), (x - 0.2 * w, py - hh * w + 0.08 * w), (x + w * 0.7, py - hh * w)],
            c * 1.6,
            max(1, w * 0.06),
        )
    for j in range(7):
        xx = x + w * (j - 3) * 0.33
        shade(
            [
                (xx - w * 0.18, top + 0.12 * w),
                (xx + w * 0.16, top + 0.21 * w),
                (xx, top + 0.55 * w),
                (xx - w * 0.17, top + 0.42 * w),
            ],
            c * U(0.9, 1.6),
            "plate",
        )


def arch(x1, y1, x2, y2, h, w, c, solid=False):
    c = rgb(c)
    n = max(12, min(64, int((abs(x2 - x1) + 2 * h) / 7)))
    n += n % 2

    def at(i, r):
        t = i / n
        a = t * pi
        return (
            x1 + (x2 - x1) * (0.5 - 0.5 * cos(a)) - cos(a) * r * (1 if x2 > x1 else -1),
            (1 - t) * y1 + t * y2 - (h + r) * sin(a) + 0.19 * h * sin(2 * a) ** 2,
        )

    if solid:
        pts = [(x1 - w, -1), (x2 + w, -1)] + [at(i, w * 0.62) for i in reversed(range(n + 1))]
        m = Image.new("L", (W, H))
        ImageDraw.Draw(m).polygon([(round(a), round(b)) for a, b in pts], fill=255)
        k = brick(X, Y, max(12, w * 3.7), max(6, w * 1.17)) * bands(
            0.76 + 0.10 * np.cos((X - x1) / max(1, x2 - x1) * pi), 16
        )
        im.paste(image(c * F(k)), (0, 0), m)
    for i in range(n):
        pts = [at(i, 0), at(i + 1, 0), at(i + 1, w), at(i, w)]
        co = c * R.choice([0.91, 0.98, 1.03]) * (0.89 + 0.22 * cos(i * pi / n))
        shade(pts, co, "rock")
        line([at(i, 0), at(i + 1, 0)], co * 1.65, max(1, w * 0.12))
        if i % 5 < 3:
            line([at(i, w * 0.70), at(i + 0.82, w * 0.70)], co * 1.22, max(1, w * 0.10))
        line([at(i, 0.19 * w), at(i, 0.94 * w)], co * 0.68)


def grille(x, y, w, h, c="323740"):
    for i in range(-4, 5):
        xx = x + i * w * 0.2
        top = y - h + abs(i) ** 1.6 * h * 0.016
        line([(xx, top), (xx, y)], c, max(1, w * 0.042))
        poly([(xx - w * 0.052, top + 3), (xx, top - h * 0.08), (xx + w * 0.052, top + 3)], c)
    for v in [0.27, 0.72]:
        line([(x - w, y - v * h), (x + w, y - v * h)], c, 2)


def rose(x, y, r):
    # Dusty ruby glass at the far end: broad panes stay near the wall's
    # value, instead of outlining every facet in hot gold.
    glow(x, y, r * 2.8, r * 2.8, "b94342", 0.48)
    for rr, c in [(1.16, "756569"), (1.11, "594b55"), (1.06, "867876"), (1, "694a52")]:
        orb(x, y, r * rr, r * rr, c, True)
    for ring, num, a, b in [(0, 10, 0.12, 0.49), (1, 20, 0.51, 0.92)]:
        for j in range(num):
            th = (j + ring * 0.5) * 2 * pi / num
            half = pi / num
            pt = lambda k, t: (x + r * k * cos(t), y + r * k * sin(t))
            p = [
                pt(a, th),
                pt((a + b) / 2, th - half * 0.91),
                pt(b, th - half * 0.48),
                pt(b, th + half * 0.48),
                pt((a + b) / 2, th + half * 0.91),
            ]
            pane = R.choice(["9e5c59", "843947", "9c7469", "8e4756"])
            poly(p, pane)
            if ring == 0:
                line([pt(a, th), pt((a + b) / 2, th + half * 0.91)], "6c4652")
            if U(-1, 1) > 0.45:
                line([pt(a + 0.05, th), pt(0.5 * (a + b), th - half * 0.6)], "ae8270")
    oval(x, y, r * 0.12, r * 0.12, "aa826e")


def curtain(x, y, w, h, c):
    p = [
        (x, y),
        (x + w, y),
        (x + w * 0.95, y + h * 0.83),
        (x + w * 0.71, y + h * 0.8),
        (x + w * 0.57, y + h),
        (x + w * 0.18, y + h * 0.84),
        (x + w * 0.07, y + h * 0.92),
    ]
    shade(p, c, "cloth")
    line(
        [(x + 3, y), (x + w * 0.12, y + h * 0.78), (x + w * 0.55, y + h * 0.91), (x + w * 0.9, y + h * 0.75)],
        "876343",
        max(1, w * 0.035),
    )
    cx = x + w * 0.5
    yy = y + h * 0.46
    line(
        [(cx, yy - h * 0.16), (cx + w * 0.2, yy), (cx, yy + h * 0.16), (cx - w * 0.2, yy), (cx, yy - h * 0.16)],
        "9d7550",
        max(1, w * 0.04),
    )
    line([(cx, yy - h * 0.11), (cx, yy + h * 0.1)], "a87c59", 1)


def fenestration(x, y, w, h, c):
    shade(
        [
            (x - w, y),
            (x - w, y - h * 0.73),
            (x - w * 0.66, y - h * 0.89),
            (x, y - h),
            (x + w * 0.62, y - h * 0.89),
            (x + w, y - h * 0.74),
            (x + w, y),
        ],
        c,
        "plate",
    )
    arch(x - w, y - h * 0.72, x + w, y - h * 0.72, h * 0.28, w * 0.19, "656369")
    line([(x, y - h * 0.96), (x, y)], "474653", max(1, w * 0.09))
    line([(x - w, y - h * 0.5), (x + w, y - h * 0.5)], "5b5459", max(1, w * 0.06))


def abbey():
    reset(216)
    vx = 391
    hy = 219
    backdrop(vx, 135, "152e37", "709f97")
    for xx in range(-16, 700, 91):
        fenestration(xx, 218, 22, 128, mix("3d666b", "9bc9bc", math.exp(-(((xx - 365) / 123) ** 2))))
        column(xx - 41, 223, 91, 6, "6c8580")
        arch(xx - 42, 92, xx + 41, 92, 55, 9, "738782")
    # A missing back wall. Across the break: washed out bell-tower and roofless arcade.
    pts = [
        (307, 218),
        (305, 113),
        (317, 106),
        (316, 74),
        (326, 71),
        (329, 58),
        (350, 52),
        (365, 32),
        (389, 42),
        (400, 66),
        (414, 65),
        (417, 104),
        (425, 107),
        (425, 218),
    ]
    shade(pts, "9dc4b7", "flat")
    for j in range(19):
        xx = U(308, 425)
        yy = U(135, 165)
        line([(xx, yy), (xx, 216)], "86a99e", U(2, 5))
    shade(
        [(314, 219), (315, 195), (336, 192), (347, 178), (368, 168), (389, 185), (411, 187), (417, 218)],
        "799e98",
        "flat",
    )
    for xx, yy, ww in [(351, 125, 8), (373, 113, 11), (393, 132, 7)]:
        shade(
            [
                (xx - ww, 212),
                (xx - ww, yy),
                (xx - ww * 0.4, yy - 3),
                (xx, yy - ww * 2.2),
                (xx + ww * 0.5, yy - 4),
                (xx + ww, yy),
                (xx + ww, 212),
            ],
            "7d9f99",
            "column",
        )
        line([(xx - 3, yy + 7), (xx - 3, yy + 18)], "698f8d", 2)
        line([(xx + 3, yy + 7), (xx + 3, yy + 18)], "698f8d", 2)
    # Mullioned belfry and a small ruined bridge tying the distant piers to their bank.
    for xx, yy, ww in [(351, 125, 8), (373, 113, 11), (393, 132, 7)]:
        for j in range(3):
            ax = xx + ww * (j - 1) * 0.44
            line([(ax, yy + 5), (ax, yy + 13)], "608f8f", 2)
        line([(xx - ww - 1, yy + 16), (xx + ww, yy + 16)], "a7c0ac", 2)
        line([(xx - ww, yy + 19), (xx + ww - 2, yy + 19)], "729c99")
    poly(
        [(307, 203), (322, 196), (342, 192), (360, 190), (395, 194), (417, 193), (419, 215), (309, 215)],
        "759993",
    )
    for j in range(7):
        x = 312 + j * 16
        py = 198 - 4 * sin(pi * j / 7)
        poly([(x, 212), (x, py + 3), (x + 2, py), (x + 6, py - 2), (x + 10, py + 2), (x + 10, 211)], "91b1a4")
    # Fog belongs behind the crossing. Flatten silhouettes within the breach
    # rather than glazing every subsequent pier the same mint.
    overlay("b8d4c1", np.exp(-(((X - 363) / 111) ** 2) - ((Y - 159) / 102) ** 2) * 0.44)
    # cut across the transept, not a centre-line mirror: windows behind a forest of piers
    for xx in [75, 189, 303, 417, 531, 645]:
        column(xx, 226, 123, 8, "526767")
        arch(xx, 123, xx + 114, 123, 80, 12, "627979")
        arch(xx + 3, 119, xx + 111, 119, 80, 3, "8c9a90")
    bays = [(-35, 266, 35, 27), (108, 248, 82, 16), (199, 239, 112, 11), (264, 232, 134, 8), (316, 227, 147, 6)]
    for row in [bays, [(675, 261, 41, 26), (555, 244, 77, 16), (475, 235, 107, 10), (425, 228, 133, 7)]]:
        for i in reversed(range(len(row))):
            x, base, top, w = row[i]
            c = mix("344343", "7a9690", i * 0.17)
            if i < len(row) - 1:
                ex, _, et, _ = row[i + 1]
                arch(x, top, ex, et, abs(x - ex) * 0.89, w * 0.92, c, i < 2 and x < ex)
            column(x, base, top, w, c)
    for px, pb, pt, pw in [bays[1], bays[2], (555, 244, 77, 16), (475, 235, 107, 10)]:
        tidepier(px, pt, pw, (pb - pt) * 0.81, False)
    # clerestory rays split by remnants of roof, drifting silt within (not across masonry in foreground)
    for j in range(9):
        u = U(350, 448)
        z = X - u + (Y + 10) * 0.71
        a = (
            np.exp(-((z / U(4, 15)) ** 2))
            * clip((Y + 60) / 100, 0, 1)
            * clip((247 - Y) / 160, 0, 1)
            * U(0.09, 0.2)
        )
        overlay("dddbb6", a)
    # Angular light patches and tide mark separate the deep bays from the passage.
    overlay("1b4044", clip((abs(X - 370) - 70) / 335, 0, 0.64) * 0.72)
    water(236, "0f252d")
    overlay("102b32", clip((Y - 236) / 150, 0, 0.8))
    column(22, 306, -35, 32, "29393d")
    column(593, 304, -54, 30, "304145")
    arch(18, -26, 590, -56, 195, 46, "354044")
    for xx, y in [(25, 307), (593, 305), (196, 242), (109, 250)]:
        for i in range(30):
            px = xx + U(-45, 45)
            py = y + U(0, 9)
            line([(px, py), (px + U(2, 16), py)], R.choice(["485e5e", "425558", "303f48"]))
    tidepier(22, -35, 32, 284, True)
    tidepier(593, -54, 30, 301, True)
    # Toppled bell: its lip breaks the near water. A relief inscription wraps the waist.
    shade(
        [
            (61, 286),
            (75, 275),
            (88, 254),
            (98, 247),
            (110, 247),
            (121, 255),
            (128, 274),
            (143, 286),
            (147, 291),
            (133, 295),
            (81, 295),
            (57, 291),
        ],
        "556155",
        "column",
    )
    orb(105, 247, 6, 3, "727966", True)
    for yy, ww in [(254, 13), (272, 21), (283, 31), (289, 43), (293, 40)]:
        ps = [(103 + u * ww, yy + (1 - u * u) * 3 - u * 1.4) for u in np.linspace(-1, 1, 15)]
        cord(ps, "8a8b71", "364643", 1.2)
    for j in range(15):
        xx = 83 + j * 2.8
        yy = 278 + sin(j * pi / 14) * 2
        line([(xx, yy + 2), (xx - 1, yy - 1), (xx + 1, yy - 2)], "95977e")
    for i in range(74):
        xx = R.choice([U(-8, 150), U(508, 650)])
        yy = U(287, 355)
        w = U(1, 7)
        line([(xx, yy), (xx + w, yy)], R.choice(["3e5650", "485e50", "596853"]))
        if R.random() < 0.12:
            line([(xx, yy), (xx + U(-4, 4), yy - U(4, 18))], "495b48")
    rafts()
    # hanging water plants drop from the upper entablature
    for i in range(83):
        xx = R.choice([U(-10, 133), U(516, 660), U(115, 535)])
        h = U(4, 77) * (1 if xx < 120 or xx > 520 else 0.5)
        yy = U(-14, 0)
        pts = []
        for j in range(0, int(h), 3):
            xx += U(-1.8, 1.5)
            pts.append((xx, yy + j))
            if j % 3 == 0 and R.random() < 0.54:
                poly(
                    [(xx, yy + j), (xx + U(-5, 5), yy + j + 1), (xx + U(-2, 2), yy + j + 6)],
                    R.choice(["364a44", "4b5c48", "283c3a"]),
                )
        if len(pts) > 1:
            line(pts, "354442")
    # tide skiff and punt pole below the glare
    x, y = 364, 251
    poly([(x - 26, y - 2), (x - 16, y + 4), (x + 21, y + 3), (x + 31, y - 4), (x + 6, y - 1)], "293536")
    line([(x - 23, y - 2), (x - 12, y), (x + 29, y - 4)], "898e75")
    shade(
        [(x - 3, y - 17), (x + 1, y - 20), (x + 5, y - 15), (x + 7, y - 2), (x - 6, y - 2)], "3e4947", "cloth"
    )
    orb(x, y - 20, 2.6, 3.4, "4c514b")
    line([(x + 11, y - 27), (x + 4, y + 5)], "434841")
    glow(x - 16, y - 6, 12, 11, "eab26c", 0.35)
    flame(x - 16, y - 5, 0.54)


def skull(x, y, s, c):
    c = rgb(c)
    orb(x, y - s * 0.25, s * 0.85, s * 0.92, c)
    shade(
        [
            (x - s * 0.73, y),
            (x + s * 0.72, y - s * 0.13),
            (x + s * 0.5, y + s * 0.78),
            (x + s * 0.35, y + s * 1.04),
            (x - s * 0.42, y + s * 0.96),
        ],
        c * 0.88,
        "plate",
    )
    for k in [-1, 1]:
        oval(x + k * s * 0.39, y + s * 0.1, s * 0.22, s * 0.22, c * 0.22)
        line([(x + k * s * 0.61, y - s * 0.14), (x + k * s * 0.24, y - s * 0.09)], c * 1.22, max(1, s * 0.1))
    poly([(x, y + s * 0.3), (x + s * 0.16, y + s * 0.54), (x - s * 0.12, y + s * 0.57)], c * 0.22)
    line([(x - s * 0.39, y + s * 0.72), (x + s * 0.39, y + s * 0.68)], c * 0.38, max(1, s * 0.1))
    for j in [-1, 0, 1]:
        line([(x + j * s * 0.23, y + s * 0.67), (x + j * s * 0.23, y + s * 0.87)], c * 0.55)


def ossuary():
    reset(777)
    vx, hy = 345, 183
    backdrop(vx, hy - 23, "27232a", "a19883")
    fenestration(vx, hy + 1, 27, 74, "b7c2b6")
    grille(vx, hy + 2, 26, 68)
    floor(vx, hy, "383641", "83959c")
    ledger(vx, hy)
    # Barrel vault: attach the courses to a receding surface instead of flat brick in each arch bbox.
    depth = np.maximum(0.015, (hy - Y) / 300)
    u = (X - vx) / depth
    depth = (hy - Y) / np.maximum(172, 172 + 128 * np.sqrt(clip(1 - (u / 300) ** 2, 0, 1)))
    u = (X - vx) / np.maximum(0.015, depth)
    v = 98 / np.maximum(0.015, depth)
    k = brick(u, v, 53, 22) * (0.87 + 0.13 * (u < 0))
    k = 1 + (k - 1) * clip(depth * 1.8, 0.09, 1)
    tone = clip(0.27 / np.maximum(depth, 0.025), 0, 1)
    a = (rgb("332f3b") + F(tone) * rgb("575864")) * F(k)
    im.paste(image(a), (0, 0), Image.fromarray(((depth > 0.11) & (abs(u) < 305)).astype("uint8") * 255))
    for side in [-1, 1]:
        prev = None
        for z in [0.11, 0.17, 0.26, 0.4, 0.62, 0.94, 1.45]:
            x = vx + side * 300 * z
            base = hy + 141 * z
            top = hy - 172 * z
            w = 18 * z + 1
            co = mix("363037", "938977", max(0, 0.75 - z * 0.52))
            if prev:
                px, pb, pt, pw = prev
                shade([(x, base), (px, pb), (px, pt), (x, top)], co * 0.68, "rock")
                for row in range(5):
                    pts = []
                    for j in range(6):
                        t = (j + 0.5) / 6
                        xx = x * (1 - t) + px * t
                        bb = base * (1 - t) + pb * t
                        tt = top * (1 - t) + pt * t
                        yy = bb + (tt - bb) * (0.13 + row * 0.16 + U(-0.009, 0.009))
                        ss = (bb - tt) * U(0.034, 0.045)
                        cc = co * (U(0.83, 1.19) + (max(0, 1 - abs(xx - 125) / 156) * 0.38))
                        if (row * 7 + j * 3 + int(z * 19)) % 11 in [0, 1, 2]:
                            # The missing urns open larger, quieter shadow pockets.
                            poly(
                                [
                                    (xx - ss, yy + ss),
                                    (xx - ss * 0.64, yy + ss * 0.6),
                                    (xx + ss * 0.63, yy + ss * 0.45),
                                    (xx + ss, yy + ss * 0.8),
                                ],
                                cc * 0.75,
                            )
                        else:
                            skull(xx, yy, ss, cc)
                        pts.append((xx, yy + ss * 1.45))
                    line(pts, co * 0.55, max(1, z * 3))
                    line([(a, b + 2 * z) for a, b in pts], co * 0.98, max(1, z * 2))
                    for pa, pd in zip(pts, pts[1:]):
                        xx, yy = pa
                        ee, ff = pd
                        line([(xx, yy + 3 * z), (ee - 2 * z, ff + 4 * z)], co * 1.17, max(1, 1.9 * z))
                        orb(xx, yy + 3 * z, 2.3 * z, 2 * z, co * 1.25)
            column(x, base, top, w, co * 0.9)
            prev = x, base, top, w
    for z in [0.11, 0.17, 0.26, 0.4, 0.62, 0.94, 1.45]:
        arch(
            vx - 300 * z,
            hy - 172 * z,
            vx + 300 * z,
            hy - 172 * z,
            z * 128,
            z * 19,
            mix("484049", "8c8278", max(0, 0.7 - z * 0.5)),
        )
    # Cool light from outdoors softens the last bays, but not the weapons or the nearest skulls.
    overlay("a3acac", 0.22 * np.exp(-(((X - vx) / 78) ** 2) - ((Y - hy + 20) / 74) ** 2))
    for xx, yy, zz in [(292, 195, 0.4), (397, 201, 0.53), (214, 224, 0.7), (520, 242, 0.85)]:
        glow(xx, yy - 10, 35 * zz, 30 * zz, "d99564", 0.3)
        candle(xx, yy, zz)
        candle(xx + 5 * zz, yy + 2, zz * 0.75)


def court():
    reset(814)
    vx = 365
    hy = 184
    backdrop(vx, 110, "2c2935", "81747a")
    floor(vx, hy, "34303c", "897772")
    rose(366, 81, 38)
    for xx in [300, 332, 398, 430]:
        fenestration(xx, 180, 9, 59, "b45b52")
    overlay("a08c94", np.exp(-(((X - 366) / 103) ** 2) - ((Y - 148) / 92) ** 2) * 0.22)
    for side in [-1, 1]:
        prev = None
        for z in [0.21, 0.34, 0.54, 0.84, 1.29]:
            x = vx + side * 272 * z
            bot = hy + 101 * z
            top = hy - 166 * z
            w = 14 * z + 1
            c = mix("48414a", "a49993", max(0, 0.73 - z * 0.48))
            if prev:
                px, pt, pb = prev
                arch(x, top, px, pt, 67 * z, 11 * z, c)
                curtain((x + px) * 0.5 - 10 * z, top - 39 * z, 23 * z, 103 * z, "931f31")
                fenestration((x + px) * 0.5, bot - 13 * z, abs(px - x) * 0.23, 80 * z, "352936")
            column(x, bot, top, w, c)
            prev = x, top, bot
    for z in [0.54, 0.84, 1.29]:
        arch(vx - 272 * z, hy - 166 * z, vx + 272 * z, hy - 166 * z, 119 * z, 12 * z, "554453", True)
    for xx, yy, ss in [(292, 201, 0.52), (432, 201, 0.55), (181, 235, 1.02), (538, 232, 0.91)]:
        glow(xx, yy - 35 * ss, 27 * ss, 29 * ss, "d69a64", 0.23)
        tapers(xx, yy, ss)
    for i in range(7):
        y = hy + 6 + i * i * 0.5
        line([(vx - 60 - i * i * 0.95, y), (vx + 54 + i * i * 0.85, y)], "544856", max(1, i * 0.45))
        line([(vx - 57 - i * i * 0.95, y - 1), (vx + 54 + i * i * 0.85, y - 1)], "9b8881", 1)
