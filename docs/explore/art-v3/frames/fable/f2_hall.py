"""Frame 2 - Great hall: the Sunken Nave of the Drowned Abbey.
Sphere-traced nave (nave.py) flooded to the pier bases: the vault has fallen over two bays and the moon comes down
through the hole as real light and as marched shafts; the east window is the lit far end; a colossal drowned saint
holds out a hand on which the Abbess stands with her red lamp (the only red, and the scale). The black water mirrors
all of it (a second trace along reflected rays, broken into dashes row by row)."""
import numpy as np
from px import *
from paint2d import *
from rm import *
from nave import *

import abbey
from abbey import P, WL, ZS, ABBESS, is_mat

rng = np.random.default_rng(2)
cv = Canvas()
cam = Camera(pos=(-0.8, 3.0, -5.2), yaw=0.0, focal=430.0, cx=326.0, cy=232.0)
abbey.setup(cam, cv)
g, D, RD = abbey.paint()
abbey.shafts(D, RD)

sm = cv.m_statue & ~cv.water
srim = (sm & ~shift(sm, 1, 0)) | (sm & ~shift(sm, -1, 0)) | (sm & ~shift(sm, 0, 1))
cv.rgb[srim] = cv.rgb[srim] * 0.35 + mix(C('teal5'), C('teal6'), .5) * 0.65          # the window's light wraps the saint's edges

# ---- 2-D passes: the waterline, weed on the water, chains and bells from the vault, the Abbess and her lamp
wl = cv.water & ~shift(cv.water, 0, 1) & (hash2(np.floor(X / 3), 0, 60) > 0.3)
cv.rgb[wl] = cv.rgb[wl] * 0.5 + mix(C('teal4'), C('teal6'), .3) * 0.5
persp = sat((Y - cam.cy) / (H - cam.cy))
weed = cv.water & (fbm(X / (10.0 + 60 * persp), Y / (1.2 + 5.0 * persp), 3, seed=61) > 0.63) & (fbm(X / 90.0, Y / 30.0, 3, seed=62) > 0.40)
wc = mix(mix(C('sick2'), C('teal2'), .5), mix(C('sick4'), C('teal4'), .5), sat(lum(cv.rgb) * 5)[..., None] * 0 + (hash2(np.floor(X / 5), np.floor(Y / 2), 63) > 0.6)[..., None])
cv.rgb = np.where(weed[..., None], wc * (0.75 + 0.7 * persp[..., None]), cv.rgb)
INK = mix(C('teal0'), C('stone1'), .5)
for (cx_, ln, bell_r, sd) in [(118, 96, 9, 1), (176, 58, 6, 2), (498, 126, 11, 3), (556, 70, 7, 4), (40, 150, 12, 5)]:
    sway = 2.5 * np.sin(Y / 31.0 + sd)
    chain = (np.abs(X - cx_ - sway) < 1.0) & (Y < ln) & (np.mod(Y, 4) < 3)
    cv.rgb[chain] = INK; cv.emis[chain] = 0
    yy = Y - ln; hw = np.where(yy < 2, 2.0, 2.5 + (bell_r - 2.5) * smooth(0, bell_r * 1.5, yy) ** 0.8)
    bx = cx_ + 2.5 * np.sin(ln / 31.0 + sd)
    bell = (np.abs(X - bx) < hw) & (yy >= 0) & (yy < bell_r * 1.7)
    cv.rgb[bell] = INK; cv.emis[bell] = 0
    rimb = bell & ~shift(bell, -1, 0)                          # the side toward the moon
    cv.rgb[rimb] = mix(C('teal4'), C('teal5'), .5)
    cv.rgb[bell & (np.abs(yy - bell_r * 1.25) < 0.6)] = mix(C('teal2'), C('teal3'), .5)
lx_, ly_, lz_ = cam.project(ABBESS * np.array([1, 0, 1]) + np.array([0.3, 2 * WL - ABBESS[1] - 1.0, 0]))
for k in range(9):                                             # the lamp's reflection, a broken red thread on the water
    yy_ = int(ly_ + k * 2 - 6); xx_ = int(lx_ + 2 + 2.5 * np.sin(k * 1.9))
    if cv.water[yy_, xx_]:
        cv.rgb[yy_, xx_:xx_ + 2 + (k % 2)] = C('blood5') if k % 3 else C('blood6')
ax_, ay_, az_ = cam.project(ABBESS)
ax_, ay_ = int(round(ax_)), int(round(ay_))
cv.emis[ay_ - 13:ay_ - 10, ax_ + 5:ax_ + 8] += C('blood7') * 1.6


def post(idx):
    put_rows(idx, ax_ - 4, ay_ - 21, [
        '...kk....',
        '..kkkk...',
        '..kkkk...',
        '..kvvk...',
        '.kkkkkk..',
        '.kkkkkk.o',
        '.kkkkkkko',
        'kkkkkkk.R',
        'kkkkkkk.r',
        'kkkvkkk..',
        'kkkvkkk..',
        'kkkvkkk..',
        'kkkvkkkk.',
        'kkkvkkkk.',
        'kkkvkkkk.',
        'kkkvvkkk.',
        'kkkkvkkk.',
        'kkkkvkkkk',
        'kkkkvkkkk',
        'kkkkkkkkk',
        'kkkkkkkkk',
    ], dict(k='teal0', v='teal2', o='stone1', R='blood7', r='blood6'))
    return idx


if __name__ == '__main__':
    cv.glow_dither = 0.0
    finish(cv, '02-hall-sunken-nave', post=post, glow_sig=(1.5, 5, 16), glow_w=(0.8, 0.5, 0.35), floor=mix(C('teal0'), C('night1'), .5) * 0.5)
