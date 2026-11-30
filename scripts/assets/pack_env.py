#!/usr/bin/env python3
"""Pack the Ossuary art. Input: local source PNGs, .prompt and fal response .json
sidecars. Run from repository root: pack_env.py RAW_DIRECTORY REVIEW_DIRECTORY.
"""
import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ENV = Path('assets/v2/env/ossuary')
colors = bytes.fromhex((HERE/'palette-v2.hex').read_text())
ATLAS = {'masonry': ['bone_wall', 'catacomb_brick', 'catacomb_brick_base', 'loculi'],
         'surfaces': ['flagstone', 'flagstone_drain', 'barrel_vault', 'ceiling_bones'],
         'features': ['skull_niche', 'crypt_door', 'pillar', 'arch_opening']}
# Target body bounds in pixels at 128 px/unit; light props get additional flame headroom.
PROPS = {'coffin': (128,45), 'coffin_broken': (141,47), 'candle_cluster': (33,26),
         'bone_pile': (79,38), 'skull_pyramid': (67,70), 'sconce_torch': (26,44),
         'gibbet_cage': (51,128), 'treasure_chest': (64,45), 'treasure_chest_open': (64,72),
         'shrine': (64,118), 'hanging_chain': (13,92)}
LIGHTS = {'candle_cluster': .22, 'sconce_torch': .42, 'skull_pyramid': .58, 'shrine': .38}


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + '\n')


def snap(im, gain=1, matte=False):
    # Brighten only the in-world albedo, especially the small midtone clusters.
    rgb = im.convert('RGB').point(lambda v: min(255, round(v * gain)))
    # The fast Pillow matcher rounds RGB into bins, which made blue-greys
    # jump to saturated green. Match unique RGBs exactly with luma weighting.
    table=np.frombuffer(colors,dtype=np.uint8).reshape(-1,3)
    if matte:  # Cold haze should not posterise to emerald in the distant sky.
        table=table[~((table[:,1]>table[:,0].astype(int)*1.22)&(table[:,1]>table[:,2]))]
    samples,inv=np.unique(np.array(rgb).reshape(-1,3),axis=0,return_inverse=True)
    mapped=[]
    for start in range(0,len(samples),2048):
        delta=samples[start:start+2048,None,:].astype(float)-table[None,:,:]
        mapped.extend(table[(delta**2 @ np.array([.30,.50,.20])).argmin(1)])
    dst=Image.fromarray(np.array(mapped)[inv].reshape(im.height,im.width,3)).convert('RGBA')
    dst.putalpha(im.getchannel('A').point(lambda v: 255 if v >= 128 else 0))
    return dst


def keyed(im, white=False):
    a = np.array(im.convert('RGBA')); r,g,b = a[...,:3].astype(int).transpose(2,0,1)
    clear = (g > r*1.23+18) & (g > b*1.22+16)
    if white: clear |= (np.minimum.reduce([r,g,b]) > 210)
    a[clear] = 0
    return Image.fromarray(a)


def quilt(im, vertical=False):
    """Wrap half a tile away from its original join. Close an 8-texel overlap
    with a minimum RGB-error connected cut; the new outer edges are neighbors
    from *inside* the original material. Keep the face centered for features."""
    if vertical: im = im.transpose(Image.Transpose.TRANSPOSE)
    wide = np.array(im.resize((72, im.height), Image.Resampling.BOX))
    left, right = wide[:,64:], wide[:,:8]
    cost = ((left.astype(float)-right)**2).mean(2)
    paths = np.zeros_like(cost, dtype=int)
    for y in range(1, im.height):
        p = np.pad(cost[y-1], 1, constant_values=np.inf)
        cand = np.stack([p[i:i+8] for i in range(3)], axis=0)
        paths[y] = cand.argmin(0)-1
        cost[y] += cand.min(0)
    seam = cost[-1].argmin(); out = wide[:,:64].copy()
    for y in reversed(range(im.height)):
        out[y,:seam+1] = left[y,:seam+1]
        seam += paths[y,seam]
    im = Image.fromarray(out)
    return im.transpose(Image.Transpose.TRANSPOSE) if vertical else im


def manifest(raw, id, source, cleanup, share=1):
    job = json.loads((raw/f'{source}.json').read_text())
    write_json(HERE/'manifests/env'/f'{id}.json', dict(id=id, source=source,
        prompt=(raw/f'{source}.prompt').read_text().strip(), refs=[], model='Nano Banana Pro',
        endpoint=job['endpoint_id'], request_id=job['request_id'], url=job['result']['images'][0]['url'],
        date='2026-11-30', cost_usd=0.15/share, cleanup=cleanup))


def textures(raw, review):
    specs = {}; root = ENV/'tex'; root.mkdir(parents=True,exist_ok=True)
    for src, ids in {**ATLAS, 'iron_gate':['iron_gate']}.items():
        atlas = Image.open(raw/f'{src}.png').convert('RGBA')
        for i,id in enumerate(ids):
            n = 2 if len(ids)>1 else 1; w,h=atlas.width//n,atlas.height//n
            x,y = i%2*w,i//2*h; a=atlas.crop((x+2,y+2,x+w-2,y+h-2))
            source={'catacomb_brick':'ashlar','bone_wall':'ossicles','iron_gate':'portcullis'}.get(id,src)
            if source!=src: a=Image.open(raw/f'{source}.png').convert('RGBA')
            if id=='arch_opening':
                # Remove sill and fit the generated arch's clear span to ~36 texels.
                a=a.crop((int(w*.21),int(h*.05),int(w*.79),int(h*.69)))
                a=keyed(a,white=True)
            if id=='iron_gate': a=keyed(a)
            if id=='catacomb_brick_base':
                a.paste(a.crop((0,0,w//2,h-4)),(w//2-4,0))
            both=src=='surfaces' or id in ('catacomb_brick','bone_wall')
            a=quilt(a.resize((72,72 if both else 64),Image.Resampling.BOX))
            if both: a=quilt(a,True)
            if id=='skull_niche':
                # Match the renderer's legacy flame anchor, u=32 v=14.
                a=Image.fromarray(np.roll(np.array(a),-4,axis=1)); top=a.crop((0,0,64,33)); lower=a.crop((0,33,64,64))
                a.paste(top.resize((64,18),Image.Resampling.BOX));a.paste(lower.resize((64,46),Image.Resampling.BOX),(0,18))
            if id=='catacomb_brick':
                a=a.convert('RGB').point(lambda v:round(12+.72*v)).convert('RGBA')
            a=snap(a,1.24); a.save(root/f'{id}.png'); specs[id]={'file':f'tex/{id}.png'}
            if id=='skull_niche':
                # Hue- and value-isolate the actual flame (not wax or orange metal).
                v=np.array(a); r,g,b=v[...,:3].astype(int).transpose(2,0,1)
                m=(r>170)&(r>g*1.09)&(g>b*1.32)&(np.indices(r.shape)[0]<17)&(abs(np.indices(r.shape)[1]-32)<4)
                v[~m]=0; Image.fromarray(v).save(root/'skull_niche.emit.png'); specs[id]['emit']='tex/skull_niche.emit.png'
            grid=Image.new('RGBA',(192,192),(23,22,31,255))
            for col in range(3):
                for row in range(3): grid.alpha_composite(a,(col*64,row*64))
            grid.resize((768,768),Image.Resampling.NEAREST).save(review/f'tile-{id}.png')
            manifest(raw,id,source,{'quadrant':i if source==src else None,'texture':'64x64, 8px wrapped min-cost overlap, gain 1.24, palette-v2'},len(ids) if src==source else 1)
    return specs


def flame(img,x,y,height,frame,phase):
    # Root and old metal/wax never move. The upper tongue leans, splits, and
    # contracts while the white-hot region pulses independently at its foot.
    t=(frame+phase)*math.pi/4; h=height+round(height*.14*math.sin(t)); w=max(1,round(h*.22)); lean=round(w*.85*math.sin(t))
    d=ImageDraw.Draw(img)
    d.polygon([(x,y+1),(x-w,y-1),(x-w-1,y-h//2),(x-w//2,y-h//3),
               (x+lean,y-h),(x+lean+1,y-h//2),(x+w,y-h//3),(x+w,y-1)],fill='#e8462a')
    d.polygon([(x-w+1,y),(x-w+1,y-h//3),(x+lean,y-h+2),(x+w-1,y-h//3),(x+w-1,y)],fill='#eba52e')
    if h>10:
        # A separate curling tongue rises along one side, not a rigid triangle.
        sign=-1 if math.cos(t)>0 else 1; side=x+sign*w
        d.polygon([(side,y-2),(side-sign,y-h//3),(side+sign*2,y-h//2-2),
                   (side+sign,y-h//3-1),(side+sign*2,y-h//4)],fill='#ff7a36')
    d.line((x,y,x+round(.5*math.cos(t)),y-max(1,h//3)),fill='#fff0a8',width=max(1,w//2))


# Flame attachment points in reduced body coordinates (adjusted against output sheet).
WICKS={'candle_cluster':[(9,6,5),(16,1,6),(22,7,4),(16,13,4)],'sconce_torch':[(6,3,17)],
       'skull_pyramid':[(33,1,6)], 'shrine':[(31,80,6)]}


def props(raw,review):
    root=ENV/'props';root.mkdir(parents=True,exist_ok=True); specs={}
    for id,(w,h) in PROPS.items():
        a=keyed(Image.open(raw/f'{id}.png'))
        if id=='hanging_chain': a=a.crop((round(a.width*.431),0,round(a.width*.57),a.height))
        if id=='coffin_broken':
            # Strip the floating moonbeam the model painted over the silhouette.
            scale=a.width/300
            ImageDraw.Draw(a).polygon([(round(x*scale),round(y*scale)) for x,y in [(130,109),(145,109),(240,111),(257,54),(149,48)]],fill=(0,0,0,0))
        a=a.crop(a.getbbox()); body=snap(a.resize((w,h),Image.Resampling.BOX),1.28)
        pad=20 if id=='sconce_torch' else 8 if id in LIGHTS else 0
        suspended=id in ('gibbet_cage','hanging_chain')
        cw,ch=w+4,h+pad+2; count=8 if id in LIGHTS or suspended or id=='treasure_chest_open' else 1
        sheet=Image.new('RGBA',(cw*count,ch)); emit=Image.new('RGBA',sheet.size); preview=[]
        for f in range(count):
            tile=Image.new('RGBA',(cw,ch));tile.paste(body,(2,pad+1)); glow=Image.new('RGBA',tile.size)
            if suspended:
                # Small pendulum arc about the topmost link; never shift the anchor.
                wave=math.sin(f*math.pi/4); pixels=np.array(tile)
                for y in range(ch): pixels[y]=np.roll(pixels[y],round(2*wave*y/(ch-1)),axis=0)
                tile=Image.fromarray(pixels)
            if id=='treasure_chest_open' and f in (2,3,4):
                d=ImageDraw.Draw(tile);x,y=27,53;d.point((x,y),fill='#fff0a8')
                if f==3: d.line((x-2,y,x+2,y),fill='#f8cf58');d.line((x,y-2,x,y+2),fill='#fff0a8')
            for j,(x,y,size) in enumerate(WICKS.get(id,[])): flame(glow,x+2,y+pad+1,size,f,j*3)
            tile.alpha_composite(glow);sheet.paste(tile,(cw*f,0));emit.paste(glow,(cw*f,0))
            bg=Image.new('RGB',tile.size,'#211e2c');bg.paste(tile,mask=tile.getchannel('A'));preview.append(bg.resize((cw*4,ch*4),Image.Resampling.NEAREST))
        sheet.save(root/f'{id}.png');preview[0].save(review/f'prop-{id}.png')
        spec=dict(file=f'props/{id}.png',frameW=cw,frameH=ch,frames=count,fps=10 if count>1 else 0,pxPerUnit=128,
            anchorX=cw//2,anchorY=1 if id in ('gibbet_cage','hanging_chain') else ch-2, lights=[])
        if id in LIGHTS:
            emit.save(root/f'{id}.emit.png');spec.update(emit=f'props/{id}.emit.png',lights=[{'kind':'torch' if id=='sconce_torch' else 'candle','x':0,'y':LIGHTS[id]}])
        if count>1:
            preview[0].save(review/f'{id}.gif',save_all=True,append_images=preview[1:],duration=100,loop=0)
        specs[id]=spec;manifest(raw,id,id,dict(body=[w,h],palette='palette-v2',gain=1.28,frames=count,flames=WICKS.get(id,[]),process='chroma-key, trim, box reduce, native-pixel flame pass'))
    return specs


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('raw',type=Path);p.add_argument('review',type=Path);args=p.parse_args();raw,review=args.raw,args.review
    review.mkdir(exist_ok=True,parents=True); tex=textures(raw,review); prop=props(raw,review)
    out=Path('assets/v2/backdrops/ossuary_vista.png');out.parent.mkdir(parents=True,exist_ok=True)
    vista=snap(Image.open(raw/'panorama.png').convert('RGBA').resize((640,360),Image.Resampling.BOX),.91,matte=True);vista.save(out);vista.save(review/out.name)
    manifest(raw,'ossuary_vista','panorama',dict(size=[640,360],palette='palette-v2 (no saturated greens)',gain=.91,filter='box'))
    write_json(ENV/'env.json',dict(dungeon='ossuary',textures=tex,props=prop,backdrop='backdrops/ossuary_vista.png'))

if __name__=='__main__': main()
