/**
 * Settings → Tutorial (ADR 0035): one-shot hints on / off, what the tours have shown, and Replay. A replay asked
 * for in Gravenhold starts the first tour at once (back in the village); elsewhere the tours meet the player again
 * where they begin (the village, the first map, the first fight).
 */
import { back, phase } from '../../app/game';
import { settings } from '../../app/settings';
import { TOUR_IDS, replayTutorial, setHintsOff, tourSeen, tutorialEnabled, tutorialOverride } from '../../app/tutorial';
import { gameStore } from '../../app/store';
import { Button } from '../base';
import { TOURS, checkTriggers } from '../tutorial';

export function TutorialSection() {
  const p = settings.value.tutorial;
  const hintsOn = !p?.hintsOff;
  const forcedOff = !tutorialEnabled.value;
  const replay = (): void => {
    replayTutorial();
    // in Gravenhold the first tour starts at once, back in the village
    if (gameStore.get().hero && !gameStore.get().run && (phase.peek() === 'village' || phase.peek() === 'gate')) {
      back();
      checkTriggers();
    }
  };
  return (
    <div class="ds-col" data-testid="settings-tutorial">
      <div class="ds-field">
        <span class="ds-label">Hints</span>
        <span class="ds-row">
          <Button testid="settings-tutorial-hints-on" size="small" selected={hintsOn} onClick={() => setHintsOff(false)}>
            on
          </Button>
          <Button testid="settings-tutorial-hints-off" size="small" selected={!hintsOn} onClick={() => setHintsOff(true)}>
            off
          </Button>
        </span>
      </div>
      <p class="ds-dim">Short notes the first time something new happens: a wound, a level, worn gear, the flea market.</p>
      <div class="ds-divider" />
      <span class="ds-label">Tours</span>
      {TOUR_IDS.map((id) => (
        <div key={id} class="ds-row ds-between" data-testid={`settings-tutorial-tour-${id}`} data-seen={tourSeen(p, id) ? 'true' : 'false'}>
          <span>{TOURS[id].name}</span>
          <span class="ds-caps ds-dim">{tourSeen(p, id) ? 'seen' : 'to come'}</span>
        </div>
      ))}
      <Button testid="settings-tutorial-replay" onClick={replay}>
        Replay the tutorial
      </Button>
      {forcedOff && (
        <p class="ds-dim" data-testid="settings-tutorial-forced">
          Tours and hints are off for this session{tutorialOverride.value === 'off' ? ' (?tutorial=off)' : ''}.
        </p>
      )}
      <div class="ds-divider" />
    </div>
  );
}
