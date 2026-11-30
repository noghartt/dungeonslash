"""rm.py - a small numpy sphere-tracer: real perspective, real light, for painting interiors and towns.

The scene is a list of signed-distance functions with material names. One ray per screen pixel of the 640x360 grid
(no supersampling, so every edge lands on the pixel grid), giving a G-buffer (depth, position, normal, material).
Materials are procedural and hard-edged (px/paint2d generators evaluated in world space, faded by distance), light
is smooth; the frame script composes them and px.finish() quantizes to the palette."""
import numpy as np
from px import *


def vnorm(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


# ---------------------------------------------------------------------------------------------- SDF primitives (p: (N,3))
def sd_box3(p, c, b, r=0.0):
    q = np.abs(p - np.asarray(c, float)) - (np.asarray(b, float) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r


def sd_sphere(p, c, r):
    return np.linalg.norm(p - np.asarray(c, float), axis=-1) - r


def sd_cyl_y(p, c, r, h):
    """vertical cylinder centred at c, radius r, half-height h"""
    dx = np.hypot(p[:, 0] - c[0], p[:, 2] - c[2]) - r
    dy = np.abs(p[:, 1] - c[1]) - h
    return np.minimum(np.maximum(dx, dy), 0) + np.hypot(np.maximum(dx, 0), np.maximum(dy, 0))


def sd_capsule3(p, a, b, r):
    a = np.asarray(a, float); b = np.asarray(b, float)
    pa = p - a; ba = b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0, 1)
    return np.linalg.norm(pa - ba[None] * h[:, None], axis=-1) - r


def sd_prism_x(p, c, hw, hh, hl):
    """gable roof: triangular prism, ridge along x, base half-width hw (in z), height hh, half-length hl. c = base centre"""
    q = p - np.asarray(c, float)
    z = np.abs(q[:, 2]); y = q[:, 1]
    nrm = np.hypot(hh, hw)
    d2 = np.maximum((z * hh + y * hw - hw * hh) / nrm, -y)
    return np.maximum(d2, np.abs(q[:, 0]) - hl)


def sd_prism_z(p, c, hw, hh, hl):
    """gable roof with the ridge along z, base half-width hw (in x)"""
    q = p - np.asarray(c, float)
    x = np.abs(q[:, 0]); y = q[:, 1]
    nrm = np.hypot(hh, hw)
    d2 = np.maximum((x * hh + y * hw - hw * hh) / nrm, -y)
    return np.maximum(d2, np.abs(q[:, 2]) - hl)


def sd_pyramid(p, c, hw, hh):
    """square spire: base half-width hw at c (base centre), apex hh above"""
    q = p - np.asarray(c, float)
    m = np.maximum(np.abs(q[:, 0]), np.abs(q[:, 2]))
    nrm = np.hypot(hh, hw)
    return np.maximum((m * hh + q[:, 1] * hw - hw * hh) / nrm, -q[:, 1])


def sd_cone_y(p, c, r, hh):
    q = p - np.asarray(c, float)
    m = np.hypot(q[:, 0], q[:, 2])
    nrm = np.hypot(hh, r)
    return np.maximum((m * hh + q[:, 1] * r - r * hh) / nrm, -q[:, 1])


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def rep(x, period, lo=None, hi=None):
    """domain repetition along one axis: returns the local coordinate; cells limited to [lo, hi] indices if given"""
    i = np.round(x / period)
    if lo is not None:
        i = np.clip(i, lo, hi)
    return x - i * period, i


def with_axis(p, axis, val):
    q = p.copy(); q[:, axis] = val
    return q


def arch_profile(x, y, half_w, spring, rise):
    """2-D signed distance-ish to a pointed (lancet) opening: |x|<half_w below `spring`, two arcs meeting `rise` above"""
    ax = np.abs(x)
    # pointed arch from two circles of radius R centred at (-+ (R - half_w), spring)
    R = (half_w * half_w + rise * rise) / (2 * half_w)
    cx = R - half_w
    d_arc = np.hypot(ax + cx, y - spring) - R
    d_rect = ax - half_w
    return np.where(y > spring, d_arc, d_rect)


# ---------------------------------------------------------------------------------------------- scene + camera
class Scene:
    def __init__(self):
        self.objs = []      # (fn, material)

    def add(self, fn, mat):
        self.objs.append((fn, mat)); return self

    def dist(self, p):
        d = self.objs[0][0](p)
        for fn, _ in self.objs[1:]:
            d = np.minimum(d, fn(p))
        return d

    def ident(self, p):
        D = np.stack([fn(p) for fn, _ in self.objs])
        return D.argmin(0)

    def mats(self):
        return [m for _, m in self.objs]


def bounded(fn, c, b, margin=0.6):
    """evaluate fn only near its bounding box (c, half-size b); elsewhere return the box distance (conservative)"""
    c = np.asarray(c, float); b = np.asarray(b, float)

    def g(p):
        db = sd_box3(p, c, b)
        out = db.copy()
        near = db < margin
        if near.any():
            out[near] = fn(p[near])
        return out
    return g


class Camera:
    def __init__(self, pos, yaw=0.0, focal=343.0, cx=W / 2, cy=H / 2, w=W, h=H):
        """level camera (verticals stay vertical); cy is the horizon row, cx the vanishing column; yaw in radians
        (0 looks down +z, positive turns right)."""
        self.pos = np.asarray(pos, float); self.focal = focal; self.cx = cx; self.cy = cy; self.w = w; self.h = h
        self.f = np.array([np.sin(yaw), 0.0, np.cos(yaw)])
        self.r = np.array([np.cos(yaw), 0.0, -np.sin(yaw)])
        self.u = np.array([0.0, 1.0, 0.0])

    def rays(self):
        yy, xx = np.mgrid[0:self.h, 0:self.w].astype(float)
        px = (xx + 0.5 - self.cx) / self.focal; py = (self.cy - yy - 0.5) / self.focal
        d = self.f[None, None] + px[..., None] * self.r + py[..., None] * self.u
        return vnorm(d).reshape(-1, 3)

    def project(self, p):
        """world point(s) -> (sx, sy, depth along the view axis)"""
        q = np.asarray(p, float) - self.pos
        z = q @ self.f
        return self.cx + (q @ self.r) / z * self.focal, self.cy - (q @ self.u) / z * self.focal, z

    def px_size(self, depth):
        return depth / self.focal


def march(scene, ro, rd, tmax=120.0, steps=200, relax=0.92, focal=343.0, t0=0.02):
    n = rd.shape[0]
    t = np.full(n, t0); hit = np.zeros(n, bool)
    act = np.arange(n)
    for _ in range(steps):
        if act.size == 0:
            break
        ta = t[act]
        o = ro if np.ndim(ro) == 1 else ro[act]
        d = scene.dist(o + rd[act] * ta[:, None])
        done = d < (0.35 * ta / focal + 2e-4)
        ta = ta + np.where(done, 0, d * relax)
        t[act] = ta
        far = ta > tmax
        hit[act[done]] = True
        act = act[~(done | far)]
    return t, hit


def normals(scene, p, h):
    """central differences with a per-point step h (N,)"""
    n = np.zeros_like(p)
    for a in range(3):
        e = np.zeros(3); e[a] = 1
        n[:, a] = scene.dist(p + e[None] * h[:, None]) - scene.dist(p - e[None] * h[:, None])
    return vnorm(n)


def ambient_occlusion(scene, p, n, scale=0.25, samples=5):
    occ = np.zeros(p.shape[0]); w = 1.0
    for i in range(1, samples + 1):
        hgt = scale * i / samples
        occ += w * (hgt - scene.dist(p + n * hgt))
        w *= 0.7
    return np.clip(1 - 1.6 * occ / scale, 0, 1)


def soft_shadow(scene, p, n, ldir, maxt, k=10.0, steps=36, bias=0.03):
    """ldir: (3,) or (N,3) unit vectors toward the light; maxt: scalar or (N,) distance to the light"""
    n_ = p.shape[0]
    ld = np.broadcast_to(ldir, (n_, 3))
    mt = np.broadcast_to(np.asarray(maxt, float), (n_,))
    o = p + n * bias
    t = np.full(n_, bias * 1.5); res = np.ones(n_)
    act = np.arange(n_)
    for _ in range(steps):
        if act.size == 0:
            break
        ta = t[act]
        d = scene.dist(o[act] + ld[act] * ta[:, None])
        res[act] = np.minimum(res[act], np.clip(k * d / ta, 0, 1))
        ta = ta + np.clip(d, 0.015, 0.6)
        t[act] = ta
        act = act[(ta < mt[act]) & (res[act] > 0.02)]
    return np.clip(res, 0, 1)


class GBuffer:
    pass


def render(scene, cam, tmax=120.0, steps=220, ao=True, ao_scale=0.3):
    rd = cam.rays()
    t, hit = march(scene, cam.pos, rd, tmax=tmax, steps=steps, focal=cam.focal)
    g = GBuffer()
    g.hit = hit.reshape(cam.h, cam.w)
    g.t = np.where(hit, t, tmax).reshape(cam.h, cam.w)
    g.rd = rd.reshape(cam.h, cam.w, 3)
    idx = np.nonzero(hit)[0]
    p = cam.pos + rd[idx] * t[idx, None]
    h = np.maximum(0.0015, 0.6 * t[idx] / cam.focal)
    n = normals(scene, p, h)
    mid = scene.ident(p)
    g.idx = idx
    g.p = p; g.n = n; g.mid = mid
    g.ao = ambient_occlusion(scene, p, n, scale=ao_scale) if ao else np.ones(len(idx))
    g.mats = scene.mats()
    g.px = t[idx] / cam.focal            # world size of one pixel at the hit
    g.depth = (g.rd @ cam.f) * g.t       # along the view axis
    return g


def mat_mask(g, name):
    """boolean over hit points: material name (prefix match with '*')"""
    names = g.mats
    if name.endswith('*'):
        ids = [i for i, m in enumerate(names) if m.startswith(name[:-1])]
    else:
        ids = [i for i, m in enumerate(names) if m == name]
    return np.isin(g.mid, ids)


def planar_uv(p, n):
    """pick the projection plane by the dominant normal axis. -> u, v, axis (0 wall facing x, 1 floor/ceiling, 2 wall facing z)"""
    ax = np.abs(n).argmax(1)
    u = np.where(ax == 0, p[:, 2], p[:, 0])
    v = np.where(ax == 1, p[:, 2], p[:, 1])
    return u, v, ax


def light_point(p, n, pos, col, radius, wrap=0.15, scene=None, k=10.0, steps=30):
    """-> (N,3) irradiance from a point light with a soft range"""
    L = np.asarray(pos, float) - p
    d = np.linalg.norm(L, axis=-1)
    L = L / (d[:, None] + 1e-9)
    ndl = np.clip(((n * L).sum(-1) + wrap) / (1 + wrap), 0, 1)
    att = 1.0 / (1.0 + (d / radius) ** 2) * np.clip(1.2 - d / (radius * 5.0), 0, 1)
    sh = soft_shadow(scene, p, n, L, d, k=k, steps=steps) if scene is not None else 1.0
    return (ndl * att * sh)[:, None] * np.asarray(col, float)[None]


def light_dir(p, n, direction, col, wrap=0.0, scene=None, maxt=40.0, k=14.0, steps=40):
    L = vnorm(np.asarray(direction, float))
    ndl = np.clip(((n * L).sum(-1) + wrap) / (1 + wrap), 0, 1)
    sh = soft_shadow(scene, p, n, L, maxt, k=k, steps=steps) if scene is not None else 1.0
    return (ndl * sh)[:, None] * np.asarray(col, float)[None]


def hemi(n, sky, ground):
    k = (n[:, 1] * 0.5 + 0.5)[:, None]
    return np.asarray(ground, float)[None] * (1 - k) + np.asarray(sky, float)[None] * k


def to_image(g, vals, fill=0.0):
    """scatter per-hit values (N,) or (N,3) back to the image"""
    shp = g.hit.shape + (() if vals.ndim == 1 else (vals.shape[1],))
    out = np.full(shp, fill, float)
    flat = out.reshape((-1,) + shp[2:])
    flat[g.idx] = vals
    return out
