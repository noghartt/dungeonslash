import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { run } from '../../app/store';
import { Skeleton } from './skeleton';

/** PLACEHOLDER (ui-flow, Phase 3): the room diorama with event / loot panels (GDD §9.3, §11). */
export function RoomScreen(_props: ScreenProps) {
  const room = run.value?.room;
  return (
    <div class="ds-screen">
      <Skeleton
        screen="room"
        title={room ? `Room: ${room.type}` : 'Room'}
        note={room?.prompt?.text ?? 'The room, its prompt and its loot go here.'}
        actions={[
          { id: 'leave', label: 'Leave the room', primary: true, onClick: () => void game.leaveRoom() },
          { id: 'fight', label: 'Fight', skeletonOnly: true, onClick: () => game.skeletonStep('startBattle') },
          { id: 'boss', label: 'Boss falls', skeletonOnly: true, onClick: () => game.skeletonStep('bossDefeated') },
          { id: 'extract', label: 'Climb out', skeletonOnly: true, onClick: () => game.skeletonStep('extract') },
        ]}
      />
    </div>
  );
}
