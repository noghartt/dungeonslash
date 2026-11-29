/**
 * Prints the content tables of docs/systems/combat.md from the registries. Skipped in normal runs:
 *   DOCGEN=1 nix develop -c pnpm vitest run src/sim/combat/docgen.bench.test.ts
 */
import { describe, it } from 'vitest';
import { ENCOUNTERS, ENEMY_DEFS } from '../../data/enemies';
import { BASIC_SKILL_DEFS, IMPROVISED_SKILL_DEFS, RUNE_SKILL_DEFS, STATUS_DEFS, STATUS_DEFAULT_POTENCY, WEAPON_SKILL_DEFS, getSkill } from '../../data/skills';
import { SPELLS_IN_ORDER } from '../../data/spells';
import type { ActionCost, Effect, SkillDef, SpellRequirements, TargetSpec } from '../types';

const target = (t: TargetSpec): string => {
  if (t.side === 'self') return 'self';
  const ranks = t.ranks.length === 4 ? 'any rank' : `rank ${t.ranks.join('–')}`;
  const who = t.side === 'ally' ? 'ally' : 'enemy';
  return t.scope === 'all' ? `all ${who === 'ally' ? 'allies' : 'enemies'}, ${ranks}` : t.scope === 'random' ? `${t.count ?? 1} random hits, ${ranks}` : `one ${who}, ${ranks}`;
};

const pct = (n: number | undefined): string => (n === undefined || n >= 1 ? '' : ` ${Math.round(n * 100)}%`);

function effect(e: Effect): string {
  const to = e.to === 'self' ? ' (self)' : '';
  switch (e.kind) {
    case 'damage': {
      const a = e.amount;
      const parts: string[] = [];
      if (a.max > 0) parts.push(a.min === a.max ? `${a.min}` : `${a.min}–${a.max}`);
      if (a.weapon) parts.push(`${a.weapon}× weapon`);
      for (const [k, v] of Object.entries(a.attr ?? {})) parts.push(`${v}×${k}`);
      const extra: string[] = [];
      if (e.armorPierce) extra.push(`pierce ${Math.round(e.armorPierce * 100)}%`);
      if (e.executeBelowPct) extra.push(`execute <${e.executeBelowPct}%`);
      if (e.severChance) extra.push(`sever +${Math.round(e.severChance * 100)}%`);
      if (e.versus) extra.push(`vs ${Object.entries(e.versus).map(([k, v]) => `${k} ×${v}`).join(', ')}`);
      return `${parts.join(' + ')} ${e.damageType}${extra.length ? ` (${extra.join('; ')})` : ''}${to}`;
    }
    case 'status':
      return `${e.severity ? `${e.severity} ` : ''}${e.status}${e.duration === -1 ? '' : ` ${e.duration}t`}${e.potency ? ` (${e.potency})` : ''}${e.stacks ? ` ×${e.stacks}` : ''}${pct(e.chance)}${to}`;
    case 'heal':
      return `heal ${e.amount.min}–${e.amount.max}${Object.entries(e.amount.attr ?? {}).map(([k, v]) => ` + ${v}×${k}`).join('')}${to}`;
    case 'stress':
      return `stress ${e.amount > 0 ? '+' : ''}${e.amount}${to}`;
    case 'cleanse':
      return `cleanse ${e.statuses === 'negative' ? 'all negative' : e.statuses.join('/')}${to}`;
    case 'wound':
      return `${e.wound}${pct(e.chance)}`;
    case 'summon':
      return `summon ${e.creature}${e.turns ? ` ${e.turns}t` : ''}`;
    case 'buff':
      return `buff "${e.name}"${e.turns === -1 ? ' (fight)' : e.turns ? ` ${e.turns}t` : ''}: ${(e.bonus.modifiers ?? []).map((m) => `${m.target} ${m.value > 0 ? '+' : ''}${m.value}${m.kind === 'flat' ? '' : m.kind === 'increased' ? '% inc' : '% more'}`).join(', ')}${e.bonus.rules ? ` [${e.bonus.rules.join(', ')}]` : ''}${to}`;
    case 'gauge':
      return `gauge ${e.amount}${pct(e.chance)}`;
    case 'move':
      return `push ${e.ranks}${pct(e.chance)}`;
    case 'light':
      return `light ${e.amount > 0 ? '+' : '−'}${Math.abs(e.amount)}${to}`;
    case 'essence':
      return `essence +${e.amount}`;
    case 'consumeCorpse':
      return 'consumes a corpse';
    case 'reveal':
      return `reveal ${e.what}`;
    case 'wearGear': // post-MVP item durability (ADR 0031)
      return `wear gear ${e.amount}${e.what === 'all' ? ' (armour and weapon)' : e.what === 'weapon' ? ' (weapon)' : ''}`;
    default:
      return e.kind;
  }
}

const cost = (c: ActionCost | undefined): string => {
  if (!c) return '–';
  const out: string[] = [];
  if (c.essence) out.push(`${c.essence} essence`);
  if (c.hp) out.push(`${c.hp} HP`);
  if (c.ammo) out.push(`${c.ammo.count} bullet`);
  if (c.cooldown) out.push(`cd ${c.cooldown}`);
  return out.join(', ') || '–';
};

const req = (r: SpellRequirements | undefined): string => {
  if (!r) return '';
  const out: string[] = [];
  for (const [k, v] of Object.entries(r.attributes ?? {})) out.push(`${k} ≥ ${v}`);
  if (r.sight) out.push('sight');
  if (r.freeHand) out.push('free hand');
  if (r.bothArms) out.push('both arms');
  if (r.catalyst) out.push('catalyst');
  if (r.stressMin !== undefined) out.push(`stress ≥ ${r.stressMin}`);
  if (r.stressMax !== undefined) out.push(`stress ≤ ${r.stressMax}`);
  if (r.corpse) out.push('corpse');
  return out.join(', ');
};

const skillRow = (s: SkillDef): string =>
  `| \`${s.id}\` | ${s.weaponTypes?.join('/') ?? (s.bodyAnim ? 'improvised' : s.source)} | ${target(s.target)} | ${s.accuracy ?? '–'}${s.critBonus ? ` (crit +${s.critBonus})` : ''} | ${cost(s.cost)} | ${s.calledShot ? `called ${s.calledShot.parts.join('/')} ×${s.calledShot.weight}; ` : ''}${s.effects.map(effect).join('; ') || 'AGI check'} | ${s.priority ?? 0} |`;

describe.skipIf(!process.env.DOCGEN)('docgen', () => {
  it('prints tables', () => {
    const out: string[] = [];
    out.push('### Statuses\n\n| id | kind | stacking | resist | per turn | while active | default potency |\n|---|---|---|---|---|---|---|');
    for (const d of STATUS_DEFS) {
      const mods = (d.bonus?.modifiers ?? []).map((m) => `${m.target} ${m.value > 0 ? '+' : ''}${m.value}${m.kind === 'flat' ? '' : m.kind === 'increased' ? '% inc' : '% more'}${m.when ? ' (cond.)' : ''}`).join(', ');
      out.push(`| \`${d.id}\` | ${d.positive ? 'buff' : 'debuff'}${d.persistent ? ', persistent' : ''} | ${d.stacking}${d.maxStacks > 1 ? ` ≤ ${d.maxStacks}` : ''} | ${d.resist ?? '–'} | ${d.tickDamage ? `potency × stacks ${d.tickDamage === 'slash' ? 'blood loss' : d.tickDamage}` : d.tickHeal ? 'heals potency' : d.skipsTurn ? 'loses the turn' : '–'}${d.tickStress ? `, +${d.tickStress} stress (hero)` : ''} | ${mods || '–'} | ${STATUS_DEFAULT_POTENCY[d.id]} |`);
    }
    out.push('\n### Hero skills\n\n| id | from | target | acc | cost | effects | priority |\n|---|---|---|---|---|---|---|');
    for (const s of [...WEAPON_SKILL_DEFS, ...RUNE_SKILL_DEFS, ...BASIC_SKILL_DEFS, ...IMPROVISED_SKILL_DEFS]) out.push(skillRow(s));
    out.push('\n### Spells\n\n| id | target | acc | effects | requirements | scroll | tome (+ requirements) |\n|---|---|---|---|---|---|---|');
    for (const s of SPELLS_IN_ORDER) {
      out.push(`| \`${s.id}\` | ${target(s.target)} | ${s.accuracy ?? '–'} | ${s.effects.map(effect).join('; ')} | ${req(s.requirements) || '–'} | ${s.scrollCharges} charges${s.scrollCost?.hp ? `, ${s.scrollCost.hp} HP` : ''} | ${cost(s.tomeCost)}${s.tomeRequirements ? ` (+ ${req(s.tomeRequirements)})` : ''} |`);
    }
    out.push('\n### Creatures\n\n| id | tier | plan | tags | HP | speed | dodge | armour | resists | skills | xp | loot |\n|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const d of ENEMY_DEFS) {
      const res = Object.entries(d.stats).filter(([k]) => k.startsWith('resist')).map(([k, v]) => `${k.slice(6).toLowerCase()} ${v}`).join(', ');
      const armor = [...new Set(d.parts.map((p) => p.armor))].sort((a, b) => a - b).join('–');
      const skills = d.skills.map((u) => `${u.skillId.replace('enemy_', '')}${u.when ? '*' : ''}`).join(', ');
      out.push(`| \`${d.id}\` | ${d.tier} | ${d.bodyPlan}${d.size === 2 ? ' (2 ranks)' : ''} | ${d.tags.join(', ')} | ${d.stats.maxHp} | ${d.stats.speed ?? 100} | ${d.stats.dodge ?? 0} | ${armor} | ${res || '–'} | ${skills} | ${d.xp} | ${d.loot ?? '–'} |`);
    }
    out.push('\n### Boss phases\n\n| boss | parts (hp share, * = vital) | phase | at HP% | heals | bonus | skills |\n|---|---|---|---|---|---|---|');
    for (const d of ENEMY_DEFS.filter((x) => x.phases)) {
      const parts = d.parts.map((p) => `${p.name} ${p.hpShare}${p.vital ? '*' : ''}`).join(', ');
      (d.phases ?? []).forEach((p, i) => {
        const bonus = (p.bonus?.modifiers ?? []).map((m) => `${m.target} ${m.value > 0 ? '+' : ''}${m.value}${m.kind === 'flat' ? '' : '%'}`).join(', ');
        out.push(`| ${i === 0 ? `\`${d.id}\`` : ''} | ${i === 0 ? parts : ''} | \`${p.form}\` — ${p.name ?? ''}${p.minLevel ? ` (from level ${p.minLevel})` : ''} | ${p.atHpPct} | ${p.healPct ?? 0}% | ${bonus || '–'} | ${(p.skills ?? []).map((u) => u.skillId.replace('enemy_', '')).join(', ') || '(same)'} |`);
      });
    }
    out.push('\n### Enemy skills\n\n| id | target | acc | cd | effects |\n|---|---|---|---|---|');
    const seen = new Set<string>();
    for (const d of ENEMY_DEFS) {
      for (const u of [...d.skills, ...(d.phases ?? []).flatMap((p) => p.skills ?? [])]) {
        if (seen.has(u.skillId)) continue;
        seen.add(u.skillId);
        const s = getSkill(u.skillId);
        out.push(`| \`${s.id}\` | ${target(s.target)}${s.userRanks ? ` (from rank ${s.userRanks.join('/')})` : ''} | ${s.accuracy ?? '–'} | ${s.cost?.cooldown ?? '–'} | ${s.calledShot ? `called ${s.calledShot.parts.join('/')} ×${s.calledShot.weight}; ` : ''}${s.effects.map(effect).join('; ')} |`);
      }
    }
    out.push('\n### Encounters\n\n| id | dungeon | kind | depths | weight | creatures (front → back) |\n|---|---|---|---|---|---|');
    for (const e of ENCOUNTERS) out.push(`| \`${e.id}\` | ${e.dungeon} | ${e.kind} | ${e.minDepth}${e.maxDepth === undefined ? '+' : e.maxDepth === e.minDepth ? '' : `–${e.maxDepth}`} | ${e.weight} | ${e.enemies.map((c) => c.id).join(', ')} |`);
    console.log(`\n${out.join('\n')}\n`);
  });
});
