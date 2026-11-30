"""The same rock forms the stage, wall foundation and first switchback.
Coordinates are intentionally linked from cliff toe to parapet, so fog can
remove all the surface marks without disconnecting the keep from its hill.
"""

from studio import *
from cutouts import cut, seam


def headland():
    # Descending castellated embankment and fallen rock. A muted violet cliff
    # turns its western face towards the salmon moon. Each scar has one bed.
    cut(
        "514651",
        "216 211 250 196 282 191 307 179 321 177 334 165 349 159 359 148 377 139 391 127 422 128 441 137 458 141 464 150 486 156 489 162 505 170 544 184 582 194 608 210 608 226 211 226",
    )
    cut(
        "806979",
        "241 205 274 195 305 182 316 181 332 169 346 164 356 154 363 153 371 142 393 131 406 132 396 143 383 149 372 162 359 166 350 178 330 182 317 192 289 196",
    )
    cut(
        "635360",
        "317 192 341 179 353 175 363 159 377 155 385 146 406 138 434 140 449 144 461 155 454 158 442 153 417 151 409 159 386 168 372 181 353 184 346 193",
    )
    for j in range(18):
        xx = 299 + j * 8
        yy = 183 - max(0, 1 - abs(xx - 398) / 108) * 35 + U(1, 8)
        w = U(5, 13)
        c = R.choice(["705c6b", "5d505d", "88707c"])
        poly(
            [
                (xx - w, yy + 4),
                (xx - 2, yy - 1),
                (xx + w, yy - 3),
                (xx + w - 4, yy + 1),
                (xx + 2, yy + 2),
                (xx - 5, yy + 8),
            ],
            c,
        )
        if j % 3 == 1:
            line([(xx, yy), (xx + w - 2, yy - 2)], "997d82")
    # West wall continues up from the switchbacks. Two planes, irregular top course.
    cut(
        "534652",
        "299 178 320 168 322 162 334 157 336 153 358 145 370 138 382 139 389 145 384 151 367 154 349 162 338 163 322 172 321 176 305 182 295 182",
    )
    seam("a38384", "300 177 319 168 323 162 333 158 338 154 357 146 370 139")
    for j in range(12):
        xx = 312 + j * 4.6
        yy = 173 - j * 2.15
        line([(xx, yy), (xx, yy - 3)], "645363", 2)
    # Old road wraps around the toe: one vanishing ribbon, not a separate chunk of ridge.
    seam(
        "9a7b7e",
        "389 147 380 154 363 160 345 171 330 176 338 178 354 177 360 178 348 185 326 190 311 196 306 198",
        2,
    )
    seam("755d6b", "336 179 353 178 356 179")
    # The nave's irregular long silhouette. A lit west gable and punched windows.
    cut(
        "4a4352",
        "350 150 352 126 368 119 373 104 385 100 397 109 411 109 433 116 442 124 446 141 428 146 399 148 378 148 364 153",
    )
    cut("786578", "350 150 353 128 368 122 374 113 383 107 389 115 387 144 373 146")
    cut("604f62", "374 112 383 101 397 111 431 119 434 124 390 119 383 109")
    seam("a2898a", "354 127 366 121 375 112 382 104")
    for xx, yy in [(359, 132), (368, 129), (377, 122), (392, 124), (401, 122), (410, 125), (419, 125)]:
        poly([(xx - 2, yy + 9), (xx - 2, yy), (xx, yy - 3), (xx + 2, yy), (xx + 2, yy + 9)], "3c3844")
        line([(xx - 3, yy + 1), (xx - 3, yy + 8)], "8d7380")

    def bastion(xx, ground, wide, ht, taper, broken=False):
        w = wide
        t = ground - ht
        co = "514655"
        poly(
            [
                (xx - w, ground + 3),
                (xx - w + 1, t),
                (xx - 1, t - 2),
                (xx + w, t),
                (xx + w, ground - 3),
                (xx + 3, ground),
                (xx - 1, ground + 2),
            ],
            co,
        )
        poly(
            [
                (xx - w, ground + 3),
                (xx - w, t),
                (xx - w * 0.38, t - 2),
                (xx + 1, t),
                (xx, ground),
                (xx - w * 0.55, ground + 3),
            ],
            "796778",
        )
        poly(
            [
                (xx - w, t),
                (xx - w - 2, t - 3),
                (xx - w - 2, t - 6),
                (xx, t - 8),
                (xx + w + 2, t - 6),
                (xx + w + 2, t - 3),
                (xx + w, t + 1),
                (xx, t - 1),
            ],
            "574957",
        )
        line([(xx - w - 2, t - 5), (xx, t - 7), (xx + w, t - 6)], "a28a90")
        if broken:
            for j in range(5):
                a = xx - w + j * w * 0.46
                hh = [5, 4, 9, 14, 8][j]
                poly([(a, t - 6), (a, t - 6 - hh), (a + 2, t - 7 - hh), (a + 3, t - 6)], "645868")
            line([(xx + w * 0.48, t - 18), (xx + w * 0.48, t - 26)], "4b4351")
            line([(xx + w * 0.48, t - 25), (xx + w * 0.48 + 5, t - 26)], "675061")
        else:
            poly(
                [
                    (xx - w - 2, t - 7),
                    (xx - w * 0.49, t - 11),
                    (xx + 1, t - taper),
                    (xx + w * 0.54, t - 11),
                    (xx + w + 2, t - 7),
                ],
                "493d4d",
            )
            poly([(xx - w - 2, t - 7), (xx + 1, t - taper), (xx - 1, t - 10)], "81687a")
            line([(xx + 1, t - taper), (xx + 1, t - taper - 4)], "514654")
        # Group the stone cuts at corners and clustered under the machicolations.
        for j in range(max(3, int(ht / 4))):
            yy = t + 2 + j * 3
            u = xx - w + (j % 3) * 1.7
            line([(u, yy), (u + U(1, w * 0.60), yy)], R.choice(["8d7985", "695767", "635767"]))
        for q in [-0.55, 0.23, 0.60]:
            px = xx + q * w
            yp = t + 7 + (q > 0)
            poly([(px - 1, yp + 7), (px - 1, yp), (px, yp - 2), (px + 1, yp), (px + 1, yp + 7)], "3b3442")
        for q in [-0.72, 0.56]:
            px = xx + q * w
            poly(
                [
                    (px - 1, ground),
                    (px, t + ht * 0.45),
                    (px + 1, t + ht * 0.45),
                    (px + 2, ground - 7),
                    (px + 4, ground),
                ],
                "625564",
            )
            line([(px - 1, ground - 2), (px, t + ht * 0.54)], "95808b")

    bastion(447, 144, 5, 28, 19)
    bastion(426, 141, 8, 45, 27)
    bastion(401, 137, 11, 72, 0, True)
    bastion(378, 145, 5, 45, 27)
    bastion(360, 151, 6, 25, 20)
    # Sunken gate at the foundation and two freestanding buttress teeth.
    cut("594a58", "378 149 379 139 385 135 394 134 400 140 400 148 392 150")
    cut("322f3b", "383 150 383 142 387 138 390 137 394 142 394 149")
    seam("aa8689", "381 148 381 141 386 137")
    line([(389, 143), (389, 147)], "c8866e")
    for x, y in [(369, 151), (413, 145), (437, 145)]:
        poly(
            [
                (x - 3, y + 3),
                (x - 2, y - 7),
                (x + 1, y - 18),
                (x + 3, y - 18),
                (x + 3, y - 6),
                (x + 6, y - 1),
                (x + 6, y + 1),
            ],
            "504756",
        )
        line([(x - 2, y), (x + 1, y - 13)], "84717d")
