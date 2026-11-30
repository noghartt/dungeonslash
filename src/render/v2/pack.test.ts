import { describe, expect, it } from 'vitest';
import { CREATURE_TAGS, SPELLS } from '../../data/ids';
import { EFFECTS } from '../fp/fx/combat/registry';
import { HERO_STATUS_AURAS } from '../scenes/fp/common';
import { discoverPack } from './discover';
import { buildPack, packCounts, packFiles, packPath, parsePackJson } from './pack';
import { FIXTURE_IMAGES, FIXTURE_JSON, fixturePack } from './__fixtures__/pack';

describe('v2 pack discovery', () => {
  it('names files from the pack root whatever the glob prefix', () => {
    expect(packPath('/assets/v2/actors/ghoul/actor.json')).toBe('actors/ghoul/actor.json');
    expect(packPath('../../assets/v2/fx/a/fx.json')).toBe('fx/a/fx.json');
    expect(packPath('/elsewhere/x.png')).toBe('elsewhere/x.png');
  });

  it('builds every asset class from the files, skips what is broken and says why', () => {
    const p = fixturePack();
    expect([...p.actors.keys()]).toEqual(['skeleton_soldier']);
    expect([...p.env.keys()]).toEqual(['ossuary']);
    expect([...p.viewmodels.keys()].sort()).toEqual(['lantern', 'longsword']);
    expect([...p.fx.keys()].sort()).toEqual(['blood_burst', 'deaths_door', 'hit_slash']);
    expect([...p.backdrops]).toEqual([['ossuary_vista', 'backdrops/ossuary_vista.png']]);
    expect(packCounts(p)).toEqual({ actors: 1, textures: 3, props: 2, viewmodels: 2, fx: 3, backdrops: 1, images: Object.keys(FIXTURE_IMAGES).length });
    expect(p.problems).toContain('actors/broken/actor.json: bad heightUnits');
    expect(p.problems).toContain('env/ossuary/env.json: texture missing: file not found');
    expect(p.problems.some((x) => x.startsWith('notes.json'))).toBe(false);
  });

  it('the folder names the asset, whatever its id says — and the id becomes the folder\'s', () => {
    const p = buildPack(
      { '/assets/v2/fx/spark/fx.json': { id: 'other', file: 's.png', frameW: 4, frameH: 4 }, '/assets/v2/env/ossuary/env.json': { dungeon: 'crypt' }, '/assets/v2/viewmodels/lantern/viewmodel.json': { id: 'lamp', file: 's.png', frameW: 4, frameH: 4, clips: { idle: { row: 0, frames: 1 } } } },
      { '/assets/v2/fx/spark/s.png': 'u', '/assets/v2/viewmodels/lantern/s.png': 'u' },
    );
    expect([...p.fx.keys()]).toEqual(['spark']);
    // everything that resolves by `def.id` (cels, effects, hands) finds the asset under its folder
    expect(p.fx.get('spark')!.id).toBe('spark');
    expect(p.viewmodels.get('lantern')!.id).toBe('lantern');
    expect(p.env.get('ossuary')!.dungeon).toBe('ossuary');
    expect(p.problems.join()).toMatch(/id "other" is not its folder "spark"/);
    expect(p.problems.join()).toMatch(/id "crypt" is not its folder "ossuary"/);
  });

  it('reads the JSON files as text, one by one: a file that is not JSON loses its own asset and says so', () => {
    const { json, problems } = parsePackJson({
      '/assets/v2/fx/hit_slash/fx.json': JSON.stringify(FIXTURE_JSON['/assets/v2/fx/hit_slash/fx.json']),
      '/assets/v2/fx/blood_burst/fx.json': '{ "id": "blood_burst", "file": "sheet.png", ',
      '/assets/v2/actors/skeleton_soldier/actor.json': '',
    });
    expect(Object.keys(json)).toEqual(['/assets/v2/fx/hit_slash/fx.json']);
    expect(problems).toHaveLength(2);
    expect(problems.join('\n')).toMatch(/^actors\/skeleton_soldier\/actor\.json: not JSON \(/);
    expect(problems.join('\n')).toMatch(/fx\/blood_burst\/fx\.json: not JSON \(/);
    const p = buildPack(json, FIXTURE_IMAGES, problems);
    expect([...p.fx.keys()]).toEqual(['hit_slash']);
    expect(p.actors.size).toBe(0);
    expect(p.problems.slice(0, 2)).toEqual(problems);
  });

  it('a vista that stands alone (backdrops/<dungeon>.png) is loaded with its dungeon', () => {
    const p = buildPack({}, { '/assets/v2/backdrops/drowned_abbey.png': 'u', '/assets/v2/backdrops/title.png': 'u' });
    expect(packFiles(p, { dungeon: 'drowned_abbey', shared: false })).toEqual(['backdrops/drowned_abbey.png']);
    expect(packFiles(p, { dungeon: 'ossuary', shared: false })).toEqual([]);
  });

  it('an empty pack is a pack', () => {
    const p = buildPack({}, {});
    expect(packCounts(p)).toEqual({ actors: 0, textures: 0, props: 0, viewmodels: 0, fx: 0, backdrops: 0, images: 0 });
    expect(packFiles(p, { dungeon: 'ossuary', creatures: ['ghoul'] })).toEqual([]);
  });

  it('lists what a dungeon level needs: its env, its creatures, the shared sheets', () => {
    const p = buildPack(
      { ...FIXTURE_JSON, '/assets/v2/actors/ghoul/actor.json': { heightUnits: 0.8, ranks: { '1': { file: 'r1.png', cellW: 4, cellH: 4, anchorX: 2, anchorY: 4 } }, clips: { idle: { row: 0, frames: 1 }, attack: { row: 0, frames: 1 } } } },
      { ...FIXTURE_IMAGES, '/assets/v2/actors/ghoul/r1.png': 'u' },
    );
    const need = packFiles(p, { dungeon: 'ossuary', creatures: ['skeleton_soldier'] });
    expect(need).toContain('env/ossuary/tex/bone_wall.png');
    expect(need).toContain('env/ossuary/tex/skull_niche.emit.png');
    expect(need).toContain('backdrops/ossuary_vista.png');
    expect(need).toContain('actors/skeleton_soldier/r1.emit.png');
    expect(need).toContain('viewmodels/lantern/sheet.png');
    expect(need).toContain('fx/hit_slash/sheet.png');
    expect(need).not.toContain('actors/ghoul/r1.png');
    expect(packFiles(p, { creatures: ['ghoul'], shared: false })).toEqual(['actors/ghoul/r1.png']);
    expect(packFiles(p).length).toBe(p.images.size);
  });

  // The runtime's half of `scripts/assets/check.py`: whatever is committed under assets/v2 must be readable as the
  // contract says, file by file. An empty pack passes.
  it('the shipped pack under assets/v2 parses without a problem', () => {
    const p = discoverPack();
    expect(p.problems).toEqual([]);
    for (const [id, a] of p.actors) expect(a.ranks.some((r) => !!r), `actor ${id} has a rank`).toBe(true);
  });
});

// The shipped FX sheets share legacy ids across spaces (`bleed`: the blood aura in the world, the dripping border
// on the screen). Within ONE space an id may be claimed once: a second claim would never play.
describe('the shipped FX sheets', () => {
  it('claim each legacy effect at most once per space', () => {
    const seen = new Map<string, string>();
    for (const [id, def] of discoverPack().fx) {
      for (const r of def.replaces) {
        const key = `${def.space}|${r}`;
        expect(seen.get(key), `${key} is replaced by both ${seen.get(key)} and ${id}`).toBeUndefined();
        seen.set(key, id);
      }
    }
  });
});

// The polish pass (ADR 0036): the pack covers the whole fx layer. Every legacy combat effect has a world sheet,
// every spell something to carry it across the hall, every status the hero can bear and every one-shot of the
// hero's own body a screen sheet, and the roles the scenes replace a procedural pulse with are filled. (An empty
// pack — a checkout without the generated art — passes: there is nothing to cover with.)
describe('the shipped FX sheets cover the fx layer', () => {
  const pack = discoverPack();
  const claimed = (space: 'world' | 'screen'): Set<string> => new Set([...pack.fx.values()].filter((d) => d.space === space).flatMap((d) => d.replaces));
  const shipped = pack.fx.size > 0;

  it.runIf(shipped)('every combat effect has a world sheet', () => {
    const world = claimed('world');
    expect(Object.keys(EFFECTS).filter((id) => !world.has(id))).toEqual([]);
  });

  it.runIf(shipped)('every spell has a carrier for its flight, and every kind of creature a death', () => {
    const world = claimed('world');
    expect(SPELLS.filter((id) => !world.has(`flight:${id}`))).toEqual([]);
    expect(CREATURE_TAGS.filter((tag) => !world.has(`death:${tag}`))).toEqual([]);
    // what travels loops; what a creature leaves does not
    for (const d of pack.fx.values()) {
      if (d.replaces.some((r) => r.startsWith('flight:'))) expect(d.loop, `${d.id} loops`).toBe(true);
      if (d.replaces.some((r) => r.startsWith('death'))) expect(d.loop, `${d.id} plays once`).toBe(false);
    }
  });

  it.runIf(shipped)('the hero\'s own side has screen sheets: statuses, one-shots, the roles that replace a pulse', () => {
    const screen = claimed('screen');
    expect([...HERO_STATUS_AURAS].filter((id) => !screen.has(id))).toEqual([]);
    expect(['heal', 'block', 'parry', 'potion', 'screen:hurt', 'screen:heal', 'screen:trap'].filter((id) => !screen.has(id))).toEqual([]);
    for (const role of ['low_hp', 'darkness', 'madness', 'deaths_door']) expect(pack.fx.get(role)?.space, role).toBe('screen');
    // borders are authored at the game's 2 px cluster and drawn 2× (a quarter of the memory of a 640 × 360 sheet)
    for (const d of pack.fx.values()) if (d.space === 'screen') expect([d.frameW * (d.scale ?? 1), d.frameH * (d.scale ?? 1)], d.id).toEqual([640, 360]);
  });

  it.runIf(shipped)('the ambient sheets the rooms are staged with are there', () => {
    for (const id of ['torch_flame', 'ember_drift', 'smoke_puff', 'dust_motes', 'water_drip']) expect(pack.fx.get(id)?.space, id).toBe('world');
  });

  it.runIf(pack.actors.has('skeleton_soldier'))('the skeleton soldier has a body-part mask at every rank (limb loss)', () => {
    for (const r of pack.actors.get('skeleton_soldier')!.ranks) expect(r?.parts, r?.file).toMatch(/\.parts\.png$/);
  });
});

