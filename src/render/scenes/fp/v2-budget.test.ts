/**
 * assets v2 (ADR 0036): what of the SHIPPED pack is decoded while the game runs — measured over a typical Ossuary
 * level and fight with a decoder that reads each PNG's real size from its header (Node decodes no PNG). The level
 * brings its stones, the hands at rest and the common effects; a fight's creatures come when their room is
 * entered; other ranks, effects and gestures when first drawn; the next level lets the last one go.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getItemBase } from '../../../data/items';
import { newGame } from '../../../sim/run';
import type { Hero, ItemInstance } from '../../../sim/types';
import { PixelBuffer } from '../../pixel/buffer';
import { v2ActorCel, v2FxReplacing } from '../../v2/cels';
import { V2_DECODE_CONCURRENCY, loadV2Images, setV2Decoder } from '../../v2/loader';
import { packFiles } from '../../v2/pack';
import { V2_RESIDENT_BUDGET, resetV2Resident, settleV2Resident, v2ResidentBytes } from '../../v2/resident';
import { resetV2DecodedPeak, setArtSet, setV2Pack, v2DecodedBytes, v2Pack } from '../../v2/store';
import { artWarmSteps, creaturesOf, stageV2Encounter } from './warmup';
import { heroLookOf } from './hero';
import { v2HeroModelIds } from './v2-hands';

const ROOT = resolve(__dirname, '../../../..');
const MiB = 1024 * 1024;

/** The real size of a pack PNG, from its header. */
function pngSize(url: string): { w: number; h: number } {
  const b = readFileSync(resolve(ROOT, `.${url.split('?')[0]}`));
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

let inFlight = 0;
let peakInFlight = 0;
function realSizedDecoder(): void {
  inFlight = 0;
  peakInFlight = 0;
  setV2Decoder(async (url) => {
    inFlight++;
    peakInFlight = Math.max(peakInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 0));
    const { w, h } = pngSize(url);
    inFlight--;
    return new PixelBuffer(w, h);
  });
}

const item = (baseId: string): ItemInstance => ({ id: `t_${baseId}`, baseId: getItemBase(baseId as never).id, ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false });
const templar = (): Hero => {
  const hero = newGame({ seed: 7, origin: 'templar', name: 'Test' }).hero!;
  hero.inventory.equipment.mainHand = item('longsword');
  hero.inventory.equipment.offHand = item('lantern');
  return hero;
};

const bytesOf = (files: readonly string[]): number => files.reduce((n, f) => n + (() => {
  const s = pngSize(v2Pack().images.get(f)!);
  return s.w * s.h * 4;
})(), 0);

afterEach(() => {
  setV2Decoder(null);
  resetV2Resident();
  setV2Pack(undefined);
  setArtSet('v2');
});

const hasPack = v2Pack().actors.has('skeleton_soldier') && v2Pack().fx.size > 0;

describe.skipIf(!hasPack)('v2 residency: the shipped pack in a typical Ossuary level', () => {
  it('a level and a fight stay within the budget, decoded a few at a time; the next level lets the last one go', async () => {
    setV2Pack(undefined); // (the shipped pack, nothing decoded)
    realSizedDecoder();
    resetV2DecodedPeak();
    const hero = templar();

    // BEFORE (for the record): what the warm-up used to decode for this level — every creature of the roster at
    // every rank, every effect, the hands, both bare hands and the two-armed gestures
    const before = packFiles(v2Pack(), {
      dungeon: 'ossuary',
      creatures: creaturesOf('ossuary', 1),
      viewmodels: [...v2HeroModelIds(heroLookOf(hero).ap), 'hand_main', 'hand_off', 'hands'],
    });
    const beforeBytes = bytesOf(before);

    // the level's loading screen
    const steps = artWarmSteps('ossuary', 1, hero);
    for (const s of steps) await s.wait?.();
    const level = v2DecodedBytes().now;

    // a fight: its room entered (the encounter staged), its creatures drawn at their ranks, then the front one
    // falls and the others step up; blows and a death land
    const fight = [
      { id: 'skeleton_soldier', rank: 1 },
      { id: 'ghoul', rank: 2 },
      { id: 'skeleton_archer', rank: 3 },
      { id: 'skeleton_soldier', rank: 4 },
    ];
    stageV2Encounter(fight);
    await settleV2Resident();
    for (const e of fight) expect(v2ActorCel(e.id, (e.rank - 1) as 0, 'idle', 0), `${e.id} at rank ${e.rank}`).not.toBeNull();
    // the ghoul steps into rank 1: drawn at once with a rank it has, its own sheet asked for
    expect(v2ActorCel('ghoul', 0, 'attack', 0)).not.toBeNull();
    for (const id of ['slash', 'pierce', 'blunt', 'death:undead', 'bleed']) v2FxReplacing(id, 'world');
    await settleV2Resident();
    expect(v2ActorCel('ghoul', 0, 'attack', 0)!.pxPerUnit).toBeGreaterThan(v2ActorCel('ghoul', 1, 'attack', 0)!.pxPerUnit);
    const peak = v2DecodedBytes().peak;
    console.log(
      `v2 residency, Ossuary: before ${(beforeBytes / MiB).toFixed(0)} MiB decoded by the level's warm-up; ` +
        `now ${(level / MiB).toFixed(0)} MiB for the level, peak ${(peak / MiB).toFixed(0)} MiB through a fight, ` +
        `${peakInFlight} decodes at once`,
    );
    expect(peak).toBeLessThanOrEqual(V2_RESIDENT_BUDGET);
    expect(peak).toBeLessThan(beforeBytes / 3);
    expect(peakInFlight).toBeLessThanOrEqual(V2_DECODE_CONCURRENCY);

    // the next level: the Ossuary's creatures and effects go, the Cathedral's stones come
    const next = artWarmSteps('crimson_cathedral', 1, hero);
    for (const s of next) await s.wait?.();
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 0)).toBeNull();
    expect(v2ResidentBytes()).toBeLessThan(level * 1.5);

    // the legacy set keeps none of it
    setArtSet('legacy');
    expect(v2ResidentBytes()).toBe(0);
  });

  it('over the budget the least recently drawn sheets go first', async () => {
    setV2Pack(undefined);
    realSizedDecoder();
    // every rank of the whole Ossuary roster, as the old warm-up did: far over the budget
    const all = packFiles(v2Pack(), { creatures: creaturesOf('ossuary', 1), shared: false });
    expect(bytesOf(all)).toBeGreaterThan(V2_RESIDENT_BUDGET);
    await loadV2Images(all);
    const { trimV2Resident } = await import('../../v2/resident');
    // (files read just now are "in use": trim as if a while had passed)
    const realNow = performance.now.bind(performance);
    const later = realNow() + 10_000;
    performance.now = () => later;
    try {
      expect(v2ActorCel('ghoul', 0, 'idle', 0)).not.toBeNull(); // drawn "now"
      trimV2Resident();
    } finally {
      performance.now = realNow;
    }
    expect(v2ResidentBytes()).toBeLessThanOrEqual(V2_RESIDENT_BUDGET);
    expect(v2ActorCel('ghoul', 0, 'idle', 0)).not.toBeNull();
  });
});
