import { describe,it,expect } from 'vitest';
import { VIEWMODEL_IDS,renderViewModel,type ViewModelOptions } from './index';
import { isOnPalette } from '../../pixel/palette';
const idle:ViewModelOptions={hand:'off',origin:'hunter',anim:'idle',tMs:0};
describe('first-person equipment',()=>{
  it.each(VIEWMODEL_IDS)('%s holds a stable integer cel and respects the frame',id=>{
    const a=renderViewModel(id,idle),b=renderViewModel(id,{...idle,tMs:93});
    expect(a.x).toBe(b.x);expect(a.y).toBe(b.y);expect(a.buf.data.every((v,i)=>v===b.buf.data[i]&&isOnPalette(v))).toBe(true);
    expect(a.buf.h).toBeGreaterThan(80);expect(a.y+a.buf.h).toBeLessThanOrEqual(270);expect(a.x+a.buf.w).toBeLessThanOrEqual(480);
    if(a.emissive)expect(a.emissive.length).toBe(a.buf.data.length);
  });
  it('switches off the fire but keeps the silhouette readable in darkness',()=>{const a=renderViewModel('torch',{...idle,light:0});expect(a.emissive?.some(Boolean)).toBe(false);expect(a.buf.bounds()).toBeDefined();});
  it('extinguishes the room flash before recoil finishes',()=>{const f=(tMs:number)=>renderViewModel('flintlock_pistol',{...idle,anim:'shoot',tMs});expect(f(0).flash?.intensity).toBe(1);expect(f(150).flash).toBeDefined();expect(f(160).flash).toBeUndefined();});
});
