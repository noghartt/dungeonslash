import { Pen, c } from './engrave';
import type { RampName } from '../../pixel/palette';
export type Origin='templar'|'hunter'|'gravedigger'|'occultist';
export function sleeve(p:Pen,o:Origin){
  const fabric:RampName=o==='templar'?'bone':o==='occultist'?'violet':o==='hunter'?'stone':'rust';
  p.poly((x,y)=>c(fabric, (o==='templar'?4.3:3.1)+1.05*Math.sin((x-.29*y)*.23+.8*Math.sin(y*.034))+.24*Math.sin((x-y)*.8)), -12,6,11,3,24,22,29,24,29,32,49,54,145,240,67,240,-11,40,-9,32,-15,20);
  for(let j=0;j<4;j++){const y=30+j*10;p.line(c(fabric,2),-9+j*3,y,-1+j*3,y+8,11+j*3,y+12);}
  if(o==='gravedigger'){
    // Rolled canvas seam, with a double row of loose, waxed thread.
    p.facet('rust',2,7,73,52,62,55,68,52,73,11,85,7,81);p.line(c('rust',5),8,75,31,70,53,64);
    for(let i=0;i<9;i++)p.line(c('bone',3),10+5*i,79-i*1.4,12+5*i,78-i*1.4);
    p.facet('sick',2,-4,40,8,36,22,53,3,60);for(let j=0;j<5;j++)p.line(c('bone',3),-4+j,40+j*4,-1+j,39+j*4);}
  if(o==='templar'){p.poly((x,y)=>c('steel',(x+(y>>1)*2)%4===0&&y%3!==0?6:y%3===0?1:3),-14,11,10,4,25,22,22,28,0,42,-8,37);}
  p.facet('rust',2,-16,12,10,2,19,14,-5,29,-13,27);p.line(c('rust',6),-12,24,-4,26,17,13);for(const x of [-8,0,8])p.rivet(x,19-x*.48);
}
export function grasp(p:Pen,o:Origin){
  const leather:RampName=o==='templar'?'steel':o==='hunter'?'stone':o==='occultist'?'bone':'stone';
  // The heel of the hand lies beyond the shaft; curled digits foreshorten
  // towards the pinky, with the thumb crossing the proximal index joint.
  p.poly((x,y)=>c(leather,2+1.2*Math.sin(x*.18+y*.09)), -15,-8,-9,-17,2,-18,12,-11,17,1,13,12,-1,21,-12,14,-17,3);
  for(let j=0;j<4;j++){const x=-12+j*2, y=-12+j*6, len=19-j*2;
    const skin:RampName=o==='gravedigger'||(o==='occultist'&&j===0)?'flesh':leather;
    p.poly((u,v)=>c(skin,v<y+1?4:v>y+3?1:u>x+len-5?2:3),x,y+2,x+3,y-1,x+len-3,y-3,x+len,y-1,x+len+1,y+2,x+6,y+6,x+1,y+5);
    p.line(c(skin,5),x+2,y+1,x+6,y-1);p.line(c(skin,2),x+8,y-1,x+9,y+1);
    if(o==='templar'){p.facet('steel',4,x+4,y+1,x+8,y-2,x+12,y-2,x+12,y+1,x+7,y+3);p.line(c('steel',6),x+5,y,x+8,y-2,x+10,y-2);p.dot(x+10,y+1,c('steel',2));}
    if(o==='occultist')p.line(c('bone',2),x+5,y,x+8,y+4);
  }
  p.facet(leather,3,14,8,8,10,4,2,-4,-4,-6,-10,-2,-14,4,-12,8,-7,14,-4,17,2);
  p.facet(o==='gravedigger'?'flesh':leather,4,-5,-8,-5,-12,-2,-14,3,-12,6,-8,4,-5,0,-4);
  if(o==='templar'){p.line(c('steel',7),-3,-11,0,-12,4,-9);p.line(c('steel',2),3,-5,7,-9);p.dot(6,-5,c('gold',4));}
  p.line(c(leather,5),5,-6,9,-4,13,0);p.line(c(leather,1),6,1,10,4,11,7);
}
