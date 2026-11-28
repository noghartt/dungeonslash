import { Pen, c, wood, ferrule } from './engrave';
import { noise3 } from '../../pixel/prng';

function flame(p:Pen,x:number,y:number,h:number,w:number,t:number){
  // Pinched turbulent flame envelope. The centre is displaced at each height,
  // with a narrower, hotter tongue displaced independently inside it.
  for(let j=0;j<h;j++){const z=j/h, bend=w*z*(.64*Math.sin(z*9+t*.73)+.39*Math.sin(t*.42+z*5)), r=w*Math.pow(1-z,.8)*Math.min(1,.52+z*4)*(1+.16*Math.sin(z*17+t*.7));
    for(let i=Math.ceil(bend-r);i<=bend+r;i++){const d=Math.abs(i-bend)/Math.max(.5,r);p.dot(x+i,y-j,c('gold',3+(1-d)*3.2+(1-z)*1.2));}}
}
export function torch(p:Pen,t:number,lit:boolean){
  p.poly(wood,-6,33,-6,-83,7,-86,6,33);ferrule(p,-65,7,4);
  p.facet('rust',1,-7,-69,-13,-83,-15,-97,-9,-106,8,-108,15,-100,13,-86,7,-69);
  for(let i=0;i<6;i++){const y=-103+i*5,w=13-Math.abs(i-2);p.poly((x,v)=>c('rust',2+(x<0?1:0)+.7*Math.sin(x*.42+v*.11)), -w,y+1,w-2,y-4,w,y,-w+2,y+6);p.line(c(i<2&&lit?'gold':'bone',i<2&&lit?4:2),-w+1,y+1,-4,y-1,2,y-1);}
  if(lit){flame(p,0,-98,43+Math.round(3*Math.cos(t)),12,t);flame(p,8,-98,25,5,t+4);for(let i=0;i<5;i++){const h=(i*13+t*3)%47;p.dot(5+Math.sin(h*.13+i)*8,-114-h,c('gold',4+i%3));}}
}
export function lantern(p:Pen,t:number,lit:boolean){
  // The bail is behind the hand/hook, separate from the hood and vent slots.
  for(let i=0;i<3;i++){const a:number[]=[];for(let j=0;j<=20;j++){const k=j*Math.PI/10;a.push((15-i)*Math.sin(k),9+(22-i)*Math.cos(k));}p.line(c('steel',i===1?5:2),...a);}
  p.facet('steel',3,-4,24,4,24,7,32,14,35,24,44,26,48,-25,48,-24,44,-11,34,-5,31);
  p.line(c('steel',6),-24,44,-10,34,-4,33);p.line(c('gold',3),-19,43,0,39,20,43);
  for(let x=-12;x<=12;x+=5)p.line(c('steel',0),x,41-Math.abs(x)*-.15,x+1,44);
  p.poly((x,y)=>lit? c('gold',x< -11?3:x>10?2:4+Math.cos(y*.12+x*.23)*.6):c('teal',2),-23,48,24,48,18,88,0,94,-17,88);
  if(lit)flame(p,0,86,29,7,t);
  for(const x of [-22,-12,11,23]){const end=x*.76;p.facet('steel',2,x-1,47,x+2,47,end+2,90,end-1,91);p.line(c('steel',5),x-1,48,end-1,87);}
  for(const s of [-1,1]){p.line(c('rust',2),s*10,73,0,59,s*9,48);p.line(c('gold',4),s*8,76,0,87);}
  p.facet('steel',3,-20,86,0,90,20,86,22,91,15,96,3,100,-1,106,-5,100,-16,96,-22,92);p.line(c('bone',4),-21,88,-2,93,17,89);p.rivet(0,96);
}
export function tome(p:Pen,t:number,cast:boolean){
  // Each leaf is laid out in manuscript space and projected into the book's
  // splayed covers. Diagonal foreshortening increases towards the far edge.
  for(const side of [-1,1]){
    const pt=(u:number,v:number):[number,number]=>[side*(u*(.78+.22*v)+3*(1-v)), -79+v*70-(1-v)*u*.25-v*u*.16-4*Math.sin(Math.PI*u/54)];
    const facet=(k:number,...a:number[])=>{const q:number[]=[];for(let i=0;i<a.length;i+=2)q.push(...pt(a[i]!,a[i+1]!));p.poly(k,...q);};
    const stroke=(k:number,...a:number[])=>{const q:number[]=[];for(let i=0;i<a.length;i+=2)q.push(...pt(a[i]!,a[i+1]!));p.line(k,...q);};
    facet(c('rust',3),0,-.09,60,-.09,64,1.09,2,1.12,-2,1.06);stroke(c('gold',3),5,1.07,60,1.03,57,-.06);
    for(let j=5;j>=0;j--){const d=j*.012;facet(c('bone',j>0?(j%2?2:4):side===1?5:6),0,d,24,-.05+d,54,-.015+d,56,1+d,23,.96+d,0,1+d);}
    for(const u of [7,46])for(const v of [.08,.86]){stroke(c('gold',3),u,v,u+3,v+.024,u+1,v+.045,u-1,v+.024,u,v);}
    stroke(c('rust',4),5,.94,5,.06,22,.012,49,.04,51,.91,24,.88,5,.94);
    // A rubricated initial and the vesica of an illuminated eye in rays.
    if(side===-1){facet(c('blood',3),10,.11,23,.085,23,.28,10,.31);stroke(c('bone',5),12,.27,15,.15,21,.24,19,.13);}
    for(let j=0;j<11;j++){const v=.14+j*.065;for(let x=9;x<46;){const n=2+Math.floor(noise3(x,j,44)*8);if(!(side===-1&&j<3&&x<25)&&!(side===1&&j>=2&&j<=8))stroke(c(j===0?'blood':'bone',j===0?3:2),x,v,x+n,v-.009);x+=n+2;}}
    if(side===1){stroke(c('violet',5),9,.51,18,.42,30,.36,44,.47,31,.57,20,.59,9,.51);facet(c('violet',6),20,.48,27,.39,33,.47,28,.56);stroke(c('violet',2),27,.43,26,.51);for(let i=0;i<9;i++){const a=i*2.4;stroke(c('rust',4),27+Math.cos(a)*13,.48+Math.sin(a)*.13,27+Math.cos(a)*18,.48+Math.sin(a)*.19);}}
    for(const v of [.03,.89]){facet(c('gold',3),50,v,59,v-.015,59,v+.13,53,v+.1);p.rivet(...pt(55,v+.035));}
  }
  p.facet('blood',4,1,-12,7,-13,12,5,8,3,6,9);
  if(cast){const z=Math.sin(Math.PI*(t%6)/6),edge=6+34*Math.cos(t*.7);p.facet('bone',5,0,-78,edge,-89-25*z,edge+2,-17-28*z,0,-10);p.line(c('bone',7),0,-78,edge,-89-25*z,edge+2,-17-28*z);
    for(let j=0;j<10;j++){const y=-70+j*5;p.line(c(j===0?'blood':'bone',3),edge*.17,y-2-4*z,edge*(.66+.12*Math.sin(j*8)),y-8-18*z);}
    for(let i=0;i<4;i++){const x=-14+i*10+4*Math.sin(t+i),y=-79-(i*11+t*7)%48;p.line(c('violet',6),x,y,x+3,y-4,x+5,y,x+2,y+4,x,y);p.line(c('violet',4),x+2,y-7,x+2,y-4);}}
}
