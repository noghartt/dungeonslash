"""nave.py - a gothic nave as a signed-distance field: arcade walls with pointed openings, round piers with vaulting
shafts, a pointed vault with transverse ribs, aisles, an east wall. Shared by the great hall (Drowned Abbey) and the
battle (Crimson Cathedral); each frame adds its own furniture, materials and light."""
import numpy as np
from px import *
from rm import *


class NaveP:
    a = 4.6        # nave half-width (clear)
    wt = 0.9       # arcade wall thickness
    b = 9.8        # aisle outer wall
    ah = 8.2       # aisle height
    bay = 6.5
    n = 5          # bays
    z0 = 3.0       # first pier pair
    pw = 0.85      # pier half-width along z (between openings)
    asp = 6.0      # arcade springing
    ar = 3.0       # arcade rise
    vs = 13.5      # vault springing
    vr = 5.5       # vault rise
    open_bays = ()  # bays whose vault has fallen (indices)
    floor = 0.0

    def __init__(self, **kw):
        for k, v in kw.items():
            setattr(self, k, v)

    @property
    def zend(self):
        return self.z0 + self.n * self.bay


def nave_air(p, P):
    """<0 inside the air of nave, aisles and arcade openings"""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax = np.abs(x)
    A = arch_profile(x, y, P.a, P.vs, P.vr)
    if P.open_bays:
        ib = np.floor((z - P.z0) / P.bay)
        opened = np.isin(ib, P.open_bays)
        # a ragged hole: where the vault is gone the air continues upward
        edge = 0.9 * (fbm(x / 1.3, z / 1.3, 3, seed=7) - .5)
        zl = (z - P.z0) / P.bay - ib
        hole = np.maximum(np.abs(x) - (P.a - 0.5 + edge), np.maximum(0.06 - zl, zl - 0.94) * P.bay + edge)
        A = np.where(opened, np.minimum(A, np.maximum(hole, P.vs - 2.0 - y)), A)
    B = np.maximum(np.maximum(ax - P.b, (P.a + P.wt) - ax), y - P.ah)
    qz, _ = rep(z - P.z0 - P.bay / 2, P.bay, 0, P.n - 1)
    Cz = arch_profile(qz, y, P.bay / 2 - P.pw, P.asp, P.ar)
    C = np.maximum(Cz, np.maximum(ax - (P.a + P.wt + 0.06), (P.a - 0.06) - ax))
    return np.minimum(np.minimum(A, B), C)


def d_nave(p, P):
    air = nave_air(p, P)
    d = np.minimum(-air, p[:, 1] - P.floor)
    return np.minimum(d, P.zend - p[:, 2])


def d_piers(p, P):
    """round piers with a capital and a base; a slim vaulting shaft runs up the wall above each"""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax = np.abs(x)
    qz, _ = rep(z - P.z0, P.bay, 0, P.n)
    r = np.hypot(ax - (P.a + P.wt / 2), qz)
    shaft = np.maximum(r - 0.80, y - P.asp)
    capital = np.maximum(r - (0.80 + 0.22 * smooth(P.asp - 0.75, P.asp - 0.15, y)), np.abs(y - (P.asp - 0.35)) - 0.42)
    base = np.maximum(r - (1.02 - 0.2 * smooth(P.floor + 0.3, P.floor + 1.1, y)), y - (P.floor + 1.1))
    # four attached colonnettes
    qa = np.minimum(np.hypot(np.abs(ax - (P.a + P.wt / 2)) - 0.78, qz), np.hypot(ax - (P.a + P.wt / 2), np.abs(qz) - 0.78))
    col = np.maximum(qa - 0.17, y - P.asp)
    vsh = np.maximum(np.hypot(ax - (P.a - 0.02), qz) - 0.17, np.maximum(y - P.vs, P.asp - 0.3 - y))
    return np.minimum(np.minimum(np.minimum(shaft, capital), np.minimum(base, col)), vsh)


def d_ribs(p, P):
    """transverse arches under the vault, at every pier line (not where the vault has fallen)"""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    qz, i = rep(z - P.z0, P.bay, 0, P.n)
    A = arch_profile(x, y, P.a, P.vs, P.vr)
    d = np.maximum(np.maximum(np.abs(qz) - 0.24, -(A + 0.38)), P.vs - 0.2 - y)
    return d


def glass_clerestory(p, P):
    """side windows above the arcade: -> mask of glass, mask of tracery (on the nave face of the arcade wall)"""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    qz, _ = rep(z - P.z0 - P.bay / 2, P.bay, 0, P.n - 1)
    onwall = np.abs(np.abs(x) - P.a) < 0.25
    y0 = P.asp + P.ar + 1.3
    hw = P.bay / 2 - P.pw - 0.55
    win = onwall & (arch_profile(qz, y, hw, P.vs - 1.3, 2.0) < 0) & (y > y0)
    mull = win & ((np.abs(qz) < 0.09) | (np.abs(np.abs(qz) - hw / 2) < 0.05) | (np.abs(arch_profile(qz, y, hw, P.vs - 1.3, 2.0) + 0.12) < 0.1) |
                  (np.abs(y - (P.vs - 1.3)) < 0.07))
    return win, mull


def glass_east(p, P, lancets=(-2.2, 0.0, 2.2), hw=0.80, sill=4.0, spring=11.5, rise=1.9, rose=(15.3, 1.55)):
    """the east window: tall lancets under a small rose. -> glass mask, tracery mask"""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    onwall = z > P.zend - 0.3
    g = np.zeros(len(p), bool); tr = np.zeros(len(p), bool)
    for lx in lancets:
        a = arch_profile(x - lx, y, hw, spring + (0.9 if lx == 0 else 0), rise)
        m = onwall & (a < 0) & (y > sill)
        g |= m
        tr |= m & ((np.abs(x - lx) < 0.06) | (np.mod(y - sill, 1.9) < 0.10) | (a > -0.10))
    rr = np.hypot(x, y - rose[0])
    m = onwall & (rr < rose[1])
    g |= m
    ang = np.arctan2(y - rose[0], x)
    tr |= m & ((np.abs(np.mod(ang / (np.pi / 4) + 0.5, 1.0) - 0.5) * rr * (np.pi / 4) < 0.07) | (rr > rose[1] - 0.12) | (np.abs(rr - 0.5) < 0.06))
    return g, tr
