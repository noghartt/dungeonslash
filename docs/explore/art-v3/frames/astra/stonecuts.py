"""Site-specific relief. Attach marks to spring stones, tidal ledges and
burial slabs. A blank field between groups matters as much as an engraved one.
"""

from studio import *


def tidepier(x, y, w, h, front):
    # Three stiff-leaf crochets hugging a capital. Relief is shallow; the
    # leaf tips bend back into the light and the shadows connect at its base.
    for side in [-1, 1]:
        for k in range(3):
            xx = x + side * w * (k * 0.29 + 0.09)
            yy = y + w * (0.52 - k * 0.07)
            sw = w * 0.18
            poly(
                [
                    (xx, yy + w * 0.21),
                    (xx + side * sw * 0.3, yy),
                    (xx + side * sw * 0.1, yy - w * 0.23),
                    (xx + side * sw, yy - w * 0.31),
                    (xx + side * sw * 1.26, yy - 0.17 * w),
                    (xx + side * sw * 0.83, yy - w * 0.20),
                    (xx + side * sw, yy),
                    (xx + side * sw * 0.33, yy + w * 0.22),
                ],
                "547368" if front else "738b7a",
            )
            line(
                [(xx + side * sw * 0.42, yy + w * 0.1), (xx + side * sw * 0.78, yy - w * 0.08)],
                "718c7a" if front else "90a38c",
            )
    # Green and umber deposits accumulate *below* a past tide line in the
    # grooves, not on the crown of the pier. One barnacle opens onto a dark mouth.
    yy = y + h
    factor = 0.72 if front else 0.95
    for k in range(3):
        l = x - w * 0.91 + k * w * 0.6
        z = yy + k % 2
        line([(l, z), (l + w * 0.37, z), (l + w * 0.42, z + 1)], rgb("8a8368") * factor, max(1, w * 0.067))
        line([(l + 2, z + 2), (l + w * 0.37, z + 2)], rgb("495b4e") * factor, max(1, w * 0.06))
        for j in range(4):
            xx = l + j * w * 0.105
            le = U(0.6, w * 0.44)
            poly(
                [(xx, z + 2), (xx + w * 0.1, z + 2), (xx + w * 0.09, z + le), (xx + 1, z + le * 1.2)],
                rgb(R.choice(["556952", "475a4b", "70806a"])) * factor,
            )
    for j in range(max(2, int(w * 0.62))):
        xx = x + U(-0.7, 0.64) * w
        py = yy + U(0.18, 0.72) * w
        rx = U(1, 2.1) * (w / 25) ** 0.44
        poly(
            [
                (xx - rx, py + 1),
                (xx - rx * 0.5, py - rx),
                (xx + 0.3 * rx, py - rx * 1.3),
                (xx + rx, py),
                (xx + 0.7 * rx, py + 1),
            ],
            rgb("778573") * factor,
        )
        line([(xx, py), (xx + 0.4 * rx, py)], rgb("384f49") * factor)


def rafts():
    # Floating bogbean in drifts; horizontal upper glint and a notch in the
    # broad leaves. The centre channel remains navigable and unpatterned.
    for cx, cy, sz in [
        (76, 317, 1),
        (114, 324, 1),
        (510, 276, 0.60),
        (547, 281, 0.60),
        (539, 328, 1.3),
        (477, 337, 0.85),
        (216, 286, 0.60),
        (263, 265, 0.38),
    ]:
        for j in range(int(12 * sz) + 3):
            xx = cx + U(-26, 26) * sz
            yy = cy + U(-5, 5) * sz
            w = U(2, 8) * sz
            h = max(1, w * 0.34)
            col = R.choice(["435e50", "42584c", "596e50"])
            poly(
                [
                    (xx - w, yy),
                    (xx - w * 0.5, yy - h),
                    (xx + w * 0.25, yy - h),
                    (xx + w, yy),
                    (xx + w * 0.5, yy + h * 0.65),
                    (xx, yy),
                    (xx - w * 0.1, yy + h * 0.7),
                    (xx - w * 0.62, yy + h * 0.6),
                ],
                col,
            )
            if j % 3 == 1:
                line([(xx - w * 0.46, yy - h), (xx + w * 0.18, yy - h)], "788563")
        if sz > 0.75:
            for j in range(4):
                xx = cx + U(-16, 13)
                yy = cy + U(-4, 2)
                hh = U(7, 17) * sz
                poly(
                    [
                        (xx - 1, yy),
                        (xx - 1, yy - hh * 0.67),
                        (xx - 4, yy - hh),
                        (xx, yy - hh * 0.63),
                        (xx + 1, yy),
                    ],
                    "51654f",
                )


def ledger(vx, hy):
    # Flush memorial tablets in the walking plane. P is a local perspective
    # transform, so even the little engraved joints narrow away from you.
    for x, y, w, h in [(328, 318, 44, 13), (305, 274, 29, 8), (359, 241, 18, 5), (375, 215, 9, 3)]:

        def p(u, v):
            t = (y + v * h - hy) / (y - hy)
            return vx + (x + u * w - vx) * t, y + v * h

        def P(ps):
            return [p(u, v) for u, v in ps]

        shape = [(-1, -0.55), (-0.84, -1), (0.84, -1), (1, -0.55), (1, 0.58), (0.84, 1), (-0.84, 1), (-1, 0.58)]
        poly(P(shape), "43414b")
        line(P(shape + [shape[0]]), "726b6e", max(1, h * 0.12))
        line(P([(-0.78, 0.73), (0.73, 0.73), (0.86, 0.36)]), "8c837e")
        line(P([(-0.83, -0.64), (0.75, -0.64)]), "333540")
        # An engraving of the missing hand with cuffs and separate phalanges.
        poly(
            P(
                [
                    (-0.13, 0.51),
                    (-0.19, 0.03),
                    (-0.32, -0.18),
                    (-0.30, -0.28),
                    (-0.14, -0.18),
                    (-0.19, -0.53),
                    (-0.12, -0.54),
                    (-0.06, -0.29),
                    (-0.04, -0.64),
                    (0.04, -0.64),
                    (0.05, -0.25),
                    (0.13, -0.54),
                    (0.2, -0.51),
                    (0.15, -0.20),
                    (0.24, -0.40),
                    (0.29, -0.35),
                    (0.19, 0.06),
                    (0.09, 0.24),
                    (0.12, 0.50),
                ]
            ),
            "8f8781",
        )
        line(P([(-0.15, 0.29), (0.13, 0.29)]), "393946")
        for s in [-1, 1]:
            for j in range(3):
                u = s * (0.47 + j * 0.1)
                line(P([(u, -0.17), (u - 0.03, 0.20)]), "887d77")


def tapers(x, y, s):
    # Wall bracket ends in a cinquefoil drip pan. Wicks overlap the window
    # light but are locally brighter, a second depth cue for the combatants.
    c = "7e6b59"
    limb((x, y), (x, y - 32 * s), 2 * s, 1.5 * s, c, True)
    for j in [-1, 1]:
        cord([(x, y - 17 * s), (x + j * 7 * s, y - 20 * s), (x + j * 10 * s, y - 28 * s)], c, "41373f", s)
        line([(x + j * 13 * s, y - 28 * s), (x + j * 7 * s, y - 28 * s)], "ad9476", s)
        candle(x + j * 10 * s, y - 30 * s, s * 0.65)
    candle(x, y - 32 * s, s * 0.74)
    orb(x, y - 8 * s, 2.4 * s, 3 * s, "9c8368", True)
    poly([(x - 5 * s, y), (x, y - 5 * s), (x + 5 * s, y)], "66574f")
