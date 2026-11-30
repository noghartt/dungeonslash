"""Roadside carpentry. Gables turn across the lane, not all towards the viewer."""

from studio import *


def cottage(x, y, s, mirror, v, inn=False):
    def p(a, b):
        return x + a * s * mirror, y + b * s

    def face(pts, col):
        poly([p(a, b) for a, b in pts], mix(col, "9c838b", v))

    def edge(pts, col, w=1):
        line([p(a, b) for a, b in pts], mix(col, "9c838b", v), max(1, w * s))

    # Rubble plinth partly buries the downhill end. Far wall under the eaves.
    face([(-19, 0), (-14, -3), (22, -4), (43, 1), (49, 4), (31, 6), (-12, 3)], "38353d")
    face([(-17, -18), (-3, -40), (11, -20), (10, 1), (-17, 2)], "948178")
    face([(10, -20), (39, -24), (39, -4), (10, 1)], "786c69")
    face([(-4, -40), (24, -46), (44, -25), (10, -18)], "594f59")
    face([(-20, -17), (-5, -41), (-2, -41), (12, -18), (8, -18), (-4, -35), (-16, -16)], "453e47")
    edge([(-4, -41), (24, -46), (43, -26)], "ae8c85", 1.6)
    edge([(10, -19), (44, -25)], "403940", 2)
    # Tile courses tucked into one plane; gable brace and a jetty cast a lip.
    for j in range(17):
        u = U(0.08, 0.92)
        z = U(0.15, 0.92)
        a = -4 + u * 28 + z * 15
        b = -39 - 6 * u + z * 19
        edge([(a, b), (a + U(1.7, 4), b - 0.6)], R.choice(["73646a", "8b7476", "473e49"]))
    face([(20, -40), (20, -53), (25, -54), (26, -43)], "54434b")
    edge([(19, -53), (26, -54)], "a5847d", 2)
    for a in [-16, -4, 9]:
        edge([(a, -18 if a != -4 else -33), (a, 0)], "4e4144", 1.7)
    edge([(-17, -18), (-4, -17), (10, -19), (40, -24)], "58464a", 2)
    edge([(-15, -15), (-6, -8)], "605054")
    edge([(8, -17), (1, -10)], "55454c")
    for j, a in enumerate([16, 29]):
        b = int(-a * 0.14) - 8
        face([(a - 3, b + 3), (a - 3, b - 5), (a + 3, b - 6), (a + 3, b + 2)], "483940")
        if inn or j == 1:
            face([(a - 1, b + 1), (a - 1, b - 4), (a + 2, b - 4), (a + 2, b)], "ffc16b" if inn else "d39569")
            edge([(a, b - 4), (a, b)], "8a584d")
    face([(-2, 1), (-2, -10), (0, -13), (4, -13), (6, -11), (6, 1)], "3b3541")
    edge([(-17, -1), (-4, 0)], "9a857a")
    if inn:
        # Taproom addition under the long roof: a low porch, crooked post,
        # two steps and a slit of unshuttered glass. The inn is not another cottage.
        face([(25, -19), (45, -22), (51, -15), (31, -11)], "4b424c")
        edge([(31, -12), (51, -15)], "9b7c75")
        edge([(48, -15), (48, -4)], "59494a", 2)
        edge([(32, -11), (32, 0)], "584849", 2)
        face([(30, 0), (48, -5), (53, -3), (34, 3)], "75646a")
        edge([(34, 3), (52, -1)], "a08b81")
        face([(6, -30), (9, -37), (15, -39), (20, -33), (11, -30)], "b09684")
        face([(9, -37), (13, -41), (19, -42), (23, -36), (16, -35), (13, -39)], "50434f")
        face([(11, -32), (11, -36), (14, -36), (14, -32)], "f7af57")
        edge([(-15, -18), (-24, -17), (-24, -13)], "453a3c", 2)
        face([(-28, -12), (-21, -13), (-21, -5), (-25, -3), (-28, -5)], "a7784d")
        edge([(-26, -7), (-23, -9)], "facb89")


def bearer():
    # A back view under a hood, moving away. The pole, bent elbow and lantern
    # enclose a little triangle of air rather than blending into one brown mark.
    x, y = 312, 307

    def p(u, v):
        return x + u, y + v

    def pts(s):
        v = list(map(int, s.split()))
        return [p(u, w) for u, w in zip(v[::2], v[1::2])]

    def f(s, c):
        poly(pts(s), c)

    def l(s, c, w=1):
        line(pts(s), c, w)

    glow(x + 17, y - 3, 21, 10, "e78a43", 0.35)
    f("-6 -2 0 -3 9 -3 12 -1 7 1 0 1 -9 4 -14 3", "52424b")
    # A book satchel counterweights the extended lantern arm. Back boot
    # lifts away from the front boot and leaves a triangular patch of road.
    f("-5 -14 0 -13 0 -8 -6 -4 -7 -1 -10 -2 -8 -7 -5 -9", "221f2b")
    f("1 -13 6 -14 7 -6 6 -3 10 -2 10 0 4 0 2 -6", "2c2530")
    l("5 -2 8 -2", "956f58")
    f("0 -35 6 -36 10 -31 7 -25 6 -21 9 -13 3 -11 0 -13 -10 -10 -15 -12 -9 -18 -7 -24 -6 -30", "2c2531")
    f("-7 -17 -5 -28 0 -32 4 -31 0 -26 -1 -22 -6 -16 -11 -13", "534253")
    f("5 -30 8 -30 6 -25 5 -21 7 -15 4 -14 2 -23", "704c48")
    l("-12 -13 -6 -14 -3 -17", "756170")
    f("-6 -24 -3 -25 -2 -20 -5 -17 -9 -18 -9 -22", "71524d")
    l("-7 -23 -4 -23", "b28462")
    f("-3 -33 -3 -37 -1 -39 0 -42 6 -41 8 -39 9 -35 6 -32 4 -33 0 -31", "342c37")
    f("-2 -37 0 -41 5 -40 7 -38 3 -38 0 -35", "77616c")
    l("2 -41 6 -40 8 -37", "c3a18c")
    l("0 -31 4 -33 7 -33", "9b7869")
    l("7 -30 11 -26 16 -29", "493843", 3)
    l("11 -26 15 -28 16 -30", "bd8a68")
    l("18 -32 18 -28 20 -26 20 -23", "a48770")
    glow(x + 20, y - 19, 12, 14, "ff842c", 0.52)
    f("16 -22 17 -24 21 -25 24 -22 23 -15 21 -13 17 -14 16 -16", "49353d")
    f("17 -21 22 -21 21 -16 19 -15 18 -16", "ff9837")
    l("20 -21 20 -16", "ffdf7d")
    l("16 -22 22 -22", "e9b279")
