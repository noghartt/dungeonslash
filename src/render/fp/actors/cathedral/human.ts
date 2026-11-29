import type { Paint } from './paint';
export type Human='blood_cultist'|'executioner'|'vicar_sanguis';
const priest=(id:Human)=>id==='vicar_sanguis';
const butcher=(id:Human)=>id==='executioner';

export function legs(p:Paint,id:Human){
  for(const s of [-1,1]){
    const g=p.local((x,y)=>[s*x,y]);
    g.seg('stone',4,5,58,8,78,5,3.7);g.seg('rust',3,8,78,9,95,4.2,2.6);
    g.poly('stone',3,[5,91,11,90,12,95,16,97,16,99,5,99]);
    g.poly('stone',4,[6,92,9,92,10,94,14,97,10,97,8,95,6,95]);g.line('stone',6,10,97,14,97);g.line('rust',2,5,98,14.5,98);
    for(let i=0;i<3;i++)g.line('rust',5,6,83+i*3,11,82+i*3);
  }
}
function chain(p:Paint,x:number,y:number,X:number,Y:number,sag:number){
  const n=Math.ceil(Math.hypot(X-x,Y-y)/1.8);
  for(let i=0;i<n;i++){
    const t=i/n,u=(i+1)/n, a=x+(X-x)*t,b=y+(Y-y)*t+4*sag*t*(1-t),c=x+(X-x)*u,d=y+(Y-y)*u+4*sag*u*(1-u);
    p.seg('steel',3,a,b,c,d,.55);if(i%2===0)p.line('steel',6,a-.5,b,c-.4,d-.4);
  }
}
export function body(p:Paint,id:Human){
  const v=priest(id),e=butcher(id);
  if(e){
    p.poly('flesh',2,[-15,22,-6,17,-4,15,4,15,7,18,15,21,17,29,12,38,11,52,14,60,-12,60,-10,48,-14,37,-18,29]);
    for(const s of [-1,1]){
      const g=p.local((x,y)=>[s*x,y]);
      g.poly('flesh',3,[1,24,7,21,13,22,15,25,14,30,10,33,3,33,.5,31]);
      for(let i=0;i<3;i++)g.poly('flesh',2.7-i*.2,[1,35+i*4,6,34+i*4,8,35+i*4,6,38+i*4,1,38+i*4]);
      g.line('flesh',4,1,23,7,20,12,21);
    }
    // Old puckered floggings cross the unstrapped breast; a rough iron staple bridges each cut.
    for(const [x,y,len] of [[5,23,6],[8,24,5],[-8,34,4]] as const){
      p.line('flesh',1,x,y,x-.8,y+2,x-2.8,y+len-.6,x-2.5,y+len);
      p.line('flesh',4,x+.6,y+1,x-.3,y+2.8,x-2.2,y+len);
      if(p.k>1.1)for(let j=2;j<len;j+=2)p.line('rust',3,x-j*.42-.7,y+j-.5,x-j*.42+.7,y+j+.4);
    }
    for(let i=0;i<4;i++)p.line(i%2?'flesh':'blood',i%2?4:3,-12+i*1.8,25,-11+i*1.8,26,-8+i,30+i%2);
    p.poly('rust',2,[-12,18,-9,18,1,44,-2,48]);p.line('rust',5,-11,18,0,45);
  }else{
    p.poly(v?'stone':'blood',v?4:3,[-6,18,4,18,12,22,10,42,8,53,12,67,18,93,12,95,8,93,5,98,1,96,-5,98,-8,94,-14,96,-18,94,-11,63,-8,51,-12,36,-13,24],34);
    p.poly('blood',v?3:4,[-11,21,-5,18,4,18,11,22,12,29,8,39,4,46,-2,43,-6,44,-13,33],19);
    for(const s of [-1,1]){
      const g=p.local((x,y)=>[s*x,y]);
      if(v){g.poly('blood',4,[4,22,9,19,8,49,12,89,9,93,5,91,4,57],7);g.line('gold',4,8,24,6.8,48,10.5,89,9,91,6,89);
        for(let y=54;y<88;y+=5){const x=6+(y-54)*.08;g.line('gold',3,x-1,y+1,x,y,x+1,y+1,x,y+2,x-1,y+1);}}
      else {g.poly('blood',2,[7,56,12,72,15,94,10,92,8,94],9);g.line('blood',5,8,55,9,67,13,82);}
    }
    chain(p,-10,24,9,23,7);chain(p,-9,25,8,24,9);
    p.poly('gold',3,[-2,31,0,29,2,31,1,34,0,36,-1,34]);p.seg('blood',6,0,31,0,33,.7);
  }
  if(v){
    // The embroidered orphrey bears the cathedral's open eye beneath an arch of thorns.
    p.poly('stone',3,[-5,26,0,29,5,26,3,39,0,43,-3,39],12);
    p.line('rust',7,-4,28,-2,38,0,41,2,38,4,28);
    p.line('bone',4,-2.6,34,0,31.8,2.6,34,0,35.7,-2.6,34);p.seg('blood',6,0,33.3,0,34.8,.54);
    // Scalloped velvet cope, turned back to show its metal-thread lining.
    for(const side of [-1,1]){const g=p.local((x,y)=>[x*side,y]);
      g.poly('stone',4,[8,21,12,23,14,30,16,38,13,35,13,39,10,35,8,36,7,30],13);
      g.line('rust',6,8,34,10,33,12,36,12,33,15,36);
      g.line('blood',5,8,22,9,25,13,30);g.line('rust',6,9,22,10.5,25,13.5,28);
      for(let i=0;i<4;i++)g.line('rust',5,6+i*.36,54+8*i,7+i*.5,52+8*i,8+i*.5,54+8*i);
    }
    for(let i=0;i<5;i++)p.seg('gold',3,0,48+i*7,0,49+i*7,.65);
    for(let i=-2;i<=2;i++)p.line('stone',6,i*2.5,92+Math.abs(i),i*2.6+1,94+Math.abs(i));
  }else if(!e){
    // Wax from the vigil has hardened in the pleats. A votive stamped with a weeping eye hangs at the hip.
    for(let i=0;i<6;i++){const x=-10+i*.95,y=25+.5*i;
      p.seg('bone',3.6,x,y,x+.6,y+1.2+(i*3)%5,.68,.38);}
    chain(p,6,49,10,55,2);p.seg('rust',4,10,55,10,59,2,1.7);
    p.line('bone',5,8.7,56,10,55.5,11.3,56.6,10,57.4,8.7,56);
    for(let i=0;i<12;i++){const x=-13+2.35*i,y=91+(i*7)%4;
      p.poly('blood',1.4,[x,y-((i*3)%7),x+.9,y-1,x+1.7,y-.8,x+2,y+2,x,y+1]);}
    p.poly('blood',2,[-5,50,-1,49,-2,58,-6,71,-9,76,-8,69,-10,72,-8,61],11);
    p.line('rust',6,-4,51,-5,59,-8,68);p.line('blood',6,-15,93,-11,93.8,-8,92.1,-5,95,-3,94.7);
    for(let i=0;i<5;i++)p.line('flesh',3,-9-i*.55,66+i*2,-7.8-i*.55,65.8+i*2);
  }
  if(e){
    p.poly('rust',3,[-11,46,-6,45,7,46,11,45,13,64,15,86,9,88,6,86,1,89,-4,86,-10,88,-13,85,-11,64],17);
    p.poly('blood',2,[-7,67,-4,69,-2,65,1,69,1,74,5,76,6,85,2,87,-3,84,-7,86,-7,79,-9,75],14);
    p.poly('rust',2,[-10,54,-5,56,-6,68,-9,69,-11,66]);p.line('rust',5,-10,55,-6,56,-7,66,-9,67);
    for(let i=0;i<6;i++)p.line('rust',5,9+i*.45,62+i*3.4,9+i*.45,63+i*3.4);
    for(let i=0;i<5;i++)p.seg('blood',3,-6+i*2.4,72+i%3,-5.6+i*2.4,80+(i*5)%7,.82,.38);
    chain(p,-9,50,10,47,7);chain(p,-9,51,5,49,10);
  }
  if(!v){p.poly('rust',2,[-11,47,11,45,11,49,-10,52]);p.poly('steel',4,[-3,47,1,46,2,50,-2,51]);p.line('rust',1,-2,48,0,48,0,49);}
}
export function arm(p:Paint,id:Human,s:number,weapon=true,lower=false){
  const e=butcher(id),v=priest(id),g=p.local((x,y)=>[x*s,y]);
  const a=e?15:10,b=e?22:v?14:17,c=s<0?(e?24:18):e?19:13,Y=s<0?(e?46:v?53:47):55;
  if(s<0&&weapon){
    // The condemned hold their instruments outside the face silhouette.
    const k=g.local((x,y)=>[x*(e?1.27:1)+c,y*(e?1.12:1)+Y+(lower?12:0)]);
    k.seg(v?'steel':'rust',3,-2,e?20:v?43:8,3,e?-21:v?-15:-8,e?1.35:.9);
    if(e){k.poly('steel',4,[1,-23,5,-25,9,-24,12,-26,15,-30,16,-22,15,-17,13,-17,14,-15,11,-9,7,-7,6,-13,2,-16]);k.poly('blood',2,[12,-24,15,-29,16,-22,15,-17,13,-17,14,-15,10,-10,8,-9,10,-15]);k.line('steel',7,15,-28,16,-22,15,-18);k.poly('steel',3,[2,-22,6,-23,8,-22,12,-24,10,-21,6,-19,5,-16,2,-17]);k.line('steel',6,2,-22,6,-23,8,-22,11,-23);k.seg('rust',5,3,-19,3,-19,1);for(let i=0;i<3;i++)k.line('steel',4,7+i*1.6,-19+i*.3,9+i,-21+i*.3);}
    else if(v){k.poly('steel',4,[1,-15,3,-20,4,-23,6,-17,10,-19,10,-15,8,-11,5,-10,4,-12]);k.poly('blood',4,[7,-16,10,-18,9,-14,7,-12,7,-9]);chain(k,2,-12,6,-5,3);k.seg('gold',3,6,-5,6,-2,1,1.7);}
    else{k.poly('steel',5,[2,-8,5,-8,9,-12,10,-17,9,-21,6,-25,2,-27,7,-26,11,-23,13,-18,13,-14,11,-10,7,-7,3,-5]);k.line('blood',4,2,-27,7,-26,10,-24);}
  }
  const mat=e?'flesh':v?'stone':'blood';
  g.seg(mat,e?3:4,a,25,b,38,e?5.8:4,e?4.4:3.1);g.seg(mat,e?2:3,b,38,c,Y-2,e?4.2:3,e?2.4:3.7);
  if(!e){g.poly(mat,3,[a-3,21,a+2,21,b+3,33,b+4,39,b,37,b-3,38,a-3,29],13);g.line(v?'gold':'blood',v?3:5,a-1,22,b+2,35,b+3,37);}
  if(e){
    g.poly('flesh',3,[a-3,24,a-2,21,a+2,21,a+5,24,a+5,27,a+2,28,a,27]);
    g.poly('flesh',2,[a+1,30,a+4,28,b+1,33,b+1,36,b-1,38,b-3,37]);
    g.line('flesh',4,b-2,39,b,38,c-1,Y-7);g.line('flesh',1,b+2,37,b+.6,39,c+1,Y-6);
  }else{
    g.line(v?'rust':'blood',v?6:5,b-2,38,b+1,36,b+1.7,34);
    for(let i=0;i<3;i++)g.line(v?'rust':'blood',v?5:3,c-2+i*.5,Y-7-i,c+1,Y-8-i);
  }
  g.seg('rust',2,c,Y-6,c,Y-3,3,3);g.line('steel',4,c-2,Y-5,c+2,Y-6);
  g.seg('flesh',3,c,Y-2,c+.6,Y+1.3,2.1,2.2);
  for(let i=0;i<4;i++)g.seg('flesh',3.6-i*.25,c-1.4+i*.94,Y,c-.7+i*.87,Y+2.4+(s>0?2:0)-Math.abs(i-1)*.55,.55,.4);
}
export function head(p:Paint,id:Human,gouge:boolean){
  const v=priest(id),e=butcher(id),mat=e?'stone':'blood';
  if(!v){
    p.poly(mat,e?3:3.7,[-8,22,-6,15,-7,10,-6,5,-4,2,1,0,5,2,7,8,6,14,8,20,10,24,5,23,2,26,-2,23,-6,24],18);
    p.poly(mat,e?3:5,[-7,14,-6,7,-4,3,1,1,4,3,1,3,-2,6,-4,11,-5,15]);
    if(!e){p.poly('stone',gouge?3:1,[-5,12,-3,7,1,5,5,10,5,15,1,21,-3,18]);
      p.poly('bone',3,[-4,11,-1,9,3,9,4,12,3,16,.6,19,-2,17,-4,14]);
      for(let i=0;i<3;i++)p.line('flesh',2,-3+i*.5,13+i*1.6,.8,14+i*1.5,3-i*.6,13+i*1.6);
      for(let i=0;i<3;i++)p.seg('bone',4,-8+i*1.5,20+i%2,-8+i*1.5,23+(i*2)%5,.7,.32);
    }else{p.line('stone',6,0,2,-1,7,0,12,-.7,16,1,21);for(let i=0;i<5;i++)p.line('rust',5,-1,3+i*3,1,4+i*3);}
    if(e){p.poly('stone',4,[-5.6,9.2,-4,8,-1,9.5,-1,10.5,-3,9.8]);p.poly('stone',2,[-2,14,0,12,3,14,5,21,2,18]);}
    if(!e){
      if(gouge){p.line('blood',6,-6,13,-4.8,9,-1.3,5.4,.8,5.2);p.line('blood',5,4.5,8.4,5.7,11,5.2,14.5); }
      p.line('bone',5,-3.5,13,-.7,14,2.4,13.6);p.line('bone',5,-2.5,15.5,.3,16.2,2.2,15.2);p.line('blood',3,-2,13.5,-.8,14.4,-.2,17);}
    p.eye(-2.5,10.5,gouge);p.eye(2.6,10.1,false);
  }else{
    p.poly('blood',3,[-10,16,-4,19,4,18,9,15,7,22,1,26,-6,21]);
    p.poly('flesh',4,[-5,10,-2,8,4,9,5,13,3,18,1,21,-2,20,-4,17]);
    p.poly('flesh',2,[-4,15,-1,14,-3,17,-2,18]);p.poly('flesh',2,[1,13,2,16,-.8,16]);p.line('flesh',1,-1,18,2,17.6);
    p.poly('flesh',3,[-4.6,13.2,-2,14,-3.5,16.9,-4.6,15.5]);p.line('flesh',5,-2,18.5,-.5,19,1,18.8);p.line('flesh',4,-1,14.1,-1.6,15.8,-.4,16.2);
    p.eye(-2.7,12.4,gouge);p.eye(2.4,12,false);
    p.poly('blood',4,[-6,11,-6,5,-1,-1,4,1,6,5,5,10,0,9],11);
    p.line('gold',4,-5,9,-4,5,-1,0,3,4,4,8);p.line('gold',4,-5,10,0,8,5,9);p.seg('gold',4,0,3,0,7,.55);p.line('gold',4,-1.2,4.6,1.3,4.6);
  }
}
