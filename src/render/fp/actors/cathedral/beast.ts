import { noise3 } from '../../../pixel/prng';
import type { Paint } from './paint';

/** Interlocking, wind-swept guard hair. Fewer, larger locks on the distant cast. */
function pelt(p:Paint,x:number,y:number,w:number,h:number,light:number,seed:number){
  const n=Math.round(w*(p.k>1.4?1:.55));
  for(let i=0;i<n;i++){
    const u=noise3(i,4,seed),v=noise3(i,9,seed),a=x+w*u,b=y+h*v,len=2.4+v*2.6;
    p.poly('stone',light+.7-u,[a-1.7,b,a-.4,b-1.4,a+1,b-.5,a+1.5,b+2,a+2.8,b+len,a+.4,b+len-1,a-1,b+1]);
  }
}
export function legs(p:Paint){
  for(const s of [-1,1]){const g=p.local((x,y)=>[s*x,y]);
    g.seg('stone',4,7,56,14,70,7.3,5.3);g.seg('blood',3,14,70,10,84,4.6,2.7);
    g.poly('stone',4,[12,66,18,68,17,73,14,79,11,85,8,84,10,77,10,72]);
    g.seg('stone',4,10,84,15,94,2.9,2);g.seg('stone',4,15,94,19,97,2.5,2.3);
    for(let i=0;i<3;i++){g.seg('stone',5,14+i*1.7,95,15+i*2.5,98-i*.5,1.4,.9);g.poly('bone',4,[15+i*2.5,97-i*.5,16+i*2.5,97-i*.5,17+i*2.5,99-i*.4,15+i*2.5,98.8-i*.4]);}
    pelt(g,9,65,6,6,5,32);
    g.poly('stone',5,[11,80,14,74,16,72,14,78,11,84,10,85]);
    g.line('flesh',2,10,85,11,86,13,91,15,93);g.line('stone',6,11,85,12,86,13,89);
    for(let i=0;i<3;i++)g.line('flesh',2,14+i*1.5,94+i%2,16+i*1.8,96);
  }
}
export function body(p:Paint){
  p.poly('stone',4,[-22,22,-20,17,-14,13,-7,14,2,13,8,14,17,16,22,23,21,34,15,43,10,53,10,59,14,66,8,65,6,71,2,65,-4,66,-7,70,-11,59,-9,52,-17,43,-22,31],15);
  for(const s of [-1,1]){const g=p.local((x,y)=>[s*x,y]);
    pelt(g,10,18,9,13,s===-1?5:3,40);
    g.poly('blood',2,[2,32,8,27,16,27,17,31,13,41,8,48,4,52,1,45],15);
    for(let i=0;i<6;i++){
      const broken=s===1&&(i===2||i===3),y=31+i*3.1+.55*Math.sin(i*2+s),end=16-i*1.45-(broken?4:0);
      g.poly('bone',3.5,[2,y+1,5,y+2,end-2,y-1,end,y-4,end-.2,y-.5,end-2,y+1,6,y+4,2,y+3]);g.line('bone',5,3,y+1.5,6,y+2.3,end-2,y-.8);
    }
    g.poly('blood',3,[1,51,6,47,10,43,8,49,4,55,2,59],8);
  }
  p.seg('bone',3,0,32,1,48,1.9,.85);
  for(let i=0;i<7;i++)p.line(i%3?'bone':'blood',i%3?2:4,-1+i*.11,33.4+i*2.1,.1+i*.11,34+i*2.1,1.3,33.7+i*2.1);
  for(let i=0;i<4;i++)p.seg('blood',5,7+i,38+i%3,5+i*1.2,42+(i*3)%4,.69,.3);
  p.poly('flesh',2,[-10,46,-8,45,-4,50,-2,50,-2,53,-6,51]);
  p.poly('blood',3,[-11,52,1,54,10,50,11,54,4,58,10,63,9,73,6,68,7,80,3,76,1,68,-3,73,-3,63,-8,67,-7,60,-11,61],24);
  p.line('gold',3,-11,53,-4,55,2,55,10,51);p.line('gold',3,4,59,6,66,7,75);
  p.poly('blood',3,[-22,21,-19,16,-14,15,-9,18,-5,25,-9,25,-11,28,-11,24,-15,28,-15,24,-19,29,-17,23,-23,26],17);
  p.line('gold',4,-21,22,-17,19,-13,19,-8,23);
}
export function arm(p:Paint,s:number){const g=p.local((x,y)=>[s*x,y+(s<0?Math.max(0,y-25)*-.12:0)]);
  g.seg('stone',4,18,24,29,43,7,4);g.seg('blood',3,28,44,33,65,4.5,2.6);
  g.poly('stone',4,[25,38,31,40,33,43,33,50,35,56,33,55,34,64,30,60,28,50,25,47]);
  // The shoulder mantle fans into a spiky silhouette; long tendons cross the exposed forearm.
  g.poly('stone',4,[12,21,16,17,19,16,22,18,26,18,24,20,28,22,25,22,29,27,26,26,28,32,24,29,24,32,19,27,16,27],16);
  pelt(g,15,19,8,5,5.8,20);pelt(g,26,40,4,7,5,91);
  g.poly('stone',5,[21,29,24,27,25,29,27,35,29,39,27,38,24,33]);
  g.poly('blood',3,[26,43,27,41,29,44,29,49,31,57,29,52]);g.line('flesh',3,27,43,28,46,28.5,49);
  g.line('stone',6,24,31,25,33,27,36);
  if(s<0){g.poly('blood',3,[13,20,17,16,20,16,24,19,20,18,25,22,22,22,23,25,19,22,16,22,18,26,14,23],12);g.line('gold',3,14,20,17,18,19,18,22,20);}
  g.line('flesh',2,26,44,28,48,30,58,32,64);g.seg('flesh',2,33,64,35,69,2.9,3.2);
  for(let i=0;i<4;i++){const x=31.3+i*1.9,y=73+Math.sin(i)*2;
    g.seg('flesh',2.5,32+i*1.5,68,x,y,1.15,.85);g.poly('bone',4,[x-.75,y-.5,x+.8,y-.3,x+1,y+2,x-.3,y+4.2,x-1.5,y+4.8,x-.5,y+2]);}
  g.seg('flesh',2,32,66,29,70,1.6,.9);g.line('bone',5,29,70,28,72,29,74);
}
export function head(p:Paint,gouge:boolean){
  for(const s of [-1,1]){const g=p.local((x,y)=>[s*x,y]);
    g.poly('stone',4,[3,14,6,6,12,0,11,4,12,3,10,12,7,16]);g.poly('flesh',2,[6,12,8,7,11,3,9,11]);}
  p.poly('stone',4,[-11,13,-8,8,-3,6,3,6,8,9,11,15,10,17,13,22,9,21,11,26,6,23,7,28,1,23,-6,26,-5,22,-11,24,-9,20,-13,21],17);
  p.poly('bone',4,[-8,14,-6,10,-3,9,2,9,6,12,8,16,6,20,2,22,-1,26,-5,26,-7,22,-6,18,-9,19]);
  p.poly('stone',0,[-7,19,-4,21,1,19,4,17,3,22,-1,28,-4,29,-7,26]);
  p.poly('bone',3,[-6,25,-3,27,0,26,4,20,4,23,0,29,-3,31,-6,29]);
  for(let i=0;i<5;i++){const x=-6+i*1.9,y=21-i*.8;p.poly('bone',5,[x,y,x+1.6,y-.7,x+.4,y+(i%3===0?4:2)]);}
  p.poly('bone',5,[-3,13,1,13,2,16,-2,20,-4,23,-8,23,-9,21,-7,18]);
  p.poly('stone',1,[-8,20,-5,20,-4,21,-6,23,-8,23,-9,21]);
  for(const s of [-1,1]){p.eye(s*4.5,14,gouge&&s===-1);p.eye(s*6.6,12,false);p.eye(s*3.2,11,false);}
  // Fractures and planes describe a nasal bridge, zygomatic arch and lower row of fangs.
  p.poly('bone',2,[-2,13,-.9,12.5,1.3,14,1.2,16,-2.1,20,-4.3,20.4,-2.2,18,.3,15.4]);
  p.line('bone',3,-6,12.8,-5.2,11.8,-6,10.8,-5,10);p.line('bone',6,-1,10,-1.5,11.5,-.5,12.4);
  p.poly('blood',3,[2,20,3.8,18.8,3,22,1,25,-2,27,-4.2,27.5,-2.5,25.8,.7,23]);
  for(let i=0;i<4;i++){const x=-4.6+i*1.8,y=27.2-i*.9;p.poly('bone',5,[x,y,x+.15,y-1.8-i%2,x+1.35,y-1]);}
  p.poly('bone',6,[-5.3,22,-3.6,21.4,-3.9,24,-4.8,25.4]);
  p.line('bone',2,-5.7,28,-3,28.8,-1.7,28);p.line('bone',7,-6,18,-4,16,-3.5,14);p.line('bone',6,-2,10,0,9,2,10);
}
