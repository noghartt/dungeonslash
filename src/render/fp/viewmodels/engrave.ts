// Draw in the object's own coordinate system. Rasterize facets after posing, so fine
// engravings don't go through a second nearest-neighbour rotation of a bitmap.
import { PixelBuffer } from '../../pixel/buffer';
import { ramp, type RampName } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
export type P = [number, number];
export type Paint = number | ((u:number,v:number)=>number);
export const c = ramp;
export class Pen {
  readonly cs:number; readonly sn:number;
  constructor(readonly b:PixelBuffer, readonly x:number, readonly y:number, readonly a=0, readonly flip=1, readonly scale=1){this.cs=Math.cos(a);this.sn=Math.sin(a);}
  pt(u:number,v:number):P {return [Math.round(this.x+this.scale*(this.cs*u*this.flip-this.sn*v)),Math.round(this.y+this.scale*(this.sn*u*this.flip+this.cs*v))];}
  path(p:number[]):P[]{const q:P[]=[];for(let i=0;i<p.length;i+=2)q.push(this.pt(p[i]!,p[i+1]!));return q;}
  poly(k:Paint,...p:number[]){this.b.fillPolygon(this.path(p),typeof k==='number'? k : (x,y)=>{const dx=(x-this.x)/this.scale,dy=(y-this.y)/this.scale;return k(Math.round((this.cs*dx+this.sn*dy)*this.flip),Math.round(-this.sn*dx+this.cs*dy));});}
  line(k:number,...p:number[]){this.b.polyline(this.path(p),k);}
  dot(u:number,v:number,k:number){this.b.set(...this.pt(u,v),k);}
  rivet(x:number,y:number){this.b.fillCircle(...this.pt(x,y),2,c('rust',2));this.dot(x,y,c('gold',4));this.dot(x-1,y-1,c('bone',6));}
  facet(name:RampName,idx:number,...p:number[]){this.poly(c(name,idx),...p);}
}
export const wood=(u:number,v:number)=>c('rust',3.6+1.4*Math.cos(u*1.24+Math.sin(v*.08)+v*.023)+.6*Math.cos(u*.57-v*.052)+.35*noise3(u,v,9));
export function ferrule(p:Pen,y:number,r:number,h:number){p.poly((x,v)=>c('steel',v===y+1?6:2+3*Math.max(0,1-Math.abs((x+r*.45)/r))),-r,y,r,y,r+1,y+h,-r-1,y+h);p.line(c('steel',6),-r,y,-1,y);p.line(c('steel',1),-r,y+h,r,y+h);}
