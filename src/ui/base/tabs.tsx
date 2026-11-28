import type { ComponentChildren } from 'preact';
import { audio } from '../../app/audio-port';

export interface TabDef<T extends string = string> {
  id: T;
  label: ComponentChildren;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  tabs: readonly TabDef<T>[];
  active: T;
  onChange: (id: T) => void;
  /** Each tab gets `data-testid="<testid>-<id>"`. Required. */
  testid: string;
  class?: string;
}

/** A row of tabs; the caller renders the active tab's content. */
export function Tabs<T extends string = string>({ tabs, active, onChange, testid, class: cls }: TabsProps<T>) {
  return (
    <div class={`ds-tabs ${cls ?? ''}`} role="tablist" data-testid={testid}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          class={`ds-tab ${tab.id === active ? 'ds-tab--active' : ''}`}
          aria-selected={tab.id === active}
          disabled={tab.disabled}
          data-testid={`${testid}-${tab.id}`}
          onClick={() => {
            if (tab.id === active) return;
            audio.sfx('ui_click');
            onChange(tab.id);
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
