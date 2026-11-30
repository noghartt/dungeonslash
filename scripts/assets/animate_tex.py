#!/usr/bin/env python3
"""Animated textures from a still (docs/ASSETS_V2.md §2.2): make the frames of a tile's own flame flicker, in code.

    python scripts/assets/animate_tex.py flame assets/v2/env/ossuary skull_niche [--frames 4] [--fps 6]

`flame`: the tile's emissive pixels (`tex/<id>.emit.png`) are a flame. Each frame leans it, shortens it or lets it
stand, row by row from its foot (the pixels it uncovers take the colour of the stone beside them); the tile and
its mask become sheets of `frames` tiles in a row and `env.json` gets `"frames"` / `"fps"`. Frame 0 is the still
as it was, so everything that reads the tile without time (the niche's light, a snuffed niche) is unchanged.
Deterministic; palette colours only (it moves pixels, it mixes none). Run it again on a sheet: it starts from
frame 0.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

T = 64
# per frame: (lean of the tip in px, rows taken off the top)
FLICKER = [(0, 0), (1, 0), (0, 1), (-1, 0), (1, 1), (0, 0), (-1, 1), (0, 1)]


def flame(env: Path, tex: str, frames: int, fps: int) -> None:
    meta = json.loads((env / "env.json").read_text())
    entry = meta["textures"][tex]
    still = np.array(Image.open(env / entry["file"]).convert("RGBA"))[:, :T]
    emit_path = env / entry.get("emit", entry["file"].replace(".png", ".emit.png"))
    emit = np.array(Image.open(emit_path).convert("RGBA"))[:, :T]
    mask = emit[..., 3] > 0
    ys, xs = np.nonzero(mask)
    if len(ys) == 0:
        raise SystemExit(f"{tex}: no emissive pixels to animate")
    top, foot = ys.min(), ys.max()
    height = max(1, foot - top)
    sheet = np.zeros((still.shape[0], T * frames, 4), np.uint8)
    esheet = np.zeros_like(sheet)
    for k in range(frames):
        lean, cut = FLICKER[k % len(FLICKER)]
        out = still.copy()
        em = np.zeros_like(emit)
        # the stone behind the flame: each row takes the colour just outside the flame on its left
        for y in range(top, foot + 1):
            row = np.nonzero(mask[y])[0]
            if len(row) == 0:
                continue
            fill = still[y, max(0, row.min() - 1)]
            out[y, row] = fill
        for y in range(top, foot + 1):
            row = np.nonzero(mask[y])[0]
            if len(row) == 0 or y < top + cut:
                continue
            # the foot stays on the wick, the tip leans
            up = (foot - y) / height
            dx = int(round(lean * up * up))
            # (a shortened flame has lost its top rows: the stone behind shows there)
            for x in row:
                xx = x + dx
                if 0 <= xx < T:
                    out[y, xx] = still[y, x]
                    em[y, xx] = emit[y, x]
        sheet[:, k * T : (k + 1) * T] = out
        esheet[:, k * T : (k + 1) * T] = em
    Image.fromarray(sheet, "RGBA").save(env / entry["file"], optimize=True)
    Image.fromarray(esheet, "RGBA").save(emit_path, optimize=True)
    entry["frames"] = frames
    entry["fps"] = fps
    (env / "env.json").write_text(json.dumps(meta, indent=2) + "\n")
    print(f"{tex}: {frames} frames at {fps} fps -> {env / entry['file']}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("kind", choices=["flame"])
    ap.add_argument("env", type=Path, help="assets/v2/env/<dungeon>")
    ap.add_argument("texture")
    ap.add_argument("--frames", type=int, default=4)
    ap.add_argument("--fps", type=int, default=6)
    args = ap.parse_args()
    flame(args.env, args.texture, args.frames, args.fps)


if __name__ == "__main__":
    main()
