#!/usr/bin/env python3
"""Choose the kept SFX takes (writes sfx_picks.json; run with /tmp/ppa-venv/bin/python).

The runtime plays a random kept take per play, so a set should be CONSISTENT: among the candidate takes of an id the
script keeps the KEEP most typical ones (smallest mean distance to the other candidates in a feature space of
band-energy envelope, active duration and spectral centroid) and records every dropped take with its reason.
Manual decisions from the contact-sheet review (MANUAL below) restrict the candidates, force takes in, or build a
composite (`mix`: layer several raw takes with an offset and gain).
"""
import json, os, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import RAW_SFX, HERE, SR, decode, mono, load_json, save_json  # noqa: E402
from process_sfx import trim, MANIFEST  # noqa: E402

KEEP = 3

# Review of the raw contact sheets (local/assets-v2/audio/work/sfx/sheet_raw_<family>.png), 2026-11-30.
MANUAL = {
    'ui_open': {'candidates': [4, 5, 6], 'why': 'takes 1-2 are noise flutters, 3 a single low ping (old prompt asked '
                                                'for a parchment flutter); 4-6 are clean rising blips'},
    'ui_close': {'candidates': [4, 5, 6], 'why': 'takes 1-3 noisy clicks from the old prompt; 4-6 clean blips'},
    'stress_heartbeat': {'exclude': [1], 'why': 'take 1 has one beat, the id needs two'},
    'decapitate': {'candidates': [5, 6, 7, 8], 'why': 'takes 1-4 are one short chop; 5-8 (re-rolled prompt: swing, '
                                                      'chop, thud) carry the sequence'},
    'sfx_eel_lash': {'force': [2, 4], 'why': 'takes 2 and 4 have the whip-crack transient; 1 and 3 are soft swishes'},
    'deaths_door': {
        'mix': [[[1, 0.0, 0.0], [5, 0.38, -3.0]], [[2, 0.0, 0.0], [6, 0.40, -3.0]], [[4, 0.0, 0.0], [7, 0.36, -3.0]]],
        'why': 'v3 gave either the heartbeats (takes 1-4, first prompt) or the bell (takes 5-8, second prompt), never '
               'both: each kept file layers a heartbeat take with a bell take entering on the second beat at -3 dB '
               '(the synth design: two thuds then a bell)'},
}


def takes_of(sid):
    d = os.path.join(RAW_SFX, sid)
    return sorted(int(f[:-4]) for f in os.listdir(d) if f.endswith('.wav') and f[:-4].isdigit())


def features(sid, n):
    x = mono(decode(os.path.join(RAW_SFX, sid, f'{n}.wav')))
    y, _ = trim(x, MANIFEST['sfx'][sid]['style'] == 'bell')
    spec = np.abs(np.fft.rfft(y * np.hanning(len(y)), n=8192))
    edges = np.unique(np.geomspace(4, 4096, 25).astype(int))
    bands = np.log10(np.array([spec[edges[i]:edges[i + 1]].sum() for i in range(len(edges) - 1)]) + 1e-9)
    bands -= bands.mean()
    f = np.fft.rfftfreq(8192, 1 / SR)
    centroid = np.log2(np.sum(f * spec) / (np.sum(spec) + 1e-9) + 1)
    # amplitude envelope in 8 slices of the trimmed sound
    env = np.array([np.sqrt(np.mean(s ** 2)) for s in np.array_split(y, 8)])
    env = np.log10(env / (env.max() + 1e-12) + 1e-3)
    return np.concatenate([bands, [centroid, np.log2(len(y) / SR) * 2], env * 0.5])


def choose(sid):
    takes = takes_of(sid)
    m = MANUAL.get(sid, {})
    if 'mix' in m:
        return {'keep': list(range(1, len(m['mix']) + 1)), 'mix': m['mix'], 'rejected': {}, 'why': m['why'],
                'candidates': takes}
    cand = [n for n in (m.get('candidates') or takes) if n not in m.get('exclude', [])]
    rejected = {n: 'manual: ' + m['why'] for n in takes if n not in cand}
    feats = {n: features(sid, n) for n in cand}
    if len(cand) <= KEEP:
        return {'keep': cand, 'rejected': rejected, 'why': m.get('why', 'all candidates kept')}
    F = np.array([feats[n] for n in cand])
    D = np.sqrt(((F[:, None, :] - F[None, :, :]) ** 2).sum(-1))
    score = {n: float(D[i].sum() / (len(cand) - 1)) for i, n in enumerate(cand)}
    forced = [n for n in m.get('force', []) if n in cand]
    rest = sorted((n for n in cand if n not in forced), key=lambda n: score[n])
    keep = sorted(forced + rest[:KEEP - len(forced)])
    for n in cand:
        if n not in keep:
            rejected[n] = f'outlier of the set (mean feature distance {score[n]:.2f} vs kept ' \
                          f'{np.mean([score[k] for k in keep]):.2f})'
    return {'keep': keep, 'rejected': rejected, 'scores': {n: round(s, 2) for n, s in score.items()},
            'why': m.get('why', 'the most consistent takes of the set')}


def main():
    ids = sys.argv[1:] or list(MANIFEST['sfx'])
    path = os.path.join(HERE, 'sfx_picks.json')
    picks = load_json(path, {})
    for sid in ids:
        picks[sid] = choose(sid)
        print(sid, picks[sid]['keep'], {k: v[:40] for k, v in picks[sid]['rejected'].items()})
    save_json(path, {k: picks[k] for k in MANIFEST['sfx'] if k in picks})


if __name__ == '__main__':
    main()
