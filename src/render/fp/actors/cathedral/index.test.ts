import { describe, expect, it } from 'vitest';
import { FP_FOCAL, RANK_PX_PER_UNIT } from '../../types';
import { isOnPalette, PAL } from '../../../pixel/palette';
import { enemyIds, enemyStates, renderFpEnemy, renderFpGib, type Rank } from './index';

describe.each(enemyIds)('%s cathedral cast', id=>{
  it('rasterizes each injury in palette at its own projection density',()=>{
    for(const rank of [0,1,2,3] as Rank[]){
      const idle=renderFpEnemy(id,{rank,state:'idle',tMs:0});
      expect(idle.pxPerUnit).toBe(rank===0&&id==='vicar_sanguis_beast'?FP_FOCAL/2:RANK_PX_PER_UNIT[rank]);
      const poses=new Set<string>();
      for(const state of enemyStates){
        const s=renderFpEnemy(id,{rank,state,tMs:0});
        expect(s.buf.data.every(isOnPalette)).toBe(true);
        expect(s.emissive?.length).toBe(s.buf.data.length);
        if(state==='decapitated')expect(s.oy).toBeLessThan(idle.oy);
        if(state==='dead')expect(s.buf.w).toBeGreaterThan(s.buf.h*1.5);
        let hash=0; for(const c of s.buf.data) hash=Math.imul(hash,31)^c;
        poses.add(`${s.buf.w},${s.buf.h},${hash}`);
      }
      expect(poses.size).toBe(6);
      expect(renderFpEnemy(id,{rank,state:'idle',tMs:1290})).toBe(idle);
    }
  });
  it('steps from a strong impact rim to its weaker recoil frame',()=>{
    const hit=(tMs:number)=>renderFpEnemy(id,{rank:0,state:'hit',tMs});
    const bright=(tMs:number)=>hit(tMs).buf.data.filter(c=>c===PAL.bone[7]).length;
    expect(hit(99)).toBe(hit(0));expect(hit(100)).not.toBe(hit(0));expect(hit(200)).toBe(hit(0));
    expect(bright(0)).toBeGreaterThan(bright(100));
  });
  it('supplies detached heads and hands through a whole revolution',()=>{
    for(const part of ['head','arm'] as const){
      const g=renderFpGib(id,part,2,0);
      expect(g.buf.bounds()).toBeDefined();
      expect(renderFpGib(id,part,2,8)).toBe(g);
      for(let rot=1;rot<8;rot++)expect(renderFpGib(id,part,2,rot).buf.data.some(Boolean)).toBe(true);
    }
  });
});
