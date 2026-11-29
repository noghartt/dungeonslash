/**
 * Character screen tab registry. Any `src/ui/<area>/character-tab.tsx` exporting `characterTab` (one) or
 * `characterTabs` (several) adds tabs; the screen sorts them by `order`.
 */
import type { FunctionComponent } from 'preact';

export interface CharacterTabDef {
  /** Route param and test id: `character-tab-<id>`. */
  id: string;
  label: string;
  /** Sort key: sheet 0, gear 10, body 20, tactics 30. */
  order: number;
  /** Rendered without props inside a 628×316 content box; reads the store signals itself. */
  Component: FunctionComponent;
}

export interface CharacterTabModule {
  characterTab?: CharacterTabDef;
  characterTabs?: CharacterTabDef[];
}

/** Tab ids of older links (`navigate('character', { tab })`, GDD §11 list) → the tab that holds them now. */
export const TAB_ALIASES: Record<string, string> = {
  /** Exact ids win: with ui/equipment's tab present, 'equipment' opens it; the alias is the fallback. */
  equipment: 'gear',
  scrolls: 'gear',
  inventory: 'gear',
  stats: 'sheet',
  traumas: 'body',
  mind: 'body',
};

export function collectTabs(modules: Record<string, CharacterTabModule>): CharacterTabDef[] {
  const out: CharacterTabDef[] = [];
  for (const path of Object.keys(modules).sort()) {
    const m = modules[path];
    if (!m) continue;
    for (const t of [...(m.characterTab ? [m.characterTab] : []), ...(m.characterTabs ?? [])]) {
      if (!out.some((o) => o.id === t.id)) out.push(t);
    }
  }
  return out.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** The tab to show for a route param: exact id, an alias, else the first tab. */
export function resolveTab(tabs: readonly CharacterTabDef[], param: string | undefined): CharacterTabDef | undefined {
  const want = param ? (tabs.some((t) => t.id === param) ? param : TAB_ALIASES[param]) : undefined;
  return tabs.find((t) => t.id === want) ?? tabs[0];
}
