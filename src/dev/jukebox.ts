import { audio, meter, MUSIC_TRACKS, SFX_IDS, renderTrack, renderSfx } from '../audio';
const contract = { ready: true, tracks: [...MUSIC_TRACKS], sfx: [...SFX_IDS], renderTrack, renderSfx };
declare global {
  interface Window {
    __jukebox: typeof contract;
  }
}
const pick = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const status = pick('#status'),
  volume = pick<HTMLInputElement>('#volume'),
  intensity = pick<HTMLInputElement>('#intensity');
let intent = 0;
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
  const name = id.replaceAll('_', ' ');
  b.innerHTML = `<span class="number">${String(i + 1).padStart(2, '0')}</span>${name}`;
  if (prefix === 'track') b.setAttribute('aria-pressed', 'false');
  b.onclick = async () => {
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
MUSIC_TRACKS.forEach((id, i) => plate(id, i, '#tracks', 'track', () => audio.playMusic(id)));
SFX_IDS.forEach((id, i) => plate(id, i, '#effects', 'sfx', () => audio.sfx(id)));
pick('#stop').onclick = () => {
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
    const y = m ? 45 + (a[x * 2]! - 128) * 0.9 : 45;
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
