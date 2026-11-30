/**
 * The Codex in a window (Settings; ADR 0034). Mount it at the screen's top level (a sibling of the panels), not
 * inside a panel: a modal fills its positioned parent.
 */
import { Modal } from '../base';
import { Codex } from './codex';

export function CodexWindow({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="Codex" testid="codex-window" width={560} onClose={onClose}>
      <div class="ds-codex-window">
        <Codex testid="codex" />
      </div>
    </Modal>
  );
}
