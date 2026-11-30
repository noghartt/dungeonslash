#!/usr/bin/env python3
"""Write the listening page local/assets-v2/review/audio/index.html (run with /tmp/ppa-venv/bin/python).

Open it through a local server so the loop test can decode files with WebAudio:
  python3 -m http.server -d /Users/noghartt/www/dungeonslash/local/assets-v2 8765
  -> http://localhost:8765/review/audio/
Every shipped file, every looped alternate, every raw music take and every SFX take (processed, and the raw API WAV)
is on the page with its spectrogram, prompt and the reason it was kept or rejected.
"""
import html, json, os, shutil, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HERE, LOCAL, MANIFESTS, PACK, RAW_MUSIC, RAW_SFX, load_json  # noqa: E402

REVIEW = os.path.join(os.path.dirname(LOCAL), 'review', 'audio')  # local/assets-v2/review/audio
PLANS = load_json(os.path.join(HERE, 'music_plans.json'))
SFX = load_json(os.path.join(HERE, 'sfx_prompts.json'))
MUSIC_PICKS = load_json(os.path.join(HERE, 'music_picks.json'))
SFX_PICKS = load_json(os.path.join(HERE, 'sfx_picks.json'))
INDEX = load_json(os.path.join(PACK, 'audio.json'))
E = html.escape

# Where my eyes were least sure: listen to these first.
EARS = {
    'dungeon_abbey': 'seam: the track is low-passed, so the tiny codec difference at the loop point is the only '
                     'content above 8 kHz there (measured: sample step 2x the track\'s p99, RMS flat)',
    'village': 't3 vs t2 was a near coin toss on the spectrograms',
    'dungeon_cathedral': 't2 vs t3 likewise',
    'boss': 'the glue before the loop point has a short stop (a break like the one at 43 s): intended or not?',
    'victory': 'fanfare then a calm 21.6 s loop (loopStart 9.88 s): does the loop feel like victory?',
    'deaths_door': 'a composite: heartbeat take + bell take layered in post (v3 never gave both)',
    'heal': 'the picker kept the soft warm takes and dropped the brightest shimmer (take 2)',
    'chest_open': 'mostly a latch clack; the lid creak is faint',
    'decapitate': 're-rolled; check the swing-chop-thud sequence reads',
    'ui_open': 'open/close pair: rising vs falling should be audible',
    'ui_close': 'open/close pair',
    'swing_light': 'all takes are soft low whooshes: punchy enough?',
}

CSS = """
body{font:13px/1.4 system-ui,sans-serif;background:#141214;color:#ddd;margin:0 24px 80px}
h1,h2,h3{color:#f0d9b5;font-weight:600} h2{border-bottom:1px solid #444;padding-top:16px}
.card{background:#1e1b1e;border:1px solid #333;border-radius:6px;padding:10px 12px;margin:10px 0}
.ship{border-color:#7a5}.alt{border-color:#557}.rej{opacity:.75}
.tag{display:inline-block;padding:0 6px;border-radius:3px;font-size:11px;margin-right:6px}
.t-ship{background:#2d4a22}.t-alt{background:#2a2d4a}.t-rej{background:#4a2222}.t-ear{background:#5a4a12}
img{max-width:100%;display:block;margin:6px 0;border:1px solid #333}
audio{height:28px;vertical-align:middle} code{color:#c9b}
.take{display:inline-block;margin:4px 14px 4px 0;vertical-align:top}
.small{color:#999;font-size:11px} button{background:#333;color:#eee;border:1px solid #555;border-radius:3px;
padding:2px 8px;cursor:pointer} button:hover{background:#444} details{margin:4px 0}
table{border-collapse:collapse} td,th{padding:2px 8px;border-bottom:1px solid #333;text-align:left}
"""

JS = """
let ctx, cur;
async function loopTest(file, loopStart, fromEnd) {
  try {
    ctx = ctx || new AudioContext();
    if (cur) { cur.stop(); cur = null; }
    const buf = await ctx.decodeAudioData(await (await fetch(file)).arrayBuffer());
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true; src.loopStart = loopStart; src.loopEnd = buf.duration;
    src.connect(ctx.destination);
    const at = fromEnd ? Math.max(loopStart, buf.duration - fromEnd) : 0;
    src.start(0, at); cur = src;
    document.getElementById('now').textContent = 'playing ' + file + ' from ' + at.toFixed(2) + ' s (loops at ' +
      buf.duration.toFixed(3) + ' -> ' + loopStart.toFixed(3) + ' s)';
  } catch (e) {
    alert('WebAudio could not load ' + file + ' (' + e + '). Serve the folder over http: ' +
      'python3 -m http.server -d local/assets-v2 8765, then open http://localhost:8765/review/audio/');
  }
}
function stopAll() { if (cur) { cur.stop(); cur = null; } document.querySelectorAll('audio').forEach(a => a.pause());
  document.getElementById('now').textContent = ''; }
document.addEventListener('play', e => { document.querySelectorAll('audio').forEach(a => { if (a !== e.target) a.pause(); }); }, true);
"""


def rel(path):
    return os.path.relpath(path, REVIEW)


def audio(path, label=''):
    if not os.path.exists(path):
        return f'<span class="small">{E(label)} (missing)</span>'
    return f'<span class="take">{E(label)}<br><audio controls preload="none" src="{E(rel(path))}"></audio></span>'


def music_section(out):
    out.append('<h2 id="music">Music (9 tracks)</h2><p>Each track: the shipped file (loops from <code>loopStart</code> '
               'to its end), a WebAudio <b>loop test</b> that plays it exactly as the runtime will (use "from 6 s '
               'before the seam" to hear the loop point), the looped alternates, and every raw take. Swap a pick: '
               'edit <code>scripts/assets/audio/music_picks.json</code>, run <code>build_pack.py</code> (no paid '
               'call).</p>')
    for track in PLANS['tracks']:
        m = load_json(os.path.join(MANIFESTS, 'music', f'{track}.json'))
        sh = m['shipped']
        pick = MUSIC_PICKS[track]
        plan = PLANS['tracks'][track]
        ear = f'<span class="tag t-ear">needs ears: {E(EARS[track])}</span>' if track in EARS else ''
        shipped = os.path.join(LOCAL, 'music', track, f't{sh["take"]}.ogg')
        f = rel(shipped)
        out.append(f'<div class="card ship" id="m-{track}"><h3>{track} {ear}</h3>'
                   f'<p>{E(plan["key"])}, {plan["meter"]}, plan {plan["bpm"]} bpm, measured {sh["bpm"]} bpm; '
                   f'file {sh["seconds"]:.2f} s, loopStart {sh["loopStart"]:.3f} s, loop {sh["loop_seconds"]:.2f} s; '
                   f'{sh["lufs"]} LUFS, true peak {sh["true_peak_db"]} dBTP</p>'
                   f'<p><span class="tag t-ship">shipped: take {sh["take"]}</span>{E(pick["why"])}</p>'
                   f'{audio(shipped, "shipped file (plain player, no loop)")}'
                   f'<button onclick="loopTest(\'{f}\', {sh["loopStart"]}, 0)">loop test from 0</button> '
                   f'<button onclick="loopTest(\'{f}\', {sh["loopStart"]}, 6)">loop test from 6 s before the seam'
                   f'</button> <button onclick="stopAll()">stop</button>'
                   f'<img loading="lazy" src="{E(rel(os.path.join(LOCAL, "work", "music", f"{track}_t{sh["take"]}_full.png")))}">'
                   f'<details><summary>seam (decoded ogg: last 0.5 s | first 0.5 s after loopStart)</summary>'
                   f'<img loading="lazy" src="{E(rel(os.path.join(LOCAL, "work", "music", f"{track}_t{sh["take"]}_seam.png")))}">'
                   f'</details>')
        for alt in pick['alternates']:
            a = os.path.join(LOCAL, 'music', track, f't{alt}.ogg')
            info = load_json(os.path.join(LOCAL, 'work', 'music', f'{track}_t{alt}.json'))
            fa = rel(a)
            out.append(f'<div class="card alt"><span class="tag t-alt">alternate: take {alt} (looped)</span>'
                       f'loopStart {info["loopStart"]:.3f} s, {info["seconds"]:.2f} s, {info["bpm"]} bpm<br>'
                       f'{audio(a, "")}<button onclick="loopTest(\'{fa}\', {info["loopStart"]}, 6)">loop test '
                       f'from 6 s before the seam</button>'
                       f'<img loading="lazy" src="{E(rel(os.path.join(LOCAL, "work", "music", f"{track}_t{alt}_full.png")))}"></div>')
        out.append('<details><summary>raw takes (as generated, before looping) and their plans</summary>')
        for t in m['takes']:
            raw = os.path.join(RAW_MUSIC, track, f't{t["take"]}.wav')
            cond = f', conditioned on the title ({t["conditioning"]})' if t['conditioning'] else ''
            out.append(f'<div class="card {"rej" if t["status"].startswith("rejected") else ""}">'
                       f'take {t["take"]}: seed {t["seed"]}{E(cond)}; <i>{E(t["status"])}</i><br>'
                       f'{audio(raw, "raw")}<img loading="lazy" src="{E(rel(raw[:-4] + ".png"))}"></div>')
        out.append('<pre class="small">' + E(json.dumps(plan['chunks'], indent=1)) + '</pre></details></div>')
    p0 = os.path.join(RAW_MUSIC, 'title_p0.wav')
    out.append(f'<div class="card rej">Extra: <code>title_p0</code>, a first 90 s test from a plain prompt (no plan, '
               f'no seed), not used. {audio(p0, "raw")}</div>')


def sfx_section(out):
    out.append('<h2 id="sfx">Sound effects (63 ids)</h2><p>Kept takes are the shipped files (the runtime picks one at '
               'random per play, scaled by <code>gain</code>). Rejected takes are processed the same way so they can '
               'be compared; "raw" is the API output before trimming and grit. Change a pick: edit '
               '<code>scripts/assets/audio/pick_sfx.py</code> (MANUAL) or <code>sfx_picks.json</code>, run '
               '<code>process_sfx.py build</code> then <code>build_pack.py</code>.</p>')
    fams = {}
    for sid, e in SFX['sfx'].items():
        fams.setdefault(e['family'], []).append(sid)
    out.append('<p>' + ' · '.join(f'<a href="#f-{f}">{f}</a>' for f in fams) + '</p>')
    for fam, sids in fams.items():
        out.append(f'<h3 id="f-{fam}">{fam}</h3>')
        for which in ('raw', 'proc'):
            img = os.path.join(LOCAL, 'work', 'sfx', f'sheet_{which}_{fam}.png')
            if os.path.exists(img):
                out.append(f'<details><summary>contact sheet ({ "raw API takes" if which == "raw" else "processed takes"})'
                           f'</summary><img loading="lazy" src="{E(rel(img))}"></details>')
        for sid in sids:
            m = load_json(os.path.join(MANIFESTS, 'sfx', f'{sid}.json'))
            ear = f'<span class="tag t-ear">needs ears: {E(EARS[sid])}</span>' if sid in EARS else ''
            out.append(f'<div class="card ship" id="s-{sid}"><b>{sid}</b> {ear}<span class="small">gain '
                       f'{m["gain"]} · prompt: “{E(m["prompt_text"])}” + {E(SFX["styles"][SFX["sfx"][sid]["style"]])}'
                       f'</span><br>')
            for k, s in enumerate(m['shipped'], 1):
                src = s['from_take']
                label = f'kept {k} (take {src})' if src else f'kept {k} (composite {s["layers"]})'
                # the local processed copy is byte-identical to the pack file (build_pack.py copies it)
                out.append(audio(os.path.join(LOCAL, 'sfx', sid, f'{src}.ogg' if src else f'mix{k}.ogg'), label))
            out.append(f'<br><span class="small">{E(m.get("why") or "")}</span>'
                       f'<details><summary>all takes ({len(m["takes"])}) with prompts and raw files</summary>')
            for t in m['takes']:
                n = t['take']
                proc = os.path.join(LOCAL, 'sfx', sid, f'{n}.ogg')
                raw = os.path.join(RAW_SFX, sid, f'{n}.wav')
                cls = 'rej' if t['status'].startswith('rejected') else ''
                out.append(f'<div class="{cls}">take {n}: <i>{E(t["status"])}</i> '
                           f'<span class="small">“{E(t["prompt"][:120])}…” influence {t["prompt_influence"]}, '
                           f'{t["duration_seconds"]} s</span><br>{audio(proc, "processed")}{audio(raw, "raw")}</div>')
            out.append('</details></div>')


def main():
    os.makedirs(REVIEW, exist_ok=True)
    spend = json.loads(os.popen(f'python3 {os.path.join(HERE, "..", "eleven.py")} spend').read())
    out = [f'<!doctype html><meta charset="utf-8"><title>DungeonSlash audio v2 review</title><style>{CSS}</style>'
           f'<script>{JS}</script><div style="position:sticky;top:0;background:#141214;padding:6px 0;z-index:2">'
           f'<button onclick="stopAll()">stop all</button> <span id="now" class="small"></span></div>'
           f'<h1>Audio v2 review — generated OST and SFX</h1>'
           f'<p>Built {time.strftime("%Y-%m-%d %H:%M")} from branch <code>audio-v2-gen</code>. Model: ElevenLabs '
           f'<code>music_v2_5</code> (composition plans + inpainting loop pass) and '
           f'<code>eleven_text_to_sound_v3</code>. Credits spent (ledger): {spend["total_credits"]} '
           f'(music {spend["tags"].get("music")}, sfx {spend["tags"].get("sfx")}); usage API: '
           f'{spend.get("api_total")}. Pack: <code>assets/v2/audio</code>.</p>'
           f'<p><b>Open through a server</b> (the loop test needs it): <code>python3 -m http.server -d '
           f'/Users/noghartt/www/dungeonslash/local/assets-v2 8765</code> → '
           f'<a href="http://localhost:8765/review/audio/">http://localhost:8765/review/audio/</a>. '
           f'Plain players work from file:// too.</p>'
           f'<p>Listen first: ' + ', '.join(f'<a href="#{"m" if k in PLANS["tracks"] else "s"}-{k}">{k}</a>'
                                           for k in EARS) + '</p>'
           f'<p><a href="#music">Music</a> · <a href="#sfx">SFX</a></p>']
    music_section(out)
    sfx_section(out)
    with open(os.path.join(REVIEW, 'index.html'), 'w') as f:
        f.write('\n'.join(out))
    print(os.path.join(REVIEW, 'index.html'))


if __name__ == '__main__':
    main()
