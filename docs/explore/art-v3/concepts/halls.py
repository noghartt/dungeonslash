from paint import *
import paint as device

def rose(x,y,rad):
 for scale,col in [(1.16,s[3]),(1.11,s[6]),(1.06,v[2]),(1,s[4]),(.96,r[4]),(.9,r[7]),(.85,r[3])]:E(col,x,y,rad*scale,rad*scale)
 def polar(a,l):return (x+cos(a)*l*rad,y+sin(a)*l*rad)
 for i in range(12):
  a=i*pi/6;P(r[6],polar(a,.21),polar(a-.18,.49),polar(a-.16,.72),polar(a,.88),polar(a+.16,.72),polar(a+.18,.49));P(r[7],polar(a,.25),polar(a-.12,.58),polar(a,.79),polar(a+.1,.51));P(f[4],polar(a,.34),polar(a-.05,.58),polar(a,.70),polar(a+.06,.56));E(s[3],*polar(a+pi/12,.71),rad*.057,rad*.057)
  # Break the ruby spear petals into leaded lozenges; tiny pearl bosses remain beneath the gilded hub.
  L(r[3],polar(a-.15,.56),polar(a,.61),polar(a+.15,.56));L(r[4],polar(a-.11,.70),polar(a,.74),polar(a+.11,.70));E(f[4],*polar(a+pi/12,.8),1.4,1.4);L(s[4],polar(a+pi/12,.9),polar(a+pi/12,.98));
 for sc,col in [(.24,s[3]),(.19,g[4]),(.15,g[6]),(.07,g[7])]:E(col,x,y,rad*sc,rad*sc)

def nave():
 start(122);ground(2.4+1.0*field(8,7)-abs(X-320)/290,[v[1],s[4],v[2],s[5]]);vp=(320,229)
 # The centre's elevation. The ribs converge *above* the glass.
 for x in [264,275,364,375]:R(s[5],x,21,3,208);R(v[1],x+3,20,4,209)
 for xx in [286,303,320,337,354]:window(xx,208,7,52,[s[5],s[3],r[4],r[6]])
 rose(320,112,39)
 P(n[2],(0,227),(640,227),(640,360),(0,360));P(r[2],(314,229),(326,229),(398,360),(237,360));
 for side in (-1,1):
  L(w[4],(320+side*7,229),(320+side*72,359),k=2)
  for j in range(2,16):L(s[4],(320+side*(j*4+11),230),(320+side*(j*45+72),360))
 for yy in [231,235,241,252,269,294,334]:
  for sg in (-1,1):L(s[4],(320+sg*(9+(yy-229)*.56),yy),(320+sg*340,yy))
 for sg in (-1,1):
  for i,z in enumerate([.16,.19,.23,.28,.35,.45,.60,.86,1.45]):
   xx=320+sg*306*z;base=229+86*z;sw=22*z;spring=229-199*z;top=229-480*z;prev=z*.74;xp=320+sg*306*prev
   # Inner aisle, a pointed arch cut through a foreshortened wall.
   def tr(u,vv):return ((1-u)*xp+u*xx,229+vv*(prev*(1-u)+z*u))
   P([s[5],s[5],s[5],s[4],s[4],v[2],s[4],s[3],s[3]][i],tr(0,-530),tr(1,-530),tr(1,86),tr(0,86));
   arc=[tr(0,77),*map(lambda q:tr(*q),path((0,-44),(.02,-106),(.49,-141),(.98,-105),(1,-44))),tr(1,77)];P(v[1],*arc);L(s[5],*arc,k=2*z+1)
   for j in range(3):
    u=(j+.5)/3;wx,wy=tr(u,-193);window(wx,wy,abs(xx-xp)*.112,104*z,[v[1],r[3],r[5]]);L(r[7],(wx,wy-55*z),(wx,wy-18*z))
   for vv in [-169,-181,-311]:L(s[5],tr(0,vv),tr(1,vv),k=1+z)
   # Bundled pier rises to the springing; capital and neck moldings.
   for off,width,c in [(-1,2,s[3]),(-.82,.4,s[5]),(-.24,.56,v[1]),(.04,.27,s[5]),(.61,.24,s[4])]:R(c,xx+off*sw,spring,width*sw,base-spring)
   for yy,mul,c in [(spring-5*z,1.55,s[5]),(spring,1.33,s[4]),(spring+5*z,1.08,s[5]),(base-6*z,1.3,s[4]),(base-2*z,1.5,s[5])]:R(c,xx-sw*mul,yy,sw*mul*2,max(1,3*z))
   for end in (top,top-85*z):
    curve=path((xx,spring),(xx-sg*19*z,spring-165*z),(320,end));L(v[1],*curve,k=8*z);L(s[5],*curve,k=2.7*z)
  xx=320+sg*(177 if sg==1 else 241);yy=86 if sg==1 else 45;h=68 if sg==1 else 86
  L(b[1],(xx-12,yy),(xx+12,yy-2),k=3);P(r[2],(xx-9,yy+1),(xx+9,yy),(xx+8,yy+h),(xx+1,yy+h-6),(xx-6,yy+h+3));P(r[3],(xx-8,yy+2),(xx-3,yy+2),(xx-5,yy+h-2),(xx-8,yy+h));L(w[3],(xx+6,yy+1),(xx+5,yy+h-4));P(b[2],(xx-5,yy+19),(xx,yy+13),(xx+5,yy+19),(xx,yy+25));E(r[2],xx,yy+19,2,3)
  for z in [.15,.20,.27,.37,.51,.72,1.04,1.55]:
   x=320+sg*69*z;y=230+92*z;ww=sg*118*z
   P(w[1],(x,y),(x+ww,y+2*z),(x+ww+sg*6*z,y-12*z),(x+sg*4*z,y-14*z));L(w[3],(x,y-15*z),(x+ww,y-12*z),k=2*z);L(w[2],(x,y-3*z),(x,y+4*z),k=3*z)
   for u in [0,.94]:
    bx=x+ww*u;R(w[1],bx-2*z,y-16*z,4*z,20*z);P(w[2],(bx-3*z,y-16*z),(bx,y-22*z),(bx+3*z,y-16*z));L(w[4],(bx-2*z,y-16*z),(bx,y-20*z))
 for yy in [238,249,265,288,322,359]:
  z=(yy-228)/120;L(r[3],(320-z*60,yy),(320,yy+4*z),(320+z*60,yy));P(w[3],(320-5*z,yy),(320,yy-3*z),(320+5*z,yy),(320,yy+2*z))
 # Reflected beam on marble, sparse vs blanket stipple.
 a=np.asarray(device.im).copy(); mask=(X>430-(Y-30)*.85)&(X<447-(Y-30)*.58)&(Y<262)&(Y>41);lut=np.arange(256);lut[s[3]]=n[3];lut[s[4]]=n[4];lut[n[2]]=n[3];lut[v[1]]=n[3];lut[v[2]]=n[4];lut[r[2]]=v[2];a[mask]=lut[a[mask]];device.im.paste(Image.fromarray(a));R(s[6],300,215,40,3);R(s[3],305,218,30,10);candles(303,215,.52);candles(337,215,.55);pilgrim(290,247,.63,[s[1],r[2],s[6]]);E(s[2],293,246,5,2);save('02-nave')

def abbey():
 start(363);ground(2+Y/92+field(8,18)*1.5+field(21,35)*.46-abs(X-400)/380,[t[1],t[2],t[3],t[4],t[5],t[6]]);E(t[6],428,55,28,28);E(t[7],427,54,25,25)
 for i in range(30):
  xx=ri(0,640);yy=ri(73,121);E(t[3],xx,yy,ri(14,52),ri(1,3))
 # Distant drowned abbey roof behind the ambulatory.
 for xx in range(140,530,24):
  hh=ri(13,39);P(t[3],(xx-14,160),(xx,160-hh),(xx+19,148),(xx+21,174),(xx-14,173));
 for j in range(2):
  for xx in range(-35,675, (41,75)[j]):
   ww=(41,75)[j];yy=(145,119)[j];base=180;ch=(t[3],t[2])[j];cc=(t[4],t[3])[j];x=xx+ww/2;a=ww*.44;spring=yy+24;arc=arch(x,base,a,spring,yy+3);P(ch,(xx,base),(xx,yy-7),(xx+ww,yy-7),(xx+ww,base),*arc[::-1]);L(cc,*arc,k=2);L(cc,(xx-2,yy-8),(xx+ww,yy-8));R(cc,xx-3,spring-1,9,3);R(ch,xx-4,176,10,5)
   if j:
    for u in np.linspace(.07,.94,9):
     h=yy+6+abs(u-.5)*33;L(t[2],(xx+u*ww,h-5),(xx+u*ww+1,h-1));
    for k in range(ri(2,8)):
     q=xx+ri(0,ww);L(t[2],(q,yy-9),(q+2,yy-14-ri(0,3)))
 P(t[2],(0,71),(42,75),(66,88),(99,91),(100,100),(125,102),(116,110),(130,117),(112,127),(83,117),(59,112),(39,105),(0,103));
 for j in range(12):
  xx=ri(4,118);yy=85+xx*.23;L(t[3],(xx,yy),(xx+8,yy+2));
 for xx in [39,103,522,593]:
  R(t[2],xx-5,137,11,43);R(t[3],xx-4,140,2,38);R(t[2],xx-8,134,17,5);R(t[3],xx-8,133,16,2);R(t[2],xx-8,176,17,5)
 for xx,yy,sz in [(98,121,17),(119,122,10),(538,115,23),(559,119,14)]:tree(xx,yy,sz,[t[2],t[3]],True)
 # Below the tide-line sample mirrored architecture in broken horizontal scales.
 a=np.array(device.im);dark=np.arange(256);dark[t]=[t[0],t[0],t[1],t[1],t[2],t[3],t[4],t[5]];sea=a.copy()
 for yy in range(181,360):
  dep=yy-181;amp=.4+dep*.027;offset=(np.sin(yy*1.6+X[0]/60)*amp+np.sin(yy*.83+X[0]/38)*amp).astype(int);row=int(np.clip(180-dep+amp*sin(yy*1.3),0,180));sea[yy]=dark[a[row,(X[0]+offset)%640]]
 device.im.paste(Image.fromarray(sea));
 for j in range(950):
  xx=ri(0,639);yy=ri(182,359);col=device.im.getpixel((xx,yy));L(random.choice([col,t[max(0,t.index(col)-1)]] if col in t else [t[1]]),(xx,yy),(xx+ri(2,17),yy))
 # Unmortared near vault: staggered irregular voussoirs, leaves and hanging roots.
 for xx,yy,sc in [(-16,153,1.14),(653,146,1)]:
  sg=1 if xx<0 else -1;arc=path((xx,yy),(xx+sg*20,36),(xx+sg*134,-10));L(t[0],*arc,k=33);L(t[2],*arc,k=5);R(t[0],xx-19,yy,42,215);R(t[1],xx-23,yy-4,53,8)
 for j in range(58):
  xx=random.choice([un(-6,148),un(508,650),un(185,260)]);hh=un(8,100)*(1 if xx<140 or xx>508 else .45);pts=[(xx+sin(i*.63+j)*4,i*hh/9-3) for i in range(11)];L(t[1],*pts,k=ri(1,3));
  for i,(lx,ly) in enumerate(pts[1:]):
   if ri(0,4):sg=(-1)**i;P(random.choice([t[1],t[2]]),(lx,ly),(lx+sg*6,ly-2),(lx+sg*4,ly+5),(lx+sg,ly+6))
 for xx,yy,sz in [(68,272,13),(79,270,6),(488,229,8),(547,299,19),(589,307,11),(22,330,15)]:
  E(t[1],xx,yy+2,sz*1.7,sz*.20);P(t[1],(xx-sz,yy),(xx-sz*.7,yy-sz*.67),(xx+1,yy-sz),(xx+sz,yy-sz*.5),(xx+sz*.71,yy));P(t[2],(xx-sz,yy-2),(xx-sz*.7,yy-sz*.67),(xx+1,yy-sz),(xx+sz*.7,yy-sz*.57),(xx+1,yy-sz*.53));L(t[3],(xx-sz,yy+1),(xx-2,yy+2));
  for j in range(6):
   x=xx+un(-sz,sz);h=un(.3,1.2)*sz;L(t[1],(x,yy),(x+2,yy-h),(x+un(-4,3),yy-h*1.5));
 for a,bx in [(32,4),(22,3),(12,2)]:device.d.arc((260-a,207-bx,260+a,207+bx),8,172,fill=t[3]);
 pilgrim(259,221,2.5,[t[0],t[1],t[3]]);P(t[1],(240,208),(282,205),(288,209),(270,214),(246,211));L(t[3],(239,209),(253,211),(276,210));E(r[3],283,194,4,5);R(r[6],282,192,2,3);L(t[0],(279,192),(282,187),(286,192))
 # Face turns toward the lamp: hood, cheek, knuckles, a torn monk's scapular crossing the tide-line.
 P(t[2],(247,182),(250,172),(256,168),(263,171),(265,178),(263,181),(258,177),(253,180));P(t[0],(253,179),(257,173),(262,173),(262,178),(259,182));P(t[3],(258,175),(261,175),(262,178),(260,179),(259,177));L(t[4],(260,175),(261,175));P(t[2],(251,181),(255,181),(254,190),(258,199),(254,205),(247,205),(251,193));L(t[2],(264,190),(271,195),(277,191),k=3);L(t[4],(276,191),(278,190));L(t[0],(279,192),(282,187),(286,192));L(t[3],(233,208),(247,210),(260,210));L(t[2],(252,213),(266,214),(273,213));save('03-flooded-cloister')

def rotunda():
 start(955);curve=((X-320)/320)**2*42;shaft=(X-332+(Y*.09))/(39+Y*.20);ground(2.2+.55*field(12,12)+.3*field(41,34)+.9*(1-abs(X-320)/220),[s[2],n[2],n[3],n[4],n[5]])
 for j in range(11):
  yy=34+j*20;pts=[(x,yy-((x-320)/320)**2*42) for x in range(0,645,5)];L(n[2],*pts,k=4);L(s[5],*[(x,y-2) for x,y in pts]);
  for xx in range(50+(j%2)*5,595,9):
   y=yy-((xx-320)/320)**2*42+ri(4,7);rad=un(2.4,4.3);col=random.choice([s[4],s[5],n[4],n[4]]);E(col,xx,y,rad,rad*.82);R(col,xx-rad*.52,y,rad,rad);E(n[2],xx-1.5,y+.3,1,.8);E(n[2],xx+1.6,y,1,.8);L(s[6] if ri(0,7)==0 else col,(xx-2,y-2),(xx,y-3))
 a=np.array(device.im);lut=np.arange(256);lut[n[2:5]]=n[3:6];lut[s[4:7]]=n[4:7];mask=(abs(shaft)<1)&(Y<274);a[mask]=lut[a[mask]];mask=(abs(shaft)<.62)&(Y<274);a[mask]=lut[a[mask]];device.im.paste(Image.fromarray(a));
 for aa,bb,c in [(72,18,n[3]),(64,14,n[6]),(55,10,n[8]),(43,6,n[9])]:E(c,331,15,aa,bb)
 P(n[2],(0,233),(160,246),(319,253),(494,245),(640,230),(640,360),(0,360));
 # Worn rings incised in the rotunda flagstones and seams fanning from the display.
 for wid in (172,205,256,340):device.d.arc((310-wid,274-wid*.16,310+wid,274+wid*.16),0,180,fill=n[3],width=2)
 for xx in [-70,35,142,234,399,491,598,720]:L(n[3],(312+(xx-312)*.43,274),(xx,360))
 for aa,bb,c in [(145,24,n[3]),(124,18,n[4]),(93,12,n[5])]:E(c,309,274,aa,bb)
 for ww,yy,hh,c in [(133,270,10,s[3]),(112,265,9,s[5]),(89,260,8,b[1]),(77,255,7,b[2])]:R(c,312-ww/2,yy,ww,hh);E(c,312,yy,ww/2,4)
 tree(314,256,40,[b[1],b[4]]);tree(315,255,45,[s[4],b[5]]);
 # A cage of ribs around the pearl, not a botanical trunk.
 for i in range(6):
  yy=194+i*5;wid=16*sin((i+1)*pi/8)
  for sg in [-1,1]:
   pts=path((312,yy-2),(312+sg*wid*1.4,yy-12),(312+sg*wid,yy-3),(312+sg*wid,yy),(312+sg*3,yy+3));L(b[1],*pts,k=3);L(b[4],*pts,k=1)
 E(b[2],312,194,6,7);E(b[5],310,192,4,5);E(n[2],308,192,1,1);E(n[3],312,192,1,1)
 for i in range(8):
  yy=206+i*4;E(b[3],314-1.3*sin(i),yy,5-i*.23,2);L(b[5],(310,yy),(313,yy-1));
 for j in range(13):
  a=j*pi*2/13;candles(311+72*cos(a),271+10*sin(a),un(.45,.85))
 for side in (-1,1):
  xx=320+side*166
  for j in range(8):
   x=xx+ri(-27,28);y=ri(89,187);L(s[5],(x,y-13),(x,y));P(b[2],(x-2,y),(x+2,y),(x+2,y+6),(x+4,y+12),(x+2,y+17),(x-2,y+17),(x,y+11));L(b[3],(x-1,y+2),(x,y+8));
 # Near low arch, stepped, concentric masonry reveals.
 for a,top,c in [(260,-74,s[5]),(254,-81,n[2]),(239,-91,s[4]),(230,-108,s[3])]:
  arc=arch(315,363,a,169,top);P(c,(0,362),(0,-1),(640,-1),(640,362),*arc[::-1]);
 for sg in (-1,1):
  for y in [125,163,209,260,317]:L(s[2],(0 if sg==-1 else 640,y-7),(315+sg*231,y))
 for sg in [-1,1]:
  for yy in range(24,354,31):
   xx=315+sg*(231 if yy>155 else (180+yy*.32));xx+=sg*ri(3,11);L(s[4],(xx+sg*18,yy+2),(xx,yy),(xx+sg*2,yy-12));L(s[2],(xx,yy+1),(xx+sg*ri(20,60),yy+4));
 save('04-charnel-rotunda')
