#!/usr/bin/env python3
"""Post-process SFX takes into the pack format, and draw contact sheets for review (run with /tmp/ppa-venv/bin/python).

usage:
  process_sfx.py sheet [ids...]           contact sheets of the RAW takes per family -> local/.../work/sfx/sheet_<family>.png
  process_sfx.py build [ids...] [--all-takes]  process the kept takes (sfx_picks.json; every take when an id has no pick
                                          yet, or with --all-takes) -> local/.../audio/sfx/<id>/<n>.ogg + stats JSON

Processing (same for every id, documented in docs/ASSETS_V2.md):
  1. mono mixdown of the 48 kHz API WAV;
  2. lead trim: start 2 ms before the first sample above -40 dB re. the take's peak (< 5 ms of lead), 1 ms fade-in;
  3. tail trim: end 30 ms after the last 10 ms window above -50 dB re. peak (-60 dB for `bell` style ids), then a
     fade-out over the last 12 % (15..250 ms);
  4. "PS1 grit": sample-and-hold to 22.05 kHz (no anti-alias filter: a little aliasing, like a console sampler at
     22 kHz) mixed 100 %, then a gentle 14 kHz one-pole low-pass, then 12-bit quantisation (no dither);
  5. Ogg Opus mono 48 kHz 64 kb/s, peak -1 dBFS measured on the decoded file (gain corrected, re-encoded).
"""
import argparse, json, os, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import RAW_SFX, LOCAL, HERE, SR, decode, encode_opus, load_json, save_json, mono  # noqa: E402

MANIFEST = load_json(os.path.join(HERE, 'sfx_prompts.json'))
PICKS = os.path.join(HERE, 'sfx_picks.json')
WORK = os.path.join(LOCAL, 'work', 'sfx')
OUT = os.path.join(LOCAL, 'sfx')
GRIT = {'sr': 22050, 'bits': 12, 'lowpass_hz': 14000}


def db(v):
    return 20 * np.log10(max(1e-9, float(v)))


def frames_rms(x, win):
    n = len(x) // win
    if n == 0:
        return np.array([np.sqrt(np.mean(x ** 2))])
    return np.sqrt(np.mean(x[:n * win].reshape(n, win) ** 2, axis=1))


def stats(x):
    peak = float(np.max(np.abs(x))) + 1e-12
    win = int(0.01 * SR)
    r = frames_rms(x, win)
    active = r > peak * 10 ** (-40 / 20)
    first = int(np.argmax(np.abs(x) > peak * 0.01))
    loud100 = max(frames_rms(x, int(0.1 * SR)).max(), 1e-9)
    # spectral centroid of the active part
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    f = np.fft.rfftfreq(len(x), 1 / SR)
    centroid = float(np.sum(f * spec) / (np.sum(spec) + 1e-9))
    return {'seconds': round(len(x) / SR, 3), 'peak_db': round(db(peak), 1), 'lead_ms': round(first / SR * 1000, 1),
            'active_s': round(float(active.sum()) * 0.01, 2), 'rms100_db': round(db(loud100), 1),
            'centroid_hz': round(centroid)}


def trim(x, bell=False):
    peak = float(np.max(np.abs(x))) + 1e-12
    lead_i = int(np.argmax(np.abs(x) > peak * 10 ** (-40 / 20)))
    start = max(0, lead_i - int(0.002 * SR))
    win = int(0.01 * SR)
    r = frames_rms(x, win)
    thr = peak * 10 ** ((-60 if bell else -50) / 20)
    above = np.nonzero(r > thr)[0]
    last = (above[-1] + 1) * win if len(above) else len(x)
    end = min(len(x), last + int(0.03 * SR))
    y = x[start:end].copy()
    fi = int(0.001 * SR)
    y[:fi] *= np.linspace(0, 1, fi)
    fo = int(np.clip(0.12 * len(y), 0.015 * SR, 0.25 * SR))
    fo = min(fo, len(y) // 2)
    y[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    return y, start


def grit(x):
    # sample-and-hold at GRIT['sr'] (the held value changes every SR/22050 samples; no anti-alias filter)
    pos = np.floor(np.arange(len(x)) * GRIT['sr'] / SR) * SR / GRIT['sr']
    y = x[np.minimum(len(x) - 1, np.round(pos).astype(int))]
    # gentle one-pole low-pass
    a = np.exp(-2 * np.pi * GRIT['lowpass_hz'] / SR)
    from scipy.signal import lfilter
    y = lfilter([1 - a], [1, -a], y)
    q = 2 ** (GRIT['bits'] - 1)
    peak = np.max(np.abs(y)) + 1e-12
    y = np.round(y / peak * q) / q * peak
    return y


def encode_peak(y, out):
    """Encode at -1 dBFS peak as measured on the DECODED file (Opus moves peaks by about +-1.5 dB): one correction."""
    y = y / (np.max(np.abs(y)) + 1e-12) * 10 ** (-1 / 20)
    for _ in range(3):
        encode_opus(y[:, None].astype(np.float32), out, bitrate='64k')
        pk = db(np.max(np.abs(decode(out, channels=1))))
        if abs(pk + 1) <= 0.25:
            break
        y = y * 10 ** ((-1 - pk) / 20)


def process(sid, n):
    raw = os.path.join(RAW_SFX, sid, f'{n}.wav')
    x = mono(decode(raw))
    bell = MANIFEST['sfx'][sid]['style'] == 'bell'
    y, start = trim(x, bell)
    y = grit(y)
    out = os.path.join(OUT, sid, f'{n}.ogg')
    encode_peak(y, out)
    dec = mono(decode(out, channels=1))
    st = stats(dec)
    st.update({'raw': stats(x), 'trim_start_ms': round(start / SR * 1000, 1), 'bytes': os.path.getsize(out),
               'out': out})
    return st


def process_mix(sid, k, layers):
    """A composite take: raw takes layered as [take, offset_s, gain_db] (each lead-trimmed first), then the same chain."""
    parts = []
    for n, off, g in layers:
        x = mono(decode(os.path.join(RAW_SFX, sid, f'{n}.wav')))
        y, _ = trim(x, True)
        parts.append((int(off * SR), y * 10 ** (g / 20) / (np.max(np.abs(y)) + 1e-12)))
    total = max(o + len(y) for o, y in parts)
    z = np.zeros(total)
    for o, y in parts:
        z[o:o + len(y)] += y
    z, _ = trim(z, MANIFEST['sfx'][sid]['style'] == 'bell')
    z = grit(z)
    out = os.path.join(OUT, sid, f'mix{k}.ogg')
    encode_peak(z, out)
    st = stats(mono(decode(out, channels=1)))
    st.update({'layers': layers, 'bytes': os.path.getsize(out), 'out': out})
    return st


def families():
    fam = {}
    for sid, e in MANIFEST['sfx'].items():
        fam.setdefault(e['family'], []).append(sid)
    return fam


def sheet(ids, processed=False):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    os.makedirs(WORK, exist_ok=True)
    for famname, fids in families().items():
        fids = [i for i in fids if not ids or i in ids]
        if not fids:
            continue
        rows = []
        for sid in fids:
            d = os.path.join(OUT if processed else RAW_SFX, sid)
            if not os.path.isdir(d):
                continue
            ext = '.ogg' if processed else '.wav'
            takes = sorted(int(f[:-len(ext)]) for f in os.listdir(d) if f.endswith(ext) and f[:-len(ext)].isdigit())
            rows.append((sid, takes, d, ext))
        if not rows:
            continue
        ncol = max(len(t) for _, t, _, _ in rows)
        fig, axes = plt.subplots(len(rows) * 2, ncol, figsize=(min(3.2 * ncol, 24), 1.55 * len(rows)),
                                 gridspec_kw={'height_ratios': [1, 1.3] * len(rows)}, squeeze=False)
        for r, (sid, takes, d, ext) in enumerate(rows):
            for c in range(ncol):
                aw, asg = axes[2 * r][c], axes[2 * r + 1][c]
                for ax in (aw, asg):
                    ax.set_xticks([]); ax.set_yticks([])
                if c >= len(takes):
                    aw.axis('off'); asg.axis('off'); continue
                x = mono(decode(os.path.join(d, f'{takes[c]}{ext}')))
                st = stats(x)
                t = np.arange(len(x)) / SR
                aw.plot(t, x, lw=0.4, color='#222'); aw.set_ylim(-1, 1); aw.set_xlim(0, max(t[-1], 0.5))
                aw.set_title(f"{sid}/{takes[c]}  {st['seconds']}s act {st['active_s']}s lead {st['lead_ms']}ms "
                             f"pk {st['peak_db']} c{st['centroid_hz']}", fontsize=5.5, loc='left')
                asg.specgram(x + 1e-9, NFFT=512, Fs=SR, noverlap=384, cmap='magma', vmin=-120, vmax=-20)
                asg.set_ylim(0, 20000); asg.set_xlim(0, max(t[-1], 0.5))
        fig.tight_layout(pad=0.15, h_pad=0.1, w_pad=0.2)
        path = os.path.join(WORK, f"sheet_{'proc' if processed else 'raw'}_{famname}.png")
        fig.savefig(path, dpi=80)
        plt.close(fig)
        print(path)


def build(ids, all_takes):
    picks = load_json(PICKS, {})
    report = {}
    for sid in ids or list(MANIFEST['sfx']):
        d = os.path.join(RAW_SFX, sid)
        if not os.path.isdir(d):
            continue
        takes = sorted(int(f[:-4]) for f in os.listdir(d) if f.endswith('.wav') and f[:-4].isdigit())
        keep = takes if (all_takes or sid not in picks) else picks[sid]['keep']
        if sid in picks and picks[sid].get('mix'):
            report[sid] = {f'mix{k}': process_mix(sid, k, layers) for k, layers in enumerate(picks[sid]['mix'], 1)}
            if all_takes:
                report[sid].update({n: process(sid, n) for n in takes})
        else:
            report[sid] = {n: process(sid, n) for n in keep}
        print(sid, {n: (v['seconds'], v['rms100_db']) for n, v in report[sid].items()}, flush=True)
    path = os.path.join(WORK, 'build_stats.json')
    old = load_json(path, {})
    old.update(report)
    save_json(path, old)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['sheet', 'sheetproc', 'build'])
    ap.add_argument('ids', nargs='*')
    ap.add_argument('--all-takes', action='store_true')
    a = ap.parse_args()
    if a.cmd == 'sheet':
        sheet(a.ids)
    elif a.cmd == 'sheetproc':
        sheet(a.ids, processed=True)
    else:
        build(a.ids, a.all_takes)
