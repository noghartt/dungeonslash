// assets v2 (ADR 0036): the air of a v2 room — shafts of light through the openings of the place, the glare of its
// fires, embers and smoke over them, dust in the light, drips in the Drowned Abbey — staged through the light-pass
// hook of the renderer. Checked on the stage canvas against the legacy set, which stages none of it; the stills of
// the rooms of the three dungeons are the review material.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareForAbbey, roomFixture } from './run-lib/fixture.mjs';

export const description = 'v2: rooms are lit — light shafts, the glare of fires, embers, smoke and dust are staged (and none of it under legacy)';
export const timeoutMs = 240000;

const ROOMS = [
  ['ossuary', 'treasure'],
  ['ossuary', 'rest'],
  ['ossuary', 'shrine'],
  ['crimson_cathedral', 'shrine'],
  ['crimson_cathedral', 'treasure'],
  ['drowned_abbey', 'rest'],
  ['drowned_abbey', 'shrine'],
];

/** The stage canvas alone (the room's prompt covers the middle of a page screenshot), as `<name>.canvas.png`. */
async function canvasShot(t, name) {
  const url = await t.eval(() => document.querySelector('[data-testid="stage-canvas"]').toDataURL('image/png'));
  writeFileSync(join(t.outDir, `${name}.canvas.png`), Buffer.from(url.split(',')[1], 'base64'));
}

async function idle(t) {
  await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { timeout: 40000, label: 'the loading screen is gone' });
}

export async function run(t) {
  const fixtures = [];
  for (const [dungeon, type] of ROOMS) {
    fixtures.push(await roomFixture({ type, seed: 5, dungeon, minRow: 0, ...(dungeon === 'ossuary' ? {} : { prepare: (c) => prepareForAbbey(c) }), accept: (r) => r.detail?.type !== 'treasure' || !r.detail.mimic }));
  }
  for (const art of ['v2', 'legacy']) {
    await t.goto(`/?fresh=1&seed=5&art=${art}`);
    for (let i = 0; i < ROOMS.length; i++) {
      const [dungeon, type] = ROOMS[i];
      t.step(`${dungeon} ${type} under ${art}`);
      await t.loadState(fixtures[i].state);
      await t.waitForScreen('room');
      await idle(t);
      await t.eval(() => window.__ds.stage.advance(1700));
      const air = await t.eval(() => window.__dsRoom?.ambient() ?? null);
      t.log(`${dungeon} ${type} (${art}): ${JSON.stringify(air)}`);
      if (art === 'v2') {
        t.assert(air && air.glares > 0, `${dungeon} ${type}: its fires glare: ${JSON.stringify(air)}`);
        if (dungeon === 'crimson_cathedral') t.assert(air.shafts > 0, `${dungeon} ${type}: light falls through its windows: ${JSON.stringify(air)}`);
      } else t.assert(!air || (air.shafts === 0 && air.glares === 0 && air.sprites === 0), `${dungeon} ${type}: the legacy set stages no v2 ambience: ${JSON.stringify(air)}`);
      await t.screenshot(`${art}-${dungeon}-${type}`);
      await canvasShot(t, `${art}-${dungeon}-${type}`);
    }
  }
}
