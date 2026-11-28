import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { ramp } from '../../pixel/palette';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { FP_H, FP_W, HORIZON_Y } from '../types';
import { renderViewModel, VIEWMODEL_IDS, VIEWMODEL_LOADOUTS, type Origin, type ViewModelAnim, type ViewModelId } from './index';
const group='viewmodels';
const showcase:Record<ViewModelId,Origin>={longsword:'templar',gravedigger_shovel:'gravedigger',flintlock_pistol:'hunter',grimoire_catalyst:'occultist',torch:'templar',lantern:'hunter'};
function plate(){const b=new PixelBuffer(FP_W,FP_H).clear(ramp('stone',1));return b.hline(0,FP_W-1,HORIZON_Y,ramp('stone',3));}
function model(b:PixelBuffer,id:ViewModelId,origin:Origin,hand:'main'|'off',anim:ViewModelAnim,tMs:number){const f=renderViewModel(id,{origin,hand,anim,tMs});b.blit(f.buf,f.x,f.y);}
function item(b:PixelBuffer,id:ViewModelId,anim:ViewModelAnim,t:number){model(b,id,showcase[id],id==='longsword'||id==='gravedigger_shovel'?'main':'off',anim,t);}
const entries:GalleryEntry[]=VIEWMODEL_IDS.map(id=>({group,id,w:FP_W,h:FP_H,scale:2,animated:true,draw(ctx,t){const b=plate();item(b,id,'idle',t);putBuffer(ctx,b);}}));
for(const origin of Object.keys(VIEWMODEL_LOADOUTS) as Origin[]){entries.push({group,id:`loadout_${origin}`,w:FP_W,h:FP_H,scale:2,animated:true,draw(ctx,t){const b=plate();for(const hand of ['off','main'] as const){const id=VIEWMODEL_LOADOUTS[origin][hand];if(id)model(b,id,origin,hand,'idle',t);}putBuffer(ctx,b);}});}
for(const [id,anim] of [['longsword','attack'],['gravedigger_shovel','attack'],['flintlock_pistol','shoot'],['grimoire_catalyst','cast']] as const){entries.push({group,id:`${id}_${anim}`,w:168*7,h:118,scale:1,draw(ctx){const strip=new PixelBuffer(168*7,118);for(let i=0;i<7;i++){const b=plate();item(b,id,anim,i*100);for(let y=0;y<118;y++)for(let x=0;x<168;x++)strip.set(168*i+x,y,b.get((id==='longsword'||id==='gravedigger_shovel'?144:0)+2*x,34+2*y));}putBuffer(ctx,strip);}});}
export const fpCatalogEntries=entries;
