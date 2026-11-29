import { PixelBuffer } from '../../../pixel/buffer';
import { ramp, shiftColor } from '../../../pixel/palette';
import { outline, rim } from '../../../pixel/post';
import { FP_FOCAL, RANK_PX_PER_UNIT, type FpSprite } from '../../types';
import * as human from './human';
import * as wolf from './beast';
import { Paint } from './paint';
import * as wounds from './wounds';

export const enemyHeights = {blood_cultist:.85,executioner:1,vicar_sanguis:1,vicar_sanguis_beast:1.5} as const;
export type EnemyId=keyof typeof enemyHeights;
export const enemyIds=Object.keys(enemyHeights) as EnemyId[];
export const enemyStates=['idle','hit','severed_arm','decapitated','eye_gouged','dead'] as const;
export type EnemyState=typeof enemyStates[number];
export type Rank=0|1|2|3;
export interface EnemyOptions {rank:Rank;state:EnemyState;tMs:number;seed?:number}
const frames=new Map<string,FpSprite>();
const density=(id:EnemyId,r:Rank)=>id==='vicar_sanguis_beast'&&r===0?FP_FOCAL/2:RANK_PX_PER_UNIT[r];
function finish(buf:PixelBuffer,ox:number,oy:number,pxPerUnit:number):FpSprite{
  rim(buf,[-1,-1],c=>c===ramp('gold',7)?c:shiftColor(c,1));outline(buf);
  const r=buf.bounds()!; buf=buf.crop(r.x,r.y,r.w,r.h);
  const ember=ramp('gold',7);const emissive=Uint8Array.from(buf.data,c=>+(c===ember));
  return {buf,ox:ox-r.x,oy:oy-r.y,pxPerUnit,emissive};
}
function paint(id:EnemyId,rank:Rank,state:EnemyState,frame:number,only?:'head'|'arm'){
  const ppu=density(id,rank),k=ppu*enemyHeights[id]/100;
  const w=Math.ceil(k*132)+8,h=Math.ceil(k*108)+8,ox=w>>1,oy=h-3;
  const dead=state==='dead',beast=id==='vicar_sanguis_beast';
  // A prone body covers most of its puddle: allow the near lip to extend in front of the floor pivot.
  const buf=new PixelBuffer(w,h+(dead?Math.ceil(5*k):0));
  const root=new Paint(buf,k,(x,y)=>[ox+x*k,oy+(y-100)*k]);
  const breath=Math.sin(frame*Math.PI/6)*1.35;
  const p=root.local((x,y)=>[x+(state==='hit'?(frame===0?8:4)*(1-y/100):0),y+(state==='idle'?breath*(1-y/100):0)]);
  // Fallen pose is re-articulated at hip, shoulder and neck instead of scaling a standing frame.
  const torso=dead?root.local((x,y)=>[(y-53)*.78+x*.18,86+x*.69-(55-y)*.09]):p;
  const legs=dead?root.local((x,y)=>[(y-56)*.79+x*.38,86+x*.47+(y-56)*.15]):p;
  const head=dead?root.local((x,y)=>[-41+y*.64,-x*.83+90]):
    id==='blood_cultist'?p.local((x,y)=>[1.12*x+(y-22)*.11,y+.65]):
    id==='executioner'?p.local((x,y)=>[1.08*x+(y-22)*.065,y]):p;
  const cut=state==='severed_arm',decap=state==='decapitated';
  const shoulderX=beast?18:id==='executioner'?15:10;
  if(!only){
    if(dead)wounds.pool(root,-5,98,beast?48:45,6.2);
    if(cut)wounds.pool(root,shoulderX,98,beast?11:9,2.4);
    if(beast){wolf.legs(legs);wolf.body(torso);}else{human.legs(legs,id);human.body(torso,id);}
  }
  if(only!=='head')for(const s of [-1,1]){
    if(only==='arm'&&s<0)continue;
    if(cut&&s>0){wounds.shoulder(torso,shoulderX,beast?23:24,beast?1.25:1);continue;}
    const arm=dead?root.local((x,y)=>[-23+(y-24)*.69+s*5,87+(Math.abs(x)-14)*.37+s*4]):
      !beast&&s<0?torso.local((x,y)=>[x-2*Math.sin(Math.max(0,Math.min(1,(y-24)/22))*Math.PI),y-Math.max(0,Math.min(1,(y-25)/16))*(id==='blood_cultist'?4:2)]):torso;
    if(beast)wolf.arm(arm,s);else human.arm(arm,id,s,!only&&!dead,decap);
  }
  if(only!=='arm'){
    if(decap){
      // Trim the mane/collar flush with the open neck before painting the vertebra.
      const neck=beast?19:18;buf.data.fill(0,0,Math.floor(p.xy(0,neck)[1])*w);wounds.neck(p,neck,beast?6:4.2);
    }else if(beast)wolf.head(head,state==='eye_gouged');else human.head(head,id,state==='eye_gouged');
  }
  if(state==='eye_gouged'){
    const vicar=id==='vicar_sanguis';wounds.socket(head,beast?-4.5:vicar?-2.7:-2.5,beast?14:vicar?12.4:10.5,beast?18:vicar?13:16,beast);
  }
  if(only==='arm')torso.cut(beast?18:id==='executioner'?15:10,24,beast?4:2.5);
  if(state==='hit')wounds.strike(buf,k,frame===0);
  return finish(buf,ox,oy,ppu);
}
export function renderFpEnemy(id:EnemyId,{rank,state,tMs,seed=0}:EnemyOptions):FpSprite{
  const frame=state==='idle'?((Math.floor(tMs/100)+(seed|0))%12+12)%12:state==='hit'?Math.floor(tMs/100)&1:0,key=`${id}:${rank}:${state}:${frame}`;
  let sprite=frames.get(key);if(!sprite){sprite=paint(id,rank,state,frame);frames.set(key,sprite);}return sprite;
}
export function renderFpGib(id:EnemyId,part:'head'|'arm',rank:Rank,rot:number):FpSprite{
  const turn=((Math.round(rot)%8)+8)%8,key=`${id}:${rank}:${part}:${turn}`;
  let out=frames.get(key);if(out)return out;
  const src=turn?renderFpGib(id,part,rank,0):paint(id,rank,'idle',0,part);
  if(turn){const n=Math.ceil(Math.hypot(src.buf.w,src.buf.h))+4, buf=new PixelBuffer(n,n),o=n>>1;
    buf.blitRotated(src.buf,src.ox,src.oy,o,o,turn*Math.PI/4);const r=buf.bounds()!, cropped=buf.crop(r.x,r.y,r.w,r.h);
    out={buf:cropped,pxPerUnit:src.pxPerUnit,ox:o-r.x,oy:o-r.y,emissive:Uint8Array.from(cropped.data,c=>+(c===ramp('gold',7)))};
  }else out={...src,ox:src.buf.w>>1,oy:src.buf.h>>1};frames.set(key,out);return out;
}
