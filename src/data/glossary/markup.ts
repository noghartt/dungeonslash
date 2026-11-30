/**
 * Glossary markup (ADR 0034): any player-facing string may name a glossary term inline.
 *
 *   `{t:id}`          the term, shown with the entry's title
 *   `{t:id|label}`    the term, shown as `label`
 *   `\{` `\}` `\|` `\\`  a literal brace, bar or backslash (outside a term and inside a label)
 *
 * Pure and DOM-free: the UI renders the segments (`RichText` in src/ui/base), tests and logs use `stripMarkup`.
 * A term whose id the resolver does not know is plain text (its label, else the id in words) and is reported
 * through `onUnknown`; a `{` that does not open a well-formed term is literal text.
 */

export type MarkupSegment = { kind: 'text'; text: string } | { kind: 'term'; id: string; label: string; known: boolean };

export interface ParseOptions {
  /** The title of a known id, undefined for an unknown one. Without a resolver every id is known and its label is the id. */
  resolve?: (id: string) => string | undefined;
  /** Called once per unknown term occurrence (the UI warns in development). */
  onUnknown?: (id: string, source: string) => void;
}

const ID_RE = /^[a-z][a-z0-9_]*$/;

/** "night_terrors" → "night terrors": how an unknown id reads as plain text. */
export const idWords = (id: string): string => id.replace(/_/g, ' ');

/** Split marked-up text into text and term segments (adjacent text is merged). */
export function parseMarkup(source: string, opts: ParseOptions = {}): MarkupSegment[] {
  const out: MarkupSegment[] = [];
  let text = '';
  const flush = (): void => {
    if (text) out.push({ kind: 'text', text });
    text = '';
  };
  let i = 0;
  const n = source.length;
  while (i < n) {
    const c = source[i] as string;
    if (c === '\\' && i + 1 < n && '{}|\\'.includes(source[i + 1] as string)) {
      text += source[i + 1];
      i += 2;
      continue;
    }
    if (c === '{' && source.startsWith('{t:', i)) {
      const term = readTerm(source, i + 3);
      if (term) {
        const title = opts.resolve ? opts.resolve(term.id) : term.id;
        if (title === undefined) {
          opts.onUnknown?.(term.id, source);
          text += term.label ?? idWords(term.id);
        } else {
          flush();
          out.push({ kind: 'term', id: term.id, label: term.label ?? title, known: true });
        }
        i = term.end;
        continue;
      }
    }
    text += c;
    i++;
  }
  flush();
  return out;
}

/** Reads `id` or `id|label` up to the closing brace; null when malformed (the brace is then literal text). */
function readTerm(s: string, from: number): { id: string; label: string | undefined; end: number } | null {
  let id = '';
  let i = from;
  while (i < s.length && s[i] !== '}' && s[i] !== '|') id += s[i++];
  if (i >= s.length || !ID_RE.test(id)) return null;
  if (s[i] === '}') return { id, label: undefined, end: i + 1 };
  // a label: escapes allowed, a raw `{` is not (a nested term is not markup: the whole thing stays literal)
  let label = '';
  i++;
  while (i < s.length) {
    const c = s[i] as string;
    if (c === '\\' && i + 1 < s.length && '{}|\\'.includes(s[i + 1] as string)) {
      label += s[i + 1];
      i += 2;
      continue;
    }
    if (c === '}') return label.trim() ? { id, label, end: i + 1 } : null;
    if (c === '{' || c === '|' || c === '\n') return null;
    label += c;
    i++;
  }
  return null;
}

/** The text a player reads, without markup (unknown terms read as their label / words). */
export function stripMarkup(source: string, resolve?: (id: string) => string | undefined): string {
  return parseMarkup(source, resolve ? { resolve } : {})
    .map((s) => (s.kind === 'text' ? s.text : s.label))
    .join('');
}

/** Every term id named in a text (in order, with repeats), known or not. */
export function termIds(source: string): string[] {
  return parseMarkup(source)
    .filter((s): s is Extract<MarkupSegment, { kind: 'term' }> => s.kind === 'term')
    .map((s) => s.id);
}

/** `{t:id}` / `{t:id|label}` (the label escaped): build markup in code. */
export function term(id: string, label?: string): string {
  if (label === undefined) return `{t:${id}}`;
  return `{t:${id}|${label.replace(/[\\{}|]/g, (c) => `\\${c}`)}}`;
}

/** Escape plain text so it is never read as markup. */
export function escapeMarkup(text: string): string {
  return text.replace(/[\\{}|]/g, (c) => `\\${c}`);
}
