import type { CombatEvent, CombatantId, Combatant } from '../../sim/types';
import type { CreaturePartId, StatusId } from '../../data/ids';
import type { RampName } from '../pixel/palette';
import type { Fluid, PartImage } from './decals';
import { isSignatureSkill, isSpellSignature, type SignatureId, type SignatureOrigin } from './sequence-types';
import { statusColor, type Element, type Delivery } from './spells';
import type { FxSystem, Impact } from './system';
export interface CreatureLook {
  id?: string;
  defId?: string;
  tags?: readonly string[];
}
/** Accepts EnemyDef, Combatant, a creature ID, or just the tags; no dependency on content registries. */
export function fluidFor(input: CreatureLook | readonly string[] | string): Fluid {
  const def: CreatureLook =
    typeof input === 'string' ? { id: input } : Array.isArray(input) ? { tags: input } : (input as CreatureLook);
  const id = def.defId ?? def.id,
    t = def.tags ?? [];
  if (t.includes('eldritch') || id === 'mimic') return 'void';
  if (
    t.includes('undead') ||
    [
      'skeleton_soldier',
      'skeleton_archer',
      'summoned_bone_thrall',
      'ghoul',
      'grave_knight',
      'bone_warden',
      'vampire_thrall',
    ].includes(id ?? '')
  )
    return 'undead';
  if (t.includes('blight') || id === 'rat_mother') return 'bile';
  return 'fresh';
}
export interface EventLook {
  /** Supply the room's combatants so opaque instance ids resolve to their creature/tag identity. */
  combatants?: readonly (Pick<Combatant, 'id' | 'defId' | 'tags'> & Partial<Pick<Combatant, 'tier'>>)[];
  /** Set when playing damage for a skill whose signature already paints the weapon. */
  signatureActive?: boolean;
  /** Optional original action batch. Suppresses on-hit spray on misses and a duplicate
   * plain arc behind a named skill without coupling the renderer to CombatState. */
  batch?: readonly CombatEvent[];
  fluid?(id: CombatantId): Fluid;
  /** Art-only anatomy override: sim's `undead` tag includes both fleshy ghouls and skeletons. */
  skeletal?(id: CombatantId): boolean;
  isSummon?(id: CombatantId): boolean;
  isHero?(id: CombatantId): boolean;
}
type Command =
  | { op: 'signature'; id: SignatureId; targets: readonly CombatantId[]; fluid: Fluid; contact?: boolean }
  | { op: 'text'; text: string; color: RampName; crit: boolean }
  | { op: 'cast'; element: Element; mode: Delivery }
  | { op: 'tick'; kind: 'bleed' | 'fire' | 'blight'; fluid: Fluid }
  | { op: 'shatter' }
  | { op: 'hit'; kind: Impact; heavy: boolean }
  | {
      op: 'gore';
      kind: 'pool' | 'spray' | 'mist' | 'gibs' | 'sever' | 'decapitate' | 'gib';
      intensity: number;
      fluid: Fluid;
    }
  | { op: 'door'; on: boolean }
  | { op: 'status'; id: StatusId; on: boolean }
  | { op: 'summon'; dying: boolean }
  | { op: 'explode'; fluid: Fluid }
  | { op: 'ghost' | 'hurt' };
export type Descriptor = Command & { target: CombatantId; actor?: CombatantId; part?: CreaturePartId };
/** Pure, stage-independent translation; HP accounting and log/turn events deliberately have no visual cue. */
export function fxForCombatEvent(e: CombatEvent, ctx: EventLook = {}): Descriptor[] {
  const target = 'target' in e ? e.target : 'actor' in e ? e.actor : undefined;
  const a = 'actor' in e ? e.actor : undefined;
  const at = (d: Command, id = target): Descriptor => ({
    ...d,
    target: id!,
    actor: a,
    part: 'part' in e ? e.part : undefined,
  });
  const text = (t: string, color: RampName = 'bone', crit = false) => at({ op: 'text', text: t, color, crit });
  const creature = (id: string) => ctx.combatants?.find((c) => c.id === id);
  const fluid = (id = target!) => ctx.fluid?.(id) ?? fluidFor(creature(id) ?? id);
  switch (e.type) {
    case 'damage': {
      const dt = e.damageType;
      const out: Descriptor[] = [text(`${e.crit ? 'CRIT ' : ''}${e.amount}`, e.crit ? 'gold' : 'bone', e.crit)];
      if (e.source === 'cost' || e.source === 'overflow') return out;
      if (e.source === 'status') {
        const kind = dt === 'fire' ? 'fire' : dt === 'blight' ? 'blight' : dt === 'slash' ? 'bleed' : undefined;
        return kind
          ? [
              text(String(e.amount), kind === 'bleed' ? 'blood' : kind === 'fire' ? 'gold' : 'sick'),
              at({ op: 'tick', kind, fluid: fluid() }),
            ]
          : out;
      }
      if (
        (e.source === 'skill' &&
          !(
            ctx.signatureActive ??
            ctx.batch?.some(
              (v) =>
                v.type === 'skillUsed' &&
                v.actor === e.actor &&
                v.targets.includes(e.target) &&
                isSignatureSkill(v.skillId),
            )
          )) ||
        e.source === 'item' ||
        e.source === 'trigger'
      ) {
        if (dt === 'slash' || dt === 'pierce' || dt === 'blunt') out.push(at({ op: 'hit', kind: dt, heavy: e.crit }));
        else out.push(at({ op: 'cast', element: dt, mode: 'area' }));
      }
      if (ctx.isHero?.(e.target)) out.push(at({ op: 'hurt' }));
      return out;
    }
    case 'skillUsed':
      if (isSignatureSkill(e.skillId)) {
        const id = e.targets[0] ?? e.actor;
        const contact = ctx.batch?.some(
          (v) => (v.type === 'hit' || v.type === 'damage') && v.actor === e.actor && v.target === id,
        );
        return [
          at(
            {
              op: 'signature',
              id: e.skillId,
              targets: e.targets,
              fluid: fluid(id),
              ...(contact === undefined ? {} : { contact }),
            },
            id,
          ),
        ];
      }
      return e.anim === 'shoot' ? [at({ op: 'hit', kind: 'muzzle', heavy: false }, e.actor)] : [];
    case 'spellCast': {
      const consumed =
        e.spellId === 'corpse_explosion'
          ? ctx.batch?.find((v) => v.type === 'corpseConsumed' && v.by === e.actor)
          : undefined;
      const id = consumed?.type === 'corpseConsumed' ? consumed.target : (e.targets[0] ?? e.actor);
      return [at({ op: 'signature', id: e.spellId, targets: e.targets, fluid: fluid(id) }, id)];
    }
    case 'spellFailed':
      return [text('FIZZLE', 'violet')];
    case 'miss':
      return [at({ op: 'hit', kind: 'miss', heavy: false }), text('MISS', 'stone')];
    case 'dodge':
      return [at({ op: 'ghost' }), text('DODGE', 'steel')];
    case 'block':
    case 'riposte':
      return [
        at({ op: 'hit', kind: e.type === 'block' ? 'block' : 'parry', heavy: e.type === 'riposte' }),
        text(e.type === 'block' ? 'BLOCK' : 'PARRY', 'steel'),
      ];
    case 'dismember':
    case 'gore': {
      const id = creature(e.target)?.defId ?? e.target;
      return [
        at({ op: 'gore', kind: e.kind, intensity: e.intensity, fluid: fluid() }),
        ...(e.kind === 'spray' &&
        (ctx.skeletal?.(e.target) ??
          ['skeleton_soldier', 'skeleton_archer', 'bone_warden', 'summoned_bone_thrall'].includes(id))
          ? [at({ op: 'shatter' })]
          : []),
      ];
    }
    case 'wound':
      return [text(e.wound, 'blood')];
    case 'heal':
      return [text(`+${e.amount}`, 'sick')];
    case 'stress':
      return [text(`${e.delta > 0 ? '+' : ''}${e.delta} STRESS`, 'violet')];
    case 'deathsDoor':
      return [
        ...(ctx.isHero && !ctx.isHero(e.target) ? [] : [at({ op: 'door', on: e.entered })]),
        text(e.entered ? "DEATH'S DOOR" : 'RECOVERY', e.entered ? 'blood' : 'sick', e.entered),
      ];
    case 'deathblowResisted':
      return [text('RESIST DEATH', 'bone', true)];
    case 'death':
      if (creature(e.target)?.tier === 'boss')
        return [at({ op: 'signature', id: 'boss_death', targets: [e.target], fluid: fluid() })];
      return ctx.isSummon?.(e.target)
        ? [at({ op: 'summon', dying: true })]
        : [at({ op: 'gore', kind: 'pool', intensity: 1, fluid: fluid() })];
    case 'summon':
      return [at({ op: 'summon', dying: false }, e.combatant.id)];
    case 'corpseConsumed':
      return []; // Eating a corpse does not detonate it.
    case 'statusApplied':
      return [at({ op: 'status', id: e.status, on: true }), text(e.status, statusColor[e.status])];
    case 'statusExpired':
      return [at({ op: 'status', id: e.status, on: false })];
    case 'statusResisted':
      return [text('RESIST', 'steel')];
    case 'buffApplied':
      return [text(e.name, e.positive ? 'sick' : 'violet')];
    case 'affliction':
      return [text(e.affliction, 'violet')];
    case 'virtue':
      return [text(e.virtue, 'gold')];
    case 'heartAttack':
      return [text('HEART ATTACK', 'blood', true)];
    case 'phaseChange':
      return [
        at({
          op: 'signature',
          id: (creature(e.target)?.defId ?? e.target) === 'vicar_sanguis' ? 'vicar_transform' : 'phase_change',
          targets: [e.target],
          fluid: fluid(),
        }),
        text(e.form, 'violet', true),
      ];
    case 'turnSkipped':
      return [text(e.reason, 'stone')];
    case 'hit':
    case 'combatStart':
    case 'turnStart':
    case 'tacticMatched':
    case 'itemUsed':
    case 'itemConsumed':
    case 'partDamaged':
    case 'essence':
    case 'statusTicked':
    case 'buffExpired':
    case 'resolveTest':
    case 'move':
    case 'gauge':
    case 'intent':
    case 'fleeAttempt':
    case 'commandQueued':
    case 'commandRejected':
    case 'light':
    case 'xp':
    case 'loot':
    case 'itemWorn': // post-MVP item durability: the log line and the sound carry it
    case 'combatEnd':
    case 'log':
      return [];
    default:
      return e satisfies never;
  }
}
/** Resolve a descriptor's target joint and source hand to stage pixels, then play. detach is requested
 * only for a dismemberment; the scene still updates the actor's severed set with gore disabled. */
export interface AtJoint extends SignatureOrigin {
  x: number;
  y: number;
  sx: number;
  sy: number;
  feet: number;
  height: number;
  dir: 1 | -1;
  detach?: () => PartImage | undefined;
  afterimage?: PartImage;
}
export function playFx(f: FxSystem, d: Descriptor, p: AtJoint) {
  const { x, y, sx, sy, feet, height, dir } = p;
  const a = dir > 0 ? -0.48 : Math.PI + 0.48;
  switch (d.op) {
    case 'signature':
      return isSpellSignature(d.id)
        ? f.spellFx(d.id, { ...p, fluid: d.fluid })
        : f.signature(d.id, { ...p, fluid: d.fluid, contact: p.contact ?? d.contact });
    case 'cast':
      return f.cast(d.element, d.mode, sx, sy, x, y, feet);
    case 'shatter':
      return f.boneShatter(x, y, a);
    case 'tick':
      return f.tick(d.kind, x, y, d.fluid);
    case 'text':
      return f.caption(d.text, x, feet - height - 15, d.color, d.crit);
    case 'hit':
      return f.impact(d.kind, x, y, dir, d.heavy);
    case 'status':
      return f.status(`${d.target}:${d.id}`, d.on ? d.id : null, x, feet, height);
    case 'door':
      f.deathsDoor = d.on;
      return;
    case 'hurt':
      return f.hurtFlash();
    case 'summon':
      return f.summon(x, y, d.dying);
    case 'explode':
      return f.corpseExplosion(x, y, d.fluid);
    case 'ghost':
      if (p.afterimage)
        f.afterimage(p.afterimage.buf, x - p.afterimage.pivot[0] - dir * 8, y - p.afterimage.pivot[1]);
      return;
    case 'gore':
      if (d.kind === 'mist') return f.mist(x, y, a, d.fluid, d.intensity);
      if (d.kind === 'pool') return f.mark('pool', x, feet, d.fluid);
      if (['sever', 'decapitate', 'gib'].includes(d.kind)) {
        const part = p.detach?.();
        if (part) f.gib(part, x, y, dir, d.fluid);
        f.impact('slash', x, y, dir, true);
      }
      if (d.kind === 'decapitate') return f.fountain(x, y, d.fluid);
      if (d.kind === 'gib' || d.kind === 'gibs') f.boneShatter(x, y, a);
      f.spray(x, y, a, d.fluid, d.intensity);
      return;
  }
}
