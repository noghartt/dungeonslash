/**
 * The glossary (ADR 0034): one entry per concept a player meets in the game's text — attributes, stats, statuses,
 * wounds, the mind, the expedition, items, the village — for the hoverable terms (`{t:id}` markup, rendered by
 * `RichText` / `Term` in src/ui/base) and the Codex. Pure data, DOM-free.
 *
 * Ids are snake_case: `attr_str`…`attr_lck`, `stat_<snake key>` (`stat_dodge`, `stat_resist_bleed`,
 * `stat_max_hp`), `status_<id>`, `wound_<snake id>` (`wound_eye_lost`), `trauma_<id>`, `affliction_<id>`,
 * `virtue_<id>`, `light_<band>`, `rarity_<rarity>`, `hireling_<class>`, and the concepts of `concepts.ts`
 * (`light`, `hunger`, `stress`, `deaths_door`, `atb`, `ranks`, `tactics`, `belt`, `scroll_slots`, `rarity`,
 * `durability`, `extraction`, `death_debt`, `permadeath`, `company`, `flea_market`, `tree`, `keystone`,
 * `body_parts`, `xp`, …). Use the `*TermId` helpers rather than building ids by hand.
 */
import { AFFLICTIONS, ATTRIBUTES, STATUSES, STAT_KEYS, TRAUMAS, WOUNDS } from '../ids';
import { AFFLICTION_DEFS, TRAUMA_DEFS, WOUND_DEFS } from '../body';
import { ATTRIBUTE_LABELS, STAT_LABELS as TREE_STAT_LABELS } from '../tree/format';
import { STAT_LABELS as ITEM_STAT_LABELS } from '../../sim/items/format';
import { CONCEPT_ENTRIES } from './concepts';
import { afflictionTermId, attrTermId, generatedEntries, statTermId, statusTermId, traumaTermId, woundTermId } from './generated';
import { escapeMarkup, parseMarkup, stripMarkup, term as termMarkup } from './markup';
import type { MarkupSegment } from './markup';
import { GLOSSARY_CATEGORIES } from './types';
import type { GlossaryCategory, GlossaryEntry } from './types';

export * from './markup';
export * from './types';
export {
  afflictionTermId,
  attrTermId,
  hirelingTermId,
  lightTermId,
  modifierMarkup,
  rarityTermId,
  snake,
  statTermId,
  statusTermId,
  targetTermId,
  traumaTermId,
  virtueTermId,
  woundTermId,
} from './generated';

function build(): ReadonlyMap<string, GlossaryEntry> {
  const map = new Map<string, GlossaryEntry>();
  for (const e of [...generatedEntries(), ...CONCEPT_ENTRIES]) {
    if (map.has(e.id)) throw new Error(`glossary: duplicate entry ${e.id}`);
    map.set(e.id, e);
  }
  return map;
}

const BY_ID = build();

/** Every entry, generated ones first (attributes, stats, statuses, …), then the concepts. */
export const GLOSSARY: readonly GlossaryEntry[] = [...BY_ID.values()];

export function glossaryEntry(id: string): GlossaryEntry | undefined {
  return BY_ID.get(id);
}

export const hasGlossaryEntry = (id: string): boolean => BY_ID.has(id);

/** Title of an entry, undefined for an unknown id: the resolver of `parseMarkup`. */
export const glossaryTitle = (id: string): string | undefined => BY_ID.get(id)?.title;

/** The lines of an entry's body (markup kept), or [] for an unknown id. */
export function glossaryLines(id: string): string[] {
  return glossaryEntry(id)?.body.split('\n') ?? [];
}

/** Parse marked-up text against the glossary. */
export function parseGlossaryText(text: string, onUnknown?: (id: string, source: string) => void): MarkupSegment[] {
  return parseMarkup(text, onUnknown ? { resolve: glossaryTitle, onUnknown } : { resolve: glossaryTitle });
}

/** Marked-up text as plain words (logs, aria labels, search). */
export const plainText = (text: string): string => stripMarkup(text, glossaryTitle);

/** Entries by category, in category order, each sorted by title. */
export function glossaryByCategory(entries: readonly GlossaryEntry[] = GLOSSARY): { category: GlossaryCategory; entries: GlossaryEntry[] }[] {
  return GLOSSARY_CATEGORIES.map((category) => ({
    category,
    entries: entries.filter((e) => e.category === category).sort((a, b) => a.title.localeCompare(b.title)),
  })).filter((g) => g.entries.length > 0);
}

/**
 * Codex search: every word of the query must appear in the title, the aliases or the plain body (case-insensitive).
 * Title matches first.
 */
export function searchGlossary(query: string, entries: readonly GlossaryEntry[] = GLOSSARY): GlossaryEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...entries];
  const scored: { e: GlossaryEntry; score: number }[] = [];
  for (const e of entries) {
    const title = e.title.toLowerCase();
    const alias = (e.aliases ?? []).join(' ').toLowerCase();
    const body = plainText(e.body).toLowerCase();
    let score = 0;
    let all = true;
    for (const w of words) {
      if (title.includes(w)) score += title.startsWith(w) ? 4 : 3;
      else if (alias.includes(w)) score += 2;
      else if (body.includes(w)) score += 1;
      else {
        all = false;
        break;
      }
    }
    if (all) scored.push({ e, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.e.title.localeCompare(b.e.title)).map((s) => s.e);
}

// --- linking plain text (formatter output) ---------------------------------------------------------------------


/** Words too common to mean their stat in free text ("5–9 slash damage" is not the Damage stat). */
const TOO_COMMON = new Set(['damage', 'light']);

function phraseTable(): Map<string, string> {
  const out = new Map<string, string>();
  const add = (phrase: string, id: string): void => {
    const p = phrase.toLowerCase();
    if (!TOO_COMMON.has(p) && !out.has(p)) out.set(p, id);
  };
  for (const k of STAT_KEYS) {
    add(TREE_STAT_LABELS[k], statTermId(k));
    add(ITEM_STAT_LABELS[k].label, statTermId(k));
  }
  for (const a of ATTRIBUTES) add(ATTRIBUTE_LABELS[a], attrTermId(a));
  add("Death's Door", 'deaths_door');
  add('Death’s Door', 'deaths_door');
  add('stress', 'stress');
  // the names of wounds, traumas and afflictions (virtues are plain adjectives: "powerful" is not always the virtue)
  for (const w of WOUNDS) add(WOUND_DEFS[w].name, woundTermId(w));
  for (const t of TRAUMAS) add(TRAUMA_DEFS[t].name, traumaTermId(t));
  for (const a of AFFLICTIONS) if (a !== 'frenzied') add(AFFLICTION_DEFS[a].name, afflictionTermId(a));
  add('scroll slot', 'scroll_slots');
  return out;
}

const PHRASES = phraseTable();
const reEscape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PHRASE_RE = new RegExp(`\\b(${[...PHRASES.keys()].sort((a, b) => b.length - a.length).map(reEscape).join('|')})\\b`, 'gi');
const STATUS_RE = new RegExp(`\\b(inflicts?|gains?|applies|cures?|removes?)(\\s+(?:heavy\\s+|light\\s+)?)(${STATUSES.join('|')})\\b`, 'gi');

/**
 * Plain text (a sim formatter's line: "+5% dodge", "12% increased Maximum HP", "inflict bleed (2 turns)") as glossary
 * markup: stat and attribute names, Death's Door, stress and inflicted statuses become terms. The text itself is
 * escaped, so nothing in it is ever read as markup. Used at the UI layer; the formatters stay plain (logs, tests).
 */
export function linkTerms(plain: string): string {
  const escaped = escapeMarkup(plain);
  // statuses first, marked with a private sentinel so the phrase pass does not touch them
  const marks: string[] = [];
  const withStatuses = escaped.replace(STATUS_RE, (_m, verb: string, gap: string, status: string) => {
    marks.push(termMarkup(statusTermId(status.toLowerCase() as (typeof STATUSES)[number]), status));
    return `${verb}${gap}\u0000${marks.length - 1}\u0000`;
  });
  const linked = withStatuses.replace(PHRASE_RE, (m: string) => {
    const id = PHRASES.get(m.toLowerCase());
    return id ? termMarkup(id, m) : m;
  });
  return linked.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => marks[Number(i)] ?? '');
}
