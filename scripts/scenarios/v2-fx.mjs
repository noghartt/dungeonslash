// assets v2 (ADR 0036): every combat effect of the fx layer has a drawn sheet in the pack — blows, spells and what
// carries them across the hall, heals, wards, auras, deaths by kind of creature, the hero's own side at the edges
// of the view. Each is played on a paused fight (`__dsBattle.playFx`) and must CHANGE the frame; the stills are
// the review material (four effects a shot, one per battle rank).
import { buildFight } from './battle-lib/fixture.mjs';

export const description = 'v2: every combat effect (blows, spells and their flights, auras, deaths, hero-side screen effects) plays as a sheet of the pack';
export const timeoutMs = 240000;

/** World effects, four a shot (ranks 1..4), stilled `ms` after they began. */
const WORLD = [
  ['blows', 160, ['slash', 'pierce', 'blunt', 'bite']],
  ['wards', 160, ['parry', 'block', 'dodge', 'heal']],
  ['fire-frost', 230, ['pyre', 'grave_chill', 'storm_litany', 'lux_benedicta']],
  ['occult', 260, ['eldritch_gaze', 'whispers_of_the_void', 'umbral_step', 'sight_beyond']],
  ['blood-bone', 300, ['blood_pact', 'hemoplague', 'corpse_explosion', 'bone_thrall']],
  ['rites', 420, ['consecrate', 'sanctuary', 'rite_of_mending', 'potion']],
  ['miasma', 300, ['miasma', 'holy_nova', 'blood_rain', 'kick']],
];
const AURAS = [
  ['auras-1', ['bleed', 'blight', 'burn', 'frostbite']],
  ['auras-2', ['shocked', 'stun', 'blind', 'marked']],
  ['auras-3', ['guard', 'regen', 'hallowed', 'frenzy']],
  ['auras-4', ['drowning', 'cursed', 'riposte', 'enchant_shock']],
];
const DEATHS = [
  ['deaths-1', 330, [['undead'], ['beast'], ['vampire'], ['eldritch']]],
  ['deaths-2', 330, [['swarm'], ['aquatic'], [], ['human']]],
];
/** A spell's flight: stilled in the hand (cast), on the way, and landing. */
const SPELLS = ['ember_volley', 'rime_shard', 'sanguine_lance', 'storm_litany', 'lux_benedicta', 'eldritch_gaze', 'corpse_explosion', 'rite_of_mending'];
const SCREEN_LOOPS = ['bleed', 'blight', 'burn', 'frostbite', 'shocked', 'regen', 'hallowed', 'cursed'];
const SCREEN_ONCE = ['heal', 'block', 'parry', 'potion'];

async function fight(t, art) {
  await t.goto(`/?fresh=1&seed=47&art=${art}`);
  const f = await buildFight({ seed: 47, origin: 'templar', enemies: ['skeleton_soldier', 'ghoul', 'skeleton_archer', 'skeleton_soldier'] });
  await t.loadState(f.state);
  await t.waitForScreen('battle');
  await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { timeout: 30000, label: 'warm-up done' });
  await t.click('battle-pause');
  // the game decodes an effect sheet the first time it plays (the procedural effect stands in that once): this
  // scenario checks the coverage of the pack, so every sheet is decoded up front
  if (art === 'v2') await t.eval(() => window.__ds.loadV2('fx/'));
  await t.eval(() => window.__ds.stage.advance(400));
}

/** Play the effects and compose the frame in one step (the page's own clock runs between two calls). */
const play = (t, list) => t.eval((l) => { for (const o of l) window.__dsBattle.playFx(o); window.__ds.stage.advance(16); }, list);
const still = async () => {};

export async function run(t) {
  for (const art of ['v2', 'legacy']) {
    t.step(`a paused fight under ${art}`);
    await fight(t, art);
    const status = await t.eval(() => window.__ds.art());
    const v2 = art === 'v2';
    if (v2) {
      t.assert(status.failed.length === 0, `every image of the pack decodes: ${status.failed.join('; ')}`);
      t.assert(status.problems.length === 0, `the pack has no problems: ${status.problems.join('; ')}`);
    }
    /**
     * Still the frame and check WHO drew the effects: under v2 every one of the `n` played is a sheet of the pack
     * and none is left to the procedural layer; under legacy it is the other way round.
     */
    const shot = async (name, n, { screen = false, carriers = 0 } = {}) => {
      await still(t);
      const d = await t.eval(() => window.__dsBattle.fxDrawn());
      const sheets = screen ? d.screenV2 : d.v2;
      const procedural = screen ? d.screenLegacy : d.legacy;
      if (v2) {
        t.assert(sheets === n && procedural === 0, `${name}: all ${n} are sheets of the pack: ${JSON.stringify(d)}`);
        t.assert(d.carriers === carriers, `${name}: ${carriers} carrier(s) in flight are sheets: ${JSON.stringify(d)}`);
      } else t.assert(sheets === 0 && d.carriers === 0 && procedural === n, `${name}: the legacy set draws all ${n} itself: ${JSON.stringify(d)}`);
      await t.screenshot(`${art}-${name}`);
      await t.eval(() => window.__dsBattle.clearFx());
    };

    t.step(`${art}: blows, spells, rites on the four ranks`);
    for (const [name, ms, ids] of WORLD) {
      await play(t, ids.map((id, i) => ({ id, on: i + 1, agoMs: ms })));
      await shot(name, ids.length);
    }
    t.step(`${art}: deaths by kind of creature`);
    for (const [name, ms, tags] of DEATHS) {
      await play(t, tags.map((tg, i) => ({ id: 'death', on: i + 1, tags: tg, agoMs: ms })));
      await shot(name, tags.length);
    }
    t.step(`${art}: status auras`);
    for (const [name, ids] of AURAS) {
      await play(t, ids.map((id, i) => ({ id, on: i + 1, aura: true })));
      await shot(name, ids.length);
    }
    t.step(`${art}: spells in the hand, on the way, landing`);
    for (let i = 0; i < SPELLS.length; i += 3) {
      const three = SPELLS.slice(i, i + 3);
      const at = [380, 720, 1080];
      await play(t, three.map((spell, k) => ({ id: spell, spell, on: [1, 2, 3][k], agoMs: at[k] })));
      // 380 ms: the sign in the hand; 720 ms: the carrier on its way; 1080 ms: landed (the impact sheet)
      const landed = three.filter((_, k) => at[k] >= 975).length;
      if (v2) {
        await still(t);
        const d = await t.eval(() => window.__dsBattle.fxDrawn());
        t.assert(d.carriers === three.length - landed && d.v2 === landed && d.legacy === 0, `${three.join(', ')}: carriers and impacts are sheets: ${JSON.stringify(d)}`);
        await t.screenshot(`${art}-spells-${three.join('+')}`);
        await t.eval(() => window.__dsBattle.clearFx());
      } else await shot(`spells-${three.join('+')}`, landed);
    }
    t.step(`${art}: the hero's own side`);
    for (const id of SCREEN_ONCE) {
      await play(t, [{ id, on: 'hero', agoMs: 200 }]);
      await shot(`hero-${id}`, 1, { screen: true });
    }
    for (const id of SCREEN_LOOPS) {
      await play(t, [{ id, on: 'hero', status: true }]);
      await shot(`hero-status-${id}`, 1, { screen: true });
    }
  }
}
