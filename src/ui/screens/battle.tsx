/**
 * The battle screen (GDD §5, §11): the HUD over the battle scene. The fight itself — asking the sim for actions,
 * playing their events — belongs to the battle session (src/render/scenes/battle), which this import also
 * registers as the scene of the `battle` screen.
 */
import type { ScreenProps } from '../../app/router';
import { BattleHud } from '../battle';

export function BattleScreen(_props: ScreenProps) {
  return (
    <div class="ds-screen" data-testid="battle-screen">
      <BattleHud />
    </div>
  );
}
