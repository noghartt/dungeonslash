"""mesh — flat-shaded 3-D blocks projected onto the canvas (painter's algorithm), for architecture seen from afar.

Build a list of faces (convex polygons in world space with an outward normal) from boxes, gabled roofs and
pyramids placed on a local frame (u along the building's axis, v across it, y up), rotated by a yaw and set at
a distance; then draw back to front. Each face gets a value from its normal (key light + sky light) so the
building reads as a mass, not as a cut-out."""
from __future__ import annotations

import numpy as np


class Mesh:
    def __init__(self, yaw_deg=35.0, origin=(0.0, 0.0, 300.0)):
        t = np.radians(yaw_deg)
        self.a = np.array([np.cos(t), 0.0, np.sin(t)])  # local u (building axis)
        self.b = np.array([-np.sin(t), 0.0, np.cos(t)])  # local v (across)
        self.o = np.array(origin, float)
        self.faces = []  # (points (k,3), normal (3,), tag)

    def W(self, u, v, y):
        return self.o + self.a * u + self.b * v + np.array([0.0, y, 0.0])

    def _face(self, pts, tag, inside):
        """inside: a local (u, v, y) point inside the solid; the normal is flipped to point away from it."""
        P = np.array([self.W(*p) for p in pts])
        n = np.cross(P[1] - P[0], P[2] - P[0])
        n /= np.linalg.norm(n) + 1e-12
        if np.dot(n, P.mean(0) - self.W(*inside)) < 0:
            n = -n
        self.faces.append((P, n, tag))

    def box(self, u0, u1, v0, v1, y0, y1, tag='wall', top=True):
        q = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        ins = ((u0 + u1) / 2, (v0 + v1) / 2, (y0 + y1) / 2)
        for (pu0, pv0), (pu1, pv1) in zip(q, q[1:] + q[:1]):
            self._face([(pu0, pv0, y0), (pu0, pv0, y1), (pu1, pv1, y1), (pu1, pv1, y0)], tag, ins)
        if top:
            self._face([(u0, v0, y1), (u0, v1, y1), (u1, v1, y1), (u1, v0, y1)], 'roof', ins)

    def gable_roof(self, u0, u1, v0, v1, y0, rise, along=True, tag='roof'):
        """Ridge along u (along=True) or along v."""
        ins = ((u0 + u1) / 2, (v0 + v1) / 2, y0 + rise * 0.3)
        if along:
            vm = (v0 + v1) / 2
            self._face([(u0, v0, y0), (u0, vm, y0 + rise), (u1, vm, y0 + rise), (u1, v0, y0)], tag, ins)
            self._face([(u1, v1, y0), (u1, vm, y0 + rise), (u0, vm, y0 + rise), (u0, v1, y0)], tag, ins)
            self._face([(u0, v1, y0), (u0, vm, y0 + rise), (u0, v0, y0)], 'gable', ins)
            self._face([(u1, v0, y0), (u1, vm, y0 + rise), (u1, v1, y0)], 'gable', ins)
        else:
            um = (u0 + u1) / 2
            self._face([(u1, v0, y0), (um, v0, y0 + rise), (um, v1, y0 + rise), (u1, v1, y0)], tag, ins)
            self._face([(u0, v1, y0), (um, v1, y0 + rise), (um, v0, y0 + rise), (u0, v0, y0)], tag, ins)
            self._face([(u0, v0, y0), (um, v0, y0 + rise), (u1, v0, y0)], 'gable', ins)
            self._face([(u1, v1, y0), (um, v1, y0 + rise), (u0, v1, y0)], 'gable', ins)

    def lean_to(self, u0, u1, v_in, v_out, y_in, y_out, tag='roof'):
        self._face([(u0, v_out, y_out), (u0, v_in, y_in), (u1, v_in, y_in), (u1, v_out, y_out)], tag,
                   ((u0 + u1) / 2, (v_in + v_out) / 2, min(y_in, y_out) - 1.0))

    def quad(self, pts, tag, inside):
        self._face(pts, tag, inside)

    def pyramid(self, uc, vc, half, y0, h, tag='spire', sides=4):
        pts = []
        for k in range(sides):
            ang = (k + 0.5) / sides * 2 * np.pi
            pts.append((uc + np.cos(ang) * half, vc + np.sin(ang) * half))
        for p, q in zip(pts, pts[1:] + pts[:1]):
            self._face([(p[0], p[1], y0), (uc, vc, y0 + h), (q[0], q[1], y0)], tag, (uc, vc, y0 + h * 0.2))

    def prism(self, uc, vc, half, y0, y1, tag='wall', sides=8):
        pts = []
        for k in range(sides):
            ang = (k + 0.5) / sides * 2 * np.pi
            pts.append((uc + np.cos(ang) * half, vc + np.sin(ang) * half))
        for p, q in zip(pts, pts[1:] + pts[:1]):
            self._face([(p[0], p[1], y0), (p[0], p[1], y1), (q[0], q[1], y1), (q[0], q[1], y0)], tag, (uc, vc, (y0 + y1) / 2))

    def project(self, P, F, cx, cy, cam=(0.0, 0.0, 0.0)):
        cam = np.asarray(cam, float)
        d = P - cam
        return np.stack([cx + F * d[:, 0] / d[:, 2], cy - F * d[:, 1] / d[:, 2]], -1)

    def draw(self, cv, F, cx, cy, shade_fn, cam=(0.0, 0.0, 0.0)):
        """shade_fn(normal, tag) -> linear rgb; returns the union mask and a list of (screen pts, normal, tag)."""
        cam = np.asarray(cam, float)
        order = sorted(self.faces, key=lambda f: -np.linalg.norm(f[0].mean(0) - cam))
        union = np.zeros_like(cv.X)
        drawn = []
        for P, n, tag in order:
            c = P.mean(0)
            # make the normal point outward-ish toward the camera test: cull faces turned away
            if np.dot(n, cam - c) <= 0:
                continue
            S = self.project(P, F, cx, cy, cam)
            m = cv.poly([tuple(p) for p in S])
            cv.put(m, shade_fn(n, tag))
            union = np.maximum(union, m)
            drawn.append((S, n, tag))
        return union, drawn
