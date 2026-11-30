"""Turn an image-to-video clip of a sprite on a green screen into true pixel-art frames on the master palette.

Two-stage reduction (decide the colour on the palette, then take the per-cell mode) with ONE fixed grid for every
frame, so the sprite does not change resolution or palette between frames.

usage: video2sprite.py frames_dir out_dir --cell 4.2 [--fps 10] [--scale 4]
"""
import argparse, glob, os, numpy as np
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

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('frames'); ap.add_argument('out')
    ap.add_argument('--cell', type=float, required=True)
    ap.add_argument('--palette', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'master92.hex'))
    ap.add_argument('--scale', type=int, default=4)
    ap.add_argument('--bg', default='13111a')
    ap.add_argument('--nokey', action='store_true')
    ap.add_argument('--fps', type=int, default=10)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    pal = np.array([[int(h[i:i+2], 16) for i in (0, 2, 4)] for h in open(a.palette).read().split()], float)
    lab_pal = srgb_to_oklab(pal)
    files = sorted(glob.glob(os.path.join(a.frames, '*.png')))
    bg = np.array([int(a.bg[i:i+2], 16) for i in (0, 2, 4)], np.uint8)
    previews = []
    for k, f in enumerate(files):
        rgb = np.array(Image.open(f).convert('RGB')).astype(int)
        H, W, _ = rgb.shape
        r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
        key = np.zeros_like(r, bool) if a.nokey else (g > r + 40) & (g > b + 40)  # green screen (with spill)
        lab = srgb_to_oklab(rgb.astype(float))
        idx = ((lab[..., None, :] - lab_pal[None, None]) ** 2).sum(-1).argmin(-1)
        idx = np.where(key, -1, idx)                 # -1 = transparent
        w, h = int(round(W / a.cell)), int(round(H / a.cell))
        cy = (np.arange(H) * h // H)[:, None]; cx = (np.arange(W) * w // W)[None, :]
        cell = (cy * w + cx).ravel()
        counts = np.zeros((h * w, len(pal) + 1), np.int32)
        np.add.at(counts, (cell, (idx + 1).ravel()), 1)
        out = (counts.argmax(1) - 1).reshape(h, w)
        img = np.zeros((h, w, 4), np.uint8)
        opaque = out >= 0
        img[opaque, :3] = pal[out[opaque]].astype(np.uint8); img[opaque, 3] = 255
        Image.fromarray(img).save(os.path.join(a.out, f'frame{k:03d}.png'))
        prev = np.where(opaque[..., None], img[..., :3], bg)
        previews.append(Image.fromarray(prev.astype(np.uint8)).resize((w * a.scale, h * a.scale), Image.NEAREST))
    if previews:
        previews[0].save(os.path.join(a.out, 'preview.gif'), save_all=True, append_images=previews[1:], duration=int(1000 / a.fps), loop=0)
        n = len(previews); cols = min(n, 8); rows = (n + cols - 1) // cols
        pw, ph = previews[0].size
        sheet = Image.new('RGB', (cols * pw, rows * ph), tuple(int(v) for v in bg))
        for i, p in enumerate(previews):
            sheet.paste(p, ((i % cols) * pw, (i // cols) * ph))
        sheet.save(os.path.join(a.out, 'sheet.png'))
        print(f'{n} frames -> {w}x{h} px each, preview.gif + sheet.png in {a.out}')

if __name__ == '__main__':
    main()
