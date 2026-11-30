#!/usr/bin/env node
// The trailers (docs/media/trailer.mp4, docs/media/trailer-full.mp4) and the README screenshots (docs/media/*.png),
// filmed from the built game.
//
// Deterministic and reproducible: the fights are made in node by the real sim with fixed seeds (the battle
// fixtures of the e2e scenarios), handed to the game with `__ds.loadState`, and filmed frame by frame on a virtual
// clock (scripts/lib/capture.mjs): every frame is the game stepped exactly 1/30 s. The game's own sound is filmed
// with it (its AudioContext is an offline one on the same clock); the score is the game's own tracks
// (`renderTrack`), cut on their beats. ffmpeg muxes H.264 (yuv420p, high, faststart) + AAC.
// The machinery is scripts/lib/trailer-kit.mjs; the full cut (how the game plays: the village, the grid inventory,
// tactics, the map, fights, the body, extraction) is scripts/lib/trailer-full.mjs.
//
//   pnpm build && pnpm trailer                      # trailer.mp4, trailer-poster.png, trailer.gif, README stills
//   pnpm trailer --shots decap,boss --no-mux        # re-film some shots only (frames in artifacts/trailer)
//   pnpm trailer --only stills                      # README screenshots only
//   pnpm trailer --cut full                         # trailer-full.mp4 + trailer-full-poster.png (~26 s)
//   pnpm trailer --cut full --shots vault,tactics   # re-film some shots of the full cut (frames in artifacts/trailer-full)
//   pnpm trailer --cut v2 --out <dir>               # the painted-art (assets v2) cut for the feeds, ~30 s (scripts/lib/trailer-v2.mjs)
//
// Env: CHROME_PATH (Chrome), FFMPEG (ffmpeg binary; else `ffmpeg` on PATH, else `nix shell nixpkgs#ffmpeg`).
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { launchBrowser } from './lib/browser.mjs';
import { resolveBase } from './lib/server.mjs';
import { buildFight } from './scenarios/battle-lib/fixture.mjs';
import { FIGHTS } from './lib/trailer-fights.mjs';
import { encodeMp4, ffmpeg, filmCard, filmFight, findFfmpeg, mixAudio, sequence, shootCatalog } from './lib/trailer-kit.mjs';

const { values } = parseCli(
  {
    url: { type: 'string', description: 'base URL of a running server (default: vite preview of dist/)' },
    cut: { type: 'string', default: 'short', description: '"short" (13 s, fights), "full" (~26 s, how the game plays), "walkthrough" (~72 s, 0.5.0, artifacts/social), "social" (feed cuts, artifacts/social) or "v2" (~30 s, the painted art and the generated score, artifacts/trailer-v2)' },
    out: { type: 'string', default: 'docs/media', description: 'where the trailer, poster, GIF and stills go' },
    work: { type: 'string', description: 'frames and intermediate audio (default artifacts/trailer, artifacts/trailer-full)' },
    only: { type: 'string', description: '"video" or "stills" ("mux" for the walkthrough and v2 cuts: mix and encode what is filmed)' },
    shots: { type: 'string', description: 'comma-separated shot ids to (re)film (no stills); the others reuse their frames and sound' },
    'no-mux': { type: 'boolean', description: 'film only, do not mix or encode' },
    'no-gif': { type: 'boolean', description: 'skip the README GIF preview' },
    copy: { type: 'string', description: 'also copy the trailer here' },
  },
  process.argv.slice(2),
  'Usage: trailer.mjs [--cut short|full|walkthrough|social|v2] [--shots id,…] [--only video|stills|mux] [--no-mux]',
);

if (values.cut === 'walkthrough') {
  const { runWalkthrough } = await import('./lib/trailer-walkthrough.mjs');
  process.exitCode = await runWalkthrough(values);
} else if (values.cut === 'full') {
  const { runFullCut } = await import('./lib/trailer-full.mjs');
  process.exitCode = await runFullCut(values);
} else if (values.cut === 'social') {
  const { runSocial } = await import('./lib/trailer-social.mjs');
  process.exitCode = await runSocial(values);
} else if (values.cut === 'v2') {
  const { runV2Cut } = await import('./lib/trailer-v2.mjs');
  process.exitCode = await runV2Cut(values);
} else if (values.cut !== 'short') {
  console.error(`trailer: unknown cut "${values.cut}" (short | full | walkthrough | social | v2)`);
  process.exitCode = 2;
} else {
  await shortCut();
}

async function shortCut() {
  // ---- the score and the cut ---------------------------------------------------------------------------------------

  const FPS = 30;
  /** The boss track (src/audio/combat.ts `boss`): 114 bpm, 4/4. The trailer starts on the second beat of bar 23, which
   * closes "Kneel" with a drum fill; bar 24 opens "Dies sanguinis" on a bell — the first fight lands there. */
  const MUSIC = { track: 'boss', bpm: 114, fromBeat: 23 * 4 + 1, gain: 0.8 };
  const BEAT = 60 / MUSIC.bpm;
  const beatFrame = (b) => Math.round(b * BEAT * FPS);

  /**
   * The cut (fights of scripts/lib/trailer-fights.mjs), in beats of the score. Fight shots start on fight frame `at`; `dipIn` / `dipOut` dip that many frames
   * to black; `sfx` are extra cues of the game's own bank at seconds into the shot.
   */
  const CUT = [
    { id: 'title', beats: 3, card: 'title', music: 0.85, sfx: [{ id: 'torch_ignite', at: 0.25, gain: 0.7 }] },
    { id: 'decap', beats: 2, fight: 'ossuary', at: 765 },
    { id: 'ember', beats: 2, fight: 'ember', at: 43 },
    { id: 'cleaver', beats: 2, fight: 'cathedral', at: 203 },
    { id: 'shovel', beats: 2, fight: 'elite', at: 186, dipOut: 3 },
    { id: 'boss', beats: 4, fight: 'boss', at: 650, dipIn: 2 },
    { id: 'dark', beats: 2, fight: 'dark', at: 524 },
    { id: 'doll', beats: 2, card: 'equipment', music: 0.7, sfx: [{ id: 'item_equip', at: 0.02, gain: 0.9 }] },
    { id: 'end', beats: 4, card: 'end', tail: 0.75, fadeOut: 14, music: 0.85, sfx: [{ id: 'death_bell', at: 0, gain: 0.55 }] },
  ];
  /** Level of the score under a fight shot (the fight's own sound carries it) and of the fight's sound. */
  const FIGHT_MUSIC = 0.5;
  const FIGHT_SFX = 1.35;

  /** README screenshots: a fight frame, a card or a /fp-catalog.html asset (at `scale`), saved as docs/media/<name>.png. */
  const STILLS = [
    { name: 'bestiary', catalog: 'actors/bestiary_rank4', scale: 2 },
    { name: 'shot-ossuary-decapitation', fight: 'ossuary', at: 777 },
    { name: 'shot-ember-volley', fight: 'ember', at: 52 },
    { name: 'shot-cathedral-cleaver', fight: 'cathedral', at: 218 },
    { name: 'shot-bone-warden', fight: 'boss', at: 732 },
    { name: 'shot-deaths-door', fight: 'dark', at: 536 },
    { name: 'shot-equipment', card: 'equipment', at: 0 },
    { name: 'shot-title', card: 'title-screen', at: 0 },
    { name: 'trailer-poster', fight: 'boss', at: 761, overlay: 'poster' },
  ];

  // ---- plan ---------------------------------------------------------------------------------------------------------

  const root = process.cwd();
  const outDir = resolve(values.out);
  const workDir = resolve(values.work ?? 'artifacts/trailer');
  const doVideo = values.only !== 'stills';
  // `--shots` re-films those shots only (no stills) unless `--only stills` asks for the stills
  const doStills = values.only === 'stills' || (!values.only && !values.shots);
  const onlyShots = values.shots ? new Set(values.shots.split(',').map((s) => s.trim())) : null;

  let beat = 0;
  const shots = CUT.map((s) => {
    const start = beatFrame(beat);
    beat += s.beats;
    const frames = beatFrame(beat) - start + Math.round((s.tail ?? 0) * FPS);
    return { ...s, start, frames };
  });
  const totalFrames = shots.reduce((n, s) => n + s.frames, 0);
  const durationS = totalFrames / FPS;
  const film = (s) => doVideo && (!onlyShots || onlyShots.has(s.id));

  const log = (...a) => console.log(...a);
  const frameDir = (id) => join(workDir, 'frames', id);

  // ---- main ---------------------------------------------------------------------------------------------------------

  const kb = (p) => `${(statSync(p).size / 1024).toFixed(0)} KB`;

  let base;
  let browser;
  try {
    mkdirSync(outDir, { recursive: true });
    mkdirSync(workDir, { recursive: true });
    log(`cut: ${shots.length} shots, ${totalFrames} frames, ${durationS.toFixed(2)} s at ${FPS} fps (${MUSIC.track} ${MUSIC.bpm} bpm from beat ${MUSIC.fromBeat})`);
    for (const s of shots) log(`  ${s.id.padEnd(8)} ${(s.start / FPS).toFixed(2).padStart(5)} s  ${String(s.frames).padStart(3)} frames  ${s.fight ? `${s.fight} from frame ${s.at}` : `card ${s.card}`}`);

    // what each source must give: frames of shots being filmed, stills
    const jobs = new Map();
    const want = (key, w) => (jobs.get(key) ?? jobs.set(key, []).get(key)).push(w);
    for (const s of shots) {
      if (!film(s)) continue;
      rmSync(frameDir(s.id), { recursive: true, force: true });
      mkdirSync(frameDir(s.id), { recursive: true });
      want(s.fight ? `fight:${s.fight}` : `card:${s.card}`, { shot: s, at: s.at ?? 0, frames: s.frames });
    }
    if (doStills) for (const st of STILLS) want(st.fight ? `fight:${st.fight}` : st.catalog ? `catalog:${st.catalog.split('/')[0]}` : `card:${st.card}`, { still: st.name, at: st.at, overlay: st.overlay, asset: st.catalog, scale: st.scale });

    base = await resolveBase(values.url, root);
    browser = await launchBrowser({ width: 1280, height: 720 });
    const clipAudio = {};
    for (const [key, wanted] of jobs) {
      const [kind, id] = key.split(':');
      const t0 = Date.now();
      if (kind === 'fight') {
        const spec = FIGHTS[id];
        const fight = await buildFight({ ...spec.fight, name: 'Aldric' });
        const audio = await filmFight(browser, base, { key: id, spec, fight, wanted, fps: FPS, frameDir, outDir, log });
        Object.assign(clipAudio, audio);
        log(`filmed ${id} (fight seed ${fight.fightSeed}, ${fight.final.outcome} in ${fight.final.turns} turns) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      } else if (kind === 'catalog') {
        await shootCatalog(browser, base, id, wanted, { outDir, log });
      } else {
        await filmCard(browser, base, id, wanted, { fps: FPS, frameDir, outDir, log });
        log(`filmed card ${id} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      }
    }

    if (doVideo && !values['no-mux']) {
      // the filmed sound of shots not re-filmed this time is kept from the last full run
      const audioDir = join(workDir, 'audio');
      mkdirSync(audioDir, { recursive: true });
      for (const [id, a] of Object.entries(clipAudio)) writeFileSync(join(audioDir, `${id}.f32`), Buffer.concat([Buffer.from(Uint32Array.of(a.sampleRate).buffer), Buffer.from(a.data.buffer)]));
      for (const s of shots) {
        if (!s.fight || clipAudio[s.id]) continue;
        const p = join(audioDir, `${s.id}.f32`);
        if (!existsSync(p)) continue;
        const buf = readFileSync(p);
        clipAudio[s.id] = { sampleRate: buf.readUInt32LE(0), channels: 2, data: new Float32Array(buf.buffer.slice(buf.byteOffset + 4, buf.byteOffset + buf.length)) };
      }
      const startOf = (s) => s.start / FPS;
      const wav = await mixAudio(browser, base, {
        duration: durationS,
        music: [{ track: MUSIC.track, from: MUSIC.fromBeat * BEAT, at: 0, levels: shots.map((s) => ({ at: startOf(s), gain: s.music ?? (s.fight ? FIGHT_MUSIC : MUSIC.gain) })) }],
        clips: shots.filter((s) => clipAudio[s.id]).map((s) => ({ at: startOf(s), len: s.frames / FPS, gain: s.sfxGain ?? FIGHT_SFX, ...clipAudio[s.id] })),
        sfx: shots.flatMap((s) => (s.sfx ?? []).map((x) => ({ ...x, at: startOf(s) + x.at }))),
        fadeOut: 0.9,
        wav: join(workDir, 'mix.wav'),
        log,
      });
      const ff = findFfmpeg();
      const seq = sequence(shots, frameDir, join(workDir, 'seq'));
      const mp4 = join(outDir, 'trailer.mp4');
      encodeMp4(ff, { seq, wav, fps: FPS, mp4 });
      log(`trailer: ${mp4} (${kb(mp4)})`);
      if (!values['no-gif']) {
        // README preview: native 640×360 (every game pixel once), 15 fps, one palette
        const gif = join(outDir, 'trailer.gif');
        ffmpeg(ff, ['-framerate', String(FPS), '-i', join(seq, '%05d.png'), '-vf', 'fps=12,scale=640:360:flags=neighbor,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', gif]);
        log(`gif: ${gif} (${kb(gif)})`);
      }
      if (values.copy) {
        mkdirSync(resolve(values.copy, '..'), { recursive: true });
        copyFileSync(mp4, resolve(values.copy));
        log(`copied to ${resolve(values.copy)}`);
      }
    }
    if (doStills) for (const st of STILLS) log(`  ${join(outDir, st.name + '.png')} (${kb(join(outDir, st.name + '.png'))})`);
  } catch (e) {
    console.error(`trailer: ${e.stack ?? e.message}`);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    await base?.close();
  }
}
