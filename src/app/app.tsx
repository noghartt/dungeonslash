/** UI root: the current screen, the tooltip layer and an error boundary. Mounted into the stage overlay. */
import { Component } from 'preact';
import type { ComponentChildren } from 'preact';
import { errorMessage } from '../core/errors';
import { Button, FocusRing, Panel, TooltipLayer } from '../ui/base';
import { TutorialLayer } from '../ui/tutorial';
import { game, reportError } from './game';
import { loadingActive } from './loading';
import { LoadingView } from './loading-view';
import { route } from './router';
import { SCREEN_COMPONENTS } from './screens';

interface BoundaryState {
  error: string | null;
}

/** A screen that throws while rendering must not take the whole UI down (or hide the error from tools). */
class ErrorBoundary extends Component<{ children: ComponentChildren }, BoundaryState> {
  override state: BoundaryState = { error: null };

  override componentDidCatch(error: unknown): void {
    reportError(error);
    this.setState({ error: errorMessage(error) });
  }

  override render() {
    if (this.state.error === null) return this.props.children;
    return (
      <Panel title="Something broke" variant="blood" class="ds-error-panel" testid="error-panel">
        <pre class="ds-prose" data-testid="error-text">
          {this.state.error}
        </pre>
        <Button
          testid="error-title"
          variant="primary"
          onClick={() => {
            this.setState({ error: null });
            game.quitToTitle();
          }}
        >
          Back to the title
        </Button>
      </Panel>
    );
  }
}

export function App() {
  const current = route.value;
  const Screen = SCREEN_COMPONENTS[current.screen];
  // While the art of a dungeon is being made the loading screen covers the screen. The screen stays mounted
  // (state reads and tools keep working) but hidden: nothing of it can be seen, focused or clicked until the
  // scene behind it runs.
  const busy = loadingActive.value;
  return (
    <ErrorBoundary>
      <div class="ds-screen-host" data-testid={`screen-${current.screen}`} data-screen={current.screen} data-loading={busy ? 'true' : 'false'} style={busy ? { visibility: 'hidden' } : undefined}>
        <Screen key={current.screen} params={current.params} />
      </div>
      {busy && <LoadingView />}
      {/* post-MVP tutorial (ADR 0035): tour cards, spotlight and one-shot hints */}
      <TutorialLayer />
      <FocusRing />
      <TooltipLayer />
    </ErrorBoundary>
  );
}
