"""Measure all native frames with Opus's CIE L* implementation and check exact grid + palette."""
from pathlib import Path
import sys
sys.dont_write_bytecode=True
from paint import out,pal
sys.path.insert(0,str(out.parent/'opus'))
from measure import srgb_to_lab
from PIL import Image
import numpy as np
for p in sorted(out.glob('[0-9][0-9]-*.png')):
 if '@' in p.name:continue
 rgb=np.array(Image.open(p).convert('RGB'));assert rgb.shape==(360,640,3);double=np.array(Image.open(p.with_stem(p.stem+'@2x')).convert('RGB'));assert np.array_equal(double,np.repeat(np.repeat(rgb,2,axis=0),2,axis=1));assert set(map(tuple,np.unique(rgb.reshape(-1,3),axis=0)))<=set(pal)
 for label,a in [('full',rgb)]+([('stage',rgb[16:290])] if p.name.startswith('05') else []):
  l=srgb_to_lab(a.astype(float))[0];h=len(l);print(p.stem,label,*(f'{x:.2f}' for x in (np.median(l),(l<4).mean()*100,(l<10).mean()*100,(a==pal[0]).all(axis=2).mean()*100,l[:h//3].mean()/l[2*h//3:].mean())))
