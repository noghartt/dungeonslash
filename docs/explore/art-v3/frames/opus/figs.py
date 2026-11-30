"""figs — painted figures for the frames: parts in figure space (x right, y up, units = figure height), lit as
volumes (distance-transform pillows or true capsules), with a key light, a rim toward the far light and contact
shadows. Everything lands on the pix Canvas (paint resolution); quantisation happens once per frame."""
from __future__ import annotations

import numpy as np

import pix
from pix import C, smooth


class Fig:
    def __init__(self, cv, foot_x, foot_y, height, key=(-0.6, -0.5, 0.6), rim=(0.0, -1.0), rimcol='blood.5',
                 key_k=0.8, amb=0.12, fog=0.0, fogcol='violet.1', steps=6):
        self.cv, self.fx, self.fy, self.h = cv, foot_x, foot_y, height
        self.key, self.rim, self.rimcol = key, rim, rimcol
        self.key_k, self.amb, self.fog, self.fogcol, self.steps = key_k, amb, fog, fogcol, steps
        self.all = np.zeros_like(cv.X)
        self.lean = (0.5, 0.0)  # (pivot y, shear): the body above the pivot leans by shear * (y - pivot)
        self.terminator = None  # lambert threshold for a hard light/shadow split (None = soft)

    def P(self, x, y):
        py, k = self.lean
        if y > py:
            x = x + k * (y - py)
        return (self.fx + x * self.h, self.fy - y * self.h)

    def poly(self, pts):
        return self.cv.poly([self.P(x, y) for x, y in pts])

    def cap(self, a, b, r0, r1):
        return pix.capsule(self.cv, self.P(*a), self.P(*b), r0 * self.h, r1 * self.h)

    def blob(self, c, rx, ry, rot=0.0):
        x, y = self.P(*c)
        return pix.blob(self.cv, x, y, rx * self.h, ry * self.h, rot)

    def shade(self, m, ramp, n=None, radius=0.06, extra=None, rim_k=0.9, key_k=None, lights=None, steps=None,
              rim=True, protect=None):
        """Paint mask m with ramp (list of colour refs), lit by the key (and extra lights), plus a rim."""
        cv = self.cv
        if n is None:
            _, n = pix.volume(m, cv.s, radius=max(1.0, radius * self.h))
        L = lights if lights is not None else [(self.key, self.key_k if key_k is None else key_k)]
        if self.terminator is not None and lights is None:
            lam = pix.lambert(n, L[0][0])
            t0 = self.terminator
            v = self.amb + L[0][1] * smooth(t0 - 0.04, t0 + 0.04, lam) * (0.55 + 0.45 * lam)
        else:
            v = pix.lit_value(n, L, self.amb)
        if extra is not None:
            v = v + extra
        st = steps or self.steps
        col = pix.lut(pix.ramp_lin(ramp), np.round(np.clip(v, 0, 1) * st) / st)
        if self.fog:
            col = col * (1 - self.fog) + C(self.fogcol) * self.fog
        cv.put(m, col, protect=protect)
        if rim:
            rm = pix.edge_toward(m, self.rim[0], self.rim[1], cv.s, 1.0) * m
            rc = C(self.rimcol)
            if self.fog:
                rc = rc * (1 - self.fog * 0.5) + C(self.fogcol) * self.fog * 0.5
            cv.put(rm * rim_k, rc)
        self.all = np.maximum(self.all, m)
        return v

    def flat(self, m, ref, k=1.0):
        col = C(ref)
        if self.fog:
            col = col * (1 - self.fog) + C(self.fogcol) * self.fog
        self.cv.put(m * k, col)
        self.all = np.maximum(self.all, m)

    def folds(self, tilt, period, seed=0, amp=0.22):
        """Cloth folds running roughly vertically (tilt = radians from vertical, + leans right at the top):
        ridges and troughs with uneven spacing, sharper troughs, fading toward the waist."""
        X, Y = self.cv.X, self.cv.Y
        c, s = np.cos(tilt), np.sin(tilt)
        across = (X * c + Y * s) / (period * self.h)
        wob = 2.2 * pix.fbm(X / (0.25 * self.h), Y / (0.5 * self.h), 2, seed)
        w = np.sin(2 * np.pi * across + wob)
        return amp * (np.sign(w) * np.abs(w) ** 0.6) - amp * 0.3 * (w < -0.6)

    def shadow(self, w=0.35, k=0.6, col='night.0'):
        cv = self.cv
        m = cv.ellipse(self.fx, self.fy, w * self.h, 0.045 * self.h + 1)
        cv.put(m * k * (1 - self.all), C(col))
