import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { run } from '../../app/store';
import { Skeleton } from './skeleton';

/** PLACEHOLDER (ui-flow, Phase 3): the level DAG, choose the next room (GDD §9.1). */
export function LevelMapScreen(_props: ScreenProps) {
  const r = run.value;
  return (
    <div class="ds-screen">
      <Skeleton
        screen="level_map"
        title={r ? `${r.dungeon} — level ${r.depth}` : 'Level map'}
        note={r ? `Light ${r.light}. ${r.map.nodes.length} rooms.` : 'The map of the level goes here.'}
        actions={[
          { id: 'enter-room', label: 'Enter a room', primary: true, skeletonOnly: true, onClick: () => game.skeletonStep('enterRoom') },
          { id: 'ambush', label: 'Ambush!', skeletonOnly: true, onClick: () => game.skeletonStep('startBattle') },
        ]}
      />
    </div>
  );
}
