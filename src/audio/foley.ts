import { SFX_IDS, type SfxId } from './ids';
import { env, filter, gain, grit, hiss, random, tone } from './synth';
// Time offsets below are relative to contact: a transient, a body, then the material's response.
function paint(c: OfflineAudioContext, id: SfxId) {
  const d = gain(c, 1, c.destination),
    r = random(733 + SFX_IDS.indexOf(id));
  const large = /bell|boss_roar|spell_|chime|_sting/.test(id),
    ui = id.startsWith('ui_');
  // Bake three damped reflections into each world-space sample. UI stays at the listener's ear.
  if (!ui)
    for (const t of [0.027, 0.041, 0.063]) {
      const delay = c.createDelay();
      delay.delayTime.value = t * (large ? 1.65 : 1);
      d.connect(delay);
      const damp = filter(c, gain(c, large ? 0.18 : 0.087, c.destination), 'lowpass', large ? 2140 : 1570);
      delay.connect(damp);
      damp.connect(gain(c, large ? 0.39 : 0.21, delay));
    }
  let end = 0;
  function ping(
    t: number,
    f: number,
    g: number,
    len: number,
    amp = 0.36,
    w: OscillatorType = 'sine',
    out: AudioNode = d,
    a = 0.002,
  ) {
    tone(c, env(c, out, t, len, amp, a, 0.001, 0.009), t, len + 0.009, f, g, w);
    end = Math.max(end, t + len + 0.013);
  }
  function rub(t: number, f: number, g: number, len: number, amp = 0.75, q = 1, a = 0.002) {
    const e = env(c, d, t, len, amp, a, 0.008, 0.012),
      b = filter(c, e, 'bandpass', f, q);
    b.frequency.setValueAtTime(f, t);
    b.frequency.exponentialRampToValueAtTime(g, t + len);
    hiss(c, b, t, len + 0.012, r());
    end = Math.max(end, t + len + 0.016);
  }
  function metal(t: number, f: number, len: number) {
    [1, 2.71, 4.12].forEach((p, i) => ping(t, f * p, f * p * 0.997, len / (1 + i * 0.4), 0.26 / (i + 1)));
  }
  function wet(t: number, n: number, span: number) {
    for (let i = 0; i < n; i++) {
      const at = t + ((i + r() * 0.75) * span) / n,
        f = 180 + r() * 610;
      ping(at, f, f * 0.33, 0.065 + r() * 0.09, 0.17 + r() * 0.09, 'triangle');
      rub(at, f * 3, f * 0.55, 0.04 + r() * 0.06, 0.62, 2);
    }
  }
  function snap(t: number, n: number) {
    for (let i = 0; i < n; i++) {
      const at = t + i * 0.023 + r() * 0.009;
      rub(at, 3800 + r() * 1900, 530, 0.024, 0.97, 0.9);
      ping(at, 380 + r() * 260, 170, 0.041, 0.25, 'triangle');
    }
  }
  function thud(t: number, f = 142, amp = 0.68) {
    ping(t, f, 38, 0.25, amp);
    rub(t, 720, 100, 0.09, 0.81);
  }
  function cry(f: number, g: number, len: number) {
    const mouth = filter(c, grit(c, d), 'bandpass', 820, 2);
    ping(0, f, g, len, 0.65, 'sawtooth', mouth, 0.035);
    ping(0.01, f * 0.49, g * 0.51, len, 0.21, 'triangle');
    rub(0.03, 1400, 520, len, 0.6, 1, 0.03);
  }
  function chord(f: number, steps: number[], delay: number, len: number) {
    steps.forEach((s, i) => metal(i * delay, f * 2 ** (s / 12), len));
  }
  switch (id) {
    case 'ui_click':
      ping(0, 720, 490, 0.075, 0.23, 'triangle');
      break;
    case 'ui_hover':
      ping(0, 900, 1120, 0.08, 0.14);
      break;
    case 'ui_open':
      chord(280, [0, 7], 0.055, 0.2);
      break;
    case 'ui_close':
      chord(280, [7, 0], 0.048, 0.16);
      break;
    case 'ui_error':
      ping(0, 175, 154, 0.12, 0.28, 'triangle');
      ping(0.105, 145, 115, 0.16, 0.28, 'triangle');
      break;
    case 'item_pickup':
      rub(0, 800, 2000, 0.14);
      metal(0.04, 685, 0.18);
      break;
    case 'item_drop':
      thud(0, 190, 0.4);
      metal(0.03, 347, 0.14);
      break;
    case 'item_rotate':
      rub(0, 2300, 900, 0.13);
      ping(0.07, 510, 380, 0.08);
      break;
    case 'item_equip':
      rub(0, 900, 2700, 0.19);
      metal(0.135, 390, 0.27);
      break;
    case 'coins':
      chord(1000, [0, 4, -2, 7, 2], 0.044, 0.25);
      break;
    case 'purchase':
      chord(700, [0, 3, 7, 12], 0.055, 0.29);
      break;
    case 'sell':
      chord(860, [7, 3, 0], 0.07, 0.28);
      break;
    case 'door_creak':
    case 'chest_open': {
      const l = id === 'door_creak' ? 1 : 0.55;
      for (let i = 0; i < 15; i++) ping((i * l) / 20, 115 + i * 10, 96 + i * 6, 0.088, 0.23, 'sawtooth');
      thud(l, 95, 0.44);
      break;
    }
    case 'sfx_water_drip':
      ping(0, 780, 1430, 0.11, 0.28);
      ping(0.16, 410, 670, 0.13, 0.09);
      break;
    case 'sfx_splash_step':
      thud(0, 90, 0.32);
      rub(0.02, 420, 1900, 0.21, 0.85, 0.6, 0.05);
      wet(0.12, 4, 0.19);
      break;
    case 'sfx_eel_lash':
      rub(0, 330, 2600, 0.18, 1.2, 1.7, 0.09);
      ping(0.14, 1560, 170, 0.11, 0.3, 'triangle');
      wet(0.18, 5, 0.1);
      break;
    case 'sfx_drown_gurgle':
      rub(0, 520, 130, 0.67, 0.7, 2, 0.07);
      for (let i = 0; i < 6; i++) {
        const f = 100 + r() * 140;
        ping(i * 0.09 + r() * 0.03, f, f * 1.75, 0.12, 0.32 - i * 0.035, 'triangle');
      }
      break;
    case 'sfx_tide_bell':
      metal(0, 152, 1.8);
      ping(0.05, 155, 151, 1.6, 0.19, 'sine', d, 0.11);
      rub(0, 790, 210, 0.39, 0.3);
      break;
    case 'footsteps_stone':
      thud(0, 95, 0.42);
      rub(0.015, 1250, 480, 0.12);
      thud(0.34, 109, 0.4);
      break;
    case 'torch_ignite':
      rub(0, 450, 3200, 0.63, 1.2, 0.55, 0.06);
      snap(0.12, 3);
      break;
    case 'torch_crackle':
      for (let i = 0; i < 9; i++) rub(r() * 0.7, 1800 + r() * 1600, 700, 0.02 + r() * 0.08, 0.85);
      break;
    case 'trap_spring':
      metal(0, 610, 0.57);
      snap(0.055, 3);
      thud(0.11);
      break;
    case 'curio_search':
      for (let i = 0; i < 5; i++) rub(i * 0.077, 750 + r() * 1900, 510, 0.13, 0.88);
      break;
    case 'swing_light':
      rub(0, 920, 3400, 0.21, 1.1, 0.62, 0.064);
      break;
    case 'swing_heavy':
      rub(0, 290, 1900, 0.43, 1.5, 0.7, 0.14);
      break;
    case 'hit_flesh':
      thud(0);
      wet(0.024, 4, 0.11);
      break;
    case 'hit_armor':
      thud(0);
      metal(0.006, 241, 0.52);
      break;
    case 'hit_bone':
      thud(0, 180);
      snap(0.012, 3);
      break;
    case 'block_shield':
      thud(0, 90);
      metal(0.013, 171, 0.31);
      break;
    case 'parry':
      metal(0, 870, 0.71);
      rub(0, 2800, 5200, 0.1);
      break;
    case 'crit_hit':
      rub(0, 870, 3200, 0.14);
      thud(0.085, 210);
      snap(0.09, 4);
      wet(0.17, 5, 0.22);
      break;
    case 'gunshot':
      rub(0, 4200, 210, 0.37, 1.7, 0.38);
      ping(0, 180, 34, 0.35, 0.81, 'triangle');
      rub(0.13, 1300, 350, 0.36, 0.49);
      break;
    case 'reload':
      metal(0, 570, 0.11);
      rub(0.13, 700, 2300, 0.26);
      metal(0.37, 380, 0.12);
      break;
    case 'blood_splatter':
      thud(0, 165, 0.34);
      rub(0.055, 2200, 680, 0.22, 0.9, 1.8);
      wet(0.29, 5, 0.31);
      wet(0, 13, 0.44);
      rub(0, 980, 420, 0.29, 0.9);
      break;
    case 'gore_squelch':
      ping(0, 245, 83, 0.15, 0.54, 'triangle');
      rub(0.27, 1400, 330, 0.23, 1.03, 2.6);
      rub(0, 290, 930, 0.34, 1.3, 3, 0.085);
      wet(0.08, 7, 0.32);
      ping(0.1, 133, 57, 0.31, 0.47, 'sawtooth', filter(c, d, 'lowpass', 700));
      break;
    case 'dismember':
      rub(0, 640, 2600, 0.21, 1, 0.7, 0.07);
      thud(0.16);
      metal(0.151, 201, 0.14);
      rub(0.21, 1900, 280, 0.37, 1.15, 1.6);
      snap(0.18, 5);
      wet(0.22, 9, 0.43);
      break;
    case 'bone_crunch':
      thud(0, 198);
      snap(0.025, 9);
      rub(0.13, 1500, 400, 0.23, 0.85);
      wet(0.27, 4, 0.12);
      break;
    case 'decapitate':
      rub(0, 770, 3300, 0.19, 1, 0.7, 0.06);
      metal(0.12, 585, 0.17);
      snap(0.13, 2);
      wet(0.145, 12, 0.45);
      thud(0.58, 103);
      break;
    case 'hero_pain':
      cry(178, 96, 0.42);
      break;
    case 'hero_death':
      cry(164, 53, 1.15);
      thud(0.85, 97);
      break;
    case 'monster_growl':
      cry(75, 48, 0.89);
      break;
    case 'monster_screech':
      cry(612, 1280, 0.61);
      break;
    case 'skeleton_rattle':
      for (let i = 0; i < 6; i++) snap(i * 0.073, 1);
      break;
    case 'rat_squeal':
      cry(1200, 1670, 0.17);
      ping(0.15, 1540, 710, 0.15, 0.24, 'triangle');
      break;
    case 'spell_fire':
      rub(0, 410, 3200, 0.69, 1.6, 0.48, 0.12);
      thud(0.39, 110);
      break;
    case 'spell_frost':
      chord(1270, [0, 7, 13, 12, 5], 0.07, 0.69);
      rub(0, 3400, 7400, 0.48);
      break;
    case 'spell_shock':
      for (let i = 0; i < 5; i++) {
        rub(i * 0.047, 6600, 1200, 0.066, 1.1);
        ping(i * 0.047, 590, 73, 0.075, 0.28, 'sawtooth');
      }
      break;
    case 'spell_holy':
      chord(450, [0, 7, 12, 16], 0.115, 1.1);
      break;
    case 'spell_blood':
      wet(0, 11, 0.39);
      cry(118, 61, 0.51);
      break;
    case 'spell_occult':
      cry(83, 165, 0.75);
      chord(260, [0, 1, 6], 0.15, 0.68);
      break;
    case 'heal':
      chord(390, [0, 4, 7], 0.086, 0.69);
      break;
    case 'buff':
      chord(330, [0, 7, 14], 0.09, 0.7);
      break;
    case 'debuff':
      chord(260, [6, 1, 0], 0.12, 0.47);
      break;
    case 'stress_heartbeat':
      thud(0, 90);
      thud(0.19, 79, 0.47);
      break;
    case 'affliction_sting':
      chord(214, [0, 1, 6, 13], 0.03, 1.2);
      break;
    case 'virtue_chime':
      chord(530, [0, 7, 12, 19], 0.095, 1.1);
      break;
    case 'deaths_door':
      thud(0, 88);
      thud(0.25, 74);
      metal(0.45, 137, 1.6);
      break;
    case 'death_bell':
      metal(0, 110, 2.7);
      break;
    case 'level_up':
      chord(392, [0, 3, 7, 12, 15], 0.1, 0.74);
      break;
    case 'boss_roar':
      cry(51, 88, 1.35);
      rub(0.22, 650, 170, 1.2, 1.45);
      break;
    case 'victory_sting':
      chord(294, [0, 7, 12, 16, 19], 0.13, 1.05);
      break;
    case 'descend':
      chord(196, [12, 7, 3, 0, -5], 0.17, 0.8);
      break;
    default:
      id satisfies never;
  }
  return end + (ui ? 0 : large ? 0.64 : 0.23);
}
const samples = new Map<SfxId, Promise<AudioBuffer>>();
export function sample(id: SfxId) {
  let cached = samples.get(id);
  if (!cached) {
    cached = (async () => {
      const c = new OfflineAudioContext(1, 32000 * 4, 32000),
        end = paint(c, id);
      const b = await c.startRendering(),
        dry = b.getChannelData(0);
      let length = Math.ceil(end * b.sampleRate);
      while (length > 1 && Math.abs(dry[length - 1]!) < 0.000065) length--;
      length = Math.min(b.length, length + 96);
      const trim = c.createBuffer(1, length, b.sampleRate),
        out = trim.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(dry[i]!));
      // Premaster tiers: subdued controls, material foley, then foreground combat.
      const ui = id.startsWith('ui_'),
        front =
          /^(hit_|block_|parry|crit_|gunshot|blood_|gore_|dismember|bone_crunch|decapitate|boss_roar)/.test(
            id,
          );
      const target = id === 'ui_hover' ? 0.2 : ui ? 0.31 : front ? 0.95 : 0.65;
      for (let i = 0; i < length; i++) out[i] = (dry[i]! * target) / Math.max(0.001, peak);
      return trim;
    })();
    cached = cached.catch((error) => {
      samples.delete(id);
      throw error;
    });
    samples.set(id, cached);
  }
  return cached;
}
