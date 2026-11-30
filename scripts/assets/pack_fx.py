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
        depth = 10 + 17 * corner + 3.5 * w1 + 4.5 * w2 + 2 * fleck - edge
        # near-black: the dark is an absence, only its thinnest lip keeps a breath of indigo
        cols = ["#141b31", "#0c1020", "#06070f", "#050408", "#050408"]
        # Scalloped wisps fold over a dense near-black bank, with holes between layers.
        value = depth + 3.5 * w2 - 3 * w1 + 2.2 * np.sin(depth * 0.48 + w2 * 2.1)
        indices = np.digitize(value, [0.6, 3.2, 7.5, 12])
        coverage = depth > weave * 5.5 - 0.5
    elif k == "low_hp":
        depth = 5.5 + 12 * corner + 3 * pulse + 2.2 * w1 + 2.4 * w2 - edge
        cols = ["#5c0c14", "#3e080f", "#260509", "#140306"]
        value = depth + 2 * w1 + 2 * w2 + 2 * fleck
        indices = np.digitize(value, [2.6, 6.5, 10.5])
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
            h = rng.uniform(5, 14) + 8 * (abs(x - 160) / 160) ** 2 + 3 * pulse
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
                    xe = rng.uniform(22, 92)
                    ye = rng.uniform(7, 32) * (1.2 - xe / 180)
                    if j < 3:
                        xe, ye = rng.uniform(8, 22), rng.uniform(26, 52)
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




# ---------------------------------------------------------------------------------------------------------------------
# Expansion (fx2): the rest of the legacy combat effects, flights, deaths, ambience, hero-side screen sheets.
# Every painter draws one frame: paint(d, t, rng, i) — t in [0, 1) through the clip, rng reseeded per frame (so a
# draw order of random numbers is the same in every frame: motion comes from t), i = frame index.
# ---------------------------------------------------------------------------------------------------------------------

RAMPS.update(
    {
        k: ["#" + c for c in v.split()]
        for k, v in {
            "teal": "0f2429 22504f 337066 4e967f 7cbfa0 b8e6cc",
            "bone": "4a3e31 6b5c47 8d7c60 cbbd98 e4d9b8 f5efda",
            "shock": "21122e 4b275e 874f96 9cc4e4 e6f4ff",
            "crimson": "3e080f 5c0c14 9e0f24 d4182e ff3a44",
            "sick": "142116 374a25 52652c 748235 9da347 c9c867",
            "night": "06070f 0c1020 141b31 1e2943 2a3a57 3a4d6b",
            "water": "141b31 2a3a57 506682 5d8fc0 9cc4e4 e6f4ff",
            "ash": "13111a 272432 46414f 736c78 aea7aa",
        }.items()
    }
)


def dot(d, x, y, r, c):
    if r <= 0.6:
        d.point((x, y), fill=c)
    else:
        d.ellipse((x - r, y - r, x + r, y + r), fill=c)


def orb(d, x, y, r, ramp):
    """Concentric core: dark rim to hot centre, the light a touch up-left."""
    n = len(ramp)
    for j, c in enumerate(ramp):
        rr = r * (1 - j / n)
        if rr >= 0.5:
            dot(d, x - j * 0.25, y - j * 0.25, rr, c)


def plus(d, x, y, s, c, core=None):
    d.line((x - s, y, x + s, y), fill=c)
    d.line((x, y - s, x, y + s), fill=c)
    if core:
        d.point((x, y), fill=core)


def star4(d, x, y, s, c, core):
    needle(d, x, y, 0, -s, max(1, s * 0.3), c, core)
    needle(d, x, y, 0, s, max(1, s * 0.3), c, core)
    needle(d, x, y, -s, 0, max(1, s * 0.3), c, core)
    needle(d, x, y, s, 0, max(1, s * 0.3), c, core)


def jag(rng, x0, y0, x1, y1, n, amp):
    """A forked-lightning polyline between two points."""
    pts = [(x0, y0)]
    for j in range(1, n):
        u = j / n
        nx, ny = -(y1 - y0), x1 - x0
        l = max(1e-6, math.hypot(nx, ny))
        k = rng.uniform(-amp, amp) * sin(math.pi * u) ** 0.5
        pts.append((x0 + (x1 - x0) * u + nx / l * k, y0 + (y1 - y0) * u + ny / l * k))
    pts.append((x1, y1))
    return pts


def lightning(d, pts, r, width=3):
    d.line(pts, fill=r[1], width=width + 2)
    d.line(pts, fill=r[2], width=width)
    d.line(pts, fill=r[4], width=max(1, width - 2))


def ribbon(d, pts, widths, body, edge=None, core=None):
    """A tapering strip along a polyline (pts with per-point half widths)."""
    lo, hi = [], []
    for j, (x, y) in enumerate(pts):
        a = pts[max(0, j - 1)]
        b = pts[min(len(pts) - 1, j + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        l = max(1e-6, math.hypot(dx, dy))
        w = widths[j]
        lo.append((x - dy / l * w, y + dx / l * w))
        hi.append((x + dy / l * w, y - dx / l * w))
    if len(pts) >= 2:
        d.polygon(lo + hi[::-1], fill=body)
        if edge:
            d.line(hi, fill=edge)
        if core:
            d.line(pts[1:-1], fill=core)


def bone_shard(d, x, y, ang, length, r, knob=True):
    u, v = cos(ang), sin(ang)
    a = (x - u * length / 2, y - v * length / 2)
    b = (x + u * length / 2, y + v * length / 2)
    d.line([a, b], fill=r[1], width=3)
    d.line([a, b], fill=r[3], width=1)
    if knob and length > 6:
        for px, py in (a, b):
            d.rectangle((px - 1, py - 1, px + 1, py + 1), fill=r[2])
            d.point((px - 1, py - 1), fill=r[4])


def dust_blob(d, x, y, r, ramp, t, seed=0):
    """A small billow: three stacked discs, lit from the upper left, eroded by a hatch as it thins."""
    if r < 1.2:
        return
    dot(d, x, y, r, ramp[1])
    dot(d, x - r * 0.25, y - r * 0.25, r * 0.72, ramp[2])
    if r > 3:
        dot(d, x - r * 0.42, y - r * 0.42, r * 0.36, ramp[3])
    if t > 0.45:
        # holes open as it disperses
        rr = int(r)
        for yy in range(-rr, rr + 1):
            for xx in range(-rr, rr + 1):
                if xx * xx + yy * yy <= r * r and ((int(x) + xx + 2 * (int(y) + yy) + seed) % 4) / 4 < (t - 0.45) * 1.9:
                    d.point((int(x) + xx, int(y) + yy), fill=CLEAR)


def shock_burst(d, t, rng, i):
    r = RAMPS["shock"]
    live = random.Random(1000 + i // 2)
    if t < 0.62:
        top = (48 + live.uniform(-16, 16), 2)
        pts = jag(live, top[0], top[1], 48, 56, 9, 9)
        lightning(d, pts, r, 4 if t < 0.3 else 2)
        for b in (3, 5, 7):
            if live.random() < 0.8:
                x, y = pts[b]
                side = live.choice([-1, 1])
                lightning(d, jag(live, x, y, x + side * live.uniform(12, 26), y + live.uniform(6, 22), 4, 4), r, 1)
    # the strike point: a flattened flash and crawling ground arcs
    f = max(0, 1 - t * 1.6)
    if f > 0:
        d.ellipse((48 - 20 * f, 56 - 6 * f, 48 + 20 * f, 56 + 6 * f), fill=r[2])
        d.ellipse((48 - 12 * f, 56 - 3 * f, 48 + 12 * f, 56 + 3 * f), fill=r[4])
    for j in range(7):
        ang = rng.uniform(0, TAU)
        if t > 0.12 + j * 0.04 and t < 0.9:
            rad0 = 8 + 30 * (t - 0.1)
            x0, y0 = 48 + cos(ang) * rad0, 58 + sin(ang) * rad0 * 0.45
            x1, y1 = 48 + cos(ang) * (rad0 + 12), 58 + sin(ang) * (rad0 + 12) * 0.45
            pts = jag(live, x0, y0, x1, y1, 3, 3)
            d.line(pts, fill=r[2], width=2)
            d.line(pts, fill=r[4] if t < 0.6 else r[3])
    for j in range(16):
        ang = rng.uniform(0, TAU)
        sp = rng.uniform(16, 44)
        life = rng.uniform(0.45, 1.0)
        if t < life:
            out = 1 - (1 - t) ** 2
            x = 48 + cos(ang) * sp * out
            y = 54 + sin(ang) * sp * out * 0.8 + 14 * t * t
            d.point((x, y), fill=r[4] if t < life * 0.6 else r[3])
            d.point((x - cos(ang), y - sin(ang)), fill=r[2])


def heal_burst(d, t, rng, i):
    r = RAMPS["teal"]
    fade = sin(math.pi * min(1, t * 1.15)) ** 0.7
    # two mending threads wind up around the body's axis and tie
    for side in (0, 1):
        pts, ws = [], []
        for j in range(26):
            u = j / 25
            if u > min(1, t * 1.8):
                break
            a = u * 2.6 * math.pi + side * math.pi + t * 3
            pts.append((48 + sin(a) * (22 - 9 * u), 84 - 68 * u))
            ws.append((0.6 + 1.6 * sin(math.pi * u)) * fade)
        if len(pts) > 2:
            ribbon(d, pts, ws, r[2], r[4], r[5] if t < 0.7 else None)
    for j in range(22):
        x = 48 + rng.uniform(-30, 30)
        off = rng.random()
        sp = rng.uniform(30, 62)
        life = (t * 1.25 - off * 0.45)
        if 0 < life < 1:
            y = 86 - sp * life
            s = 1 if j % 3 else 2
            if life < 0.75:
                plus(d, x, y, s, r[4] if j % 2 else r[3], r[5])
            else:
                d.point((x, y), fill=r[3])
    if t < 0.5:
        k = sin(math.pi * t / 0.5)
        d.ellipse((48 - 16 * k, 82 - 4 * k, 48 + 16 * k, 82 + 4 * k), outline=r[4])


def holy_seal(d, t, rng, i):
    """Ground seal in the floor plane (128 x 96, floor point 64,80) with rays standing on it."""
    r = RAMPS["holy"]
    cx, cy = 64, 80
    grow = min(1, t * 3.2)
    fade = 1 if t < 0.72 else max(0, (1 - t) / 0.28)
    rx, ry = 54 * grow, 13 * grow
    a0 = t * 70
    for j in range(12):
        if (j + i) % 12 < 12 * fade:
            d.arc((cx - rx, cy - ry, cx + rx, cy + ry), a0 + j * 30 + 3, a0 + j * 30 + 25, fill=r[3], width=2)
            d.arc((cx - rx * 0.7, cy - ry * 0.7, cx + rx * 0.7, cy + ry * 0.7), -a0 + j * 30, -a0 + j * 30 + 14, fill=r[2])
    for j in range(4):
        ang = math.radians(a0 + j * 90)
        d.line((cx + cos(ang) * rx * 0.7, cy + sin(ang) * ry * 0.7, cx - cos(ang) * rx * 0.7, cy - sin(ang) * ry * 0.7), fill=r[2])
    if grow >= 1:
        for j in range(15):
            x = cx + rng.uniform(-rx * 0.92, rx * 0.92)
            base = cy + ry * math.sqrt(max(0, 1 - ((x - cx) / rx) ** 2)) * rng.uniform(-0.8, 0.8)
            h = rng.uniform(16, 62) * sin(math.pi * min(1, (t - 0.25) / 0.75)) ** 0.6
            ph = rng.random()
            if h > 3 and (ph + t * 2) % 1 < 0.75 * fade + 0.1:
                d.line((x, base, x, base - h), fill=r[2])
                d.line((x, base - h * 0.15, x, base - h * 0.7), fill=r[3 + j % 2])
        d.ellipse((cx - 5, cy - 2, cx + 5, cy + 2), fill=r[4])


def blood_sigil(d, t, rng, i):
    r = RAMPS["blood"]
    drawn = min(1, t * 2.4)
    cx, cy, rad = 48, 44, 25
    n = 40
    ring = [(cx + cos(TAU * j / n - 1.57) * rad, cy + sin(TAU * j / n - 1.57) * rad) for j in range(n + 1)]
    k = max(2, int(drawn * (n + 1)))
    d.line(ring[:k], fill=r[1], width=4)
    d.line(ring[:k], fill=r[3], width=2)
    tri = [(cx + cos(TAU * j / 3 + 1.57) * rad * 0.9, cy + sin(TAU * j / 3 + 1.57) * rad * 0.9) for j in range(4)]
    if drawn > 0.4:
        seg = min(3, int((drawn - 0.4) / 0.6 * 3.99) + 1)
        d.line(tri[: seg + 1], fill=r[2], width=3)
        d.line(tri[: seg + 1], fill=r[4])
    # it runs
    for j in range(9):
        x = cx + rng.uniform(-rad, rad)
        y0 = cy + math.sqrt(max(0, rad * rad - (x - cx) ** 2))
        start = rng.uniform(0.25, 0.6)
        if t > start:
            l = (t - start) * rng.uniform(22, 44)
            d.line((x, y0, x, y0 + l), fill=r[2], width=2 if j % 3 == 0 else 1)
            d.ellipse((x - 1, y0 + l - 1, x + 1, y0 + l + 2), fill=r[3])
            d.point((x, y0 + l), fill="#ffb35c" if j % 3 == 0 else r[4])
    if t > 0.8:
        # eaten away as the pact is sealed
        for y in range(96):
            for x in range(96):
                if ((x + 2 * y) % 4) / 4 < (t - 0.8) * 5:
                    d.point((x, y), fill=CLEAR)


def shadow_step(d, t, rng, i):
    r = ["#0b0a10", "#13111a", "#21122e", "#4b275e", "#874f96"]
    close = t ** 1.4
    # smoke pulled into a standing slit
    for j in range(26):
        ang = rng.uniform(0, TAU)
        dist = rng.uniform(14, 44) * (1 - close)
        size = rng.uniform(3, 8) * (1 - 0.6 * close)
        x = 48 + cos(ang) * dist * 0.8
        y = 50 + sin(ang) * dist * 1.15
        dot(d, x, y, size, r[1 if j % 3 else 0])
        if j % 4 == 0 and size > 3:
            d.arc((x - size, y - size, x + size, y + size), 200, 300, fill=r[3])
    h = 40 * sin(math.pi * min(1, t * 1.1)) ** 0.5
    w = 5 * (1 - close) + 1
    d.polygon([(48, 50 - h), (48 - w, 50), (48, 50 + h), (48 + w, 50)], fill=r[0])
    d.line([(48 - w, 50), (48, 50 - h)], fill=r[4])
    d.line([(48 + w, 50), (48, 50 + h)], fill=r[3])
    for j in range(10):
        y = 50 + rng.uniform(-h, h)
        side = rng.choice([-1, 1])
        l = rng.uniform(5, 16) * (1 - close)
        if l > 1:
            d.line((48 + side * (w + 2), y, 48 + side * (w + 2 + l), y + rng.uniform(-2, 2)), fill=r[3 + j % 2])


def sight_eye(d, t, rng, i):
    r = RAMPS["teal"]
    op = sin(math.pi * min(1, t * 1.08)) ** 0.6
    cx, cy = 48, 46
    w, h = 34, 15 * op
    if h < 1:
        d.line((cx - w, cy, cx + w, cy), fill=r[3])
        return
    upper = [(cx - w + 2 * w * j / 24, cy - h * sin(math.pi * j / 24) ** 0.8) for j in range(25)]
    lower = [(cx - w + 2 * w * j / 24, cy + h * 0.8 * sin(math.pi * j / 24) ** 0.8) for j in range(25)]
    d.polygon(upper + lower[::-1], fill=r[0])
    ir = min(h * 0.95, 11)
    dot(d, cx, cy, ir, r[2])
    dot(d, cx, cy, ir * 0.72, r[3])
    for j in range(10):
        a = TAU * j / 10 + t * 2
        d.line((cx + cos(a) * ir * 0.35, cy + sin(a) * ir * 0.35, cx + cos(a) * ir * 0.9, cy + sin(a) * ir * 0.9), fill=r[4])
    d.polygon([(cx, cy - ir * 0.6), (cx - 2, cy), (cx, cy + ir * 0.6), (cx + 2, cy)], fill="#050408")
    d.point((cx - 2, cy - 2), fill=r[5])
    d.line(upper, fill=r[4], width=2)
    d.line(lower, fill=r[3])
    for j in range(9):
        u = (j + 0.5) / 9
        x = cx - w + 2 * w * u
        y = cy - h * sin(math.pi * u) ** 0.8
        l = (4 + 7 * sin(math.pi * u)) * op
        d.line((x, y - 1, x + (u - 0.5) * 8, y - 1 - l), fill=r[3 if j % 2 else 4])
    for j in range(8):
        a = rng.uniform(0, TAU)
        rad = 30 + 10 * ((t + rng.random()) % 1)
        d.point((cx + cos(a) * rad, cy + sin(a) * rad * 0.7), fill=r[4])


def bone_burst(d, t, rng, i):
    r = RAMPS["bone"]
    out = 1 - (1 - t) ** 2.2
    for j in range(8):
        ang = rng.uniform(0, TAU)
        dist = rng.uniform(10, 26) * out
        dust_blob(d, 48 + cos(ang) * dist, 52 + sin(ang) * dist * 0.6 - 6 * t, rng.uniform(5, 9) * (0.5 + sin(math.pi * t)), ["#272432", "#353141", "#46414f", "#736c78"], t, j)
    for j in range(15):
        ang = rng.uniform(-math.pi, 0.25) if j % 4 else rng.uniform(0, TAU)
        sp = rng.uniform(18, 50)
        x = 48 + cos(ang) * sp * out
        y = 52 + sin(ang) * sp * out + 30 * t * t
        spin = rng.uniform(-9, 9) * t + rng.uniform(0, TAU)
        length = rng.uniform(5, 13)
        if t < rng.uniform(0.7, 1.05):
            bone_shard(d, x, y, spin, length, r, j % 3 != 2)
    if t < 0.3:
        k = 1 - t / 0.3
        star4(d, 48, 52, 14 * k + 3, r[3], r[5])


def bone_rise(d, t, rng, i):
    """Summoning (96 x 128, floor point 48,118): the floor breaks and an arm of bones climbs out."""
    r = RAMPS["bone"]
    tl = RAMPS["teal"]
    cx, cy = 48, 118
    open_ = min(1, t * 3)
    d.ellipse((cx - 30 * open_, cy - 6 * open_, cx + 30 * open_, cy + 6 * open_), fill="#0b0a10")
    d.arc((cx - 30 * open_, cy - 6 * open_, cx + 30 * open_, cy + 6 * open_), 180, 360, fill=tl[2])
    rise = max(0, min(1, (t - 0.12) / 0.5))
    sink = max(0, (t - 0.82) / 0.18)
    for j, (dx, h, lean) in enumerate([(-13, 44, -0.18), (2, 62, 0.06), (15, 38, 0.24)]):
        hh = h * (rise - sink * 0.7)
        if hh < 3:
            continue
        x0, y0 = cx + dx, cy
        elbow = (x0 + lean * hh * 0.5 + 2 * sin(t * 9 + j), y0 - hh * 0.55)
        tip = (x0 + lean * hh + 3 * sin(t * 7 + j), y0 - hh)
        d.line([(x0, y0), elbow], fill=r[1], width=4)
        d.line([(x0 - 1, y0), (elbow[0] - 1, elbow[1])], fill=r[3])
        d.line([elbow, tip], fill=r[1], width=3)
        d.line([elbow, tip], fill=r[3])
        d.rectangle((elbow[0] - 2, elbow[1] - 2, elbow[0] + 2, elbow[1] + 1), fill=r[2])
        # finger bones clutching
        for f in range(3):
            fa = -1.57 + (f - 1) * 0.55 + lean
            fl = 5 + 3 * rise
            d.line((tip[0], tip[1], tip[0] + cos(fa) * fl, tip[1] + sin(fa) * fl), fill=r[4])
            d.point((tip[0] + cos(fa) * fl, tip[1] + sin(fa) * fl), fill=r[5])
    for j in range(7):
        ang = rng.uniform(math.pi, TAU)
        dist = rng.uniform(8, 30) * open_
        dust_blob(d, cx + cos(ang) * dist, cy + sin(ang) * 4 - 10 * t * rng.random(), rng.uniform(3, 6) * sin(math.pi * min(1, t * 1.2)), ["#272432", "#353141", "#46414f", "#736c78"], t, j)
    for j in range(10):
        off = rng.random()
        u = (t * 1.4 + off) % 1
        x = cx + rng.uniform(-24, 24)
        if t < 0.85:
            d.point((x, cy - 4 - 70 * u), fill=tl[4] if j % 2 else tl[3])


def parry_spark(d, t, rng, i):
    r = RAMPS["holy"]
    s = RAMPS["steel"]
    k = max(0, 1 - t * 2.2)
    if k > 0:
        needle(d, 48, 48, 40 * k, -30 * k, 3.5 * k + 1, s[2], s[4])
        needle(d, 48, 48, -40 * k, 30 * k, 3.5 * k + 1, s[2], s[4])
        needle(d, 48, 48, 34 * k, 36 * k, 3 * k + 1, s[1], s[3])
        needle(d, 48, 48, -34 * k, -36 * k, 3 * k + 1, s[1], s[3])
        star4(d, 48, 48, 9 + 12 * k, r[3], r[4])
        dot(d, 48, 48, 3 + 4 * k, r[4])
    out = 1 - (1 - t) ** 2
    for j in range(26):
        ang = rng.uniform(0, TAU)
        sp = rng.uniform(14, 46)
        life = rng.uniform(0.45, 1.1)
        if t > life:
            continue
        vx, vy = cos(ang) * sp, sin(ang) * sp
        x, y = 48 + vx * out, 48 + vy * out + 16 * t * t
        l = 0.22 * (1 - t) + 0.04
        needle(d, x, y, -vx * l, (-vy + 24 * t) * l, 1.2, r[2], r[3 + j % 2])


def block_ward(d, t, rng, i):
    s = RAMPS["steel"]
    k = sin(math.pi * min(1, t * 1.3)) ** 0.5
    fade = 1 if t < 0.5 else max(0, (1 - t) / 0.5)
    grow = 0.75 + 0.25 * min(1, t * 4)
    # a heater shield in light: rim, boss, rivets
    def shield(scale, col, width):
        w, h = 27 * scale, 34 * scale
        pts = [(48 - w, 26), (48 + w, 26), (48 + w, 26 + h * 0.9), (48 + w * 0.55, 26 + h * 1.55), (48, 26 + h * 1.9), (48 - w * 0.55, 26 + h * 1.55), (48 - w, 26 + h * 0.9), (48 - w, 26)]
        pts = [(x, 48 + (y - 26 - h * 0.95) ) for x, y in pts]
        d.line(pts, fill=col, width=width)
    if fade > 0.15:
        shield(grow, s[1], 5)
        shield(grow, s[2 if fade < 0.6 else 3], 3)
        if fade > 0.6:
            shield(grow, s[4], 1)
    if t < 0.45:
        f = 1 - t / 0.45
        star4(d, 48, 46, 8 + 14 * f, s[3], s[4])
    rad = 10 + 34 * t
    for j in range(6):
        if fade > j / 8:
            d.arc((48 - rad, 46 - rad * 0.8, 48 + rad, 46 + rad * 0.8), j * 60 + 10 + t * 40, j * 60 + 42 + t * 40, fill=s[3], width=2 if t < 0.4 else 1)
    for j in range(12):
        ang = rng.uniform(0, TAU)
        sp = rng.uniform(18, 42) * (1 - (1 - t) ** 2)
        if t < rng.uniform(0.5, 1):
            d.point((48 + cos(ang) * sp, 46 + sin(ang) * sp + 10 * t * t), fill=s[4] if j % 2 else "#ffb35c")


def dodge_swish(d, t, rng, i):
    s = RAMPS["steel"]
    sweep = 1 - (1 - t) ** 2
    for j in range(4):
        y0 = 26 + j * 15
        lead = -30 + 96 * sweep + j * 5
        tail = lead - (44 - j * 4) * (1 - t * 0.6)
        pts, ws = [], []
        for m in range(14):
            u = m / 13
            x = tail + (lead - tail) * u
            pts.append((x, y0 + 7 * sin(u * 3 + j) - 4 * u))
            ws.append((0.3 + 2.4 * u * u) * (1 - t))
        if (1 - t) > 0.05:
            ribbon(d, pts, ws, s[1], s[3], s[4] if t < 0.5 else None)
    for j in range(12):
        x = rng.uniform(8, 88)
        y = 78 + rng.uniform(-4, 6)
        if t < rng.uniform(0.5, 1.1):
            dust_blob(d, x + 14 * sweep, y - 8 * t, rng.uniform(2, 4.5) * sin(math.pi * min(1, t * 1.4)), ["#272432", "#353141", "#46414f", "#736c78"], t, j)


def potion_splash(d, t, rng, i):
    r = RAMPS["sick"]
    out = 1 - (1 - t) ** 2
    crown = sin(math.pi * min(1, t * 1.6))
    for j in range(11):
        a = -math.pi * (j + 0.5) / 11
        l = (12 + 20 * ((j * 7) % 5) / 4) * crown
        x0, y0 = 48 + cos(a) * 10, 62
        x1, y1 = 48 + cos(a) * (12 + l * 0.9), 62 + sin(a) * l
        d.line((x0, y0, x1, y1), fill=r[2], width=3)
        d.line((x0, y0 - 1, x1, y1), fill=r[4])
        dot(d, x1, y1, 2, r[3])
        d.point((x1 - 1, y1 - 1), fill=r[5])
    d.ellipse((48 - 18 * crown, 60, 48 + 18 * crown, 66), fill=r[2])
    d.arc((48 - 18 * crown, 60, 48 + 18 * crown, 66), 180, 360, fill=r[4])
    for j in range(16):
        x = 48 + rng.uniform(-26, 26)
        off = rng.uniform(0, 0.5)
        life = t * 1.3 - off
        if 0 < life < 1:
            y = 60 - rng.uniform(22, 54) * life
            rad = rng.uniform(1.2, 3.6) * (1 - life * 0.4)
            d.ellipse((x - rad, y - rad, x + rad, y + rad), outline=r[4] if j % 2 else r[3])
            d.point((x - rad * 0.5, y - rad * 0.5), fill=r[5])
    for j in range(8):
        ang = rng.uniform(-2.6, -0.5)
        sp = rng.uniform(20, 44)
        x = 48 + cos(ang) * sp * out
        y = 60 + sin(ang) * sp * out + 34 * t * t
        if t < 0.9:
            dot(d, x, y, 1.6 * (1 - t) + 0.6, r[3])
            d.point((x, y - 1), fill=r[5])


# ---- deaths (112 x 144, floor point 56,138): what is left when the figure's own pixels have come apart ------------------

DW, DH, DFX, DFY = 112, 144, 56, 138
GREY = ["#13111a", "#272432", "#353141", "#46414f", "#736c78"]


def floor_dust(d, t, rng, n=9, spread=38):
    out = 1 - (1 - t) ** 2
    for j in range(n):
        side = rng.choice([-1, 1])
        dist = rng.uniform(4, spread) * out
        size = rng.uniform(4, 9) * sin(math.pi * min(1, t * 1.15)) ** 0.7
        dust_blob(d, DFX + side * dist, DFY - 4 - rng.uniform(0, 14) * t, size, GREY[1:], t, j)


def death_dust(d, t, rng, i):
    floor_dust(d, t, rng, 11)
    r = RAMPS["fire"]
    for j in range(34):
        x = DFX + rng.uniform(-22, 22)
        y0 = DFY - rng.uniform(6, 110)
        off = rng.uniform(0, 0.45)
        life = (t - off) / 0.55
        if 0 < life < 1:
            y = y0 - 26 * life
            x += 5 * sin(life * 5 + j)
            if j % 5 == 0:
                d.point((x, y), fill=r[3] if life < 0.5 else r[1])
            else:
                d.point((x, y), fill=GREY[4] if life < 0.4 else GREY[3 if life < 0.75 else 2])
                if j % 3 == 0 and life < 0.6:
                    d.point((x + 1, y), fill=GREY[3])


def death_bones(d, t, rng, i):
    r = RAMPS["bone"]
    tl = RAMPS["teal"]
    floor_dust(d, t, rng, 8, 34)
    for j in range(15):
        x0 = DFX + rng.uniform(-18, 18)
        y0 = DFY - rng.uniform(20, 112)
        vx = rng.uniform(-26, 26)
        delay = rng.uniform(0, 0.22)
        a = max(0, t - delay) / (1 - delay)
        fall = min(1, a * 1.5)
        y = y0 + (DFY - 3 - y0) * fall * fall
        x = x0 + vx * a
        landed = fall >= 1
        spin = rng.uniform(0, TAU) + (0 if landed else a * rng.uniform(-8, 8))
        if landed:
            # a little bounce, then it lies still
            y -= max(0, sin((a * 1.5 - 1) * 7)) * 5 * max(0, 1 - (a * 1.5 - 1) * 2.4)
        bone_shard(d, x, y, spin if not landed else rng.choice([0, 0.2, -0.25, 3.0]), rng.uniform(6, 14), r, j % 3 != 0)
    # what held them together leaves
    if t > 0.18:
        u = (t - 0.18) / 0.82
        pts, ws = [], []
        for m in range(22):
            v = m / 21
            yy = DFY - 60 - 74 * u * v - 16 * u
            pts.append((DFX + 9 * sin(v * 6 + t * 7) * (0.4 + v), yy))
            ws.append((0.4 + 3.2 * sin(math.pi * v) ** 0.8) * (1 - u) ** 0.7)
        if (1 - u) > 0.1:
            ribbon(d, pts, ws, tl[2], tl[4], tl[5] if u < 0.6 else None)
            hx, hy = pts[-1]
            dot(d, hx, hy, 3.4 * (1 - u), tl[4])
            d.point((hx - 1, hy - 1), fill=tl[5])


def death_gore(d, t, rng, i):
    r = RAMPS["blood"]
    out = 1 - (1 - t) ** 2
    # mist first, then what falls
    for j in range(60):
        ang = rng.uniform(0, TAU)
        dist = rng.uniform(3, 36) * out
        x = DFX + cos(ang) * dist
        y = DFY - 70 + sin(ang) * dist * 1.3 + 22 * t * t
        if t < rng.uniform(0.35, 0.8):
            d.point((x, y), fill=r[1 + j % 2])
    for j in range(30):
        ang = rng.uniform(-math.pi, 0.4)
        sp = rng.uniform(16, 58)
        delay = rng.uniform(0, 0.12)
        a = max(0, t - delay)
        x = DFX + cos(ang) * sp * (1 - (1 - a) ** 2)
        y = DFY - 72 + sin(ang) * sp * a + 150 * a * a
        size = rng.uniform(0.8, 2.6)
        if y < DFY - 1:
            h = size * (1 + 1.2 * a)
            d.ellipse((x - size, y - h, x + size, y + h), fill=r[1])
            d.ellipse((x - size * 0.7, y - h * 0.8, x + size * 0.5, y + h * 0.5), fill=r[3])
            if size > 1.8:
                d.point((x - 1, y - 1), fill="#ffb35c" if j % 4 == 0 else r[4])
        else:
            # it lands and spreads
            w = size * (2 + 4 * min(1, (t - 0.3) * 2))
            d.ellipse((x - w, DFY - 2, x + w, DFY + 1), fill=r[1])
            d.line((x - w * 0.6, DFY - 2, x + w * 0.3, DFY - 2), fill=r[2])
    pool = max(0, (t - 0.35) / 0.65)
    if pool > 0:
        d.ellipse((DFX - 30 * pool, DFY - 3, DFX + 30 * pool, DFY + 3), fill=r[1])
        d.ellipse((DFX - 22 * pool, DFY - 2, DFX + 16 * pool, DFY + 1), fill=r[2])
        d.line((DFX - 12 * pool, DFY - 2, DFX - 2 * pool, DFY - 2), fill=r[3])


def death_ash(d, t, rng, i):
    r = RAMPS["fire"]
    # a burning edge climbs the place the body stood; embers rise, ash falls
    front = DFY - 124 * min(1, t * 1.25)
    for j in range(26):
        x = DFX + rng.uniform(-20, 20)
        ph = rng.random() * TAU
        y = front + 8 * sin(x * 0.3 + ph) + rng.uniform(-3, 3)
        if t < 0.82 and y < DFY - 2:
            hgt = rng.uniform(4, 11)
            fire(d, x, y + 4, 2.2, hgt, t * TAU + ph, r)
    for j in range(40):
        x = DFX + rng.uniform(-24, 24)
        off = rng.random()
        u = (t * 1.5 + off) % 1
        y0 = DFY - rng.uniform(0, 120) * min(1, t * 1.25)
        y = y0 - 30 * u
        if t < 0.94 and j % 2:
            d.point((x + 3 * sin(u * 6 + j), y), fill=r[3] if u < 0.4 else r[2 if u < 0.75 else 1])
        elif t > 0.15:
            yy = y0 + 46 * u
            if yy < DFY:
                d.point((x + 5 * sin(u * 4 + j), yy), fill=GREY[4] if u < 0.5 else GREY[3])
    floor_dust(d, max(0, t - 0.3) / 0.7, rng, 6, 26)


def death_void(d, t, rng, i):
    r = RAMPS["occult"]
    cx, cy = DFX, DFY - 66
    op = sin(math.pi * min(1, t * 1.05)) ** 0.55
    h = 58 * op
    w = 9 * op * (1 - t * 0.4)
    lips = [[], []]
    for j in range(25):
        u = j / 24
        y = cy + (u - 0.5) * 2 * h
        ww = w * sin(math.pi * u) ** 0.7 * (1 + 0.3 * sin(u * 21 + t * 5))
        x = cx + 3 * sin(u * 11) + 2 * sin(u * 29)
        lips[0].append((x - ww, y))
        lips[1].append((x + ww, y))
    if h > 2:
        d.polygon(lips[0] + lips[1][::-1], fill="#050408")
        d.line(lips[0], fill=r[2], width=2)
        d.line(lips[1], fill=r[3], width=2)
        d.line(lips[0][8:17], fill="#4e967f")
    # everything near is drawn in
    for j in range(34):
        ang = rng.uniform(0, TAU)
        d0 = rng.uniform(26, 62)
        off = rng.random()
        u = (t * 1.6 + off) % 1
        dist = d0 * (1 - u) ** 1.5
        x = cx + cos(ang) * dist
        y = cy + sin(ang) * dist * 1.15
        x2 = cx + cos(ang) * (dist + 5 + 6 * u)
        y2 = cy + sin(ang) * (dist + 5 + 6 * u) * 1.15
        if t < 0.9 and dist > w + 2:
            d.line((x, y, x2, y2), fill=r[2 + j % 2] if j % 5 else "#b8e6cc")
    for j in range(5):
        ang = rng.uniform(0, TAU)
        pts, ws = [], []
        for m in range(14):
            v = m / 13
            rad = (50 - 46 * v) * (1 - t * 0.7)
            a = ang + v * 2.4 + t * 3
            pts.append((cx + cos(a) * rad * 0.8, cy + sin(a) * rad))
            ws.append(0.3 + 2.2 * sin(math.pi * v) * op)
        if op > 0.2:
            ribbon(d, pts, ws, r[1], r[3])


def death_swarm(d, t, rng, i):
    out = 1 - (1 - t) ** 1.6
    floor_dust(d, t, rng, 5, 22)
    for j in range(52):
        ang = rng.uniform(0, TAU)
        sp = rng.uniform(14, 54)
        x = DFX + cos(ang) * sp * out
        hop = abs(sin((t * rng.uniform(3, 6) + rng.random()) * math.pi)) * rng.uniform(2, 12) * (1 - t)
        y = DFY - 3 - rng.uniform(0, 30) * (1 - out) - hop + sin(ang) * 3
        if t < rng.uniform(0.55, 1.05):
            w = 2 if j % 3 else 3
            head = w if cos(ang) > 0 else 0
            d.rectangle((x, y, x + w, y + 1), fill="#4a3e31" if j % 2 else "#4d3230")
            d.line((x, y - 1, x + w - 1, y - 1), fill="#8d7c60" if j % 2 else "#74504a")
            d.point((x + head, y), fill="#c42f27" if j % 4 == 0 else "#2e2620")
            # a tail behind it
            d.point((x + (w + 1 if head == 0 else -1), y + 1), fill="#6b5c47")


def death_brine(d, t, rng, i):
    r = RAMPS["water"]
    fall = min(1, t * 2.2)
    # the column that stood there drops
    top = DFY - 118 * (1 - fall)
    if fall < 1:
        for j in range(9):
            x = DFX + (j - 4) * 5 + 2 * sin(t * 30 + j)
            d.line((x, top + rng.uniform(0, 20), x, DFY - 2), fill=r[2 if j % 2 else 3], width=3 if j % 3 == 0 else 2)
            d.line((x - 1, top + 24, x - 1, top + 44), fill=r[4])
    crown = sin(math.pi * min(1, max(0, t - 0.12) * 1.5))
    for j in range(13):
        a = -math.pi * (j + 0.5) / 13
        l = (18 + 34 * ((j * 5) % 7) / 6) * crown
        x1, y1 = DFX + cos(a) * (14 + l * 0.8), DFY - 3 + sin(a) * l
        d.line((DFX + cos(a) * 12, DFY - 3, x1, y1), fill=r[2], width=3)
        d.line((DFX + cos(a) * 12, DFY - 4, x1, y1), fill=r[4])
        dot(d, x1, y1, 2, r[3])
        d.point((x1 - 1, y1 - 1), fill=r[5])
    ring = max(0, (t - 0.2) / 0.8)
    if ring > 0:
        d.ellipse((DFX - 46 * ring, DFY - 5, DFX + 46 * ring, DFY + 4), outline=r[3 if ring < 0.6 else 2])
        d.ellipse((DFX - 30 * ring, DFY - 3, DFX + 30 * ring, DFY + 2), outline=r[4 if ring < 0.5 else 2])
    for j in range(18):
        ang = rng.uniform(-2.8, -0.35)
        sp = rng.uniform(24, 60)
        a = max(0, t - 0.1)
        x = DFX + cos(ang) * sp * a * 1.2
        y = DFY - 4 + sin(ang) * sp * a * 1.6 + 110 * a * a
        if y < DFY and t > 0.1:
            dot(d, x, y, 1.4, r[3])
            d.point((x, y - 1), fill=r[5])


# ---- more auras (96 x 116, the bearer's middle at 48,58; the head near y 14) ------------------------------------------


def aura2(k, d, t, rng, i):
    a = t * TAU
    cx = 48
    if k == "shock":
        r = RAMPS["shock"]
        live = random.Random(77 + i // 2)
        for side in (-1, 1):
            for j in range(3):
                if live.random() < 0.65:
                    y0 = live.uniform(16, 96)
                    x0 = cx + side * live.uniform(20, 34)
                    pts = jag(live, x0, y0, x0 + side * live.uniform(-6, 9), y0 + live.uniform(12, 26), 4, 5)
                    d.line(pts, fill=r[2], width=3)
                    d.line(pts, fill=r[4])
        for j in range(10):
            x = cx + rng.choice([-1, 1]) * rng.uniform(18, 40)
            y = rng.uniform(10, 104)
            if (rng.random() + t * 3) % 1 < 0.3:
                d.point((x, y), fill=r[4])
                d.point((x + 1, y), fill=r[3])
        return
    if k == "stun":
        r = RAMPS["holy"]
        d.arc((cx - 26, 3, cx + 26, 19), 0, 360, fill="#7a3a0e")
        for j in range(3):
            ang = a + j * TAU / 3
            x, y = cx + cos(ang) * 26, 11 + sin(ang) * 8
            s = 5 + 2 * sin(ang)
            star4(d, x, y, s, r[2], r[4])
        for j in range(5):
            ang = a * 1.7 + j * TAU / 5
            d.point((cx + cos(ang) * 17, 11 + sin(ang) * 5), fill=r[3])
        return
    if k == "blind":
        r = ["#050408", "#0b0a10", "#13111a", "#272432", "#46414f"]
        # a band of dark across the eyes, its ends trailing like a torn blindfold; a pale selvedge so it reads
        # against a dark hood
        for y in range(5, 25):
            for x in range(cx - 27, cx + 28):
                wave = 2.2 * sin(x * 0.3 + a) + 1.4 * sin(x * 0.17 - a * 2)
                mid = 14.5 + wave * 0.5
                half = 7 - 2.6 * (abs(x - cx) / 27) ** 2
                dd = abs(y - mid) / half
                if dd < 1:
                    c = r[0] if dd < 0.45 else r[1] if dd < 0.72 else r[3]
                    if dd > 0.86:
                        c = "#736c78" if (x + i) % 5 < 3 and y < mid else r[4]
                    d.point((x, y), fill=c)
        for side in (-1, 1):
            pts, ws = [], []
            for m in range(16):
                v = m / 15
                pts.append((cx + side * (26 + 20 * v), 14 + 14 * v * v + 4 * sin(a + v * 5 + side)))
                ws.append(3.4 * (1 - v) + 0.4)
            ribbon(d, pts, ws, r[2], r[4])
        for j in range(5):
            x = cx - 20 + j * 10 + 2 * sin(a + j)
            l = 5 + 4 * sin(a * 2 + j * 2)
            d.line((x, 22, x, 22 + l), fill=r[3])
            d.point((x, 22 + l), fill="#341b45")
        return
    if k == "mark":
        r = RAMPS["crimson"]
        rad = 33 + 1.5 * sin(a * 2)
        rot = t * 90
        for j in range(4):
            d.arc((cx - rad, 58 - rad, cx + rad, 58 + rad), rot + j * 90 + 12, rot + j * 90 + 78, fill=r[1], width=3)
            d.arc((cx - rad, 58 - rad, cx + rad, 58 + rad), rot + j * 90 + 16, rot + j * 90 + 74, fill=r[3])
            ang = math.radians(rot + j * 90)
            x0, y0 = cx + cos(ang) * (rad + 5), 58 + sin(ang) * (rad + 5)
            x1, y1 = cx + cos(ang) * (rad - 8), 58 + sin(ang) * (rad - 8)
            d.line((x0, y0, x1, y1), fill=r[2], width=3)
            d.line((x0, y0, x1, y1), fill=r[4])
        return
    if k == "guard":
        s = RAMPS["steel"]
        glint = (t * 2) % 1
        for side in (-1, 1):
            pts = []
            for m in range(21):
                v = m / 20
                ang = (v - 0.5) * 2.0
                pts.append((cx + side * (22 + 18 * cos(ang)), 58 + 46 * sin(ang)))
            d.line(pts, fill=s[1], width=4)
            d.line(pts, fill=s[2], width=2)
            g0 = int(glint * 16)
            d.line(pts[g0 : g0 + 5], fill=s[4], width=2)
            for m in (2, 10, 18):
                x, y = pts[m]
                d.rectangle((x - 1, y - 1, x + 1, y + 1), fill=s[3])
        return
    if k == "regen":
        r = RAMPS["teal"]
        for side in (-1, 1):
            for j in range(7):
                off = j / 7
                u = (t + off) % 1
                x = cx + side * (24 + 10 * sin(u * 5 + j)) + 3 * sin(a + j)
                y = 104 - 92 * u
                s = 2 if j % 2 else 1
                if 0.06 < u < 0.92:
                    plus(d, x, y, s, r[4] if u < 0.6 else r[3], r[5])
                    d.line((x, y + s + 2, x, y + s + 5), fill=r[2])
        pts, ws = [], []
        for m in range(18):
            v = m / 17
            pts.append((cx + 34 * cos(v * 3.6 + a), 104 - 8 * v + 3 * sin(v * 3.6 + a)))
            ws.append(0.4 + 1.2 * sin(math.pi * v))
        ribbon(d, pts, ws, r[2], r[4])
        return
    if k == "frenzy":
        r = RAMPS["crimson"]
        for side in (-1, 1):
            for j in range(6):
                u = j / 5
                x = cx + side * (20 + 16 * sin(math.pi * (0.2 + 0.5 * u)) + 2 * cos(a + j))
                y = 58 - 46 * u
                fire(d, x, y, 2.6 + 1.6 * sin(a + j * 1.7), 10 + 9 * (1 + sin(a + j * 2.3)) * 0.5, a + j, [r[0], r[1], r[2], r[3], r[4]])
        for j in range(3):
            ang = -1.57 + (j - 1) * 0.7
            l = 5 + 3 * sin(a * 2 + j)
            x0, y0 = cx + cos(ang) * 22, 12 + sin(ang) * 12
            d.line((x0, y0, x0 + cos(ang) * l, y0 + sin(ang) * l), fill=r[4], width=2)
        return
    if k == "drown":
        r = RAMPS["night"]
        level = 74 + 3 * sin(a)
        for y in range(60, 116):
            for x in range(4, 92):
                surf = level + 3 * sin(x * 0.21 + a) + 2 * sin(x * 0.09 - a * 2)
                # the body stands in the middle: the water is seen at its sides and low across it
                gap = max(0, 15 - (y - surf) * 0.55)
                if y < surf or abs(x - cx) < gap:
                    continue
                depth = y - surf
                if depth < 1.6:
                    c = "#506682"
                elif depth < 3.2:
                    c = r[4]
                else:
                    c = r[1] if ((x + y * 2) % 4 == 0 and depth < 16) else r[0] if depth > 10 else r[1]
                    if (x * 3 + y) % 11 == 0 and depth < 9:
                        c = r[2]
                d.point((x, y), fill=c)
        for j in range(8):
            off = j / 8
            u = (t + off) % 1
            x = cx + (-1 if j % 2 else 1) * (20 + 6 * (j % 3)) + 2 * sin(u * 9 + j)
            y = level - 4 - 54 * u
            rad = 1.2 + (j % 3) * 0.7
            if u < 0.9:
                d.ellipse((x - rad, y - rad, x + rad, y + rad), outline="#3a4d6b" if u > 0.6 else "#506682")
                d.point((x - 1, y - 1), fill="#93a8b8")
        return


# ---- what travels (64 x 64, loops): the carrier of a spell crossing the hall -------------------------------------------


def flight(k, d, t, rng, i):
    a = t * TAU
    cx = cy = 32
    if k == "fire":
        r = RAMPS["fire"]
        for j in range(7):
            ang = a * (1 if j % 2 else -1) + j * 0.9
            fire(d, cx + cos(ang) * 6, cy + 10 + sin(ang) * 3, 4 + 2 * sin(a + j), 17 + 6 * sin(a * 2 + j), a + j, r)
        orb(d, cx, cy + 2, 9, [r[1], r[2], r[3], r[4]])
        for j in range(8):
            u = (t + j / 8) % 1
            d.point((cx + rng.uniform(-14, 14), cy + 14 - 34 * u), fill=r[3 + j % 2])
        return
    if k == "frost":
        r = RAMPS["frost"]
        for j, (dx, dy, l, tilt) in enumerate([(-7, 4, 20, -0.5), (0, -2, 27, 0.1), (8, 5, 18, 0.55), (-2, 8, 14, -0.1)]):
            ang = -1.57 + tilt + 0.12 * sin(a + j)
            u, v = cos(ang), sin(ang)
            x, y = cx + dx, cy + dy + 6
            tip = (x + u * l, y + v * l)
            heel = (x - u * l * 0.3, y - v * l * 0.3)
            w = 3.6 - j * 0.4
            lft = (x - v * w, y + u * w)
            rgt = (x + v * w, y - u * w)
            d.polygon([heel, lft, tip, rgt], fill=r[2])
            d.polygon([heel, rgt, tip], fill=r[3])
            d.line([rgt, tip], fill=r[4])
            d.line([heel, lft], fill=r[1])
        for j in range(10):
            ang = rng.uniform(0, TAU)
            rad = 14 + 12 * ((t + rng.random()) % 1)
            x, y = cx + cos(ang) * rad, cy + sin(ang) * rad
            plus(d, x, y, 1, r[3], r[4])
        return
    if k == "sanguine":
        r = RAMPS["blood"]
        w = 1 + 0.25 * sin(a)
        d.polygon([(cx, cy - 24), (cx - 6 * w, cy + 4), (cx, cy + 14), (cx + 6 * w, cy + 4)], fill=r[1])
        d.polygon([(cx, cy - 22), (cx - 4 * w, cy + 3), (cx, cy + 10), (cx + 3 * w, cy + 3)], fill=r[3])
        d.line((cx - 2, cy - 12, cx - 2, cy + 2), fill=r[4])
        d.point((cx - 2, cy - 14), fill="#ffb35c")
        for j in range(9):
            u = (t + j / 9) % 1
            x = cx + (5 + 6 * u) * sin(j * 2.4 + a)
            y = cy + 10 + 16 * u
            rad = 2.2 * (1 - u) + 0.6
            d.ellipse((x - rad, y - rad * 1.4, x + rad, y + rad * 1.4), fill=r[2])
            d.point((x - 0.5, y - 1), fill=r[4])
        return
    if k == "holy":
        r = RAMPS["holy"]
        for j in range(12):
            ang = a / 3 + j * TAU / 12
            l = (22 if j % 2 == 0 else 13) + 3 * sin(a * 2 + j)
            needle(d, cx + cos(ang) * 7, cy + sin(ang) * 7, cos(ang) * l, sin(ang) * l, 1.8, r[2], r[3 + j % 2])
        orb(d, cx, cy, 9, [r[2], r[3], r[4], "#f5efda"])
        d.arc((cx - 14, cy - 14, cx + 14, cy + 14), a * 57, a * 57 + 110, fill=r[3])
        d.arc((cx - 14, cy - 14, cx + 14, cy + 14), a * 57 + 180, a * 57 + 290, fill=r[3])
        return
    if k == "spirit":
        r = RAMPS["teal"]
        for j in range(3):
            pts, ws = [], []
            for m in range(16):
                v = m / 15
                ang = a + j * TAU / 3 + v * 2.6
                rad = 4 + 18 * v
                pts.append((cx + cos(ang) * rad, cy + sin(ang) * rad))
                ws.append(3.2 * (1 - v) + 0.3)
            ribbon(d, pts, ws, r[2], r[4])
        orb(d, cx, cy, 8, [r[2], r[3], r[4], r[5]])
        d.point((cx - 2, cy - 1), fill="#050408")
        d.point((cx + 2, cy - 1), fill="#050408")
        return
    if k == "occult":
        r = RAMPS["occult"]
        for j in range(5):
            ang = -a + j * TAU / 5
            x, y = cx + cos(ang) * 19, cy + sin(ang) * 19
            d.line([(x - 3, y + 4), (x, y - 4), (x + 3, y - 5)], fill=r[2], width=2)
            d.point((x, y - 4), fill=r[4])
        dot(d, cx, cy, 12, r[1])
        dot(d, cx, cy, 10, r[2])
        dot(d, cx - 1, cy - 1, 7, r[3])
        d.ellipse((cx - 3, cy - 7, cx + 3, cy + 7), fill="#050408")
        d.point((cx - 1, cy - 3), fill=r[4])
        d.arc((cx - 15, cy - 15, cx + 15, cy + 15), a * 57, a * 57 + 80, fill="#4e967f")
        d.arc((cx - 15, cy - 15, cx + 15, cy + 15), a * 57 + 180, a * 57 + 250, fill=r[3])
        return
    if k == "shock":
        r = RAMPS["shock"]
        live = random.Random(310 + i)
        for j in range(6):
            ang = live.uniform(0, TAU)
            l = live.uniform(14, 27)
            pts = jag(live, cx + cos(ang) * 5, cy + sin(ang) * 5, cx + cos(ang) * l, cy + sin(ang) * l, 4, 4)
            d.line(pts, fill=r[2], width=3)
            d.line(pts, fill=r[4])
        orb(d, cx, cy, 8, [r[2], r[3], r[4], r[4]])
        return
    if k == "bone":
        r = RAMPS["bone"]
        tilt = 0.25 * sin(a)
        bob = 2 * sin(a * 2)
        ox, oy = cx + tilt * 8, cy + bob
        d.ellipse((ox - 11, oy - 14, ox + 11, oy + 6), fill=r[1])
        d.ellipse((ox - 10, oy - 13, ox + 8, oy + 4), fill=r[3])
        d.ellipse((ox - 8, oy - 12, ox + 2, oy - 4), fill=r[4])
        d.rectangle((ox - 6, oy + 3, ox + 6, oy + 11), fill=r[2])
        for q in (-5, -2, 1, 4):
            d.line((ox + q, oy + 6, ox + q, oy + 11), fill=r[0])
        d.ellipse((ox - 7, oy - 5, ox - 2, oy + 1), fill="#050408")
        d.ellipse((ox + 2, oy - 5, ox + 7, oy + 1), fill="#050408")
        d.point((ox - 4, oy - 2), fill="#4e967f")
        d.point((ox + 4, oy - 2), fill="#4e967f")
        d.polygon([(ox, oy), (ox - 1, oy + 3), (ox + 1, oy + 3)], fill="#050408")
        for j in range(8):
            u = (t + j / 8) % 1
            ang = j * 2.3
            d.point((cx + cos(ang) * (14 + 10 * u), cy + 8 + sin(ang) * 6 + 14 * u), fill=r[2 if u > 0.5 else 4])
        return
    if k == "blight":
        r = RAMPS["sick"]
        wob = 1.5 * sin(a)
        d.ellipse((cx - 12 - wob, cy - 11 + wob, cx + 12 + wob, cy + 11 - wob), fill=r[1])
        d.ellipse((cx - 10 - wob, cy - 10 + wob, cx + 9 + wob, cy + 8 - wob), fill=r[2])
        d.ellipse((cx - 8, cy - 8, cx + 2, cy + 1), fill=r[3])
        d.point((cx - 5, cy - 5), fill=r[5])
        for j in range(6):
            ang = j * TAU / 6 + a / 2
            rad = 13 + 3 * sin(a * 2 + j)
            x, y = cx + cos(ang) * rad, cy + sin(ang) * rad
            rr = 2 + (j % 2)
            d.ellipse((x - rr, y - rr, x + rr, y + rr), fill=r[2], outline=r[4])
        for j in range(4):
            u = (t + j / 4) % 1
            x = cx - 6 + j * 4
            d.line((x, cy + 10 + 14 * u, x, cy + 13 + 14 * u), fill=r[3])
        return


# ---- ambience (placed in rooms by the runtime; loops) -------------------------------------------------------------------


def dust_motes(d, t, rng, i):
    """Motes turning in a shaft of light: most are a single lit pixel, a few catch it."""
    cols = ["#506682", "#6d849b", "#93a8b8", "#c4d3d8"]
    for j in range(26):
        x0 = rng.uniform(6, 90)
        y0 = rng.uniform(0, 96)
        sp = rng.choice([1, 1, 2])
        ph = rng.random() * TAU
        y = (y0 + 96 * t * sp) % 96
        x = x0 + 4 * sin(TAU * t * sp + ph)
        tw = (sin(TAU * t * 2 + ph) + 1) / 2
        d.point((x, y), fill=cols[min(3, int(tw * 3.99))] if j % 4 else cols[3])
        if j % 9 == 0 and tw > 0.6:
            d.point((x + 1, y), fill=cols[1])


def water_drip(d, t, rng, i):
    """A drop forms under the vault (48 x 128, floor point 24,122), falls, and rings the puddle."""
    r = RAMPS["water"]
    x = 24
    if t < 0.3:
        u = t / 0.3
        d.ellipse((x - 1 - u, 2, x + 1 + u, 4 + 5 * u), fill=r[2])
        d.point((x - 1, 3 + 2 * u), fill=r[5])
    elif t < 0.55:
        u = (t - 0.3) / 0.25
        y = 8 + 110 * u * u
        d.line((x, y - 5 - 7 * u, x, y), fill=r[2])
        d.ellipse((x - 1, y - 2, x + 1, y + 2), fill=r[3])
        d.point((x, y - 1), fill=r[5])
    else:
        u = (t - 0.55) / 0.45
        if u < 0.45:
            k = sin(math.pi * u / 0.45)
            for dx, h in ((-4, 7), (0, 11), (4, 6)):
                d.line((x + dx * (0.5 + u), 121, x + dx * (1 + u * 2), 121 - h * k), fill=r[3])
                d.point((x + dx * (1 + u * 2), 121 - h * k), fill=r[5])
        for j in range(2):
            v = u - j * 0.28
            if 0 < v < 0.8:
                rx = 3 + 20 * v
                d.arc((x - rx, 122 - rx * 0.28, x + rx, 122 + rx * 0.28), 0, 360, fill=r[4] if v < 0.3 else r[2 if v < 0.6 else 1])


# ---- hero-side screen sheets (320 x 180, drawn 2x; fitted to the view by the runtime) ----------------------------------


def edge_fields(t):
    a = TAU * t
    yy, xx = np.mgrid[:180, :320]
    ex = np.minimum(xx, 319 - xx)
    ey = np.minimum(yy, 179 - yy)
    edge = np.minimum(ex * 0.70, ey)
    corner = np.maximum(0, 1 - np.hypot(ex / 86, ey / 55))
    w1 = np.sin(xx * 0.063 + 1.4 * np.sin(yy * 0.091 + a) + a)
    w2 = np.sin(yy * 0.078 + 1.7 * np.cos(xx * 0.044 - a) - a)
    weave = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])[yy % 4, xx % 4] / 16
    return a, xx, yy, ex, ey, edge, corner, w1, w2, weave


def paint_field(d, mask, cols, indices):
    for y, x in zip(*np.nonzero(mask)):
        d.point((int(x), int(y)), fill=cols[indices[y, x]])


def corners(fn):
    """Call fn(to_screen) for the four corners, mirrored."""
    for sx in (1, -1):
        for sy in (1, -1):
            fn(lambda pts, sx=sx, sy=sy: [(x if sx == 1 else 319 - x, y if sy == 1 else 179 - y) for x, y in pts], sx, sy)


def screen_status(k, d, t, rng, i):
    a, xx, yy, ex, ey, edge, corner, w1, w2, weave = edge_fields(t)
    if k == "blight":
        cols = ["#374a25", "#22331d", "#142116", "#0b130c"]
        depth = 4 + 15 * corner + 2.4 * w1 + 2.2 * w2 - edge
        paint_field(d, depth > weave * 3.5, cols, np.digitize(depth + 2 * w1, [2.6, 6.5, 11]))

        def veins(local, sx, sy):
            for j in range(7):
                xe = rng.uniform(22, 92)
                ye = rng.uniform(6, 32) * (1.2 - xe / 160)
                if j < 2:
                    xe, ye = rng.uniform(6, 20), rng.uniform(22, 50)
                ph = rng.random() * TAU
                pts = []
                for m in range(30):
                    u = m / 29
                    env = sin(math.pi * u)
                    pts.append((xe * u + 4 * env * sin(u * 7 + ph + a), ye * u + 4 * env * cos(u * 6 + ph + a)))
                pp = local(pts)
                d.line(pp[:20], fill="#22331d", width=3)
                d.line(pp[18:], fill="#22331d")
                d.line(pp[2:22], fill="#52652c")
                for m in (9, 17, 25):
                    x, y = pp[m]
                    if (m + i + j) % 3:
                        d.ellipse((x - 1, y - 1, x + 2, y + 2), fill="#374a25", outline="#748235")
                        d.point((x, y), fill="#c9c867" if (j + m) % 5 == 0 else "#9da347")

        corners(veins)
        return
    if k == "burn":
        r = RAMPS["fire"]
        # tongues stand on the bottom edge and lick up the sides
        for j in range(40):
            x = (j + rng.random()) * 320 / 40
            side = abs(x - 160) / 160
            h = (5 + 13 * side**2 + 5 * rng.random()) * (0.75 + 0.25 * sin(a + j * 1.3))
            fire(d, x, 181, 3 + 2 * rng.random(), h + 6, a + j * 0.9, r)
        for sx in (0, 1):
            for j in range(13):
                y = 180 - (j + rng.random()) * 150 / 13
                up = (180 - y) / 150
                l = (13 - 9 * up) * (0.7 + 0.3 * sin(a + j * 1.9 + sx))
                x = -2 if sx == 0 else 321
                dx = l if sx == 0 else -l
                pts = [(x, y + 5), (x + dx * 0.5, y + 1 + 2 * sin(a + j)), (x + dx, y - 6 - 2 * sin(a * 2 + j)), (x + dx * 0.35, y - 3), (x, y - 7)]
                d.polygon(pts, fill=r[1])
                d.polygon([(x, y + 3), (x + dx * 0.4, y), (x + dx * 0.75, y - 5), (x + dx * 0.25, y - 2), (x, y - 5)], fill=r[2])
                if l > 6:
                    d.line((x + dx * 0.15, y - 1, x + dx * 0.5, y - 3), fill=r[3])
        for j in range(26):
            x = rng.uniform(0, 320)
            if 40 < x < 280 and rng.random() < 0.6:
                x = rng.choice([rng.uniform(0, 40), rng.uniform(280, 320)])
            off = rng.random()
            u = (t + off) % 1
            # embers climb the flanks; in the middle they stay low over the tongues
            y = 176 - (36 if 60 < x < 260 else 84) * u
            d.point((x + 3 * sin(u * 6 + j), y), fill=r[3] if u < 0.5 else r[2])
        return
    if k == "frost":
        r = RAMPS["frost"]

        def ice(local, sx, sy):
            for j in range(9):
                ang = rng.uniform(0.08, 1.5)
                l = rng.uniform(16, 46) * (1.0 if j < 6 else 0.6) * (0.92 + 0.08 * sin(a + j))
                x0, y0 = (rng.uniform(0, 30), 0) if j % 2 else (0, rng.uniform(0, 26))
                tip = (x0 + cos(ang) * l, y0 + sin(ang) * l)
                d.line(local([(x0, y0), tip]), fill=r[1], width=3)
                d.line(local([(x0, y0), tip]), fill=r[3])
                for m in range(2, 7):
                    u = m / 7
                    bx, by = x0 + cos(ang) * l * u, y0 + sin(ang) * l * u
                    bl = l * 0.3 * (1 - u)
                    for sgn in (-1, 1):
                        b2 = (bx + cos(ang + sgn * 1.0) * bl, by + sin(ang + sgn * 1.0) * bl)
                        d.line(local([(bx, by), b2]), fill=r[2])
                        if (m + j + i // 3) % 4 == 0:
                            d.point(local([b2])[0], fill=r[4])
                d.point(local([tip])[0], fill=r[4])

        depth = 2.5 + 12 * corner + 1.2 * w2 - edge
        paint_field(d, depth > weave * 3, ["#3a4d6b", "#2a3a57", "#1e2943"], np.digitize(depth + w1, [2.4, 6]))
        corners(ice)
        for j in range(22):
            x = rng.uniform(0, 320)
            y = rng.uniform(0, 180)
            e = min(min(x, 319 - x) * 0.7, min(y, 179 - y))
            if e < 22 and (rng.random() + t) % 1 < 0.35:
                plus(d, x, y, 1, r[3], r[4])
        return
    if k == "shock":
        r = RAMPS["shock"]
        live = random.Random(500 + i)
        for j in range(9):
            side = live.choice("lrtb")
            if side in "lr":
                x = live.uniform(0, 10) if side == "l" else live.uniform(309, 319)
                y0 = live.uniform(0, 150)
                pts = jag(live, x, y0, x + live.uniform(-4, 14) * (1 if side == "l" else -1), y0 + live.uniform(18, 46), 5, 6)
            else:
                y = live.uniform(0, 7) if side == "t" else live.uniform(172, 179)
                x0 = live.uniform(0, 280)
                pts = jag(live, x0, y, x0 + live.uniform(22, 60), y + live.uniform(-3, 10) * (1 if side == "t" else -1), 5, 5)
            d.line(pts, fill=r[1], width=4)
            d.line(pts, fill=r[2], width=2)
            d.line(pts, fill=r[4] if j % 3 else r[3])
        for j in range(30):
            x, y = rng.uniform(0, 320), rng.uniform(0, 180)
            e = min(min(x, 319 - x) * 0.7, min(y, 179 - y))
            if e < 16 and live.random() < 0.4:
                d.point((x, y), fill=r[4])
        return
    if k == "regen":
        r = RAMPS["teal"]
        depth = 3 + 9 * corner + 1.5 * w1 - edge
        paint_field(d, depth > weave * 5 + 0.5, [r[2], r[1], r[0]], np.digitize(depth, [2.5, 6]))
        for sx in (0, 1):
            for j in range(13):
                off = j / 13
                u = (t + off) % 1
                x = (6 + 9 * ((j * 7) % 5) / 4 + 3 * sin(u * 6 + j)) if sx == 0 else 319 - (6 + 9 * ((j * 5) % 7) / 6 + 3 * sin(u * 6 + j))
                y = 176 - 170 * u
                s = 2 if j % 3 == 0 else 1
                plus(d, x, y, s, r[4] if u < 0.7 else r[3], r[5])
                d.line((x, y + s + 2, x, y + s + 6), fill=r[2])
        for j in range(16):
            x = 30 + (j + ((t * 2 + j * 0.37) % 1)) * 260 / 16
            y = 177 - 5 * abs(sin(a + j))
            d.point((x, y), fill=r[4])
        return
    if k == "holy":
        r = RAMPS["holy"]
        # rays lean in from the upper corners: thin, gilt, long and short by turns
        for sx in (0, 1):
            ox = -2 if sx == 0 else 321
            for j in range(13):
                ang = 0.1 + j * 0.115 + 0.02 * sin(a + j)
                l = (38 + 30 * ((j * 3) % 4) / 3) * (0.85 + 0.15 * sin(a * 2 + j * 1.3))
                dx = cos(ang) * l * (1 if sx == 0 else -1)
                dy = sin(ang) * l
                d.line((ox, -2, ox + dx, -2 + dy), fill=r[1], width=3 if j % 3 == 0 else 1)
                d.line((ox, -2, ox + dx * 0.72, -2 + dy * 0.72), fill=r[2])
                if j % 2 == 0:
                    d.line((ox, -2, ox + dx * 0.4, -2 + dy * 0.4), fill=r[3])
        for j in range(40):
            x = rng.uniform(0, 320)
            y = rng.uniform(0, 180)
            e = min(min(x, 319 - x) * 0.7, min(y, 179 - y))
            ph = rng.random()
            if e < 12 and (ph + t * 2) % 1 < 0.3:
                plus(d, x, y, 1, r[3], r[4])
        for x in range(30, 290):
            if (x + i * 3) % 37 < 9:
                d.point((x, 1), fill=r[3])
                d.point((x, 0), fill=r[2])
                d.point((x, 178), fill=r[2])
        return


def screen_once(k, d, t, rng, i):
    a, xx, yy, ex, ey, edge, corner, w1, w2, weave = edge_fields(t)
    fade = 1 - t
    if k == "heal":
        r = RAMPS["teal"]
        rise = sin(math.pi * min(1, t * 1.2)) ** 0.6
        depth = (8 + 12 * corner) * rise + 2 * w1 - edge - np.maximum(0, 90 - yy) * 0.12
        paint_field(d, depth > weave * 4 + 0.5, [r[3], r[2], r[1]], np.digitize(depth, [3, 7]))
        for j in range(46):
            sx = j % 2
            x = rng.uniform(2, 34) if sx == 0 else rng.uniform(285, 317)
            if j % 5 == 0:
                x = rng.uniform(40, 280)
            off = rng.uniform(0, 0.5)
            life = t * 1.35 - off
            if 0 < life < 1:
                y = 178 - rng.uniform(60, 170) * life * (0.25 if 40 < x < 280 else 1)
                s = 2 if j % 4 == 0 else 1
                plus(d, x, y, s, r[4] if life < 0.7 else r[3], r[5] if life < 0.5 else None)
        return
    if k == "block":
        s = RAMPS["steel"]
        # the shield arm is low on the left: the blow rings there (the sheet's lower half stands on the deck's edge)
        cx, cy = 78, 170
        f = max(0, 1 - t * 1.5)
        for j in range(3):
            rad = 12 + 40 * t + j * 9
            if fade > j * 0.22:
                d.arc((cx - rad, cy - rad * 0.8, cx + rad, cy + rad * 0.8), 185, 355, fill=s[1], width=4)
                d.arc((cx - rad, cy - rad * 0.8, cx + rad, cy + rad * 0.8), 190, 350, fill=s[3 if j == 0 else 2], width=2)
        if f > 0:
            star4(d, cx, cy - 10, 8 + 16 * f, s[3], s[4])
        out = 1 - (1 - t) ** 2
        for j in range(22):
            ang = rng.uniform(-math.pi, 0)
            sp = rng.uniform(20, 62)
            x, y = cx + cos(ang) * sp * out, cy - 10 + sin(ang) * sp * out + 30 * t * t
            if t < rng.uniform(0.5, 1):
                d.line((x, y, x - cos(ang) * 4 * fade, y - sin(ang) * 4 * fade), fill=s[4] if j % 2 else "#ffb35c")
        return
    if k == "parry":
        r = RAMPS["holy"]
        s = RAMPS["steel"]
        cx, cy = 104, 160
        f = max(0, 1 - t * 2)
        if f > 0:
            needle(d, cx, cy, 58 * f, -36 * f, 4 * f + 1, s[2], s[4])
            needle(d, cx, cy, -52 * f, 30 * f, 4 * f + 1, s[2], s[4])
            star4(d, cx, cy, 10 + 20 * f, r[3], r[4])
        out = 1 - (1 - t) ** 2
        for j in range(44):
            ang = rng.uniform(-math.pi * 1.1, 0.1)
            sp = rng.uniform(20, 84)
            life = rng.uniform(0.45, 1.05)
            if t > life:
                continue
            vx, vy = cos(ang) * sp, sin(ang) * sp
            x, y = cx + vx * out, cy + vy * out + 40 * t * t
            l = 0.16 * fade + 0.03
            needle(d, x, y, -vx * l, (-vy + 40 * t) * l, 1.3, r[2], r[3 + j % 2])
        return
    if k == "potion":
        r = RAMPS["sick"]
        rise = sin(math.pi * min(1, t * 1.25)) ** 0.6
        depth = (6 + 10 * corner) * rise + 2 * w2 - edge - np.maximum(0, 100 - yy) * 0.2
        paint_field(d, depth > weave * 4 + 0.5, [r[3], r[2], r[1]], np.digitize(depth, [3, 6.5]))
        for j in range(40):
            x = rng.uniform(4, 316)
            e = min(x, 319 - x)
            off = rng.uniform(0, 0.55)
            life = t * 1.4 - off
            if 0 < life < 1 and (e < 46 or j % 4 == 0):
                y = 178 - rng.uniform(26, 120) * life * (1 if e < 46 else 0.3)
                rad = rng.uniform(1.4, 4) * (1 - 0.4 * life)
                d.ellipse((x - rad, y - rad, x + rad, y + rad), outline=r[4] if j % 2 else r[3])
                d.point((x - rad * 0.4, y - rad * 0.4), fill=r[5])
        return
    if k == "hurt":
        r = RAMPS["crimson"]
        f = (1 - t) ** 1.3
        depth = (4 + 9 * corner) * f + 2.2 * w1 * f - edge
        paint_field(d, depth > weave * 3, [r[2], r[1], r[0]], np.digitize(depth + w2, [2.2, 5.5]))

        def gash(local, sx, sy):
            for j in range(4):
                x0, y0 = rng.uniform(0, 40), rng.uniform(0, 6)
                if j % 2:
                    x0, y0 = rng.uniform(0, 6), rng.uniform(0, 34)
                l = rng.uniform(14, 34) * f
                ang = rng.uniform(0.35, 1.2)
                p1 = (x0 + cos(ang) * l, y0 + sin(ang) * l)
                if l > 3:
                    d.line(local([(x0, y0), p1]), fill=r[1], width=3)
                    d.line(local([(x0, y0), p1]), fill=r[3 if t < 0.5 else 2])
                    if t < 0.3:
                        d.point(local([p1])[0], fill=r[4])

        corners(gash)
        return
    if k == "trap":
        s = RAMPS["steel"]
        thrust = sin(math.pi * min(1, t * 1.6)) ** 0.5 if t < 0.62 else max(0, 1 - (t - 0.62) / 0.42)
        for sx in (0, 1):
            for j in range(7):
                y = 16 + j * 24 + rng.uniform(-5, 5)
                l = (26 + 16 * rng.random()) * thrust
                x0 = -2 if sx == 0 else 321
                dx = l if sx == 0 else -l
                if l > 2:
                    d.polygon([(x0, y - 4), (x0 + dx, y), (x0, y + 4)], fill=s[1])
                    d.polygon([(x0, y - 4), (x0 + dx, y), (x0, y - 1)], fill=s[3])
                    d.line([(x0, y - 4), (x0 + dx, y)], fill=s[4] if t < 0.4 else s[3])
                    d.line([(x0 + dx * 0.55, y + 1), (x0 + dx * 0.95, y)], fill="#7e121a")
        for j in range(10):
            x = (j + 0.5) * 32 + rng.uniform(-6, 6)
            l = (10 + 9 * rng.random()) * thrust
            if l > 2:
                d.polygon([(x - 4, 181), (x, 180 - l), (x + 4, 181)], fill=s[1])
                d.polygon([(x - 4, 181), (x, 180 - l), (x - 1, 181)], fill=s[3])
        out = 1 - (1 - t) ** 2
        for j in range(26):
            sxn = rng.choice([0, 1])
            x0 = 6 if sxn == 0 else 313
            y0 = rng.uniform(10, 170)
            x = x0 + (1 if sxn == 0 else -1) * rng.uniform(4, 30) * out
            y = y0 + 16 * t * t - 6 * out
            if t < rng.uniform(0.5, 1):
                dust_blob(d, x, y, rng.uniform(1.5, 4) * sin(math.pi * min(1, t * 1.3)), GREY[1:], t, j)
        return


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2) + "\n")


# ---------------------------------------------------------------------------------------------------------------------
# The sheets. Every legacy combat effect id (src/render/fp/fx/combat/registry.ts EFFECTS) is claimed by one WORLD
# sheet, the hero's own statuses and one-shots by a SCREEN sheet; `flight:<spell>` is what travels before a spell
# lands, `death:<creature tag>` what a kind of creature leaves, `screen:<role>` a role of scenes/fp/common.ts.
# ---------------------------------------------------------------------------------------------------------------------


def spec(painter, replaces=(), **kw):
    return {"painter": painter, "replaces": list(replaces), **kw}


def old(k):
    """The slice's world sheets (burst / aura painters of the first pass)."""
    vest = k.startswith("aura_")
    loop = vest or k in {"torch_flame", "ember_drift"}
    return spec(
        (lambda d, t, rng, i, k=k: aura(k[5:], d, t)) if vest else (lambda d, t, rng, i, k=k: burst(k, d, t, rng)),
        REPLACES[k],
        size=(96, 116 if vest else 96),
        frames=12 if loop else 7 if k.startswith("hit_") else 9,
        fps=12 if loop else 15,
        loop=loop,
        blend="normal" if k in NORMAL else "add",
        emissive=k not in NORMAL or k == "occult_burst",
        ppu=128 if vest else 144,
        gore=k in GORE,
        tech=TECHNIQUES.get(k, "procedural pixel animation"),
    )


def screen(painter, replaces, frames=12, fps=12, loop=True, blend="normal", gore=False, tech=""):
    return spec(painter, replaces, size=(320, 180), frames=frames, fps=fps, loop=loop, blend=blend, emissive=False, space="screen", scale=2, gore=gore, tech=tech)


def world(painter, replaces, size=(96, 96), frames=9, fps=15, loop=False, blend="add", emissive=None, ppu=144, anchor=None, tech="", **kw):
    return spec(painter, replaces, size=size, frames=frames, fps=fps, loop=loop, blend=blend, emissive=blend == "add" if emissive is None else emissive, ppu=ppu, anchor=anchor, tech=tech, **kw)


def death(painter, replaces, blend="normal", emissive=False, gore=False, tech=""):
    return world(painter, replaces, size=(DW, DH), frames=12, fps=15, blend=blend, emissive=emissive, anchor=(DFX, DFY), gore=gore, tech=tech)


def aura_spec(k, replaces, blend="add", tech=""):
    return world(lambda d, t, rng, i, k=k: aura2(k, d, t, rng, i), replaces, size=(96, 116), frames=12, fps=12, loop=True, blend=blend, ppu=128, tech=tech)


def bolt(k, spells, blend="add", tech=""):
    # one sheet carries the spells of an element: the gathering sign (`cast:`) is the same sheet, growing
    return world(lambda d, t, rng, i, k=k: flight(k, d, t, rng, i), [f"flight:{s}" for s in spells], size=(64, 64), frames=8, fps=16, loop=True, blend=blend, emissive=True, ppu=160, gore=False, tech=tech)


REPLACES["blood_burst"] = ["blood_rain", "hemoplague", "bite", "sanguine_lance"]
REPLACES["fire_burst"] = ["pyre", "ember_volley"]
REPLACES["low_hp"] = ["bleed", "blood_pact"]
REPLACES["madness"] = ["cursed", "whispers_of_the_void", "eldritch_gaze", "umbral_step"]

SPECS = {k: old(k) for k in REPLACES if k not in SCREEN}
SPECS.update(
    {
        # ---- the slice's four borders, now authored at the game's 2 px cluster (320 x 180, "scale": 2) ----
        **{
            k: screen(lambda d, t, rng, i, k=k: border(k, d, t, rng), REPLACES[k], gore=k in GORE, tech=TECHNIQUES[k])
            for k in ("low_hp", "madness", "deaths_door", "darkness")
        },
        # ---- spells and blows that had no sheet ----
        "shock_burst": world(shock_burst, ["storm_litany"], tech="forked strike re-drawn every second frame, ground arcs crawling out from the strike point"),
        "heal_burst": world(heal_burst, ["heal", "rite_of_mending"], tech="two mending threads winding up the body's axis, rising plus-motes"),
        "holy_seal": world(holy_seal, ["consecrate", "sanctuary"], size=(128, 96), frames=12, anchor=(64, 80), ground=True, tech="a seal in the floor plane (ellipse, counter-turning rings) with rays standing on it"),
        "blood_sigil": world(blood_sigil, ["blood_pact"], frames=11, blend="normal", emissive=False, gore=True, tech="a circle and triangle drawn in blood that runs before it is eaten away"),
        "shadow_step": world(shadow_step, ["umbral_step"], blend="normal", emissive=False, tech="smoke drawn into a standing slit with one lit lip"),
        "sight_eye": world(sight_eye, ["sight_beyond"], frames=10, tech="a lidded eye opening on a teal iris, lashes of light"),
        "bone_burst": world(bone_burst, ["corpse_explosion"], blend="normal", emissive=False, tech="knobbed bone shards tumbling under gravity out of a rolling dust"),
        "bone_rise": world(bone_rise, ["bone_thrall"], size=(96, 128), frames=12, blend="normal", emissive=False, anchor=(48, 118), ground=True, tech="the floor opens and three jointed arms of bone climb out"),
        "parry_spark": world(parry_spark, ["parry"], frames=7, tech="two blades crossing in a four-point flash, sparks thrown under gravity"),
        "block_ward": world(block_ward, ["block"], frames=7, tech="a heater shield in light with a ringing ripple"),
        "dodge_swish": world(dodge_swish, ["dodge"], frames=7, blend="normal", emissive=False, tech="tapered speed ribbons and kicked-up dust (the afterimages are the figure's own pixels)"),
        "potion_splash": world(potion_splash, ["potion"], blend="normal", emissive=False, tech="a crown splash and rising bubbles"),
        # ---- what a kind of creature leaves ----
        "death_dust": death(death_dust, ["death"], tech="floor dust rolling out, ash and a few embers rising where the body stood"),
        "death_bones": death(death_bones, ["death:undead"], tech="bones dropping, bouncing and lying still; the thing that held them leaves as a teal wisp"),
        "death_gore": death(death_gore, ["death:beast", "death:human", "death:cultist"], gore=True, tech="a burst of mist, ballistic drops that land and spread into a pool"),
        "death_ash": death(death_ash, ["death:vampire"], blend="add", emissive=True, tech="a burning edge climbing the place the body stood, embers up, ash down"),
        "death_void": death(death_void, ["death:eldritch"], emissive=True, tech="a rift opening where it stood and drawing everything near into itself"),
        "death_swarm": death(death_swarm, ["death:swarm"], tech="the mass coming apart into small things that scatter and hop away"),
        "death_brine": death(death_brine, ["death:aquatic"], tech="the column dropping into a crown splash and widening rings"),
        # ---- statuses that had no aura ----
        "aura_shock": aura_spec("shock", ["shocked", "enchant_shock"], tech="arcs jumping at the bearer's sides, re-drawn every second frame"),
        "aura_stun": aura_spec("stun", ["stun"], tech="three stars circling over the head"),
        "aura_blind": aura_spec("blind", ["blind"], blend="normal", tech="a torn band of dark across the eyes"),
        "aura_mark": aura_spec("mark", ["marked"], tech="a broken hunter's reticle turning round the trunk"),
        "aura_guard": aura_spec("guard", ["guard", "riposte"], tech="two shield arcs of steel at the sides with a travelling glint"),
        "aura_regen": aura_spec("regen", ["regen"], tech="plus-motes rising along the flanks over a turning thread"),
        "aura_frenzy": aura_spec("frenzy", ["frenzy"], tech="crimson heat rising from the shoulders"),
        "aura_drown": aura_spec("drown", ["drowning"], blend="normal", tech="black water standing round the legs with a lit surface and rising bubbles"),
        # ---- what travels: one carrier per element ----
        "bolt_fire": bolt("fire", ["ember_volley", "pyre"], tech="a core in a braid of flame tongues"),
        "bolt_frost": bolt("frost", ["rime_shard", "grave_chill"], tech="a cluster of two-plane ice spindles with frost glints"),
        "bolt_sanguine": bolt("sanguine", ["sanguine_lance", "hemoplague", "blood_pact"], blend="normal", tech="a lance head of blood shedding beads"),
        "bolt_holy": bolt("holy", ["lux_benedicta", "consecrate", "sanctuary"], tech="a rayed sun, long and short rays turning"),
        "bolt_spirit": bolt("spirit", ["rite_of_mending", "sight_beyond"], tech="a teal wisp with three trailing arms"),
        "bolt_occult": bolt("occult", ["whispers_of_the_void", "eldritch_gaze", "umbral_step"], blend="normal", tech="a slit-pupilled orb ringed by ward fragments"),
        "bolt_shock": bolt("shock", ["storm_litany"], tech="ball lightning, its arcs re-drawn every frame"),
        "bolt_bone": bolt("bone", ["corpse_explosion", "bone_thrall"], blend="normal", tech="a nodding skull shedding bone dust"),
        "bolt_blight": bolt("blight", ["miasma"], blend="normal", tech="a wobbling spore glob with satellite blisters"),
        # ---- ambience (placed in rooms by scenes/fp/v2-ambient.ts) ----
        "dust_motes": world(dust_motes, [], frames=16, fps=8, loop=True, tech="motes turning in a shaft of light, a few catching it"),
        "water_drip": world(water_drip, [], size=(48, 128), frames=16, fps=12, loop=True, anchor=(24, 122), ground=True, tech="a drop forming, falling and ringing its puddle"),
        # ---- the hero's own statuses at the edges of the view ----
        "screen_blight": screen(lambda d, t, rng, i: screen_status("blight", d, t, rng, i), ["blight", "miasma"], tech="mould veins with blisters from the four corners"),
        "screen_burn": screen(lambda d, t, rng, i: screen_status("burn", d, t, rng, i), ["burn", "pyre", "ember_volley"], blend="add", tech="flame tongues standing on the lower edge and licking up the sides"),
        "screen_frost": screen(lambda d, t, rng, i: screen_status("frost", d, t, rng, i), ["frostbite", "grave_chill", "rime_shard"], tech="ice dendrites growing in from the corners"),
        "screen_shock": screen(lambda d, t, rng, i: screen_status("shock", d, t, rng, i), ["shocked", "storm_litany"], blend="add", tech="arcs running along the edges, re-drawn every frame"),
        "screen_regen": screen(lambda d, t, rng, i: screen_status("regen", d, t, rng, i), ["regen", "sight_beyond"], blend="add", tech="plus-motes rising along both sides"),
        "screen_holy": screen(lambda d, t, rng, i: screen_status("holy", d, t, rng, i), ["hallowed", "sanctuary", "consecrate", "lux_benedicta"], blend="add", tech="ray fans from the upper corners, gilded glints along the rim"),
        # ---- the hero's own one-shots ----
        "screen_heal": screen(lambda d, t, rng, i: screen_once("heal", d, t, rng, i), ["heal", "rite_of_mending", "screen:heal"], frames=10, fps=15, loop=False, blend="add", tech="a teal swell from the lower corners with rising motes"),
        "screen_block": screen(lambda d, t, rng, i: screen_once("block", d, t, rng, i), ["block"], frames=8, fps=15, loop=False, blend="add", tech="ringing arcs and a flash low on the shield side"),
        "screen_parry": screen(lambda d, t, rng, i: screen_once("parry", d, t, rng, i), ["parry"], frames=8, fps=15, loop=False, blend="add", tech="crossed blades and a spray of sparks low on the left"),
        "screen_potion": screen(lambda d, t, rng, i: screen_once("potion", d, t, rng, i), ["potion"], frames=10, fps=15, loop=False, blend="add", tech="a sick-green swell and bubbles at the lower edge"),
        "screen_hurt": screen(lambda d, t, rng, i: screen_once("hurt", d, t, rng, i), ["screen:hurt"], frames=8, fps=20, loop=False, tech="a crimson rim with gashes from the corners, drawing back"),
        "screen_trap": screen(lambda d, t, rng, i: screen_once("trap", d, t, rng, i), ["screen:trap"], frames=10, fps=15, loop=False, tech="iron spikes thrust in from both sides and the floor, dust thrown"),
    }
)

PALETTE = {
    tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))
    for h in (ROOT / "scripts/assets/palette-v2.hex").read_text().split()
}


# the middle of a 320 x 180 border sheet that every looping border must leave untouched (x0, y0, x1, y1)
CLEAR_BOX = (72, 46, 248, 134)


def clean(im):
    """Binary alpha and palette colours only (a painter that strays is a bug here, not a warning in check.py)."""
    a = np.array(im)
    a[..., 3] = np.where(a[..., 3] >= 128, 255, 0)
    a[a[..., 3] == 0] = 0
    bad = {tuple(c) for c in a[a[..., 3] == 255][:, :3].reshape(-1, 3)} - PALETTE
    if bad:
        raise SystemExit(f"off-palette colours: {sorted(bad)[:4]}")
    return Image.fromarray(a, "RGBA")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--review", type=Path)
    ap.add_argument("--only", help="comma-separated sheet ids")
    args = ap.parse_args()
    thumbs = []
    only = set(args.only.split(",")) if args.only else None
    for k, sp in SPECS.items():
        if only and k not in only:
            continue
        screen_space = sp.get("space") == "screen"
        loop = sp["loop"]
        w, h = sp["size"]
        count = sp["frames"]
        fps = sp["fps"]
        sheet = Image.new("RGBA", (w * count, h))
        seed = 241 + sum(map(ord, k))
        frames = []
        for i in range(count):
            im = Image.new("RGBA", (w, h))
            d = ImageDraw.Draw(im)
            rng = random.Random(seed)
            t = i / count if loop else (i + 0.40) / count
            sp["painter"](d, t, rng, i)
            im = clean(im)
            if not loop and i == count - 1 and not np.array(im)[..., 3].any():
                raise SystemExit(f"{k}: last frame empty")
            # a border is strong at the rim and CLEAR IN THE MIDDLE: the fight is fought there
            if screen_space and loop and np.array(im)[CLEAR_BOX[1] : CLEAR_BOX[3], CLEAR_BOX[0] : CLEAR_BOX[2], 3].any():
                raise SystemExit(f"{k}: frame {i} reaches into the middle of the view")
            sheet.paste(im, (i * w, 0))
            frames.append(im)
        dest = ROOT / "assets/v2/fx" / k
        ax, ay = sp.get("anchor") or (w // 2, h // 2)
        data = {
            "id": k,
            "file": "sheet.png",
            "frameW": w,
            "frameH": h,
            "anchorX": ax,
            "anchorY": ay,
            "frames": count,
            "fps": fps,
            "loop": loop,
            "blend": sp["blend"],
            "emissive": sp["emissive"],
            "space": "screen" if screen_space else "world",
            "replaces": sp["replaces"],
        }
        if screen_space:
            data["layout"] = "full-frame"
            data["scale"] = sp["scale"]
        else:
            data["pxPerUnit"] = sp["ppu"]
        if sp.get("ground"):
            data["ground"] = True
        if sp.get("over"):
            data["over"] = True
        if sp.get("gore"):
            data["gore"] = True
        elif "blood" in k or "gore" in k or "sanguine" in k:
            data["gore"] = False
        dump(dest / "fx.json", data)
        sheet.save(dest / "sheet.png", optimize=True)
        dump(
            ROOT / "scripts/assets/manifests/fx" / f"{k}.json",
            {
                "id": k,
                "date": "2026-11-30",
                "method": sp.get("tech") or "procedural pixel animation",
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
                "cleanup": "Direct palette primitives, binary alpha, authored at 320x180 and drawn 2x by the runtime"
                if screen_space
                else "Direct palette primitives, binary alpha, native 1x",
            },
        )
        if args.review:
            shot = (
                Image.open(ROOT / "docs/media/shot-ossuary-decapitation.png")
                .convert("RGB")
                .resize((640, 360), Image.Resampling.NEAREST)
            )
            if not screen_space:
                shot = shot.crop((392 - w // 2, 150 - h // 2, 392 + w // 2, 150 + h // 2))
            film = []
            for f in frames:
                if screen_space:
                    f = f.resize((640, 360), Image.Resampling.NEAREST)
                rgb = f.convert("RGB")
                comp = Image.composite(
                    rgb if sp["blend"] == "normal" else ImageChops.add(rgb, shot),
                    shot,
                    f.getchannel("A"),
                )
                z = 1 if screen_space else 3
                film.append(comp.resize((comp.width * z, comp.height * z), Image.Resampling.NEAREST))
            args.review.mkdir(parents=True, exist_ok=True)
            film[0].save(
                args.review / (k + ".gif"),
                save_all=True,
                append_images=film[1:],
                loop=0,
                duration=round(1000 / fps),
                disposal=1,
            )
            # a strip of four moments: the motion is what is judged
            picks = [film[min(count - 1, round(q * (count - 1)))] for q in (0.08, 0.36, 0.64, 0.92)]
            tw = 150 if not screen_space else 224
            strip = Image.new("RGB", (tw * 4, 140), "#101016")
            for q, im in enumerate(picks):
                th = im.copy()
                th.thumbnail((tw - 4, 124), Image.Resampling.NEAREST)
                strip.paste(th, (q * tw + (tw - th.width) // 2, 0))
            thumbs.append((k, strip))
    if thumbs:
        per = 2
        cellw = max(s.width for _, s in thumbs)
        rows = (len(thumbs) + per - 1) // per
        pages = (rows + 11) // 12
        for pg in range(pages):
            part = thumbs[pg * 12 * per : (pg + 1) * 12 * per]
            atlas = Image.new("RGB", (cellw * per, 142 * ((len(part) + per - 1) // per)), "#101016")
            dr = ImageDraw.Draw(atlas)
            for n, (label, im) in enumerate(part):
                x = n % per * cellw
                y = n // per * 142
                atlas.paste(im, (x, y))
                dr.text((x + 6, y + 128), label, fill="#e4d9b8")
            atlas.save(args.review / f"overview-{pg + 1}.png")


if __name__ == "__main__":
    main()
