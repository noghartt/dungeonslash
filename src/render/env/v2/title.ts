// The v2 title (ADR 0036): the painted key art of the pack (`assets/v2/scenes/title`) — the Crimson Cathedral and
// its bell against the blood moon, Gravenhold in the mist below, the lantern-bearer on the graveyard rise — set in
// motion three ways:
//
//   * the pack's LOOP (a seamless clip cut to delta frames over the still): the coat and the lantern in the wind,
//     the bell swinging, crows, chimney smoke, embers off the lantern;
//   * VEILS made here on the palette: cloud shadow drifting over the sky and across the moon, wisps of mist
//     crossing the valley (`zones.png` says which pixels are sky and which mist);
//   * small lives: windows guttering in the town and the cathedral, the rose window breathing, ash in the air.
//
// The veils and the loop have different periods (the loop is 6 s, the cloud field wraps after two minutes), so
// the screen never visibly repeats. Without the still — legacy set, no decoder, the file missing or of another
// size — `renderTitleV2` answers undefined and the procedural title is drawn.

import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { drawV2LoopFrame, requestV2Scenes, v2Scene, v2SceneImage, v2SceneLoop, v2SceneMarks } from '../../v2/scenes';
import { ROOM_H, ROOM_W } from '../stage';
import { driftNoise, gutter, motes, stepRect, stepTables, veil, zoneBytes, type VeilLayer } from './fx';

const ZONE_SKY = 1;
const ZONE_MIST = 2;
/** the cloud field: wide (its period is the title's longest), as tall as the sky */
const CLOUD = { w: 1024, h: 256 } as const;
const MIST = { w: 768, h: 180, y0: 190 } as const;

interface TitleArt {
  base: PixelBuffer;
  out: PixelBuffer;
  zones: Uint8Array | null;
  cloudA: Uint8Array;
  cloudB: Uint8Array;
  mist: Uint8Array;
  /** the cloud shadow thins out toward the horizon (per row, added to the veil's thresholds) */
  skyFade: Float32Array;
  /** scene time at which the loop was first there: it starts on its first frame, which is the still */
  loopT0: number | undefined;
}

let art: TitleArt | undefined;

function artFor(base: PixelBuffer): TitleArt {
  if (art?.base === base) return art;
  const def = v2Scene('title');
  const zoneImg = v2SceneImage('title', 'zones', ROOM_W, ROOM_H);
  art = {
    base,
    out: new PixelBuffer(ROOM_W, ROOM_H),
    zones: zoneImg && def ? zoneBytes(zoneImg, [def.colors['sky'], def.colors['mist']]) : null,
    cloudA: driftNoise(CLOUD.w, CLOUD.h, 120, 30, 41),
    cloudB: driftNoise(CLOUD.w, CLOUD.h, 64, 18, 7),
    mist: driftNoise(MIST.w, MIST.h, 90, 14, 23),
    skyFade: Float32Array.from({ length: ROOM_H }, (_, y) => Math.max(0, (y - 140) / 70) * 0.45),
    loopT0: undefined,
  };
  return art;
}

/** The v2 title at scene time `t` (640×360, on the palette), or undefined: draw the procedural one. */
export function renderTitleV2(time: number): PixelBuffer | undefined {
  const t = Number.isFinite(time) ? Math.max(0, time) : 0;
  requestV2Scenes(['title']);
  const base = v2SceneImage('title', 'base', ROOM_W, ROOM_H);
  if (!base) return undefined;
  const a = artFor(base);
  const def = v2Scene('title');
  const g = a.out;
  g.data.set(base.data);

  // the loop: its frame 0 is the still, so it starts there whenever it arrives
  const loop = v2SceneLoop('title');
  if (loop) {
    a.loopT0 ??= t;
    drawV2LoopFrame(g, loop, Math.floor(((t - a.loopT0) * loop.def.fps) / 1000));
  }

  const steps = stepTables();
  if (a.zones) {
    // cloud shadow: two fields at their own speeds, right to left; over the moon it is the cloud bands crossing it
    const clouds: VeilLayer[] = [
      { noise: a.cloudA, w: CLOUD.w, h: CLOUD.h, shift: t * 0.0085, y0: 0, weight: 0.62 },
      { noise: a.cloudB, w: CLOUD.w, h: CLOUD.h, shift: t * 0.0042 + 380, y0: 0, weight: 0.38 },
    ];
    veil(g, a.zones, ZONE_SKY, [0, CLOUD.h], clouds, 0.5, 0.66, steps.down, steps.downRed, { bias: a.skyFade, soft: 0.2 });
    // mist: pale wisps crossing the valley the other way, only on the cold colours (a lit window stays lit)
    veil(g, a.zones, ZONE_MIST, [MIST.y0, MIST.y0 + MIST.h], [{ noise: a.mist, w: MIST.w, h: MIST.h, shift: -t * 0.0056, y0: MIST.y0, weight: 1 }], 0.6, 2, steps.upCool);
  }

  // the town's and the cathedral's windows gutter
  gutter(g, v2SceneMarks(def, 'lights'), t, 5, 0.07);
  // the rose window breathes with a slow pulse
  const beat = Math.sin(t / 1500);
  if (beat > 0.55) for (const r of v2SceneMarks(def, 'rose')) stepRect(g, r[0]!, r[1]!, r[2] ?? 1, r[3] ?? 1, steps.upRed);
  // ash on the wind
  motes(g, t, 26, 3, [PAL.stone[6]!, PAL.stone[5]!, PAL.bone[3]!]);
  return g;
}

/** Forget the cached fields (tests). */
export function resetTitleV2(): void {
  art = undefined;
}
