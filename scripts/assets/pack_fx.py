#!/usr/bin/env python3
"""Paint the Ossuary FX directly at sprite resolution. Pillow only; no external media.
Run from anywhere: python scripts/assets/pack_fx.py [--review PATH]
Review GIFs composite the real sheet on the game shot, with its intended blend mode.
"""

import argparse
import json
import math
import random
from pathlib import Path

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
    "smoke_puff",
    "blight_cloud",
    "blood_burst",
    "aura_blood",
    "aura_blight",
}
GORE = {"blood_burst", "aura_blood", "low_hp"}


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


def burst(k, d, t, rng):
    x = y = 48
    a = TAU * t
    fade = sin(math.pi * t)
    out = 1 - (1 - t) ** 2
    if k.startswith("hit_") or k == "blood_burst":
        blood = k == "blood_burst"
        blunt = k == "hit_blunt"
        pierce = k == "hit_pierce"
        r = RAMPS["blood" if blood else "holy" if blunt else "steel"]
        for i in range(43 if blood else 25):
            ang = rng.uniform(-2.7, -0.4) if blood else rng.uniform(0, TAU)
            speed = rng.uniform(12, 44)
            vx, vy = cos(ang) * speed, sin(ang) * speed
            size = rng.uniform(0.5, 3.2)
            life = rng.uniform(0.50, 1.25)
            if t > life:
                continue
            xx = x + vx * out
            yy = y + vy * out + (20 if blood else 10) * t * t
            s = size * max(0.27, 1 - t / life)
            length = (0.42 if blood else 0.31) * (1 - t) + 0.035
            needle(
                d,
                xx,
                yy,
                -vx * length,
                (-vy + 22 * t) * length,
                s,
                r[1],
                r[2 if blood or t > 0.72 else 3 + i % 2],
            )
            if blood and s > 1:
                d.ellipse((xx - s, yy - s, xx + s, yy + s), fill=r[2 + i % 2])
                d.point((xx, yy - 1), fill=r[4])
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
        r = RAMPS["smoke" if k == "smoke_puff" else "blight"]
        surface = {}
        for i in range(42):
            dx, dy = rng.uniform(-35, 35), rng.uniform(-13, 18)
            size = rng.uniform(3, 12)
            xx = x + dx * out + 4 * sin(a + i)
            yy = y + dy * out - 19 * t
            rad = max(1, size * (0.2 + fade * 0.88))
            # Height envelope of overlapping billows with engraved curls of rim light.
            for py in range(int(yy - rad) - 1, int(yy + rad) + 2):
                for px in range(int(xx - rad) - 1, int(xx + rad) + 2):
                    nx, ny = (px - xx) / rad, (py - yy) / rad
                    zz = (
                        1
                        - nx * nx
                        - ny * ny
                        + 0.12 * sin(px * 0.61 + py * 0.7 + a)
                        + 0.08 * cos(py * 0.95 - px * 0.31)
                    )
                    if zz <= 0:
                        continue
                    z = math.sqrt(zz)
                    height = z * rad
                    if height < surface.get((px, py), -1):
                        continue
                    surface[px, py] = height
                    curl = 0.35 * sin(height * 0.67 + ny * 2.5 + a) + 0.11 * sin(
                        px * 0.6 - py * 0.41
                    )
                    lit = 0.30 * z - 0.35 * nx - 0.72 * ny + curl
                    shade = (
                        0
                        if lit < -0.32
                        else 1
                        if lit < 0.26
                        else 2
                        if lit < 0.73
                        else 3
                        if lit < 1.05
                        else 4
                    )
                    d.point((px, py), fill=r[shade])
        return
    r = RAMPS[k.split("_")[0]]
    if k == "occult_burst":
        for j in range(4):
            pts = []
            for i in range(46):
                u = i / 45
                ang = a + j * TAU / 4 + 2.7 * u
                rad = (6 + 34 * u) * (0.5 + fade * 0.5)
                pts.append((x + rad * cos(ang), y + 0.8 * rad * sin(ang)))
            d.line(pts, fill=r[1 + j % 2], width=3)
            d.line(pts[6:30], fill=r[3 if j % 2 else 4])
        w = 4 + 14 * fade
        h = 7 * fade
        d.polygon(
            [
                (x - w, y),
                (x - 3, y - h),
                (x + 4, y - h),
                (x + w, y),
                (x + 3, y + h),
                (x - 4, y + h),
            ],
            fill=r[3],
        )
        needle(d, x, y, 0, -h, 2, r[0], r[4])
        return
    for i in range(13 if k == "frost_burst" else 16):
        ang = (i * TAU / (13 if k == "frost_burst" else 16)) + rng.uniform(-0.10, 0.10)
        dx, dy = cos(ang), sin(ang)
        speed = rng.uniform(19, 39)
        rad = speed * out if k == "frost_burst" else 7 + 9 * out
        length = (4 + rng.uniform(9, 24) * fade) * (
            1 if k == "frost_burst" or i % 2 == 0 else 0.5
        )
        needle(
            d,
            x + dx * rad,
            y + dy * rad,
            dx * min(length, 46 - rad),
            dy * min(length, 46 - rad),
            (1.1 + 3.5 * fade) if k == "frost_burst" else 1.8,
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
    cx, cy = 48, 58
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
    if k in {"fire", "blight", "blood", "frost"}:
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
                else:
                    x = cx + side * (16 + 15 * sin(i * 2.1 + a))
                    y = 108 - 54 * u + 4 * cos(i + a)
                    d.arc((x - 4, y - 3, x + 4, y + 3), 95, 350, fill=r[2])
                    d.point((x - 2, y - 2), fill=r[4])
                    d.point((x + 3, y - 6), fill=r[3])
        return
    for j in range(2):
        for side in [-1, 1]:
            pts = []
            for i in range(31):
                u = i / 30
                ang = -1.33 + 2.62 * u
                pts.append(
                    (
                        cx + side * ((36 + j * 3) * cos(ang) + 2 * sin(a + u * 8)),
                        cy + 48 * sin(ang) + 4 * j,
                    )
                )
            d.line(pts, fill=r[0 if j else 1], width=1 + j)
            d.line(pts[8:17], fill=r[2])
    for i in range(12):
        ang = i * TAU / 12 + a
        x = cx + 37 * cos(ang)
        y = cy + 47 * sin(ang)
        d.polygon([(x - 4, y), (x, y - 3), (x + 4, y), (x, y + 3)], outline=r[3])
        d.point((x, y), fill=r[4])


def border(k, d, t, rng):
    # Work on a 320x180 etching grid; the shipped frame is 640x360, square 2px clusters.
    w, h = 320, 180
    a = TAU * t
    r = RAMPS[
        {
            "low_hp": "blood",
            "madness": "occult",
            "deaths_door": "steel",
            "darkness": "smoke",
        }[k]
    ]
    for side in range(4):
        n = w if side % 2 == 0 else h

        def xy(u, v, side=side):
            return [(u, v), (w - 1 - v, u), (w - 1 - u, h - 1 - v), (v, h - 1 - u)][
                side
            ]

        def line(points, c, width=1):
            d.line([xy(u, v) for u, v in points], fill=c, width=width)

        ridge = []
        for u in range(n):
            corner = (abs(2 * u / (n - 1) - 1)) ** 4
            v = (1 + corner * 11) * (1 + 0.23 * cos(u * 0.24) + 0.18 * sin(a))
            if k == "low_hp":
                v += max(0, sin(u * 0.27 + side) * cos(u * 0.17)) ** 4 * (
                    8 + 4 * sin(a)
                )
            if k == "darkness":
                v += 4 + 9 * (1 + sin(0.05 * u + a)) + 2 * corner
            ridge.append((u, v))
        d.polygon(
            [xy(0, 0), xy(n - 1, 0)] + [xy(u, v) for u, v in reversed(ridge)],
            fill=r[0] if k != "darkness" else "#06070f",
        )
        if k == "low_hp":
            for j in range(2, n, 5):
                line(ridge[j : j + 2 + j % 4], r[1 + (j % 3 == 0) + (j % 7 == 0)])
        elif k == "madness" or k == "darkness":
            for u in range(4, n, 13 if k == "madness" else 7):
                depth = rng.uniform(6, 19) * (1 + 0.30 * sin(a + u))
                sign = rng.choice([-1, 1])
                base = ridge[u][1] - 2
                pts = [
                    (
                        u + sign * (j * 0.8 + 4 * sin(j * 0.18 + a + u)),
                        base + depth * j / 19,
                    )
                    for j in range(20)
                ]
                line(pts, r[0], 3)
                line(pts[1:16], r[1])
                if k == "madness":
                    line(pts[4:11], r[2])
                    line(
                        [
                            pts[8],
                            (pts[8][0] + sign * 5, pts[8][1] + 1),
                            (pts[8][0] + sign * 8, pts[8][1] + 5),
                        ],
                        r[1],
                    )
        elif k == "deaths_door":
            # Riveted iron mortuary grille; corner finials, pointed archivolts and inset rubies.
            line([(0, 3), (n - 1, 3)], "#4a3e31")
            line([(0, 5), (n - 1, 5)], "#272432")
            for j in [0, n - 1]:
                s = 1 if j == 0 else -1
                for i in range(3):
                    u = j + s * (4 + 10 * i)
                    height = 21 - i * 5 + 2.5 * sin(a - i * 0.7)
                    line(
                        [
                            (u, 3),
                            (u + s * 4, height - 6),
                            (u + s * 9, height),
                            (u + s * 13, 7),
                        ],
                        "#6b5c47",
                    )
                    line(
                        [
                            (u + s * 3, 3),
                            (u + s * 6, height - 8),
                            (u + s * 10, height - 1),
                        ],
                        "#2e2620",
                        2,
                    )
                p = xy(j + s * 10, 9)
                needle(
                    d, *p, 0, -3, 2, "#5c0c14", "#d4182e" if sin(a) > 0.2 else "#9e0f24"
                )
            for j in range(41, n - 38, 17):
                d.point(xy(j, 4), fill="#ae9e7c")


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
            "emissive": k not in NORMAL,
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
                "method": "procedural pixel animation",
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
