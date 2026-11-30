"""Assemble opaque painted keys at their pivots on the native grid. Each
part begins on a transparent key field rather than borrowing stage pixels.
No interpolated colours; ink the final silhouette once, after posing it.
"""

from studio import *


class Pose:
    def __init__(self):
        self.stage = im.copy()
        self.key = (255, 0, 255)
        self.clear()

    def clear(self):
        im.paste(self.key, (0, 0, W, H))

    def attach(self, pivot=(0, 0), shift=(0, 0), angle=0, mirror=False, shear=0):
        a = np.asarray(im)
        mask = Image.fromarray(np.any(a != self.key, axis=2).astype("uint8") * 255)
        # Invert local-to-stage so the sampler visits each destination pixel.
        z = math.radians(angle)
        c = cos(z)
        s = sin(z)
        m = -1 if mirror else 1
        rot = np.array([[c, -s], [s, c]]) @ np.array([[m, shear], [0, 1]])
        inv = np.linalg.inv(rot)
        origin = np.array(pivot)
        v = origin - inv @ (origin + np.array(shift))
        coeff = (*inv[0], v[0], *inv[1], v[1])

        def project(src):
            return src.transform((W, H), Image.Transform.AFFINE, coeff, Image.Resampling.NEAREST)

        self.stage.paste(project(im), mask=project(mask))
        self.clear()

    def finish(self):
        im.paste(self.stage)
