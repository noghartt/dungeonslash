/**
 * PLACEHOLDER building blocks for the Phase 1 screen skeletons. Phase 3 UI workers replace each screen file with
 * the real screen (same export name, same `ScreenProps`); this file can go when the last placeholder is gone.
 */
import type { ComponentChildren } from 'preact';
import { back, navigate, phase, simReady } from '../../app/game';
import { canOpenSide } from '../../app/flow';
import { Button, Panel } from '../base';

export interface SkeletonAction {
  /** testid = `<screen>-<id>`. */
  id: string;
  label: string;
  onClick: () => void;
  primary?: boolean;
  /** Only meaningful while the sim is stubbed (moves the flow by hand). */
  skeletonOnly?: boolean;
}

/** Character / tree / settings shortcuts, shown where the flow allows them. */
export function NavBar() {
  const p = phase.value;
  return (
    <nav class="ds-topbar" data-testid="nav">
      {canOpenSide('character', p) && (
        <Button testid="nav-character" size="small" onClick={() => navigate('character')}>
          Hero
        </Button>
      )}
      {canOpenSide('tree', p) && (
        <Button testid="nav-tree" size="small" onClick={() => navigate('tree')}>
          Tree
        </Button>
      )}
      <Button testid="nav-settings" size="small" onClick={() => navigate('settings')}>
        Settings
      </Button>
    </nav>
  );
}

export function BackButton({ label = 'Back' }: { label?: string }) {
  return (
    <Button testid="nav-back" onClick={() => back()} sfx="ui_close">
      {label}
    </Button>
  );
}

export function Skeleton(props: { screen: string; title: string; note: string; actions?: SkeletonAction[]; children?: ComponentChildren; nav?: boolean }) {
  const actions = (props.actions ?? []).filter((a) => !a.skeletonOnly || !simReady.value);
  return (
    <>
      {props.nav !== false && <NavBar />}
      <Panel title={props.title} class="ds-skeleton" testid={`${props.screen}-panel`}>
        <p class="ds-skeleton__note">{props.note}</p>
        {props.children}
        <div class="ds-row ds-wrap">
          {actions.map((a) => (
            <Button key={a.id} testid={`${props.screen}-${a.id}`} variant={a.primary ? 'primary' : 'default'} onClick={a.onClick}>
              {a.label}
            </Button>
          ))}
        </div>
      </Panel>
    </>
  );
}
