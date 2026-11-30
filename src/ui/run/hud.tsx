/**
 * `<RunHud />`: the exploration strip across the top of the map and room screens (GDD §11 "Exploration HUD").
 * Light meter with the five bands, torches and rations with the hunger clock, carried gold, dungeon and depth,
 * the hero's HP / stress with wound pips (click → character sheet), shortcuts, and warnings.
 *
 * Test ids: `run-hud`, `hud-dungeon`, `hud-light` (data-light, data-effective, data-band), `hud-torches`,
 * `hud-rations`, `hud-hunger`, `hud-gold` (data-gold), `hud-hero` (data-hp, data-max, data-stress), `hud-pack`,
 * `hud-equipment` (E), `hud-tree`, `hud-tactics`, `hud-settings`, `hud-warning-<id>`.
 */
import type { ComponentChildren } from 'preact';
import { navigate, phase } from '../../app/game';
import { canOpenSide } from '../../app/flow';
import { state } from '../../app/store';
import { uiIcon, woundIcon } from '../../render/icons';
import type { UiIconName } from '../../render/icons';
import { Button, Icon, LinkedText, RichText, Tooltip, hintSuffix, inputKind } from '../base';
import { openEquipment, useEquipmentHotkey } from '../equipment/hotkey';
import { BAND_NAMES, BAND_STEPS, afflictionName, bandLines, dungeonName, partName, plural, virtueName, woundName } from './labels';
import { hudModel } from './model';
// post-MVP hirelings (ADR 0030): the party summary of the strip (nothing when the hero marches alone)
import { CompanyHud } from '../company/strip';
import type { HudModel, HudWarning } from './model';

const WARNING_ICONS: Record<HudWarning['id'], UiIconName> = {
  deaths_door: 'skull',
  starving: 'ration',
  no_rations: 'ration',
  meal_due: 'ration',
  pitch_black: 'light',
  no_light: 'torch',
  bleeding: 'heart',
  affliction: 'stress',
};

function Counter({ icon, value, testid, tip, title, warn }: { icon: UiIconName; value: ComponentChildren; testid: string; tip: ComponentChildren; title: string; warn?: boolean }) {
  return (
    <Tooltip title={title} content={<div class="run-tip">{tip}</div>}>
      <span class={`run-hud__counter ${warn ? 'run-hud__counter--warn' : ''}`} data-testid={testid}>
        <Icon source={uiIcon(icon)} />
        <span>{value}</span>
      </span>
    </Tooltip>
  );
}

export function LightMeter({ m }: { m: HudModel }) {
  const pct = Math.max(0, Math.min(100, m.light));
  const lines = bandLines(m.band, m.bandFx);
  return (
    <Tooltip
      title={`Light ${m.light} · ${BAND_NAMES[m.band]}`}
      content={
        <div class="run-tip">
          {m.lightBonus ? <p class="ds-dim">{`Your light source adds ${m.lightBonus}: the dark counts ${m.effective}.`}</p> : null}
          {lines.map((l) => (
            <p key={l}>
              <LinkedText text={l} />
            </p>
          ))}
          <p>
            <RichText text={`{t:light_${m.band}|${BAND_NAMES[m.band]}}: see {t:light}.`} />
          </p>
          <p class="ds-dim">{m.nextDecay !== null ? `The next room burns ${m.nextDecay} of it. A torch bundle refuels it.` : 'The torch burns down each room. A torch bundle refuels it.'}</p>
        </div>
      }
    >
      <span class={`run-light run-light--${m.band}`} data-testid="hud-light" data-light={m.light} data-effective={m.effective} data-band={m.band}>
        <Icon source={uiIcon('light')} />
        <span class="run-light__meter">
          <span class="run-light__fill" style={{ width: `${pct}%` }} />
          {BAND_STEPS.filter((s) => s.min > 1).map((s) => (
            <span key={s.band} class="run-light__tick" style={{ left: `${s.min}%` }} />
          ))}
        </span>
        <span class="run-light__band">{BAND_NAMES[m.band]}</span>
      </span>
    </Tooltip>
  );
}

/** Wound pips shown in the strip (the tooltip lists them all); more would push the shortcuts out of the view. */
const MAX_PIPS = 2;

function HeroSummary({ m }: { m: HudModel }) {
  const hpPct = Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100));
  const stressPct = Math.max(0, Math.min(100, (m.stress / 200) * 100));
  const open = (): void => void navigate('character', { tab: 'body' });
  return (
    <Tooltip
      title="Body & mind"
      content={
        <div class="run-tip">
          <p>{`HP ${Math.min(m.hp, m.maxHp)}/${m.maxHp} · Stress ${m.stress}/200`}</p>
          <p class={m.vital.pct < 35 ? 'ds-blood' : ''}>
            <RichText text={`Weakest vital part: ${m.vital.part} ${m.vital.hp}/${m.vital.max}. Head or torso at 0 is {t:deaths_door}, whatever your total HP.`} />
          </p>
          {m.deathsDoor && <p class="ds-blood">Death's Door: the next blow to head or torso may kill.</p>}
          {m.affliction && <p class="run-tip--stress">{`Afflicted: ${afflictionName(m.affliction as never)}`}</p>}
          {m.virtue && <p class="run-tip--good">{`Virtue: ${virtueName(m.virtue as never)}`}</p>}
          {m.wounds.map((w) => (
            <p key={w.id} class={w.treated ? 'ds-dim' : 'ds-blood'}>{`${woundName(w.type)}${w.part ? ` (${partName(w.part)})` : ''}${w.treated ? ', treated' : ''}`}</p>
          ))}
          <p class="ds-dim">{inputKind.value === 'touch' ? 'Tap for the character sheet.' : 'Click for the character sheet.'}</p>
        </div>
      }
    >
      <button type="button" class={`run-hud__hero ${m.deathsDoor ? 'run-hud__hero--dd' : ''}`} data-testid="hud-hero" data-hp={m.hp} data-max={m.maxHp} data-stress={m.stress} onClick={open}>
        <span class="run-hud__bars">
          <span class="run-mini run-mini--hp">
            <span style={{ width: `${hpPct}%` }} />
          </span>
          <span class="run-mini run-mini--stress">
            <span style={{ width: `${stressPct}%` }} />
            <i />
          </span>
        </span>
        <span class={`run-hud__vital ${m.vital.pct < 35 ? 'run-hud__vital--low' : ''}`} data-testid="hud-vital" data-part={m.vital.part} data-pct={m.vital.pct}>
          <span class="run-hud__vital-name">{m.vital.part === 'head' ? 'HEAD' : 'TORSO'}</span>
          <span>{`${m.vital.hp}/${m.vital.max}`}</span>
        </span>
        <span class="run-hud__nums">
          <span>{`${Math.min(m.hp, m.maxHp)}`}</span>
          <span class="run-hud__stress">{m.stress}</span>
        </span>
        {m.wounds.slice(0, MAX_PIPS).map((w) => (
          <Icon key={w.id} source={woundIcon(w.type)} class={`run-hud__pip ${w.treated ? 'run-hud__pip--treated' : ''}`} />
        ))}
        {m.wounds.length > MAX_PIPS && <span class="run-hud__more">{`+${m.wounds.length - MAX_PIPS}`}</span>}
      </button>
    </Tooltip>
  );
}

/** The strip. `extra` goes before the shortcut buttons (e.g. a map toggle). */
export function RunHud({ extra }: { extra?: ComponentChildren }) {
  const m = hudModel(state.value);
  const p = phase.value;
  useEquipmentHotkey();
  if (!m) return null;
  return (
    <div class="run-hud" data-testid="run-hud">
      <div class="run-hud__strip">
        <span class="run-hud__where" data-testid="hud-dungeon" data-depth={m.depth}>
          <span class="run-hud__dungeon">{dungeonName(m.dungeon)}</span>
          <span class="run-hud__depth">{`Level ${m.depth}`}</span>
        </span>
        <LightMeter m={m} />
        <Counter icon="torch" value={m.torches} testid="hud-torches" title="Torch bundles" tip="Use one between rooms to refuel the light." warn={m.torches === 0} />
        <Counter
          icon="ration"
          value={m.rations}
          testid="hud-rations"
          title="Rations"
          tip={
            <>
              <p>
                <RichText text={m.starving ? 'Starving: each room costs HP and {t:stress} until you eat.' : `A meal is eaten every 5–7 rooms ({t:hunger}). Next in ${plural(m.mealIn, 'room')}.`} />
              </p>
              <p class="ds-dim">Rest sites also take a ration.</p>
            </>
          }
          warn={m.rations === 0}
        />
        <span class={`run-hud__hunger ${m.starving ? 'run-hud__hunger--starving' : m.mealIn <= 1 ? 'run-hud__hunger--due' : ''}`} data-testid="hud-hunger" data-meal-in={m.mealIn}>
          {m.starving ? 'STARVING' : m.mealIn <= 1 ? 'MEAL DUE' : `MEAL ${m.mealIn}`}
        </span>
        <Counter icon="gold" value={<span data-testid="hud-gold" data-gold={m.gold}>{m.gold}</span>} testid="hud-gold-counter" title="Gold carried" tip={<RichText text="Coins take space and are lost on {t:death} unless they sit in the {t:secure_pouch}. Banked on return." />} />
        <HeroSummary m={m} />
        <CompanyHud />
        {m.buffs.length > 0 && (
          <span class="run-hud__buffs" data-testid="hud-buffs">
            {m.buffs.map((b) => (
              <Tooltip
                key={b.id}
                title={`${b.positive ? 'Boon' : 'Curse'}: ${b.name}`}
                content={
                  <div class="run-tip">
                    {b.description && <p>{b.description}</p>}
                    {b.lines.map((l) => (
                      <p key={l} class={b.positive ? 'run-tip--good' : 'ds-blood'}>
                        <LinkedText text={l} />
                      </p>
                    ))}
                    {b.left && <p class="ds-dim">{b.left}</p>}
                  </div>
                }
              >
                <span class={`run-buff run-buff--${b.positive ? 'boon' : 'curse'}`} data-testid={`hud-buff-${b.id}`} aria-label={b.name}>
                  <Icon source={uiIcon(b.positive ? 'plus' : 'minus')} />
                </span>
              </Tooltip>
            ))}
          </span>
        )}
        <span class="run-hud__warnings">
          {m.warnings.map((w) => (
            <Tooltip key={w.id} title={w.text} content={<div class="run-tip"><LinkedText text={w.hint} /></div>}>
              <span class={`run-warning ${w.severe ? 'run-warning--severe' : ''}`} data-testid={`hud-warning-${w.id}`} aria-label={w.text}>
                <Icon source={uiIcon(WARNING_ICONS[w.id])} />
              </span>
            </Tooltip>
          ))}
        </span>
        {extra}
        {canOpenSide('character', p) && (
          <Button testid="hud-equipment" size="small" onClick={openEquipment} title={`Equipment, body and boons${hintSuffix('equipment')}`}>
            Equip
          </Button>
        )}
        {canOpenSide('character', p) && (
          <Button testid="hud-pack" size="small" onClick={() => navigate('character', { tab: 'gear' })} title={`Gear and pack${hintSuffix('sheet')}`}>
            Pack
          </Button>
        )}
        {canOpenSide('tree', p) && (
          <Button testid="hud-tree" size="small" onClick={() => navigate('tree')} title="Passive tree">
            Tree
          </Button>
        )}
        {canOpenSide('character', p) && (
          <Button testid="hud-tactics" size="small" onClick={() => navigate('character', { tab: 'tactics' })} title="Combat tactics">
            Tactics
          </Button>
        )}
        <Button testid="hud-settings" size="small" onClick={() => navigate('settings')} title="Settings">
          Menu
        </Button>
      </div>
    </div>
  );
}
