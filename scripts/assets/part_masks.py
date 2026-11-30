#!/usr/bin/env python3
"""Body-part masks for a v2 actor (docs/ASSETS_V2.md §2.1 "Limb loss"): for every rank sheet `rN.png` write
`rN.parts.png` — same size, every opaque pixel says which body part the sheet's pixel under it belongs to, by the
colours of `V2_PART_COLORS` (src/render/v2/types.ts). The runtime cuts a severed part out of every cel with it,
paints the stump along the cut and throws the part as a gib of the figure's own pixels.

    python scripts/assets/part_masks.py assets/v2/actors/skeleton_soldier [--review out.png]

The masks are made by a SILHOUETTE HEURISTIC on each cell, tuned by a few numbers per actor (`parts` in the actor's
manifest `scripts/assets/manifests/actors/<id>.json`, all as fractions of the standing figure's height):

    neck     [lo, hi]     the neck is the narrowest row of the trunk in this height band        default [0.76, 0.84]
    headHalf w, headTall h  the box a head fits in (half width, height above the neck)         default 0.085, 0.2
    hip      h            arms end here                                                         default 0.44
    legTop   h            legs are cut below this height (above it the trunk's skirts hang)    default 0.33
    legHalf  w            half width of the column the legs stand in                           default 0.2
    trunk    [[h, l, r]]  half width of the trunk left / right of its axis at heights h        default a man's
    clips    [names]      the clips to mark (upright ones: a body lying on the floor has no    default idle, hit, attack
                          parts the heuristic can find, and stays unmarked = uncut)
    skip     {clip: [frames]}  frames to leave unmarked

Per cell: the trunk's axis is tracked upward from the feet (the run of opaque pixels nearest the axis below); the
HEAD is what is connected to the trunk above its neck; the LEGS are the leg column below `legTop`, split at the
axis; everything else outside the trunk's profile is flooded from the two flanks and becomes the ARM of its side —
with whatever that arm holds (a sword, a shield). LEFT AND RIGHT ARE THE CREATURE'S OWN: its left arm is on the
viewer's right. A cell whose figure is lower than `minHeight` (0.72) of the standing height is left unmarked.

It is a heuristic: LOOK at the review sheet (`--review`), tune the numbers, and repaint by hand what it gets wrong
(the mask is a plain PNG; only the colours matter). What it cannot do: an item held ACROSS the trunk stays with
the trunk (the part of a shield in front of the hip), and a limb that crosses the body is cut where the profile
says the trunk ends.
"""
import argparse
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
COLORS = {
    "head": "#ff3a44",
    "armL": "#5d8fc0",
    "armR": "#9cc4e4",
    "legL": "#52652c",
    "legR": "#9da347",
}
DEFAULTS = {
    "neck": [0.76, 0.84],
    "hip": 0.44,
    "legTop": 0.33,
    "legHalf": 0.2,
    "trunk": [[0.92, 0.08, 0.08], [0.84, 0.1, 0.1], [0.72, 0.135, 0.135], [0.58, 0.115, 0.115], [0.44, 0.11, 0.11]],
    "clips": ["idle", "hit", "attack"],
    "skip": {},
    "minHeight": 0.72,
}
HEAD, ARM_L, ARM_R, LEG_L, LEG_R = 1, 2, 3, 4, 5
CODE_COLOR = {HEAD: "head", ARM_L: "armL", ARM_R: "armR", LEG_L: "legL", LEG_R: "legR"}


def rgb(h):
    return tuple(int(h[i : i + 2], 16) for i in (1, 3, 5))


def profile(cfg, h):
    """Half widths of the trunk (viewer's left, viewer's right) at height fraction h."""
    pts = sorted(cfg["trunk"], key=lambda p: -p[0])
    if h >= pts[0][0]:
        return pts[0][1], pts[0][2]
    for a, b in zip(pts, pts[1:]):
        if b[0] <= h <= a[0]:
            t = (a[0] - h) / max(1e-6, a[0] - b[0])
            return a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t
    return pts[-1][1], pts[-1][2]


def mark_cell(alpha, ax, ay, H, cfg):
    """alpha: bool (h, w) of one cell; (ax, ay): the anchor between the feet; H: standing height in px. Returns codes."""
    h, w = alpha.shape
    codes = np.zeros((h, w), np.uint8)
    ys = np.nonzero(alpha.any(axis=1))[0]
    if len(ys) == 0 or (ay - ys[0]) < cfg["minHeight"] * H:
        return codes
    top = ys[0]
    # this cell's own height: a crouch scales the bands with it; a raised weapon does not stretch them
    Hc = min(H, ay - top)
    frac = lambda y: (ay - y) / Hc

    # where the body's midline is: between the feet (the anchor is the middle of the CELL's figure, and a shield or
    # a sword held out to one side pulls that off the body), then tracked up from the hips — the run of opaque
    # pixels nearest the axis of the row below
    mids = []
    for y in range(int(ay - 0.16 * Hc), int(ay - 0.02 * Hc)):
        if 0 <= y < h:
            xs = np.nonzero(alpha[y])[0]
            xs = xs[np.abs(xs - ax) < 0.3 * Hc]
            if len(xs) > 1:
                mids.append((xs[0] + xs[-1]) / 2)
    start = float(np.median(mids)) if mids else float(ax)
    axis = np.full(h, start)
    half = np.zeros(h)
    prev = start
    crown = max(top, int(ay - 1.02 * Hc))
    for y in range(min(h - 1, int(ay - cfg["hip"] * Hc)), crown - 1, -1):
        xs = np.nonzero(alpha[y])[0]
        if len(xs) == 0:
            axis[y] = prev
            continue
        runs = np.split(xs, np.nonzero(np.diff(xs) > 1)[0] + 1)
        run = min(runs, key=lambda r: 0 if r[0] <= prev <= r[-1] else min(abs(r[0] - prev), abs(r[-1] - prev)))
        l, r = profile(cfg, frac(y))
        # the run may be the trunk with both arms fused to it: the axis moves only as far as the profile allows
        c = (max(run[0], prev - l * Hc) + min(run[-1], prev + r * Hc)) / 2
        prev = prev + max(-1.5, min(1.5, c - prev))
        axis[y] = prev
        half[y] = min(run[-1], prev + r * Hc) - max(run[0], prev - l * Hc)
    for y in range(int(ay - cfg["hip"] * Hc) + 1, h):
        axis[y] = axis[min(h - 1, int(ay - cfg["hip"] * Hc))]

    # the neck: the narrowest trunk row in its band; the head is what is connected to the trunk above it
    lo, hi = cfg["neck"]
    band = [y for y in range(int(ay - hi * Hc), int(ay - lo * Hc) + 1) if crown <= y < h and half[y] > 0]
    trunk = np.zeros((h, w), bool)
    if band:
        neck = min(band, key=lambda y: (half[y], -y))
        seed = [(neck - 1, int(round(axis[neck])))]
        seen = np.zeros((h, w), bool)
        q = deque(p for p in seed if 0 <= p[0] < h and 0 <= p[1] < w and alpha[p])
        # the neck row's middle may be a gap between jaw and collar: look a few pixels around
        if not q:
            for dx in sorted(range(-10, 11), key=abs):
                p = (neck - 1, int(round(axis[neck])) + dx)
                if 0 <= p[1] < w and alpha[p]:
                    q.append(p)
                    break
        # a head is a head's size: what touches it from outside that box (a raised blade) is not head
        reach = cfg.get("headHalf", 0.085) * H
        roof = neck - cfg.get("headTall", 0.2) * H
        while q:
            y, x = q.popleft()
            if seen[y, x] or y >= neck or y < roof or not alpha[y, x] or abs(x - axis[neck]) > reach:
                continue
            seen[y, x] = True
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy, xx = y + dy, x + dx
                if 0 <= yy < h and 0 <= xx < w and not seen[yy, xx]:
                    q.append((yy, xx))
        codes[seen] = HEAD
    else:
        neck = int(ay - lo * Hc)

    # the trunk between neck and hip, by its profile; the legs below `legTop`, split at the axis
    for y in range(top, h):
        f = frac(y)
        if cfg["hip"] <= f and y >= neck:
            l, r = profile(cfg, f)
            x0, x1 = int(round(axis[y] - l * Hc)), int(round(axis[y] + r * Hc))
            trunk[y, max(0, x0) : min(w, x1 + 1)] = True
        elif cfg["legTop"] <= f < cfg["hip"]:
            # the skirts of the trunk: as wide as the hips
            l, r = profile(cfg, cfg["hip"])
            x0, x1 = int(round(axis[y] - l * Hc)), int(round(axis[y] + r * Hc))
            trunk[y, max(0, x0) : min(w, x1 + 1)] = True
        elif f < cfg["legTop"]:
            # near the floor everything is a leg (boots stand wider than the knees); above, only the leg column
            lh = (cfg["legHalf"] if f > cfg.get("feet", 0.24) else 1.0) * Hc
            a = int(round(axis[y]))
            x0, x1 = max(0, int(round(a - lh))), min(w, int(round(a + lh)) + 1)
            row = alpha[y]
            seg = np.zeros(w, bool)
            seg[x0:x1] = True
            left = seg & row & (np.arange(w) < a) & (codes[y] == 0)
            right = seg & row & (np.arange(w) >= a) & (codes[y] == 0)
            codes[y][left] = LEG_R  # the viewer's left is the creature's right
            codes[y][right] = LEG_L
    trunk &= alpha & (codes == 0)

    # everything else belongs to the arm of the flank it hangs from: flooded outward from both sides of the trunk
    free = alpha & ~trunk & (codes == 0)
    q = deque()
    dist = np.full((h, w), -1, np.int32)
    side = np.zeros((h, w), np.uint8)
    for y in range(top, h):
        if not (cfg["hip"] <= frac(y) and y >= neck - int(0.04 * Hc)):
            continue
        xs = np.nonzero(free[y])[0]
        for x in xs:
            s = ARM_R if x < axis[y] else ARM_L
            # a seed: free pixels right beside the trunk's profile (or the neck)
            if (x + 1 < w and trunk[y, x + 1]) or (x > 0 and trunk[y, x - 1]) or abs(x - axis[y]) < 0.22 * Hc:
                if dist[y, x] < 0:
                    dist[y, x] = 0
                    side[y, x] = s
                    q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and free[yy, xx] and dist[yy, xx] < 0:
                dist[yy, xx] = dist[y, x] + 1
                side[yy, xx] = side[y, x]
                q.append((yy, xx))
    codes[free & (side > 0)] = side[free & (side > 0)]
    # what the flood did not reach (a thing lying apart from the body) goes by its side of the axis
    rest = free & (side == 0)
    for y, x in zip(*np.nonzero(rest)):
        codes[y, x] = ARM_R if x < axis[y] else ARM_L
    return codes


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("actor", type=Path, help="assets/v2/actors/<id>")
    ap.add_argument("--review", type=Path, help="write a sheet of rank 1 with the masks laid over the figure")
    args = ap.parse_args()
    meta = json.loads((args.actor / "actor.json").read_text())
    manifest = ROOT / "scripts/assets/manifests/actors" / f"{meta['id']}.json"
    cfg = dict(DEFAULTS)
    if manifest.exists():
        cfg.update(json.loads(manifest.read_text()).get("parts", {}))
    for rank, r in meta["ranks"].items():
        sheet = Image.open(args.actor / r["file"]).convert("RGBA")
        a = np.array(sheet)[..., 3] > 0
        cw, ch, ax, ay = r["cellW"], r["cellH"], r["anchorX"], r["anchorY"]
        # the standing height: the first idle cell
        idle = meta["clips"]["idle"]
        first = a[idle["row"] * ch : (idle["row"] + 1) * ch, 0:cw]
        H = ay - np.nonzero(first.any(axis=1))[0][0]
        out = np.zeros((*a.shape, 4), np.uint8)
        marked = 0
        for name in cfg["clips"]:
            clip = meta["clips"].get(name)
            if not clip:
                continue
            for f in range(clip["frames"]):
                if f in cfg["skip"].get(name, []):
                    continue
                y0, x0 = clip["row"] * ch, f * cw
                codes = mark_cell(a[y0 : y0 + ch, x0 : x0 + cw], ax, ay, H, cfg)
                for code, part in CODE_COLOR.items():
                    m = codes == code
                    out[y0 : y0 + ch, x0 : x0 + cw][m] = (*rgb(COLORS[part]), 255)
                marked += int((codes > 0).any())
        dest = args.actor / r["file"].replace(".png", ".parts.png")
        Image.fromarray(out, "RGBA").save(dest, optimize=True)
        print(f"rank {rank}: {marked} cells marked -> {dest}")
        if args.review and rank == "1":
            base = np.array(sheet).astype(np.float32)
            over = base.copy()
            m = out[..., 3] > 0
            over[m, :3] = base[m, :3] * 0.35 + out[m, :3] * 0.65
            rows = sorted({meta["clips"][n]["row"] for n in cfg["clips"] if n in meta["clips"]})
            strip = np.concatenate([over[rr * ch : (rr + 1) * ch] for rr in rows])
            im = Image.new("RGB", (strip.shape[1], strip.shape[0]), "#101016")
            im.paste(Image.fromarray(strip.astype(np.uint8), "RGBA"), (0, 0), Image.fromarray(strip.astype(np.uint8), "RGBA"))
            if max(im.size) > 1990:
                k = 1990 / max(im.size)
                im = im.resize((int(im.width * k), int(im.height * k)), Image.Resampling.NEAREST)
            args.review.parent.mkdir(parents=True, exist_ok=True)
            im.save(args.review)


if __name__ == "__main__":
    sys.exit(main())
