"""fig.py - figures, props and view models as relief sprites.

A Sprite is built from parts (capsules, ellipses, pillowed polygons, cloth with folds). Every part carries an albedo
and a little height field; parts are merged through a z-buffer, normals come from each part's own relief, and the
whole thing is lit by the scene's lights (directional, or point lights given in screen space), with light quantized
into a few ragged bands so the result lands in clean pixel clusters. Then: contact shadow, 1-px outline, fog."""
import numpy as np
from px import *


def cap(ax, ay, bx, by, ra, rb=None, bulge=1.0):
    """capsule relief -> mask, height, t (0..1 along the axis)"""
    d, t = sd_seg(X, Y, ax, ay, bx, by, ra, rb)
    r = ra + ((rb if rb is not None else ra) - ra) * t
    rel = np.clip((d + r) / np.maximum(r, 1e-6), 0, 1)
    return d < 0, r * np.sqrt(1 - rel * rel) * bulge, t


def ell(cx, cy, rx, ry, bulge=1.0, rot=0.0):
    dx = X - cx; dy = Y - cy
    if rot:
        c, s = np.cos(rot), np.sin(rot)
        dx, dy = dx * c + dy * s, -dx * s + dy * c
    k = np.hypot(dx / rx, dy / ry)
    return k < 1, min(rx, ry) * np.sqrt(np.clip(1 - k * k, 0, 1)) * bulge


def pillow(mask, R, hmax=None):
    """round the edge of any mask: height rises over R px from the outline"""
    d = ndi.distance_transform_edt(mask)
    k = np.clip(d / R, 0, 1)
    return (hmax if hmax is not None else R) * np.sqrt(1 - (1 - k) ** 2)


def ridge(mask, ax, ay, bx, by, half_w, hmax):
    """a blade: height falls linearly from the centre line a-b to the edges"""
    d, _ = sd_seg(X, Y, ax, ay, bx, by, 0.0)
    return np.where(mask, hmax * np.clip(1 - d / half_w, 0, 1), 0)


class Sprite:
    def __init__(self):
        self.z = np.full((H, W), -1e9)
        self.alb = np.zeros((H, W, 3)); self.n = np.zeros((H, W, 3)); self.n[..., 2] = 1
        self.mask = np.zeros((H, W), bool)
        self.spec = np.zeros((H, W)); self.shin = np.full((H, W), 12.0)
        self.emis = np.zeros((H, W, 3))
        self.part = np.zeros((H, W), np.int32); self._pid = 0
        self.flat = np.zeros((H, W), bool)       # parts that ignore light (emissive glass, eyes)

    def add(self, mask, height=None, alb=None, z0=0.0, spec=0.0, shin=12.0, emis=None, nscale=1.0, flat=False, over=False, top=False):
        """merge a part. over=True ignores the z-test (decals: stitches, rivet shadows, engraving)"""
        if height is None:
            height = np.zeros((H, W))
        hh = np.where(mask, height, 0.0)
        gy, gx = np.gradient(hh)
        n = np.stack([-gx * nscale, -gy * nscale, np.ones_like(gx)], -1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        if top and (mask & self.mask).any():        # sit on whatever is already there (masks, trims, belts)
            z0 = float(self.z[mask & self.mask].max()) + 0.5 + z0 * 0
        zz = z0 + hh
        w = mask & ((zz > self.z) | over)
        self._pid += 1
        self.z[w] = np.maximum(zz[w], self.z[w]) if over else zz[w]
        if alb is not None:
            self.alb[w] = alb[w] if getattr(alb, 'ndim', 1) == 3 else alb
        if not over:
            self.n[w] = n[w]; self.part[w] = self._pid
        self.spec[w] = spec; self.shin[w] = shin
        self.emis[w] = (emis[w] if getattr(emis, 'ndim', 1) == 3 else emis) if emis is not None else 0
        self.flat[w] = flat
        self.mask |= w
        return w

    def tint(self, mask, f):
        """multiply albedo (grain, grime, engraving)"""
        m = mask & self.mask
        self.alb[m] = self.alb[m] * (f[m][:, None] if getattr(f, 'ndim', 0) == 2 else f)

    def shade(self, amb, lights, bands=6, jitter=0.35, ao=0.55, ao_r=2.2, seed=0, amb_low=None):
        """-> rgb (H,W,3) for the masked pixels.
        lights: dicts with col and either dir=(x,y,z) [toward the light; y down, z to the viewer]
        or pos=(x,y,z) in pixels with radius (point light in screen space)."""
        n = self.n
        jit = (hash2(X, Y, 900 + seed) - 0.5) * jitter
        amb = np.asarray(amb, float)
        if amb_low is None:
            L = np.broadcast_to(amb, (H, W, 3)).copy()
        else:
            k = (n[..., 1] * 0.5 + 0.5)[..., None]          # normals pointing down the screen take the low ambient
            L = amb * (1 - k) + np.asarray(amb_low, float) * k
        S = np.zeros((H, W, 3))
        for lt in lights:
            col = np.asarray(lt['col'], float)
            if 'dir' in lt:
                d = np.asarray(lt['dir'], float); d = d / np.linalg.norm(d)
                lx, ly, lz = d[0], d[1], d[2]; att = 1.0
            else:
                px_, py_, pz_ = lt['pos']
                dx = px_ - X; dy = py_ - Y; dz = pz_ - np.maximum(self.z, -50)
                dist = np.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6
                lx, ly, lz = dx / dist, dy / dist, dz / dist
                att = 1.0 / (1.0 + (dist / lt.get('radius', 60.0)) ** 2)
            wrap = lt.get('wrap', 0.1)
            ndl = np.clip((n[..., 0] * lx + n[..., 1] * ly + n[..., 2] * lz + wrap) / (1 + wrap), 0, 1) * att
            q = np.floor(np.clip(ndl, 0, 1) * bands + 0.5 + jit) / bands if bands else ndl
            L = L + np.clip(q, 0, 1.5)[..., None] * col
            # blinn highlight toward the viewer
            hx, hy, hz = lx, ly, lz + 1.0
            hn = np.sqrt(hx * hx + hy * hy + hz * hz) + 1e-6
            ndh = np.clip((n[..., 0] * hx + n[..., 1] * hy + n[..., 2] * hz) / hn, 0, 1)
            sp = (ndh ** self.shin) * self.spec * att
            sp = np.where(sp > 0.5, 1.0, np.where(sp > 0.18, 0.45, 0.0)) * self.spec
            S = S + sp[..., None] * col
        if ao:
            zf = np.where(self.mask, self.z, np.nan)
            zc = np.where(self.mask, self.z, self.z[self.mask].min() if self.mask.any() else 0)
            zb = blur(zc, ao_r)
            occ = np.clip((zb - zc) / 3.0, 0, 1)
            L = L * (1 - ao * occ)[..., None]
        rgb = self.alb * L + S
        rgb = np.where(self.flat[..., None], self.alb, rgb) + self.emis
        return rgb

    def creases(self, thr=2.5):
        """pixels on the low side of a depth step between two parts (drawn dark: selective inner outline)"""
        z = np.where(self.mask, self.z, -1e9)
        out = np.zeros((H, W), bool)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            zn = shift(z, dx, dy, fill=-1e9); pn = shift(self.part, dx, dy)
            out |= self.mask & (zn - z > thr) & (pn != self.part) & (zn > -1e8)
        return out

    def draw(self, cv, amb, lights, outline=None, crease=0.55, fog=None, shadow=None, **kw):
        """shade and composite onto a Canvas. outline: rgb for the 1-px ring (None = no ring).
        fog: (rgb, amount). shadow: (dx, dy, strength) simple drop shadow onto what is already painted."""
        rgb = self.shade(amb, lights, **kw)
        m = self.mask
        if shadow is not None:
            dx, dy, s = shadow
            sm = shift(m, dx, dy) & ~m
            cv.rgb[sm] *= (1 - s)
        if crease:
            cr = self.creases()
            rgb[cr] *= crease
        if fog is not None:
            fc, fa = fog
            rgb = rgb * (1 - fa) + np.asarray(fc, float) * fa
        cv.rgb[m] = rgb[m]
        cv.emis[m] = self.emis[m] * (1 - (fog[1] if fog else 0))
        cv.nodither |= m; cv.dmask[m] = 0
        if outline is not None:
            ring = outline_of(m)
            oc = np.asarray(outline, float)
            if fog is not None:
                oc = oc * (1 - fog[1]) + np.asarray(fog[0], float) * fog[1]
            cv.rgb[ring] = oc; cv.emis[ring] = 0
            cv.nodither |= ring
        return m


def folds(u, v, n=7, depth=2.2, seed=0, flare=0.6, wobble=0.25):
    """drapery relief in cloth space: u across (0..1), v down (0..1). Folds hang from the top and deepen downward."""
    ph = u * n + wobble * np.sin(v * 5.0 + seed) + 0.35 * (vnoise(u * 3 + seed, v * 2.2, seed) - .5)
    tri = np.abs(np.mod(ph, 1.0) - 0.5) * 2            # 0 valley .. 1 crest
    prof = tri ** 0.8
    return depth * (0.35 + flare * v) * prof


def leather(seed=0, sx=2.2, sy=2.2):
    return 0.86 + 0.28 * fbm(X / sx, Y / sy, 3, seed=seed)


def woodgrain(ax, ay, bx, by, seed=0, freq=0.9):
    """grain running along a-b"""
    dx = bx - ax; dy = by - ay; ln = np.hypot(dx, dy) + 1e-9
    along = ((X - ax) * dx + (Y - ay) * dy) / ln
    across = ((X - ax) * -dy + (Y - ay) * dx) / ln
    g = fbm(along / 14.0, across * freq, 3, seed=seed)
    return 0.8 + 0.4 * g
