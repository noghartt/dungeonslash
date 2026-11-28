import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { Button } from '../base';

/** PLACEHOLDER (ui-flow, Phase 3): "YOU DIED" and what was lost (GDD §9.1, ADR 0007). */
export function DeathScreen(_props: ScreenProps) {
  return (
    <div class="ds-screen ds-center">
      <h1 class="ds-display ds-blood" data-testid="death-title">
        YOU DIED
      </h1>
      <p class="ds-dim">Everything you carried stays below. The Gravedigger drags you home.</p>
      <Button testid="death-return" variant="primary" size="large" onClick={() => void game.returnToVillage()}>
        Wake in Gravenhold
      </Button>
    </div>
  );
}
