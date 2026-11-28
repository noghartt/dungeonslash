import { navigate } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { hero } from '../../app/store';
import { BODY_PARTS, CHARACTER_TABS, STRESS_MAX, STRESS_RESOLVE_THRESHOLD } from '../../data/ids';
import type { CharacterTab } from '../../data/ids';
import { partHpSplit, BLANK_HERO_HP } from '../../sim/defaults';
import { Bar, Tabs, Tooltip } from '../base';
import { BackButton, Skeleton } from './skeleton';

/** PLACEHOLDER (ui-character, Phase 3): paper doll, body diagram, stats, traumas, scrolls, tactics (GDD §11). */
export function CharacterScreen({ params }: ScreenProps) {
  const tab = (CHARACTER_TABS as readonly string[]).includes(params['tab'] ?? '') ? (params['tab'] as CharacterTab) : 'equipment';
  const h = hero.value;
  // real maxima come from computeStats + partMaxHp once sim/stats and sim/body exist
  const max = partHpSplit(BLANK_HERO_HP);
  return (
    <div class="ds-screen">
      <Skeleton screen="character" title={h ? `${h.name} — level ${h.level} ${h.origin}` : 'Hero'} note={`Tab "${tab}" goes here.`} nav={false}>
        <Tabs testid="character-tab" tabs={CHARACTER_TABS.map((id) => ({ id, label: id }))} active={tab} onChange={(id) => navigate('character', { tab: id })} />
        {h && tab === 'body' && (
          <div class="ds-col" style={{ marginBottom: '4px' }} data-testid="character-body">
            {BODY_PARTS.map((part) => (
              <div key={part} class="ds-field">
                <span class="ds-label">{part}</span>
                <Bar testid={`character-part-${part}`} kind="hp" value={h.body.parts[part].hp} max={max[part]} label width={120} />
              </div>
            ))}
            <div class="ds-field">
              <span class="ds-label">Stress</span>
              <Tooltip title="Stress" content={`Resolve is tested at ${STRESS_RESOLVE_THRESHOLD}.\nAt ${STRESS_MAX} the heart gives out.`}>
                <Bar testid="character-stress" kind="stress" value={h.mind.stress} max={STRESS_MAX} marker={STRESS_RESOLVE_THRESHOLD} label width={120} />
              </Tooltip>
            </div>
          </div>
        )}
        <BackButton />
      </Skeleton>
    </div>
  );
}
