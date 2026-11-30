#!/usr/bin/env python3
"""Paint the Ossuary FX directly at sprite resolution. Pillow + NumPy; no external media.
Run from anywhere: python scripts/assets/pack_fx.py [--review PATH]
Review GIFs composite the real sheet on the game shot, with its intended blend mode.
"""

import argparse
import json
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
TAU = math.tau
sin, cos = math.sin, math.cos
CLEAR = (0, 0, 0, 0)
RAMPS = {
    k: ["#" + c for c in v.split()]
    for k, v in {
        "steel": "1e2943 506682 93a8b8 c6cacf e6f4ff",
        "holy": "4f240a a65514 eba52e f8cf58 fff0a8",
        "blood": "260509 5c0c14 9e0f24 d4182e ff3a44",
        "fire": "4f240a c42f27 e8462a ff7a36 fff0a8",
        "frost": "1e2943 3a4d6b 5d8fc0 9cc4e4 e6f4ff",
        "occult": "21122e 4b275e 874f96 ab72b4 b8e6cc",
        "blight": "142116 374a25 52652c 9da347 c9c867",
        "smoke": "13111a 272432 353141 46414f 736c78",
    }.items()
}
# No world FxId for atmospheric motes or torch flame; no combat FxId for the mind overlays.
REPLACES = {
    "hit_slash": ["slash"],
    "hit_blunt": [
        "blunt",
        "kick",
        "punch",
        "headbutt",
        "shoulder_charge",
        "stump_bash",
    ],
    "hit_pierce": ["pierce"],
    "blood_burst": ["blood_rain", "hemoplague", "bite"],
    "fire_burst": ["pyre"],
    "torch_flame": [],
    "holy_burst": ["holy_nova", "lux_benedicta"],
    "occult_burst": ["eldritch_gaze", "whispers_of_the_void"],
    "frost_burst": ["grave_chill", "rime_shard"],
    "blight_cloud": ["miasma"],
    "smoke_puff": [],
    "ember_drift": [],
    "aura_holy": ["hallowed", "enchant_holy"],
    "aura_occult": ["cursed", "enchant_curse", "enchant_void"],
    "aura_blight": ["blight", "enchant_poison"],
    "aura_fire": ["burn", "enchant_fire"],
    "aura_frost": ["frostbite", "enchant_frost"],
    "aura_blood": ["bleed", "enchant_blood"],
    "low_hp": ["bleed"],
    "madness": ["cursed"],
    "deaths_door": [],
    "darkness": [],
}
SCREEN = {"low_hp", "madness", "deaths_door", "darkness"}
NORMAL = SCREEN | {
    "occult_burst",
    "smoke_puff",
    "blight_cloud",
    "blood_burst",
    "aura_blood",
    "aura_blight",
}
GORE = {"blood_burst", "aura_blood", "low_hp"}
TECHNIQUES = {
    "blood_burst": "three broken liquid jets and delayed ballistic droplets with wet glints",
    "smoke_puff": "warped billow height field, directional slope shading, eroding air pockets",
    "blight_cloud": "light-absorbing olive gas with porous dithered folds and weakly luminous airborne spores",
    "frost_burst": "eight fractured two-plane glass shards and cold vapor filaments",
    "occult_burst": "black fissure, chipped violet and teal lips, suspended ward fragments",
    "aura_occult": "tapered incense ribbons flickering around the torso",
    "aura_blight": "crawling swamp-gas tongues on the sides of the torso",
    "low_hp": "two-beat liquid vignette with wet menisci and hanging drops",
    "madness": "forked violet braids crawling from all four corners",
    "deaths_door": "iron jambs with fractured crimson heartbeat inlay",
    "darkness": "layered creeping indigo bank with dithered, scalloped wisps",
}


def needle(d, x, y, dx, dy, width, body, glint):
    """Faceted spindle: short butt, long taper and a separate plane facing the light."""
    length = max(0.01, math.hypot(dx, dy))
    nx, ny = -dy / length * width, dx / length * width
    a, b = (x - 0.22 * dx, y - 0.22 * dy), (x + dx, y + dy)
    d.polygon([a, (x - nx, y - ny), b, (x + nx, y + ny)], fill=body)
    d.polygon([a, (x - nx, y - ny), b], fill=glint)


def fire(d, x, y, w, h, phase, r):
    """Carved tongue; a hooked shoulder, thinner fork and bright wax core."""
    for j, (scale, c) in enumerate(
        [(1, r[1]), (0.79, r[2]), (0.55, r[3]), (0.31, r[4])]
    ):
        a, b = w * scale, h * scale
        bend = sin(phase + j * 0.28) * a * 0.9
        d.polygon(
            [
                (x, y),
                (x - a * 0.8, y - b * 0.10),
                (x - a, y - b * 0.35),
                (x - a * 0.6, y - b * 0.57),
                (x - a * 0.62 + bend * 0.4, y - b * 0.78),
                (x - a * 0.25, y - b * 0.62),
                (x + bend * 0.3, y - b * 0.73),
                (x + bend, y - b),
                (x + a * 0.45 + bend * 0.5, y - b * 0.72),
                (x + a * 0.52, y - b * 0.46),
                (x + a * 0.9, y - b * 0.58),
                (x + a, y - b * 0.26),
                (x + a * 0.7, y - b * 0.09),
            ],
            fill=c,
        )


def liquid(d, t, rng):
    """A broken jet flung left from the strike; satellite beads lag under gravity."""
    r = RAMPS["blood"]

    def bead(x, y, size, light=True):
        w, h = size, size * (1 + 0.58 * t)
        d.ellipse((x - w, y - h, x + w, y + h), fill=r[1])
        d.ellipse(
            (x - 0.84 * w, y - 0.85 * h, x + 0.56 * w, y + 0.54 * h),
            fill=r[3] if light else r[2],
        )
        if size > 1.8:
            d.line(
                (x - w * 0.55, y - h * 0.6, x - w * 0.55 + 1, y - h * 0.6),
                fill="#ffb35c" if light else r[4],
            )

    travel = 1 - (1 - t) ** 2
    jet = min(1, travel * 1.55)
    for branch in range(3):
        vx, vy = [(-58, -56), (-46, -77), (-51, -35)][branch]
        path = []
        for i in range(34):
            u = i / 33
            xx = 64 + vx * jet * u + 2 * sin(6 * u + branch) * u
            yy = (
                57
                + vy * jet * u
                + 28 * (jet * u) ** 2
                + 16 * t * t
                + 4 * sin(5 * u + branch) * u
            )
            path.append((xx, yy))
        for i, (xx, yy) in enumerate(path):
            u = i / 33
            if u < max(0, 1.68 * t - 0.4) or (sin(u * 22 + branch) > 1.3 - 1.5 * t):
                continue
            w = (1.6 + 1.4 * sin(u * 14 + branch)) * (1 - 0.8 * t) + 0.75
            w *= 0.78 if branch == 0 else 0.56
            if i:
                d.line([path[i - 1], (xx, yy)], fill=r[2], width=max(1, round(2 * w)))
            if i % 9 == 7:
                bead(xx, yy, w + 0.4, True)
            elif i % 7 < 3:
                d.point((xx, yy - 1), fill=r[3])
    for j in range(29):
        vx = rng.uniform(-62, 9)
        vy = rng.uniform(-64, -8)
        delay = rng.uniform(-0.06, 0.21)
        g = rng.uniform(22, 49)
        size = rng.uniform(0.35, 1.15) if j > 3 else rng.uniform(1.7, 2.5)
        age = max(0, t - delay)
        u = 1 - max(0, 1 - age) ** 2
        xx = 64 + vx * u
        yy = 57 + vy * u + g * age**2
        if age > 0 and age < 1.06 - size * 0.015:
            bead(xx, yy, size * (1 - 0.35 * t), j % 3 == 0)


def fog(d, t, rng, k):
    """Model depth with overlapping rolling ellipsoids in a sheared noise field.
    Slope facing the lantern is bright; undercuts fall into the shadow ramp.
    Separating the lobes and eroding their density opens holes on the decay."""
    mist = k == "frost_burst"
    r = RAMPS["frost" if mist else "blight" if k == "blight_cloud" else "smoke"]
    yy, xx = np.mgrid[0:96, 0:96]
    spread = 1 - (1 - t) ** 2
    wx = xx + 2.4 * np.sin(yy * 0.21 + t * 5) + 1.2 * np.cos(xx * 0.37 + yy * 0.26)
    wy = (
        yy
        + 2.7 * np.sin(xx * 0.18 - t * 4)
        + 1.6 * np.sin(yy * 0.39 - xx * 0.25 + t * 3)
    )
    depth = np.zeros((96, 96))
    grain = (np.sin(wx * 0.51 + wy * 0.21) + np.sin(wy * 0.54 - wx * 0.26)) * 0.5
    for i in range(22):
        vx = rng.uniform(-33, 33)
        vy = rng.uniform(-21, 16)
        size = rng.uniform(6, 15)
        phase = rng.random() * TAU
        cx = 48 + vx * spread + 4 * sin(phase + t * 6)
        cy = 55 + vy * spread - 20 * t + 3 * cos(phase + t * 6)
        rad = size * (0.42 + 1.0 * sin(math.pi * t) ** 0.8)
        q = (
            1
            - ((wx - cx) / rad) ** 2
            - ((wy - cy) / (rad * (0.52 if mist else 0.88))) ** 2
        )
        depth = np.maximum(depth, rad * np.sqrt(np.maximum(0, q)))
    cut = 1 + max(0, t - 0.42) * 16
    turbulence = 2.5 * np.sin(wx * 0.15 - wy * 0.19 + t * 4) + 2 * np.cos(
        wy * 0.23 + t * 5
    )
    # Gas rolls around pockets of clear air; the cavities widen as it disperses.
    cavities = (
        np.maximum(
            0, np.cos(wx * 0.14 + np.sin(wy * 0.19) + t * 4) * np.sin(wy * 0.15 + t * 3)
        )
        ** 2
    )
    density = (
        depth - cut + turbulence * np.minimum(1, depth * 0.18) - cavities * (4 + 16 * t)
    )
    gy, gx = np.gradient(depth)
    hatch = ((xx + 2 * yy) % 4) / 4
    lit = 0.35 * gx + 0.64 * gy + 0.055 * depth + 0.24 * grain + 0.15 * hatch
    threshold = hatch * 2.7
    toxic = k == "blight_cloud"
    if toxic:
        # Olive vapour absorbs light in its belly; only the thin upper folds
        # and a handful of drifting spores catch the sulphur highlight.
        r = ["#142116", "#22331d", "#374a25", "#52652c"]
        threshold = 1.3 + hatch * 6 + cavities * 5
        lit = 0.34 * gx + 0.66 * gy - 0.075 * depth + 0.32 * grain + 0.45 * hatch
    for y, x in zip(*np.nonzero((density > threshold) & (depth > 0))):
        if mist and (density[y, x] > 5.5 or hatch[y, x] > 0.67):
            continue
        shade = np.searchsorted([-0.36, 0.32, 0.94, 1.57], lit[y, x])
        if mist:
            shade = 1 if shade >= 3 else 0
        if toxic:
            shade = np.searchsorted([-0.80, -0.22, 0.70], lit[y, x])
        d.point((int(x), int(y)), fill=r[shade])
    if toxic:
        for j in range(12):
            x = 48 + rng.uniform(-42, 42) * spread + 2 * sin(t * 6 + j)
            y = 55 + rng.uniform(-40, 22) * spread - 15 * t
            if 0.14 < t < 0.96 and sin(t * 4 + j) > -0.35:
                d.point((x, y), fill="#9da347" if j % 3 else "#c9c867")
                d.point((x + 1, y + 1), fill="#52652c")


def rift(d, t, rng):
    r = RAMPS["occult"]
    f = sin(math.pi * t) ** 0.72
    lips = [[], []]
    for j in range(31):
        u = j / 30
        x = 33 + 30 * u + 2.3 * sin(19 * u) + 2.0 * sin(43 * u)
        y = 48 + (u - 0.5) * (24 + 61 * f)
        w = (
            (sin(math.pi * u) ** 0.68)
            * (1.4 + 8 * f)
            * (1 + 0.34 * sin(28 * u + t * 3))
        )
        lips[0].append((x - w, y))
        lips[1].append((x + w, y))
    d.polygon(lips[0] + lips[1][::-1], fill="#0b0a10")
    for side, pts in enumerate(lips):
        d.line(pts, fill=r[1 + side], width=3)
        for i in [3, 11, 19, 24]:
            d.line(pts[i : i + 5], fill=r[3] if side else "#4e967f", width=2)
            d.line(pts[i + 1 : i + 3], fill="#b8e6cc" if side == 0 else "#aea7aa")
    # Shreds of an interrupted ward: damaged strokes, not a rotating pinwheel.
    for j in range(20):
        u = rng.random()
        side = rng.choice([-1, 1])
        x = 34 + 29 * u + side * rng.uniform(12, 33) * f
        y = 48 + (u - 0.5) * 74 * f
        if j < 5:
            d.line([(x - 2, y + 4), (x + 1, y - 4), (x + 4, y - 5)], fill=r[2], width=2)
            d.line((x, y, x + 4, y + 1), fill=r[3])
        else:
            d.line((x, y, x + 1, y - 2), fill=r[2 + j % 2] if j % 4 else "#4e967f")


def glass(d, t, rng):
    fog(d, t, random.Random(184), "frost_burst")
    r = RAMPS["frost"]
    out = 1 - (1 - t) ** 2
    for i in range(8):
        x = 48 + rng.uniform(-35, 35) * out
        y = 53 + rng.uniform(-36, 18) * out + 8 * t * t
        ang = rng.uniform(-1.3, 0.85) + t * 0.9
        length = rng.uniform(6, 19) * (1 - 0.64 * t)
        u, v = sin(ang), -cos(ang)
        w = rng.uniform(1.5, 4)
        tip = (x + u * length, y + v * length)
        heel = (x - u * length * 0.62, y - v * length * 0.62)
        l = (x - v * w, y + u * w)
        rt = (x + v * w, y - u * w)
        d.polygon([heel, l, tip, rt], fill=r[2])
        d.polygon([heel, rt, tip], fill=r[3])
        d.line([rt, tip], fill=r[4])
        d.line([heel, l], fill=r[1])


def burst(k, d, t, rng):
    x = y = 48
    a = TAU * t
    fade = sin(math.pi * t)
    out = 1 - (1 - t) ** 2
    if k == "blood_burst":
        return liquid(d, t, rng)
    if k.startswith("hit_"):
        blunt = k == "hit_blunt"
        pierce = k == "hit_pierce"
        r = RAMPS["holy" if blunt else "steel"]
        for i in range(25):
            ang = rng.uniform(0, TAU)
            speed = rng.uniform(12, 44)
            vx, vy = cos(ang) * speed, sin(ang) * speed
            size = rng.uniform(0.5, 3.2)
            life = rng.uniform(0.50, 1.25)
            if t > life:
                continue
            xx = x + vx * out
            yy = y + vy * out + 10 * t * t
            s = size * max(0.27, 1 - t / life)
            length = 0.31 * (1 - t) + 0.035
            needle(
                d,
                xx,
                yy,
                -vx * length,
                (-vy + 22 * t) * length,
                s,
                r[1],
                r[2 if t > 0.72 else 3 + i % 2],
            )
        if k == "hit_slash" and t < 0.64:
            # A tapering swept cutting edge, not a straight white strike-through.
            points = []
            inner = []
            for i in range(32):
                u = i / 31
                h = sin(math.pi * u)
                xx = 12 + 72 * u + 5 * t
                yy = 83 - 64 * u - 13 * h - 10 * t
                points.append((xx, yy))
                inner.append((xx + 2 * h, yy + 6 * h * (1 - t)))
            d.polygon(points + inner[::-1], fill=r[2])
            d.line(points, fill=r[4], width=2)
        if pierce and t < 0.57:
            needle(
                d,
                x + 9 * t,
                y - 2 * t,
                34 * (1 - t),
                -13 * (1 - t),
                4 * (1 - t),
                r[2],
                r[4],
            )
            needle(d, x, y, -23, 9, 2, r[2], r[3])
        if blunt and t < 0.68:
            rad = 4 + 27 * out
            for i in range(8):
                d.arc(
                    (x - rad, y - 0.64 * rad, x + rad, y + 0.64 * rad),
                    i * 45 + 7,
                    i * 45 + 36,
                    fill=r[3],
                    width=max(1, round(3 * (1 - t))),
                )
        return
    if k in {"torch_flame", "fire_burst", "ember_drift"}:
        r = RAMPS["fire"]
        loop = k != "fire_burst"
        if k == "torch_flame":
            fire(d, 48, 72, 9 + sin(a), 37 + 3 * cos(a), a, r)
        if not loop:
            for i in range(11):
                dx = rng.uniform(-31, 31)
                h = rng.uniform(26, 61)
                phase = rng.random() * TAU
                fire(
                    d,
                    x + dx * out,
                    65 - 18 * t + 6 * cos(phase),
                    (4 + 6 * (1 - abs(dx) / 40)) * fade,
                    h * fade,
                    a + phase,
                    r,
                )
        for i in range(17 if k == "ember_drift" else 10):
            off = rng.random()
            u = (t + off) % 1 if loop else t
            xx = (
                48
                + rng.uniform(-35, 35) * (1 if k != "torch_flame" else 0.4)
                + 5 * sin(TAU * u + off * 6)
            )
            yy = 80 - 65 * u
            if 0.05 < u < 0.95:
                needle(d, xx, yy, -1, 2 + 3 * sin(math.pi * u), 1, r[2], r[3 + i % 2])
        return
    if k in {"smoke_puff", "blight_cloud"}:
        return fog(d, t, rng, k)
    if k == "frost_burst":
        return glass(d, t, rng)
    if k == "occult_burst":
        return rift(d, t, rng)
    r = RAMPS["holy"]
    for i in range(16):
        ang = i * TAU / 16 + rng.uniform(-0.10, 0.10)
        dx, dy = cos(ang), sin(ang)
        rng.uniform(19, 39)
        rad = 7 + 9 * out
        length = (4 + rng.uniform(9, 24) * fade) * (1 if i % 2 == 0 else 0.5)
        needle(
            d,
            x + dx * rad,
            y + dy * rad,
            dx * min(length, 46 - rad),
            dy * min(length, 46 - rad),
            1.8,
            r[2],
            r[3 + i % 2],
        )
    if k == "holy_burst":
        rad = 5 + 14 * fade
        for j in range(4):
            d.arc(
                (x - rad, y - rad, x + rad, y + rad),
                j * 90 + 8,
                j * 90 + 80,
                fill=r[3],
                width=2,
            )
        needle(d, x, y, 0, -35 * fade, 3, r[3], r[4])
        needle(d, x, y, 0, 29 * fade, 2, r[3], r[4])
        d.line((x - 10 * fade, y, x + 10 * fade, y), fill=r[4], width=2)


def aura(k, d, t):
    # A broken mandorla; orbiting ornaments stay off the face and silhouette.
    r = RAMPS[k]
    a = t * TAU
    cx = 48
    if k == "holy":
        # Votive crown with hanging chains; no ring over the face.
        for j in range(3):
            d.arc((17 - j, 9 - j, 79 + j, 34 + j), 178, 363, fill=r[1 + j])
        for i in range(9):
            ang = math.pi * (1 + i / 8)
            x = cx + 31 * cos(ang)
            y = 21 + 13 * sin(ang)
            needle(d, x, y, 3 * cos(ang), 6 * sin(ang) - 1, 1.6, r[2], r[4])
        for side in [-1, 1]:
            pts = [(cx + side * (32 + 3 * sin(i / 9 + a)), 22 + i) for i in range(55)]
            d.line(pts, fill=r[1])
            for x, y in pts[::6]:
                d.line((x, y, x, y + 1), fill=r[3])
            x, y = pts[-1]
            needle(d, x, y, 0, 9, 2, r[2], r[4])
            d.line((x - 4, y, x + 4, y), fill=r[3])
        return
    if k in {"blight", "occult"}:
        # Winding funeral incense and swamp-gas tongues. Stagger both banks;
        # a ribbon follows the ribs, then twists away as its tapered end cools.
        for side in [-1, 1]:
            for i in range(10):
                u = i / 10
                theta = a + 1.9 * i + side
                x = 48 + side * (18 + 16 * sin(math.pi * u) + 2 * cos(theta))
                y = 107 - u * 75
                lo = []
                hi = []
                core = []
                for j in range(20):
                    v = j / 19
                    h = (17 + 6 * sin(theta)) * (1.25 if k == "occult" else 1)
                    cx = x + side * (
                        v * 7 * sin(theta + v * 5) + 2 * sin(theta + v * 9)
                    )
                    yy = y - h * v
                    w = (0.5 + 3 * sin(math.pi * v) ** 0.7) * (1 - 0.72 * v)
                    lo.append((cx - w, yy))
                    hi.append((cx + w, yy))
                    core.append((cx, yy))
                d.polygon(lo + hi[::-1], fill=r[1])
                d.line(hi[3:17], fill=r[2], width=2)
                d.line(
                    core[3:13],
                    fill=("#337066" if i % 3 == 0 else r[3]) if k == "occult" else r[3],
                )
                d.point(hi[6], fill=r[4])
        return
    if k in {"fire", "blood", "frost"}:
        for side in [-1, 1]:
            for i in range(11):
                u = i / 10
                angle = u * math.pi
                x = cx + side * (14 + 22 * sin(angle) + 2 * cos(a + i))
                y = 100 - 78 * u
                if k == "fire":
                    fire(
                        d,
                        x,
                        y,
                        2.5 + 1.8 * sin(angle),
                        9 + 8 * (1 + sin(a + i)) * 0.5,
                        a + i,
                        r,
                    )
                elif k == "blood":
                    y = 22 + ((i - t) % 11) / 11 * 80
                    needle(d, x, y, 0, -5, 1.9, r[1], r[3])
                    d.point((x, y), fill=r[4])
                    d.point((x - 1, y + 4), fill=r[2])
                elif k == "frost":
                    y = 48 - 27 * u + 7 * sin(2 * angle)
                    x = cx + side * (35 - 23 * u)
                    l = 5 + (1 + sin(i * 2 + a)) * (7 if i % 2 else 4)
                    needle(d, x, y, side * (3 + 3 * cos(i)), l, 2.6, r[2], r[4])
                    d.point((x + 2, y + l + 4), fill=r[2])
        return


def border(k, d, t, rng):
    # Depth of the obstruction, expressed in a 320x180 etching grid. Only this
    # border is upscaled; all dithering preserves the game's 2px pixel clusters.
    a = TAU * t
    pulse = (max(0, cos(a - 0.6)) ** 10 + 0.52 * max(0, cos(a - 1.9)) ** 18) / 1.01
    yy, xx = np.mgrid[:180, :320]
    ex = np.minimum(xx, 319 - xx)
    ey = np.minimum(yy, 179 - yy)
    edge = np.minimum(ex * 0.70, ey)
    corner = np.maximum(0, 1 - np.hypot(ex / 86, ey / 55))
    w1 = np.sin(xx * 0.063 + 1.4 * np.sin(yy * 0.091 + a) + a)
    w2 = np.sin(yy * 0.078 + 1.7 * np.cos(xx * 0.044 - a) - a)
    fleck = np.sin(xx * 0.53 + yy * 0.27) * np.cos(yy * 0.31 + a)
    weave = (
        np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])[
            yy % 4, xx % 4
        ]
        / 16
    )
    if k == "darkness":
        depth = 17 + 23 * corner + 5 * w1 + 7 * w2 + 2.5 * fleck - edge
        cols = ["#1e2943", "#141b31", "#0c1020", "#06070f", "#050408"]
        # Scalloped wisps fold over a dense near-black bank, with holes between layers.
        value = depth + 3.5 * w2 - 3 * w1 + 2.2 * np.sin(depth * 0.48 + w2 * 2.1)
        indices = np.digitize(value, [1.4, 5.3, 10.5, 16.7])
        coverage = depth > weave * 4.5 - 1
    elif k == "low_hp":
        depth = 9 + 15 * corner + 6 * pulse + 2.6 * w1 + 3 * w2 - edge
        cols = ["#5c0c14", "#3e080f", "#260509", "#140306"]
        value = depth + 2 * w1 + 2 * w2 + 2 * fleck
        indices = np.digitize(value, [3.4, 8.3, 13])
        coverage = depth > weave * 4 - 1
    elif k == "deaths_door":
        depth = 8.7 + 21 * corner + 1.5 * w1 + 1.2 * w2 - edge
        cols = ["#4d3230", "#272432", "#1c1a25", "#13111a", "#0b0a10"]
        indices = np.digitize(depth + 2.8 * fleck, [1.7, 4, 7.1, 12.3])
        coverage = depth > weave * 2
    else:
        depth = 3 + 18 * corner + 1.3 * w2 - edge
        cols = ["#341b45", "#21122e", "#120a1a"]
        indices = np.digitize(depth + w1, [3.2, 8])
        coverage = depth > weave * 3
    for y, x in zip(*np.nonzero(coverage)):
        d.point((int(x), int(y)), fill=cols[indices[y, x]])
    if k == "darkness":
        return
    if k == "low_hp":
        # Menisci, pendant drops and short wet glints. Top edge alone drips down.
        for i in range(26):
            x = (i + rng.random() * 0.75) * 320 / 26
            w = rng.uniform(0.6, 2.6)
            h = rng.uniform(8, 25) + 9 * (abs(x - 160) / 160) ** 2 + 6 * pulse
            phase = rng.uniform(0, TAU)
            bottom = h + 3 * cos(a + phase)
            left = []
            right = []
            for j in range(18):
                u = j / 17
                xx = x + 0.9 * sin(u * 4 + phase)
                neck = w * (
                    0.44 + 3 * (1 - u) ** 5 + 1.2 * max(0, 1 - abs(u - 0.93) * 12)
                )
                left.append((xx - neck, 7 + (bottom - 7) * u))
                right.append((xx + neck, 7 + (bottom - 7) * u))
            d.polygon(left + right[::-1], fill="#5c0c14")
            d.line(left[4:13], fill="#7e121a")
            d.line(left[15:17], fill="#c42f27")
            if i % 6 == 0:
                u = (t + i * 0.17) % 1
                y = bottom + 5 + u * u * 13
                d.ellipse((x - 1, y - 2, x + 1, y + 1), fill="#7e121a")
                d.point((x - 1, y - 1), fill="#d4182e")
        return

    def co(x, y, sx, sy):
        return (x if sx == 1 else 319 - x, y if sy == 1 else 179 - y)

    for sx in [1, -1]:
        for sy in [1, -1]:

            def local(points, sx=sx, sy=sy):
                return [co(x, y, sx, sy) for x, y in points]

            if k == "madness":
                # Paired braids originate in the corner. Their capillaries fork
                # and hook back into the darkness; only the ridges catch violet.
                for j in range(11):
                    xe = rng.uniform(29, 132)
                    ye = rng.uniform(9, 43) * (1.2 - xe / 240)
                    if j < 3:
                        xe, ye = rng.uniform(9, 27), rng.uniform(34, 69)
                    phase = rng.random() * TAU
                    pts = []
                    for m in range(48):
                        u = m / 47
                        env = sin(math.pi * u)
                        pts.append(
                            (
                                xe * u + 8 * env * sin(u * 8 + phase + a),
                                ye * u
                                + 7 * env * cos(u * 8 + phase + a)
                                + 2 * u * sin(a + phase),
                            )
                        )
                    pp = local(pts)
                    for start, end, w in [
                        (0, 25, 6),
                        (21, 37, 4),
                        (35, 45, 2),
                        (43, 48, 1),
                    ]:
                        d.line(pp[start:end], fill="#341b45", width=w)
                    d.line(pp[3:36], fill="#663879", width=2)
                    d.line(pp[8:18], fill="#874f96")
                    for l in [18, 31]:
                        x, y = pts[l]
                        sign = rng.choice([-1, 1])
                        twig = [
                            (x, y),
                            (x + 4, y + sign * 3),
                            (x + 7, y + sign * 8),
                            (x + 13, y + sign * 9),
                            (x + 15 + 2 * sin(a + phase), y + sign * 13),
                        ]
                        d.line(local(twig), fill="#4b275e", width=2)
                        d.line(local(twig[2:]), fill="#663879")
            else:
                # Corner jambs in overlapping planes and fractured arterial inlay.
                for j in range(3):
                    u = 3 + j * 11
                    cut = [
                        (u, 1),
                        (u + 3, 14),
                        (u + 11, 27 - j * 5),
                        (u + 17, 13),
                        (u + 30, 5),
                    ]
                    d.line(local(cut), fill="#272432", width=5)
                    d.line(local(cut), fill="#6b5c47")
                    d.line(local([(y, x) for x, y in cut]), fill="#353141", width=2)
                for j in range(6):
                    pts = [(rng.uniform(2, 24), rng.uniform(0, 5))]
                    for i in range(7):
                        pts.append(
                            (
                                pts[-1][0] + rng.uniform(3, 9),
                                pts[-1][1] + rng.uniform(-5, 8),
                            )
                        )
                    d.line(local(pts), fill="#3e080f", width=3)
                    d.line(
                        local(pts[1:]), fill="#9e0f24" if pulse > 0.35 else "#5c0c14"
                    )
                    n = max(1, min(5, round(pulse * 5)))
                    d.line(
                        local(pts[1 : 2 + n]),
                        fill="#ff3a44" if pulse > 0.7 else "#7e121a",
                    )
                    x, y = pts[3]
                    d.line(
                        local([(x, y), (x + 2, y + 4), (x + 8, y + 7)]), fill="#9e0f24"
                    )
    if k == "deaths_door":
        for x in range(45, 278):
            for y in [3, 176]:
                c = "#9e0f24" if x % 42 < 12 * pulse else "#3e080f"
                d.point((x, y), fill=c)
                d.point((x, y - 1), fill="#4a3e31")


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2) + "\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--review", type=Path)
    args = ap.parse_args()
    thumbs = []
    for k, legacy in REPLACES.items():
        screen = k in SCREEN
        vest = k.startswith("aura_")
        loop = screen or vest or k in {"torch_flame", "ember_drift"}
        w, h = (640, 360) if screen else (96, 116 if vest else 96)
        count = 12 if loop else 7 if k.startswith("hit_") else 9
        fps = 12 if loop else 15
        sheet = Image.new("RGBA", (w * count, h))
        seed = 241 + sum(map(ord, k))
        frames = []
        for i in range(count):
            im = Image.new("RGBA", (320, 180) if screen else (w, h))
            d = ImageDraw.Draw(im)
            rng = random.Random(seed)
            t = i / count if loop else (i + 0.40) / count
            if screen:
                border(k, d, t, rng)
                im = im.resize((w, h), Image.Resampling.NEAREST)
            elif vest:
                aura(k[5:], d, t)
            else:
                burst(k, d, t, rng)
            sheet.paste(im, (i * w, 0))
            frames.append(im)
        dest = ROOT / "assets/v2/fx" / k
        data = {
            "id": k,
            "file": "sheet.png",
            "frameW": w,
            "frameH": h,
            "anchorX": w // 2,
            "anchorY": h // 2,
            "frames": count,
            "fps": fps,
            "loop": loop,
            "blend": "normal" if k in NORMAL else "add",
            "emissive": k not in NORMAL or k == "occult_burst",
            "space": "screen" if screen else "world",
            "replaces": legacy,
        }
        if screen:
            data["layout"] = "full-frame"
        else:
            data["pxPerUnit"] = 128 if vest else 144
        if k in GORE:
            data["gore"] = True
        dump(dest / "fx.json", data)
        sheet.save(dest / "sheet.png", optimize=True)
        dump(
            ROOT / "scripts/assets/manifests/fx" / f"{k}.json",
            {
                "id": k,
                "date": "2026-11-30",
                "method": TECHNIQUES.get(k, "procedural pixel animation"),
                "model": None,
                "endpoint": None,
                "requestId": None,
                "prompt": None,
                "costUsd": 0,
                "refs": [
                    "docs/assets-v2/style-anchor-ossuary.jpg",
                    "scripts/assets/palette-v2.hex",
                ],
                "recipe": "python scripts/assets/pack_fx.py",
                "seed": seed,
                "cleanup": "Direct palette primitives, binary alpha, integer nearest 2x screen borders"
                if screen
                else "Direct palette primitives, binary alpha, native 1x",
            },
        )
        if args.review:
            shot = (
                Image.open(ROOT / "docs/media/shot-ossuary-decapitation.png")
                .convert("RGB")
                .resize((640, 360), Image.Resampling.NEAREST)
            )
            if not screen:
                shot = shot.crop(
                    (392 - w // 2, 150 - h // 2, 392 + w // 2, 150 + h // 2)
                )
            film = []
            for f in frames:
                rgb = f.convert("RGB")
                comp = Image.composite(
                    rgb if k in NORMAL else ImageChops.add(rgb, shot),
                    shot,
                    f.getchannel("A"),
                )
                film.append(comp.resize((w * 3, h * 3), Image.Resampling.NEAREST))
            args.review.mkdir(parents=True, exist_ok=True)
            film[0].save(
                args.review / (k + ".gif"),
                save_all=True,
                append_images=film[1:],
                loop=0,
                duration=round(1000 / fps),
                disposal=1,
            )
            thumb = film[count // 3].copy()
            thumb.thumbnail((224, 145), Image.Resampling.NEAREST)
            thumbs.append((k, thumb))
    if thumbs:
        atlas = Image.new("RGB", (224 * 4, 166 * ((len(thumbs) + 3) // 4)), "#101016")
        dr = ImageDraw.Draw(atlas)
        for i, (label, im) in enumerate(thumbs):
            x = i % 4 * 224
            y = i // 4 * 166
            atlas.paste(im, (x + (224 - im.width) // 2, y))
            dr.text((x + 8, y + 146), label, fill="#e4d9b8")
        atlas.save(args.review / "overview.png")


if __name__ == "__main__":
    main()
