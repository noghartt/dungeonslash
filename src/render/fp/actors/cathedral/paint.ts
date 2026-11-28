import { PixelBuffer } from '../../../pixel/buffer';
import { ramp, type RampName } from '../../../pixel/palette';
import { bayer4 } from '../../../pixel/dither';

export type Pt = [number,number];
export type Transform = (x:number,y:number)=>Pt;
/** All silhouettes authored in crown-to-sole hundredths. Each facet is rasterized at the destination density. */
export class Paint {
  constructor(readonly buf:PixelBuffer, readonly k:number, readonly xy:Transform) {}
  local(f:Transform) { return new Paint(this.buf,this.k,(x,y)=>this.xy(...f(x,y))); }
  poly(mat:RampName, base:number, coords:number[], folds=0) {
    const pts:Pt[]=[];
    for(let i=0;i<coords.length;i+=2) pts.push(this.xy(coords[i]!,coords[i+1]!));
    const xs=pts.map(v=>v[0]), ys=pts.map(v=>v[1]);
    const x0=Math.min(...xs), y0=Math.min(...ys), w=Math.max(1,Math.max(...xs)-x0),h=Math.max(1,Math.max(...ys)-y0);
    this.buf.fillPolygon(pts,(x,y)=>{
      const v=(y-y0)/h,u=(x-x0)/w;
      const warp=u*(1.5-.45*v)+.16*Math.sin(v*3+u*4)+.08*v;
      const fold=folds?1.2*Math.sin(warp*folds)+.45*Math.sin(warp*folds*2+.6):0;
      return ramp(mat,base+1.15-1.65*u-.55*v+fold+(folds?.35*(bayer4(x,y)-.5):0));
    });
  }
  seg(m:RampName,base:number,x:number,y:number,X:number,Y:number,r:number,R=r){
    const a=this.xy(x,y),b=this.xy(X,Y);
    this.buf.capsule(...a,...b,Math.max(.48,r*this.k),Math.max(.48,R*this.k),(s,t)=>ramp(m,base+2.1*s-.5*t));
  }
  line(m:RampName,i:number,...coords:number[]) {
    const pts:Pt[]=[];for(let j=0;j<coords.length;j+=2)pts.push(this.xy(coords[j]!,coords[j+1]!));
    this.buf.polyline(pts,ramp(m,i));
  }
  eye(x:number,y:number,gouge:boolean){
    this.poly('stone',0,[x-2,y-.8,x+.9,y-1.2,x+2,y-1,x+1.2,y+1,x-.8,y+1.3]);
    if(gouge){this.seg('blood',5,x,y,x+.7,y+4,1.2,.45);this.line('blood',6,x+.5,y+3,x+.2,y+5,x+1,y+7);}
    else this.buf.line(...this.xy(x-.6,y),...this.xy(x+.45,y-.2),ramp('gold',7));
  }
  cut(x:number,y:number,r:number){
    this.poly('blood',4,[x-r,y,x-r*.8,y-1.6,x+r*.2,y-2,x+r,y,x+r*.8,y+4,x+r*.45,y+2,x+r*.35,y+7,x,y+2,x-r*.6,y+4]);
    this.seg('bone',6,x-r*.35,y-1.6,x+r*.24,y-1.8,.8);this.line('blood',7,x-r*.7,y,x-r*.55,y+1);
  }
}
