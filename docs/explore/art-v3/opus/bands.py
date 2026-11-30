import sys, json, numpy as np
from PIL import Image
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from measure import srgb_to_lab
for j in json.loads(sys.argv[1]):
    im = Image.open(j['path']).convert('RGB')
    if j.get('down'): im = im.resize((im.width//j['down'], im.height//j['down']), Image.NEAREST)
    if j.get('crop'):
        W,H = im.size; x0,y0,x1,y1 = j['crop']; im = im.crop((int(x0*W),int(y0*H),int(x1*W),int(y1*H)))
    L,_,_ = srgb_to_lab(np.asarray(im).astype(float))
    H,W = L.shape
    b = np.digitize(L,[10,20,35,55]); sh = [round(float((b==i).mean())*100) for i in range(5)]
    e = int(W*0.12)
    edges = np.concatenate([L[:, :e].ravel(), L[:, W-e:].ravel()]).mean()
    centre = L[int(H*0.2):int(H*0.8), W//3:2*W//3].mean()
    top = L[:H//3].mean(); bottom = L[2*H//3:].mean()
    print(f"{j['label']:<34} bands%(<10,10-20,20-35,35-55,>55)={sh}  edge/centre={edges/centre:.2f}  top/bottom={top/bottom:.2f}")
