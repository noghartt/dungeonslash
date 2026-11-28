import { PixelBuffer } from '../../../pixel/buffer';
import { putBuffer } from '../../../pixel/canvas';
import { ramp } from '../../../pixel/palette';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import { enemyIds,enemyStates,renderFpEnemy,type Rank } from './index';

export const fpCatalogEntries:GalleryEntry[]=enemyIds.flatMap(id=>{
  const beast=id==='vicar_sanguis_beast',h=beast?272:240;
  return [...enemyStates.map(state=>({state,single:false})),{state:'idle' as const,single:true}].map(({state,single})=>{
    const w=single?(beast?224:184):(beast?624:520);
    return {group:'enemies',id:`${id}_${state}${single?'_rank_1':''}`,w,h,scale:single?3:2,animated:state==='idle',draw(ctx,tMs){
      const out=new PixelBuffer(w,h).clear(ramp('stone',3));out.fillRect(0,h-8,w,8,ramp('stone',1));
      const ranks:Rank[]=single?[0]:[0,1,2,3];
      for(const rank of ranks){const s=renderFpEnemy(id,{rank,state,tMs}),x=single?w*(id==='executioner'?.62:.52):(beast?[116,311,454,566]:[108,269,381,465])[rank]!;
        out.blit(s.buf,x-s.ox,h-8-s.oy);}
      putBuffer(ctx,out);
    }};
  });
});
