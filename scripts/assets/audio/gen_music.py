#!/usr/bin/env python3
"""Generate OST takes and loop passes with ElevenLabs music_v2_5 (every call through scripts/assets/eleven.py).

usage (run with /tmp/ppa-venv/bin/python):
  gen_music.py plan  <track>                      print the composition plan (free, no call)
  gen_music.py take  <track> <n> --seed S [--cond SONG:START_MS:END_MS:STRENGTH]
  gen_music.py loop  <track> <n> [--tail 6000] [--glue 4000] [--head 6000]

* take: composes the plan of music_plans.json (seeded, stored for inpainting so later passes can reference it) into
  local/assets-v2/audio/raw/music/<track>/t<n>.wav (+ t<n>.json: plan, seed, song id, ledger row).
  --cond conditions the FIRST chunk on a slice of a stored song (palette coherence with the title).
* loop: the ElevenLabs "seamless loop" recipe: a plan of three chunks [the take's last TAIL ms (kept)] +
  [a generated GLUE chunk] + [the take's first HEAD ms after the loop start (kept)] -> t<n>_loop.wav. loop.py splices
  it over the take's end, so the file ends inside a copy of the loop start's audio (the seam is in identical material).
"""
import argparse, json, os, sys, wave

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import RAW_MUSIC, HERE, run_eleven, save_json, load_json  # noqa: E402

PLANS = load_json(os.path.join(HERE, 'music_plans.json'))
FMT = 'pcm_48000'


def build_plan(track, cond=None):
    t = PLANS['tracks'][track]
    chunks = []
    for i, c in enumerate(t['chunks']):
        styles = (PLANS['palette'] if i == 0 else PLANS['palette_short']) + c['styles']
        ch = {'text': f"[{c['name']}]", 'duration_ms': c['ms'], 'positive_styles': styles,
              'negative_styles': PLANS['negative'] + t.get('negative_extra', []), 'context_adherence': 'high'}
        if i == 0 and cond:
            song, start, end, strength = cond.split(':')
            ch['conditioning_ref'] = {'song_id': song, 'range': {'start_ms': int(start), 'end_ms': int(end)}}
            ch['condition_strength'] = strength
        chunks.append(ch)
    return {'chunks': chunks}


def loop_start_ms(track):
    t = PLANS['tracks'][track]
    return sum(c['ms'] for c in t['chunks'][:t['loop_from']])


def total_ms(track):
    return sum(c['ms'] for c in PLANS['tracks'][track]['chunks'])


def pcm_to_wav(pcm_path, wav_path, seconds):
    raw = open(pcm_path, 'rb').read()
    ch = max(1, round(len(raw) / (2 * 48000 * seconds)))
    with wave.open(wav_path, 'wb') as w:
        w.setnchannels(ch); w.setsampwidth(2); w.setframerate(48000); w.writeframes(raw)
    os.remove(pcm_path)
    return ch


def compose(track, out_base, body, seconds, tag='music', asset=None):
    pcm = out_base + '.pcm'
    row = run_eleven(tag, asset or track, 'music', body, pcm, FMT)
    ch = pcm_to_wav(pcm, out_base + '.wav', seconds)
    row['out'] = out_base + '.wav'
    row['channels'] = ch
    return row


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['plan', 'take', 'loop'])
    ap.add_argument('track')
    ap.add_argument('n', nargs='?', type=int, default=1)
    ap.add_argument('--seed', type=int)
    ap.add_argument('--cond')
    ap.add_argument('--tail', type=int, default=6000)
    ap.add_argument('--glue', type=int, default=4000)
    ap.add_argument('--head', type=int, default=6000)
    a = ap.parse_args()
    d = os.path.join(RAW_MUSIC, a.track)
    os.makedirs(d, exist_ok=True)
    if a.cmd == 'plan':
        print(json.dumps(build_plan(a.track, a.cond), indent=1)); return
    if a.cmd == 'take':
        base = os.path.join(d, f't{a.n}')
        if os.path.exists(base + '.wav'):
            sys.exit(f'{base}.wav exists; pick another take number')
        plan = build_plan(a.track, a.cond)
        body = {'composition_plan': plan, 'model_id': PLANS['model_id'], 'store_for_inpainting': True}
        if a.seed is not None:
            body['seed'] = a.seed
        row = compose(a.track, base, body, total_ms(a.track) / 1000)
        save_json(base + '.json', {'track': a.track, 'take': a.n, 'seed': a.seed, 'cond': a.cond, 'body': body,
                                   'call': row, 'loop_start_ms_planned': loop_start_ms(a.track),
                                   'total_ms': total_ms(a.track)})
        print(json.dumps({'track': a.track, 'take': a.n, 'song_id': row.get('song_id'), 'credits': row['credits'],
                          'channels': row['channels']}))
        return
    if a.cmd == 'loop':
        meta = load_json(os.path.join(d, f't{a.n}.json'))
        song = meta['call']['song_id']
        end, ls = meta['total_ms'], meta['loop_start_ms_planned']
        t = PLANS['tracks'][a.track]
        last = t['chunks'][-1]['styles']
        main_styles = t['chunks'][t['loop_from']]['styles']
        glue_styles = PLANS['palette_short'] + ['smooth seamless transition back into the main theme'] + last + \
            [s for s in main_styles if 'BPM' in s or 'time' in s or 'minor' in s or 'major' in s]
        plan = {'chunks': [
            {'song_id': song, 'range': {'start_ms': end - a.tail, 'end_ms': end}},
            {'text': '[Glue]', 'duration_ms': a.glue, 'positive_styles': glue_styles,
             'negative_styles': PLANS['negative'], 'context_adherence': 'high'},
            {'song_id': song, 'range': {'start_ms': ls, 'end_ms': ls + a.head}},
        ]}
        body = {'composition_plan': plan, 'model_id': PLANS['model_id']}
        base = os.path.join(d, f't{a.n}_loop')
        row = compose(a.track, base, body, (a.tail + a.glue + a.head) / 1000, asset=f'{a.track}:loop')
        save_json(base + '.json', {'track': a.track, 'take': a.n, 'source_song_id': song, 'body': body, 'call': row,
                                   'tail_ms': a.tail, 'glue_ms': a.glue, 'head_ms': a.head, 'loop_start_ms': ls,
                                   'source_total_ms': end})
        print(json.dumps({'track': a.track, 'take': a.n, 'loop_pass': base + '.wav', 'credits': row['credits']}))


if __name__ == '__main__':
    main()
