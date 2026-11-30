import re, sys, json
import numpy as np
from PIL import Image
src = open(sys.argv[1]).read()
block = src[src.index('export const RAMPS'):src.index('} as const;')]
ramps = {}
for m in re.finditer(r"(\w+): \[([^\]]*)\]", block, re.S):
    ramps[m.group(1)] = re.findall(r"#([0-9a-fA-F]{6})", m.group(2))
def lab_L(h):
    c = np.array([int(h[i:i+2],16) for i in (0,2,4)])/255.0
    c = np.where(c <= 0.04045, c/12.92, ((c+0.055)/1.055)**2.4)
    Y = 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
    f = np.cbrt(Y) if Y > 216/24389 else (24389/27*Y+16)/116
    return 116*f-16
print('L* per step:')
for n, hs in ramps.items(): print(' ', n.ljust(6), ' '.join(f'{lab_L(h):4.0f}' for h in hs))
lut = {}
for n, hs in ramps.items():
    for i, h in enumerate(hs): lut[int(h,16)] = (n, i)
for path in sys.argv[2:]:
    im = Image.open(path).convert('RGB')
    im = im.resize((im.width//2, im.height//2), Image.NEAREST)
    W,H = im.size
    a = np.asarray(im)[int(0.045*H):int(0.806*H)].reshape(-1,3).astype(np.int64)
    key = (a[:,0]<<16)|(a[:,1]<<8)|a[:,2]
    u, c = np.unique(key, return_counts=True)
    use = {}
    steps = {}
    off = 0
    for k, n in zip(u, c):
        r = lut.get(int(k))
        if r is None: off += n; continue
        use[r[0]] = use.get(r[0],0)+n
        steps[r] = steps.get(r,0)+n
    tot = c.sum()
    top = sorted(steps.items(), key=lambda x:-x[1])[:8]
    print(path.split('/')[-1], 'ramps:', {k: round(v/tot,3) for k,v in sorted(use.items(), key=lambda x:-x[1]) if v/tot>0.005}, 'off-palette', round(off/tot,3))
    print('   top steps:', [(f'{r[0]}[{r[1]}]', round(n/tot,3)) for r,n in top])
