/**
 * The tutorial on screen (ADR 0035): the tour card with its spotlight, the first-tour offer, the skip prompt and the
 * one-shot hints. Mounted once by the app root, above the screen and the inventory layer, under the focus ring and
 * tooltips. State and progress live in src/app/tutorial.ts; the tours and hints are data (tours.ts, hints.ts).
 *
 * Input: an info step is a window of the modal stack (`ds-modal`: the pad's layer, Tab trapped, the screen's keys
 * fenced off, clicks outside the card blocked). A task step lets the player work the screen (no trap, no block) but
 * still answers Back first. Back / Esc opens the skip prompt (there Back means "keep going"); the offer must be
 * answered.
 *
 * Test ids: tutorial-layer (data-tour / -step / -mode), tutorial-spotlight, tutorial-card, tutorial-title,
 * tutorial-step (the counter), tutorial-next, tutorial-back, tutorial-skip, tutorial-show-me, tutorial-offer,
 * tutorial-offer-yes, tutorial-offer-no, tutorial-skip-prompt, tutorial-skip-keep, tutorial-skip-tour,
 * tutorial-skip-all, tutorial-hint (data-hint), tutorial-hint-ok, tutorial-hint-off.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { back, navigate, phase } from '../../app/game';
import { loadingActive } from '../../app/loading';
import { route } from '../../app/router';
import type { Route } from '../../app/router';
import { settings } from '../../app/settings';
import { gameStore, state as stateSignal } from '../../app/store';
import {
  TOUR_IDS,
  acceptOffer,
  activeHint,
  declineOffer,
  dismissHint,
  endAllTours,
  endTour,
  gotoStep,
  hintSeen,
  hintsEnabled,
  needsOffer,
  nextIndex,
  prevIndex,
  replayRequested,
  setHintsOff,
  setSkipPrompt,
  showHint,
  startTour,
  stepCounter,
  tourRun,
  tourSeen,
  tutorialEnabled,
} from '../../app/tutorial';
import type { TourRun } from '../../app/tutorial';
import { PHASE_SCREEN } from '../../app/flow';
import { isAction } from '../../app/input/bindings';
import { battle } from '../../render/scenes/battle';
import { Button, Panel, useModalLayer, viewRect } from '../base';
import { HINTS, dueHint } from './hints';
import { padRect, placeCard, unionRect } from './place';
import type { CardPlacement, Rect } from './place';
import { TourText } from './text';
import { TOURS } from './tours';
import type { TourCtx, TourDef, TourStep } from './tours';
import './tutorial.css';

const CARD_W = 236;
const HINT_W = 170;
const SPOT_PAD = 3;
const CHECK_MS = 300;

function ctxNow(): TourCtx {
  const r = route.peek();
  return { screen: r.screen, params: r.params, state: gameStore.get() };
}

/** The visible elements of a step's anchors, as one view rect (null: none on screen). */
export function anchorRect(ids: readonly string[] | undefined): Rect | null {
  if (!ids?.length || typeof document === 'undefined') return null;
  const rects: Rect[] = [];
  for (const id of ids) {
    const sel = id.endsWith('*') ? `[data-testid^="${id.slice(0, -1)}"]` : `[data-testid="${id}"]`;
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.closest('.ds-tour')) continue;
      const r = viewRect(el);
      if (r.w > 0 && r.h > 0) rects.push(r);
    }
  }
  const u = unionRect(rects);
  return u ? { x: Math.round(u.x), y: Math.round(u.y), w: Math.round(u.w), h: Math.round(u.h) } : null;
}

/** Another window (a container, a confirmation) is open over the screen: the tour steps aside until it closes. */
const otherModalOpen = (): boolean => typeof document !== 'undefined' && !!document.querySelector('.ds-modal:not(.ds-tour)');

const sameRect = (a: Rect | null, b: Rect | null): boolean => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

/** Follow an anchor's rect frame by frame (plates move, lists scroll, screens mount late). */
function useAnchor(ids: readonly string[] | undefined, key: string): { rect: Rect | null; covered: boolean } {
  const [rect, setRect] = useState<Rect | null>(() => anchorRect(ids));
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    let raf = 0;
    let last: Rect | null = anchorRect(ids);
    setRect(last);
    const tick = (): void => {
      const next = anchorRect(ids);
      if (!sameRect(next, last)) {
        last = next;
        setRect(next);
      }
      setCovered(otherModalOpen());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [key]);
  return { rect, covered };
}

/** Place a card of measured size beside `anchor`. Hidden until measured. */
function usePlacement(anchor: Rect | null, key: string): { ref: { current: HTMLDivElement | null }; place: CardPlacement | null } {
  const ref = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<CardPlacement | null>(null);
  const anchorKey = anchor ? `${anchor.x},${anchor.y},${anchor.w},${anchor.h}` : 'none';
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const size = { w: el.offsetWidth, h: el.offsetHeight };
    const next = placeCard(anchor, size);
    setPlace((p) => (p && p.left === next.left && p.top === next.top && p.side === next.side ? p : next));
  }, [anchorKey, key]);
  return { ref, place };
}

/**
 * While a tour window is up the screen behind it hears no keys: the battle deck's pause, belt and skip keys, the
 * pad's Start, the village's letters. Tab and Back pass (the modal stack cycles and answers them); a key aimed at the
 * card's own buttons still presses them (Enter / Space on the focused button).
 */
function useKeyFence(layerRef: { current: HTMLElement | null }, on: boolean): void {
  useEffect(() => {
    const layer = layerRef.current;
    if (!on || !layer) return;
    const passes = (e: KeyboardEvent): boolean => e.key === 'Tab' || isAction(e, 'back');
    const outside = (e: KeyboardEvent): void => {
      if (passes(e) || layer.contains(e.target as Node)) return;
      e.stopPropagation();
      e.preventDefault();
    };
    const inside = (e: KeyboardEvent): void => {
      if (!passes(e)) e.stopPropagation();
    };
    window.addEventListener('keydown', outside, true);
    layer.addEventListener('keydown', inside);
    return () => {
      window.removeEventListener('keydown', outside, true);
      layer.removeEventListener('keydown', inside);
    };
  }, [on]);
}

// --- tour --------------------------------------------------------------------------------------------------------

function stepDone(step: TourStep | undefined, ctx: TourCtx): boolean {
  return !!step?.task && step.task.done(ctx);
}

function routeMatches(step: TourStep, r: Route): boolean {
  if (!step.route) return true;
  if (r.screen !== step.route.screen) return false;
  return Object.entries(step.route.params ?? {}).every(([k, v]) => r.params[k] === v);
}

/** Bring the screen to the step's screen. False when the flow refuses it (the moment has passed). */
function goToStepRoute(step: TourStep): boolean {
  if (!step.route || routeMatches(step, route.peek())) return true;
  const target = step.route.screen;
  // a flow screen under a side screen: close the side screen
  const shown = target === PHASE_SCREEN[phase.peek()] && route.peek().screen !== target ? back() : navigate(target, step.route.params ?? {});
  return shown === target;
}

function Spotlight({ rect, task }: { rect: Rect | null; task: boolean }) {
  if (!rect) return <div class={`ds-tour__dim ${task ? 'ds-tour__dim--task' : ''}`} data-testid="tutorial-spotlight" data-empty="true" />;
  const r = padRect(rect, SPOT_PAD);
  return (
    <div
      class={`ds-tour__spot ${task ? 'ds-tour__spot--task' : ''}`}
      data-testid="tutorial-spotlight"
      data-rect={`${r.x},${r.y},${r.w},${r.h}`}
      style={{ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }}
    />
  );
}

function CardFrame({ anchor, cardKey, children, testid, width = CARD_W, mode }: { anchor: Rect | null; cardKey: string; children: ComponentChildren; testid: string; width?: number; mode?: string }) {
  const padded = anchor ? padRect(anchor, SPOT_PAD) : null;
  const { ref, place } = usePlacement(padded, cardKey);
  return (
    <div
      ref={ref}
      class="ds-tour__card"
      data-testid={testid}
      data-side={place?.side ?? ''}
      data-mode={mode ?? ''}
      style={{ width: `${width}px`, left: `${place?.left ?? 0}px`, top: `${place?.top ?? 0}px`, visibility: place ? 'visible' : 'hidden' }}
    >
      {children}
    </div>
  );
}

function TourCard({ def, run, step }: { def: TourDef; run: TourRun; step: TourStep }) {
  const isTask = !!step.task;
  const last = nextIndex(def.steps.length, run.step) === null;
  const { rect, covered } = useAnchor(step.anchor, `${def.id}:${step.id}`);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const blocking = !isTask || run.skipPrompt;
  // Back / Esc: the skip prompt; on the prompt, keep going
  useModalLayer(true, {
    onBack: () => () => setSkipPrompt(!tourRun.peek()?.skipPrompt),
    layerRef,
    ...(blocking ? { trapRef: layerRef } : {}),
  });
  useKeyFence(layerRef, blocking);
  // keyboard and pad players land on the card's main button
  useEffect(() => {
    if (!blocking) return;
    const main = layerRef.current?.querySelector<HTMLElement>(run.skipPrompt ? '[data-testid="tutorial-skip-keep"]' : '[data-testid="tutorial-next"]');
    main?.focus({ preventScroll: true });
  }, [run.step, run.skipPrompt, blocking]);

  const next = (): void => {
    const n = nextIndex(def.steps.length, run.step);
    if (n === null) endTour();
    else gotoStep(n);
  };
  const prev = (): void => {
    const ctx = ctxNow();
    gotoStep(prevIndex(def.steps, run.step, (i) => stepDone(def.steps[i], ctx)));
  };
  const hidden = covered && isTask && !run.skipPrompt;
  return (
    <div
      ref={layerRef}
      class={`ds-tour ${blocking ? 'ds-modal ds-tour--block' : 'ds-tour--task'}`}
      role={blocking ? 'dialog' : undefined}
      aria-modal={blocking ? 'true' : undefined}
      aria-label={blocking ? `Tutorial: ${step.title}` : undefined}
      data-testid="tutorial-layer"
      data-tour={def.id}
      data-step={step.id}
      data-index={run.step}
      data-mode={run.skipPrompt ? 'skip' : isTask ? 'task' : 'info'}
      style={hidden ? { visibility: 'hidden' } : undefined}
    >
      <Spotlight rect={rect} task={isTask && !run.skipPrompt} />
      {run.skipPrompt ? (
        <CardFrame anchor={null} cardKey="skip" testid="tutorial-skip-prompt" width={220}>
          <Panel title="Leave the tour?" class="ds-tour__panel">
            <p class="ds-tour__text">Every tour can be replayed from Settings → Tutorial.</p>
            <div class="ds-tour__buttons ds-tour__buttons--stack">
              <Button testid="tutorial-skip-keep" variant="primary" size="small" onClick={() => setSkipPrompt(false)}>
                Keep going
              </Button>
              <Button testid="tutorial-skip-tour" size="small" sound="close" onClick={() => endTour()}>
                Leave this tour
              </Button>
              <Button testid="tutorial-skip-all" size="small" sound="close" onClick={() => endAllTours()}>
                Leave all tours
              </Button>
            </div>
          </Panel>
        </CardFrame>
      ) : (
        <CardFrame anchor={rect} cardKey={`${def.id}:${step.id}`} testid="tutorial-card" mode={isTask ? 'task' : 'info'}>
          <Panel
            title={<span data-testid="tutorial-title">{step.title}</span>}
            class="ds-tour__panel"
            actions={
              <span class="ds-tour__count" data-testid="tutorial-step">
                {stepCounter(run.step, def.steps.length)}
              </span>
            }
          >
            <p class="ds-tour__text">
              <TourText text={step.text} />
            </p>
            {isTask && <p class="ds-tour__todo">Do it, or let the tour show you.</p>}
            <div class="ds-tour__buttons">
              <Button testid="tutorial-skip" size="small" variant="ghost" sound="close" onClick={() => setSkipPrompt(true)}>
                Skip
              </Button>
              <span class="ds-grow" />
              {run.step > 0 && (
                <Button testid="tutorial-back" size="small" sound="close" onClick={prev}>
                  Back
                </Button>
              )}
              {isTask ? (
                <Button testid="tutorial-show-me" size="small" variant="primary" onClick={() => step.task?.showMe()}>
                  Show me
                </Button>
              ) : (
                <Button testid="tutorial-next" size="small" variant="primary" onClick={next}>
                  {last ? 'Done' : 'Next'}
                </Button>
              )}
            </div>
          </Panel>
        </CardFrame>
      )}
    </div>
  );
}

function OfferCard({ def }: { def: TourDef }) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  // the offer must be answered: Back is swallowed
  useModalLayer(true, { onBack: () => undefined, layerRef, trapRef: layerRef });
  useKeyFence(layerRef, true);
  useEffect(() => {
    layerRef.current?.querySelector<HTMLElement>('[data-testid="tutorial-offer-yes"]')?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={layerRef} class="ds-tour ds-modal ds-tour--block" role="dialog" aria-modal="true" aria-label="Tutorial" data-testid="tutorial-layer" data-tour={def.id} data-mode="offer">
      <div class="ds-tour__dim" />
      <CardFrame anchor={null} cardKey="offer" testid="tutorial-offer" width={250}>
        <Panel title="New to the dark?" class="ds-tour__panel">
          <p class="ds-tour__text">
            A short walk through {def.id === 'first_steps' ? 'Gravenhold and your hunter' : def.id === 'into_dark' ? 'the level map' : 'a fight'}: a minute or two, and any step can be left. Later tours meet you at your first map and your first fight.
          </p>
          <div class="ds-tour__buttons">
            <Button testid="tutorial-offer-no" size="small" sound="close" onClick={() => declineOffer()}>
              I know the way
            </Button>
            <span class="ds-grow" />
            <Button testid="tutorial-offer-yes" size="small" variant="primary" onClick={() => acceptOffer()}>
              Show me the way
            </Button>
          </div>
        </Panel>
      </CardFrame>
    </div>
  );
}

function TourHost({ run }: { run: TourRun }) {
  const def = TOURS[run.tour];
  const step = def.steps[run.step];
  const ctx: TourCtx = { screen: route.value.screen, params: route.value.params, state: stateSignal.value };
  const done = !run.offer && stepDone(step, ctx);

  // an info step shows its own screen; a task finished moves on
  useEffect(() => {
    if (run.offer || !step) return;
    if (done) {
      const n = nextIndex(def.steps.length, run.step);
      if (n === null) endTour();
      else gotoStep(n);
      return;
    }
    // a task shows its screen once, when it begins (then the player is free to wander); an info step must have it
    if (!goToStepRoute(step) && !step.task) endTour();
  }, [run.tour, run.step, run.offer, done]);

  // the first fight waits while the tour talks
  useEffect(() => {
    if (run.tour !== 'first_blood') return;
    let pausedHere = false;
    if (!battle.paused.peek() && battle.active) {
      battle.togglePause();
      pausedHere = true;
    }
    return () => {
      if (pausedHere && battle.paused.peek() && battle.active) battle.togglePause();
    };
  }, [run.tour]);

  if (!step) return null;
  if (run.offer) return <OfferCard def={def} />;
  if (done) return null;
  return <TourCard key={`${run.tour}:${step.id}:${step.task && !run.skipPrompt ? 'task' : 'block'}`} def={def} run={run} step={step} />;
}

// --- hints -------------------------------------------------------------------------------------------------------

function HintCard({ id }: { id: string }) {
  const def = HINTS.find((h) => h.id === id);
  const anchors = def ? def.anchors.find((a) => anchorRect([a])) : undefined;
  const { rect, covered } = useAnchor(anchors ? [anchors] : undefined, `hint:${id}:${anchors ?? ''}`);
  if (!def) return null;
  return (
    <div class="ds-tour ds-tour--hint" data-testid="tutorial-hint-layer" style={covered ? { visibility: 'hidden' } : undefined}>
      <HintPlaced rect={rect} id={def.id} title={def.title} text={def.text} />
    </div>
  );
}

function HintPlaced({ rect, id, title, text }: { rect: Rect | null; id: string; title: string; text: string }) {
  // with no anchor on screen the hint sits at the top of the view, under the HUD strips
  const anchor = rect ?? { x: 0, y: 0, w: 640, h: 24 };
  const { ref, place } = usePlacement(padRect(anchor, SPOT_PAD), `hint:${id}`);
  return (
    <div
      ref={ref}
      class="ds-tour__card ds-tour__hint"
      data-testid="tutorial-hint"
      data-hint={id}
      role="status"
      style={{ width: `${HINT_W}px`, left: `${place?.left ?? 0}px`, top: `${place?.top ?? 0}px`, visibility: place ? 'visible' : 'hidden' }}
    >
      <Panel title={title} variant="dark" class="ds-tour__panel">
        <p class="ds-tour__text">
          <TourText text={text} />
        </p>
        <div class="ds-tour__buttons">
          <Button testid="tutorial-hint-off" size="small" variant="ghost" sound="close" title="No more hints (Settings → Tutorial turns them back on)" onClick={() => setHintsOff(true)}>
            No hints
          </Button>
          <span class="ds-grow" />
          <Button testid="tutorial-hint-ok" size="small" onClick={() => dismissHint()}>
            Got it
          </Button>
        </div>
      </Panel>
    </div>
  );
}

// --- triggers ----------------------------------------------------------------------------------------------------

/** What should come up now: a tour (offered first when it is the player's first) or a hint. Called on a timer. */
export function checkTriggers(): void {
  if (!tutorialEnabled.peek()) {
    if (tourRun.peek()) tourRun.value = null;
    if (activeHint.peek()) activeHint.value = null;
    return;
  }
  if (loadingActive.peek() || otherModalOpen()) return;
  const ctx = ctxNow();
  if (!ctx.state.hero) return;
  const p = settings.peek().tutorial;
  if (!tourRun.peek()) {
    for (const id of TOUR_IDS) {
      if (tourSeen(p, id) || !TOURS[id].startsOn(ctx)) continue;
      startTour(id, { offer: needsOffer(p) && !replayRequested.peek() });
      return;
    }
  }
  if (tourRun.peek()) return;
  const shown = activeHint.peek();
  if (shown) return;
  if (!hintsEnabled.peek()) return;
  const due = dueHint(ctx, (id) => hintSeen(p, id));
  if (due) showHint(due.id);
}

/** The tutorial's layer in the app root. */
export function TutorialLayer() {
  const run = tourRun.value;
  const hint = activeHint.value;
  const enabled = tutorialEnabled.value;
  const busy = loadingActive.value;
  const screen = route.value.screen;
  // tours and hints come up by themselves; a hint leaves with its screen (and comes back if still due)
  useEffect(() => {
    if (!enabled) {
      checkTriggers();
      return;
    }
    const timer = setInterval(checkTriggers, CHECK_MS);
    const soon = setTimeout(checkTriggers, 30);
    return () => {
      clearInterval(timer);
      clearTimeout(soon);
    };
  }, [enabled]);
  useEffect(() => {
    if (activeHint.peek()) activeHint.value = null;
  }, [screen]);
  if (!enabled || busy) return null;
  if (run) return <TourHost run={run} />;
  if (hint && hintsEnabled.value) return <HintCard id={hint} />;
  return null;
}
