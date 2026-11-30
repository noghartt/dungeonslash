"""Run with Python 3 + Pillow + NumPy. Optional arguments: plate numbers, e.g. 2 5."""

from landscape import *
from masonry import *
from figures import *
from cutouts import toll_keeper, vigil, cut, seam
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
    overlay("93bab2", 0.45 * np.exp(-(((X - 345) / 168) ** 2) - ((Y - 125) / 128) ** 2))
    glow(195, 170, 53, 58, "bc5345", 0.40)
    glow(195, 170, 20, 27, "ff5238", 0.52)
    before = np.asarray(im).copy()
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
    for j in range(18):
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
    # A few wet pleats are carved from the train, broad in shadow and
    # pulled to a hairline where the lifted sleeve takes the tension.
    cut("263b41", "265 260 304 216 324 190 310 225 301 230 285 255 276 262 258 287 243 295")
    cut("506053", "271 266 302 229 297 240 284 255 279 258")
    seam("6c7764", "280 258 290 247 293 241")
    cut("25373c", "399 199 411 212 435 246 461 268 479 282 452 272 425 253 415 232")
    seam("626b58", "416 219 432 241 441 247")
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
    # Outer elbow bears the weight. In the upturned inside sleeve the lamp
    # rims the ridges red and leaves the fabric hung between them dark.
    cut("374344", "216 174 219 156 227 147 237 164 252 174 268 177 263 189 249 190 225 180")
    cut("5f5853", "222 164 227 151 229 154 230 165 237 174 233 175 226 169")
    cut("9c6e5c", "217 169 220 156 225 150 222 163")
    cut("606059", "230 178 243 183 257 184 260 181 257 187 247 188")
    # Rigid bail threaded UNDER two finger pads: the lamp is now directly under the fist.
    cut(
        "856260",
        "213 168 207 160 205 147 200 139 194 136 193 132 200 128 206 130 207 137 212 144 221 153 222 160",
    )
    cut("bd917b", "208 157 207 147 203 138 205 136 210 143 216 149 219 155 216 158")
    lamp(195, 170, 1.12, True)
    cut(
        "b08877",
        "191 132 194 127 198 126 203 129 206 130 208 135 205 139 202 139 202 134 200 133 198 137 195 137 195 132 193 135 191 135",
    )
    seam("f0b89a", "192 131 195 128 198 128")
    seam("d5a381", "199 128 202 130 203 132")
    seam("755255", "196 130 196 134")
    cut("987364", "204 131 208 130 211 132 210 136 206 140 203 139 205 136")
    seam("d4a38a", "206 131 209 131 210 133")
    cut("b76354", "212 162 217 163 222 158 225 151 226 158 222 166 218 170 213 168")
    seam("dd8a64", "215 168 219 168 222 165")
    cut("ffe68e", "193 180 192 176 194 172 195 168 198 173 197 177 195 180")
    seam("ffaf66", "185 166 186 170 186 174")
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
    # Linen turns under the jaw in horizontal pleats and breaks on the brooch.
    cut(
        "858e85",
        "318 119 330 123 345 127 358 124 372 116 385 103 386 119 377 140 365 154 352 163 335 154 323 141",
    )
    cut("c4c7ae", "323 124 340 133 350 134 365 127 378 116 371 126 358 138 350 140 337 136 325 129")
    cut("a6afa0", "327 136 341 142 352 144 365 136 372 131 361 145 353 151 340 147")
    seam("64726d", "335 150 347 156 354 156 365 147", 2)
    face(348, 97, 1.15)
    # Broken reflected red on the wet face and the underside of her linen;
    # bridge of nose and water in the near eye are the last two hot pixels.
    cut("dc9e83", "326 93 327 88 330 85 331 86 329 91 329 96 332 100 331 102 328 98")
    cut("d49c80", "335 101 339 97 341 92 342 94 340 101 337 104 334 104")
    seam("efb795", "331 89 334 88")
    seam("d38e74", "335 113 337 113 340 115")
    seam("ba8471", "325 129 334 135 339 137")
    seam("bc8d78", "331 141 337 144 340 144")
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
    on = lift(before, "192d32", "98b5a8", 1)
    # Mirror the isolated figure, including her face, filigree and lamp. Shear
    # rows in horizontal clusters; still water between the wakes stays calm.
    a = np.asarray(im).copy()
    h = 290
    yy = Y - h
    ww = np.floor(yy / 2.8)
    dx = np.round(
        (np.sin(ww * 1.7 + X / 100) + 0.59 * np.sin(ww * 0.79 + X / 47)) * (2 + clip(yy, 0, 80) * 0.097)
    )
    sx = clip((X + dx).astype(int), 0, W - 1)
    sy = clip((h - yy * 4.12).astype(int), 0, H - 1)
    sel = (yy >= 0) & on[sy, sx]
    actor_matte[yy >= 0] = False
    col = a[sy, sx].astype(float)
    t = np.where(np.sin(ww * 1.4 + X / 43) > 0.50, 0.45, 0.75)
    out = np.where(F(yy >= 0), before, a)
    out = np.where(F(sel), col * F(t) + rgb("17373b") * F(1 - t), out)
    im.paste(image(out))
    # Broken elliptical wave fronts surround the train and the anchor.
    for cx, cy, r0, ry in [(388, 291, 177, 8), (385, 294, 190, 14), (378, 296, 210, 21), (554, 293, 27, 4)]:
        for start, end in [(0.03, 0.59), (0.98, 1.38), (1.65, 2.0), (2.34, 3.11), (3.42, 3.82), (5.75, 6.11)]:
            pp = [(cx + r0 * cos(t), cy + ry * sin(t)) for t in np.linspace(start, end, 19)]
            line(pp, "68887d" if start < 2 else "416862", 1)
    for j in range(12):
        x = 195 + U(-9, 10)
        y = 312 + j * 1.3
        line([(x, y), (x + U(3, 12), y)], R.choice(["9d5b4d", "713f3c", "bd6950"]))


def offering(x, y, kind, wax, tilt):
    # Candle-maker's moulds seen by moonlight. A little twist in each pendant
    # breaks the straight-on silhouettes, but the gaps between fingers stay open.
    def p(u, v):
        return (x + u + v * tilt * 0.09, y + v)

    def form(ps, c):
        poly([p(u, v) for u, v in ps], c)

    def stroke(ps, c, w=1):
        line([p(u, v) for u, v in ps], c, w)

    shadow = mix(wax, "523b43", 0.52)
    light = mix(wax, "f4dec3", 0.67)
    rim = "ead5b4"
    if kind == 0:
        hand = [
            (-4, 0),
            (3, 0),
            (3, 6),
            (6, 9),
            (7, 16),
            (11, 12),
            (13, 13),
            (12, 17),
            (7, 22),
            (5, 23),
            (6, 30),
            (4, 32),
            (2, 31),
            (1, 23),
            (1, 33),
            (-1, 35),
            (-3, 33),
            (-3, 24),
            (-4, 32),
            (-6, 32),
            (-7, 30),
            (-6, 22),
            (-8, 28),
            (-10, 27),
            (-9, 19),
            (-7, 12),
            (-4, 7),
        ]
        form(hand, shadow)
        form(
            [
                (-3, 1),
                (2, 1),
                (2, 7),
                (5, 10),
                (6, 17),
                (10, 15),
                (7, 20),
                (3, 22),
                (-2, 21),
                (-6, 24),
                (-7, 20),
                (-5, 12),
                (-3, 7),
            ],
            wax,
        )
        form([(-4, 11), (-2, 8), (2, 8), (4, 12), (2, 15), (-1, 17), (-5, 17)], light)
        stroke([(-6, 22), (-6, 28)], light)
        stroke([(-2, 25), (-2, 32)], light)
        stroke([(3, 25), (4, 29)], wax)
        stroke([(-4, 3), (2, 3)], "8c6a58")
        stroke([(-4, 6), (2, 6)], rim)
        stroke([(-5, 19), (-2, 18), (2, 19)], shadow)
    elif kind == 1:
        ps = [(-13, 7), (-9, 4), (-5, 1), (0, 0), (6, 2), (14, 7), (11, 10), (4, 14), (-2, 15), (-9, 12)]
        form(ps, shadow)
        form([(-11, 7), (-5, 3), (0, 2), (5, 3), (11, 7), (7, 10), (2, 12), (-6, 11)], light)
        orb(*p(0, 7), 4.8, 5, "92745a")
        oval(*p(0, 7), 2.4, 3.5, "413740")
        oval(*p(-1, 5), 1, 1, "f4e6c9")
        stroke([(-11, 7), (-6, 4), (-2, 3)], rim)
    else:
        heart = [
            (-1, 5),
            (-5, 1),
            (-10, 1),
            (-13, 5),
            (-13, 10),
            (-10, 15),
            (-2, 22),
            (1, 25),
            (6, 20),
            (11, 13),
            (13, 7),
            (11, 2),
            (6, 0),
            (2, 2),
        ]
        form(heart, shadow)
        form(
            [
                (-1, 7),
                (-5, 3),
                (-9, 3),
                (-11, 6),
                (-10, 11),
                (-7, 15),
                (1, 21),
                (7, 14),
                (10, 8),
                (9, 4),
                (6, 2),
                (3, 4),
            ],
            wax,
        )
        form([(-10, 8), (-8, 4), (-5, 4), (-2, 7), (-6, 8), (-9, 11)], light)
        stroke([(1, 17), (4, 14), (6, 13)], shadow)
        stroke([(4, 4), (7, 3), (9, 5)], rim)
    stroke([(-2, 0), (-2, -2), (0, -3), (2, -2), (2, 0)], "ac9375")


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
    bank = hills(241, 47, "383b44", 43)
    glow(341, 272, 144, 67, "d17b39", 0.59)
    for i in range(670):
        x = U(-10, 650)
        y = U(211, 365)
        if y < bank[clip(int(x), 0, W - 1)]:
            continue
        t = math.exp(-(((x - 342) / 146) ** 2) - ((y - 272) / 89) ** 2)
        grass(x, y, 3, 3, mix("595951", "bc9357", t) * U(0.66, 1.25), ri(1, 4))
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
    tree(53, 327, 328, -1.75, "423337", "5e443f", 7, True)
    R.seed(703)
    tree(1, 287, 318, -1.39, "40343a", "714d40", 7, True)
    tree(649, 301, 230, -1.94, "57483c", "544e46", 6, True)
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
    # The offering cord is tied at both ends. The elastic twig kinks under
    # its weight and a few remaining leaves flatten in the moonlight.
    cord([(112, 80), (151, 65), (172, 56), (190, 57), (208, 62), (228, 64), (234, 61)], "574548", "39333e", 2)
    for xx, yy, dx, dy in [(164, 60, 9, -7), (187, 57, 8, -8), (208, 62, 11, -6), (226, 63, 7, 2)]:
        line([(xx, yy), (xx + dx, yy + dy)], "51454a")
        oval(xx + dx, yy + dy, 2.5, 1.4, "816955")
    chain((15, 98), (228, 65), 24, 1, "ab987c")
    line([(226, 63), (227, 66), (230, 65)], "bba38a")
    for j in range(11):
        t = (j + 0.6) / 12
        x = 15 + t * 213
        y = 98 - 33 * t + 24 * sin(t * pi)
        h = U(8, 28)
        wax = R.choice(["cfbb9d", "bdaf96", "c5baae", "bc917a"])
        twist = 0 if j % 3 == 0 else U(-1, 1)
        if j % 2:
            # Empty ties leave enough sky between the six large wax casts.
            line([(x - 2, y - 1), (x, y + 2), (x + twist * 2, y + 4 + h * 0.14)], "937560")
            continue
        line([(x, y), (x + 1, y + h - 2)], "9d8870")
        offering(x + 1, y + h, j % 3, wax, twist)
    # The rock and cast shadow intersect both feet; hot edges face the fire.
    # The sexton sits on a block of the old orchard wall. Its bottom course
    # and fire-facing chipped corner remain visible beneath the cloak.
    poly([(89, 295), (98, 289), (151, 284), (181, 286), (198, 295), (168, 299), (110, 301)], "39363b")
    poly(
        [
            (96, 272),
            (108, 266),
            (153, 262),
            (170, 265),
            (182, 271),
            (177, 287),
            (169, 292),
            (134, 294),
            (104, 291),
            (98, 288),
        ],
        "5b5657",
    )
    poly(
        [(96, 272), (111, 266), (152, 262), (170, 265), (180, 271), (164, 275), (116, 280), (100, 277)],
        "867a6d",
    )
    poly([(161, 275), (181, 271), (177, 286), (169, 292), (158, 292), (160, 285)], "8e7460")
    for xx, yy, w in [
        (103, 281, 11),
        (119, 286, 14),
        (145, 282, 9),
        (161, 283, 14),
        (150, 291, 10),
        (173, 278, 4),
    ]:
        line([(xx, yy), (xx + w, yy - 1)], "48464b")
        line([(xx + 2, yy + 1), (xx + w - 2, yy)], "9a8170" if xx > 154 else "736967")
    boulder(148, 274, 23, "716257")
    poly([(156, 273), (210, 286), (234, 294), (209, 298), (163, 288), (123, 285)], "443b39")
    vigil()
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
    glow(344, 250, 53, 44, "ff792e", 0.38)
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
    for q, c in [(0.03, "bd4726"), (0.23, "f36623"), (0.45, "ffa72f"), (0.66, "ffdc62"), (0.88, "fff6b0")]:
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
    poly(
        [
            (119, 258),
            (145, 255),
            (198, 263),
            (240, 274),
            (245, 280),
            (227, 283),
            (210, 281),
            (176, 274),
            (137, 267),
        ],
        "34313b",
    )
    oval(233, 280, 16, 2.2, "302934")
    a = np.asarray(im).copy()
    revenant(376, 211, 0.59, 1)
    lift(a, "332836", "be9a86")
    a = np.asarray(im).copy()
    revenant(474, 234, 0.88, 2)
    lift(a, "2d2935", "ccb39a")
    toll_keeper()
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
