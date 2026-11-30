// The v2 listening desk of /jukebox.html (ADR 0037): every id that has generated files, each take on its own
// button, a loop-seam audition for tracks, and a keep / reject verdict per take collected as JSON to copy.
//
// `?pack=fixture` swaps in the tiny fixture pack of `./fixture` (synthesized test tones, not the game's sound):
// the e2e check of the v2 path runs on it whatever `assets/v2/audio` holds.
import { audioPack, auditionSeam, audio, playTake, setAudioPack, type SfxId, type TrackId } from '../../audio';
import { audioPackPath, buildAudioPack } from '../../audio/pack';

type Verdict = 'keep' | 'reject';
interface Verdicts {
  music: Record<string, { verdict?: Verdict; note?: string }>;
  sfx: Record<string, { takes: Record<string, Verdict>; note?: string }>;
}
const KEY = 'ds.jukebox.verdicts';

export function useFixturePack() {
  const index = import.meta.glob<string>('./fixture/audio.json', { eager: true, query: '?raw', import: 'default' });
  const oggs = import.meta.glob<string>('./fixture/**/*.ogg', { eager: true, query: '?url', import: 'default' });
  const files = new Map(Object.entries(oggs).map(([k, url]) => [audioPackPath(k.replace(/^\.\/fixture\//, '')), url]));
  setAudioPack(buildAudioPack(Object.values(index)[0], files));
}

function load(): Verdicts {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Verdicts;
    if (v && typeof v === 'object' && v.music && v.sfx) return v;
  } catch {
    // none yet
  }
  return { music: {}, sfx: {} };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
};

/**
 * Fill `root` with the desk. `run(play)` wraps a play in the jukebox's gesture handling (init, levels, status).
 */
export function takesDesk(root: HTMLElement, out: HTMLTextAreaElement, run: (label: string, play: () => unknown) => void) {
  const verdicts = load();
  const pack = audioPack();
  const publish = () => {
    // only what was judged or noted
    const shown = {
      music: Object.fromEntries(Object.entries(verdicts.music).filter(([, e]) => e.verdict || e.note)),
      sfx: Object.fromEntries(Object.entries(verdicts.sfx).filter(([, e]) => Object.keys(e.takes).length || e.note)),
    };
    out.value = JSON.stringify(shown, null, 1);
    localStorage.setItem(KEY, JSON.stringify(verdicts));
  };
  const judge = (current: () => Verdict | undefined, set: (v: Verdict | undefined) => void, testid: string) => {
    const box = el('span', { className: 'verdict' });
    const draw = () => box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === current())));
    for (const v of ['keep', 'reject'] as const) {
      const b = el('button', { className: v, title: v }, v === 'keep' ? '✓' : '✗');
      b.dataset.v = v;
      b.dataset.testid = `${testid}-${v}`;
      b.onclick = () => {
        set(current() === v ? undefined : v);
        draw();
        publish();
      };
      box.append(b);
    }
    draw();
    return box;
  };
  const note = (value: string | undefined, set: (v: string) => void) => {
    const i = el('input', { type: 'text', placeholder: 'note', value: value ?? '', className: 'note' });
    i.oninput = () => {
      set(i.value);
      publish();
    };
    return i;
  };
  if (!pack.music.size && !pack.sfx.size)
    root.append(el('p', {}, 'No generated files in this build (assets/v2/audio/audio.json is absent or empty): everything plays the synth. ', el('a', { href: '?pack=fixture' }, 'Try the fixture pack.')));
  for (const [id, t] of pack.music) {
    const row = el('div', { className: 'take-row' });
    row.dataset.testid = `v2-track-${id}`;
    const entry = (verdicts.music[id] ??= {});
    const play = el('button', {}, '▶ play');
    play.dataset.testid = `v2-play-${id}`;
    play.onclick = () => run(`${id} · v2`, () => {
      audio.setSoundSet('v2');
      audio.playMusic(id as TrackId, { fadeMs: 300 });
    });
    const seam = el('button', { title: `the last 4 s before the end into the first 4 s after loopStart (${t.loopStart.toFixed(2)} s)` }, '⟲ seam');
    seam.dataset.testid = `v2-seam-${id}`;
    seam.onclick = () => run(`${id} · loop seam at ${t.loopStart.toFixed(2)} s`, () => auditionSeam(id as TrackId, 4));
    row.append(el('span', { className: 'take-id' }, id), play, seam, judge(() => entry.verdict, (v) => (v ? (entry.verdict = v) : delete entry.verdict), `v2-verdict-${id}`), note(entry.note, (v) => (entry.note = v)));
    root.append(row);
  }
  for (const [id, s] of pack.sfx) {
    const row = el('div', { className: 'take-row' });
    row.dataset.testid = `v2-sfx-${id}`;
    const entry = (verdicts.sfx[id] ??= { takes: {} });
    row.append(el('span', { className: 'take-id' }, id.replace(/^sfx_/, ''), s.loop ? el('small', {}, ' loop') : ''));
    s.paths.forEach((path, i) => {
      const n = i + 1;
      const b = el('button', { title: path }, `#${n}`);
      b.dataset.testid = `v2-take-${id}-${n}`;
      b.onclick = () => run(`${id} · take ${n}`, () => playTake(id as SfxId, n));
      row.append(b, judge(() => entry.takes[n], (v) => (v ? (entry.takes[n] = v) : delete entry.takes[n]), `v2-verdict-${id}-${n}`));
    });
    row.append(note(entry.note, (v) => (entry.note = v)));
    root.append(row);
  }
  publish();
}
