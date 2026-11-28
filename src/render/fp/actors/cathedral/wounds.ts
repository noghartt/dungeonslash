import type { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { PAL, rampOf } from '../../../pixel/palette';
import type { Paint } from './paint';

/** Floor-space puddle: two overlapping tongues, thin coagulated border and broken specular arcs. */
export function pool(g:Paint,x:number,y:number,rx:number,ry:number){
  const p=g.local((a,b)=>[x+a*rx,y+b*ry]);
  const shore=[-1,.12,-.86,-.18,-.6,-.24,-.62,-.54,-.43,-.79,-.22,-.72,.02,-1,.3,-.82,.57,-.97,.75,-.62,.67,-.36,.86,-.35,1,-.1,.97,.15,.73,.22,.66,.5,.36,.64,.12,.57,-.14,.84,-.47,.7,-.52,.48,-.83,.46,-.85,.24];
  p.poly('blood',2.7,shore);
  p.poly('blood',4,[-.9,.09,-.71,-.11,-.44,-.22,-.48,-.52,-.19,-.58,.13,-.8,.38,-.59,.61,-.67,.68,-.45,.58,-.25,.83,-.22,.88,.03,.65,.07,.51,.36,.17,.44,-.08,.37,-.25,.55,-.48,.37,-.42,.2,-.7,.26]);
  p.line('blood',7,-.78,.1,-.65,.03,-.53,.03);p.line('blood',6,.59,-.53,.7,-.4,.65,-.34);p.line('blood',5,.15,.46,.39,.43,.52,.28);
}
/** A cast torn from the shoulder: ripped cuff, concentric cut surfaces, marrow, downhill flow. */
export function shoulder(p:Paint,x:number,y:number,size:number){
  const g=p.local((a,b)=>[x+a*size,y+b]);
  g.poly('blood',2,[0,-2,4,0,5,4,3.2,11,2,17,1.5,28,-.8,34,-.6,48,1,54,.7,62,1.3,68,.6,74,-.4,74,-.7,66,-1.7,55,-2.4,46,-2.4,36,-1,29,-1.3,22,-2.8,17,-2.2,8,-4.7,4,-4.5,0]);
  g.poly('blood',5,[-1,0,3.8,1,3,7,1.8,13,.7,17,.3,27,-1,32,-1.3,43,-.7,50,-.8,56,-1.9,48,-2,35,-.8,26,-1.8,17,-2.5,13,-1,7]);
  g.line('blood',7,2.4,4,2.2,7,1.3,10);g.line('blood',6,-.2,18,-.5,24,-1.3,28);
  g.line('blood',7,-1.5,36,-1.8,38,-1.7,41);g.line('blood',6,-1,52,-.3,57,.2,65);g.line('blood',7,.6,70,.4,74);
  g.seg('blood',6,2.4,69.2,2.8,70.9,.53,.62);g.seg('blood',5,-1.6,72,-2.2,72.7,.6,.46);
  g.poly('flesh',2,[-4,-3,0,-4,3,-3,5,-1,5.4,2,4.5,4,4.1,6,2.4,4,1,5,-1,4,-2,6,-2.5,3,-4,4,-5,1]);
  g.poly('blood',5,[-4,-1,-2,-3,1,-3.3,4,-1.8,4.5,1.5,2,3.4,-1,2.6,-3,3,-4.5,1]);
  g.poly('blood',2,[-2,-.8,-1,-2,2,-2,3,0,2,1.7,-.3,2,-2,.9]);
  g.poly('bone',5,[-2,-1,-1.8,-3,-.5,-2.7,.5,-4,2,-3.2,2.2,-1.3,.9,.4,-.7,.6]);g.line('bone',7,-1.5,-2.7,-.3,-2.2,.5,-3.3);
  g.line('blood',7,-4,-.7,-3.2,-1.8,-2.1,-2);g.seg('blood',5,4.2,6.5,4,9.3,.65,.38);
}
export function neck(p:Paint,y:number,width:number){
  const g=p.local((a,b)=>[a*width,y+b]);
  g.poly('blood',2,[-1,-.5,-.72,-1.8,.64,-1.8,1,.2,.73,5,1,10,.8,15,.6,9,.37,7,.28,16,-.03,20,.06,27,-.15,24,-.23,16,-.45,12,-.57,16,-.8,13,-.75,8,-1.1,5]);
  g.poly('blood',4.7,[-.89,-.6,.85,-.6,.78,4,.56,5.4,.52,9,.24,6,.13,13,-.03,18,-.16,11,-.45,9,-.62,10,-.59,5,-.92,3.4]);
  g.poly('blood',6,[-1,.6,-1.2,-2.3,-1.1,-4.3,-.78,-2.3,-.65,-2.2,-.61,-6,-.76,-8,-.59,-7.4,-.28,-4,-.28,-1.8,.05,-2.6,.23,-1.8,.59,-4.7,.67,-7,.83,-8.4,.78,-5,.98,-5.5,.85,-2.5,.69,-.8,1,-2,1,.9,.58,2,-.09,1.4,-.62,2.2]);
  g.seg('blood',6,-.82,-9.8,-.88,-10.4,.77,.5);g.seg('blood',7,1,-8.7,1.15,-9.8,.66,.4);g.line('blood',7,-.82,-1,-.63,-1.8,-.65,-4);
  g.poly('bone',5,[-.4,-1,-.35,-3.4,-.05,-3,.12,-3.9,.41,-3.1,.39,-1.3,.14,.35,-.15,.45]);g.line('bone',7,-.31,-3,-.1,-2.6,.13,-3.4);
  g.line('blood',6,-.56,3,-.44,5,-.5,7);g.line('blood',6,.06,8,.03,12,-.06,14);
}
export function socket(p:Paint,x:number,y:number,len:number,beast:boolean){
  const g=p.local((a,b)=>[x+a,y+b]);
  // Move away from the nasal bridge so the stream survives in profile even on the skull muzzle.
  g.poly('blood',3,[-2,-1,1.5,-1,2,1,.7,4,1.2,6,-.1,len*.7,1,len*.89,.4,len+1,-1,len+2,-1.3,len*.84,-2.3,len*.73,-1.7,len*.5,-2.7,5,-2,3,-3,1]);
  g.poly('blood',6,[-2,.5,1.7,-.4,.4,2.7,.8,4.3,-1,len*.61,-.7,len*.77,.3,len*.89,-.4,len,-1.5,len*.77,-1.7,len*.66,-1.1,5,-2.3,3.8]);
  g.poly('blood',4,[-3.4,-1.2,-.9,-2.7,1.6,-1.7,2.3,-.1,.8,2.2,-1.6,2.4,-3.6,.8]);
  g.poly('stone',0,[-2.9,-.6,-1.4,-1.8,.8,-1.1,1.4,-.2,.4,1.1,-1.7,1.3,-2.6,.5]);
  g.line('blood',7,-2.6,1.1,-1.3,1.8,-1.7,3.2);g.line('blood',7,-.65,len*.57,-.97,len*.69);
  g.seg('blood',5,beast?1.5:.4,len+2,beast?2:.9,len+3.4,.75,.44);
}
/** Light comes from upper left: keep the shadow mass and all socket voids intact. */
export function strike(buf:PixelBuffer,k:number,strong:boolean){
  const src=buf.clone(), reach=Math.max(1,Math.round(k*(strong?1.8:.85)));
  buf.map((c,x,y)=>{
    const band=rampOf(c);if(!band||band.index<2||band.ramp==='gold'&&band.index===7)return c;
    const neighbor=src.get(x-reach,y-reach),prev=neighbor?rampOf(neighbor):undefined;
    const rim=!neighbor,facet=prev&&prev.index+1<band.index;
    if(rim||(facet&&bayer4(x,y)<(strong?.72:.3)))return PAL.bone[strong?7:5]!;
    return c;
  });
}
