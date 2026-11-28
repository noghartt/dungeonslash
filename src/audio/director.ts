import type { CombatEvent, RunEvent, Combatant, SkillAnim, CombatState, CombatOutcome } from '../sim/types';
import type { DungeonId, ScreenId, SpellId } from '../data/ids';
import type { EventBus } from '../core/events';
import { audio, type SfxId, type TrackId } from './index';
export interface Cue {
  id: SfxId;
  volume: number;
  pan: number;
  pitch: number;
  delayMs: number;
}
export type StageActor = Pick<Combatant, 'id' | 'side' | 'rank' | 'size'>;
const cue = (id: SfxId, volume = 0.72, pan = 0, pitch = 1, delayMs = 0): Cue => ({
  id,
  volume,
  pan,
  pitch,
  delayMs,
});
const gestures = {
  swing_light: 'swing_light',
  swing_heavy: 'swing_heavy',
  thrust: 'swing_light',
  stab: 'swing_light',
  shoot: 'gunshot',
  throw: 'swing_light',
  cast: 'spell_occult',
  guard: 'block_shield',
  bite: 'monster_growl',
  claw: 'swing_light',
  slam: 'swing_heavy',
  breath: 'monster_growl',
  shriek: 'monster_screech',
  buff: 'buff',
  use_item: 'item_equip',
  flee: 'footsteps_stone',
} satisfies Record<SkillAnim, SfxId>;
const spells = {
  ember_volley: 'spell_fire',
  pyre: 'spell_fire',
  rime_shard: 'spell_frost',
  grave_chill: 'spell_frost',
  storm_litany: 'spell_shock',
  lux_benedicta: 'spell_holy',
  rite_of_mending: 'heal',
  consecrate: 'spell_holy',
  sanguine_lance: 'spell_blood',
  hemoplague: 'spell_blood',
  blood_pact: 'spell_blood',
  whispers_of_the_void: 'spell_occult',
  eldritch_gaze: 'spell_occult',
  corpse_explosion: 'gore_squelch',
  bone_thrall: 'skeleton_rattle',
  sanctuary: 'spell_holy',
  sight_beyond: 'buff',
  umbral_step: 'spell_occult',
} satisfies Record<SpellId, SfxId>;
/** Hit identifies contact; damage owns material and impact. Bookkeeping and prose
 * never re-play a hit. Left = player, opposition fans out toward the rear right. */
export function combatCue(e: CombatEvent, actors: readonly StageActor[] = []): Cue[] {
  const who =
      'target' in e ? e.target : 'actor' in e ? e.actor : e.type === 'summon' ? e.combatant.id : undefined,
    actor = actors.find((a) => a.id === who),
    hero = (actor?.side ?? (who === 'hero' ? 'hero' : 'enemy')) === 'hero';
  const pan = who === undefined ? 0 : hero ? -0.55 : 0.15 + 0.13 * (actor?.rank ?? 1),
    pitch = actor?.size === 2 ? 0.82 : 1;
  const at = (id: SfxId, v = 0.74, ratio = 1, delay = 0) => cue(id, v, pan, pitch * ratio, delay);
  switch (e.type) {
    case 'combatStart':
      return e.ambush === 'heroSurprised' ? [at('affliction_sting', 0.61)] : [at('item_equip', 0.52)];
    case 'turnStart':
    case 'turnSkipped':
    case 'tacticMatched':
    case 'itemConsumed':
    case 'partDamaged':
    case 'statusTicked':
    case 'statusExpired':
    case 'buffExpired':
    case 'intent':
    case 'commandQueued':
    case 'log':
    case 'xp':
    case 'gauge': // ATB bookkeeping; the hit already announces a stagger.
    case 'essence':
      return [];
    case 'skillUsed':
      return [at(e.sfx ?? gestures[e.anim])];
    case 'spellCast':
      return [at(e.sfx ?? spells[e.spellId])];
    case 'spellFailed':
    case 'commandRejected':
      return [cue('ui_error')];
    case 'itemUsed':
      return [at(e.sfx ?? 'item_equip')];
    case 'hit':
      return e.crit ? [at('crit_hit', 0.8, 1.09)] : [];
    case 'damage':
      if (e.amount <= 0 || e.source === 'overflow' || e.source === 'cost') return [];
      if (e.damageType === 'stress') return [at('stress_heartbeat', 0.52)];
      return [
        at(
          e.mitigated > e.amount ? 'hit_armor' : e.damageType === 'blunt' ? 'hit_bone' : 'hit_flesh',
          Math.min(0.96, 0.4 + e.amount / 75),
          e.crit ? 0.91 : 1,
          e.crit ? 48 : 14,
        ),
      ];
    case 'miss':
    case 'dodge':
      return [at('swing_light', 0.39, 1.17)];
    case 'block':
      return [at('block_shield')];
    case 'riposte':
      return [at('parry', 0.82)];
    case 'wound':
      return [at(e.wound === 'fracture' ? 'bone_crunch' : hero ? 'hero_pain' : 'monster_growl', 0.63)];
    case 'dismember':
      return [
        at(
          e.kind === 'decapitate' ? 'decapitate' : e.kind === 'gib' ? 'bone_crunch' : 'dismember',
          0.67 + 0.1 * e.intensity,
          1.09 - 0.065 * e.intensity,
        ),
        at('blood_splatter', 0.36 + 0.1 * e.intensity, 0.88, 110),
      ];
    case 'gore':
      return e.kind === 'pool'
        ? []
        : [
            at(
              e.kind === 'gibs' ? 'gore_squelch' : 'blood_splatter',
              0.22 + 0.13 * e.intensity,
              1.13 - 0.09 * e.intensity,
              64,
            ),
          ];
    case 'heal':
      return [at('heal', 0.58)];
    case 'statusApplied':
      return [at(['regen', 'hallowed', 'guard', 'riposte'].includes(e.status) ? 'buff' : 'debuff', 0.45)];
    case 'statusResisted':
      return [at('block_shield', 0.35, 1.18)];
    case 'buffApplied':
      return [at(e.positive ? 'buff' : 'debuff', 0.56)];
    case 'stress':
      return e.delta >= 10 ? [at('stress_heartbeat', 0.56)] : [];
    case 'resolveTest':
      return [at('stress_heartbeat', 0.81)];
    case 'affliction':
      return [at('affliction_sting')];
    case 'virtue':
      return [at('virtue_chime')];
    case 'heartAttack':
      return [at('stress_heartbeat', 1, 0.77), at('hero_pain', 0.7, 0.82, 180)];
    case 'deathsDoor':
      return [at(e.entered ? 'deaths_door' : 'heal')];
    case 'deathblowResisted':
      return [at('stress_heartbeat', 0.83)];
    case 'death':
      return [at(hero ? 'hero_death' : 'monster_growl', 0.87, 0.79)];
    case 'corpseConsumed':
      return [at('gore_squelch')];
    case 'move':
      return [at('footsteps_stone', 0.49, e.to > e.from ? 1.04 : 0.96)];
    case 'summon':
      return [at('monster_growl', 0.68)];
    case 'phaseChange':
      return [at('boss_roar', 1, 0.85), at('death_bell', 0.56, 0.92, 260)];
    case 'fleeAttempt':
      return [at(e.success ? 'footsteps_stone' : 'ui_error')];
    case 'light':
      return e.delta > 0 ? [at('torch_ignite')] : [];
    case 'loot':
      return e.items.length ? [at('item_pickup')] : [];
    case 'combatEnd':
      return e.outcome === 'victory' ? [cue('victory_sting', 0.7)] : [];
    default:
      return e satisfies never;
  }
}
export function runCue(e: RunEvent): Cue[] {
  const one = (id: SfxId, v = 0.7) => [cue(id, v)];
  switch (e.type) {
    case 'runStarted':
      return one('door_creak');
    case 'roomEntered': {
      const cs = one('footsteps_stone', 0.49);
      if (e.roomType === 'treasure' || e.roomType === 'curio' || e.roomType === 'exit')
        cs.push(
          cue(
            e.roomType === 'treasure' ? 'chest_open' : e.roomType === 'curio' ? 'curio_search' : 'door_creak',
            0.63,
            0.12,
            1,
            240,
          ),
        );
      return cs;
    }
    case 'light':
      return e.delta > 0 ? one('torch_ignite') : e.light === 0 ? one('torch_crackle', 0.42) : [];
    case 'hunger':
      return e.starving ? one('hero_pain', 0.54) : e.ate ? one('item_pickup', 0.37) : [];
    case 'stress':
      return e.delta >= 10 ? one('stress_heartbeat') : [];
    case 'resolveTest':
      return one('stress_heartbeat');
    case 'affliction':
      return one('affliction_sting');
    case 'virtue':
      return one('virtue_chime');
    case 'damage':
      return e.amount > 0 ? one('hero_pain') : [];
    case 'heal':
    case 'woundTreated':
      return one('heal');
    case 'wound':
      return one(e.wound === 'fracture' ? 'bone_crunch' : 'hero_pain');
    case 'statusApplied':
      return one('debuff', 0.45);
    case 'statusExpired':
      return [];
    case 'deathsDoor':
      return one(e.entered ? 'deaths_door' : 'heal');
    case 'check':
      return one(e.success ? 'curio_search' : 'ui_error', 0.49);
    case 'ambush':
      return one('trap_spring', 0.58);
    case 'trapSprung':
      return one(e.avoided ? 'swing_light' : 'trap_spring');
    case 'mimicRevealed':
      return [cue('chest_open'), cue('monster_growl', 0.83, 0.28, 0.82, 150)];
    case 'loot':
      return e.items.length ? one('item_pickup') : [];
    case 'itemGained':
      return one(e.baseId === 'gold_coins' ? 'coins' : 'item_pickup');
    case 'itemLost':
      return e.reason === 'death' ? [] : one('item_drop', 0.45);
    case 'gold':
      return e.delta === 0 ? [] : one('coins');
    case 'levelUp':
      return one('level_up');
    case 'trauma':
      return one(e.gained ? 'affliction_sting' : 'virtue_chime', 0.63);
    case 'buff':
      return e.gained ? one('buff') : [];
    case 'reveal':
      return one('curio_search');
    case 'bossDefeated':
      return one('death_bell');
    case 'descended':
      return one('descend');
    case 'extracted':
      return one(e.method === 'return_bell' ? 'virtue_chime' : 'victory_sting');
    case 'died':
      return one('death_bell');
    case 'combatStarted':
    case 'combatEnded':
    case 'xp':
    case 'roomCleared':
    case 'log':
      return [];
    default:
      return e satisfies never;
  }
}
export const uiSounds = {
  click: 'ui_click',
  hover: 'ui_hover',
  open: 'ui_open',
  close: 'ui_close',
  error: 'ui_error',
  pickup: 'item_pickup',
  drop: 'item_drop',
  rotate: 'item_rotate',
  equip: 'item_equip',
  purchase: 'purchase',
  sell: 'sell',
} as const;
export const ui = (kind: keyof typeof uiSounds) => cue(uiSounds[kind], kind === 'hover' ? 0.6 : 0.8);
export interface Location {
  dungeon?: DungeonId;
  boss?: boolean;
  outcome?: CombatOutcome;
}
/** Null means retain the current cue (settings and in-run overlays). */
export function musicFor(screen: ScreenId, where: Location = {}): TrackId | null {
  switch (screen) {
    case 'title':
      return 'title';
    case 'village':
    case 'shop':
    case 'stash':
    case 'dungeon_select':
      return 'village';
    case 'level_map':
    case 'room':
      return where.dungeon === 'crimson_cathedral' ? 'dungeon_cathedral' : 'dungeon_ossuary';
    case 'battle':
      return where.outcome === 'defeat'
        ? 'death'
        : where.outcome === 'victory'
          ? 'victory'
          : where.boss
            ? 'boss'
            : 'battle';
    case 'aftermath':
    case 'extraction':
      return 'victory';
    case 'death':
      return 'death';
    case 'tree':
    case 'character':
    case 'settings':
      return null;
    default:
      return screen satisfies never;
  }
}
export function intensityFor(state: Pick<CombatState, 'combatants'>) {
  const hero = state.combatants.find((a) => a.kind === 'hero'),
    enemies = state.combatants.filter((a) => a.side === 'enemy' && a.alive);
  if (!hero || !enemies.length) return 0;
  if (hero.deathsDoor) return 1;
  return Math.min(
    1,
    0.16 +
      0.13 * Math.min(4, enemies.length) +
      0.52 * (1 - Math.max(0, Math.min(1, hero.hp / Math.max(1, hero.maxHp)))) +
      0.22 * Math.min(2, Math.max(0, ...enemies.map((a) => (a.phase ?? -1) + 1))),
  );
}
export type DirectorEvents = {
  combat: CombatEvent[];
  run: RunEvent[];
  navigate: { screen: ScreenId };
  rejected: { action: string; reason: string };
};
/** App bus callback batches are already resolved by the sim. Read spatial data only; never advance it. */
export function attachAudio(
  bus: Pick<EventBus<DirectorEvents>, 'on'>,
  snapshot: () => Location & { combat?: CombatState; actors?: readonly StageActor[] } = () => ({}),
  out: Pick<typeof audio, 'sfx' | 'playMusic' | 'setIntensity'> = audio,
) {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  function play(c: Cue) {
    const fire = () => out.sfx(c.id, { volume: c.volume, pan: c.pan, pitch: c.pitch });
    if (!c.delayMs) fire();
    else {
      const t = setTimeout(() => {
        timers.delete(t);
        fire();
      }, c.delayMs);
      timers.add(t);
    }
  }
  function clear() {
    for (const t of timers) clearTimeout(t);
    timers.clear();
  }
  const off = [
    bus.on('combat', (es) => {
      const { combat: state, actors } = snapshot();
      if (state) out.setIntensity(intensityFor(state));
      for (const e of es) combatCue(e, actors ?? state?.combatants).forEach(play);
    }),
    bus.on('run', (es) => {
      for (const e of es) runCue(e).forEach(play);
    }),
    bus.on('navigate', ({ screen }) => {
      clear();
      const track = musicFor(screen, snapshot());
      if (track) out.playMusic(track);
    }),
    bus.on('rejected', () => play(ui('error'))),
  ];
  return () => {
    off.forEach((f) => f());
    clear();
  };
}
