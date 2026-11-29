import { audio, meter, MUSIC_TRACKS, SFX_IDS, renderTrack, renderSfx } from '../audio';
import { audition } from './jukebox/audition';
import { scores } from '../audio/score';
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
function plate(id: string, i: number, section: string, prefix: string, play: () => void) {
  const b = document.createElement('button');
  b.dataset.testid = prefix + '-' + id;
  const name = id.replace(/^sfx_/, '').replaceAll('_', ' ');
  b.innerHTML = `<span class="number">${String(i + 1).padStart(2, '0')}</span>${name}`;
  if (prefix === 'track') b.setAttribute('aria-pressed', 'false');
  b.onclick = async () => {
    endDemo();
    const token = ++intent;
    status.textContent = 'Opening bellows…';
    try {
      await audio.init();
      if (token !== intent) return;
      levels();
      play();
      if (prefix === 'track') selected(b);
      status.textContent = name;
    } catch (err) {
      status.textContent = 'Audio unavailable';
      console.error(err);
    }
  };
  pick(section).append(b);
}
function markers(id: (typeof MUSIC_TRACKS)[number]) {
  const s = scores[id];
  pick('#markers').textContent =
    `${s.bpm} bpm · ${Math.round(contract.loopSeconds[id]!)} s loop · ` +
    s.sections.map((section) => `${section.bar + 1}. ${section.name}`).join('   /   ');
}
markers('title');
MUSIC_TRACKS.forEach((id, i) =>
  plate(id, i, '#tracks', 'track', () => {
    audio.playMusic(id);
    markers(id);
  }),
);
SFX_IDS.forEach((id, i) => plate(id, i, '#effects', 'sfx', () => audio.sfx(id)));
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
