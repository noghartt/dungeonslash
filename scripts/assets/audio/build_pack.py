#!/usr/bin/env python3
"""Assemble assets/v2/audio (files + audio.json) and the provenance manifests from the processed takes
(run with /tmp/ppa-venv/bin/python; no paid call).

Inputs: music_picks.json + local/assets-v2/audio/music/<track>/t<n>.ogg and work/music/<track>_t<n>.json (loop.py);
sfx_picks.json + local/assets-v2/audio/sfx/<id>/<n>.ogg (process_sfx.py build).
Outputs: assets/v2/audio/{audio.json, music/<track>.ogg, sfx/<id>/<k>.ogg (k = 1..3)} and
scripts/assets/manifests/audio/{music,sfx}/<id>.json.
"""
import json, os, re, shutil, sys, time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (HERE, LOCAL, PACK, MANIFESTS, RAW_MUSIC, RAW_SFX, REPO, SR, decode, mono, load_json,  # noqa
                    save_json)
from process_sfx import GRIT, MANIFEST as SFX  # noqa: E402

PLANS = load_json(os.path.join(HERE, 'music_plans.json'))
MUSIC_PICKS = load_json(os.path.join(HERE, 'music_picks.json'))
SFX_PICKS = load_json(os.path.join(HERE, 'sfx_picks.json'))
DATE = time.strftime('%Y-%m-%d')
LEDGER = '/Users/noghartt/www/dungeonslash/local/assets-v2/eleven-spend.jsonl'

# SFX gain = the family's base (the synth's premaster peak tiers of ADR 0017 / docs/ASSETS_V2.md §6 for files
# peaked at -1 dBFS: hover 0.2, UI 0.31, foley 0.65, combat/gore 0.95) x a loudness correction inside the family
# (the id's loudest 100 ms against the family median, limited to +-2 dB), never above 1.
FAMILY_BASE = {'ui_soft': 0.22, 'ui': 0.33, 'foley': 0.6, 'sting': 0.75, 'spell': 0.8, 'voice': 0.85, 'front': 1.0}
CORR_DB = 2.0
MUSIC_GAIN = 1.0
PROCESS_SFX = {'chain': 'mono; lead trim to 2 ms before -40 dB re peak (+1 ms fade-in); tail trim 30 ms after the '
                        'last 10 ms window above -50 dB re peak (-60 dB for bells) + fade-out over the last 12 % '
                        '(15..250 ms); grit; peak -1 dBFS; Ogg Opus mono 48 kHz 64 kb/s (libopus, VBR, 20 ms frames)',
               'grit': {'sample_and_hold_hz': GRIT['sr'], 'lowpass_one_pole_hz': GRIT['lowpass_hz'],
                        'bits': GRIT['bits'], 'dither': False}}
PROCESS_MUSIC = {'chain': 'loop pass splice (ElevenLabs inpainting: [tail kept] + [glue generated] + [loop start kept]),'
                          ' 240 ms equal-power splice crossfade, 120 ms equal-power seam crossfade baked into the end, '
                          'gain to -16 LUFS integrated (true peak <= -1 dBTP), Ogg Opus stereo 48 kHz 112 kb/s',
                 'tool': 'scripts/assets/audio/loop.py'}


def ledger_rows():
    return [json.loads(l) for l in open(LEDGER) if l.strip()]


def rms100(path):
    x = mono(decode(path, channels=1))
    w = int(0.1 * SR)
    if len(x) < w:
        return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9)
    c = np.cumsum(np.concatenate([[0], x ** 2]))
    r = np.sqrt((c[w:] - c[:-w]) / w)
    return 20 * np.log10(float(r.max()) + 1e-9)


def music(index):
    os.makedirs(os.path.join(PACK, 'music'), exist_ok=True)
    for track in PLANS['tracks']:
        pick = MUSIC_PICKS[track]
        n = pick['take']
        src = os.path.join(LOCAL, 'music', track, f't{n}.ogg')
        info = load_json(os.path.join(LOCAL, 'work', 'music', f'{track}_t{n}.json'))
        dst = os.path.join(PACK, 'music', f'{track}.ogg')
        shutil.copyfile(src, dst)
        index['music'][track] = {'file': f'music/{track}.ogg', 'loopStart': round(info['loopStart'], 4),
                                 'gain': MUSIC_GAIN}
        takes = []
        d = os.path.join(RAW_MUSIC, track)
        for f in sorted(os.listdir(d)):
            m = re.fullmatch(r't(\d+)\.json', f)
            if not m:
                continue
            meta = load_json(os.path.join(d, f))
            k = int(m.group(1))
            built = load_json(os.path.join(LOCAL, 'work', 'music', f'{track}_t{k}.json'))
            lp = load_json(os.path.join(d, f't{k}_loop.json'))
            takes.append({
                'take': k, 'seed': meta['seed'], 'conditioning': meta['cond'], 'song_id': meta['call']['song_id'],
                'request_id': meta['call']['request_id'], 'credits': meta['call']['credits'],
                'seconds': meta['total_ms'] / 1000,
                'status': 'shipped' if k == n else ('alternate (looped, local only)' if k in pick['alternates']
                                                   else 'rejected (raw only)'),
                'loop_pass': lp and {'request_id': lp['call']['request_id'], 'credits': lp['call']['credits'],
                                     'glue_ms': lp['glue_ms'], 'kept_ranges_ms': lp['ranges_ms'],
                                     'bpm': lp['bpm'], 'beats_body': lp.get('beats_body'),
                                     'glue_beats': lp.get('glue_beats')},
                'built': built and {k2: built[k2] for k2 in ('seconds', 'loopStart', 'loop_seconds', 'lufs',
                                                            'true_peak_db', 'gain_db', 'seam_decoded')},
            })
        body = load_json(os.path.join(d, f't{n}.json'))['body']
        save_json(os.path.join(MANIFESTS, 'music', f'{track}.json'), {
            'id': track, 'class': 'music', 'date': DATE, 'worker': 'audio-gen', 'tool': 'ElevenLabs music API',
            'model': PLANS['model_id'],
            'ai_content': 'Generated with the ElevenLabs music model (music_v2_5) from a composition plan; looped '
                          'with an ElevenLabs inpainting pass; edited (splice, crossfades, loudness) by our scripts.',
            'plan': PLANS['tracks'][track], 'composition_plan_sent': body['composition_plan'],
            'shipped': {'take': n, 'file': f'assets/v2/audio/music/{track}.ogg', 'loopStart': info['loopStart'],
                        'seconds': info['seconds'], 'loop_seconds': info['loop_seconds'], 'bpm': info['bpm'],
                        'lufs': info['lufs'], 'true_peak_db': info['true_peak_db'], 'gain': MUSIC_GAIN,
                        'why': pick['why'], 'seam_decoded': info['seam_decoded']},
            'takes': takes, 'processing': PROCESS_MUSIC,
            'credits_total': sum(t['credits'] + ((t['loop_pass'] or {}).get('credits') or 0) for t in takes)})
        print(track, n, info['loopStart'], info['seconds'])


def sfx(index):
    by_req = {r['request_id']: r for r in ledger_rows()}
    stats = {}
    for sid, e in SFX['sfx'].items():
        pick = SFX_PICKS.get(sid)
        if not pick:
            continue
        outdir = os.path.join(PACK, 'sfx', sid)
        if os.path.isdir(outdir):
            shutil.rmtree(outdir)
        os.makedirs(outdir)
        srcs = [os.path.join(LOCAL, 'sfx', sid, f'mix{k}.ogg') for k in range(1, len(pick['mix']) + 1)] \
            if pick.get('mix') else [os.path.join(LOCAL, 'sfx', sid, f'{n}.ogg') for n in pick['keep']]
        files, levels = [], []
        for k, src in enumerate(srcs, 1):
            shutil.copyfile(src, os.path.join(outdir, f'{k}.ogg'))
            files.append(f'sfx/{sid}/{k}.ogg')
            levels.append(rms100(src))
        level = float(np.mean(levels))
        index['sfx'][sid] = {'files': files, 'gain': 1.0}
        stats[sid] = [e['family'], round(level, 1), 1.0]
        takes = []
        d = os.path.join(RAW_SFX, sid)
        for f in sorted(os.listdir(d), key=lambda s: (len(s), s)):
            m = re.fullmatch(r'(\d+)\.json', f)
            if not m:
                continue
            k = int(m.group(1))
            meta = load_json(os.path.join(d, f))
            row = meta['call']
            status = 'kept' if (k in pick['keep'] and not pick.get('mix')) else \
                ('layer of a composite' if pick.get('mix') and any(k == L[0] for mx in pick['mix'] for L in mx)
                 else 'rejected: ' + pick['rejected'].get(str(k), pick['rejected'].get(k, 'not chosen')))
            takes.append({'take': k, 'prompt': meta['body']['text'], 'duration_seconds': meta['body']['duration_seconds'],
                          'prompt_influence': meta['body']['prompt_influence'], 'request_id': row['request_id'],
                          'credits': row['credits'], 'status': status})
        shipped = [{'file': f'assets/v2/audio/{fl}', 'from_take': (pick['keep'][i] if not pick.get('mix') else None),
                    'layers': (pick['mix'][i] if pick.get('mix') else None), 'level_db': round(levels[i], 1)}
                   for i, fl in enumerate(files)]
        save_json(os.path.join(MANIFESTS, 'sfx', f'{sid}.json'), {
            'id': sid, 'class': 'sfx', 'date': DATE, 'worker': 'audio-gen', 'tool': 'ElevenLabs sound effects API',
            'model': SFX['model_id'],
            'ai_content': 'Generated with the ElevenLabs sound-effects model (eleven_text_to_sound_v3); trimmed, '
                          'bit-crushed and normalised by our scripts.',
            'prompt_text': e['text'], 'style_suffix': SFX['styles'][e['style']], 'family': e['family'],
            'gain': None, 'loop': False, 'why': pick.get('why'), 'note': e.get('note'),
            'shipped': shipped, 'takes': takes, 'processing': PROCESS_SFX,
            'credits_total': sum(t['credits'] for t in takes)})
    medians = {f: float(np.median([v[1] for v in stats.values() if v[0] == f])) for f in FAMILY_BASE}
    for sid, v in stats.items():
        corr = float(np.clip(medians[v[0]] - v[1], -CORR_DB, CORR_DB))
        v[2] = round(min(1.0, FAMILY_BASE[v[0]] * 10 ** (corr / 20)), 3)
        index['sfx'][sid]['gain'] = v[2]
        mp = os.path.join(MANIFESTS, 'sfx', f'{sid}.json')
        man = load_json(mp)
        man['gain'] = v[2]
        man['gain_from'] = {'family_base': FAMILY_BASE[v[0]], 'level_db': v[1], 'family_median_db': round(medians[v[0]], 1),
                            'correction_db': round(corr, 2)}
        save_json(mp, man)
    for sid, (fam, lvl, g) in sorted(stats.items(), key=lambda kv: (kv[1][0], kv[1][2])):
        print(f'{sid:18} {fam:8} level {lvl:6} gain {g}')


def main():
    index = {'version': 1, 'music': {}, 'sfx': {}}
    music(index)
    sfx(index)
    save_json(os.path.join(PACK, 'audio.json'), index)
    total = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(PACK) for f in fs)
    print('pack bytes', total, 'music', len(index['music']), 'sfx', len(index['sfx']))


if __name__ == '__main__':
    main()
