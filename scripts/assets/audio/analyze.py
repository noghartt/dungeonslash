#!/usr/bin/env python3
"""Inspect music takes: tempo (onset autocorrelation), loudness, spectrogram PNG with the plan's chunk boundaries.

usage: analyze.py <wav> [<wav>...]   -> prints a JSON line per file, writes <file>.png next to it
"""
import json, os, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import decode, lufs, true_peak_db, spectrogram_png, load_json, mono, SR  # noqa: E402

HOP = 480  # 10 ms


def onset_envelope(x, sr=SR):
    """Spectral flux of a log-magnitude STFT, 10 ms hop."""
    m = mono(x)
    n = 2048
    win = np.hanning(n).astype(np.float32)
    frames = 1 + (len(m) - n) // HOP
    idx = np.arange(n)[None, :] + HOP * np.arange(frames)[:, None]
    spec = np.abs(np.fft.rfft(m[idx] * win, axis=1))
    logs = np.log1p(100 * spec)
    flux = np.maximum(0, np.diff(logs, axis=0)).sum(axis=1)
    flux = np.concatenate([[0], flux])
    flux -= np.convolve(flux, np.ones(50) / 50, mode='same')  # local mean removal
    return np.maximum(flux, 0)


def tempo(env, lo=45, hi=190, prior=None):
    """BPM from the autocorrelation of the onset envelope; optional log-gaussian prior around `prior` bpm."""
    e = env - env.mean()
    ac = np.correlate(e, e, mode='full')[len(e) - 1:]
    ac /= ac[0] + 1e-9
    fps = SR / HOP
    lags = np.arange(len(ac))
    best, best_bpm, cands = -1, None, []
    for lag in range(int(fps * 60 / hi), int(fps * 60 / lo) + 1):
        # parabolic refine
        if lag + 1 >= len(ac):
            break
        a, b, c = ac[lag - 1], ac[lag], ac[lag + 1]
        if not (b >= a and b >= c):
            continue
        off = 0.5 * (a - c) / (a - 2 * b + c + 1e-12)
        bpm = 60 * fps / (lag + off)
        w = b
        if prior:
            w *= np.exp(-0.5 * (np.log2(bpm / prior) / 0.25) ** 2) * 0.7 + 0.3
        cands.append((round(float(w), 4), round(float(bpm), 2)))
        if w > best:
            best, best_bpm = w, bpm
    cands.sort(reverse=True)
    return best_bpm, cands[:5]


def analyze(path):
    x = decode(path)
    meta = load_json(os.path.splitext(path)[0] + '.json', {})
    env = onset_envelope(x)
    prior = None
    if meta.get('track'):
        plans = load_json(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'music_plans.json'))
        prior = plans['tracks'][meta['track']]['bpm']
    bpm, cands = tempo(env, prior=prior)
    marks, t = [], 0
    for c in (meta.get('body', {}).get('composition_plan', {}).get('chunks', [])):
        t += c.get('duration_ms', 0) / 1000
        marks.append(t)
    info = {'file': path, 'seconds': round(len(x) / SR, 2), 'channels': x.shape[1], 'lufs': round(lufs(x), 2),
            'true_peak_db': round(true_peak_db(x), 2), 'bpm': round(bpm, 2) if bpm else None, 'bpm_prior': prior,
            'bpm_candidates': cands,
            'rms_by_10s': [round(float(20 * np.log10(np.sqrt(np.mean(mono(x)[i:i + SR * 10] ** 2)) + 1e-9)), 1)
                           for i in range(0, len(x), SR * 10)]}
    spectrogram_png(x, os.path.splitext(path)[0] + '.png', title=f"{os.path.basename(path)}  {info['lufs']} LUFS  "
                    f"~{info['bpm']} bpm (plan {prior})", marks=marks[:-1], width=14, height=3.2)
    return info


if __name__ == '__main__':
    for p in sys.argv[1:]:
        print(json.dumps(analyze(p)))
