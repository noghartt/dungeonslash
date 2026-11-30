/**
 * Tour and hint text with glossary markup (ADR 0035): `{t:id}` and `{t:id|label}` mark a glossary term.
 *
 * ONE place renders it. Until the glossary's `RichText` (named export of src/ui/base, props `{ text: string }`)
 * lands, the fallback below strips the markup to its words; at merge the body of `TourText` becomes
 * `return <RichText text={text} />;` (one line) and every tour card and hint gets hoverable terms.
 */

import { RichText } from '../base';

const TERM = /\{t:([a-zA-Z0-9_]+)(?:\|([^}]*))?\}/g;

const ATTRIBUTES: Record<string, string> = {
  str: 'Strength',
  agi: 'Agility',
  vit: 'Vitality',
  int: 'Intellect',
  wil: 'Willpower',
  per: 'Perception',
  lck: 'Luck',
};

/** `attr_str` → "Strength", `stat_critChance` → "crit chance", `deaths_door` → "deaths door". */
export function humaniseTermId(id: string): string {
  if (id.startsWith('attr_')) return ATTRIBUTES[id.slice(5).toLowerCase()] ?? id.slice(5).toUpperCase();
  const bare = id.replace(/^(stat|status)_/, '');
  return bare
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase();
}

/** The plain words of a marked-up text: `{t:id|label}` → label, `{t:id}` → the humanised id. */
export function stripTerms(text: string): string {
  return text.replace(TERM, (_m, id: string, label: string | undefined) => (label !== undefined && label !== '' ? label : humaniseTermId(id)));
}

/** The glossary ids a text marks (tests: every id the tours use is one the glossary knows). */
export function termIds(text: string): string[] {
  return [...text.matchAll(TERM)].map((m) => m[1]!);
}

/** Render a tour / hint text. THE swap point: `return <RichText text={text} />;` when the glossary lands. */
export function renderTourText(text: string) {
  return <RichText text={text} />;
}

export function TourText({ text }: { text: string }) {
  return renderTourText(text);
}
