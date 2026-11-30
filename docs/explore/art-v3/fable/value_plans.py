#!/usr/bin/env python3
"""Value plans for six hero compositions (art v3, fable report §4), drawn from scratch with the master palette.

Not game art: 320x180 composition thumbnails (half the 640x360 frame) that fix, per shot, the horizon, the near
frame, the focal light, the scale cue and the backdrop. Every pixel is a colour of src/render/pixel/palette.ts.
Run:  python3 value_plans.py   (needs Pillow + numpy)  ->  value-plans.png, dither-hatch.png, value-plans.txt
"""
import math, os
import numpy as np
from PIL import Image, ImageDraw

RAMPS = {
    'stone': '050408 0b0a10 13111a 1c1a25 272432 353141 46414f 5a5462 736c78 8f8892 aea7aa',
    'bone': '2e2620 4a3e31 6b5c47 8d7c60 ae9e7c cbbd98 e4d9b8 f5efda',
    'blood': '140306 260509 3e080f 5c0c14 7e121a a11b1f c42f27 e2543c',
    'rust': '150d0a 24160f 382216 4f301d 6a4126 875531 a66c3d c38a52',
    'gold': '2a1406 4f240a 7a3a0e a65514 cf7a1c eba52e f8cf58 fff0a8',
    'sick': '0b130c 142116 22331d 374a25 52652c 748235 9da347 c9c867',
    'violet': '120a1a 21122e 341b45 4b275e 663879 874f96 ab72b4',
    'teal': '08141a 0f2429 17373a 22504f 337066 4e967f 7cbfa0 b8e6cc',
    'night': '06070f 0c1020 141b31 1e2943 2a3a57 3a4d6b 506682 6d849b 93a8b8 c4d3d8',
}
P = {k: [tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) for h in v.split()] for k, v in RAMPS.items()}
W, H = 320, 180
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


def bayer(x, y):
    return (BAYER[y & 3][x & 3] + 0.5) / 16


def hatch(x, y):
    """Diagonal line threshold, period 4: the engraved alternative to the Bayer checker (rule v3 #25)."""
    return (((x + y) & 3) + 0.5) / 4


def grad(im, box, ramp, a, b, vertical=True, th=hatch, mask=None):
    """Fill box with ramp steps a -> b (floats), ordered-dithered between neighbouring steps."""
    x0, y0, x1, y1 = box
    px = im.load()
    for y in range(max(0, y0), min(H, y1)):
        for x in range(max(0, x0), min(W, x1)):
            if mask is not None and not mask(x, y):
                continue
            t = (y - y0) / max(1, y1 - y0 - 1) if vertical else (x - x0) / max(1, x1 - x0 - 1)
            v = a + (b - a) * t
            i = int(math.floor(v))
            i += 1 if (v - i) > th(x, y) else 0
            px[x, y] = P[ramp][max(0, min(len(P[ramp]) - 1, i))]


def new(c):
    im = Image.new('RGB', (W, H), c)
    return im, ImageDraw.Draw(im)


def arch_mask(cx, top, half, spring, foot=H):
    """Pointed-arch opening: True inside."""
    def inside(x, y):
        if y >= foot or abs(x - cx) > half:
            return False
        if y >= spring:
            return True
        # two arcs centred on the opposite springing points
        r = 2 * half
        return (x - (cx - half)) ** 2 + (y - spring) ** 2 <= r * r and (x - (cx + half)) ** 2 + (y - spring) ** 2 <= r * r and y >= top
    return inside


def frame_outside(im, inside, dark, rim=None):
    px = im.load()
    for y in range(H):
        for x in range(W):
            if not inside(x, y):
                px[x, y] = dark
            elif rim and (not inside(x + 1, y) or not inside(x - 1, y) or not inside(x, y - 1)):
                px[x, y] = rim


def flame(d, x, y, big=False):
    d.point((x, y), P['gold'][7])
    d.point((x, y + 1), P['gold'][5])
    if big:
        d.point((x, y - 1), P['gold'][6]); d.point((x - 1, y + 1), P['gold'][4]); d.point((x + 1, y + 1), P['gold'][4])


def ossuary_well():
    """O1 The Charnel Well: seen from the mouth of a 1-unit tunnel into a 3-unit shaft; moon through an oculus."""
    n, s, b = P['night'], P['stone'], P['bone']
    im, d = new(n[2])
    grad(im, (0, 0, W, 140), 'night', 2.2, 4.4)                      # far wall: lighter toward the floor of the shaft
    for y in range(26, 138, 7):                                       # skull courses: one-step bands, no texture
        d.line((40, y, 280, y), n[2] if (y // 7) % 3 else n[3])
    for i, y in enumerate((44, 78, 112)):                             # three ledges, candles shrink with height
        d.line((48, y, 272, y), n[5])
        for x in range(56 + 9 * i, 270, 22 - 4 * i):
            if abs(x - 160) > 34:
                flame(d, x, y - 2, big=i == 2)
    d.polygon([(0, 140), (W, 140), (W, H), (0, H)], n[2])             # floor
    d.ellipse((92, 132, 228, 158), n[4]); d.ellipse((116, 137, 204, 153), n[6])   # cold pool where the shaft lands
    grad(im, (118, 14, 202, 140), 'night', 6.4, 5.2, mask=lambda x, y: abs(x - 160) < 26 + (y - 14) * 0.13)   # shaft
    d.ellipse((126, 6, 194, 22), n[8]); d.ellipse((150, 9, 170, 19), b[7])         # oculus and the moon in it
    d.polygon([(132, 150), (160, 104), (188, 150)], b[3]); d.polygon([(160, 104), (188, 150), (166, 150)], b[1])
    d.line((133, 149, 160, 105), b[6])                                # bone pyramid, moon-lit edge
    d.line((160, 20, 160, 52), s[1])                                  # bone chandelier, a dark shape in the shaft
    d.polygon([(140, 60), (160, 50), (180, 60), (172, 70), (148, 70)], s[1])
    for x in (142, 151, 160, 169, 178):
        flame(d, x, 57)
    d.rectangle((231, 126, 233, 139), s[0]); d.point((232, 124), s[0])            # scale cue: a figure on the far side
    frame_outside(im, arch_mask(160, 4, 118, 96, foot=176), s[1], rim=P['rust'][2])
    d.rectangle((0, 170, W, H), s[0]); d.polygon([(0, 176), (60, 150), (86, 176)], s[0])  # sill + toppled lid
    return im


def ossuary_gallery():
    """O2 The Long Gallery: fourteen cells of loculi, a candle rhythm, a moonlit door at the vanishing point."""
    n, s = P['night'], P['stone']
    im, d = new(n[1])
    vx, vy = 160, 84
    for k in range(9, 0, -1):                                         # depth slabs: each further one a step LIGHTER
        t = k / 9
        x0, x1 = vx - 150 * t - 10, vx + 150 * t + 10
        y0, y1 = vy - 70 * t - 8, vy + 86 * t + 10
        c = n[min(6, 1 + (9 - k) // 2 + 1)]
        d.rectangle((x0, y0, x1, y1), c)
        d.rectangle((x0 + 2, y0 + 2, x1 - 2, y1 - 2), n[max(1, min(5, (9 - k) // 2 + 1))])
    d.rectangle((151, 70, 169, 98), n[8]); d.rectangle((154, 73, 166, 98), P['bone'][6])       # the lit door
    d.rectangle((159, 86, 161, 97), s[0]); d.point((160, 84), s[0])                              # a figure crossing it
    for k in range(1, 9):                                             # candles alternate sides, converge
        t = k / 9
        x = vx + (150 * t + 6) * (1 if k % 2 else -1)
        y = vy + 30 * t
        flame(d, int(x), int(y), big=k > 5)
        if k > 3:
            d.ellipse((x - 9 * t - 3, y + 44 * t, x + 9 * t + 3, y + 50 * t + 2), P['rust'][2 + (k > 6)])
    d.polygon([(0, 0), (34, 0), (22, H), (0, H)], s[0]); d.polygon([(W, 0), (W - 30, 0), (W - 20, H), (W, H)], s[0])
    d.polygon([(0, H), (0, 138), (92, 160), (70, H)], s[1]); d.line((0, 138, 92, 160), P['rust'][3])   # coffin lid
    for y in range(0, 70, 5):
        d.rectangle((282, y, 284, y + 3), s[0])                       # hanging chain
    return im


def cathedral_nave():
    """C1 The Nave of Glass: the walls are glass; crimson light lies on the floor in lancet shapes."""
    s, bl, v, g = P['stone'], P['blood'], P['violet'], P['gold']
    im, d = new(v[0])
    vx, vy = 160, 118                                                 # gaze pitched up: horizon 2/3 down
    grad(im, (0, 0, W, vy), 'violet', 0.6, 2.2)
    for side in (-1, 1):
        for k in range(8, 0, -1):
            t = k / 8
            xa, xb = vx + side * (156 * t + 4), vx + side * (156 * (k - 0.55) / 8 + 4)
            top, base = vy - 150 * t, vy + 20 * t
            d.polygon([(xa, top), (xb, vy - 150 * (k - 0.55) / 8), (xb, vy + 20 * (k - 0.55) / 8), (xa, base)],
                      bl[4 + (k % 2)] if k % 3 else v[4])
            d.line((xa, top - 4, xa, base + 6), s[1], width=max(1, int(3 * t)))      # dark pier between lancets
    d.polygon([(0, H), (W, H), (vx + 18, vy), (vx - 18, vy)], s[2])
    for k in range(1, 7):                                             # light patches on the floor
        t0, t1 = k / 7, (k + 0.5) / 7
        for side in (-1, 1):
            d.polygon([(vx + side * 20 * t0, vy + 58 * t0), (vx + side * 92 * t0, vy + 58 * t0),
                       (vx + side * 92 * t1, vy + 58 * t1), (vx + side * 20 * t1, vy + 58 * t1)], bl[3] if k % 2 else v[2])
    d.ellipse((vx - 20, 60, vx + 20, 100), bl[6]); d.ellipse((vx - 12, 68, vx + 12, 92), g[5]); d.ellipse((vx - 5, 75, vx + 5, 85), v[5])
    for a in range(0, 360, 45):
        d.line((vx, 80, vx + 20 * math.cos(math.radians(a)), 80 + 20 * math.sin(math.radians(a))), s[1])
    d.rectangle((vx - 9, 106, vx + 9, 118), s[1]); flame(d, vx - 6, 103); flame(d, vx + 6, 103)        # altar
    for r in range(3):
        for x in range(vx - 30 - 12 * r, vx + 31 + 12 * r, 6 + 2 * r):
            if abs(x - vx) > 6 + 3 * r:
                d.rectangle((x, 124 + 9 * r, x + 1 + r, 127 + 10 * r), s[0])        # kneeling rows: the scale cue
    d.polygon([(0, 0), (26, 0), (34, H), (0, H)], s[0]); d.polygon([(W, 0), (W - 26, 0), (W - 34, H), (W, H)], s[0])
    d.line((26, 0, 34, H), v[3]); d.line((W - 26, 0, W - 34, H), bl[3])
    d.line((70, 0, 70, 40), s[0]); d.ellipse((66, 40, 74, 50), s[0]); d.point((70, 46), g[5])            # censer
    return im


def abbey_cistern():
    """A1 The Cistern Nave: a forest of columns in black water; the mirror doubles the height."""
    t, s, n = P['teal'], P['stone'], P['night']
    top = Image.new('RGB', (W, 90), t[1]); im = top; d = ImageDraw.Draw(top)
    saved = (globals()['H'])
    globals()['H'] = 90
    grad(top, (0, 0, W, 90), 'teal', 1.2, 3.6)
    d.polygon([(138, 90), (146, 40), (160, 30), (174, 40), (182, 90)], n[7]); d.polygon([(150, 90), (154, 48), (166, 48), (170, 90)], t[7])
    for k in range(1, 7):
        for side in (-1, 1):
            x = 160 + side * (16 + 150 * (k / 6) ** 1.6); w = 1 + int(5 * (k / 6) ** 1.5)
            d.rectangle((x - w, 0, x + w, 90), t[max(0, 3 - k // 2)] if k < 5 else s[1])
            d.line((x - w, 0, x - w, 90), t[min(6, 6 - k // 2)] if side > 0 else t[2])
    d.rectangle((214, 70, 217, 89), s[0]); d.ellipse((213, 66, 218, 71), s[0]); flame(d, 221, 78)    # monk with a taper
    globals()['H'] = saved
    im = Image.new('RGB', (W, H), s[0]); im.paste(top, (0, 0))
    src = top.load(); px = im.load()
    for y in range(90, H):                                            # reflection: mirror about the horizon,
        dy = y - 90                                                   # one step darker, rows broken into dashes
        for x in range(W):
            sx = x + (3 if (dy // 2 + x // 9) % 4 == 0 else 0) - (2 if (dy + x // 13) % 5 == 0 else 0)
            c = src[max(0, min(W - 1, sx)), max(0, 89 - int(dy * 1.0))]
            for ramp in (t, n, s, P['gold']):
                if c in ramp:
                    c = ramp[max(0, ramp.index(c) - 1 - (dy > 50))]
                    break
            px[x, y] = c
    d = ImageDraw.Draw(im)
    for i in range(26):
        x = (i * 53) % W; y = 100 + (i * 29) % 76
        d.line((x, y, x + 5 + i % 7, y), P['sick'][3 + i % 2])        # weed on the water, never noise: short dashes
    frame_outside(im, arch_mask(160, -30, 150, 60, foot=H), s[0], rim=t[2])
    for x in (44, 61, 262):
        d.line((x, 0, x, 30 + x % 23), P['sick'][1])
    return im


def abbey_belfry():
    """A2 The Drowned Belfry: through the broken cloister arcade, a bell tower alone in the sea, a low moon."""
    n, s, b = P['night'], P['stone'], P['bone']
    im, d = new(n[3])
    grad(im, (0, 0, W, 96), 'night', 2.6, 5.6)
    d.ellipse((60, 58, 96, 94), n[7]); d.ellipse((64, 62, 92, 90), b[6]); d.ellipse((70, 66, 80, 74), b[5])
    grad(im, (0, 96, W, H), 'night', 3.4, 1.6)
    for y in range(98, H, 3):                                         # the moon's road on the water
        wdt = 4 + (y - 96) // 5
        for x in range(78 - wdt, 78 + wdt, 3):
            if (x * 7 + y * 3) % 5 < 3:
                d.line((x, y, x + 1 + (y - 96) // 30, y), b[5] if (x + y) % 2 else n[7])
    d.rectangle((150, 34, 170, 96), n[4]); d.rectangle((150, 34, 156, 96), n[6])                # belfry, moon side lit
    d.polygon([(147, 34), (160, 8), (173, 34)], n[3]); d.line((147, 34, 160, 8), n[6]); d.line((160, 8, 160, 2), n[3])
    d.rectangle((155, 44, 165, 56), s[1]); d.point((160, 52), P['teal'][6])
    for y in range(97, 150, 2):                                       # its reflection, broken
        d.line((151 + (y % 4), y, 168 - (y % 3), y), n[2])
    d.polygon([(250, 94), (262, 94), (259, 97), (252, 97)], s[0]); flame(d, 256, 91)             # a boat, the one warm point
    inside = lambda x, y: any(arch_mask(cx, 14, 44, 70, foot=150)(x, y) for cx in (56, 160, 264))
    frame_outside(im, inside, s[1], rim=n[4])
    d.polygon([(0, 150), (W, 150), (W, H), (0, H)], s[0])
    d.polygon([(236, 150), (W, 150), (W, 118), (300, 126), (286, 104), (268, 132)], s[1])           # the fallen bay
    return im


def village_causeway():
    """V1 The Causeway: 60 % sky; the cathedral on its crag stands in the blood moon; the road leads to the gate."""
    s, v, bl, n, g = P['stone'], P['violet'], P['blood'], P['night'], P['gold']
    im, d = new(v[1])
    grad(im, (0, 0, W, 112), 'violet', 0.8, 3.4)
    d.ellipse((176, 20, 252, 96), bl[3]); d.ellipse((180, 24, 248, 92), bl[6]); d.ellipse((196, 40, 216, 56), bl[5]); d.ellipse((222, 62, 236, 74), bl[5])
    d.polygon([(0, 112), (0, 92), (60, 84), (120, 96), (170, 88), (W, 100), (W, 112)], v[3])                 # far hills
    d.polygon([(150, 112), (176, 86), (196, 78), (236, 78), (262, 92), (290, 112)], n[2])                    # the crag
    for x, h, w in ((196, 30, 5), (206, 46, 6), (216, 62, 7), (227, 44, 6), (237, 28, 5)):                   # spires
        d.rectangle((x - w // 2, 78 - h + 12, x + w // 2, 80), s[1]); d.polygon([(x - w // 2 - 1, 78 - h + 12), (x, 78 - h), (x + w // 2 + 1, 78 - h + 12)], s[1])
    d.ellipse((213, 62, 219, 68), bl[7])                              # the rose, lit from inside
    d.polygon([(0, 112), (W, 112), (W, H), (0, H)], n[1])
    for x, w, h in ((24, 22, 14), (52, 16, 20), (74, 26, 12), (104, 18, 16)):                                # hamlet
        d.rectangle((x, 112 - h, x + w, 114), s[2]); d.polygon([(x - 2, 112 - h), (x + w // 2, 112 - h - 9), (x + w + 2, 112 - h)], s[1])
        d.rectangle((x + 4, 112 - h + 5, x + 6, 112 - h + 8), g[5])
    grad(im, (0, 112, W, 126), 'night', 3.2, 1.4)
    pts = [(150, H), (190, H), (176, 150), (150, 136), (162, 124), (170, 116), (166, 116), (154, 124), (138, 136), (156, 150)]
    d.polygon(pts, s[4]); d.line((190, H, 176, 150, 150, 136, 162, 124, 170, 116), s[6])                   # the road, lit lip
    d.rectangle((160, 128, 161, 135), s[0]); flame(d, 164, 131)       # scale cue: the gravedigger and his lantern
    d.polygon([(0, 0), (20, 0), (26, H), (0, H)], s[0]); d.polygon([(W, 0), (W - 18, 0), (W - 28, H), (W, H)], s[0])  # gate posts
    d.line((20, 22, 96, 30), s[0], width=3); d.line((84, 30, 84, 60), s[0]); d.ellipse((79, 60, 89, 72), s[0]); flame(d, 84, 66, big=True)
    return im


PLANS = [('O1 charnel well', ossuary_well), ('O2 long gallery', ossuary_gallery), ('C1 nave of glass', cathedral_nave),
         ('A1 cistern nave', abbey_cistern), ('A2 drowned belfry', abbey_belfry), ('V1 causeway', village_causeway)]


def measure(im):
    a = np.asarray(im).astype(np.float32) / 255
    L = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
    hh, ww = L.shape
    bw, bh = int(ww * .16), int(hh * .16)
    m = np.zeros_like(L, bool); m[:bh] = m[-bh:] = True; m[:, :bw] = m[:, -bw:] = True
    fw, fh = ww // 5, hh // 5
    ii = np.cumsum(np.cumsum(np.pad(L, ((1, 0), (1, 0))), 0), 1)
    box = (ii[fh:, fw:] - ii[:-fh, fw:] - ii[fh:, :-fw] + ii[:-fh, :-fw]) / (fw * fh)
    V = a.max(-1)                                                     # brilliance: what a crimson or violet light is judged by
    iv = np.cumsum(np.cumsum(np.pad(V, ((1, 0), (1, 0))), 0), 1)
    boxv = (iv[fh:, fw:] - iv[:-fh, fw:] - iv[fh:, :-fw] + iv[:-fh, :-fw]) / (fw * fh)
    return dict(p50=float(np.median(L)), p95=float(np.percentile(L, 95)), dark=float((L < .12).mean()), light=float((L > .35).mean()),
                edge=float(L[m].mean()), focal=float(box.max()), focalV=float(boxv.max()), edgeV=float(V[m].mean()))


if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    sheet = Image.new('RGB', (W * 2 * 2 + 12, (H * 2 + 4) * 3 + 4), P['stone'][0])
    lines = ['plan              p50    p95    dark<.12  light>.35  edgeL  focalL  focalV  focalV/edgeV']
    for i, (name, fn) in enumerate(PLANS):
        im = fn()
        assert all(c in sum(P.values(), []) for _, c in im.getcolors(W * H)), name + ' is off-palette'
        r = measure(im)
        lines.append(f"{name:17s} {r['p50']:.3f}  {r['p95']:.3f}  {r['dark']:.2f}      {r['light']:.2f}       {r['edge']:.3f}  {r['focal']:.3f}   {r['focalV']:.3f}   {r['focalV'] / r['edgeV']:.1f}")
        sheet.paste(im.resize((W * 2, H * 2), Image.NEAREST), (4 + (i % 2) * (W * 2 + 4), 4 + (i // 2) * (H * 2 + 4)))
    sheet.save(os.path.join(here, 'value-plans.png'))
    open(os.path.join(here, 'value-plans.txt'), 'w').write('\n'.join(lines) + '\n')
    print('\n'.join(lines))
    # dither study: the same ramp, banded / Bayer / hatch, at 3x
    H0 = H
    strip = Image.new('RGB', (W, 96), P['stone'][0])
    globals()['H'] = 96
    grad(strip, (0, 0, W, 30), 'night', 1, 7, vertical=False, th=lambda x, y: 0.5)
    grad(strip, (0, 33, W, 63), 'night', 1, 7, vertical=False, th=bayer)
    grad(strip, (0, 66, W, 96), 'night', 1, 7, vertical=False, th=hatch)
    globals()['H'] = H0
    strip.resize((W * 3, 96 * 3), Image.NEAREST).save(os.path.join(here, 'dither-hatch.png'))
