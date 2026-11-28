/**
 * Character screen (GDD §11): a frame with tabs. Tabs are collected from every `src/ui/<area>/character-tab.tsx`
 * (sheet, body & mind and tactics from src/ui/character; gear from src/ui/inventory) and sorted by `order`.
 */
import { back, navigate } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { hero } from '../../app/store';
import { getOrigin } from '../../data/origins';
import { Button, Panel, Tabs } from '../base';
import { collectTabs, resolveTab } from '../character/tabs';
import type { CharacterTabModule } from '../character/tabs';
import '../character/character.css';

const TABS = collectTabs(import.meta.glob<CharacterTabModule>('../*/character-tab.tsx', { eager: true }));

export function CharacterScreen({ params }: ScreenProps) {
  const h = hero.value;
  const active = resolveTab(TABS, params['tab']);
  const Content = active?.Component;
  return (
    <div class="ds-screen ds-char" data-testid="character-screen">
      <header class="ds-char-bar">
        <span class="ds-heading ds-char-bar__name" data-testid="character-name">
          {h ? h.name : 'No hero'}
        </span>
        {h && (
          <span class="ds-label ds-char-bar__sub">
            Level {h.level} {getOrigin(h.origin).name}
          </span>
        )}
        <span class="ds-grow" />
        {h && h.skillPoints > 0 && <span class="ds-char-bar__points">{h.skillPoints} unspent</span>}
        <Button testid="character-open-tree" size="small" onClick={() => navigate('tree')}>
          Tree
        </Button>
        <Button testid="character-back" size="small" sound="close" onClick={() => back()}>
          Back
        </Button>
      </header>
      <Tabs
        testid="character-tab"
        class="ds-char-tabs"
        tabs={TABS.map((t) => ({ id: t.id, label: t.label }))}
        active={active?.id ?? ''}
        onChange={(id) => navigate('character', { ...params, tab: id })}
      />
      <Panel variant="plain" class="ds-char-body" testid={`character-content-${active?.id ?? 'none'}`}>
        {Content ? <Content /> : <div class="ds-char-empty">Nothing to show.</div>}
      </Panel>
    </div>
  );
}
