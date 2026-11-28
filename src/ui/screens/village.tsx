import { game, navigate } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { hero, village } from '../../app/store';
import { BUILDINGS } from '../../data/ids';
import type { BuildingId } from '../../data/ids';
import { Button } from '../base';
import { Skeleton } from './skeleton';

const NAMES: Record<BuildingId, string> = {
  vault: 'The Vault',
  market: 'The Pale Market',
  smithy: 'Iron & Ichor',
  apothecary: 'Apothecary',
  scriptorium: 'Scriptorium',
  chapel: 'Chapel of Ash',
  surgeon: "Surgeon's Hall",
  gate: "Gravedigger's Gate",
};

function open(building: BuildingId): void {
  if (building === 'vault') navigate('stash');
  else if (building === 'gate') game.openGate();
  else navigate('shop', { building });
}

/** PLACEHOLDER (ui-flow, Phase 3): the Gravenhold hub with clickable buildings (GDD §10). */
export function VillageScreen(_props: ScreenProps) {
  const h = hero.value;
  return (
    <div class="ds-screen">
      <Skeleton
        screen="village"
        title="Gravenhold"
        note={`${h?.name ?? 'Nobody'} stands beneath the blood moon. Gold: ${village.value.gold}.`}
        actions={[{ id: 'quit', label: 'To title', onClick: () => game.quitToTitle() }]}
      >
        <div class="ds-row ds-wrap" style={{ marginBottom: '4px' }}>
          {BUILDINGS.map((b) => (
            <Button key={b} testid={`village-building-${b}`} variant={b === 'gate' ? 'primary' : 'default'} onClick={() => open(b)}>
              {NAMES[b]}
            </Button>
          ))}
        </div>
      </Skeleton>
    </div>
  );
}
