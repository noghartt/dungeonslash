#!/usr/bin/env python3
"""Value-plan thumbnails (notan block-ins) for the hero compositions proposed in ../opus-art-direction.md §5.

Drawn from scratch with master-palette colours (src/render/pixel/palette.ts), 160x90 each, upscaled x3. They are
composition studies, not art: big value masses only (near frame darkest, focal light at or near the vanishing point,
far plane lit, one accent). Run: python3 value_plans.py out.png  (needs Pillow).
"""
import sys
from PIL import Image, ImageDraw, ImageFont

N = ['#06070f', '#0c1020', '#141b31', '#1e2943', '#2a3a57', '#3a4d6b', '#506682', '#6d849b', '#93a8b8', '#c4d3d8']
BLOOD = ['#140306', '#260509', '#3e080f', '#5c0c14', '#7e121a', '#a11b1f', '#c42f27', '#e2543c']
GOLD = ['#2a1406', '#4f240a', '#7a3a0e', '#a65514', '#cf7a1c', '#eba52e', '#f8cf58', '#fff0a8']
TEAL = ['#08141a', '#0f2429', '#17373a', '#22504f', '#337066', '#4e967f', '#7cbfa0', '#b8e6cc']
VIOLET = ['#120a1a', '#21122e', '#341b45', '#4b275e', '#663879', '#874f96', '#ab72b4']
BONE = ['#2e2620', '#4a3e31', '#6b5c47', '#8d7c60', '#ae9e7c', '#cbbd98', '#e4d9b8', '#f5efda']
W, H = 160, 90


def lerp(a, b, t):
    return a + (b - a) * t


def persp_bay(d, vx, vy, hw, top, bottom):
    """Screen rect of a cross-section at depth d (1 = near) of a corridor of half-width hw and height top..bottom."""
    s = 1.0 / d
    return vx - hw * s, vy - top * s, vx + hw * s, vy + bottom * s


def ossuary_rotunda(dr):
    vx, vy = 80, 62  # gaze pitched up: horizon low
    dr.rectangle([0, 0, W, H], fill=N[2])
    for i, y in enumerate(range(4, 60, 5)):  # skull courses round the drum, lighter near the shaft
        dr.rectangle([0, y, W, y + 1], fill=N[3] if i % 2 else N[2])
    dr.ellipse([58, -6, 102, 10], fill=N[8])  # oculus
    dr.polygon([(62, 6), (98, 6), (112, 78), (48, 78)], fill=N[5])  # moon shaft
    dr.polygon([(70, 6), (90, 6), (98, 78), (62, 78)], fill=N[6])
    dr.ellipse([44, 70, 116, 84], fill=N[4])  # lit floor disc
    dr.polygon([(76, 40), (84, 40), (88, 74), (72, 74)], fill=N[1])  # bone tree / reliquary silhouette
    dr.polygon([(70, 44), (79, 36), (81, 36), (90, 44), (86, 46), (80, 41), (74, 46)], fill=N[1])
    for x in (58, 64, 96, 102):
        dr.rectangle([x, 74, x + 1, 76], fill=GOLD[6])  # candle clusters
    dr.polygon([(0, 0), (40, 0), (24, 24), (18, 90), (0, 90)], fill=N[0])  # tunnel-mouth arch (repoussoir)
    dr.polygon([(160, 0), (120, 0), (136, 24), (142, 90), (160, 90)], fill=N[0])
    dr.rectangle([0, 84, W, H], fill=N[0])
    dr.line([(24, 24), (18, 90)], fill=N[4])  # cold rim on the arch
    dr.line([(136, 24), (142, 90)], fill=N[4])


def ossuary_gallery(dr):
    vx, vy = 80, 47
    dr.rectangle([0, 0, W, H], fill=N[1])
    dr.ellipse([64, 30, 96, 60], fill=N[4])  # backlit haze round the far gate
    dr.rectangle([74, 36, 86, 56], fill=BLOOD[5])  # far red gate
    dr.rectangle([77, 40, 83, 56], fill=BLOOD[6])
    dr.polygon([(0, 90), (160, 90), (86, 56), (74, 56)], fill=N[2])  # floor
    dr.polygon([(70, 90), (90, 90), (82, 56), (78, 56)], fill=N[3])  # worn centre path
    img = dr._image
    for k, d in enumerate([7, 5.2, 3.9, 2.9, 2.2, 1.65, 1.25]):
        x0, y0, x1, y1 = persp_bay(d, vx, vy, 70, 40, 42)
        # far bays fade toward the backlit haze, near bays are the darkest frame (repoussoir)
        col = N[max(0, min(4, int(d * 0.6)))] if d > 1.5 else N[0]
        ax0, ax1 = x0 + 9 / d, x1 - 9 / d
        layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
        ld = ImageDraw.Draw(layer)
        ld.rectangle([x0, -200, x1, y1 - 1], fill=col)
        spring = y0 + 16 / d  # arch springing line
        ld.rectangle([ax0, spring, ax1, y1], fill=(0, 0, 0, 0))
        ld.ellipse([ax0, spring - (ax1 - ax0) * 0.55, ax1, spring + (ax1 - ax0) * 0.55], fill=(0, 0, 0, 0))
        ld.line([(ax0, spring), (ax0, y1)], fill=N[min(5, max(2, int(d * 0.6) + 1))])  # lit inner edge
        img.paste(layer, (0, 0), layer)
        if k % 2 == 0 and d < 6:  # candle niche on alternating bays
            dr.rectangle([ax0 - 4 / d, vy - 2 / d, ax0 - 2 / d, vy + 1 / d], fill=GOLD[5])


def cathedral_nave(dr):
    vx, vy = 80, 66  # looking up the nave
    dr.rectangle([0, 0, W, H], fill=VIOLET[1])
    for d in [9, 6, 4.4, 3.2, 2.4, 1.8, 1.35]:  # piers and lancets
        x0, y0, x1, y1 = persp_bay(d, vx, vy, 60, 300, 26)
        col = VIOLET[1] if d < 2 else VIOLET[2]
        pw = 7 / d
        dr.rectangle([x0, y0, x0 + pw, y1], fill=col)
        dr.rectangle([x1 - pw, y0, x1, y1], fill=col)
        if d > 1.6:
            lw = 5 / d
            dr.rectangle([x0 + pw + 1, vy - 120 / d, x0 + pw + 1 + lw, vy - 40 / d], fill=BLOOD[4])
            dr.rectangle([x1 - pw - 1 - lw, vy - 120 / d, x1 - pw - 1, vy - 40 / d], fill=BLOOD[4])
    for i in range(-3, 4):  # vault ribs converge on the vanishing point
        dr.line([(vx + i * 30, 0), (vx + i * 3, 24)], fill=VIOLET[3])
    dr.ellipse([66, 20, 94, 48], fill=BLOOD[6])  # rose window, the brightest shape
    dr.ellipse([75, 29, 85, 39], fill=GOLD[6])
    dr.rectangle([70, 52, 90, 68], fill=VIOLET[3])  # apse glow / altar
    dr.rectangle([76, 56, 84, 66], fill=N[0])  # vicar silhouette at the altar
    dr.polygon([(0, 90), (160, 90), (90, 68), (70, 68)], fill=N[1])
    dr.polygon([(66, 90), (94, 90), (82, 68), (78, 68)], fill=BLOOD[3])  # red runner, leading line
    for x in (58, 102):
        dr.rectangle([x, 60, x + 1, 63], fill=GOLD[5])  # candelabra


def abbey_cloister(dr):
    vy = 44
    dr.rectangle([0, 0, W, vy], fill=TEAL[4])  # lit overcast sky
    dr.rectangle([0, 0, W, 14], fill=TEAL[3])
    dr.ellipse([100, 6, 112, 18], fill=TEAL[7])  # moon
    dr.rectangle([0, 22, W, vy], fill=TEAL[2])  # far arcade wall
    for x in range(10, 160, 22):
        dr.pieslice([x, 26, x + 14, 40], 180, 360, fill=TEAL[4])  # arches open to the lit garth beyond
        dr.rectangle([x, 33, x + 14, vy], fill=TEAL[4])
    dr.rectangle([0, vy, W, H], fill=TEAL[1])  # water
    for y in range(vy + 1, H, 3):  # reflection of the arcade, darker, broken by ripples
        for x in range(10, 160, 22):
            off = (y // 3) % 2
            dr.rectangle([x + off, y, x + 14 - off, y + 1], fill=TEAL[3] if y < vy + 16 else TEAL[2])
    dr.ellipse([101, 72, 111, 78], fill=TEAL[5])  # moon in the water
    dr.polygon([(66, 38), (74, 34), (80, 38), (84, 54), (62, 54)], fill=N[1])  # wading monk silhouette
    for x in (4, 12, 22, 138, 147, 155):  # hanging vines (top repoussoir)
        dr.rectangle([x, 0, x + 1, 18 + (x * 7) % 22], fill=N[0])
    dr.polygon([(0, 0), (16, 0), (10, 90), (0, 90)], fill=N[0])  # near pier
    dr.polygon([(160, 0), (146, 0), (152, 90), (160, 90)], fill=N[0])


def abbey_cistern(dr):
    vx, vy = 80, 44
    dr.rectangle([0, 0, W, H], fill=TEAL[1])
    dr.ellipse([50, 24, 110, 62], fill=TEAL[3])  # haze at the end of the colonnade
    for d in [8, 6, 4.5, 3.4, 2.6, 2.0, 1.55, 1.2]:
        for lane in (-3, -1, 1, 3):
            x = vx + lane * 22 / d
            w = 6 / d
            col = TEAL[2] if d > 4 else (TEAL[1] if d > 2 else N[0])
            dr.rectangle([x - w, vy - 60 / d, x + w, vy + 22 / d], fill=col)
            dr.rectangle([x - w * 0.8, vy + 22 / d, x + w * 0.8, vy + 44 / d], fill=TEAL[0])  # reflection
    dr.rectangle([0, 0, W, 6], fill=N[0])
    dr.arc([84, 50, 120, 66], 180, 360, fill=N[0], width=3)  # eel coil breaking the water
    dr.ellipse([14, 70, 20, 76], fill=GOLD[6])  # the hero's lantern glow (warm, near, low)
    dr.ellipse([10, 66, 24, 80], outline=GOLD[3])


def gate_vista(dr):
    for y in range(0, 60):
        dr.line([(0, y), (W, y)], fill=VIOLET[min(3, y // 15)])
    dr.ellipse([92, 6, 128, 42], fill=BLOOD[3])  # blood moon halo
    dr.ellipse([96, 10, 124, 38], fill=BLOOD[6])
    dr.polygon([(40, 60), (90, 40), (140, 44), (160, 60)], fill=VIOLET[2])  # hill
    for x, h in ((100, 30), (108, 20), (114, 34), (120, 18)):  # cathedral spires against the moon
        dr.polygon([(x, 44), (x + 3, 44 - h), (x + 6, 44)], fill=N[0])
    dr.rectangle([98, 40, 124, 50], fill=N[0])
    dr.rectangle([0, 54, W, 62], fill=VIOLET[3])  # fog band at the hill foot, lighter than the ground
    dr.rectangle([0, 62, W, H], fill=N[1])
    dr.polygon([(56, 90), (104, 90), (86, 60), (80, 60)], fill=N[3])  # causeway, leading line
    dr.polygon([(0, 20), (34, 30), (40, 90), (0, 90)], fill=N[0])  # houses framing left and right
    dr.polygon([(160, 34), (132, 42), (128, 90), (160, 90)], fill=N[0])
    for x, y in ((12, 50), (24, 58), (140, 56), (150, 64)):
        dr.rectangle([x, y, x + 2, y + 3], fill=GOLD[5])  # lit windows
    dr.rectangle([79, 66, 81, 72], fill=N[0])  # a tiny figure on the road (scale)


PLANS = [
    ('O1 Charnel rotunda', ossuary_rotunda),
    ('O2 Gallery of loculi', ossuary_gallery),
    ('C1 The nave', cathedral_nave),
    ('A1 Flooded cloister', abbey_cloister),
    ('A3 Cistern colonnade', abbey_cistern),
    ('V1 Gate road', gate_vista),
]

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'hero-value-plans.png'
    S, cols = 3, 3
    rows = (len(PLANS) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * (W * S + 8) + 8, rows * (H * S + 22) + 8), N[0])
    font = ImageFont.load_default()
    for i, (label, fn) in enumerate(PLANS):
        im = Image.new('RGB', (W, H), N[0])
        fn(ImageDraw.Draw(im))
        r, c = divmod(i, cols)
        x, y = 8 + c * (W * S + 8), 8 + r * (H * S + 22)
        sheet.paste(im.resize((W * S, H * S), Image.NEAREST), (x, y))
        ImageDraw.Draw(sheet).text((x, y + H * S + 4), label, fill=BONE[6], font=font)
    sheet.save(out)
    print(out)
