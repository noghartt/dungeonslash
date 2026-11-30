/** Glossary entry shapes (ADR 0034). */

export const GLOSSARY_CATEGORIES = ['attributes', 'stats', 'resistances', 'rules', 'combat', 'statuses', 'body', 'wounds', 'mind', 'afflictions', 'virtues', 'traumas', 'expedition', 'items', 'magic', 'village'] as const;
export type GlossaryCategory = (typeof GLOSSARY_CATEGORIES)[number];

export const GLOSSARY_CATEGORY_LABELS: Record<GlossaryCategory, string> = {
  attributes: 'Attributes',
  stats: 'Stats',
  resistances: 'Resistances',
  rules: 'How stats work',
  combat: 'Combat',
  statuses: 'Statuses',
  body: 'The body',
  wounds: 'Wounds',
  mind: 'The mind',
  afflictions: 'Afflictions',
  virtues: 'Virtues',
  traumas: 'Traumas',
  expedition: 'The expedition',
  items: 'Items',
  magic: 'Scrolls and tomes',
  village: 'Gravenhold',
};

export interface GlossaryEntry {
  /** snake_case: `attr_str`, `stat_dodge`, `status_bleed`, `wound_eye_lost`, `light`, … */
  id: string;
  /** What a term shows by default and the tooltip's heading. */
  title: string;
  /** Short text in glossary markup (`{t:id}`, `{t:id|label}`): terms inside it open nested tooltips. */
  body: string;
  category: GlossaryCategory;
  /** Related entries (the Codex lists them; the tooltip does not). */
  see?: readonly string[];
  /** Extra words the Codex search matches (the stat key, the attribute's three letters). */
  aliases?: readonly string[];
}
