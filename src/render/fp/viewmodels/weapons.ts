import { c, ferrule, Pen, wood } from './engrave';
import { noise3, valueNoise2 } from '../../pixel/prng';

export function sword(p:Pen){
  p.poly(wood,-5,-21,5,-21,6,25,-6,25);
  for(let y=-17;y<22;y+=5){p.line(c('rust',1),-5,y+4,5,y);p.line(c('rust',6),-5,y+3,4,y-1);}
  ferrule(p,20,6,3);
  p.facet('steel',4,-6,22,4,22,10,29,4,36,-3,38,-10,30);
  p.facet('steel',6,-6,23,0,22,-2,36,-9,29);p.rivet(1,29);
  // Long double-ground blade; the central fuller stops before the reinforced ricasso.
  p.poly((u,v)=>c('steel',u< -5?7:(u<0?5:3)+.75*Math.sin(v*.108+u*.42)),0,-154,7,-128,11,-44,8,-36,10,-24,-10,-24,-9,-41,-6,-125);
  p.line(c('steel',8),0,-154,-5,-123,-8,-65);p.line(c('steel',6),8,-86,10,-44,7,-36);
  p.facet('steel',2,0,-132,3,-113,4,-50,1,-43,-2,-51,-2,-116);
  p.line(c('steel',6),1,-130,3,-111,4,-51,1,-43);
  for(let y=-109;y< -51;y+=11){p.line(c('bone',3),0,y-2,2,y,0,y+3);p.dot(-1,y+1,c('rust',3));}
  for(const s of [-1,1]){ // Swept fleur-de-lis quillons, turned-over tips.
    const q=(k:number,...v:number[])=>p.poly(k,...v.map((n,i)=>i%2?n:n*s));
    q(c('steel',3),0,-25,11,-27,22,-24,29,-29,31,-39,35,-33,34,-25,28,-18,18,-18,8,-21,0,-15);
    p.line(c('steel',7),3*s,-25,11*s,-26,22*s,-23,29*s,-28,31*s,-36);
    p.line(c('gold',3),11*s,-23,23*s,-20,31*s,-26);p.rivet(18*s,-22);
  }
  p.facet('gold',3,-9,-27,0,-41,9,-27,4,-17,-4,-17);p.facet('blood',4,-5,-27,0,-35,4,-27,0,-21);p.line(c('blood',7),-3,-28,0,-33);p.facet('blood',2,1,-31,3,-27,0,-22,-1,-25);p.dot(-2,-29,c('bone',6));p.line(c('bone',5),-8,-27,-3,-34);
}
export function shovel(p:Pen){
  p.poly(wood,-6,-130,5,-131,8,42,-7,42);p.line(c('rust',7),-4,-91,-3,-57,-4,-39);
  // Curved forged blade, flaked oxide, chipped cutting edge and a pressed median rib.
  const blade=[-26,-157,-19,-172,-8,-184,0,-192,12,-182,23,-167,28,-150,24,-124,17,-121,8,-125,-8,-123,-21,-119,-25,-126];
  p.poly((x,y)=>{const n=valueNoise2(x/5,y/6,59)+.32*noise3(x,y,91);const ridge=1-Math.min(1,Math.abs(x+2)/21);if(n>.72 || (y< -162&&n>.43))return c('rust',1+4*n);if(x>12&&y< -132&&valueNoise2(x/4,y/10,5)>.47)return c('blood',2+n*3);return c('steel',1+ridge*2+(x< -8?2:0)+n);},...blade);
  p.line(c('steel',6),-25,-155,-19,-171,-9,-181);p.line(c('bone',4),-7,-184,0,-191,4,-187);
  p.line(c('steel',3),-21,-123,-17,-126,-8,-128);p.line(c('steel',6),7,-126,16,-124,24,-128);
  p.facet('steel',3,-6,-101,-6,-127,-2,-160,1,-174,5,-131,7,-105);p.line(c('steel',5),-5,-109,-4,-131,0,-162);p.rivet(1,-122);p.rivet(0,-112);ferrule(p,-104,7,4);
  for(let y=16;y<38;y+=4)p.line(c('rust',1),-6,y+2,6,y);
}
export function pistol(p:Pen,shot:number){
  // Octagonal barrel points away; the stock curves back into a bird's-head butt.
  p.poly(wood,-9,-103,7,-103,16,-34,13,-16,6,-2,9,12,18,24,15,33,4,36,-10,25,-17,9,-17,-7,-11,-24);
  p.facet('steel',2,-8,-107,5,-108,12,-32,9,-24,-10,-24,-13,-33);
  p.facet('steel',5,-7,-106,-2,-105,-1,-32,-7,-29,-10,-33);p.facet('steel',4,-2,-105,3,-106,9,-33,-1,-32);
  // A raised sight, longitudinal flute and acid-etched vine on the exposed flat.
  p.facet('steel',3,-5,-109,-3,-115,0,-115,1,-108);p.dot(-3,-114,c('steel',7));
  p.line(c('steel',3),-5,-101,-6,-42);p.line(c('steel',6),-4,-100,-5,-69);
  for(let y=-87;y<-44;y+=11){p.line(c('steel',2),0,y,3,y+3,1,y+5);p.dot(0,y+6,c('bone',4));}
  p.line(c('steel',7),-7,-104,-10,-45);p.line(c('gold',3),4,-98,9,-41);
  p.facet('steel',1,-9,-107,-6,-110,3,-110,6,-107,3,-103,-6,-103);p.line(c('steel',7),-9,-107,-6,-110,3,-110);
  for(const y of [-95,-65,-38]){const w=y===-95?8:10;p.facet('gold',3,-w,y,w-1,y-2,w,y+1,-w,y+3);p.line(c('bone',5),-w,y,-2,y-1);}
  p.poly(wood,7,-95,10,-92,18,-40,19,-30,13,-22,10,-31);p.line(c('rust',6),10,-80,15,-49,16,-33);p.facet('gold',3,8,-83,12,-84,13,-80,9,-79);
  p.facet('gold',2,-11,-39,0,-41,7,-29,6,-17,1,-13,-12,-20);p.line(c('bone',4),-11,-38,-1,-40,5,-30);p.rivet(1,-22);
  // S-shaped cock and the pale wedge of flint gripped between its jaws.
  p.facet('steel',3,-9,-24,-13,-28,-15,-38,-22,-42,-22,-49,-16,-52,-14,-48,-15,-44,-8,-40,-5,-32);
  p.line(c('steel',7),-20,-48,-17,-50,-16,-45,-10,-40,-7,-32);p.facet('bone',4,-20,-50,-26,-52,-27,-58,-18,-56,-14,-52);p.rivet(-9,-28);
  p.line(c('gold',4),10,-25,19,-19,21,-10,17,-3,9,-2);p.line(c('steel',5),12,-21,16,-15,14,-11);
  p.facet('gold',3,5,27,16,22,19,25,17,33,6,37,-3,34);p.rivet(12,30);
  if(shot>=0&&shot<4){for(let i=0;i<6;i++){const y=-113-i*4-shot*5,x=Math.sin(i*.9+shot)*6+i; const pt=p.pt(x,y);p.b.fillCircle(...pt,2+i/2,(a,b)=>(a+b)%3===0?0:c('stone',4+i%3));}
    if(shot<2){p.facet('gold',5,-5,-109,-17,-124,-9,-120,-14,-138,-4,-129,0,-151+shot*9,5,-127,15,-138,9,-120,17,-124,6,-109);p.facet('gold',7,-4,-110,-8,-125,-1,-120,0,-135,5,-115,3,-109);p.facet('bone',7,-2,-111,0,-125,2,-114,2,-110);}}
}
