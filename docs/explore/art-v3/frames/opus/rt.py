"""rt — a tiny numpy ray caster for the interior frames (painted architecture with real light).

Every paint sample of the Canvas gets a camera ray. Primitives (axis-aligned planes with cut-outs, boxes, vertical
cylinders, a pointed barrel vault) are intersected analytically; the nearest hit gives position, normal, material
id and surface (u, v) in world units. Frames then texture the materials procedurally in (u, v), light them with
point lights (falloff + N.L), a directional key whose visibility is tested against a "sky hole" function (broken
roofs, windows: shafts land in the right places), fog by distance, volumetric shafts by ray-marching, and mirror
reflections for water. World units: 1 = one grid cell of the game (a human is ~0.85 tall, eye at 0.5).
"""
from __future__ import annotations

import numpy as np

INF = 1e9


def norm(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


class Camera:
    def __init__(self, cv, pos=(0, 0.5, 0), yaw=0.0, pitch=0.0, f=343.0, cx=320.0, cy=180.0):
        self.pos = np.array(pos, np.float64)
        dx = (cv.X - cx) / f
        dy = -(cv.Y - cy) / f
        d = np.stack([dx, dy, np.ones_like(dx)], -1)
        cp, sp = np.cos(pitch), np.sin(pitch)
        y2 = d[..., 1] * cp + d[..., 2] * sp
        z2 = -d[..., 1] * sp + d[..., 2] * cp
        d = np.stack([d[..., 0], y2, z2], -1)
        cy_, sy_ = np.cos(yaw), np.sin(yaw)
        x3 = d[..., 0] * cy_ + d[..., 2] * sy_
        z3 = -d[..., 0] * sy_ + d[..., 2] * cy_
        self.D = norm(np.stack([x3, d[..., 1], z3], -1))
        self.O = np.broadcast_to(self.pos, self.D.shape).copy()
        self.f, self.cx, self.cy = f, cx, cy
        self.yaw, self.pitch = yaw, pitch

    def project(self, p):
        """World point -> (screen x, y, depth). Ignores yaw/pitch beyond small angles (good for placement)."""
        v = np.asarray(p, np.float64) - self.pos
        cy_, sy_ = np.cos(-self.yaw), np.sin(-self.yaw)
        x = v[0] * cy_ + v[2] * sy_
        z = -v[0] * sy_ + v[2] * cy_
        cp, sp = np.cos(-self.pitch), np.sin(-self.pitch)
        y = v[1] * cp + z * sp
        z2 = -v[1] * sp + z * cp
        return self.cx + x / z2 * self.f, self.cy - y / z2 * self.f, z2


class Scene:
    def __init__(self):
        self.prims = []

    # each primitive: (kind, params, mat)
    def plane(self, axis, c, lo, hi, mat, cut=None, facing=None):
        """Axis-aligned plane axis=c (axis 0=x,1=y,2=z); lo/hi = bounds on the other two axes (in axis order).
        cut(u, v) -> bool array: holes. facing: +1/-1 to keep only rays hitting from that side (None = both)."""
        self.prims.append(('plane', dict(axis=axis, c=c, lo=lo, hi=hi, cut=cut, facing=facing), mat))

    def box(self, lo, hi, mat):
        self.prims.append(('box', dict(lo=np.array(lo, float), hi=np.array(hi, float)), mat))

    def cyl(self, x, z, r, y0, y1, mat):
        self.prims.append(('cyl', dict(x=x, z=z, r=r, y0=y0, y1=y1), mat))

    def vault(self, half_w, spring, rise, z0, z1, mat, x0=0.0, cut=None):
        """Pointed barrel vault along z: span 2*half_w centred on x0, springing at y=spring, apex at spring+rise.
        cut(x, z) -> bool: holes (a broken roof)."""
        # two arcs through (x0 +- half_w, spring) and the apex (x0, spring + rise); centres on the springing line
        w, h = half_w, rise
        e = (h * h - w * w) / (2 * w)  # centre offset from the axis toward the opposite side
        R = w + e
        self.prims.append(('vault', dict(x0=x0, w=w, e=e, R=R, spring=spring, z0=z0, z1=z1, cut=cut), mat))

    # ------------------------------------------------------------------
    def trace(self, O, D, skip_mats=()):
        shp = D.shape[:-1]
        T = np.full(shp, INF)
        M = np.full(shp, -1, np.int32)
        N = np.zeros(D.shape)
        UV = np.zeros(shp + (2,))
        for kind, p, mat in self.prims:
            if mat in skip_mats:
                continue
            if kind == 'plane':
                a = p['axis']
                o = [i for i in range(3) if i != a]
                with np.errstate(divide='ignore', invalid='ignore'):
                    t = (p['c'] - O[..., a]) / D[..., a]
                ok = (t > 1e-4) & np.isfinite(t)
                if p['facing'] is not None:
                    ok &= np.sign(-D[..., a]) == p['facing']
                P0 = O[..., o[0]] + D[..., o[0]] * t
                P1 = O[..., o[1]] + D[..., o[1]] * t
                ok &= (P0 >= p['lo'][0]) & (P0 <= p['hi'][0]) & (P1 >= p['lo'][1]) & (P1 <= p['hi'][1])
                if p['cut'] is not None:
                    ok &= ~p['cut'](P0, P1)
                hit = ok & (t < T)
                T = np.where(hit, t, T)
                M = np.where(hit, mat, M)
                n = np.zeros(3)
                n[a] = 1
                nn = np.where((D[..., a] > 0)[..., None], -n, n)
                N = np.where(hit[..., None], nn, N)
                uvp = np.stack([P1, P0], -1) if a == 0 else np.stack([P0, P1], -1)  # x-walls: (z, y)
                UV = np.where(hit[..., None], uvp, UV)
            elif kind == 'box':
                lo, hi = p['lo'], p['hi']
                with np.errstate(divide='ignore', invalid='ignore'):
                    inv = 1.0 / D
                    t1 = (lo - O) * inv
                    t2 = (hi - O) * inv
                tmin = np.nanmax(np.minimum(t1, t2), -1)
                tmax = np.nanmin(np.maximum(t1, t2), -1)
                ok = (tmax >= tmin) & (tmin > 1e-4)
                hit = ok & (tmin < T)
                tt = tmin
                P = O + D * tt[..., None]
                # face normal: the axis whose slab produced tmin
                ax = np.argmax(np.minimum(t1, t2), -1)
                n = np.zeros(D.shape)
                for a in range(3):
                    s = -np.sign(D[..., a])
                    n[..., a] = np.where(ax == a, s, 0)
                T = np.where(hit, tt, T)
                M = np.where(hit, mat, M)
                N = np.where(hit[..., None], n, N)
                u = np.where(ax == 0, P[..., 2], P[..., 0])
                v = np.where(ax == 1, P[..., 2], P[..., 1])
                UV = np.where(hit[..., None], np.stack([u, v], -1), UV)
            elif kind == 'cyl':
                ox = O[..., 0] - p['x']
                oz = O[..., 2] - p['z']
                a_ = D[..., 0] ** 2 + D[..., 2] ** 2
                b_ = 2 * (ox * D[..., 0] + oz * D[..., 2])
                c_ = ox ** 2 + oz ** 2 - p['r'] ** 2
                disc = b_ * b_ - 4 * a_ * c_
                sq = np.sqrt(np.maximum(disc, 0))
                with np.errstate(divide='ignore', invalid='ignore'):
                    t = (-b_ - sq) / (2 * a_)
                y = O[..., 1] + D[..., 1] * t
                ok = (disc > 0) & (t > 1e-4) & (y >= p['y0']) & (y <= p['y1'])
                hit = ok & (t < T)
                P = O + D * t[..., None]
                n = np.stack([P[..., 0] - p['x'], np.zeros_like(t), P[..., 2] - p['z']], -1) / p['r']
                T = np.where(hit, t, T)
                M = np.where(hit, mat, M)
                N = np.where(hit[..., None], n, N)
                ang = np.arctan2(P[..., 2] - p['z'], P[..., 0] - p['x'])
                UV = np.where(hit[..., None], np.stack([ang * p['r'], P[..., 1]], -1), UV)
            elif kind == 'vault':
                for side in (-1, 1):
                    # arc for the half x0 + side*[0, w]: centre at x0 - side*e
                    cx = p['x0'] - side * p['e']
                    ox = O[..., 0] - cx
                    oy = O[..., 1] - p['spring']
                    a_ = D[..., 0] ** 2 + D[..., 1] ** 2
                    b_ = 2 * (ox * D[..., 0] + oy * D[..., 1])
                    c_ = ox ** 2 + oy ** 2 - p['R'] ** 2
                    disc = b_ * b_ - 4 * a_ * c_
                    sq = np.sqrt(np.maximum(disc, 0))
                    with np.errstate(divide='ignore', invalid='ignore'):
                        t = (-b_ + sq) / (2 * a_)  # far root: we are inside
                    P = O + D * t[..., None]
                    xs = (P[..., 0] - p['x0']) * side
                    ok = (disc > 0) & (t > 1e-4) & (xs >= 0) & (xs <= p['w']) & (P[..., 1] >= p['spring']) \
                        & (P[..., 2] >= p['z0']) & (P[..., 2] <= p['z1'])
                    if p['cut'] is not None:
                        ok &= ~p['cut'](P[..., 0], P[..., 2])
                    hit = ok & (t < T)
                    n = -np.stack([P[..., 0] - cx, P[..., 1] - p['spring'], np.zeros_like(t)], -1) / p['R']
                    T = np.where(hit, t, T)
                    M = np.where(hit, mat, M)
                    N = np.where(hit[..., None], n, N)
                    ang = np.arctan2(P[..., 1] - p['spring'], (P[..., 0] - cx) * side)
                    UV = np.where(hit[..., None], np.stack([P[..., 2], side * ang * p['R']], -1), UV)
        P = O + D * np.where(T < INF, T, 0)[..., None]
        return dict(t=T, mat=M, N=N, uv=UV, P=P)


def point_light(G, pos, col, k=1.0, radius=4.0, wrap=0.15):
    """Diffuse contribution of a point light (no shadows): (k * col) * N.L * smooth falloff."""
    L = np.asarray(pos, float) - G['P']
    d = np.linalg.norm(L, axis=-1)
    Ln = L / (d[..., None] + 1e-9)
    ndl = np.clip(((G['N'] * Ln).sum(-1) + wrap) / (1 + wrap), 0, 1)
    fall = 1.0 / (1.0 + (d / radius) ** 2 * 4.0) * np.clip(1 - d / (radius * 4), 0, 1)
    return (ndl * fall * k)[..., None] * np.asarray(col)


def sky_visible(P, ldir, roof_y, hole):
    """Is the directional light reaching P? Trace from P along -ldir... toward the light to the plane y=roof_y and
    ask hole(x, z) (bool). ldir points FROM the light (downward)."""
    l = -np.asarray(ldir, float)
    t = (roof_y - P[..., 1]) / (l[1] + 1e-9)
    x = P[..., 0] + l[0] * t
    z = P[..., 2] + l[2] * t
    return hole(x, z) & (t > 0)


def march_shafts(O, D, tmax, ldir, roof_y, hole, steps=48, t_end=40.0, density=None, jitter=None):
    """Accumulated in-scattering along each camera ray through the lit volume under the roof holes."""
    acc = np.zeros(D.shape[:-1])
    tm = np.minimum(tmax, t_end)
    dt = tm / steps
    for i in range(steps):
        tt = (i + 0.5 + (0 if jitter is None else jitter - 0.5)) * dt
        P = O + D * tt[..., None]
        inside = sky_visible(P, ldir, roof_y, hole) & (P[..., 1] < roof_y)
        w = 1.0 if density is None else density(P)
        acc += inside * w * dt
    return acc
