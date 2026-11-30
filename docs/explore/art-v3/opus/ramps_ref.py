import sys, json, numpy as np
from PIL import Image
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from measure import srgb_to_lab
for j in json.loads(sys.argv[1]):
    im = Image.open(j['path']).convert('RGB')
    if j.get('crop'):
        W,H = im.size; x0,y0,x1,y1 = j['crop']; im = im.crop((int(x0*W),int(y0*H),int(x1*W),int(y1*H)))
    im.thumbnail((400,400))
    q = im.quantize(colors=12, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = np.array(q.getpalette()[:36]).reshape(12,3)
    cnt = np.bincount(np.asarray(q).ravel(), minlength=12)
    L,a,b = srgb_to_lab(pal.astype(float))
    C = np.hypot(a,b); h = (np.degrees(np.arctan2(b,a))+360)%360
    order = np.argsort(L)
    s = '  '.join(f"L{L[i]:.0f}/C{C[i]:.0f}/h{h[i]:.0f}({100*cnt[i]/cnt.sum():.0f}%)" for i in order if cnt[i]>0)
    print(j['label'], '::', s)
