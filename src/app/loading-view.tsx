/**
 * The words of the loading screen, over the loading scene's picture (app/scenes/loading.ts): where the hunter is
 * going, a line of flavour, the step being made and how far the job is. Shown by <App/> instead of the current
 * screen while `loading` is set; it is also the accessible progress bar and what tools wait on
 * (`data-testid="loading"`, `data-progress`).
 */
import { loading, loadingProgress } from './loading';
import { LOADING_BAR } from './scenes/loading';

const line = { position: 'absolute', left: '0', width: '640px', textAlign: 'center', whiteSpace: 'nowrap', margin: '0' } as const;

export function LoadingView() {
  const s = loading.value;
  if (!s) return null;
  const pct = Math.round(loadingProgress(s) * 100);
  return (
    <div class="ds-screen" data-testid="loading" data-progress={pct} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={s.title} style={{ pointerEvents: 'none' }}>
      <p class="ds-title" data-testid="loading-title" style={{ ...line, top: `${LOADING_BAR.y - 40}px`, color: 'var(--ds-bone-bright)' }}>
        {s.title}
      </p>
      <p class="ds-caps" data-testid="loading-step" style={{ ...line, top: `${LOADING_BAR.y + LOADING_BAR.h + 9}px`, color: 'var(--ds-bone-dim)' }}>
        {s.label} · {pct}%
      </p>
      <p class="ds-prose" data-testid="loading-flavour" style={{ ...line, top: `${LOADING_BAR.y + LOADING_BAR.h + 30}px`, color: 'var(--ds-stone-300)', fontStyle: 'italic' }}>
        {s.flavour}
      </p>
    </div>
  );
}
