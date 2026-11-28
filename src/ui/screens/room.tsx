/**
 * Room (GDD §9.3, §11): the 2.5D diorama (canvas scene `src/render/scenes/room`) with the exploration HUD and the
 * panels of the room's phase — the prompt and its choices, the loot pile next to the hero's pack (take, take
 * all, leave behind), the peddler's counter, the outcome — plus the room's event feed. Fights are the battle
 * screen's (`room.phase === 'combat'`); every decision goes through `game.resolveRoom` / `game.leaveRoom`.
 *
 * Test ids: `screen-room`, `room-prompt`, `room-choice-<id>`, `room-leave` (data-enabled), `room-pack`,
 * `room-loot` (+ ui-inventory's `loot-panel`, `loot-take-all` = take all, `loot-cell-x-y`),
 * `room-shop` (+ `shop-*`), `room-inventory` (+ `inventory-panel`), `room-feed`, `room-outcome`, `room-phase`
 * (data-phase, data-type).
 */
import { useEffect, useState } from 'preact/hooks';
import { registerScene } from '../../app/scenes';
import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { state } from '../../app/store';
import { RoomScene } from '../../render/scenes/room/scene';
import { roomPrompt } from '../../sim/dungeon';
import { leaveRoom } from '../../sim/run';
import type { GameState, RoomState } from '../../sim/types';
import { Button, hideTooltip } from '../base';
import { InventoryPanel, LootPanel } from '../inventory';
import { ShopPanel } from '../inventory/shop';
import { ReturnBell } from '../run/bell';
import { attachFeed, linesFor } from '../run/feed-store';
import { RunHud } from '../run/hud';
import { ROOM_TYPES } from '../run/labels';
import { FeedView, OutcomePanel, PromptPanel } from '../run/room-panels';
import '../run/run.css';
import { Skeleton } from './skeleton';

registerScene('room', () => new RoomScene());
attachFeed();

/** Ask the sim whether the room can be left now (dry run on a copy: the boss bars the way, a fight runs…). */
function canLeave(s: GameState): boolean {
  if (!s.run?.room) return false;
  try {
    return leaveRoom(structuredClone(s)).ok;
  } catch {
    return false;
  }
}

/** The prompt as the sim sees it NOW (rations, gear, tree and odds may have changed since the room was entered). */
function currentPrompt(s: GameState, room: RoomState): RoomState['prompt'] {
  try {
    return roomPrompt(s, room);
  } catch {
    return room.prompt;
  }
}

function roomTitle(room: RoomState, prompt: RoomState['prompt']): string {
  return prompt?.title ?? ROOM_TYPES[room.type].name;
}

export function RoomScreen(_props: ScreenProps) {
  const s = state.value;
  const room = s.run?.room ?? null;
  const [packOpen, setPackOpen] = useState(false);
  useEffect(() => () => hideTooltip(), []);
  const rested = room?.detail.type === 'rest' && room.detail.rested;
  // a fresh room starts with the pack closed; after resting it opens once for the scrolls (and can be closed)
  useEffect(() => setPackOpen(!!rested), [room?.nodeId, rested]);
  if (!room) {
    // skeleton (sim stubbed): the placeholder flow keeps the shell walkable
    return (
      <div class="ds-screen">
        <Skeleton
          screen="room"
          title="Room"
          note="The room, its prompt and its loot go here."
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
  const lines = linesFor(s, 14);
  const prompt = currentPrompt(s, room);
  const leaveOk = canLeave(s);
  const lootCount = room.loot?.items.length ?? 0;
  const merchant = room.detail.type === 'merchant' && room.phase !== 'combat';
  const restedRest = !!rested;
  const showPack = packOpen;
  const leaveLabel = room.phase === 'loot' && lootCount ? `Leave ${lootCount} behind` : room.type === 'boss' && room.phase !== 'prompt' ? 'Onward' : 'Move on';

  const actions = (
    <div class="room-actions">
      {room.phase !== 'loot' && !merchant && (
        <Button testid="room-pack" size="small" selected={showPack} onClick={() => setPackOpen(!packOpen)} title="Your pack: use bandages, torches, rations, oils, the bell; prepare scrolls">
          {showPack ? 'Close pack' : 'Pack'}
        </Button>
      )}
      {room.phase !== 'loot' && !merchant && <ReturnBell prefix="room" />}
      <span class="room-actions__spacer" />
      <span data-testid="room-leave-wrap" data-enabled={leaveOk ? 'true' : 'false'}>
        <Button
          testid="room-leave"
          variant={room.phase === 'done' || room.phase === 'loot' ? 'primary' : 'default'}
          disabled={!leaveOk}
          sound="close"
          onClick={() => game.leaveRoom()}
          title={leaveOk ? 'Back to the map (loot left here is lost)' : 'You cannot leave yet'}
        >
          {leaveLabel}
        </Button>
      </span>
    </div>
  );

  let main = null;
  if (room.phase === 'loot') {
    main = (
      <>
        <div class="room-left" data-testid="room-loot">
          <LootPanel gridId="loot" title={`Spoils · ${lootCount}`} rows={Math.min(6, room.loot?.h ?? 4)} />
          <p class="room-hint">Drag what you want into your pack. What does not fit stays in the dark.</p>
        </div>
        <div class="room-right" data-testid="room-inventory">
          <InventoryPanel title="Your pack" />
        </div>
      </>
    );
  } else if (merchant) {
    main = (
      <>
        <div class="room-left room-left--shop" data-testid="room-shop">
          <ShopPanel shopId="peddler" />
        </div>
        <div class="room-right" data-testid="room-inventory">
          <InventoryPanel title="Your pack" />
        </div>
      </>
    );
  } else if (room.phase === 'prompt' && prompt) {
    main = (
      <>
        <PromptPanel prompt={prompt} room={room} />
        {showPack && (
          <div class="room-left room-left--pack" data-testid="room-inventory">
            <InventoryPanel title={restedRest ? 'Prepare your scrolls' : 'Your pack'} />
          </div>
        )}
      </>
    );
  } else {
    // what happened is in the feed below; the panel only closes the room (no echo of the feed, playtest #709)
    main = (
      <>
        <OutcomePanel title={roomTitle(room, prompt)} lines={[{ text: 'Nothing more to do here. What happened is written below.', tone: 'info' }]} />
        {showPack && (
          <div class="room-left room-left--pack" data-testid="room-inventory">
            <InventoryPanel title="Your pack" />
          </div>
        )}
      </>
    );
  }

  return (
    <div class={`ds-screen run-screen room-screen room-screen--${room.phase}`}>
      <span class="room-phase" data-testid="room-phase" data-phase={room.phase} data-type={room.type} />
      <RunHud />
      {main}
      <div class="room-deck">
        <FeedView lines={lines} />
        {actions}
      </div>
    </div>
  );
}

