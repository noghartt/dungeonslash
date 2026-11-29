/**
 * Room panels, driven generically by the sim's `RoomPrompt` / `RoomChoice` (events, curios, traps, shrines, rest
 * sites, chests, exits, bosses all share them): title, prose, choices with their requirement / cost / odds hints
 * exactly as the sim exposes them, disabled choices with the reason; and the room's event feed.
 *
 * Test ids: `room-prompt` (data-title), `room-prompt-notes` / `room-prompt-note`, `room-choice-<id>` (data-enabled, data-chance, data-reason),
 * `room-feed`, `room-feed-line` (data-tone), `room-outcome`.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { game } from '../../app/game';
import type { RoomChoice, RoomPrompt, RoomState } from '../../sim/types';
import { Panel } from '../base';
import { reasonText } from '../inventory';
import type { FeedLine } from './feed';
import { humanizeHint } from './labels';

const REASONS: Record<string, string> = {
  no_ration: 'You have no ration',
  locked: 'Locked: you need a crypt key',
  not_enough_gold: 'Not enough coin on you',
  requirements: 'You are not strong enough for it',
};

export function choiceReason(c: RoomChoice, room: RoomState): string {
  if (c.enabled) return '';
  // contract-10: the sim states the missing requirement in the player's words; print it verbatim
  if (c.disabledText) return c.disabledText;
  if (room.used?.includes(c.id)) return 'Already tried';
  if (c.disabledReason && REASONS[c.disabledReason]) return REASONS[c.disabledReason]!;
  // an item requirement the hero does not meet comes back as plain `unavailable`: say what is missing
  if (c.disabledReason === 'unavailable' && c.hint && /^(Needs|Uses) [a-z]/.test(c.hint)) return 'You do not carry it';
  if (!c.disabledReason || c.disabledReason === 'unavailable') return 'Not possible now';
  return reasonText(c.disabledReason);
}

/** Odds tone: good ≥ 70, even ≥ 40, grim below. */
const oddsTone = (chance: number): string => (chance >= 70 ? 'good' : chance >= 40 ? 'even' : 'grim');

/** R8: what a choice can lead to, as the sim derives it from the event's outcomes (`RoomChoice.risks`). */
const RISK_WORDS: Record<string, string> = {
  fight: 'a fight',
  wound: 'a wound',
  stress: 'dread',
  loss: 'losing things',
  curse: 'a curse',
};

export function ChoiceButton({ c, room, onPick }: { c: RoomChoice; room: RoomState; onPick: (id: string) => void }) {
  const reason = choiceReason(c, room);
  const risks: string[] = c.risks ?? [];
  // a disabled choice states its missing requirement below; do not say "Needs …" twice
  const hint = c.hint
    ? humanizeHint(
        c.enabled || !c.disabledText
          ? c.hint
          : c.hint
              .split(' · ')
              .filter((part) => !/^Needs /.test(part))
              .join(' · '),
      )
    : '';
  return (
    <button
      type="button"
      class={`room-choice ${c.enabled ? '' : 'room-choice--off'}`}
      data-testid={`room-choice-${c.id}`}
      data-enabled={c.enabled ? 'true' : 'false'}
      data-chance={c.chance ?? ''}
      data-reason={c.disabledReason ?? ''}
      disabled={!c.enabled}
      onClick={() => onPick(c.id)}
    >
      <span class="room-choice__main">
        <span class="room-choice__label">{c.label}</span>
        {c.chance !== undefined && <span class={`room-choice__odds room-choice__odds--${oddsTone(c.chance)}`}>{`${c.chance}%`}</span>}
      </span>
      {hint && <span class="room-choice__hint">{hint}</span>}
      {risks.length > 0 && (
        <span class="room-choice__risk" data-testid={`room-choice-${c.id}-risks`} data-risks={risks.join(' ')}>
          {`${c.risksOnFailureOnly ? 'On failure' : 'Risk'}: ${risks.map((r) => RISK_WORDS[r] ?? r).join(', ')}`}
        </span>
      )}
      {reason && <span class="room-choice__reason">{reason}</span>}
    </button>
  );
}

export function PromptPanel({ prompt, room, footer }: { prompt: RoomPrompt; room: RoomState; footer?: ComponentChildren }) {
  // facts the sim adds under the text, one per line (`RoomPrompt.notes`, e.g. wounds a rest cannot mend)
  const notes: string[] = (prompt as RoomPrompt & { notes?: string[] }).notes ?? [];
  return (
    <Panel title={prompt.title} class="room-prompt" testid="room-prompt">
      <p class="room-prompt__text" data-title={prompt.title}>
        {prompt.text}
      </p>
      {notes.length > 0 && (
        <ul class="room-prompt__notes" data-testid="room-prompt-notes">
          {notes.map((n) => (
            <li key={n} class="room-prompt__note" data-testid="room-prompt-note">
              {n}
            </li>
          ))}
        </ul>
      )}
      <div class="room-prompt__choices">
        {prompt.choices.map((c) => (
          <ChoiceButton key={c.id} c={c} room={room} onPick={(id) => game.resolveRoom(id)} />
        ))}
      </div>
      {footer}
    </Panel>
  );
}

/** The last outcome of the room, when nothing is left to decide. */
export function OutcomePanel({ title, lines, children }: { title: string; lines: FeedLine[]; children?: ComponentChildren }) {
  return (
    <Panel title={title} class="room-prompt room-outcome" testid="room-outcome">
      {lines.map((l, i) => (
        <p key={i} class={`room-prompt__text run-tone--${l.tone}`}>
          {l.text}
        </p>
      ))}
      {children}
    </Panel>
  );
}

export function FeedView({ lines, class: cls }: { lines: FeedLine[]; class?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines.length, lines[lines.length - 1]?.text]);
  return (
    <div ref={ref} class={`room-feed ds-scroll ${cls ?? ''}`} data-testid="room-feed">
      {lines.map((l, i) => (
        <div key={i} class={`room-feed__line run-tone--${l.tone}`} data-testid="room-feed-line" data-tone={l.tone}>
          {l.text}
        </div>
      ))}
      {!lines.length && <div class="room-feed__line ds-dim">Silence. Dripping water somewhere.</div>}
    </div>
  );
}
