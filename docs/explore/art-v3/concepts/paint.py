"""Original native-resolution indexed paintings. Run render.py (Pillow + NumPy)."""
from pathlib import Path
import math,random,re
import numpy as np
from PIL import Image,ImageDraw
from math import sin,cos,pi
out=Path(__file__).resolve().parent
text=(out.parents[3]/'src/render/pixel/palette.ts').read_text().split('} as const')[0]
pal=[];ramps={}
for name,vals in re.findall(r'(\w+):\s*\[([^\]]+)\]',text):
 colors=re.findall('#([0-9a-f]{6})',vals);ramps[name]=list(range(len(pal),len(pal)+len(colors)));pal.extend(tuple(bytes.fromhex(c)) for c in colors)
s,b,r,w,f,g,v,t,m,n=[ramps[k] for k in ('stone','bone','blood','rust','flesh','gold','violet','teal','steel','night')]
ri=random.randint; un=random.uniform
Y,X=np.mgrid[:360,:640]
def start(seed):
 global im,d,rng
 random.seed(seed);rng=np.random.default_rng(seed);im=Image.new('P',(640,360));im.putpalette(bytes(sum((list(c) for c in pal),[])));d=ImageDraw.Draw(im)
def P(c,*points):d.polygon(points,fill=int(c))
def L(c,*points,k=1):d.line(points,fill=int(c),width=max(1,int(k)))
def E(c,x,y,a,b):d.ellipse((x-a,y-b,x+a,y+b),fill=int(c))
def R(c,x,y,w,h):P(c,(x,y),(x+w,y),(x+w,y+h),(x,y+h))
def path(*pts):
 # A chain of quadratic Beziers (anchor, handle, anchor ...).
 q=[]
 for j in range(0,len(pts)-2,2):
  a,h,b=map(np.array,pts[j:j+3]);q += [tuple((1-u)**2*a+2*u*(1-u)*h+u*u*b) for u in np.linspace(0,1,20)]
 return q
def arch(x,bot,a,shoulder,top):return [(x-a,bot)]+path((x-a,shoulder),(x-a,top+(shoulder-top)*.42),(x,top),(x+a,top+(shoulder-top)*.42),(x+a,shoulder))+[(x+a,bot)]
def window(x,y,a,h,cs):
 for z,c in enumerate(cs):
  u=1-z*.12;P(c,*arch(x,y-z,a*u,y-h*.50,y-h*u))
 for j in (-1,1):L(cs[0],(x+j*a*.33,y-2),(x+j*a*.33,y-h*.65))
 L(cs[0],(x-a*.8,y-h*.34),(x+a*.8,y-h*.34))
def field(nx,ny):
 small=Image.fromarray(rng.random((ny,nx)).astype('float32'));return np.array(small.resize((640,360),Image.Resampling.BICUBIC))-.5
def ground(z,colors):
 ix=np.clip(np.floor(z),0,len(colors)-1).astype(int);im.paste(Image.frombytes('L',(640,360),np.uint8(np.take(colors,ix)).tobytes()))
def save(name):
 from finish import final
 final(name)
 assert np.asarray(im).max()<len(pal);im.save(out/(name+'.png'));im.resize((1280,720),Image.Resampling.NEAREST).save(out/(name+'@2x.png'))
def taper(c,pts,widths):
 a=[];b=[]
 for i,(x,y) in enumerate(pts):
  dx,dy=np.subtract(pts[min(i+1,len(pts)-1)],pts[max(0,i-1)]);h=max(.01,math.hypot(dx,dy));dx,dy=dy/h*widths[i],-dx/h*widths[i];a.append((x+dx,y+dy));b.append((x-dx,y-dy))
 P(c,*a,*b[::-1])
def tree(x,y,size,cs,leaves=False):
 def twig(x,y,angle,l,th,depth):
  end=(x+sin(angle)*l,y-cos(angle)*l);bend=angle+un(-.35,.35);mid=(x+sin(bend)*l*.49,y-cos(bend)*l*.49);taper(cs[0],[(x,y),mid,end],[th,th*.75,th*.46]);L(cs[1],(x-th*.65,y),mid,end,k=max(1,th*.25))
  if depth:
   for j in (-1,1):twig(*end,angle+j*un(.21,.82),l*un(.6,.82),th*.61,depth-1)
  elif leaves:E(cs[0],*end,un(2,5),un(1,3))
 twig(x,y,-.08,size,size*.115,4)
def outlined(fn):
 # A one-native-pixel contour, independent of the object's projected scale. Keep all architecture unoutlined.
 from PIL import ImageFilter
 def draw(*args,**kwargs):
  global im,d
  scene,pen=im,d;im=Image.new('P',scene.size,255);im.putpalette(scene.getpalette());d=ImageDraw.Draw(im)
  try:
   fn(*args,**kwargs);layer=im;coverage=Image.fromarray(np.uint8(np.asarray(layer)!=255)*255);edge=coverage.filter(ImageFilter.MaxFilter(3))
  finally:im,d=scene,pen
  scene.paste(n[1] if fn.__name__=='pilgrim' else s[0],mask=edge);scene.paste(layer,mask=coverage)
 return draw
@outlined
def candles(x,y,scale=1):
 for j in range(ri(3,7)):
  xx=x+un(-10,10)*scale;yy=y+un(-2,2)*scale;h=un(3,12)*scale;R(b[2],xx,yy-h,max(1,2*scale),h);L(b[5],(xx,yy-h),(xx,yy-1));E(g[5],xx+1,yy-h-2,1.5*scale,2*scale);L(g[7],(xx,yy-h-1),(xx+1,yy-h-3))
@outlined
def pilgrim(x,y,z,cs):
 def p(c,*a):P(c,*[(x+u*z,y+vv*z) for u,vv in a]);
 p(cs[0],(-5,0),(-5,-3),(-2,-7),(0,-6),(0,0));p(cs[0],(2,0),(1,-9),(4,-8),(5,0));p(cs[0],(-7,-4),(-5,-13),(-4,-19),(-1,-21),(3,-20),(5,-17),(5,-12),(8,-5),(3,-3));p(cs[1],(-6,-6),(-4,-17),(0,-20),(1,-14),(-2,-12),(-2,-7));p(cs[2],(-4,-17),(-3,-20),(0,-21),(2,-19),(-1,-19));p(cs[0],(-1,-16),(2,-19),(3,-16),(2,-14));L(cs[0],(x+6*z,y-11*z),(x+10*z,y-12*z),(x+9*z,y),k=z);L(cs[2],(x+9*z,y-12*z),(x+10*z,y-16*z))
def vista():
 start(711); cloud=field(10,28)+.4*field(30,64)+.17*field(64,90);ground(1.35+Y/75+cloud*2.7,[n[2],v[1],v[2],v[3],s[6],s[7]])
 x,y=398,83; moon=Image.new('L',im.size);md=ImageDraw.Draw(moon);md.ellipse((x-63,y-63,x+63,y+63),fill=255);arr=np.take([r[4],r[5],r[6],r[7],f[3]],np.clip((3.4+field(19,21)*1.8+field(47,42)*.8-(X-x)*.009-(Y-y)*.013).astype(int),0,4));im.paste(Image.fromarray(np.uint8(arr)),mask=moon)
 # Basalt maria and foreshortened impact basins within the blood moon.
 for dx,dy,sz in [(-31,-22,9),(-10,-35,6),(18,-30,13),(27,-18,6),(-40,5,5),(-23,12,8),(-18,19,4),(34,9,7),(13,29,9),(-3,42,5)]:
  E(r[6],x+dx,y+dy,sz,sz*.65);L(r[5],*path((x+dx-sz,y+dy),(x+dx-sz*.64,y+dy-sz*.75),(x+dx+sz*.5,y+dy-sz*.46)));L(r[7],(x+dx+sz*.2,y+dy+sz*.65),(x+dx+sz*.7,y+dy+sz*.45))
 for j in range(20):
  xx=ri(240,470);yy=ri(45,126);ww=ri(18,94);P(random.choice([v[2],v[3],r[4]]),(xx,yy),(xx+ww*.53,yy-3),(xx+ww,yy-3),(xx+ww*.67,yy),(xx+ww*.12,yy+1))
 for level in range(3):
  pts=[(i,190+level*18+12*sin(i/52+level)+6*cos(i/24)+un(-4,4)) for i in range(0,645,4)];P([s[6],s[5],n[3]][level],(0,260),*pts,(645,260))
 pts=[(i,191-44*math.exp(-((i-392)/90)**2)+un(-3,3)) for i in range(190,570,3)];P(n[2],(190,203),*pts,(566,203))
 # Nave roof and buttress bridges seen almost in profile.
 P(s[3],(313,164),(322,137),(360,126),(385,112),(432,126),(449,152),(445,159));P(n[2],(317,141),(353,122),(421,124),(435,135));
 for xx,yy,a in [(325,89,6),(340,105,4),(357,48,10),(373,86,5),(397,70,7),(405,34,8),(426,98,4),(441,80,5)]:
  bot=155;R(n[2],xx-a,yy+31,a*2,bot-yy-31);P(n[2],(xx-a-3,yy+33),(xx-2,yy+13),(xx,yy),(xx+2,yy+14),(xx+a+2,yy+33));L(s[5],(xx-a-2,yy+33),(xx-1,yy+12));R(s[4],xx-a,yy+35,a*.55,bot-yy-36);L(n[2],(xx,yy-4),(xx,yy+4));L(n[2],(xx-2,yy),(xx+2,yy));window(xx,yy+49,a*.45,11,[s[3],v[3]])
 # Crocheted pinnacles and pierced bell stages make this a church, not a keep.
 for xx,yy,ww in [(357,48,10),(405,34,8),(397,70,7)]:
  for sg in (-1,1):
   tip=yy+19+sg*2;L(s[3],(xx+sg*(ww-1),tip),(xx+sg*(ww+1),yy+40),k=2);P(s[3],(xx+sg*(ww-3),yy+36),(xx+sg*(ww+1),tip-4),(xx+sg*(ww+3),yy+36));
   for j in range(3):L(s[4],(xx+sg*(ww+1),tip+j*4),(xx+sg*(ww+3),tip+j*4-1));
  L(s[5],(xx-ww,yy+50),(xx,yy+51),(xx+ww,yy+49));
 for x0,y0 in [(351,151),(371,149),(392,148),(413,147)]:
  P(s[4],(x0-9,y0+1),(x0-6,y0-3),(x0+3,y0-14),(x0+3,y0-10),(x0-4,y0-2),(x0-4,y0+1));
 for xx in range(330,440,8):P(n[2],(xx-5,151),(xx,136),(xx,130),(xx+2,141),(xx+1,151));L(s[5],(xx-4,149),(xx-1,140))
 for j in range(60):
  xx=ri(130,535);yy=ri(190,215);E(random.choice([n[4],s[5],s[6]]),xx,yy,ri(9,44),ri(1,3))
 P(n[2],(0,230),(312,218),(640,229),(640,360),(0,360));P(s[5],(302,217),(327,217),(513,360),(87,360));
 for j in range(880):
  yy=ri(218,359);u=(yy-213)/145;xx=314+un(-1.36,1.31)*(yy-210);ww=max(1,u*un(3,21));P(random.choice([s[4],s[6],n[3],s[5]]),(xx,yy),(xx+ww*.22,yy-2*u),(xx+ww,yy-2*u),(xx+ww*.8,yy))
 for side in (-1,1):
  for idx,(dist,base,ww,hh) in enumerate([(92,231,36,44),(133,249,58,65),(209,289,95,110),(301,347,155,166)]):
   if side==1:dist+=int(idx*7-7);hh=int(hh*(1.12 if idx%2 else .86));ww=int(ww*1.08)
   xx=315+side*dist;cc=[s[4],s[3],s[3],s[2]][idx];roof=base-hh;R(cc,xx-ww*.5,roof,ww,hh);P(cc,(xx-ww*.60,roof+4),(xx-ww*.04,roof-hh*.49),(xx+ww*.63,roof+3));R(cc,xx+ww*.27,roof-hh*.49,ww*.09,hh*.45);P(n[2],(xx-ww*.58,roof),(xx-ww*.04,roof-hh*.49),(xx+ww*.07,roof-hh*.44),(xx-ww*.41,roof+3));
   # Projecting timber floor and carved bargeboard; shingles follow the pitch.
   for i in range(1,7):
    u=i/7;left=(xx-ww*.04-ww*.51*u,roof-hh*.49*(1-u));right=(xx-ww*.04+ww*.63*u,left[1]+1);L(s[3],left,right,k=1);L(s[4],left,(left[0]+ww*.053,left[1]+1));
   L(s[4],(xx-ww*.60,roof+3),(xx-ww*.04,roof-hh*.49),(xx+ww*.61,roof+3),k=2);L(n[1],(xx-ww*.51,roof+4),(xx+ww*.50,roof+4),k=3);L(s[4],(xx-ww*.48,roof+6),(xx+ww*.47,roof+6));
   for u in [-.32,-.15,.17,.32]:
    L(n[1],(xx+u*ww,roof+3),(xx,roof-hh*.33),k=max(1,idx));L(s[4],(xx+u*ww,roof+2),(xx+u*ww,roof-hh*.16));
   for q in [-.32,0,.34]:
    gx=xx+q*ww;L(n[1],(gx,roof+3),(gx,base),k=2);L(s[4],(gx-ww*.16,roof+hh*.13),(gx,roof+hh*.36));window(gx+ww*.10,roof+hh*.47,ww*.043,hh*.17,[w[1],random.choice([g[3],g[4],g[5],s[4]])]);L(n[1],(xx-ww*.5,roof+hh*.53),(xx+ww*.5,roof+hh*.53),k=2)
  for dist in (12,19,30,48,80,130,203):
   xx=314+side*(dist*1.55+8);yy=214+dist*.71;z=dist/42;R(s[3],xx-z*1.4,yy-6*z,z*3,6*z);P(s[4],(xx-2*z,yy-z*6),(xx,yy-z*8),(xx+2*z,yy-z*6));L(s[4],(xx,yy-4*z),(314+side*((dist*.62)*1.55+8),214+dist*.62*.71-4*z*.62),k=max(1,z))
 # Uneven slate coping and the near faces of two bridge parapets.
 for sg in [-1,1]:
  def roadpt(dx,yy):return (314+sg*((yy-213)*1.53+dx),yy)
  P(s[3],roadpt(13,219),roadpt(25,218),roadpt(88,360),roadpt(33,360));P(s[4],roadpt(11,219),roadpt(17,217),roadpt(59,350),roadpt(27,360));
  for step in (9,15,26,40,61,90,131):
   xx,yy=roadpt(step*.24+14,214+step);sz=.9+step*.09;R(n[2],xx-sz,yy-3*sz,2*sz,sz*3.4);P(s[4],(xx-sz*1.3,yy-2.9*sz),(xx,yy-4*sz),(xx+sz*1.2,yy-2.9*sz));L(s[5],(xx-sz,yy-2.9*sz),(xx,yy-3.8*sz));
 tree(520,219,34,[n[2],s[4]])
 # Gatehouse stands across road, passage open to fog.
 for xx in (290,337):R(n[2],xx-3,202,7,16);P(s[4],(xx-5,202),(xx,193),(xx+5,202));
 L(n[2],*arch(314,215,20,208,198),k=4);pilgrim(304,249,.70,[s[1],n[2],s[6]]);save('01-gate-road')
