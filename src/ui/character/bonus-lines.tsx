/** Modifier lines of a Bonus, each coloured by whether it helps (green) or hurts (red) the hero. */
import { formatBonus } from '../../data/tree';
import { formatModifier } from '../../sim/stats';
import type { Bonus, ModTarget, Modifier } from '../../sim/types';
import { LinkedText } from '../base';

/** Stats where a higher value is worse for the hero. */
const HIGHER_IS_WORSE: ReadonlySet<ModTarget> = new Set<ModTarget>(['damageTaken', 'ambushChance', 'priceMod']);

/** Does this modifier help the hero? (sign of the value, flipped for stats where more is worse) */
export function isBenefit(m: Modifier): boolean {
  return HIGHER_IS_WORSE.has(m.target) ? m.value < 0 : m.value > 0;
}

export function BonusLines({ bonus }: { bonus: Bonus }) {
  const mods = bonus.modifiers ?? [];
  // triggers and skills: the shared formatter's extra lines, neutral colour
  const extra = formatBonus({ ...(bonus.triggers ? { triggers: bonus.triggers } : {}), ...(bonus.skills ? { skills: bonus.skills } : {}) });
  return (
    <>
      {mods.map((m, i) => (
        <span key={`m${i}`} class={`ds-bonus-line ${isBenefit(m) ? 'ds-breakdown__pos' : 'ds-breakdown__neg'}`} data-benefit={isBenefit(m) ? 'true' : 'false'}>
          <LinkedText text={formatModifier(m)} />
        </span>
      ))}
      {extra.map((l) => (
        <span key={l} class="ds-bonus-line ds-dim">
          {l}
        </span>
      ))}
    </>
  );
}
