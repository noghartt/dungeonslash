from studio import *
from masonry import skull


def lamp(x, y, s, red=False):
    """Faceted reliquary: pierced copper hood, glass reservoir, cold rim and hot wick."""

    def P(p):
        return [(x + i * s, y + j * s) for i, j in p]

    brass = "ac7d4c" if not red else "956759"
    dark = "423336"
    glass = "ea5433" if red else "ffbc58"
    for pts, col in [
        ([(-15, -8), (-12, 13), (-7, 20), (7, 20), (14, 11), (16, -8)], brass),
        ([(-12, -6), (-9, 10), (-5, 16), (6, 16), (12, 9), (13, -6)], glass),
    ]:
        shade(P(pts), col, "plate")
    glow(x, y + 2 * s, 8 * s, 11 * s, "ffc085" if red else "fff1aa", 0.8)
    flame(x + 1 * s, y + 10 * s, s * 0.8)
    for j in [-12, -5, 8, 14]:
        cord(P([(j, -7), (j * 0.8, 12), (j * 0.53, 17)]), brass, dark, s)
    for k in [0, 1]:
        poly(
            P(
                [
                    (-18, -8 - k * 2),
                    (-14, -12 - k * 2),
                    (-7, -17 - k * 3),
                    (-4, -21 - k * 2),
                    (5, -21 - k * 2),
                    (9, -16 - k * 3),
                    (15, -11 - k * 2),
                    (18, -8 - k * 2),
                ]
            ),
            dark if k == 0 else brass,
        )
    for j in [-10, -5, 0, 5, 10]:
        yy = -13 - (10 - abs(j)) * 0.42
        poly(P([(j - 1.8, yy + 0.6), (j, yy - 2.3), (j + 1.4, yy + 0.3), (j, yy + 2.1)]), dark)
        line(P([(j - 1, yy + 1), (j, yy + 2.1), (j + 1, yy + 0.8)]), "bf9567")
    for j in [-11, -6, 0, 6, 11]:
        line(P([(j * 0.3, -21), (j, -11), (j * 1.2, -10)]), "8e6950", s * 0.68)
    cord(P([(-17, -9), (-5, -8), (9, -8), (17, -10)]), "d3a877", dark, s)
    cord(P([(-10, 16), (-8, 20), (7, 20), (11, 16)]), brass, dark, s * 2)
    orb(x, y + 22 * s, 4 * s, 3 * s, brass, True)
    ps = [(x + cos(t) * 8 * s, y - 24 * s + sin(t) * 11 * s) for t in np.linspace(pi, 2 * pi, 23)]
    cord(ps, brass, dark, s * 1.1)


def glove(x, y, s, mirror=1):
    """Gripping hand in articulated stitched leather; curled distal joints sit across the palm."""

    def P(p):
        return [(x + i * s * mirror, y + j * s) for i, j in p]

    shade(
        P(
            [
                (-20, 7),
                (-24, -13),
                (-18, -25),
                (-8, -29),
                (6, -28),
                (17, -19),
                (19, -5),
                (14, 12),
                (6, 23),
                (-11, 23),
            ]
        ),
        "966449",
        "plate",
    )
    for i in range(4):
        yy = -22 + i * 8.1
        ll = 14 - abs(i - 1) * 2.7
        xx = 3 + i * 0.7
        aa, bb = P([(xx - ll, yy + 1), (xx + 8, yy + 4)])
        limb(aa, bb, s * 4.6, s * 4.2, mix("9e7152", "694537", i * 0.16))
        orb(*bb, 4.7 * s, 4.2 * s, "9a6747")
        line(P([(xx - ll + 4, yy - 1), (xx + 2, yy + 0.5)]), "be8b63", s)
    for i in range(4):
        yy = -21 + i * 8.1
        for j in [0, 1, 2]:
            line(P([(-4 + j * 1.65, yy + 1), (-5 + j * 1.65, yy + 3.5)]), "644737", s * 0.65)
    for i in range(3):
        line(P([(-19 + i * 3, -11), (-16 + i * 3, 0), (-9 + i * 3, 9)]), "654534", s)
    a, b = P([(-20, -13), (-10, -23)])
    limb(a, b, 7 * s, 6 * s, "a87858")
    a, b = P([(-10, -23), (2, -16)])
    limb(a, b, 6 * s, 4.8 * s, "bd8861")
    line(P([(-12, -27), (-8, -26), (-3, -22)]), "d3a178", s)


def bracer(a, b, ra, rb):
    limb(a, b, ra, rb, "545761", True)
    x, y = a
    dx = b[0] - x
    dy = b[1] - y
    n = math.hypot(dx, dy)
    nx = -dy / n
    ny = dx / n

    # A split vambrace over boiled leather; overlapping pointed lames cover the wrist.
    def pt(t, q):
        r = ra + (rb - ra) * t
        return (x + t * dx + q * nx * r, y + t * dy + q * ny * r)

    shade([pt(0, -1), pt(0.13, -0.75), pt(0.84, -0.7), pt(1, -0.36), pt(0.93, -1)], "664937", "bark")
    for t0 in [0.04, 0.36, 0.65]:
        p = [
            pt(t0, -0.67),
            pt(t0 + 0.07, -0.1),
            pt(t0 - 0.015, 0.72),
            pt(t0 + 0.22, 0.86),
            pt(t0 + 0.31, 0.15),
            pt(t0 + 0.23, -0.73),
        ]
        shade(p, "67707d", "plate")
        cord(p[-3:], "b1a18a", "423e40", max(1, ra * 0.065))
        for j in range(int(ra * 0.42)):
            t = U(t0 + 0.02, t0 + 0.19)
            q = U(-0.54, 0.65)
            line([pt(t, q), pt(t + U(0.01, 0.08), q + 0.07)], R.choice(["51545d", "9a9390", "69707a"]))
    for t in [0.07, 0.9, 0.96]:
        r = ra + (rb - ra) * t
        xx = x + dx * t
        yy = y + dy * t
        ps = [
            (xx + nx * r * q + dx / n * (1 - q * q) * 3, yy + ny * r * q + dy / n * (1 - q * q) * 3)
            for q in np.linspace(-1, 1, 12)
        ]
        cord(ps, "a88a62" if t < 0.12 or t > 0.9 else "77757a", "353138", 2)
        orb(xx + nx * r * 0.61, yy + ny * r * 0.61, 2, 2, "c3a17b", True)


def sword(x, y, tip, s=1):
    dx, dy = tip[0] - x, tip[1] - y
    le = math.hypot(dx, dy)
    dx /= le
    dy /= le
    nx = -dy
    ny = dx

    def P(u, v):
        return (x + u * s * nx + v * dx, y + u * s * ny + v * dy)

    def sh(ps, c):
        shade([P(u, v) for u, v in ps], c, "plate")

    sh([(-9, 0), (-8, le * 0.26), (-4, le * 0.78), (0, le), (8, le * 0.24), (10, 0)], "96999b")
    sh([(-1, 1), (0, le), (-4, le * 0.78), (-8, le * 0.26), (-9, 1)], "cbd4cb")
    line([P(2, 2), P(2, le * 0.45), P(0, le * 0.91)], "595f68", s * 1.3)
    # A short backlit glint doesn't run the whole length of the blade.
    line([P(-3, le * 0.73), P(-1.6, le * 0.84)], "eff3dc", s * 1.1)
    for j in range(10):
        v = U(0, le * 0.77)
        u = U(-6, 5) * (1 - v / le)
        line([P(u, v), P(u + 0.7, v + U(1, 5))], R.choice(["707986", "b1b5ba", "989ba0"]))
    for k in [-1, 1]:
        sh(
            [
                (0, 2 * s),
                (9 * k, 6 * s),
                (24 * k, 6 * s),
                (34 * k, 11 * s),
                (32 * k, 4 * s),
                (24 * k, 0),
                (11 * k, -2 * s),
                (0, -6 * s),
            ],
            "b2996b",
        )
        orb(*P(33 * k, 8 * s), 3 * s, 2.8 * s, "c4a676", True)
    limb(P(0, -4 * s), P(0, -60 * s), 6 * s, 5 * s, "7c5135")
    for j in range(7, 59, 5):
        line([P(-5, -j * s), P(4, (-j + 3) * s)], "a98254", s)
    orb(*P(0, -64 * s), 8 * s, 9 * s, "9f8a6e", True)
    orb(*P(0, 0), 7 * s, 6 * s, "a68255", True)


def hands(battle=False):
    if battle:
        sword(487, 228, (400, 103), 0.82)
        bracer((558, 298), (515, 262), 22, 15)
        glove(506, 253, 0.73)
        return
    # fist pinches lantern bail, tilted wrist enters from the lower left
    glow(116, 270, 94, 99, "d89353", 0.36)
    bracer((-18, 361), (69, 256), 26, 18)
    lamp(115, 284, 1.63)
    glove(81, 240, 1, -1)
    limb((91, 223), (106, 224), 5.4, 4.4, "af7a52")
    limb((106, 224), (109, 233), 4.4, 3.5, "bf8c61")
    sword(510, 277, (438, 67), 1.14)
    bracer((604, 376), (547, 322), 29, 20)
    glove(531, 307, 0.99)


def revenant(x, y, s, pose):
    """Three individually blocked gestures: a socket-bearer running, cantor, bent axe porter."""

    def P(xy):
        return (x + xy[0] * s, y + xy[1] * s)

    def S(ps, c, mode="cloth"):
        shade([P(p) for p in ps], c, mode)

    def L(a, b, r, q, c, m=False):
        limb(P(a), P(b), r * s, q * s, c, m)

    def O(a, r, q, c, m=False):
        orb(*P(a), r * s, q * s, c, m)

    bone = "c4b69a"
    metal = "8d8a88"
    robe = ["9a2434", "7c2a55", "484155"][pose]
    helm = "9c8666"
    hip = [(-2, -45), (0, -48), (3, -37)][pose]
    neck = [(-6, -86), (2, -91), (-12, -72)][pose]
    head = (neck[0], neck[1] - 7)
    legs = [
        [((-6, -45), (-16, -25), (-10, -2)), ((5, -44), (18, -25), (23, -4))],
        [((-5, -46), (-8, -24), (-12, -2)), ((5, -47), (12, -26), (16, -3))],
        [((-5, -37), (-23, -23), (-27, -2)), ((8, -37), (24, -23), (20, -3))],
    ][pose]
    if pose == 0:
        S(
            [
                (-16, -82),
                (-5, -87),
                (8, -79),
                (9, -65),
                (18, -53),
                (26, -44),
                (20, -46),
                (24, -37),
                (16, -40),
                (14, -34),
                (1, -46),
                (-14, -58),
                (-18, -68),
            ],
            "922333",
        )
    for a, b, c in legs:
        L(a, b, 4.6, 3.1, "7e7975")
        O(b, 4, 4, helm, True)
        L(b, c, 3.3, 2.1, bone, True)
        S(
            [
                (c[0] - 2, c[1] - 3),
                (c[0] + 3, c[1] - 2),
                (c[0] + 5, c[1] + 3),
                (c[0] - 9, c[1] + 3),
                (c[0] - 8, c[1]),
            ],
            "69605c",
            "plate",
        )
    hx, hy = hip
    nx, ny = neck
    S(
        [
            (nx - 10, ny + 3),
            (nx + 11, ny + 2),
            (hx + 9, hy),
            (hx + 19, hy + 18),
            (hx + 12, hy + 25),
            (hx + 3, hy + 13),
            (hx - 5, hy + 29),
            (hx - 19, hy + 23),
            (hx - 12, hy + 2),
        ],
        robe,
    )
    S([(nx - 9, ny + 3), (nx + 8, ny + 3), (hx + 7, hy - 7), (hx - 6, hy - 3)], "777472", "plate")
    for j in range(5):
        t = j / 6
        xx = nx + (hx - nx) * t
        yy = ny + 9 + j * 4.1
        for k in [-1, 1]:
            cord(
                [P((xx + k, yy + 2)), P((xx + k * 7, yy)), P((xx + k * 9, yy - 2))],
                bone,
                "473d3d",
                max(1, s * 1.6),
            )
    cord([P((hx - 11, hy)), P((hx, hy + 2)), P((hx + 10, hy - 1))], "b1976b", "433737", s * 2.5)
    O((hx + 2, hy + 1), 3, 2.7, "b4a276", True)
    arms = [
        [((-16, -79), (-27, -64), (-20, -50)), ((6, -80), (23, -71), (30, -84))],
        [((-9, -84), (-26, -90), (-30, -108)), ((12, -84), (25, -88), (27, -103))],
        [((-21, -65), (-27, -46), (-8, -49)), ((0, -66), (15, -50), (3, -44))],
    ][pose]
    if pose == 0:
        L((23, -60), (37, -111), 1.8, 1.2, "867459")
        S([(33, -108), (37, -126), (39, -106), (36, -100)], "b5ada0", "plate")
    if pose == 2:
        L((-20, -36), (44, -77), 2.6, 1.8, "937052")
        S([(35, -76), (51, -86), (58, -77), (57, -66), (53, -60), (43, -67), (41, -72)], "afaca1", "plate")
    # Weathered greaves with strapped knee cups. Break the pipe silhouette at the outer ankle.
    if pose == 0:
        for _, (kx, ky), (fx, fy) in legs:
            S(
                [
                    (kx - 4, ky - 1),
                    (kx + 3, ky - 3),
                    (kx + 5, ky + 1),
                    (fx + 2, fy - 2),
                    (fx - 1, fy + 1),
                    (fx - 3, fy - 3),
                ],
                "90877b",
                "plate",
            )
            cord([P((kx - 3, ky + 2)), P((kx, ky + 3)), P((kx + 4, ky + 1))], "b2a083", "493f3f", s)
            L((fx - 1, fy + 1), (fx - 6, fy + 3), 2.4, 2.5, "82796d", True)
            for j in range(3):
                L((fx - 5 + j * 1.5, fy + 2), (fx - 8 + j * 2, fy + 4), 0.9, 0.6, bone)
    for a, b, c in arms:
        L(a, b, 5, 3.5, robe)
        O(a, 7, 5.7, metal, True)
        S(
            [
                (a[0] - 7, a[1] - 1),
                (a[0] - 2, a[1] - 5),
                (a[0] + 6, a[1] - 2),
                (a[0] + 7, a[1] + 3),
                (a[0] + 3, a[1] + 6),
                (a[0] - 7, a[1] + 3),
            ],
            "837a68",
            "plate",
        )
        L(b, c, 2.5, 1.5, bone)
        L((b[0] + 2, b[1]), (c[0] + 2, c[1]), 1, 0.6, "ae967b")
        O(c, 3, 3.6, bone)
    # isolated focal skull with fitted hood and asymmetric reliquary pins
    xx, yy = head
    O((xx + 1, yy - 1), 9, 11, robe)
    skull(*P(head), 6.7 * s, bone)
    S(
        [
            (xx - 9, yy),
            (xx - 8, yy - 8),
            (xx - 3, yy - 13),
            (xx + 4, yy - 12),
            (xx + 9, yy - 6),
            (xx + 9, yy),
            (xx + 3, yy - 6),
            (xx - 4, yy - 6),
        ],
        helm if pose != 1 else robe,
        "plate",
    )
    line([P((xx - 7, yy - 5)), P((xx + 4, yy - 6)), P((xx + 8, yy - 2))], "c2ac84", max(1, s))
    if pose == 0:
        for k in [-1, 1]:
            S(
                [
                    (xx + k * 7, yy - 4),
                    (xx + k * 10, yy - 1),
                    (xx + k * 9, yy + 7),
                    (xx + k * 6, yy + 10),
                    (xx + k * 6, yy + 3),
                ],
                "83775e",
                "plate",
            )
        S([(-19, -83), (-11, -86), (0, -80), (4, -82), (7, -77), (-2, -68), (-16, -70), (-19, -74)], "a22b35")
        cord([P((-18, -77)), P((-7, -73)), P((3, -78))], "b6a479", "673e35", s)
        for k in range(4):
            xx = hx - 9 + k * 5
            S(
                [(xx, hy + 2), (xx + 4, hy + 2), (xx + 3, hy + 9), (xx + 1, hy + 11), (xx - 1, hy + 8)],
                "948368",
                "plate",
            )
            O((xx + 1, hy + 4), 0.8, 0.8, bone, True)
        # Mask rivets, sockets and the hinge of a broken jaw: only the near rank has the pixels.
        skull(*P(head), 6.4 * s, "cfbfa1")
        S(
            [
                (head[0] - 7, head[1] - 4),
                (head[0] - 8, head[1] - 9),
                (head[0] - 3, head[1] - 14),
                (head[0] + 3, head[1] - 14),
                (head[0] + 8, head[1] - 8),
                (head[0] + 7, head[1] - 4),
                (head[0] + 2, head[1] - 6),
            ],
            "8f8070",
            "plate",
        )
        cord(
            [P((head[0] - 7, head[1] - 4)), P((head[0] - 1, head[1] - 7)), P((head[0] + 7, head[1] - 4))],
            "bfaa88",
            "493e3d",
            s * 0.8,
        )
        for k in [-1, 1]:
            O((head[0] + k * 2.5, head[1] + 0.55), 0.68, 0.7, "eab670")
            O((head[0] + k * 5.8, head[1] - 5.8), 0.65, 0.65, "c8ad7c", True)
        # Processional reliquary: dented kite plate, black velvet recess and silver votive hand.
        loop = [(-32, -69), (-24, -73), (-14, -71), (-10, -65), (-13, -53), (-21, -42), (-31, -52), (-35, -63)]
        S(loop, "a18a68", "plate")
        ctr = (-22, -61)
        S([(ctr[0] + (a - ctr[0]) * 0.79, ctr[1] + (b - ctr[1]) * 0.83) for a, b in loop], "5e4143", "cloth")
        for a, b in loop:
            O((ctr[0] + (a - ctr[0]) * 0.9, ctr[1] + (b - ctr[1]) * 0.91), 0.8, 0.8, "c5ad80", True)
        O((-22, -61), 3.5, 4.8, "c7bda6", True)
        L((-22, -59), (-21, -52), 2.6, 2, "a49c88", True)
        for j in range(4):
            L((-25 + j * 1.7, -64), (-26 + j * 1.9, -68 - 1.5 * sin(j)), 0.92, 0.58, "d4c3a4")
        L((-20, -60), (-17, -64), 1.2, 0.65, "c7bda6")
        # shoulder-fastened hanging votive plates instead of a generic shield
        for j in range(5):
            O((nx - 11 + j * 0.7, ny + 9 + j * 4), 2.8, 3.4, "b19a76", True)


def face(x, y, s):
    """Three-quarter ashen face; downturned lids, punched cheek planes, long broken nose."""

    def P(p):
        return [(x + a * s, y + b * s) for a, b in p]

    def S(p, c):
        poly(P(p), c)

    S(
        [
            (-17, -17),
            (-9, -27),
            (5, -28),
            (17, -20),
            (20, -7),
            (18, 7),
            (10, 19),
            (0, 27),
            (-8, 25),
            (-14, 16),
            (-16, 7),
            (-21, -4),
        ],
        "756e70",
    )
    # Broad temple in cold clerestory light; lantern catches only the opposite cheek.
    S(
        [(-17, -15), (-11, -24), (2, -26), (12, -21), (15, -16), (7, -15), (0, -10), (-4, -8), (-12, -10)],
        "b4b5a0",
    )
    S(
        [(-19, -11), (-14, -13), (-12, -6), (-13, 0), (-9, 5), (-11, 14), (-5, 22), (-10, 19), (-15, 12)],
        "b28a78",
    )
    S([(-8, 8), (-3, 5), (7, 3), (13, -3), (16, -4), (14, 5), (8, 12), (3, 16), (-4, 18), (-8, 16)], "9f9989")
    S([(9, 12), (15, 4), (17, -3), (17, 5), (11, 18), (1, 25), (-4, 25), (3, 20)], "615c60")
    S([(-17, -12), (-7, -15), (-2, -9), (-7, -5), (-15, -5)], "514e51")
    S([(1, -10), (11, -15), (18, -14), (15, -5), (6, -4)], "5a5757")
    for p in [[(-17, -13), (-11, -14), (-4, -10)], [(2, -11), (10, -16), (16, -17)]]:
        cord(P(p), "b4a796", "65605e", s * 1.55)
    for p in [[(-15, -7), (-12, -8), (-7, -6)], [(4, -7), (9, -10), (14, -10)]]:
        line(P(p), "cdbda7", s * 1.25)
        line(P([(p[1][0], p[1][1]), (p[1][0], p[1][1] + 1.8)]), "b64438", s * 1.1)
    S([(-5, -10), (-1, -12), (1, -3), (-3, 6), (-10, 7), (-12, 4), (-7, 1)], "b5a491")
    S([(-2, -5), (0, 3), (3, 5), (-4, 7), (-7, 6)], "645956")
    S([(-17, -3), (-9, 0), (-14, 6), (-14, 12), (-19, 4)], "a29481")
    S([(3, 0), (16, -4), (13, 5), (5, 13), (7, 6)], "aba08c")
    line(P([(-11, 13), (-7, 11), (-4, 12), (1, 10), (5, 10)]), "59424a", s * 1.4)
    line(P([(-9, 14), (-4, 15), (2, 12)]), "bc9785", s)
    S([(-7, 19), (2, 17), (6, 14), (1, 22), (-5, 24)], "ac9b88")
    line(P([(10, -9), (12, -10)]), "d9eaca")
    line(P([(-14, -7), (-13, -7)]), "f9b178")
    for k in range(5):
        xx = U(6, 15)
        yy = U(-3, 9)
        line(P([(xx, yy), (xx - 1, yy + U(1, 4))]), "827c76", s * 0.55)
