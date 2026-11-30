#!/usr/bin/env python3
"""Generate SFX takes from sfx_prompts.json with ElevenLabs (every call through scripts/assets/eleven.py).

usage (run with /tmp/ppa-venv/bin/python):
  gen_sfx.py [ids...] [--takes N] [--start K] [--jobs 2] [--dry]
    Generates the missing takes 1..N of each id (all ids by default) into
    local/assets-v2/audio/raw/sfx/<id>/<n>.wav (48 kHz WAV from the API) + <n>.json (prompt, body, ledger row).
    --start K numbers new takes from K (a re-roll after rejects keeps the old files).
"""
import argparse, json, os, sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import RAW_SFX, HERE, run_eleven, save_json, load_json  # noqa: E402

MANIFEST = load_json(os.path.join(HERE, 'sfx_prompts.json'))


def body_of(sid):
    e = MANIFEST['sfx'][sid]
    return {'text': f"{e['text']} {MANIFEST['styles'][e['style']]}", 'duration_seconds': e['duration'],
            'prompt_influence': e['influence'], 'loop': False, 'model_id': MANIFEST['model_id']}


def one(sid, n):
    d = os.path.join(RAW_SFX, sid)
    out = os.path.join(d, f'{n}.wav')
    if os.path.exists(out):
        return None
    body = body_of(sid)
    row = run_eleven('sfx', sid, 'sfx', body, out, 'wav_48000')
    save_json(os.path.join(d, f'{n}.json'), {'id': sid, 'take': n, 'body': body, 'call': row})
    return f"{sid}/{n} {row['credits']}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('ids', nargs='*')
    ap.add_argument('--takes', type=int)
    ap.add_argument('--start', type=int, default=1)
    ap.add_argument('--jobs', type=int, default=2)
    ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()
    ids = a.ids or list(MANIFEST['sfx'])
    jobs = []
    for sid in ids:
        k = a.takes or MANIFEST['sfx'][sid]['takes']
        jobs += [(sid, n) for n in range(a.start, a.start + k)]
    if a.dry:
        for sid, n in jobs:
            print(sid, n, json.dumps(body_of(sid)))
        return
    with ThreadPoolExecutor(a.jobs) as ex:
        for r in ex.map(lambda j: one(*j), jobs):
            if r:
                print(r, flush=True)


if __name__ == '__main__':
    main()
