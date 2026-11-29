/**
 * Settings → Controls (ADR 0033): every action with its keyboard keys and gamepad buttons, two slots each. A slot
 * click starts a capture ("press a key / a button", Esc cancels, Clear unbinds); a binding another action already
 * uses at the same time is swapped onto that action (it gets this slot's old binding, or loses it), and the page
 * says so. "Reset controls" puts every action back on its defaults. Persisted in the settings (`controls`, only
 * the differences from the defaults).
 *
 * Test ids: `settings-bind-<action>-key-<slot>`, `settings-bind-<action>-pad-<slot>`, `settings-capture`
 * (+ `-clear`, `-cancel`), `settings-controls-note`, `settings-controls-reset`, `settings-controls-pads`.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { ACTION_DEFS, GROUP_LABELS, MAX_BINDINGS, actionDef, allConflicts, sharedWithItems, keyLabel, keyName, padLabel, rebind, validBinding } from '../../app/input/actions';
import type { ActionGroup, ActionId, InputDevice, PadInput } from '../../app/input/actions';
import { bindings, composing, resetBindings, saveBindings } from '../../app/input/bindings';
import { capturePad, padCount } from '../../app/input';
import { uiSound } from '../../app/ui-sound';
import { Button, Icon, Modal, padGlyph } from '../base';

interface Capture {
  action: ActionId;
  device: InputDevice;
  slot: number;
}

const GROUPS = Object.keys(GROUP_LABELS) as ActionGroup[];
/** A pad capture gives up after this long (a pad-only player cannot reach Cancel while every button is captured). */
const PAD_CAPTURE_MS = 6000;

function label(id: ActionId): string {
  return actionDef(id)?.label ?? id;
}

function Slot({ action, device, slot, onPick }: { action: ActionId; device: InputDevice; slot: number; onPick: (c: Capture) => void }) {
  const r = bindings.value;
  const value = r[device][action][slot];
  const testid = `settings-bind-${action}-${device === 'keyboard' ? 'key' : 'pad'}-${slot}`;
  return (
    <Button
      testid={testid}
      size="small"
      class={`ds-bind ds-bind--${device} ${value ? '' : 'ds-bind--empty'}`}
      title={value ? (device === 'keyboard' ? keyLabel(value) : padLabel(value)) : 'Not bound: press to bind'}
      onClick={() => onPick({ action, device, slot })}
    >
      {value ? device === 'gamepad' ? <Icon source={padGlyph(value as PadInput)} /> : <span data-value={value}>{keyLabel(value)}</span> : <span class="ds-dim">·</span>}
    </Button>
  );
}

function CaptureModal({ capture, onDone }: { capture: Capture; onDone: (value: string | null | undefined) => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  const dialog = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (capture.device === 'keyboard') {
      const onKey = (e: KeyboardEvent): void => {
        // the capture hears every key first and lets none through to the game
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type !== 'keydown') return;
        if (composing(e)) return; // an IME at work: its keys are not bindings
        if (!e.isTrusted && !e.key) return; // a pad's synthetic press is not a key
        if (e.key === 'Escape') {
          done.current(undefined);
          return;
        }
        const value = keyName(e.key);
        if (validBinding('keyboard', value)) done.current(value);
        else uiSound('error');
      };
      for (const type of ['keydown', 'keyup', 'keypress'] as const) window.addEventListener(type, onKey, true);
      return () => {
        for (const type of ['keydown', 'keyup', 'keypress'] as const) window.removeEventListener(type, onKey, true);
      };
    }
    // a pad capture: every pad press is the capture's (capturePad); the keyboard reaches only the dialog's own
    // controls (Tab between them, Enter / Space on them, Esc cancels) and never the game behind it
    const onKey = (e: KeyboardEvent): void => {
      e.stopImmediatePropagation();
      if (composing(e)) {
        e.preventDefault();
        return;
      }
      const win = dialog.current?.closest('.ds-modal__window') as HTMLElement | null;
      const inside = !!win && win.contains(e.target as Node | null);
      if (e.type === 'keydown' && e.key === 'Escape') {
        e.preventDefault();
        done.current(undefined);
        return;
      }
      if (e.type === 'keydown' && e.key === 'Tab' && win) {
        e.preventDefault();
        const list = [...win.querySelectorAll<HTMLElement>('button:not(:disabled)')];
        if (!list.length) return;
        const at = list.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : at < 0 || at >= list.length - 1 ? 0 : at + 1;
        list[next]?.focus();
        return;
      }
      // Enter / Space keep their native press only on the dialog's own buttons
      if (inside && (e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).tagName === 'BUTTON') return;
      e.preventDefault();
    };
    for (const type of ['keydown', 'keyup', 'keypress'] as const) window.addEventListener(type, onKey, true);
    const cancel = capturePad((input) => done.current(input));
    const timer = setTimeout(() => done.current(undefined), PAD_CAPTURE_MS);
    return () => {
      for (const type of ['keydown', 'keyup', 'keypress'] as const) window.removeEventListener(type, onKey, true);
      cancel();
      clearTimeout(timer);
    };
  }, [capture]);
  return (
    <Modal
      open
      testid="settings-capture"
      title={`Bind: ${label(capture.action)}`}
      width={220}
      footer={
        <>
          <Button testid="settings-capture-clear" size="small" variant="danger" onClick={() => onDone(null)}>
            Clear
          </Button>
          <Button testid="settings-capture-cancel" size="small" sound="close" onClick={() => onDone(undefined)}>
            Cancel
          </Button>
        </>
      }
    >
      <p ref={(el) => {
        dialog.current = el;
      }} class="ds-prose ds-capture__ask" data-testid="settings-capture-ask">
        {capture.device === 'keyboard' ? 'Press a key…' : padCount.value > 0 ? 'Press a button or push a stick on the pad…' : 'Press a button on the pad… (none is connected yet)'}
      </p>
      <p class="ds-dim">{capture.device === 'keyboard' ? 'Esc cancels.' : 'Esc cancels; waits a few seconds.'}</p>
    </Modal>
  );
}

export function ControlsSection() {
  const [capture, setCapture] = useState<Capture | null>(null);
  const [note, setNote] = useState<string>('');
  const r = bindings.value;
  const clashes = allConflicts(r);
  // keys an item action shares with a screen action: the item action wins over an item (not a clash)
  const shared = sharedWithItems(r).filter((x) => x.device === 'keyboard');

  const finish = (value: string | null | undefined): void => {
    const c = capture;
    setCapture(null);
    if (!c || value === undefined) return;
    const res = rebind(bindings.peek(), c.device, c.action, c.slot, value);
    saveBindings(res.bindings);
    uiSound('click');
    const shown = value === null ? 'nothing' : c.device === 'keyboard' ? keyLabel(value) : padLabel(value);
    if (res.unbound.length) {
      setNote(`${shown} was taken from ${res.unbound.map(label).join(', ')}: the old binding would clash there, so that slot is now empty.`);
    } else if (res.swapped.length) {
      const other = res.swapped.map((id) => {
        const now = res.bindings[c.device][id];
        return `${label(id)} (now ${now.length ? now.map((v) => (c.device === 'keyboard' ? keyLabel(v) : padLabel(v))).join(' / ') : 'unbound'})`;
      });
      setNote(`${shown} was taken: swapped with ${other.join(', ')}.`);
    } else setNote(value === null ? `${label(c.action)}: slot cleared.` : `${label(c.action)}: ${shown}.`);
  };

  return (
    <div class="ds-col ds-controls" data-testid="settings-controls">
      <div class="ds-controls__head">
        <span class="ds-label">Action</span>
        <span class="ds-label ds-controls__dev">Keyboard</span>
        <span class="ds-label ds-controls__dev ds-controls__dev--pad">Gamepad</span>
      </div>
      <div class="ds-controls__list ds-scroll" data-testid="settings-controls-list">
        {GROUPS.map((group) => (
          <div key={group} class="ds-controls__group">
            <div class="ds-caps ds-controls__title">{GROUP_LABELS[group]}</div>
            {ACTION_DEFS.filter((d) => d.group === group).map((d) => (
              <div key={d.id} class="ds-controls__row" data-testid={`settings-action-${d.id}`}>
                <span class="ds-controls__name">{d.label}</span>
                {Array.from({ length: MAX_BINDINGS }, (_, i) => (
                  <Slot key={`k${i}`} action={d.id} device="keyboard" slot={i} onPick={setCapture} />
                ))}
                <span class="ds-controls__gap" />
                {Array.from({ length: MAX_BINDINGS }, (_, i) => (
                  <Slot key={`p${i}`} action={d.id} device="gamepad" slot={i} onPick={setCapture} />
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div class="ds-controls__note" data-testid="settings-controls-note" role="status">
        {clashes.length > 0 ? (
          <span class="ds-blood">
            {clashes.map((c) => `${c.device === 'keyboard' ? keyLabel(c.value) : padLabel(c.value)}: ${label(c.actions[0])} and ${label(c.actions[1])}`).join(' · ')}
          </span>
        ) : (
          note ||
          (shared.length > 0 ? (
            <span class="ds-dim" data-testid="settings-controls-shared">
              {`Over an item first: ${shared.map((x) => `${keyLabel(x.value)} ${label(x.item)}, else ${label(x.screen)}`).join(' · ')}`}
            </span>
          ) : (
            <span class="ds-dim">Press a slot, then the key or button.</span>
          ))
        )}
      </div>
      <div class="ds-row ds-between">
        <span class="ds-dim" data-testid="settings-controls-pads">
          {padCount.value > 0 ? `Gamepad connected${padCount.value > 1 ? ` (${padCount.value})` : ''}` : 'No gamepad seen (press a button on it)'}
        </span>
        <Button
          testid="settings-controls-reset"
          size="small"
          onClick={() => {
            resetBindings();
            setNote('Every action is back on its default keys and buttons.');
          }}
        >
          Reset controls
        </Button>
      </div>
      {capture && <CaptureModal capture={capture} onDone={finish} />}
    </div>
  );
}
