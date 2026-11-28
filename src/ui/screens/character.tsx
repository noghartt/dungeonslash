import { navigate } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { hero } from '../../app/store';
import { CHARACTER_TABS } from '../../data/ids';
import type { CharacterTab } from '../../data/ids';
import { Tabs } from '../base';
import { BackButton, Skeleton } from './skeleton';

/** PLACEHOLDER (ui-character, Phase 3): paper doll, body diagram, stats, traumas, scrolls, tactics (GDD §11). */
export function CharacterScreen({ params }: ScreenProps) {
  const tab = (CHARACTER_TABS as readonly string[]).includes(params['tab'] ?? '') ? (params['tab'] as CharacterTab) : 'equipment';
  const h = hero.value;
  return (
    <div class="ds-screen">
      <Skeleton screen="character" title={h ? `${h.name} — level ${h.level} ${h.origin}` : 'Hero'} note={`Tab "${tab}" goes here.`} nav={false}>
        <Tabs testid="character-tab" tabs={CHARACTER_TABS.map((id) => ({ id, label: id }))} active={tab} onChange={(id) => navigate('character', { tab: id })} />
        <BackButton />
      </Skeleton>
    </div>
  );
}
