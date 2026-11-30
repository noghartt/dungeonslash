"""Value thumbnails (160x90, six grey steps), made before any painting: the plan of big masses for each frame.
Darkest values in the near frame, a lit far plane near the vanishing point, the figure/landmark cut against light."""
import numpy as np
from PIL import Image, ImageDraw
from px import save_thumb

TW, TH = 160, 90
V = dict(k=0.03, d=0.10, m=0.20, l=0.34, b=0.52, w=0.75)


class T:
    def __init__(self, base):
        self.im = Image.new('F', (TW, TH), V[base]); self.d = ImageDraw.Draw(self.im)

    def poly(self, v, *pts): self.d.polygon(list(pts), fill=V[v]); return self
    def rect(self, v, x0, y0, x1, y1): self.d.rectangle([x0, y0, x1, y1], fill=V[v]); return self
    def ell(self, v, cx, cy, rx, ry): self.d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=V[v]); return self
    def arr(self): return np.asarray(self.im).copy()


def vista():
    t = T('m')
    t.rect('d', 0, 0, 160, 14).rect('l', 0, 44, 160, 60)                      # sky: dark top, glow at the horizon
    t.poly('d', (0, 0), (60, 0), (40, 10), (20, 22), (0, 26)).poly('d', (160, 0), (118, 0), (132, 12), (160, 20))
    t.poly('l', (60, 30), (92, 26), (120, 33), (95, 36)).poly('l', (104, 14), (140, 10), (150, 16), (118, 20))
    t.ell('b', 99, 26, 13, 13).ell('w', 96, 23, 6, 6)                         # blood moon (brightest large shape)
    t.poly('d', (78, 58), (82, 44), (86, 30), (88, 12), (90, 30), (93, 30), (95, 20), (97, 30), (101, 32), (104, 10),
           (107, 32), (118, 36), (126, 40), (132, 58))                         # cathedral, backlit
    t.poly('d', (60, 62), (78, 52), (132, 50), (150, 62))                      # crag
    t.rect('l', 0, 57, 160, 63)                                                # fog band at the hill foot
    t.poly('d', (30, 66), (40, 58), (50, 66), (58, 60), (66, 66), (96, 66), (104, 60), (112, 66), (124, 59), (134, 66), (134, 72), (30, 72))
    t.poly('m', (40, 90), (76, 64), (86, 64), (130, 90)).poly('l', (70, 90), (79, 66), (83, 66), (100, 90))   # road + wet streak
    t.poly('k', (0, 0), (30, 0), (36, 30), (40, 56), (46, 62), (44, 90), (0, 90))   # left repoussoir: gable + gibbet tree
    t.poly('k', (160, 18), (134, 34), (128, 40), (126, 90), (160, 90))              # right house
    t.rect('w', 138, 54, 142, 60).rect('w', 22, 60, 25, 65)                         # gold windows
    t.rect('k', 79, 66, 81, 70).rect('w', 82, 68, 82, 69)                           # tiny figure + lantern
    return t.arr()


def hall():
    t = T('d')
    t.poly('m', (40, 0), (120, 0), (104, 52), (58, 52))                          # nave volume, lifted by fog
    t.poly('b', (66, 8), (94, 8), (98, 54), (62, 54)).poly('w', (72, 14), (88, 14), (90, 50), (70, 50))  # east window + lit haze
    t.poly('d', (72, 56), (74, 36), (78, 28), (84, 28), (88, 36), (90, 56))      # colossal saint, head and shoulders
    t.poly('d', (92, 56), (93, 40), (96, 38), (97, 56))                          # its raised hand
    for i, (x, w) in enumerate([(22, 14), (40, 9), (52, 6)]):                    # piers, left then mirrored
        v = 'k' if i == 0 else 'd'
        t.rect(v, x, 0, x + w, 58 + (2 - i) * 6).rect(v, 160 - x - w, 0, 160 - x, 58 + (2 - i) * 6)
    t.poly('l', (104, 0), (120, 0), (76, 60), (62, 60))                          # moon shaft through the broken vault
    t.rect('k', 0, 60, 160, 90).poly('m', (60, 60), (100, 60), (112, 90), (50, 90))  # black water, the window mirrored
    t.poly('b', (72, 60), (88, 60), (92, 84), (70, 84))
    t.poly('k', (0, 0), (22, 0), (10, 30), (8, 90), (0, 90)).poly('k', (160, 0), (138, 0), (150, 30), (152, 90), (160, 90))
    t.poly('k', (112, 90), (118, 64), (132, 58), (146, 66), (150, 90))           # fallen bell, near right
    t.rect('w', 95, 37, 95, 38)                                                  # the red lamp on the hand (scale)
    return t.arr()


def explore():
    t = T('d')
    t.poly('m', (0, 0), (160, 0), (104, 34), (56, 34)).poly('m', (0, 90), (160, 90), (100, 56), (60, 56))
    t.poly('l', (0, 0), (56, 34), (60, 56), (0, 90)).poly('m', (160, 0), (104, 34), (100, 56), (160, 90))  # warm-lit left wall
    t.rect('d', 56, 34, 104, 56).rect('b', 68, 36, 92, 56).rect('w', 74, 40, 86, 54)   # far gate, ghost light
    for x in (70, 76, 80, 84, 90): t.rect('k', x, 36, x, 56)
    t.poly('k', (0, 0), (160, 0), (150, 8), (10, 8))
    t.poly('k', (4, 90), (10, 54), (30, 50), (44, 60), (46, 90)).rect('w', 16, 62, 34, 82)   # lantern
    t.poly('b', (118, 90), (126, 60), (132, 28), (139, 18), (143, 30), (140, 62), (150, 90))  # spade blade
    t.poly('k', (128, 90), (132, 70), (146, 72), (160, 80), (160, 90))
    t.rect('w', 46, 40, 47, 42).rect('w', 112, 41, 113, 43)                              # wall candles
    return t.arr()


def battle():
    t = T('d')
    t.rect('k', 0, 0, 160, 4).rect('k', 0, 72, 160, 90)                          # HUD bands
    t.poly('m', (50, 4), (110, 4), (100, 60), (60, 60))
    t.poly('b', (70, 10), (90, 10), (92, 44), (68, 44)).rect('w', 76, 14, 84, 38)    # red glass over the altar
    t.rect('k', 0, 4, 18, 72).rect('k', 142, 4, 160, 72).rect('d', 30, 4, 40, 64).rect('d', 120, 4, 130, 64)
    t.poly('k', (50, 72), (52, 40), (56, 26), (64, 22), (72, 28), (76, 44), (78, 72)).ell('b', 64, 28, 5, 6)  # zealot, rank 1
    t.poly('b', (58, 40), (70, 40), (72, 60), (56, 60))
    t.poly('k', (100, 66), (102, 50), (108, 44), (116, 48), (118, 66)).rect('l', 104, 50, 114, 60)            # cultist, rank 2
    t.poly('k', (84, 58), (85, 46), (88, 42), (91, 46), (92, 58))                                              # priest, far
    t.poly('k', (20, 68), (24, 58), (40, 56), (44, 62), (42, 68))                                              # hound
    t.poly('b', (112, 72), (124, 50), (128, 30), (131, 30), (134, 52), (136, 72))                              # blade
    t.poly('k', (2, 72), (8, 56), (22, 56), (26, 72)).rect('w', 10, 60, 20, 70)
    return t.arr()


def boss():
    t = T('d')
    t.ell('m', 86, 34, 60, 40).ell('l', 88, 28, 34, 28)                          # cold haze behind the head
    t.poly('k', (56, 90), (60, 50), (70, 30), (78, 10), (88, 4), (98, 10), (104, 30), (114, 52), (120, 90))  # the Abbess
    t.poly('m', (80, 14), (96, 14), (98, 34), (88, 42), (78, 34))                # veil, under-lit by the lamp
    t.rect('k', 66, 2, 110, 6)
    for x in (68, 78, 98, 108): t.rect('k', x, 6, x + 4, 14)                     # yoke of bells
    t.poly('k', (56, 60), (40, 50), (38, 44), (46, 44), (62, 52))                # arm holding the lamp
    t.ell('w', 40, 50, 5, 6).ell('b', 40, 50, 9, 10).ell('w', 40, 50, 4, 5)      # the red lamp
    t.poly('l', (62, 52), (70, 44), (76, 60), (70, 76))                          # lamp light on the habit
    t.rect('k', 0, 78, 160, 90).poly('l', (30, 80), (52, 80), (50, 84), (32, 84))
    t.poly('k', (0, 0), (20, 0), (12, 90), (0, 90)).poly('k', (160, 0), (142, 0), (150, 90), (160, 90))
    t.poly('b', (130, 90), (136, 66), (140, 62), (146, 90))                      # the hero's blade, a sliver
    return t.arr()


def respite():
    t = T('d')
    t.rect('m', 0, 20, 70, 56).rect('l', 0, 40, 70, 54)                          # cold far: fog valley
    t.ell('b', 30, 24, 6, 6)
    t.poly('d', (8, 54), (20, 44), (34, 48), (46, 42), (70, 54))                 # far hill with the gallows
    t.rect('d', 24, 34, 25, 46).rect('d', 24, 34, 31, 35)
    t.poly('k', (0, 0), (160, 0), (160, 10), (90, 16), (40, 8), (16, 20), (14, 90), (0, 90))   # tree frame
    t.poly('m', (84, 90), (86, 22), (112, 8), (140, 22), (142, 90))              # shrine
    t.poly('b', (92, 74), (92, 30), (112, 18), (132, 30), (132, 74)).poly('w', (100, 70), (100, 44), (124, 44), (124, 70))
    t.poly('d', (108, 70), (108, 40), (112, 34), (116, 40), (116, 70))           # the saint
    t.poly('k', (84, 22), (112, 4), (142, 22), (146, 26), (112, 10), (80, 26))
    t.rect('k', 0, 74, 160, 90).ell('l', 70, 76, 34, 8).ell('w', 66, 72, 6, 7)   # ground, firelight pool, fire
    t.rect('k', 46, 46, 47, 78).poly('k', (44, 40), (50, 40), (49, 50), (45, 50))   # the spade stuck in the earth
    return t.arr()


if __name__ == '__main__':
    for i, (n, f) in enumerate([('vista', vista), ('hall', hall), ('explore', explore), ('battle', battle),
                                ('boss', boss), ('respite', respite)], 1):
        save_thumb(f(), f'thumbs/{i:02d}-{n}-thumb')
    # contact sheet
    import os
    from px import HERE
    ims = [Image.open(os.path.join(HERE, 'thumbs', f)) for f in sorted(os.listdir(os.path.join(HERE, 'thumbs'))) if 'thumb.png' in f]
    sheet = Image.new('L', (3 * 324 + 4, 2 * 184 + 4), 0)
    for k, im in enumerate(ims):
        sheet.paste(im.resize((320, 180), Image.NEAREST), (4 + (k % 3) * 324, 4 + (k // 3) * 184))
    sheet.save(os.path.join(HERE, 'thumbs', 'sheet.png'))
