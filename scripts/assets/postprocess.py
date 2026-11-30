"""Post-process a generated 'pixel style' image into true pixel art on DungeonSlash's master palette.

1. (optional) chroma-key -> binary alpha
2. proper-pixel-art (ppa) recovers the grid and downsamples to true 1x resolution (dominant colour per cell)
3. map every opaque pixel to the nearest master-palette colour in Oklab (no dither)
4. write 1x and a nearest-neighbour preview (x scale)
"""
import os, sys, subprocess, numpy as np
from PIL import Image

def srgb_to_oklab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    l = 0.4122214708*c[...,0] + 0.5363325363*c[...,1] + 0.0514459929*c[...,2]
    m = 0.2119034982*c[...,0] + 0.6806995451*c[...,1] + 0.1073969566*c[...,2]
    s = 0.0883024619*c[...,0] + 0.2817188376*c[...,1] + 0.6299787005*c[...,2]
    l, m, s = np.cbrt(l), np.cbrt(m), np.cbrt(s)
    return np.stack([0.2104542553*l + 0.7936177850*m - 0.0040720468*s,
                     1.9779984951*l - 2.4285922050*m + 0.4505937099*s,
                     0.0259040371*l + 0.7827717662*m - 0.8086757660*s], -1)

def main(src, out1x, preview, palette_hex, pixel_width=None, chroma=False, preview_scale=4):
    im = Image.open(src).convert('RGBA')
    a = np.array(im)
    if chroma:
        rgb = a[...,:3].astype(int)
        key = (rgb[...,1] > 150) & (rgb[...,0] < 120) & (rgb[...,2] < 120)
        a[...,3] = np.where(key, 0, 255)
        Image.fromarray(a).save('/tmp/_ds_keyed.png'); src = '/tmp/_ds_keyed.png'
    cmd = ['ppa', src, '-o', '/tmp/_ds_ppa.png', '--color-method', 'dominant']
    if pixel_width: cmd += ['-w', str(pixel_width)]
    if chroma: cmd += ['-t']
    subprocess.run(cmd, check=True)
    p = np.array(Image.open('/tmp/_ds_ppa.png').convert('RGBA'))
    pal = np.array([[int(h[i:i+2],16) for i in (0,2,4)] for h in open(palette_hex).read().split()], float)
    lab_pal = srgb_to_oklab(pal)
    lab = srgb_to_oklab(p[...,:3].astype(float))
    d = ((lab[...,None,:] - lab_pal[None,None,:,:])**2).sum(-1)
    idx = d.argmin(-1)
    p[...,:3] = pal[idx].astype(np.uint8)
    p[...,3] = np.where(p[...,3] >= 128, 255, 0)
    out = Image.fromarray(p)
    out.save(out1x)
    out.resize((out.width*preview_scale, out.height*preview_scale), Image.NEAREST).save(preview)
    used = len(np.unique(idx[p[...,3] > 0]))
    print(f'{src} -> {out.width}x{out.height}, {used} palette colours')

if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('out1x'); ap.add_argument('preview')
    ap.add_argument('--palette', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'master92.hex'))
    ap.add_argument('-w', type=int); ap.add_argument('--chroma', action='store_true'); ap.add_argument('--scale', type=int, default=4)
    a = ap.parse_args()
    main(a.src, a.out1x, a.preview, a.palette, a.w, a.chroma, a.scale)
