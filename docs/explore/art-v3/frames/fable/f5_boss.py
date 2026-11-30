"""Frame 5 - Close encounter: the Tidebound Abbess rises out of the nave's black water.
The backdrop is the Drowned Abbey scene (abbey.py) from near the water, pushed back by haze so that the east window
sits behind her head like a nimbus; she is one large relief sprite (abbess.py) lit by her own red lamp from below and
rimmed by the cold window behind; her mirror image is laid on the water in broken dashes."""
import numpy as np
from px import *
from paint2d import *
from rm import *
from fig import *
import abbey
from abbey import P, WL
from abbess import *

rng = np.random.default_rng(5)
cv = Canvas()
cam = Camera(pos=(0.35, 2.3, 7.0), yaw=0.0, focal=343.0, cx=322.0, cy=150.0)
abbey.setup(cam, cv, bell=False, hero_lantern=False)
g, D, RD = abbey.paint()
abbey.shafts(D, RD, strength=0.7)
water = cv.water.copy()

# push the nave back: more haze, the window a nimbus behind where her head will be
CX, WLY = 326.0, 297.0
hz = mix(C('teal2'), C('night3'), .4)
cv.over(0.30 + 0.18 * sat((Y - 60) / 200.0), hz)
nim = np.exp(-(np.hypot((X - CX) / 105.0, (Y - 74) / 95.0)) ** 2.2)
cv.rgb = cv.rgb + (mix(C('teal5'), C('night7'), .4) * 0.42) * nim[..., None]
vig = 1 - 0.55 * sat(np.hypot((X - CX) / 400.0, (Y - 150) / 260.0) - 0.42) * 1.6
cv.mul(np.clip(vig, 0.35, 1))
cv.emis *= 0.6

# ---- the Abbess
sp = Sprite()
info = abbess(sp, CX, WLY, seed=3)
LX, LY = info['lamp']
m_under = sp.mask & (Y > WLY)
AMB = (0.075, 0.120, 0.130)
lights = [dict(pos=(LX, LY + 2, 34), radius=118, col=(3.3, 0.66, 0.52), wrap=0.3),
          dict(dir=(-0.38, 0.80, 0.46), col=(0.50, 0.11, 0.09), wrap=0.0),               # the lamp's glow from below, on every under-plane
          dict(dir=(0.78, -0.30, -0.54), col=(0.36, 0.72, 0.68), wrap=0.0),
          dict(dir=(-0.78, -0.30, -0.54), col=(0.30, 0.62, 0.60), wrap=0.0),
          dict(dir=(0.52, -0.60, 0.60), col=(0.10, 0.18, 0.18), wrap=0.0),               # moon from the fallen vault, high right
          dict(dir=(0.25, -0.35, 0.90), col=(0.060, 0.095, 0.105), wrap=0.3)]
rgb = sp.shade(AMB, lights, bands=7, jitter=0.4, seed=5, amb_low=(0.045, 0.07, 0.075))
cr = sp.creases(); rgb[cr] *= 0.55
vis = sp.mask & (Y <= WLY)
INK = mix(C('teal0'), C('stone0'), .5)
ring = outline_of(sp.mask) & (Y <= WLY)
# her mirror image first (under everything): flipped at the waterline, darker, cut into dashes
refl_src = np.where(vis[..., None], rgb, 0); refl_m = vis
for yy in range(int(WLY) + 1, H):
    k = yy - int(WLY)
    sy_ = int(WLY) - int(k * 1.15)
    if sy_ < 0:
        break
    dx = int(round(3.0 * np.sin(yy * 1.7) + 2.0 * np.sin(yy * 0.6 + 1.0)))
    row_m = shift(refl_m[sy_:sy_ + 1], dx, 0)[0]; row_c = shift(refl_src[sy_:sy_ + 1], dx, 0)[0]
    gap = (hash2(np.floor((np.arange(W) + dx * 3) / 7.0), yy, 51) < 0.30 + 0.004 * k)
    a = row_m & ~gap & water[yy]
    cv.rgb[yy, a] = cv.rgb[yy, a] * 0.45 + row_c[a] * 0.50 * max(0.35, 1 - k / 90.0)
# then the figure
cv.rgb[vis] = rgb[vis]; cv.emis[vis] = sp.emis[vis] * 1.35
cv.rgb[ring] = INK; cv.emis[ring] = 0
cv.nodither[:] = True

# ---- the lamp on the water, rings where she breaks the surface, mist
for k in range(14):
    yy = int(WLY) + 6 + k * 3 + int(rng.integers(0, 2))
    xx = int(LX + 4 * np.sin(k * 1.3)) + int(rng.integers(-3, 4))
    ln = int(rng.integers(3, 9)) - k // 4
    if ln > 0 and yy < H:
        cv.rgb[yy, xx:xx + ln] = C('blood6') if k < 4 else C('blood5') if k < 9 else C('blood4')
        cv.emis[yy, xx:xx + ln] += C('blood5') * 0.25
for (rw, rh, c_) in [(150, 9, 'teal4'), (176, 14, 'teal3'), (210, 20, 'teal2')]:
    e = np.abs(np.hypot((X - CX + 4) / rw, (Y - WLY - 5) / rh) - 1)
    arc = (e < 0.035) & (Y > WLY + 1) & (hash2(np.floor(X / 5), np.floor(Y / 2), 52) > 0.35)
    cv.rgb[arc] = C(c_)
wline = sp.mask & (np.abs(Y - WLY) < 1.2)
cv.rgb[wline & (hash2(np.floor(X / 3), 0, 53) > 0.3)] = mix(C('teal5'), C('teal6'), .5)
mist = np.exp(-((Y - (WLY - 4)) / 20.0) ** 2) * smooth(0.42, 0.62, fbm(X / 70.0, Y / 9.0, 4, seed=54)) * 0.55
mist += np.exp(-((Y - (WLY + 40)) / 16.0) ** 2) * smooth(0.50, 0.66, fbm(X / 90.0 + 5, Y / 8.0, 4, seed=55)) * 0.4
mcol = mix(C('teal3'), C('night5'), .4)
cv.rgb = cv.rgb * (1 - mist[..., None]) + mcol * mist[..., None]
# drips from the bells, the sleeves and the anchor
for (bx, by, r) in info['bells']:
    for j in range(3):
        x_ = int(bx + rng.integers(-int(r), int(r))); y0_ = int(by + r * 1.9 + rng.integers(0, 30))
        cv.rgb[y0_:y0_ + int(rng.integers(2, 6)), x_] = mix(C('teal5'), C('teal6'), .5)


def post(idx):
    for (ex, ey) in info['eyes']:                                  # two pearl points behind the veil
        put(idx, int(ex), int(ey), 'teal7'); put(idx, int(ex) + 1, int(ey), 'teal6'); put(idx, int(ex), int(ey) + 1, 'teal5')
    return idx


if __name__ == '__main__':
    cv.glow_dither = 0.0
    finish(cv, '05-boss-tidebound-abbess', post=post, glow_sig=(1.5, 5, 15), glow_w=(0.85, 0.55, 0.4), floor=mix(C('teal0'), C('night1'), .5) * 0.5)
