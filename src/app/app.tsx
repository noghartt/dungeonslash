/** UI root: the current screen, the tooltip layer and an error boundary. Mounted into the stage overlay. */
import { Component } from 'preact';
import type { ComponentChildren } from 'preact';
import { errorMessage } from '../core/errors';
import { Button, Panel, TooltipLayer } from '../ui/base';
import { game, reportError } from './game';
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
  return (
    <ErrorBoundary>
      <div class="ds-screen-host" data-testid={`screen-${current.screen}`} data-screen={current.screen}>
        <Screen key={current.screen} params={current.params} />
      </div>
      <TooltipLayer />
    </ErrorBoundary>
  );
}
