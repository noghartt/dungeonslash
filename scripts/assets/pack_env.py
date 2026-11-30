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


def snap(im, gain=1, matte=False, stone=False):
    # Brighten only the in-world albedo, especially the small midtone clusters.
    rgb = im.convert('RGB').point(lambda v: min(255, round(v * gain)))
    # The fast Pillow matcher rounds RGB into bins, which made blue-greys
    # jump to saturated green. Match unique RGBs exactly with luma weighting.
    table=np.frombuffer(colors,dtype=np.uint8).reshape(-1,3)
    if stone:  # Keep all masonry in the slate/steel/night ramps, with no magenta.
        table=np.concatenate([table[:11],table[72:91]])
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
    refs=[]; model='Nano Banana Pro'; cost=0.15/share
    if source=='panorama_polished':
        base=json.loads((raw/'panorama.json').read_text()); model='Seedream 5.5 Edit'; cost=.18
        refs=[dict(model='Nano Banana Pro',endpoint=base['endpoint_id'],request_id=base['request_id'],
                   url=base['result']['images'][0]['url'],prompt=(raw/'panorama.prompt').read_text(),cost_usd=.15)]
    write_json(HERE/'manifests/env'/f'{id}.json', dict(id=id, source=source,
        prompt=(raw/f'{source}.prompt').read_text().strip(), refs=refs, model=model,
        endpoint=job['endpoint_id'], request_id=job['request_id'], url=job['result']['images'][0]['url'],
        date='2026-11-30', cost_usd=cost, cleanup=cleanup))


def textures(raw, review):
    specs = {}; root = ENV/'tex'; root.mkdir(parents=True,exist_ok=True)
    for src, ids in {**ATLAS, 'iron_gate':['iron_gate']}.items():
        atlas = Image.open(raw/f'{src}.png').convert('RGBA')
        for i,id in enumerate(ids):
            n = 2 if len(ids)>1 else 1; w,h=atlas.width//n,atlas.height//n
            x,y = i%2*w,i//2*h; a=atlas.crop((x+2,y+2,x+w-2,y+h-2))
            source={'bone_wall':'ossicles','iron_gate':'portcullis'}.get(id,src)
            if source!=src: a=Image.open(raw/f'{source}.png').convert('RGBA')
            if id=='arch_opening':
                # Remove sill and fit the generated arch's clear span to ~36 texels.
                a=a.crop((int(w*.21),int(h*.05),int(w*.79),int(h*.69)))
                a=keyed(a,white=True)
            if id=='iron_gate': a=keyed(a)
            if id in ('catacomb_brick','catacomb_brick_base'):
                a.paste(a.crop((0,0,w//2,h-4)),(w//2-4,0))
            both=src=='surfaces' or id in ('catacomb_brick','bone_wall')
            a=quilt(a.resize((72,72 if both else 64),Image.Resampling.BOX))
            if both: a=quilt(a,True)
            if id=='skull_niche':
                # Match the renderer's legacy flame anchor, u=32 v=14.
                a=Image.fromarray(np.roll(np.array(a),-4,axis=1)); top=a.crop((0,0,64,33)); lower=a.crop((0,33,64,64))
                a.paste(top.resize((64,18),Image.Resampling.BOX));a.paste(lower.resize((64,46),Image.Resampling.BOX),(0,18))
            stone=id in ('catacomb_brick','catacomb_brick_base','arch_opening')
            gain={'arch_opening':1.08,'catacomb_brick':1.06}.get(id,1.24)
            a=snap(a,gain,stone=stone); a.save(root/f'{id}.png'); specs[id]={'file':f'tex/{id}.png'}
            if id=='skull_niche':
                # Hue- and value-isolate the actual flame (not wax or orange metal).
                v=np.array(a); r,g,b=v[...,:3].astype(int).transpose(2,0,1)
                m=(r>170)&(r>g*1.09)&(g>b*1.32)&(np.indices(r.shape)[0]<17)&(abs(np.indices(r.shape)[1]-32)<4)
                v[~m]=0; Image.fromarray(v).save(root/'skull_niche.emit.png'); specs[id]['emit']='tex/skull_niche.emit.png'
            grid=Image.new('RGBA',(192,192),(23,22,31,255))
            for col in range(3):
                for row in range(3): grid.alpha_composite(a,(col*64,row*64))
            grid.resize((768,768),Image.Resampling.NEAREST).save(review/f'tile-{id}.png')
            manifest(raw,id,source,{'quadrant':i if source==src else None,'texture':'64x64, 8px wrapped min-cost overlap','gain':gain,'palette':'v2 stone/night only' if stone else 'palette-v2'},len(ids) if src==source else 1)
    return specs


def flame(img,x,y,height,frame,phase):
    """Paint overlapping curved tongues from a fixed fuel bed, not a scaled spike."""
    d=ImageDraw.Draw(img); t=(frame+phase)*math.pi/4
    if height < 10:
        h=height+[0,1,1,0,-1,-1,0,1][(frame+phase)%8]
        tip=round(1.35*math.sin(t)); mid=round(math.cos(t))
        d.polygon([(x,y),(x-1,y-1),(x-2,y-3),(x+mid,y-h+2),(x+tip,y-h),
                   (x+mid+1,y-3),(x+1,y-1)],fill='#ff7a36')
        d.line([(x,y-1),(x,y-3),(x+mid,y-h+2)],fill='#f8cf58')
        d.line([(x,y-1),(x,y-2)],fill='#fff0a8');d.point((x,y),fill='#a65514')
        return
    def tongue(dx,h,w,start,tip,outer,inner):
        # A narrow tip bends back as the lower outer envelope swells.
        for i in range(h):
            q=i/h
            cx=x+dx+tip*q*q+math.sin(start+t-q*5)*w*q*(1-q)*2
            radius=max(.1,w*(1-q)**.78*(.50+.60*math.sin(min(1,q*2)*math.pi*.78)))
            left,right=round(cx-radius),round(cx+radius)
            d.line((left,y-i,right,y-i),fill=outer)
            if right-left>=2:
                d.line((left+1,y-i,right-1,y-i),fill=inner)
    tongue(-3,10+round(2*math.sin(t)),2.3,1,-3+2*math.cos(t),'#e8462a','#ff7a36')
    tongue(2,13+round(2*math.cos(t)),2.7,3,4*math.sin(t+1),'#e8462a','#ff7a36')
    tongue(0,16+round(2*math.sin(t)),3.3,0,3*math.cos(t),'#ff7a36','#eba52e')
    tongue(-1,10+round(1.7*math.cos(t)),2.2,1,2*math.sin(t),'#f8cf58','#fff0a8')
    d.line((x-2,y,x+2,y),fill='#fff0a8')
    for j in range(2):
        n=(frame+4*j)%8
        if n<6:
            px=x+(-1 if j else 1)*(3+n//2);py=y-10-n-j
            d.point((px,py),fill='#ffb35c' if n<3 else '#c42f27')


def torch_hardware(body):
    """Native-size repoussé wall plate, riveted brace, charred basket & hot coals."""
    d=ImageDraw.Draw(body)
    # Bracket plate on the rear wall; worn silver rim and bronze boss catch the flame.
    d.polygon([(18,19),(22,16),(25,19),(24,30),(21,34),(18,30)],fill='#191c23')
    d.line([(18,26),(18,20),(22,17),(24,19)],fill='#727985')
    d.line([(19,20),(22,18)],fill='#cbbd98')
    d.line([(24,21),(23,29),(21,32)],fill='#4a3e31')
    for yy in (20,29):
        d.rectangle((20,yy,22,yy+1),fill='#875531');d.point((20,yy),fill='#e4d9b8')
    d.line([(10,18),(14,22),(20,22)],fill='#191c23',width=3)
    d.line([(10,17),(14,21),(20,21)],fill='#8d7c60')
    d.line([(15,25),(17,26),(20,23)],fill='#535965')
    # Fuel bed: wrapped char and a split rim with copper catches to either side.
    d.polygon([(1,3),(4,1),(7,2),(10,2),(12,4),(11,10),(8,14),(4,11)],fill='#24160f')
    d.line([(2,4),(4,8),(7,12)],fill='#c38a52')
    d.line([(4,5),(5,8),(6,9)],fill='#7e121a')
    d.line([(6,6),(9,5),(10,3)],fill='#cf7a1c')
    d.line([(3,9),(6,11),(11,8)],fill='#8d7c60')
    d.line([(5,11),(8,12),(11,10)],fill='#535965')
    d.point((4,9),fill='#e4d9b8');d.point((9,10),fill='#cbbd98')
    # Sparse highlight on wax-black wood, not an outline around the whole shaft.
    d.line([(9,13),(11,17)],fill='#a66c3d');d.line([(15,27),(17,32)],fill='#6b5c47')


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
        if id=='sconce_torch': torch_hardware(body)
        if id=='hanging_chain':
            # Light the exposed left shoulder of each alternating face link.
            d=ImageDraw.Draw(body)
            for y in (4,17,29,42,54,67):
                d.line([(3,y+4),(3,y+2),(5,y)],fill='#727985');d.point((4,y+1),fill='#9aa0a9')
                d.line([(8,y+5),(8,y+7)],fill='#6b5c47');d.point((6,y+9),fill='#ae9e7c')
            d.line([(2,85),(2,83),(4,81)],fill='#727985')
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
        specs[id]=spec;manifest(raw,id,id,dict(body=[w,h],palette='palette-v2',gain=1.28,frames=count,flames=WICKS.get(id,[]),process='chroma-key, trim, box reduce, native-pixel layered flame pass',retouch={'sconce_torch':'hand drawn brass plate, brazier rim and coals','hanging_chain':'cold metal and rust link accents'}.get(id)))
    return specs


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('raw',type=Path);p.add_argument('review',type=Path);args=p.parse_args();raw,review=args.raw,args.review
    review.mkdir(exist_ok=True,parents=True); tex=textures(raw,review); prop=props(raw,review)
    out=Path('assets/v2/backdrops/ossuary_vista.png');out.parent.mkdir(parents=True,exist_ok=True)
    vista=snap(Image.open(raw/'panorama_polished.png').convert('RGBA').resize((640,360),Image.Resampling.BOX),.91,matte=True);vista.save(out);vista.save(review/out.name)
    manifest(raw,'ossuary_vista','panorama_polished',dict(size=[640,360],palette='palette-v2 (no saturated greens)',gain=.91,filter='box'))
    write_json(ENV/'env.json',dict(dungeon='ossuary',textures=tex,props=prop,backdrop='backdrops/ossuary_vista.png'))

# Expansion atlases are equally sized quadrants, in reading order. Dimensions
# below are ink bounds at 128 px/unit, including finials (not transparent pads).
EXP_TEX = {
    "stone": ["red_marble_ashlar", "blood_stained_ashlar", "wainscot", "column_cluster"],
    "glass": ["lancet_window", "rose_window", "banner_wall", "flagellant_hooks"],
    "floors": ["checker_marble", "blood_channel", "rib_vault", "flooded_flags"],
    "abbey": ["tidal_ashlar", "limpet_course", "choir_grille", "cistern_vault"],
    "pavements": ["aisle_trap", "aisle_walkboard", "aisle_inlay", "aisle_steps"],
}
EXP_PROP = {
    "cat1": [("pew", 141, 58), ("altar", 154, 118), ("candelabra", 51, 118), ("banner", 54, 109)],
    "cat2": [("censer", 31, 82), ("flagellant_hook", 26, 102), ("skull", 21, 18), ("coin_pile", 44, 12)],
    "small": [("chalice", 16, 20), ("blood_bowl", 46, 56), ("bedroll", 121, 26), ("ration", 42, 27)],
    "large": [
        ("mercers_booth", 217, 142),
        ("sailcloth_shelter", 259, 127),
        ("counterweight_blade", 159, 187),
        ("reliquary_case", 148, 173),
    ],
    "large2": [
        ("funeral_baldachin", 198, 194),
        ("vault_screen", 220, 174),
        ("arena_standard", 60, 170),
        ("tide_bell", 131, 152),
    ],
    "misc": [
        ("scriptorium", 139, 149),
        ("stake_bed", 135, 39),
        ("pilgrim_ladder", 48, 278),
        ("fallen_masonry", 135, 40),
    ],
    "screen": [
        ("choir_screen", 384, 282),
        ("choir_screen", 384, 282),
        ("coffin_upright", 60, 122),
        ("hook_chain", 21, 128),
    ],
}


def quadrant(raw, src, i):
    im = Image.open(raw / src / "sheet.png").convert("RGBA")
    w, h = im.width // 2, im.height // 2
    x, y = i % 2 * w, i // 2 * h
    return im.crop((x + 2, y + 2, x + w - 2, y + h - 2))


def seaworn(im):
    """Replace oxblood silk with sea-green; mute the warm rim on everything else."""
    a = np.array(im)
    r, g, b = a[..., :3].astype(float).transpose(2, 0, 1)
    silk = (r > g * 1.4) & (b > g * 0.84)
    l = 0.38 * r + 0.42 * g + 0.2 * b
    a[..., 0] = np.where(silk, l * 0.66, r * 0.88)
    a[..., 1] = np.where(silk, l * 1.22, g)
    a[..., 2] = np.minimum(255, np.where(silk, l * 1.21, b * 1.08))
    return Image.fromarray(a)


def expansion(raw, review):
    import re

    cat = "crimson_cathedral"
    wet = "drowned_abbey"
    review.mkdir(parents=True, exist_ok=True)
    for dungeon in (cat, wet):
        root = ENV.parent / dungeon
        tex = {}
        propspec = {}
        thumbs = []
        for sub in ("tex", "props"):
            (root / sub).mkdir(parents=True, exist_ok=True)

        def record(id, src, i, recipe):
            log = (raw / src / "codex.log").read_text()
            request = re.search(r"session id: ([\w-]+)", log)
            write_json(
                HERE / "manifests/env" / f"{dungeon}_{id}.json",
                dict(
                    id=id,
                    dungeon=dungeon,
                    source=f"{src}/sheet.png",
                    model="Codex gpt-image-2",
                    endpoint="Codex image_generation",
                    request_id=request.group(1) if request else None,
                    date="2026-11-30",
                    prompt=(raw / src / "prompt.md").read_text().strip(),
                    refs=[],
                    cost_usd=0,
                    quadrant=i,
                    cleanup=recipe,
                ),
            )

        for src, ids in EXP_TEX.items():
            for i, id in enumerate(ids):
                if src != "pavements" and (dungeon == wet) != (src == "abbey" or id == "flooded_flags"):
                    continue
                a = quadrant(raw, src, i)
                h = 128 if id == "lancet_window" else 64
                both = src in ("floors", "pavements") or id in (
                    "red_marble_ashlar",
                    "blood_stained_ashlar",
                    "column_cluster",
                    "tidal_ashlar",
                    "cistern_vault",
                )
                if dungeon == wet and src == "pavements":
                    a = seaworn(a)
                a = quilt(a.resize((72, 72 if both else h), Image.Resampling.BOX))
                a = quilt(a, True) if both else a
                gain = 1.20
                if id in ("checker_marble", "blood_channel"):
                    # The renderer adds the polished shine. Compress only the light,
                    # neutral marble; leave the runner and the dark squares legible.
                    rgb = np.array(a)
                    r, g, b = rgb[..., :3].astype(float).transpose(2, 0, 1)
                    lum = 0.3*r + 0.5*g + 0.2*b
                    stone = (lum > 45) & (r < g*1.38) & (g < b*1.55)
                    val = np.minimum(129, 0.52*lum + 8)
                    rgb[stone, :3] = np.stack([val, val*.96, val*.90], axis=-1)[stone]
                    a = Image.fromarray(rgb)
                    gain = 1
                a = snap(a, gain)
                spec = {"file": f"tex/{id}.png"}
                if id in ("choir_grille", "rose_window", "lancet_window"):
                    arr = np.array(a)
                    r, g, b = arr[..., :3].astype(int).transpose(2, 0, 1)
                    if id == "choir_grille":
                        m = (g > r * 1.1) & (g > 72)
                    else:
                        # Backlit ruby glass gains one value step, without lighting the stone leadwork.
                        ruby = (r > g * 3) & (r > 80)
                        gold = (r > g * 1.08) & (g > b * 1.32) & (r > 130)
                        for low, high in [
                            (212, (255, 58, 68)),
                            (158, (212, 24, 46)),
                            (126, (158, 15, 36)),
                            (92, (126, 18, 26)),
                        ]:
                            arr[ruby & (r == low), :3] = high
                        m = ruby | gold
                        a = Image.fromarray(arr.copy())
                    arr[~m] = 0
                    em = f"tex/{id}.emit.png"
                    Image.fromarray(arr).save(root / em)
                    spec["emit"] = em
                thumbs.append((id, a))
                if id == "flooded_flags":
                    # Leave the bed still; refract only high-valued ripple fragments.
                    arr = np.array(a)
                    y, x = np.indices((64, 64))
                    sheet = Image.new("RGBA", (8 * 64, 64))
                    for f in range(8):
                        t = f * math.pi / 4
                        sx = (x + np.rint(1.8 * np.sin(y * math.pi / 8 + t)).astype(int)) % 64
                        v = arr[y, sx]
                        mask = (arr[..., 1] > 80) | (v[..., 1] > 80)
                        sheet.paste(Image.fromarray(np.where(mask[..., None], v, arr)), (f * 64, 0))
                    a = sheet
                    spec.update(frames=8, fps=6)
                a.save(root / spec["file"])
                tex[id] = spec
                record(
                    id,
                    src,
                    i,
                    dict(
                        quilt="8 texel wrapped cut", repeatY=both, gain=gain, frames=spec.get("frames", 1), palette="v2",
                        **({"marble": "compress pale neutral albedo; luminance cap 129 before indexing"}
                           if id in ("checker_marble", "blood_channel") else {})
                    ),
                )
        for src, items in EXP_PROP.items():
            for i, (id, w, h) in enumerate(items):
                if (src == "cat1" or (src == "cat2" and i < 2)) and dungeon == wet:
                    continue  # uses prop biome lookup
                if id == "choir_screen" and (dungeon == wet) != (i == 1):
                    continue
                a = keyed(quadrant(raw, src, i))
                a = a.crop(a.getbbox()).resize((w, h), Image.Resampling.BOX)
                if id == "choir_screen":
                    # Keep grime in recesses; the silhouette should read as sculpture
                    # at room scale, not a broad swatch of bright red near the hero.
                    rgba = np.array(a); rgb = rgba[..., :3].astype(float)
                    r, g, b = rgb.transpose(2, 0, 1); yy, xx = np.indices(r.shape)
                    rust = (r > 1.32*g+6) & (r > 1.18*b+6)
                    value = r*.30 + g*.50 + b*.20
                    stone = np.stack([value*.90, value*.91, value*.98], axis=-1)
                    keep = rust & ((xx + yy*2)%19 < 4) & (yy > h*.7)
                    rgb[rust] = stone[rust]; rgb[keep] *= [.76,.56,.58]
                    if dungeon == wet:
                        # Verdigris on the recessed flutes and lower damp courses;
                        # preserve neutral stone on the dry crown and brightest edges.
                        wetness = np.clip((yy/h-.20)*.8 + .28*np.sin(xx*.10+np.sin(yy*.05)), 0, .86)
                        wetness *= np.clip((165-value)/100,0,1)
                        sea = np.stack([value*.48, value*1.19, value*1.15], axis=-1)
                        rgb += (sea-rgb)*wetness[..., None]
                    rgba[..., :3] = np.clip(rgb,0,255); a = Image.fromarray(rgba)
                body = snap(seaworn(a) if dungeon == wet else a, 1.22)
                ceiling = id in ("banner", "flagellant_hook", "censer", "hook_chain")
                candles = id in ("altar", "candelabra")
                n = 8 if ceiling or candles else 1
                pad = 8 if candles else 0
                cw, ch = w + 8, h + pad + 2
                sheet = Image.new("RGBA", (cw * n, ch))
                emit = Image.new("RGBA", sheet.size)
                # Read the wick at the top of each unlit candle, not at the edge of its holder.
                wicks = []
                if candles:
                    for lo, hi in [(0, 0.30), (0.70, 1)] if id == "altar" else [(0, 0.30), (0.37, 0.63), (0.70, 1)]:
                        region = np.array(body.getchannel("A"))[:, round(w * lo) : round(w * hi)]
                        yy = np.where(region.any(axis=1))[0][0]
                        xx = int(np.median(np.where(region[yy])[0])) + round(w * lo)
                        wicks.append((xx + 4, int(yy) + pad + 1))
                for f in range(n):
                    tile = Image.new("RGBA", (cw, ch))
                    tile.paste(body, (4, pad + 1))
                    glow = Image.new("RGBA", tile.size)
                    if id == "censer":
                        # Ember pinholes, not the bronze body: keep the embossed lid unlit.
                        d = ImageDraw.Draw(glow)
                        for j, (x, y) in enumerate([(9, 68), (13, 66), (16, 69), (20, 67), (23, 69)]):
                            d.point((x + 4, y + 1), fill="#ffb35c" if (f + 2 * j) % 8 < 3 else "#e8462a")
                    if ceiling:

                        def sway(im):
                            v = np.array(im)
                            for y in range(ch):
                                v[y] = np.roll(v[y], round(2.6 * math.sin(f * math.pi / 4) * y / (ch - 1)), axis=0)
                            return Image.fromarray(v)

                        tile = sway(tile)
                        glow = sway(glow)
                    for j, (x, y) in enumerate(wicks):
                        flame(glow, x, y, 6, f, 2 * j)
                    tile.alpha_composite(glow)
                    sheet.paste(tile, (f * cw, 0))
                    emit.paste(glow, (f * cw, 0))
                    if f == 0:
                        thumbs.append((id, tile))
                sheet.save(root / "props" / f"{id}.png")
                lights = []
                ax = cw // 2
                ay = 1 if ceiling else ch - 2
                if candles:
                    lights = [
                        dict(x=round((x - ax) / 128, 3), y=round((ay - y + 3) / 128, 3), kind="candle")
                        for x, y in (wicks if id == "altar" else [wicks[1]])
                    ]
                if id == "censer":
                    lights = [dict(x=0, y=-0.56, kind="ember")]
                spec = dict(
                    file=f"props/{id}.png",
                    frameW=cw,
                    frameH=ch,
                    anchorX=ax,
                    anchorY=ay,
                    frames=n,
                    fps=10 if n > 1 else 0,
                    pxPerUnit=128,
                    lights=lights,
                )
                if lights:
                    spec["emit"] = f"props/{id}.emit.png"
                    emit.save(root / spec["emit"])
                propspec[id] = spec
                record(
                    id,
                    src,
                    i,
                    dict(
                        body=[w, h],
                        gain=1.22,
                        cold=dungeon == wet,
                        wicks=wicks,
                        frames=n,
                        method="chroma, trim, box sample, palette-v2, layered flames and suspended sway",
                        **({"stone": "restrained iron staining" + (", verdigris in damp lower flutes" if dungeon == wet else "")} if id == "choir_screen" else {}),
                    ),
                )
        vista = f"{dungeon}_vista"
        path = f"backdrops/{vista}.png"
        gain = 0.78
        matte = snap(
            Image.open(raw / f"{dungeon}.png").convert("RGBA").resize((640, 360), Image.Resampling.BOX),
            gain,
            matte=True,
        )
        matte.save(ENV.parent.parent / path)
        matte.save(review / f"{vista}.png")
        response = json.loads((raw / f"{dungeon}.json").read_text())
        write_json(
            HERE / "manifests/env" / f"{vista}.json",
            dict(
                id=vista,
                prompt=(raw / f"{dungeon}.prompt").read_text(),
                model="Nano Banana Pro",
                endpoint=response["endpoint_id"],
                request_id=response["request_id"],
                url=response["result"]["images"][0]["url"],
                refs=["https://v3b.fal.media/files/b/0ab48c27/rN65vIlDWzjUdWKcaIoDQ_03-explore-ossuary-gallery.png"],
                cost_usd=0.15,
                date="2026-11-30",
                cleanup=dict(gain=gain, size=[640, 360], palette="v2 matte"),
            ),
        )
        # The loader fetches the current dungeon on first entry. Explicitly reference
        # shared furnishings so their home biome need never have been visited first.
        for home in ["ossuary"] if dungeon == cat else ["ossuary", cat]:
            source = json.loads((ENV.parent / home / "env.json").read_text())["props"]
            for id, spec in source.items():
                if id in propspec:
                    continue
                propspec[id] = {k: (f"../{home}/{v}" if k in ("file", "emit") else v) for k, v in spec.items()}
        write_json(root / "env.json", dict(dungeon=dungeon, textures=tex, props=propspec, backdrop=path))
        grid = Image.new("RGB", (6 * 162, ((len(thumbs) + 5) // 6) * 154), "#201d28")
        draw = ImageDraw.Draw(grid)
        for i, (id, tile) in enumerate(thumbs):
            scale = min(150 / tile.width, 132 / tile.height, 3)
            t = tile.resize((round(tile.width * scale), round(tile.height * scale)), Image.Resampling.NEAREST)
            x = i % 6 * 162
            y = i // 6 * 154
            grid.paste(t, (x + (162 - t.width) // 2, y), t)
            draw.text((x + 4, y + 133), id)
        grid.save(review / f"{dungeon}-lineup.png")


if __name__ == "__main__":
    import sys

    if len(sys.argv) == 4 and sys.argv[1] == "--expansion":
        expansion(Path(sys.argv[2]), Path(sys.argv[3]))
    else:
        main()
