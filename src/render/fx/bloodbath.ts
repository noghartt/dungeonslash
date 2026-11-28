// Full staging and workload shared by the gallery and the browser timing probe.
import { PixelBuffer } from '../pixel/buffer';
import { LightMap, LIGHT, blitEmissive, type Light } from '../pixel/light';
import { quantize } from '../pixel/post';
import { renderHero, HERO_EMISSIVE } from '../pixel/styleframe/hero';
import { renderSkeleton, SKELETON_EMISSIVE, renderSkeletonGib } from '../pixel/styleframe/skeleton-soldier';
import { roomStatic, SLOTS } from '../pixel/styleframe/ossuary';
import { fixtures, type Atmosphere } from './air';
import { FxSystem } from './system';
export function bloodbathPlate() {
  const room = roomStatic(),
    lm = new LightMap(640, 360, { ambient: [0.12, 0.11, 0.19], vignette: 0.48, steps: 7 }),
    g = new PixelBuffer(640, 360),
    mask = new Uint8Array(g.data.length),
    roots = [SLOTS.heroStrike, ...SLOTS.ranks];
  const air: Atmosphere = {
    fixtures: [
      ...room.torches.map((v, i) => ({ ...v, kind: 'torch' as const, seed: 11 + i })),
      ...room.candles.map((v, i) => ({ ...v, kind: 'candle' as const, seed: 46 + i })),
    ],
    actorXs: roots,
    floorY: 270,
    seed: 81,
  };
  const stat: Light[] = [
    { x: 320, y: 33, radius: 205, color: LIGHT.moon, intensity: 0.7 },
    { x: 348, y: 267, radius: 190, color: LIGHT.moon, squash: 0.4, intensity: 0.7 },
    { x: 233, y: 224, radius: 158, color: LIGHT.lantern, intensity: 1.05 },
    { x: 462, y: 214, radius: 230, color: [0.78, 0.74, 0.76], intensity: 0.6 },
  ];
  for (const f of air.fixtures)
    stat.push({
      ...f,
      color: LIGHT.torch,
      radius: f.kind === 'torch' ? 208 : 37,
      intensity: f.kind === 'torch' ? 1 : 0.52,
    });
  lm.setStatic(stat);
  const actors = [
    renderHero('attack', 450),
    renderSkeleton('decapitated', 270),
    renderSkeleton('hit', 0),
    renderSkeleton('dismembered', 280),
    renderSkeleton('idle', 750),
  ];
  const fx = new FxSystem({ seed: 1925 });
  for (let i = 0; i < 6; i++) {
    fx.spray(300 + i * 39, 214, -0.7, 'undead', 3);
    fx.spray(230 + i * 8, 218, -2.7, 'fresh', 2);
  }
  fx.update(1800);
  for (let j = 0; j < 4; j++) {
    fx.mark('pool', roots[j + 1]!, 271 + (j % 2) * 3, 'undead');
    fx.mark('streak', roots[j + 1]! + 16, 272, 'undead');
  }
  fx.update(900);
  fx.fountain(328, 201, 'undead');
  fx.gib(renderSkeletonGib('head'), 328, 200, 1, 'undead');
  for (let i = 0; i < 24; i++) {
    const v = i % 5;
    fx.spray(
      roots[v]! + (i % 3) * 2,
      209 + (i % 3) * 5,
      v === 0 ? -2.7 : -1.6 + (i % 4) * 0.55,
      v === 0 ? 'fresh' : 'undead',
      1.5,
    );
  }
  fx.update(80);
  const render = (t: number) => {
    g.data.set(room.albedo.data);
    mask.set(room.emissive);
    fx.drawBack(g);
    for (let i = 0; i < actors.length; i++)
      blitEmissive(
        g,
        mask,
        actors[i]!,
        roots[i]! - (i ? 64 : 62),
        270 - (i ? 114 : 122),
        i ? SKELETON_EMISSIVE : HERO_EMISSIVE,
      );
    fx.drawFront(g);
    const lights: Light[] = [];
    fx.appendLights(lights);
    lm.render(lights, t).apply(g, mask);
    fixtures(g, air, t);
    fx.drawGlow(g);
    quantize(g);
    return g;
  };
  return { fx, render };
}
