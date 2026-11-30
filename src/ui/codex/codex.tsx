/**
 * The Codex (ADR 0034): every glossary entry by category, searchable. A character-sheet tab and a window from
 * Settings. The selected entry's text is rich text: hovering its terms shows their tooltips as anywhere, and
 * clicking (or confirming) a term opens that entry here, so the keyboard and the pad can walk every link.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { GLOSSARY_CATEGORY_LABELS, glossaryByCategory, glossaryEntry, searchGlossary } from '../../data/glossary';
import { RichText, TermAction, closeTipsFrom } from '../base';
import './codex.css';

export interface CodexProps {
  /** Entry shown first (default: the first of the list). */
  initial?: string;
  /** Prefix of the test ids (`codex` → `codex-search`, `codex-entry-<id>`, `codex-view`). */
  testid?: string;
}

export function Codex({ initial, testid = 'codex' }: CodexProps) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>(initial && glossaryEntry(initial) ? initial : 'stat_layers');
  const listRef = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchGlossary(query), [query]);
  const groups = useMemo(() => (query.trim() ? null : glossaryByCategory()), [query]);
  const entry = glossaryEntry(selected);

  // the selected row stays in view (search, a followed link)
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-entry="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected, query]);

  const pick = (id: string): void => {
    closeTipsFrom(0);
    setSelected(id);
  };
  const row = (id: string, title: string) => (
    <button key={id} type="button" class={`ds-codex__row ${id === selected ? 'ds-codex__row--on' : ''}`} data-entry={id} data-testid={`${testid}-entry-${id}`} onClick={() => pick(id)}>
      {title}
    </button>
  );

  return (
    <div class="ds-codex" data-testid={testid}>
      <div class="ds-codex__side">
        <input
          class="ds-input ds-codex__search"
          type="search"
          placeholder="Search the Codex…"
          value={query}
          data-testid={`${testid}-search`}
          aria-label="Search the Codex"
          onInput={(e) => {
            const q = e.currentTarget.value;
            setQuery(q);
            const first = searchGlossary(q)[0];
            if (q.trim() && first) setSelected(first.id);
          }}
        />
        <div class="ds-codex__list ds-scroll" ref={listRef} tabIndex={0} aria-label="Codex entries" data-testid={`${testid}-list`}>
          {groups
            ? groups.map((g) => (
                <div key={g.category} class="ds-codex__group">
                  <div class="ds-label ds-codex__cat">{GLOSSARY_CATEGORY_LABELS[g.category]}</div>
                  {g.entries.map((e) => row(e.id, e.title))}
                </div>
              ))
            : results.map((e) => row(e.id, e.title))}
          {!groups && results.length === 0 && <div class="ds-dim ds-codex__none" data-testid={`${testid}-none`}>Nothing by that name.</div>}
        </div>
      </div>
      <div class="ds-codex__view ds-scroll" data-testid={`${testid}-view`} data-entry={entry?.id}>
        {entry && (
          <TermAction.Provider value={pick}>
            <div class="ds-heading ds-codex__title" data-testid={`${testid}-title`}>
              {entry.title}
            </div>
            <div class="ds-label">{GLOSSARY_CATEGORY_LABELS[entry.category]}</div>
            <div class="ds-codex__body ds-prose" data-testid={`${testid}-body`}>
              <RichText text={entry.body} />
            </div>
            {entry.see && entry.see.length > 0 && (
              <div class="ds-codex__see">
                <span class="ds-label">See also </span>
                {entry.see.map((id, i) => {
                  const e = glossaryEntry(id);
                  return e ? (
                    <span key={id}>
                      {i > 0 ? ', ' : ''}
                      <button type="button" class="ds-codex__link" data-testid={`${testid}-see-${id}`} onClick={() => pick(id)}>
                        {e.title}
                      </button>
                    </span>
                  ) : null;
                })}
              </div>
            )}
          </TermAction.Provider>
        )}
      </div>
    </div>
  );
}
