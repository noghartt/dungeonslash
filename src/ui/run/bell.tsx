/**
 * The return bell, always in sight on the map and in rooms: enabled when the sim says a bell extraction is
 * possible (`canExtract === 'return_bell'`), disabled with the reason otherwise, and confirmed before it rings
 * (it ends the expedition and spends the bell).
 *
 * Test ids: `<prefix>-return-bell` (data-enabled), `return-bell-confirm` (modal), `return-bell-ring`,
 * `return-bell-cancel`.
 */
import { useState } from 'preact/hooks';
import { game } from '../../app/game';
import { state } from '../../app/store';
import { countItems } from '../../sim/inventory';
import { canExtract } from '../../sim/run';
import { Button, Modal } from '../base';

export function ReturnBell({ prefix, block = false }: { prefix: string; block?: boolean }) {
  const s = state.value;
  const [asking, setAsking] = useState(false);
  let method: string | null = null;
  try {
    method = canExtract(s);
  } catch {
    method = null;
  }
  const carried = s.hero ? countItems(s.hero, 'return_bell') : 0;
  const enabled = method === 'return_bell';
  const why = enabled
    ? 'Ring it: the Gravedigger drags you up with everything you carry. Spends the bell.'
    : carried
      ? 'Not now.'
      : 'You carry no return bell. The Apothecary sells them.';
  return (
    <>
      <span data-testid={`${prefix}-return-bell-wrap`} data-enabled={enabled ? 'true' : 'false'}>
        <Button testid={`${prefix}-return-bell`} size="small" block={block} disabled={!enabled} onClick={() => setAsking(true)} title={why}>
          {carried ? `Return bell ×${carried}` : 'No return bell'}
        </Button>
      </span>
      <Modal
        open={asking}
        title="Ring the return bell?"
        testid="return-bell-confirm"
        width={260}
        onClose={() => setAsking(false)}
        footer={
          <>
            <Button testid="return-bell-cancel" sound="close" onClick={() => setAsking(false)}>
              Not yet
            </Button>
            <Button
              testid="return-bell-ring"
              variant="primary"
              onClick={() => {
                setAsking(false);
                game.extract('return_bell');
              }}
            >
              Ring it
            </Button>
          </>
        }
      >
        <p class="run-confirm">The expedition ends here. You climb out with everything you carry; the bell is spent. The rest of this level stays unexplored.</p>
      </Modal>
    </>
  );
}
