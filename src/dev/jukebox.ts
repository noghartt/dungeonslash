import { audio, audioPack, audioV2Status, auditionSeam, meter, MUSIC_TRACKS, playTake, SFX_IDS, renderTrack, renderSfx, soundSetInUse, type SoundSet } from '../audio';
import { audition } from './jukebox/audition';
import { takesDesk, useFixturePack } from './jukebox/takes';
import { scores } from '../audio/score';
// audio v2 (ADR 0037): `?pack=fixture` plays the fixture pack of ./jukebox/fixture; `?sound=legacy|v2` the set
const query = new URLSearchParams(location.search);
if (query.get('pack') === 'fixture') useFixturePack();
const soundParam = query.get('sound');
if (soundParam === 'legacy' || soundParam === 'v2') audio.setSoundSet(soundParam);
const times = (intro: boolean) =>
  Object.fromEntries(
    MUSIC_TRACKS.map((id) => {
      const s = scores[id];
      return [id, ((intro ? s.loop : s.end - s.loop) * 60) / s.bpm];
    }),
  );
const contract = {
  ready: true,
  tracks: [...MUSIC_TRACKS],
  sfx: [...SFX_IDS],
  loopSeconds: times(false),
  introSeconds: times(true),
  renderTrack,
  renderSfx,
  /** audio v2: what the engine did, the ids with files, and the auditions of the listening desk */
  v2: audioV2Status,
  v2Ids: () => ({ music: [...audioPack().music.keys()], sfx: [...audioPack().sfx.keys()] }),
  setSoundSet: (set: SoundSet) => {
    audio.setSoundSet(set);
    sets();
  },
  playTake,
  auditionSeam,
  /** RMS of what the master bus outputs right now (0 = silence): proof that something sounds */
  level: () => {
    const m = meter();
    if (!m) return 0;
    const a = new Float32Array(m.fftSize);
    m.getFloatTimeDomainData(a);
    return Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  },
};
declare global {
  interface Window {
    __jukebox: typeof contract;
  }
}
const pick = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const status = pick('#status'),
  volume = pick<HTMLInputElement>('#volume'),
  intensity = pick<HTMLInputElement>('#intensity');
let intent = 0,
  cancelDemo: (() => void) | undefined;
function endDemo() {
  if (cancelDemo) {
    cancelDemo();
    cancelDemo = undefined;
    audio.stopMusic();
    pick('#trace').textContent = 'Rehearsal stopped';
  }
}
pick('#audition').onclick = async () => {
  endDemo();
  const token = ++intent;
  try {
    await audio.init();
    if (token !== intent) return;
    levels();
    selected(pick('[data-testid="track-boss"]'));
    markers('boss');
    status.textContent = 'Director';
    cancelDemo = audition(
      (s) => (pick('#trace').textContent = s),
      () => {
        cancelDemo = undefined;
        markers('victory');
        selected(pick('[data-testid="track-victory"]'));
        status.textContent = 'Victory';
      },
    );
  } catch (err) {
    status.textContent = 'Audio unavailable';
    console.error(err);
  }
};
const levels = () => {
  audio.setVolume('master', volume.valueAsNumber / 100);
  audio.setIntensity(intensity.valueAsNumber / 100);
};
volume.oninput = intensity.oninput = levels;
function selected(b?: HTMLButtonElement) {
  document.querySelectorAll('#tracks button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}
/** A click: open the context (a gesture), set the levels, play; the status line says what sounds. */
async function go(label: string, play: () => unknown, after?: () => void) {
  endDemo();
  const token = ++intent;
  status.textContent = 'Opening bellows…';
  try {
    await audio.init();
    if (token !== intent) return;
    levels();
    await play();
    after?.();
    status.textContent = label;
  } catch (err) {
    status.textContent = 'Audio unavailable';
    console.error(err);
  }
}
function plate(id: string, i: number, section: string, prefix: string, play: () => void, v2: boolean) {
  const b = document.createElement('button');
  b.dataset.testid = prefix + '-' + id;
  const name = id.replace(/^sfx_/, '').replaceAll('_', ' ');
  b.innerHTML = `<span class="number">${String(i + 1).padStart(2, '0')}</span>${name}`;
  if (v2) {
    // this id has generated files: they play under the v2 set
    b.classList.add('has-v2');
    b.title = 'has v2 files';
    b.dataset.v2 = '1';
  }
  if (prefix === 'track') b.setAttribute('aria-pressed', 'false');
  b.onclick = () => go(name, play, prefix === 'track' ? () => selected(b) : undefined);
  pick(section).append(b);
}
/** Synth / v2: which set the plates play (the listening desk below always plays the files). */
function sets() {
  const now = soundSetInUse();
  document.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.set === now)));
}
document.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((b) => {
  b.onclick = () => {
    audio.setSoundSet(b.dataset.set as SoundSet);
    sets();
  };
});
sets();
function markers(id: (typeof MUSIC_TRACKS)[number]) {
  const s = scores[id];
  pick('#markers').textContent =
    `${s.bpm} bpm · ${Math.round(contract.loopSeconds[id]!)} s loop · ` +
    s.sections.map((section) => `${section.bar + 1}. ${section.name}`).join('   /   ') +
    (audioPack().music.has(id) ? `   ·   v2 file loops from ${audioPack().music.get(id)!.loopStart.toFixed(2)} s` : '');
}
markers('title');
const pack = audioPack();
MUSIC_TRACKS.forEach((id, i) =>
  plate(
    id,
    i,
    '#tracks',
    'track',
    () => {
      audio.playMusic(id);
      markers(id);
    },
    pack.music.has(id),
  ),
);
SFX_IDS.forEach((id, i) => plate(id, i, '#effects', 'sfx', () => audio.sfx(id), pack.sfx.has(id)));
pick('#pack').textContent =
  `v2 files: ${pack.music.size}/${MUSIC_TRACKS.length} tracks · ${pack.sfx.size}/${SFX_IDS.length} effects` +
  (query.get('pack') === 'fixture' ? ' · FIXTURE pack (test tones)' : '') +
  (pack.problems.length ? ` · ${pack.problems.length} problems (see console)` : '');
if (pack.problems.length) console.warn('[audio v2]', pack.problems);
const verdicts = pick<HTMLTextAreaElement>('#verdicts');
takesDesk(pick('#takes'), verdicts, (label, play) => void go(label, play));
pick('#copy').onclick = () => {
  verdicts.select();
  void navigator.clipboard?.writeText(verdicts.value).catch(() => undefined);
};
pick('#stop').onclick = () => {
  endDemo();
  intent++;
  audio.stopMusic();
  selected();
  status.textContent = 'Silent';
};
const wave = pick<HTMLCanvasElement>('#wave').getContext('2d')!,
  spec = pick<HTMLCanvasElement>('#spectrum').getContext('2d')!,
  a = new Uint8Array(2048),
  bins = new Uint8Array(1024);
function draw() {
  const m = meter();
  wave.fillStyle = '#161418';
  wave.fillRect(0, 0, 490, 90);
  wave.strokeStyle = '#332a2c';
  wave.beginPath();
  for (let x = 0; x < 490; x += 35) {
    wave.moveTo(x, 0);
    wave.lineTo(x, 90);
  }
  wave.stroke();
  wave.strokeStyle = '#c39e7a';
  wave.beginPath();
  if (m) m.getByteTimeDomainData(a);
  for (let x = 0; x < 490; x++) {
    const y = m ? 45 + (a[x * 2]! - 128) * 0.34 : 45;
    if (x) wave.lineTo(x, y);
    else wave.moveTo(x, y);
  }
  wave.stroke();
  if (m) {
    m.getByteFrequencyData(bins);
    spec.drawImage(spec.canvas, -2, 0);
    for (let y = 0; y < 90; y++) {
      const k = bins[Math.round(2 ** ((89 - y) / 9))] ?? 0;
      spec.fillStyle = `rgb(${22 + k * 0.8},${18 + k * k * 0.002},${22 + k * 0.23})`;
      spec.fillRect(488, y, 2, 1);
    }
  }
  requestAnimationFrame(draw);
}
draw();
window.__jukebox = contract;
