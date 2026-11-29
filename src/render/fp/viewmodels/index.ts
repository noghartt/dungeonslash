import { PixelBuffer } from '../../pixel/buffer';
import { rampOf } from '../../pixel/palette';
import { relightColor } from '../../pixel/relight';
import { outline } from '../../pixel/post';
import { FP_W, FP_H } from '../types';
import { Pen, c } from './engrave';
import { grasp, sleeve, type Origin } from './hands';
import { sword, shovel, pistol } from './weapons';
import { lantern, torch, tome } from './relics';
export type { Origin } from './hands';
export const VIEWMODEL_IDS=['longsword','gravedigger_shovel','flintlock_pistol','lantern','torch','grimoire_catalyst'] as const;
export type ViewModelId=typeof VIEWMODEL_IDS[number];
export type ViewModelAnim='idle'|'attack'|'shoot'|'cast'|'raise_light';
export interface ViewModelOptions{hand:'main'|'off';origin:Origin;anim:ViewModelAnim;tMs:number;light?:number}
export interface ViewModelFrame{buf:PixelBuffer;x:number;y:number;emissive?:Uint8Array;flash?:{color:[number,number,number];intensity:number}}
export const VIEWMODEL_LOADOUTS:Record<Origin,{main?:ViewModelId;off?:ViewModelId}>={templar:{main:'longsword',off:'torch'},hunter:{main:'longsword',off:'flintlock_pistol'},occultist:{off:'grimoire_catalyst'},gravedigger:{main:'gravedigger_shovel',off:'lantern'}};

/** tMs is elapsed clip time. Actions settle into idle; raise_light holds until released. */
export function renderViewModel(id:ViewModelId,{hand,origin,anim,tMs,light=100}:ViewModelOptions):ViewModelFrame{
  const b=new PixelBuffer(FP_W,FP_H), t=Math.floor(Math.max(0,tMs)/100), dir=hand==='main'?1:-1;
  const heavy=id==='gravedigger_shovel',book=id==='grimoire_catalyst',lamp=id==='lantern',gun=id==='flintlock_pistol';
  const belt=lamp&&origin==='gravedigger'&&anim!=='raise_light';
  const atk=anim==='attack'&&(heavy||id==='longsword')&&t<6,shot=anim==='shoot'&&gun&&t<4?t:-1,cast=book&&anim==='cast'&&t<7;
  let x=heavy?355:lamp?(belt?437:377):book?359:379,y=lamp?(belt?177:130):heavy?229:gun?217:book?220:218;
  let a=heavy?-.65:gun?-.52:lamp?0:book?-.13:id==='torch'?-.17:-.32;
  if(atk){x+=[9,30,-5,-90,-65,-19][t]!;y+=[-3,-12,-10,9,12,5][t]!;a+=[.28,.77,-.38,-1.12,-.85,-.23][t]!;}
  if(shot!==-1){a+=[.28,.2,.08,0][shot]!;y+=[-13,-9,-5,-1][shot]!;}
  if(cast)y-=Math.round(9*Math.sin(Math.PI*t/7));
  if(anim==='raise_light'&&(lamp||id==='torch')){const lift=Math.min(1,(t+1)/3);y-=Math.round(lift*24);x-=Math.round(lift*20);}
  x+=Math.round(2*Math.sin(t*.28));y+=Math.round(1.7*Math.sin(t*.56));if(dir<0)x=FP_W-x;
  const p=new Pen(b,x,y,(a+(lamp?.075*Math.sin(t*.52):0))*dir,dir,belt?.69:1);
  const [hx,hy]=book?p.pt(39,-10):p.pt(0,id==='longsword'?7:0),h=new Pen(b,hx,hy,-.27*dir,dir);
  const [fx,fy]=p.pt(0,-65),far=new Pen(b,fx,fy,heavy?.52:0,-dir,.83);
  if(atk&&(t===2||t===3)){// a tapering two-frame arc terminating at the posed tip
    const [tx,ty]=p.pt(0,heavy?-191:-154);for(let i=0;i<145;i++){const u=i/144,px=tx+Math.round(158*u)*dir,py=ty-Math.round(38*Math.sin(u*1.98));b.stipple(px,py,c('bone',7),1-u*.85);if(i>6&&i<113)b.stipple(px,py+1,c('steel',5),1-u);if(i>22&&i<88)b.stipple(px,py+2,c('steel',3),.6-u*.4);}}
  if(heavy)sleeve(far,origin);if(!belt)sleeve(h,origin);
  if(belt){ // A doubled sling comes in from the left edge, not a loose third hand.
    p.facet('rust',2,75,-33,73,-20,12,-5,4,1,-4,-4,-3,-12,9,-15);
    p.line(c('rust',5),70,-29,8,-12,1,-9);p.rivet(3,-7);
  }
  switch(id){case 'longsword':sword(p);break;case 'gravedigger_shovel':shovel(p);break;case 'flintlock_pistol':pistol(p,shot);break;case 'torch':torch(p,t,light>0);break;case 'lantern':lantern(p,t,light>0);break;case 'grimoire_catalyst':tome(p,t,cast);break;}
  if(heavy)grasp(far,origin);if(!belt)grasp(h,origin);
  const bounds=b.bounds()!,left=Math.max(0,bounds.x-1),top=Math.max(0,bounds.y-1),buf=outline(b.crop(left,top,Math.min(FP_W-left,bounds.w+2),Math.min(FP_H-top,bounds.h+2)));
  const frame:ViewModelFrame={buf,x:left,y:top};const m=.7+.3*Math.max(0,Math.min(100,light))/100;
  if(book||gun||lamp||id==='torch')frame.emissive=new Uint8Array(buf.data.length);
  buf.map((col,i,j)=>{const ref=rampOf(col)!;
    const v=(-p.sn*(i+left-x)+p.cs*(j+top-y))/p.scale;
    const glowing=(book&&ref.ramp==='violet'&&ref.index>=5&&v< -12)||
      (ref.ramp==='gold'&&((lamp&&light>0&&v>=48&&v<=90)||(id==='torch'&&light>0&&v<=-98)||(gun&&shot>=0&&v<=-109)))||
      (gun&&shot>=0&&v<=-109&&col===c('bone',7));if(glowing&&frame.emissive){frame.emissive[j*buf.w+i]=255;return col;}return m<1?relightColor(col,m*1.03,m,m*.96):col;});
  if(shot>=0&&tMs<160)frame.flash={color:[1.25,1,.72],intensity:shot===0?1:.45};return frame;
}
