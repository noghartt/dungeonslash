"""python measure.py paths/to/*.png (NumPy, Pillow); run at repo root. No images written.
Spatial period = strongest joint x/y periodic component of edge energy profiles.
A detection is not proof of an underlying art grid: JPEG also creates periodic edges.
"""
import sys, re
from pathlib import Path
import numpy as np
from PIL import Image

ramps = re.findall(r"^  (\w+): \[([^\]]+)\]", Path('src/render/pixel/palette.ts').read_text(), re.M)
names, steps, pal = [], [], []
for name, group in ramps:
    for step, hx in enumerate(re.findall(r"#([0-9a-f]{6})", group)):
        names.append(name); steps.append(step); pal.append(list(bytes.fromhex(hx)))

def profile(a, axis):
    e = abs(np.diff(a.astype(np.int16), axis=axis)).mean(axis=2).mean(axis=1-axis)
    # Window suppresses false peaks from silhouettes and frame boundaries.
    w = np.hanning(len(e)); f = np.fft.rfft((e-np.average(e,weights=w))*w, 32768)
    return np.abs(f) / max(np.dot(e,w),1e-9)

def analyze(file):
    a = np.asarray(Image.open(file).convert('RGB')); h,w,_ = a.shape
    freq = np.fft.rfftfreq(32768)
    score = np.minimum(profile(a,0),profile(a,1)); score[(freq<1/16)|(freq>0.5)] = 0
    i = score.argmax(); p = 1/freq[i] if score[i]>=.16 else 1
    # For a reference without a detected global grid, test a LOCAL working pitch
    # chosen by visual inspection of native-size/3x crops. A sensitivity test,
    # NOT a claim that the whole file was downsampled from such a grid.
    working = [2,1,3,4,1,3,2,4,3,1,2,1,5,4]
    ref = re.fullmatch(r'ref-(\d+)-orig', Path(file).stem)
    if ref and p == 1: p = working[int(ref[1])-1]
    snap = a[np.minimum(h-1, ((np.arange(round(h/p))+.5)*p).astype(int))][:,np.minimum(w-1, ((np.arange(round(w/p))+.5)*p).astype(int))]
    def colors(b):
        k = b.astype(np.int32); return np.unique((k[:,:,0]<<16)+(k[:,:,1]<<8)+k[:,:,2],return_counts=True)
    keys, counts = colors(a); rgb = np.column_stack([(keys>>n)&255 for n in (16,8,0)]); y = rgb @ [.2126,.7152,.0722]; s = np.ptp(rgb,axis=1)/np.maximum(1,rgb.max(axis=1))
    def hist(x,bins): return '/'.join(str(round(v*100/(h*w))) for v in np.histogram(x,bins,weights=counts)[0])
    # exact nearest in display RGB, weighted by pixel count, not the game's approximate LUT
    idx = np.concatenate([((b[:,None,:]-pal)**2).sum(axis=2).argmin(axis=1) for b in np.array_split(rgb,max(1,len(rgb)//2048))]); pc = np.bincount(idx,weights=counts,minlength=len(pal)); r = {n:pc[np.array(names)==n].sum()/(h*w) for n in dict.fromkeys(names)}
    print('|',' | '.join(map(str,[Path(file).stem,f'{w}×{h}',f'{p:.2f} ({score[i]:.2f})',f'{len(keys)}→{len(colors(snap)[0])}',hist(y,[0,24,48,96,160,256]),round(pc[np.array(steps)<3].sum()*100/(h*w)),hist(s,[0,.25,.6,1.01]),' '.join(f'{n}:{r[n]:.0%}' for n in sorted(r,key=r.get,reverse=True)[:2])])), '|',flush=True)
for f in sys.argv[1:]: analyze(f)
