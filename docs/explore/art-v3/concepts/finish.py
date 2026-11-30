"""Last painting pass: directional light, joint wear and mineral/wax colour variation.
No photographic texture or RGB interpolation: all samples are master-palette indices.
"""
from paint import *
import paint as dev

def final(name):
 a=np.array(dev.im);i=int(name[:2]);u=X/640;vv=Y/360
 # Material scales: broad planes, vertically dragged rain/soot, small linked chipped clusters.
 cloud=field(12,9)*.86+field(32,22)*.42; streak=field(168,13)*.32;chip=field(180,150)*.40+field(91,62)*.30
 glaze=cloud*.55+streak*.45+chip*.50
 if i==1:
  mask=(Y>190)|((abs(X-315)>174)&(Y>83)); light=.26-abs(u-.52)*.76;glaze+=light;mask&=~((a==s[6])&(Y<214))
 elif i==2:
  mask=np.ones_like(a,bool);light=.23-abs(u-.5)*1.16+vv*.15;glaze+=light+np.sin(X/10+Y/19)*.09
 elif i==3:
  mask=(Y>113)&(Y<179);glaze+=.07;glaze-=abs(u-.58)*.5
 elif i==4:
  mask=np.ones_like(a,bool);glaze+=.25-abs(u-.49)*1.1;glaze+=np.exp(-((X-309)/74)**2-((Y-263)/38)**2)*.43
 elif i==5:
  mask=(Y>16)&(Y<290);glaze+=.8*np.exp(-((X-106)/142)**2-((Y-253)/92)**2)+.38*np.exp(-((X-319)/94)**2-((Y-121)/122)**2)-.30
 else:
  mask=np.ones_like(a,bool);glaze+=.65-.85*abs(u-.49)*2-np.clip((.44-vv)*2.15,0,.90)+.5*np.exp(-((Y-260)/60)**2);glaze+=np.sin(X/16+Y/8)*.09
 inc=np.arange(256);dec=np.arange(256)
 for ramp in [s,b,r,w,f,g,v,t,m,n]:
  for j,c in enumerate(ramp):inc[c]=ramp[min(j+1,len(ramp)-1)];dec[c]=ramp[max(j-1,0)]
 # Don't shade ink, the light source, or low silhouettes into void. Clamp highlights on distant details.
 mask&=~np.isin(a,[s[0],s[1],n[0],n[1],t[0],t[1],g[5],g[6],g[7],r[7],t[7],n[9]])
 if i in [1,3]:mask&=(Y>95)
 # Lift the twilight and the rotunda floor one step without flattening their foreground frames.
 if i==1:
  vsel=(a==v[1])&(Y<176);a[vsel]=v[2];a[(a==n[2])&(Y>158)&(abs(X-318)<180)]=n[3]
 if i==2:
  far=(abs(X-320)<200)&(Y<286);a[(a==v[1])&far]=v[2];a[(a==n[2])&far]=n[3];a[(a==s[3])&far]=s[4]
 if i==4:a[(a==n[2])&(Y>224)&(abs(X-315)<228)]=n[3]
 if i==5:
  a[(Y>=290)&(a==s[3])]=m[2];a[(a==s[0])&(np.roll(a,1,axis=0)==s[0])&(np.roll(a,-1,axis=0)==s[0])&(np.roll(a,1,axis=1)==s[0])&(np.roll(a,-1,axis=1)==s[0])]=s[2]
 if i==4:mask&=(Y>30)
 v0=np.where(mask&(glaze>.39),inc[a],np.where(mask&(glaze<-.46),dec[a],a));v0=np.where(mask&(glaze>.93),inc[v0],v0)
 # Broken chipped edges catch the key on the shoulders of masonry (not outlining silhouettes).
 if i in [2,4,6]:
  lit=np.isin(a,[s[4],s[5],n[3],b[2],w[2]])&(a!=np.roll(a,1,axis=0))&(chip>.08)&(glaze>.06);v0[lit]=inc[v0[lit]]
 dev.im.paste(Image.fromarray(np.uint8(v0)))
