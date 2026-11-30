/**
 * The loading job runner: runs a list of small asset warm-up steps a few milliseconds at a time so the page keeps
 * painting (the loading screen's candle flickers, the bar moves), and says how far it is through the `loading`
 * signal. While a job runs the app shows the loading screen instead of the current screen (app.tsx) and the stage
 * runs the loading scene (bootstrap.ts).
 *
 * A step that throws is reported and skipped: warming is an optimisation, never a gate — what a step would have
 * made is made on first use instead.
 */
import { computed, signal } from '@preact/signals';

export interface LoadingStep {
  /** what is being made, in the game's voice ("Waking the ghoul") */
  label: string;
  run(): void;
  /**
   * Asynchronous work of the step (assets v2: fetching and decoding the pack's images), started after `run`: the
   * runner waits for it before the next step, and the page paints meanwhile. A rejection is reported and skipped
   * like a throw.
   */
  wait?(): Promise<unknown>;
}

export interface LoadingState {
  /** the big line: where the hunter is going */
  title: string;
  /** a line of flavour under it, changing every few seconds */
  flavour: string;
  /** the current step */
  label: string;
  done: number;
  total: number;
}

export interface LoadingJob {
  title: string;
  steps: readonly LoadingStep[];
  /** picks the flavour lines (the same job shows the same lines) */
  seed?: number;
  /** keep the screen up at least this long, so it reads instead of flashing (default 450 ms) */
  minMs?: number;
  /** made after the screen closes, in the background (`runBackground`), in this order */
  background?: readonly LoadingStep[];
  /**
   * More of the same job, PLANNED WHEN THESE STEPS ARE DONE and run behind the same screen (its steps join the
   * count, its background follows this one's). For work that cannot be listed until an earlier step has finished:
   * the v2 pack's images are fetched and decoded first, and only then is it known which art — and how many cels —
   * the level's warm-up has to make (ADR 0036). Null: nothing more.
   */
  next?: () => LoadingJob | null;
}

export interface LoadingClock {
  now(): number;
  /** give the page a chance to paint */
  pause(): Promise<void>;
  /** ms of steps per slice (default 10: the loading scene still gets its frame) */
  budgetMs?: number;
}

/** What is being loaded; null when nothing is. */
export const loading = signal<LoadingState | null>(null);
/** A loading screen is up. */
export const loadingActive = computed(() => loading.value !== null);

/** Lines for the wait. Short: the pixel font is wide. */
export const LOADING_FLAVOUR: readonly string[] = [
  'The dead keep what they are given.',
  'Trim the wick. The dark is patient.',
  'Count your limbs. Count them again.',
  'What bleeds can be followed.',
  'A lantern is a promise. Oil is the price.',
  'The bells below ring for no one living.',
  'Every stair down was dug by someone who stayed.',
  'Blood dries. The stones remember.',
  'Pray if it steadies the hand.',
  'They were hunters once. Mind the teeth.',
  'Gold is heavy. So is a corpse.',
  'The candle does not judge what it shows.',
];

const FLAVOUR_MS = 2600;

const browserClock: LoadingClock = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  pause: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
};

let queue: Promise<void> = Promise.resolve();
let reportError: (error: unknown) => void = () => undefined;

/** Where step errors go (bootstrap wires `reportError`; kept as a hook so this module has no app imports). */
export function onLoadingError(report: (error: unknown) => void): void {
  reportError = report;
}

async function runJob(job: LoadingJob, clock: LoadingClock): Promise<void> {
  let steps: readonly LoadingStep[] = job.steps;
  let total = steps.length;
  const background: LoadingStep[] = [...(job.background ?? [])];
  let next = job.next;
  const started = clock.now();
  const seed = (job.seed ?? 0) >>> 0;
  const flavourAt = (now: number): string => LOADING_FLAVOUR[(seed + Math.floor((now - started) / FLAVOUR_MS)) % LOADING_FLAVOUR.length]!;
  const budget = clock.budgetMs ?? 10;
  let done = 0;
  const show = (label: string): void => {
    loading.value = { title: job.title, flavour: flavourAt(clock.now()), label, done, total };
  };
  show(steps[0]?.label ?? '');
  await clock.pause();
  for (;;) {
    while (done < total) {
      const sliceStart = clock.now();
      // always at least one step per slice, then as many as fit the budget
      do {
        const step = steps[done]!;
        try {
          step.run();
          if (step.wait) await step.wait();
        } catch (error) {
          reportError(error);
        }
        done += 1;
      } while (done < total && clock.now() - sliceStart < budget);
      show(steps[Math.min(done, total - 1)]?.label ?? '');
      await clock.pause();
    }
    // what could only be planned now that these steps are done (a planner that throws plans nothing)
    if (!next) break;
    let more: LoadingJob | null = null;
    try {
      more = next();
    } catch (error) {
      reportError(error);
    }
    next = more?.next;
    if (!more) continue;
    steps = [...steps, ...more.steps];
    total = steps.length;
    background.push(...(more.background ?? []));
    // the bar learns how much more there is before the first of it runs
    show(steps[Math.min(done, total - 1)]?.label ?? '');
  }
  // a job that had little to do still shows long enough to be read
  const min = job.minMs ?? 450;
  while (clock.now() - started < min) {
    show(steps[total - 1]?.label ?? '');
    await clock.pause();
    if (clock === browserClock) await new Promise<void>((resolve) => setTimeout(resolve, 30));
  }
  loading.value = null;
  if (background.length > 0) void runBackground(background, clock === browserClock ? backgroundClock : clock);
}

/**
 * Run a job behind the loading screen. Jobs asked for while another runs wait their turn (the screen stays up
 * between them). Resolves when this job is done.
 */
export function runLoading(job: LoadingJob, clock: LoadingClock = browserClock): Promise<void> {
  const next = queue.then(() => runJob(job, clock));
  // a failed job must not block the ones after it (runJob does not throw, but be safe)
  queue = next.catch(() => {
    loading.value = null;
  });
  return next;
}

// ---- background work ----------------------------------------------------------------------------------------------

const backlog: LoadingStep[] = [];
let draining: Promise<void> | null = null;

/** Steps waiting to be made in the background. */
export function backgroundPending(): number {
  return backlog.length;
}

/**
 * Make these in the background, a few milliseconds per frame, behind whatever the player is doing: the art a
 * loading screen did not wait for. Nothing depends on it being done (what is not made yet is made on first use);
 * it stands still while a loading screen is up and goes on afterwards. Resolves when the backlog is empty.
 */
export function runBackground(steps: readonly LoadingStep[], clock: LoadingClock = backgroundClock): Promise<void> {
  backlog.push(...steps);
  if (!draining) {
    const run = drain(clock).finally(() => {
      if (draining === run) draining = null;
    });
    draining = run;
  }
  return draining;
}

async function drain(clock: LoadingClock): Promise<void> {
  const budget = clock.budgetMs ?? 5;
  while (backlog.length > 0) {
    await clock.pause();
    if (loading.peek()) continue;
    const start = clock.now();
    do {
      const step = backlog.shift();
      if (!step) break;
      try {
        step.run();
        if (step.wait) await step.wait();
      } catch (error) {
        reportError(error);
      }
    } while (backlog.length > 0 && clock.now() - start < budget);
  }
}

/** Drop what is still waiting (tests; a new game). */
export function clearBackground(): void {
  backlog.length = 0;
}

/** One slice per display frame or so, leaving the frame most of its time. */
const backgroundClock: LoadingClock = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  pause: () => new Promise<void>((resolve) => setTimeout(resolve, 14)),
  budgetMs: 5,
};

/** 0..1 of the job in progress (1 when idle). */
export function loadingProgress(s: LoadingState | null = loading.peek()): number {
  if (!s) return 1;
  return s.total > 0 ? Math.max(0, Math.min(1, s.done / s.total)) : 1;
}
