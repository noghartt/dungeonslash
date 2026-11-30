"""Run with Python 3 + Pillow + NumPy. Optional arguments: plate numbers, e.g. 2 5."""

from landscape import *
from masonry import *
from figures import *
import sys


def wake():
    reset(911)
    backdrop(274, 126, "24363d", "98bbad")
    for x in range(-18, 680, 99):
        fenestration(x, 226, 24, 118, mix("42686d", "80a99e", math.exp(-(((x - 270) / 117) ** 2))))
        arch(x - 51, 100, x + 47, 100, 66, 13, "576f6d")
        column(x - 51, 237, 99, 8, "587370")
    for x in [30, 584]:
        column(x, 269, 46, 20, "465855")
        ex = x + 148 if x == 30 else x + 136
        arch(x, 46, ex, 62, 120, 22, "475c58")
        column(ex, 236, 62, 12, "567069")
    overlay("a4c3af", np.exp(-(((X - 266) / 166) ** 2) - ((Y - 196) / 64) ** 2) * 0.47)
    water(223, "223239")
    overlay("183b43", 0.58 - 0.24 * np.exp(-(((X - 248) / 143) ** 2) - ((Y - 128) / 132) ** 2))
    # abbess wades with an enormous waterlogged train; talus and reeds interrupt waterline
    shade(
        [
            (230, 288),
            (251, 235),
            (291, 212),
            (306, 174),
            (331, 133),
            (360, 113),
            (393, 124),
            (415, 156),
            (464, 175),
            (484, 224),
            (500, 254),
            (555, 289),
            (584, 296),
            (571, 302),
            (524, 299),
            (493, 311),
            (449, 305),
            (420, 317),
            (386, 307),
            (359, 315),
            (328, 312),
            (303, 318),
            (272, 306),
            (239, 308),
            (204, 299),
        ],
        "334740",
        "cloth",
    )
    # long glancing shreds over the train; start high at the hip and pool on the water
    for j in range(57):
        q = U(-1, 1)
        xx = 365 + q * U(112, 184)
        yy = U(291, 313)
        p = [
            (367 + q * 23, 164 + U(-8, 16)),
            (368 + q * 48, 207 + U(-8, 10)),
            (361 + q * 81, 251 + U(-12, 12)),
            (xx + U(-13, 10), yy - 6),
            (xx, yy),
        ]
        line(p, R.choice(["34403e", "405047", "485349", "293a3c"]), U(1, 3))
    # The hem is alive. Only two slick feelers have surfaced; a trail of pale suckers catches the clerestory.
    for ps in [
        [(426, 284), (451, 291), (473, 292), (490, 283), (503, 285), (512, 296)],
        [(320, 288), (300, 295), (278, 292), (262, 282), (250, 281), (241, 287)],
    ]:
        for j, (a, b) in enumerate(zip(ps, ps[1:])):
            limb(a, b, 6 - j, 5 - j, "586653")
            if j < 4:
                orb(b[0] - 3, b[1] + 1, 1.8, 1.1, "898c71")
    # The anchor's shank is visible; its opposite palm has already sunk below the surface.
    chain((506, 258), (532, 274), 11, 1.4, "898670")
    limb((533, 273), (552, 301), 3, 4.3, "606762", True)
    orb(532, 271, 4, 4, "858773", True)
    oval(532, 271, 1.7, 1.9, "3d4743")
    cord([(540, 295), (550, 300), (564, 297), (571, 288)], "737d73", "394445", 3)
    shade([(565, 292), (572, 282), (575, 293), (570, 291)], "858b7c", "plate")
    # sleeves, one raised in benediction and one trailing in black water
    shade(
        [
            (419, 155),
            (451, 157),
            (477, 178),
            (492, 217),
            (514, 243),
            (505, 261),
            (492, 263),
            (471, 243),
            (450, 232),
            (424, 207),
        ],
        "43534b",
        "cloth",
    )
    limb((488, 240), (506, 265), 8, 5, "8f8a78")
    for j in range(4):
        limb((500 + j * 3, 258 + j * 0.7), (504 + j * 3.8, 270 - j * 1.6), 2.2, 1, "a2967b")
    shade(
        [
            (322, 151),
            (304, 149),
            (279, 160),
            (269, 174),
            (238, 161),
            (228, 145),
            (209, 150),
            (206, 173),
            (216, 193),
            (245, 210),
            (271, 221),
            (296, 205),
            (328, 181),
        ],
        "4c5650",
        "cloth",
    )
    limb((213, 165), (221, 140), 7, 4.4, "a09480")
    orb(223, 136, 8, 8, "a79a82")
    for j in range(4):
        limb((220 + j * 2, 133 + j * 0.5), (217 + j * 2, 124 + j * 0.9), 2.4, 1.8, "ad9b88")
        limb((217 + j * 2, 124 + j * 0.9), (210 + j * 2, 126 + j * 1.3), 1.8, 1.3, "b5a187")
    chain((211, 129), (192, 164), 4, 1.1, "b4967a")
    chain((213, 130), (201, 165), 1, 1.1, "ab8068")
    glow(196, 199, 49, 45, "f13932", 0.49)
    glow(196, 199, 21, 25, "fc4635", 0.49)
    lamp(195, 200, 1.14, True)
    # wimple cut as an open shell arch; dark inner lining, pale linen pinned below the chin
    shade(
        [
            (286, 188),
            (302, 149),
            (309, 110),
            (306, 84),
            (320, 61),
            (342, 45),
            (365, 44),
            (387, 56),
            (404, 85),
            (411, 117),
            (430, 149),
            (458, 179),
            (460, 194),
            (430, 184),
            (418, 195),
            (401, 179),
            (376, 171),
            (350, 171),
            (324, 183),
            (305, 179),
        ],
        "48564e",
        "cloth",
    )
    shade(
        [
            (314, 119),
            (320, 86),
            (326, 70),
            (347, 58),
            (365, 65),
            (384, 87),
            (388, 120),
            (379, 146),
            (350, 160),
            (326, 151),
        ],
        "283637",
        "cloth",
    )
    shade(
        [(316, 115), (344, 126), (372, 112), (387, 100), (391, 124), (377, 152), (352, 167), (321, 144)],
        "a3a292",
        "cloth",
    )
    face(348, 97, 1.15)
    # Damp strands escaping the coif: gold rim on one side, dark at the cheek.
    for side in [-1, 1]:
        for j in range(15):
            xx = 348 + side * U(18, 26)
            yy = U(70, 88)
            le = U(23, 64)
            phase = U(0, 6)
            ps = [(xx + side * (t * 5 + sin(t * 8 + phase) * 3), yy + le * t) for t in np.linspace(0, 1, 13)]
            line(ps, R.choice(["3b3d36", "716e59", "4e5147", "88836e"]), U(0.6, 1.8))
    # embroidered orphrey with parallel edge stitching and tarnished scallop badges
    for xx, dx in [(327, -48), (390, 69)]:
        paths = [(xx, 141), (xx + dx * 0.18, 171), (xx + dx * 0.42, 211), (xx + dx * 0.57, 245), (xx + dx, 297)]
        cord(paths, "675e47", "343733", 11)
        line([(a - 4, b) for a, b in paths], "988965", 1)
        line([(a + 4, b) for a, b in paths], "877e62", 1)
        for j in range(17):
            t = j / 17 * 4
            i = int(t)
            v = t - i
            a, b = paths[i]
            c, d = paths[i + 1]
            px = a * (1 - v) + c * v
            py = b * (1 - v) + d * v
            line([(px - 3, py), (px, py + 4), (px + 2, py + 1)], "ac9472")
            oval(px, py + 6, 1.1, 1.3, "7f8977")
    # Split tidal diadem: fan of oxidized shell ribs tipped with little pearl reliquaries
    for j in range(19):
        a = -pi + 0.11 + j * (pi - 0.22) / 18
        rr = 43 + 12 * cos(j * pi) ** 2 + U(-5, 7)
        px = 350 + cos(a) * rr
        py = 88 + sin(a) * rr * 1.07
        qx = 350 + cos(a) * 32
        qy = 89 + sin(a) * 29
        z = 6 if j % 2 else 8
        bx = px + sin(a) * z
        by = py - cos(a) * z
        shade(
            [
                (qx, qy),
                (px + sin(a) * 2, py - cos(a) * 2),
                (bx, by),
                (px + cos(a) * 6, py + sin(a) * 6),
                (px - sin(a) * 2, py + cos(a) * 2),
            ],
            "989277",
            "plate",
        )
        line([(qx, qy), (px, py)], "afaf8e")
        orb(px + cos(a) * 6, py + sin(a) * 6, 2.2, 2.5, "ada48a", True)
    ps = [(350 + 34 * cos(a), 94 + 32 * sin(a)) for a in np.linspace(-pi, 0, 60)]
    cord(ps, "b6aa83", "464b43", 3)
    for j in range(4):
        chain((316, 84 + j * 8), (295 + j * 4, 161 - j * 3), 3, 0.8, "938d76")
        chain((386, 85 + j * 5), (426 - j * 4, 163 - j * 3), 5, 0.8, "959781")
    # Bronze catches return the lamp light.
    for j in range(9):
        xx = 219 + j * 4
        yy = 176 + j * 2.2
        line([(xx - 2, yy), (xx + 2, yy + 2), (xx + 3, yy - 2)], "ac7767")
        orb(xx, yy + 1, 1.1, 1, "ca8c75", True)
    # collar is a drape, not a straight band
    for j in range(3):
        chain((322 - j * 3, 141 + j * 4), (394 + j * 4, 140 + j * 3), 24 + j * 5, 1, "b8a482")
    orb(358, 180, 5, 8, "a79370", True)
    orb(358, 178, 2.6, 3.4, "c2d1bb", True)
    # A liturgical panel worked in reeds and pearls, skewed into the folds of the skirt.
    for j in range(11):
        yy = 192 + j * 8
        xx = 356 + sin(j * 0.58) * 4
        ww = 6 + j * 0.66
        col = mix("8e9071", "5e6a58", j / 11)
        line(
            [
                (xx, yy),
                (xx - ww, yy + 6),
                (xx - ww * 0.53, yy + 8),
                (xx, yy + 2),
                (xx + ww, yy + 6),
                (xx + ww * 0.55, yy + 8),
                (xx, yy + 2),
            ],
            col,
        )
        orb(xx, yy + 4, 1.4, 1.7, "a6a488", True)
    # Rippling train reflection: sample its hem rather than a generic reflection of the wall.
    a = np.asarray(im).copy()
    yy = Y - 301
    w = noise(X / 34, Y / 1.8)
    sel = (
        (yy >= 0) & (Y < 347) & (abs(X - 371 + yy * 0.05) < (142 - yy * 1.27)) & (Y > 312 + 4 * np.sin(X / 22))
    )
    r = a[
        clip((303 - yy * 0.89 + w * 3).astype(int), 0, H - 1), clip((X + (w - 0.5) * 22).astype(int), 0, W - 1)
    ]
    im.paste(image(r * 0.51 + a * 0.49), (0, 0), Image.fromarray(sel.astype("uint8") * 255))
    for j in range(275):
        xx = U(75, 628)
        yy = U(305, 360)
        co = mix("344749", "b95c4d", max(0, 1 - abs(xx - 197) / 31) * 0.6)
        line([(xx, yy), (xx + U(2, 17), yy)], co * U(0.65, 1.28))


def resting():
    reset(876)
    heavens(409, 64, 23, True)
    hills(161, 72, "75818a", 33)
    ridge = hills(183, 58, "586a74", 221)
    for i in range(250):
        x = U(0, 640)
        pine(x, ridge[min(639, int(x))] + U(0, 16), U(8, 50), "506269")
    overlay("9cadac", np.exp(-(((Y - 174) / 17) ** 2)) * 0.28)
    hills(211, 32, "474f50", 214)
    for i in range(53):
        x = U(0, 640)
        pine(x, U(208, 231), U(22, 90), "3e4d4f")
    bank = hills(241, 47, "51443c", 43)
    glow(341, 272, 190, 96, "b08050", 0.52)
    for i in range(2200):
        x = U(-10, 650)
        y = U(211, 365)
        if y < bank[clip(int(x), 0, W - 1)]:
            continue
        t = math.exp(-(((x - 342) / 146) ** 2) - ((y - 272) / 89) ** 2)
        grass(x, y, 3, 3, mix("554b40", "b1915c", t) * U(0.66, 1.25), ri(1, 4))
    # Loose stone and a decaying log catch the raking firelight; bare earth around the coals.
    for j in range(77):
        xx = U(0, 640)
        yy = U(250, 365)
        boulder(
            xx,
            yy,
            U(1.6, 9),
            mix("514c45", "98785b", 0.8 * math.exp(-(((xx - 336) / 98) ** 2) - ((yy - 275) / 66) ** 2)),
        )
    for j in range(3):
        x = 409 + j * 7
        y = 279 + j * 4
        limb((x, y), (x + 39, y - 9), 5, 4, "644f40")
        orb(x, y, 4.7, 4.6, "ae8460")
        orb(x + 0.5, y, 2.8, 2.8, "75563e")
        line([(x, y), (x - 2, y + 4)], "4d4035")
    # great tree and hanging offerings. Split at the elbow, visible roots around the kneeling pilgrim.
    tree(53, 327, 328, -1.75, "665347", "595543", 7)
    tree(5, 300, 349, -1.02, "5c483c", "6a5541", 7)
    tree(649, 301, 230, -1.94, "57483c", "5e503f", 6)
    for xx, yy in [(53, 327), (5, 300), (649, 301)]:
        for j in range(7):
            ex = xx + U(-60, 57)
            ey = yy + U(-1, 18)
            shade(
                [
                    (xx - 7, yy - 24),
                    (xx + 9, yy - 26),
                    (xx + 12, yy - 5),
                    ((xx + ex) * 0.5, ey - 4),
                    (ex, ey),
                    ((ex + xx) * 0.5, ey + 2),
                    (xx, yy + 4),
                ],
                "53463b",
                "bark",
            )
    chain((15, 98), (228, 65), 24, 1, "95856d")
    for j in range(11):
        t = (j + 0.6) / 12
        x = 15 + t * 213
        y = 98 - 33 * t + 24 * sin(t * pi)
        h = U(8, 28)
        line([(x, y), (x + 1, y + h)], "756a5b")
        yy = y + h
        co = R.choice(["bfaf8c", "a89779", "b7aba0", "ab8264"])
        if j % 3 == 0:
            limb((x, yy), (x - 2, yy + 9), 2.5, 2.9, co)
            orb(x - 2, yy + 12, 4.3, 5.3, co)
            [
                limb((x - 5 + k * 2, yy + 14), (x - 6 + k * 2, yy + 19 + sin(k) * 2), 1, 0.7, co)
                for k in range(4)
            ]
            limb((x + 1, yy + 12), (x + 4, yy + 15), 1.5, 0.7, co)
        elif j % 3 == 1:
            shade(
                [
                    (x - 6, yy + 4),
                    (x - 2, yy),
                    (x + 3, yy + 1),
                    (x + 7, yy + 4),
                    (x + 2, yy + 7),
                    (x - 2, yy + 7),
                ],
                co,
                "plate",
            )
            orb(x, yy + 4, 2.4, 2.5, "675e57", True)
        else:
            orb(x - 2, yy + 4, 3.4, 4.4, co)
            orb(x + 2, yy + 3, 3, 3.8, co)
            shade([(x - 5, yy + 4), (x + 5, yy + 3), (x + 2, yy + 9), (x - 1, yy + 12)], co, "plate")
    # a pack, collapsed tabard, seated vigil-keeper in profile, turning the hands to the fire
    shade(
        [(137, 276), (148, 240), (163, 236), (175, 242), (188, 279), (173, 287), (142, 286)], "765444", "cloth"
    )
    cord([(148, 265), (167, 269), (181, 263)], "a18058", "443c36", 3)
    limb((196, 268), (238, 259), 12, 11, "6b6865", True)
    bracer((238, 262), (259, 281), 9, 6)
    shade([(252, 274), (263, 278), (281, 282), (281, 287), (256, 289), (250, 284)], "775a46", "plate")
    limb((185, 266), (212, 244), 14, 11, "7b716a", True)
    orb(214, 244, 11, 10, "a39079", True)
    bracer((216, 248), (221, 282), 10, 7)
    shade(
        [(214, 278), (229, 277), (232, 282), (249, 285), (248, 290), (216, 293), (211, 287)], "775a48", "plate"
    )
    shade(
        [
            (161, 226),
            (176, 206),
            (197, 210),
            (207, 222),
            (203, 248),
            (194, 263),
            (200, 273),
            (181, 281),
            (157, 280),
            (150, 270),
        ],
        "925e3f",
        "cloth",
    )
    shade(
        [
            (160, 224),
            (164, 211),
            (179, 200),
            (195, 202),
            (208, 212),
            (213, 223),
            (203, 229),
            (188, 227),
            (170, 236),
            (157, 237),
        ],
        "847b69",
        "cloth",
    )
    # Deerhide repairs across the shoulder; the far sleeve reaches toward the coals.
    shade([(160, 230), (165, 228), (188, 256), (184, 264), (178, 259)], "866447", "plate")
    cord([(160, 252), (166, 254), (179, 254), (191, 251)], "947450", "4c3e34", 2)
    orb(178, 254, 3, 2, "ae9673", True)
    limb((194, 218), (213, 231), 5, 4, "726958", True)
    limb((213, 231), (234, 224), 4, 3, "827762", True)
    orb(236, 222, 4, 2.4, "c79c73")
    for j in range(3):
        limb((237, 222 + j), (244 - j * 0.6, 219 + j * 1.2), 1, 0.7, "cd9c73")
    for j in range(112):
        xx = U(159, 209)
        yy = U(202, 232)
        if ((xx - 184) / 25) ** 2 + ((yy - 217) / 15) ** 2 < 1:
            line([(xx, yy), (xx - 2, yy + U(1, 5))], R.choice(["918776", "a2957f", "706957"]))
    orb(192, 194, 13, 18, "8e8b82", True)
    shade(
        [
            (179, 194),
            (185, 180),
            (191, 175),
            (199, 179),
            (205, 188),
            (208, 194),
            (202, 194),
            (202, 204),
            (196, 212),
            (186, 209),
        ],
        "96968b",
        "plate",
    )
    cord([(179, 194), (197, 188), (207, 192)], "b9b5a1", "444848", 2)
    poly([(194, 194), (205, 192), (203, 196), (195, 198)], "383b3d")
    for k in range(4):
        line([(195 + k * 2, 200), (194 + k * 2, 204)], "535152")
    limb((194, 224), (208, 244), 7.5, 5, "788183", True)
    bracer((208, 244), (232, 235), 6.5, 5)
    glove(238, 233, 0.28, -1)
    # Pilgrim's spade with a wrapped socket, laid down for the night.
    limb((127, 307), (190, 282), 2, 1.6, "8c6d4d")
    shade([(126, 304), (132, 307), (128, 314), (113, 321), (105, 319), (109, 312)], "817c72", "plate")
    line([(107, 318), (127, 308)], "a19883")
    for i in range(27):
        xx = 345 + cos(i * 2 * pi / 27) * U(31, 38)
        yy = 273 + sin(i * 2 * pi / 27) * U(9, 13)
        orb(xx, yy, U(4, 9), U(3, 6), "978573")
    for i in range(8):
        a = U(0, 2 * pi)
        dx = cos(a) * 32
        dy = sin(a) * 8
        limb((345 - dx, 275 - dy), (345 + dx, 273 + dy), U(2, 4), 2.5, "60412c")
        line([(345 - dx, 274 - dy), (345 + dx, 271 + dy)], "aa6440", 1)
    # ascending torn sheet of fire from advected multi-octave noise; coherent tongues, pale core
    xx = X - 345
    yy = 273 - Y
    u = xx + 6 * np.sin(yy / 12) + yy * 0.28 + 8 * (noise(X / 16, Y / 16) - 0.5)
    v = clip(yy / 68, 0, 1)
    heat = (
        1
        - abs(u) / (1 + 22 * (1 - v) ** 1.6)
        - v * 0.55
        + (noise(X / 7, Y / 12) - 0.46) * 1.36
        + (noise(X / 3, Y / 5) - 0.5) * 0.45
    )
    glow(344, 250, 75, 77, "f19443", 0.28)
    # Thin, discontinuous smoke slides across the forest opposite the fire.
    ty = (250 - Y) / 100
    sx = 339 - ty * 29 + 7 * np.sin(ty * 8)
    sm = (
        np.exp(-(((X - sx) / (3 + clip(ty, 0, 1) * 14)) ** 2))
        * clip(1 - ty, 0, 1)
        * clip(ty * 6, 0, 1)
        * noise(X / 9, Y / 13)
        * 0.42
    )
    overlay("b2a89a", sm)
    for q, c in [(0.03, "ab4b26"), (0.23, "e0712c"), (0.45, "ee9b39"), (0.66, "fbd068"), (0.88, "fff0ae")]:
        im.paste(
            color(c), (0, 0, W, H), Image.fromarray(((yy >= 0) & (yy < 65) & (heat > q)).astype("uint8") * 255)
        )
    for i in range(49):
        t = U(0, 1)
        xx = 346 - 31 * t + sin(t * 7) * 8 + U(-14, 14)
        yy = 263 - 70 * t
        line([(xx, yy), (xx + 1, yy - U(1, 3))], R.choice(["a36d47", "cd854c", "e3a95b"]))


def explore():
    ossuary()
    hands()


def battle():
    court()
    overlay("2c2034", 0.36 * clip(abs(X - 366) / 250, 0, 1))
    for x, y, w in [(229, 275, 42), (484, 231, 24), (375, 213, 15)]:
        overlay("27232a", 0.55 * np.exp(-(((X - x) / w) ** 2) - ((Y - y) / (w * 0.16)) ** 2))
    revenant(376, 211, 0.59, 1)
    revenant(474, 234, 0.88, 2)
    revenant(222, 277, 1.75, 0)
    hands(True)
    pen.rectangle((0, 0, 639, 16), fill="#1c1a25")
    pen.rectangle((0, 290, 639, 359), fill="#191c23")
    line([(0, 289), (639, 289)], "615a5b")
    line([(0, 16), (639, 16)], "46414f")
    line([(0, 294), (639, 294)], "34313b")
    for x in range(9, 640, 104):
        orb(x, 299, 1.8, 1.8, "635e60", True)


plates = [
    ("01-arrival-gallows-turn", vista),
    ("02-hall-highwater-transept", abbey),
    ("03-exploration-passage-of-names", explore),
    ("04-battle-choir-tax", battle),
    ("05-reveal-the-tide-dowager", wake),
    ("06-respite-wax-orchard", resting),
]
if __name__ == "__main__":
    for i, (name, fn) in enumerate(plates, 1):
        if len(sys.argv) == 1 or str(i) in sys.argv[1:]:
            fn()
            saves(name)
            print(name, flush=True)
