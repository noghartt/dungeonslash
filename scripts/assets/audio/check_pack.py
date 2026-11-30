#!/usr/bin/env python3
"""Check assets/v2/audio against the audio-v2 contract (run with /tmp/ppa-venv/bin/python; exit 1 on a problem).

* audio.json: version 1; every key is a MUSIC_TRACKS / SFX_IDS id of src/data/ids.ts; every listed file exists;
  1-3 SFX files named sfx/<id>/<n>.ogg; gain in (0, 1]; loop is boolean when present; no unlisted file in the pack.
* files: Ogg Opus at 48 kHz; music stereo, SFX mono.
* music: -16 LUFS +-1 integrated, true peak <= -1 dBTP, 0 <= loopStart < duration - 5 s, and the seam (end of
  file -> loopStart) of the DECODED file: sample step within 3x the 99th percentile of the track's own sample steps,
  the last 50 ms of the file within 6 dB RMS of the 50 ms before loopStart (the audio it stands in for).
* sfx: peak -1 dBFS (+-0.6) on the decoded file, lead-in (first sample above -40 dB re peak) under 5 ms.
"""
import json, os, re, subprocess, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import PACK, REPO, SR, FFPROBE, decode, lufs, true_peak_db, mono  # noqa: E402


def ids(name):
    src = open(os.path.join(REPO, 'src', 'data', 'ids.ts')).read()
    block = src.split(f'export const {name} = [')[1].split('] as const')[0]
    return re.findall(r"'([a-z_0-9]+)'", block)


def probe(path):
    out = subprocess.run([FFPROBE, '-v', 'error', '-select_streams', 'a:0', '-show_entries',
                          'stream=codec_name,sample_rate,channels', '-show_entries', 'format=format_name',
                          '-of', 'json', path], capture_output=True, text=True, check=True).stdout
    d = json.loads(out)
    s = d['streams'][0]
    return s['codec_name'], int(s['sample_rate']), int(s['channels']), d['format']['format_name']


def main():
    problems = []
    idx = json.load(open(os.path.join(PACK, 'audio.json')))
    tracks, sfx_ids = ids('MUSIC_TRACKS'), ids('SFX_IDS')
    if idx.get('version') != 1:
        problems.append('version is not 1')
    listed = {'audio.json'}
    for tid, m in idx.get('music', {}).items():
        if tid not in tracks:
            problems.append(f'music {tid}: not a MUSIC_TRACKS id')
        f = os.path.join(PACK, m['file'])
        listed.add(m['file'])
        if not os.path.exists(f):
            problems.append(f'music {tid}: missing {m["file"]}'); continue
        codec, sr, ch, fmt = probe(f)
        if (codec, sr, ch) != ('opus', 48000, 2) or 'ogg' not in fmt:
            problems.append(f'music {tid}: {codec} {sr} Hz {ch} ch {fmt}')
        x = decode(f, channels=2)
        dur = len(x) / SR
        ls = m.get('loopStart', 0)
        L, tp = lufs(x), true_peak_db(x)
        if not (-17 <= L <= -15):
            problems.append(f'music {tid}: {L:.2f} LUFS')
        if tp > -1.0:
            problems.append(f'music {tid}: true peak {tp:.2f} dBTP')
        if not (0 <= ls < dur - 5):
            problems.append(f'music {tid}: loopStart {ls} vs duration {dur:.2f}')
        if not (0 < m.get('gain', 1) <= 1):
            problems.append(f'music {tid}: gain {m.get("gain")}')
        mm = mono(x)
        i = int(round(ls * SR))
        step = abs(float(mm[i] - mm[-1]))
        p99 = float(np.percentile(np.abs(np.diff(mm)), 99))
        w = int(0.05 * SR)
        rms = lambda s: 20 * np.log10(np.sqrt(np.mean(s ** 2)) + 1e-9)  # noqa: E731
        # the end of the file must sound like the audio that precedes loopStart (it flows into loopStart)
        rb, rpre, ra = rms(mm[-w:]), rms(mm[i - w:i]), rms(mm[i:i + w])
        natural = abs(float(mm[i] - mm[i - 1]))
        ok = step <= max(3 * p99, natural + p99) and abs(rb - rpre) <= 6
        print(f'music {tid:18} {dur:6.2f} s loopStart {ls:7.3f} loop {dur - ls:6.2f} s {L:6.2f} LUFS tp {tp:5.2f} '
              f'seam step {step:.4f} (p99 {p99:.4f}) rms end {rb:.1f} / pre-loopStart {rpre:.1f} / after {ra:.1f} dB '
              f'{"ok" if ok else "SEAM?"}')
        if not ok:
            problems.append(f'music {tid}: seam step {step:.4f} p99 {p99:.4f} rms {rb:.1f}/{rpre:.1f}')
    for sid, s in idx.get('sfx', {}).items():
        if sid not in sfx_ids:
            problems.append(f'sfx {sid}: not an SFX_IDS id')
        files = s.get('files', [])
        if not (1 <= len(files) <= 3):
            problems.append(f'sfx {sid}: {len(files)} files')
        if not (0 < s.get('gain', 1) <= 1):
            problems.append(f'sfx {sid}: gain {s.get("gain")}')
        if 'loop' in s and not isinstance(s['loop'], bool):
            problems.append(f'sfx {sid}: loop not boolean')
        for k, fl in enumerate(files, 1):
            listed.add(fl)
            if fl != f'sfx/{sid}/{k}.ogg':
                problems.append(f'sfx {sid}: file name {fl}')
            f = os.path.join(PACK, fl)
            if not os.path.exists(f):
                problems.append(f'sfx {sid}: missing {fl}'); continue
            codec, sr, ch, fmt = probe(f)
            if (codec, sr, ch) != ('opus', 48000, 1) or 'ogg' not in fmt:
                problems.append(f'sfx {fl}: {codec} {sr} Hz {ch} ch')
            x = mono(decode(f, channels=1))
            pk = 20 * np.log10(np.max(np.abs(x)) + 1e-9)
            lead = int(np.argmax(np.abs(x) > np.max(np.abs(x)) * 0.01)) / SR * 1000
            if abs(pk + 1) > 0.6:
                problems.append(f'sfx {fl}: peak {pk:.2f} dBFS')
            if lead >= 5:
                problems.append(f'sfx {fl}: lead {lead:.1f} ms')
    on_disk = {os.path.relpath(os.path.join(dp, f), PACK) for dp, _, fs in os.walk(PACK) for f in fs}
    for extra in sorted(on_disk - listed):
        problems.append(f'unlisted file {extra}')
    missing_sfx = [i for i in sfx_ids if i not in idx.get('sfx', {})]
    missing_music = [t for t in tracks if t not in idx.get('music', {})]
    size = sum(os.path.getsize(os.path.join(PACK, f)) for f in on_disk)
    print(f'{len(idx.get("music", {}))}/{len(tracks)} tracks, {len(idx.get("sfx", {}))}/{len(sfx_ids)} sfx ids, '
          f'{sum(len(s["files"]) for s in idx.get("sfx", {}).values())} sfx files, {size / 1e6:.2f} MB; '
          f'missing music {missing_music} sfx {missing_sfx}')
    for p in problems:
        print('PROBLEM', p)
    sys.exit(1 if problems else 0)


if __name__ == '__main__':
    main()
