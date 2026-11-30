"""Deciduous crowns: rounded overhead fans alternating with open sprays.
Only overlapping leaves make the silhouette; unpainted forks show the sky.
"""

from studio import *


# A swept lens has rounded cheeks but pointed ends. Sample once; all stamps
# are drawn on the same display grid regardless of perspective.
LENS = [
    (cos(2 * pi * i / 14), sin(2 * pi * i / 14) * (0.73 + 0.27 * (1 - abs(cos(2 * pi * i / 14)))))
    for i in range(14)
]


def blade(mx, my, rx, ry, tilt, c):
    poly([(mx + rx * u, my + rx * u * tilt + ry * v) for u, v in LENS], c)


def crown(tips, leaf, hearth):
    # Each spur branches into several irregular domes; within a dome the
    # rounded little elm leaves share one dark underside. Keep the light on
    # the source side of the whole volume, not on every little leaf.
    for ax, ay, r, a in tips:
        xdir = 1 if ax < 320 else -1
        cold = rgb("a1bdc9" if hearth else "b1a28a")
        warm = rgb("df8953" if hearth else "d4a86c")
        if hearth:
            hot = math.exp(-(((ax - 341) / 210) ** 2) - ((ay - 265) / 147) ** 2)
            rcol = mix(cold, warm, min(1, 0.07 + hot * 3.1))
            dy = min(0.74, -0.69 + hot * 3)
        else:
            rcol = warm
            dy = -0.74
        in_light = U(0.58, 1) if cos(a) * xdir + dy * sin(a) > 0.16 else U(0.28, 0.70)
        colors = [
            mix("151923", leaf, 0.23),
            mix("242432", leaf, 0.63),
            mix(leaf, rcol, 0.13) * (0.83 + 0.20 * in_light),
            mix(leaf, rcol, 0.20 + 0.49 * in_light),
        ]
        for j in range(ri(4, 7)):
            s = a + U(-1.85, 1.85)
            reach = r * U(0.42, 1.32)
            ex = ax + cos(s) * reach
            ey = ay + sin(s) * reach * 0.70
            bx = ax + cos(s + 0.35) * reach * 0.54
            by = ay + sin(s + 0.35) * reach * 0.42
            line([(ax, ay), (bx, by), (ex, ey)], colors[0])
            w = r * U(0.26, 0.51)
            h = w * U(0.56, 0.90)
            tw = U(-0.43, 0.43)
            # A few bunches trail from the stem; a minority of them remain
            # isolated. Internal leaf contours disappear into shared values.
            glints = []
            for k in range(ri(13, 22)):
                t = U(-pi, pi)
                p = U(0.12, 1) ** 0.57
                u = cos(t) * p
                v = sin(t) * p
                xx = ex + w * u
                yy = ey + h * v + u * w * tw
                lx = U(0.25, 0.54) * w + 1.1
                ly = lx * U(0.43, 0.76)
                sl = tw + U(-0.55, 0.55)
                rr = ri(0, 9)
                l = xdir * u * 0.60 + dy * v + 0.20 * (1 - p) + U(-0.25, 0.25)

                if l > 0.55 and rr % 3 == 0 and in_light > 0.53:
                    glints.append((xx, yy, lx, ly, sl))

                base = 0 if l < -0.17 else 1 if l < 0.50 else 2
                blade(xx, yy, lx, ly, sl, colors[base])
                if l > 0.20 and rr > 1:
                    blade(
                        xx + xdir * lx * 0.17,
                        yy + dy * ly * 0.36,
                        lx * 0.72,
                        ly * 0.58,
                        sl,
                        colors[min(3, base + 1)] if l > 0.63 else colors[2],
                    )
                if l > 0.98:
                    line(
                        [(xx, yy - ly * 0.66), (xx + xdir * lx * 0.5, yy - ly * 0.66 + sl * xdir * lx * 0.5)],
                        mix(colors[3], rcol, 0.34),
                    )
            # The outermost leaves overlap those below. Redraw just their
            # curled lit margins; don't outline the dark side of every leaf.
            for xx, yy, lx, ly, sl in glints[-4:]:
                blade(xx + xdir * lx * 0.22, yy + dy * ly * 0.54, lx * 0.77, max(1, ly * 0.46), sl, colors[3])
                line(
                    [
                        (xx + xdir * lx * 0.40, yy + dy * ly * 0.79),
                        (xx + xdir * lx * 0.73, yy + dy * ly * 0.63 + xdir * lx * 0.28 * sl),
                    ],
                    mix(colors[3], rcol, 0.28),
                )
            # Narrow paired leaves escape the canopy at branch tips; no
            # texture is drawn in the unlit hollow behind a flower of leaves.
            for k in range(ri(2, 5)):
                t = U(-pi, pi)
                vx = cos(t)
                vy = sin(t)
                sx = ex + w * vx * 0.82
                sy = ey + h * vy * 0.91 + tw * w * vx * 0.7
                dx = vx * w * 0.86
                rise = vy * h * 0.73
                line([(sx, sy), (sx + dx, sy + rise)], colors[1])
                for n in range(3):
                    px = sx + dx * n / 3
                    py = sy + rise * n / 3
                    st = 1 if n % 2 else -1
                    rr = U(1.1, 2.4)
                    blade(
                        px + vx * rr,
                        py + st,
                        rr,
                        rr * 0.55,
                        0.33 * st * vx,
                        colors[2 if vx * xdir + vy * dy > 0 else 1],
                    )
