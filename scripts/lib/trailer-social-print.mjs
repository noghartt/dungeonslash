import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ffmpeg, findFfmpeg, mixAudio, openPage } from './trailer-kit.mjs';
import { plans } from './trailer-social.mjs';

const fmt = (n) => (n / 30).toFixed(2);
const labels = {
  eel: 'The Abbey elite',
  allies: 'Company in battle',
  head: 'The Ossuary',
  arm: 'Crimson Cathedral',
  flood: 'Flooded chamber',
  drown: 'Drowning',
  rules: 'Tactics editor',
  pack: 'The Vault',
  sign: 'The Gate',
  march: 'Company in battle',
  abbess: 'Tidebound Abbess',
  line: 'Marching order',
  care: 'Field medicine',
  end: 'Gravenhold',
};
const vopts = ['-c:v', 'libx264', '-threads', '4', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '17'];
const aopts = ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart'];

// Print each piece of letterpress with the fonts actually shipped by the game. The feed
// editions share a masthead. Field notes pair a subject detail with a native game plate;
// the -full edition has just the complete 1080x608 view, for maximum phone legibility.
async function plate(page, { key, s, i, total, height, file, field }) {
  const wide = height === 720,
    portrait = height === 1350;
  const stripY = portrait ? 250 : 206,
    stripH = portrait ? 432 : 288;
  const gameY = field ? stripY + stripH + (portrait ? 50 : 18) : portrait ? 370 : 236;
  await page.setViewport({ width: wide ? 1280 : 1080, height, deviceScaleFactor: 1 });
  const clip = await page.evaluate(
    async ({ wide, portrait, gameY, stripY, stripH, field, key, caption, label, i, total }) => {
      await Promise.all(['76px "Jacquard 24"', '20px "Silkscreen"', '32px "VT323"'].map((f) => document.fonts.load(f)));
      document.querySelector('#print')?.remove();
      const root = document.createElement('div');
      root.id = 'print';
      document.body.append(root);
      root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#0e1015;color:#f5efda;text-align:center;overflow:hidden';
      const box = (x, y, w, h, css = '', text = '') => {
        const e = document.createElement('div');
        root.append(e);
        e.style.cssText = `position:absolute;box-sizing:border-box;left:${x}px;top:${y}px;width:${w}px;height:${h}px;${css}`;
        e.textContent = text;
        return e;
      };
      const sig = 'font:18px/1 Silkscreen;color:#c5ac82;letter-spacing:2px;',
        gothic = 'font-family:"Jacquard 24";color:#f5efda;text-shadow:3px 3px 0 #59191f;';
      const num = String(i + 1).padStart(2, '0');
      if (wide) {
        const el = box(0, 0, 1280, 80, `${gothic}font-size:68px;line-height:78px;white-space:nowrap;`);
        el.textContent = caption;
        el.style.width = 'max-content';
        el.style.padding = '0 24px 0 28px';
        el.style.background = '#100e14';
        el.style.borderLeft = '8px solid #a83432';
        el.style.borderBottom = '2px solid #83694d';
        return { x: 0, y: 0, width: Math.ceil(el.offsetWidth / 2) * 2, height: 80 };
      }
      const H = portrait ? 1350 : 1080;
      const rule = (y) => {
        box(38, y, 1004, 2, 'background:#826647');
        box(526, y - 3, 28, 8, 'background:#bd8c51');
      };
      box(0, 0, 1080, H, 'background:repeating-linear-gradient(135deg,#0c0e13 0px,#0c0e13 8px,#101217 8px,#101217 10px)');
      box(18, 14, 1044, H - 28, 'border:2px solid #564b41');
      box(26, 22, 1028, H - 44, 'border:2px solid #282a2e');
      for (const x of [42, 1008])
        for (const y of [40, H - 76]) {
          box(x, y, 24, 30, 'border:3px solid #967449;transform:rotate(45deg)');
        }
      box(0, field ? (portrait ? 38 : 20) : portrait ? 92 : 35, 1080, 25, sig, 'GRAVENHOLD   /   FIELD NOTES     •     0.5.0');
      box(
        0,
        field ? (portrait ? 70 : 50) : portrait ? 126 : 66,
        1080,
        122,
        gothic + (field ? 'font-size:96px;line-height:104px;' : 'font-size:112px;line-height:118px;'),
        'DungeonSlash',
      );
      box(
        0,
        field ? (portrait ? 182 : 156) : portrait ? 265 : 186,
        1080,
        40,
        'font:28px/30px VT323;letter-spacing:3px;text-transform:uppercase;color:#cfab82;',
        key === 'hook' ? 'Beneath the Drowned Abbey' : 'A company for the descent',
      );
      if (field) {
        rule(stripY - 6);
        rule(stripY + stripH + 4);
        box(216, gameY - 4, 648, 368, 'background:#07080b;border:2px solid #92714f');
        for (const [x, title, value] of [
          [4, 'PLATE', num],
          [868, 'OF', String(total).padStart(2, '0')],
        ]) {
          box(x, gameY + 112, 208, 38, sig, title);
          box(x, gameY + 148, 208, 80, gothic + 'font-size:68px;', value);
        }
      } else {
        rule(gameY - 5);
        rule(gameY + 612);
      }
      const capY = field ? gameY + 360 + (portrait ? 50 : 12) : gameY + 608 + (portrait ? 100 : 38);
      box(0, capY, 1080, 28, sig, field ? label.toUpperCase() : `${num} / ${String(total).padStart(2, '0')}     •     ${label.toUpperCase()}`);
      box(0, capY + 25, 1080, 100, gothic + 'font-size:76px;line-height:94px;', caption);
      rule(H - 74);
      box(0, H - 55, 1080, 27, sig, 'DUNGEONSLASH.NOGHARTT.DEV');
      return null;
    },
    { wide, portrait, gameY, stripY, stripH, field, key, caption: s.caption, label: labels[s.id], i, total },
  );
  await page.screenshot({ path: file, ...(clip ? { clip } : {}), captureBeyondViewport: false });
  return { gameY, stripY, stripH };
}

function normalized(ff, wav) {
  // ffmpeg writes meter output on stderr; use its measured values for the linear pass.
  const cmd = ff[0],
    args = ff.slice(1),
    loud = 'loudnorm=I=-14:TP=-1.6:LRA=8';
  const data = execFileSync(
    '/bin/sh',
    ['-c', 'exec "$@" 2>&1', 'sh', cmd, ...args, '-hide_banner', '-i', wav, '-af', loud + ':print_format=json', '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  const m = JSON.parse(data.slice(data.lastIndexOf('{'), data.lastIndexOf('}') + 1));
  return (
    loud +
    `:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
  );
}
const pickFrames = (cut) => cut.map((s) => s.start + Math.floor(s.frames * 0.55));
function sheet(ff, mp4, moments, w, h) {
  const cols = moments.length > 6 ? 4 : 3;
  ffmpeg(ff, [
    '-i',
    mp4,
    '-vf',
    `select='${moments.map((n) => `eq(n,${n})`).join('+')}',scale=${w}:${h}:flags=area,tile=${cols}x${Math.ceil(moments.length / cols)}:padding=2:color=0x302b2b`,
    '-frames:v',
    '1',
    mp4.replace(/\.mp4$/, '-sheet.png'),
  ]);
}

// Centres are measured in 1280×720 capture coordinates, not atlas coordinates. Make
// a tight study of the actual strike (or the edited rule/item), not a generic centre crop.
function detailFilter(id, h, clean) {
  const [x, y, mag] = {
    head: [328, 215, 3],
    arm: [352, 372, 2],
    eel: [438, 110, 2],
    flood: [410, 204, 2],
    drown: [400, 215, 3],
    march: [352, 234, 4],
    allies: [370, 226, 3],
    abbess: [640, 119, 3],
    rules: [570, 578, 1],
    pack: [645, 265, 1],
    sign: [640, 159, 2],
    line: [234, 319, 2],
    care: [656, 334, 2],
    end: [940, 192, 2],
  }[id];
  const w = 1080 / mag,
    height = Math.floor(h / mag),
    left = Math.max(0, Math.min(1280 - w, Math.round((x - w / 2) / 2) * 2)),
    top = Math.max(0, Math.min(720 - height, Math.round((y - height / 2) / 2) * 2));
  return `${clean ? '[2:v]scale=1280:720:flags=neighbor,' : '[0:v]'}crop=${w}:${height}:${left}:${top},scale=1080:${h}:flags=neighbor,setsar=1[lens]`;
}

export async function printCuts(browser, base, work, out) {
  const ff = findFfmpeg(),
    stamp = join(work, 'plates');
  mkdirSync(stamp, { recursive: true });
  const { page } = await openPage(browser, base, '/?fresh=1&loading=0');
  const copy = [
    'DungeonSlash / 0.5.0. Feed headlines: “Beneath the Drowned Abbey” (hook), “A company for the descent” (company).',
    'Square and portrait: field-note (detail + complete view) and -full (complete view only) versions share caption timings.',
    'Both end cards: DungeonSlash · dungeonslash.noghartt.dev · Play free in your browser.',
  ];
  try {
    for (const [key, cut] of Object.entries(plans)) {
      const frames = cut.at(-1).start + cut.at(-1).frames,
        duration = frames / 30,
        wav = join(work, key + '.wav');
      const clips = cut
        .filter((s) => s.id !== 'end')
        .map((s) => {
          const b = readFileSync(join(work, s.id, 'sound.f32'));
          return {
            at: s.start / 30,
            len: s.frames / 30,
            gain: 1.3,
            sampleRate: 48000,
            data: new Float32Array(
              b.buffer.slice(b.byteOffset, b.byteOffset + Math.min(b.length, Math.ceil((s.frames / 30 + 0.1) * 48000) * 8)),
            ),
          };
        });
      await mixAudio(browser, base, {
        duration,
        music: [{ track: 'dungeon_abbey', at: 0, from: (24 * 60) / 56, levels: [{ at: 0, gain: 0.85 }] }],
        clips,
        sfx: [{ id: 'death_bell', at: cut.at(-1).start / 30, gain: 0.55 }],
        wav,
      });
      const af = `${normalized(ff, wav)},aresample=48000,apad,atrim=end_sample=${frames * 1600}`;
      copy.push(
        `\n${key.toUpperCase()} (${key === 'hook' ? '16:9 master and 1080p, 1:1, 4:5' : '16:9, 4:5'})`,
        ...cut.map((s) => `${fmt(s.start)}–${fmt(s.start + s.frames)}   ${labels[s.id]}   |   ${s.caption}`),
      );
      const aspects = key === 'hook' ? [720, 1080, 1350] : [720, 1350];
      for (const { h, field, suffix } of aspects.flatMap((h) =>
        h === 720
          ? [{ h, field: false, suffix: '' }]
          : [
              { h, field: true, suffix: '' },
              { h, field: false, suffix: '-full' },
            ],
      )) {
        const parts = [];
        for (const [i, s] of cut.entries()) {
          const file = join(stamp, `${key}-${h}${suffix}-${i}.png`),
            part = file.replace('.png', '.mp4');
          parts.push(part);
          const { gameY, stripY, stripH } = await plate(page, { key, s, i, total: cut.length, height: h, file, field });
          const clean = field && ['head', 'arm', 'eel', 'flood', 'drown', 'march', 'allies', 'abbess'].includes(s.id);
          const detail = field ? detailFilter(s.id, stripH, clean) : '';
          for (const prefix of clean ? ['', 'detail-'] : ['']) {
            const last = join(work, s.id, `${prefix}${String(s.frames - 1).padStart(4, '0')}.png`);
            if (!existsSync(last)) throw Error(`Missing last frame ${last}; re-film --shots ${s.id} before printing`);
          }
          const filter =
            h === 720
              ? s.id === 'end'
                ? '[0:v]null[v]'
                : `[0:v][1:v]overlay=(W-w)/2:${['rules', 'sign', 'line', 'care'].includes(s.id) ? 38 : s.id === 'pack' ? 630 : 608}[v]`
              : field
                ? `${detail};[0:v]scale=640:360:flags=neighbor[game];[1:v][lens]overlay=0:${stripY}:shortest=1[canvas];[canvas][game]overlay=220:${gameY}:shortest=1[v]`
                : `[0:v]scale=3840:2160:flags=neighbor,scale=1080:608:flags=area,setsar=1[game];[1:v][game]overlay=0:${gameY}:shortest=1[v]`;
          ffmpeg(ff, [
            '-framerate',
            '30',
            '-i',
            join(work, s.id, '%04d.png'),
            '-loop',
            '1',
            '-framerate',
            '30',
            '-i',
            file,
            ...(clean ? ['-framerate', '30', '-i', join(work, s.id, 'detail-%04d.png')] : []),
            '-filter_complex_threads',
            '2',
            '-filter_complex',
            filter,
            '-map',
            '[v]',
            '-frames:v',
            String(s.frames),
            ...vopts,
            part,
          ]);
        }
        const list = join(stamp, `${key}-${h}${suffix}.txt`);
        writeFileSync(list, parts.map((p) => `file '${p.replaceAll("'", "'\\''")}'`).join('\n'));
        const mp4 = join(out, `${key}-${{ 720: '16x9', 1080: '1x1', 1350: '4x5' }[h]}${suffix}.mp4`);
        ffmpeg(ff, [
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          list,
          '-i',
          wav,
          '-map',
          '0:v',
          '-map',
          '1:a',
          '-c:v',
          'copy',
          '-af',
          af,
          ...aopts,
          mp4,
        ]);
        sheet(ff, mp4, pickFrames(cut), h === 720 ? 320 : 216, h === 720 ? 180 : h / 5);
        if (h === 720 && key === 'hook') {
          const hd = mp4.replace('.mp4', '-1080p.mp4');
          ffmpeg(ff, [
            '-i',
            mp4,
            '-vf',
            'scale=3840:2160:flags=neighbor,scale=1920:1080:flags=area',
            ...vopts,
            '-c:a',
            'copy',
            '-movflags',
            '+faststart',
            hd,
          ]);
          sheet(ff, hd, pickFrames(cut), 320, 180);
        }
      }
    }
  } finally {
    await page.close();
  }
  const loop = join(out, 'best-moment-loop.mp4'),
    gif = loop.replace('.mp4', '.gif');
  const sample = join(work, 'loop.wav');
  await mixAudio(browser, base, {
    duration: 5,
    music: [{ track: 'dungeon_abbey', at: 0, from: 0, levels: [{ at: 0, gain: 0.8 }] }],
    clips: [],
    sfx: [{ id: 'dismember', at: 0.48, gain: 0.9 }],
    fadeOut: 0.25,
    wav: sample,
  });
  ffmpeg(ff, [
    '-framerate',
    '30',
    '-i',
    join(work, 'head', '%04d.png'),
    '-i',
    sample,
    '-filter_complex',
    '[0:v]trim=end_frame=76,split[a][b];[b]reverse,trim=start_frame=1:end_frame=75,setpts=PTS-STARTPTS[r];[a][r]concat=n=2:v=1:a=0[v]',
    '-map',
    '[v]',
    '-map',
    '1:a',
    ...vopts,
    '-af',
    normalized(ff, sample),
    ...aopts,
    loop,
  ]);
  ffmpeg(ff, [
    '-i',
    loop,
    '-vf',
    'fps=12,scale=640:360:flags=neighbor,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none',
    '-loop',
    '0',
    gif,
  ]);
  sheet(ff, loop, [0, 18, 36, 74, 109, 146], 320, 180);
  copy.push('\nBEST MOMENT LOOP (MP4 and GIF)', '0.00–5.00   The Ossuary: a ghoul loses its head; forward and reverse. No caption.');
  writeFileSync(join(out, 'cuts-captions.txt'), copy.join('\n') + '\n');
}
