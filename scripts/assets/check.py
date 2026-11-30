#!/usr/bin/env python3
"""Check the shipped v2 pack: every PNG has binary alpha and only palette-v2 colours; JSON files parse; files named
in JSON exist; actor ranks have sane heights; textures are 64 wide and (with --tile) report edge seams.

usage: python3 scripts/assets/check.py [assets/v2] [--tile]
"""
import glob, json, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
PAL = {tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) for h in open(os.path.join(HERE, 'palette-v2.hex')).read().split()}
DIST = {'1': 1.5, '2': 2.5, '3': 3.5, '4': 4.5}
FOCAL = 343


def check_png(p, errs):
    a = np.array(Image.open(p).convert('RGBA'))
    al = a[..., 3]
    if not np.isin(al, [0, 255]).all():
        errs.append(f'{p}: alpha not binary')
    cols = {tuple(c) for c in a[al == 255][:, :3].reshape(-1, 3)}
    bad = cols - PAL
    if bad:
        errs.append(f'{p}: {len(bad)} off-palette colours, e.g. {sorted(bad)[:3]}')
    return a


def seam(a):
    rgb = a[..., :3].astype(int)
    h = np.abs(rgb[:, 0] - rgb[:, -1]).mean()
    v = np.abs(rgb[0] - rgb[-1]).mean()
    inner = np.abs(np.diff(rgb, axis=1)).mean()
    return h, v, inner


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    root = args[0] if args else 'assets/v2'
    tile = '--tile' in sys.argv
    errs = []
    texture_frames = {}
    for j in sorted(glob.glob(f'{root}/**/*.json', recursive=True)):
        try:
            d = json.load(open(j))
        except Exception as e:
            errs.append(f'{j}: {e}'); continue
        base = os.path.dirname(j)
        def walk(o):
            if isinstance(o, dict):
                for k, v in o.items():
                    if k in ('file', 'emit') and isinstance(v, str) and not os.path.exists(os.path.join(base, v)) \
                            and not os.path.exists(os.path.join(root, v)):
                        errs.append(f'{j}: missing {v}')
                    walk(v)
            elif isinstance(o, list):
                for v in o: walk(v)
        walk(d)
        if os.path.basename(j) == 'env.json':
            for id, spec in d.get('textures', {}).items():
                frames = spec.get('frames', 1)
                if type(frames) is not int or not 1 <= frames <= 64:
                    errs.append(f'{j}: texture {id} has invalid frame count {frames!r}')
                    continue
                file = spec.get('file')
                if not isinstance(file, str):
                    continue
                for name in (file, spec.get('emit') or os.path.splitext(file)[0] + '.emit.png'):
                    path = os.path.normpath(os.path.join(base, name))
                    if texture_frames.setdefault(path, frames) != frames:
                        errs.append(f'{j}: conflicting frame counts for {path}')
        if os.path.basename(j) == 'actor.json':
            for r, spec in d.get('ranks', {}).items():
                # a rank may be authored for its own distance (`dist`: a size-2 boss stands at 2.0 at rank 1)
                want = d.get('heightUnits', 0.85) * FOCAL / spec.get('dist', DIST[r])
                if spec['anchorY'] > spec['cellH'] or spec['anchorX'] > spec['cellW']:
                    errs.append(f'{j}: rank {r} anchor outside the cell')
                if spec['cellH'] < want * 0.8:
                    errs.append(f'{j}: rank {r} cell {spec["cellH"]} px shorter than the figure (~{want:.0f} px)')
    for p in sorted(glob.glob(f'{root}/**/*.png', recursive=True)):
        a = check_png(p, errs)
        path = os.path.normpath(p)
        if '/tex/' not in p and path not in texture_frames:
            continue
        frames = texture_frames.get(path, 1)
        if a.shape[1] != frames * 64:
            errs.append(f'{p}: texture width {a.shape[1]} != {frames} × 64')
        elif tile:
            for i in range(frames):
                h, v, inner = seam(a[:, i * 64:(i + 1) * 64])
                frame = f' frame {i + 1}/{frames}' if frames > 1 else ''
                print(f'{p}{frame}: seam h {h:.1f} v {v:.1f} (inner step {inner:.1f})')
    for e in errs:
        print('ERR', e)
    print('ok' if not errs else f'{len(errs)} problems')
    sys.exit(1 if errs else 0)


if __name__ == '__main__':
    main()
