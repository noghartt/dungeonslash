// The light a fight is fought in is the torch PLUS the hero's own light source (a lantern: the `lightBonus` stat).
// The HUD names the band of that sum and the stage is lit by it; the raw torch and the bonus are in the data
// attributes and the tooltip. (Playtest: raw 17 + 25 is Shadowy, and was shown as Dark.)
import { buildFight } from './battle-lib/fixture.mjs';

export const description = 'battle: the light meter and the stage follow the effective light (torch + lantern), not the raw meter';
export const timeoutMs = 90000;

// LIGHT_BAND_MIN of src/data/ids.ts
const BANDS = [
  ['radiant', 76],
  ['dim', 51],
  ['shadowy', 26],
  ['dark', 1],
  ['pitch_black', 0],
];
const bandOf = (light) => BANDS.find(([, min]) => light >= min)[0];

export async function run(t) {
  for (const [torch, shot] of [
    [17, 'torch-17-with-a-lantern'],
    [0, 'torch-out-with-a-lantern'],
  ]) {
    t.step(`a gravedigger (lantern on the belt) at torch ${torch}`);
    await t.goto(`/?fresh=1&seed=${31 + torch}`);
    const fight = await buildFight({ seed: 31 + torch, origin: 'gravedigger', enemies: ['skeleton_soldier', 'ghoul'], context: { light: torch }, edit: ({ state }) => void (state.run.light = torch) });
    const hero = fight.state.run.room.combat.combatants.find((c) => c.kind === 'hero');
    const bonus = hero.stats.lightBonus ?? 0;
    t.assert(bonus > 0, `the hero's light source adds ${bonus}`);
    const want = Math.min(100, torch + bonus);
    t.assert(bandOf(want) !== bandOf(torch), `the case matters: torch ${torch} is ${bandOf(torch)}, the fight is fought at ${want} (${bandOf(want)})`);
    await t.loadState(fight.state);
    await t.waitForScreen('battle');
    await t.waitForTestId('battle-light');
    await t.eval(() => window.__ds.stage.advance(600));
    const meter = await t.eval(() => ({ ...document.querySelector('[data-testid="battle-light"]').dataset, text: document.querySelector('[data-testid="battle-light"]').textContent }));
    t.assert(Number(meter.value) === want && meter.band === bandOf(want), `the meter shows ${want} ${bandOf(want)}: ${JSON.stringify(meter)}`);
    t.assert(Number(meter.torch) === torch && Number(meter.bonus) === bonus, `torch ${torch} and bonus ${bonus} are kept apart: ${JSON.stringify(meter)}`);
    t.assert(meter.text.includes(String(want)), `the number shown is the effective light: "${meter.text}"`);
    const lit = await t.eval(() => window.__dsBattle.state().litBy);
    t.assert(lit === want, `the stage is lit by ${want}: ${lit}`);
    await t.hover('battle-light');
    const tip = await t.eval(() => document.querySelector('.ds-tooltip, [role="tooltip"]')?.textContent ?? '');
    t.assert(tip.includes(`Torch ${torch}`) && tip.includes(`adds ${bonus}`), `the tooltip tells torch and bonus apart: "${tip}"`);
    await t.screenshot(shot);
  }
}
