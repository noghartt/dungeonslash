"""Small display-pixel marks for surfaces that come close to the camera.
A cut is one flat shape; a cluster of cuts describes an identifiable thing
(a chain link, chipped arris or acanthus leaf), never screen-space grain.
"""

from studio import *


def stamp(x, y, rows, pal):
    for j, row in enumerate(rows.strip("\n").splitlines()):
        for i, idx in enumerate(row.strip()):
            if idx in pal:
                pen.point((round(x + i), round(y + j)), color(pal[idx]))


def mail(ps, dark, base, light, pitch=4):
    """Interleaved elliptical links, lit on a single quadrant. Clip the last
    link to the cloth edge, as on a physical piece of hanging chain mail."""
    l, t, r, b = map(
        round, (min(x for x, y in ps), min(y for x, y in ps), max(x for x, y in ps), max(y for x, y in ps))
    )
    tile = Image.new("RGB", (r - l + 1, b - t + 1), color(dark))
    d = ImageDraw.Draw(tile)
    mask = Image.new("L", tile.size)
    ImageDraw.Draw(mask).polygon([(x - l, y - t) for x, y in ps], fill=255)
    for j in range(-1, (b - t) // 3 + 2):
        for i in range(-1, (r - l) // pitch + 2):
            x = i * pitch + (j % 2) * 2
            y = j * 3
            d.line([(x, y), (x + 1, y + 2), (x + 3, y + 2), (x + 4, y)], fill=color(base))
            if (i + j) % 3 != 1:
                d.line([(x + 2, y + 2), (x + 3, y + 1)], fill=color(light))
    im.paste(tile, (l, t), mask)


def embossed(x, y, dx, dy, n, col, hi):
    """Interrupted sheaf pattern: a stem with a paired burr, not noise."""
    le = math.hypot(dx, dy)
    nx = -dy / le
    ny = dx / le
    for j in range(n):
        xx = x + dx * j
        yy = y + dy * j
        line([(xx, yy), (xx + dx * 0.75, yy + dy * 0.75)], col)
        line([(xx, yy), (xx + 0.23 * dx + 2 * nx, yy + 0.23 * dy + 2 * ny), (xx + 3 * nx, yy + 3 * ny)], hi)
        line([(xx + 0.4 * dx, yy + 0.4 * dy), (xx + 0.72 * dx - 2 * nx, yy + 0.72 * dy - 2 * ny)], col)


def bone_key(x, y):
    """Near-rank death mask, a keyed pixel cluster for each socket. Broken
    molars and shifted jaw, no living upper lip or button nose."""
    stamp(
        x,
        y,
        """
........sssmmm...mmmm....
.....sssmmmllmmmmmmmmmss.
....ssmmmllllllmmmllllmss
...ssmmllllllllmllllllmms
...smmlllllpppllllllllmms
..ssmmllllmmmllllpppllmm.
..ssmmllmmmmmsllllllmmmss
..ssmmlmmsdddsmlllmmdddss
..ssmmmsddddddmllmsddddd.
..dssmmsddddddmllsdddedd.
...dsmmmsdeeddmllsddddds.
...dssmmssdddsmlmmssddsm.
....ssmllmmmmlmsmmllllms.
....dsmllllllmsdsmlllmms.
....dssmmmlllssdsmlmmms..
.....dssmsmllsdddsmmssd..
......dsddsmmlmmmlmsdsd..
......dsddsmmmllmmmsds...
......dssdsmlplplplsds...
.......dsssdlslslslsd....
........dsmddddddddd.....
.........dsmmlsmlsls.....
..........dsmmmmlms......
............dsssss.......""",
        {"d": "271d25", "s": "5f5150", "m": "a18f78", "l": "d4c4a5", "p": "f5e2b7", "e": "f2ad42"},
    )


def toll_marks():
    from cutouts import cut, seam, points

    # Sprung ribs are separated by shadow, never a solid bone breastplate.
    for j in range(4):
        yy = 138 + j * 5
        seam("473b3d", f"{190 + j} {yy} 202 {yy + 5} 206 {yy + 5} {219 - j} {yy - 2}", 2)
        seam("bbaf96", f"{191 + j} {yy + 3} 201 {yy + 7} 203 {yy + 7}")
        seam("d8c9a5", f"209 {yy + 4} {217 - j} {yy}")
    bone_key(207, 98)
    seam("786457", "203 94 207 88 215 83 221 82")
    seam("d6c2a2", "206 91 209 87 214 84")
    seam("564549", "226 87 228 91 229 95")
    oval(226, 95, 1, 1, "d8b99a")
    seam("85695f", "220 97 222 98 224 101")
    # Mail at the nape, behind an oxblood collar. Rimmed worn pauldron flutes.
    mail(points("198 102 205 102 207 110 206 119 200 124 194 122 196 115"), "3e3236", "75675e", "ae987d")
    cut("83313b", "191 127 200 124 206 125 211 122 209 126 200 130 194 130")
    seam("d99559", "192 132 197 133 206 131 213 126")
    embossed(196, 131, 2.6, -0.63, 6, "bc815b", "dfb27c")
    for xx, yy in [(217, 122), (221, 120), (225, 119)]:
        seam("695a51", f"{xx} {yy} {xx + 2} {yy + 6} {xx + 7} {yy + 10}")
        seam("c1ad8a", f"{xx + 1} {yy} {xx + 4} {yy + 6}")
    # A real belt over the hip, loop rings, and return of the sword sling.
    seam("322a30", "184 172 194 176 202 176 215 171", 2)
    seam("917753", "185 170 196 173 207 172 214 169", 2)
    seam("d6b685", "196 171 201 171 202 175 196 176 196 171")
    seam("ebcd98", "200 173 203 172")
    mail(points("185 178 194 180 205 178 204 182 196 184 184 183"), "392d32", "796a60", "a79a83")
    # Feathered shell engraved around the hand reliquary, right edge hot.
    for i in range(7):
        yy = 145 + i * 4
        xx = 162 + max(0, i - 4)
        line([(xx, yy), (xx + 1, yy + 2), (xx + 3, yy + 3)], "be9974")
        xx = 189 - max(0, i - 4) * 1.5
        line([(xx, yy), (xx - 2, yy + 3)], "c8a579")
    seam("e4c6a2", "172 168 174 166 175 163")
    seam("6f5752", "171 154 172 158")
    seam("766157", "176 149 176 155")
    seam("aa8963", "174 181 178 179 182 175")
    # Turned gilt hem, with little losses along the red edge. The greave has
    # a gilt hinge and a shadow cast by the next lame, not a global shine.
    embossed(176, 211, 1.8, -1.05, 8, "ab7856", "c58c61")


def toll_greave():
    from cutouts import seam

    for j in range(4):
        xx = 185 - j
        yy = 237 + 5 * j
        seam("51494b", f"{xx - 4} {yy} {xx + 2} {yy + 1} {xx + 8} {yy - 2}")
        seam("b7a68c", f"{xx + 2} {yy + 2} {xx + 7} {yy}")
    oval(178, 262, 1.4, 1.2, "ddc7a1")
    seam("ae9b83", "164 276 170 274 173 274")
    seam("453838", "172 273 174 277")


def helm_marks():
    from cutouts import cut, seam, points

    # Low visor shows just the lid and cheek of a tired person watching the fire.
    cut("634d48", "173 173 181 169 194 167 193 170 183 173 177 176")
    seam("e1ac77", "181 170 186 169 190 169")
    seam("b0b6ae", "153 166 158 164 164 164")
    seam("48505b", "155 166 161 165 165 165")
    mail(
        points("147 169 151 172 160 172 166 176 172 183 176 185 174 189 159 185 151 184 147 179"),
        "343b46",
        "6e7174",
        "9a9994",
    )
    seam("a18e74", "146 175 151 179 160 181 168 186 173 186")
    seam("4d4446", "155 152 157 155 161 154")
    seam("b9b6a4", "153 155 156 152")
    # Two scalloped steel eyebrows. Crests on the shadow side stay unlit.
    for j in range(6):
        xx = 157 + j * 5
        yy = 168 - max(0, j - 2) * 1.5
        line([(xx, yy), (xx + 1, yy - 2), (xx + 3, yy - 2)], "a7a69c")
        line([(xx + 1, yy - 1), (xx + 2, yy - 1)], "555a61")
    oval(159, 171, 2.3, 2.2, "554a46")
    oval(159, 170, 1.3, 1.3, "caba9e")
    seam("795f53", "183 184 186 183 189 179")


def fur_marks():
    from cutouts import cut, seam

    # Fur grows from several seams, pointing out along the grain of the collar.
    for xx, yy, sgn in [
        (139, 197, -1),
        (145, 192, -1),
        (152, 186, -1),
        (158, 186, -1),
        (165, 190, 1),
        (173, 187, 1),
        (179, 191, 1),
        (146, 203, -1),
        (154, 200, 1),
        (164, 199, 1),
        (174, 201, 1),
    ]:
        for j in range(3):
            x = xx + j * 2
            y = yy + j % 2
            line([(x, y), (x + sgn * 2, y + 1), (x + sgn * 3, y + 4)], ["b29d85", "8e816f", "605d58"][j])


def elbow_marks():
    from cutouts import points, seam

    mail(points("171 207 182 202 187 209 190 215 181 219 174 216"), "38404b", "71737a", "9e9a8f")


def sling_marks():
    from cutouts import cut, seam

    cut("82644d", "139 204 144 203 152 214 168 226 166 232 151 219")
    seam("b39063", "144 205 153 216 165 226")
    seam("483e3f", "152 219 167 231")
    seam("d7b67f", "151 213 155 210 160 215 156 219 151 214")


def lame_marks():
    from cutouts import seam

    for j in range(3):
        xx = 193 + j * 4
        yy = 223 + j * 2
        seam("5a5050", f"{xx - 3} {yy - 3} {xx} {yy + 2} {xx + 3} {yy + 2}")


def hand_marks():
    from cutouts import cut, seam

    seam("ffd5a0", "240 203 245 201 249 201")
    seam("805a49", "241 206 247 205 252 202")
    seam("a5795b", "248 207 254 204")
    # The far hand is bare; a worn leather sleeve bends with that elbow.
    cut("665957", "190 198 194 197 202 206 208 211 220 211 211 215 205 214 196 208")
    cut("a28c78", "200 211 204 212 211 216 221 215 214 218 207 218")
    seam("c49269", "225 214 232 211 234 211")
    seam("52474b", "197 207 199 212 204 215")
    seam("76543e", "241 210 245 210 248 208")


def shoe_marks():
    from cutouts import cut, seam

    for j in range(4):
        x = 233 + j * 3
        y = 257 + j * 3.65
        line([(x - 2, y + 1), (x + 1, y), (x + 4, y - 2)], "564c48")
        line([(x + 2, y), (x + 4, y - 1)], "b19a77")
    cut("6a5346", "247 273 250 270 254 273 257 275 266 276 265 279 253 279")
    seam("be905d", "253 273 258 275 264 275")
    seam("8a6851", "262 280 266 278 271 278 272 280")
    seam("b58c65", "232 287 235 287 238 289")


def glove_marks():
    from cutouts import seam

    # Vambrace and glove are distinct. Red hot lip, cold undersides.
    for xx, yy in [(206, 232), (211, 231), (217, 229), (223, 227), (230, 224)]:
        seam("504749", f"{xx - 1} {yy} {xx + 1} {yy + 4} {xx + 4} {yy + 5}")
        seam("d0a780", f"{xx} {yy} {xx + 2} {yy + 3}")
    seam("b77851", "237 222 242 221 247 218")


def shin_marks():
    from cutouts import seam

    for j in range(4):
        yy = 249 + j * 6
        xx = 212 + (j > 1)
        seam("494b53", f"{xx - 2} {yy} {xx + 2} {yy + 2} {xx + 10} {yy - 1}")
        seam("ba9b79", f"{xx + 4} {yy + 2} {xx + 10} {yy}")
    seam("735e52", "208 239 214 242 225 240", 2)
    oval(216, 242, 1.4, 1.2, "cfb18c")


def hem_marks():
    from cutouts import seam

    embossed(113, 270, 3.1, -0.42, 10, "965f4d", "b78462")
    seam("73534a", "149 244 155 237 159 226")
    seam("aa6c4e", "150 244 155 239 157 234")
    seam("cba17b", "134 221 139 220 143 214")
