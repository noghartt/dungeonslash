#!/usr/bin/env python3
"""Make a music take loop seamlessly, normalise it and encode it (run with /tmp/ppa-venv/bin/python).

usage:
  loop.py pass  <track> <take>    PAID: the ElevenLabs loop pass (one music call through eleven.py)
  loop.py build <track> <take> [--out <ogg>]   splice, crossfade, loudness, Ogg Opus, seam check + PNGs (free)

Method (the "seamless loop" recipe of the ElevenLabs inpainting docs, on a bar grid):
1. Beat grid of the take: tempo from onset autocorrelation, beat phase by comb fit. The loop start `a` is the plan's
   loop chunk boundary snapped to the nearest beat (sections start on bar lines); the loop end `e` is the start of
   the plan's last ("Turnaround") chunk, moved to a whole number of bars after `a`.
2. Pass: a three-chunk plan [take e-TAIL..e kept] + [GLUE generated, a whole number of bars >= 3.5 s] +
   [take a..a+HEAD kept]. The model writes the transition from the end of the loop back into its start.
3. Build: file = take[0 .. e-TAIL/2] crossfaded (sample-aligned by cross-correlation) into pass[TAIL/2 .. end of the
   glue + HEAD/2]. The file then ends inside a copy of take[a..a+HEAD], so loopStart = a + HEAD/2 (+ alignment): the
   seam joins two copies of the same audio. The last XF ms are crossfaded with the audio just before loopStart.
4. Gain to -16 LUFS integrated (true peak <= -1 dBTP), Ogg Opus stereo 48 kHz 112 kb/s, then everything is checked
   again on the DECODED ogg: loudness, true peak, duration, and the seam (sample step and RMS across end->loopStart).
"""
import argparse, json, math, os, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (RAW_MUSIC, LOCAL, HERE, SR, decode, encode_opus, lufs, true_peak_db, mono, run_eleven,  # noqa
                    save_json, load_json, spectrogram_png)
from analyze import onset_envelope, tempo, HOP  # noqa: E402

PLANS = load_json(os.path.join(HERE, 'music_plans.json'))
TAIL, HEAD, XF = 6.0, 6.0, 0.060
TARGET_LUFS, MAX_TP = -16.0, -1.0
WORK = os.path.join(LOCAL, 'work', 'music')


def beats_per_bar(track):
    return int(PLANS['tracks'][track]['meter'].split('/')[0])


def beat_grid(env, bpm):
    """Phase (s) of the beat grid that collects the most onset energy."""
    fps = SR / HOP
    period = fps * 60 / bpm
    best, best_ph = -1, 0
    for ph in np.arange(0, period, 0.25):
        idx = np.arange(ph, len(env) - 1, period)
        lo = np.floor(idx).astype(int)
        fr = idx - lo
        s = float(np.sum(env[lo] * (1 - fr) + env[lo + 1] * fr))
        if s > best:
            best, best_ph = s, ph
    return best_ph / fps, 60 / bpm


def detect_meter(env, beat, planned):
    """3 or 4 beats per bar: onset autocorrelation at 3/6/12 vs 4/8/16 beats (ties keep the plan's meter)."""
    e = env - env.mean()
    fps = SR / HOP
    ac = np.correlate(e, e, mode='full')[len(e) - 1:]
    ac /= ac[0] + 1e-9
    at = lambda k: float(ac[int(round(k * beat * fps))]) if int(round(k * beat * fps)) < len(ac) else 0  # noqa
    three = at(3) + at(6) + at(12)
    four = at(4) + at(8) + at(16)
    meter = planned if abs(three - four) < 0.03 else (3 if three > four else 4)
    return meter, {'3': round(three, 3), '4': round(four, 3)}


def snap(t, phase, beat):
    return phase + round((t - phase) / beat) * beat


def plan_points(track, take):
    meta = load_json(os.path.join(RAW_MUSIC, track, f't{take}.json'))
    x = decode(os.path.join(RAW_MUSIC, track, f't{take}.wav'))
    t = PLANS['tracks'][track]
    env = onset_envelope(x)
    bpm, _ = tempo(env, prior=t['bpm'])
    phase, beat = beat_grid(env, bpm)
    meter, meter_ac = detect_meter(env, beat, beats_per_bar(track))
    bar = beat * meter
    a_plan = sum(c['ms'] for c in t['chunks'][:t['loop_from']]) / 1000
    e_plan = sum(c['ms'] for c in t['chunks'][:-1]) / 1000
    a = snap(a_plan, phase, beat)
    # The loop (body + glue) is a whole multiple of 12 beats: it keeps the bar phase for 3/4 and 4/4 alike, so the
    # bar lines need not be identified (the meter guess above is only reported).
    b_max = math.floor((e_plan - a) / beat + 0.05)
    g_min = math.ceil(3.5 / beat)
    r = (b_max + g_min) % 12
    if r and 12 - r <= r:
        body, glue_beats = b_max, g_min + 12 - r
    else:
        body, glue_beats = b_max - r, g_min
    e = a + body * beat
    n, m = body / meter, glue_beats / meter
    return {'track': track, 'take': take, 'song_id': meta['call']['song_id'], 'bpm': round(bpm, 3),
            'beat': beat, 'bar': bar, 'phase': phase, 'a': a, 'e': e, 'bars_body': n, 'glue_bars': m, 'beats_body': body, 'glue_beats': glue_beats,
            'glue': glue_beats * beat, 'meter': meter, 'meter_ac': meter_ac, 'a_plan': a_plan, 'e_plan': e_plan, 'seconds': len(x) / SR}


def do_pass(track, take):
    p = plan_points(track, take)
    t = PLANS['tracks'][track]
    main_styles = t['chunks'][t['loop_from']]['styles']
    glue_styles = PLANS['palette_short'] + ['seamless transition back into the opening theme', 'no ending, no fade'] \
        + [s for s in main_styles if 'BPM' in s or 'time' in s or 'minor' in s or 'major' in s or 'phrygian' in s]
    ms = lambda s: int(round(s * 1000))  # noqa: E731
    plan = {'chunks': [
        {'song_id': p['song_id'], 'range': {'start_ms': ms(p['e'] - TAIL), 'end_ms': ms(p['e'])}},
        {'text': '[Glue]', 'duration_ms': ms(p['glue']), 'positive_styles': glue_styles,
         'negative_styles': PLANS['negative'] + t.get('negative_extra', []), 'context_adherence': 'high'},
        {'song_id': p['song_id'], 'range': {'start_ms': ms(p['a']), 'end_ms': ms(p['a'] + HEAD)}},
    ]}
    body = {'composition_plan': plan, 'model_id': PLANS['model_id']}
    base = os.path.join(RAW_MUSIC, track, f't{take}_loop')
    from gen_music import pcm_to_wav, FMT
    secs = TAIL + ms(p['glue']) / 1000 + HEAD
    row = run_eleven('music', f'{track}:loop', 'music', body, base + '.pcm', FMT)
    pcm_to_wav(base + '.pcm', base + '.wav', secs)
    row['out'] = base + '.wav'
    save_json(base + '.json', {**p, 'tail': TAIL, 'head': HEAD, 'body': body, 'call': row,
                               'glue_ms': ms(p['glue']), 'ranges_ms': [plan['chunks'][0]['range'],
                                                                      plan['chunks'][2]['range']]})
    print(json.dumps({'track': track, 'take': take, 'credits': row['credits'], 'bpm': p['bpm'],
                      'a': round(p['a'], 3), 'e': round(p['e'], 3), 'glue': round(p['glue'], 3)}))


def align(ref, x, center, search):
    """Offset (samples) in `x` near `center` where it best matches `ref` (normalised cross-correlation, mono)."""
    r = mono(ref)
    r = (r - r.mean()) / (np.linalg.norm(r) + 1e-9)
    xm = mono(x)
    best, best_o = -2, 0
    for o in range(center - search, center + search + 1):
        if o < 0 or o + len(r) > len(xm):
            continue
        seg = xm[o:o + len(r)]
        seg = seg - seg.mean()
        c = float(np.dot(r, seg) / (np.linalg.norm(seg) + 1e-9))
        if c > best:
            best, best_o = c, o
    return best_o, best


def coarse_then_fine(ref, x, center, search):
    """Cross-correlation by FFT over +-search samples, then the exact best sample."""
    r = mono(ref).astype(np.float64)
    xm = mono(x).astype(np.float64)
    lo, hi = max(0, center - search), min(len(xm) - len(r), center + search)
    seg = xm[lo:hi + len(r)]
    n = 1 << int(np.ceil(np.log2(len(seg) + len(r))))
    cc = np.fft.irfft(np.fft.rfft(seg, n) * np.conj(np.fft.rfft(r, n)), n)[:hi - lo + 1]
    energy = np.sqrt(np.convolve(seg ** 2, np.ones(len(r)), mode='valid')[:hi - lo + 1]) + 1e-9
    k = int(np.argmax(cc / energy))
    o = lo + k
    return o, float(cc[k] / energy[k] / (np.linalg.norm(r) + 1e-9))


def seam_metrics(y, ls_samp):
    """How the end of `y` flows into y[ls_samp]: sample step vs typical step, RMS before/after (dB)."""
    m = mono(y)
    joined = np.concatenate([m[-SR // 2:], m[ls_samp:ls_samp + SR // 2]])
    j = SR // 2
    step = abs(float(joined[j] - joined[j - 1]))
    typical = float(np.percentile(np.abs(np.diff(m[ls_samp:ls_samp + SR])), 99))
    w = int(0.05 * SR)
    rms = lambda s: 20 * np.log10(np.sqrt(np.mean(s ** 2)) + 1e-9)  # noqa: E731
    before, after = rms(joined[j - w:j]), rms(joined[j:j + w])
    # spectral flux spike at the seam vs the 99th percentile of flux elsewhere
    n, hop = 1024, 256
    frames = [joined[i:i + n] * np.hanning(n) for i in range(0, len(joined) - n, hop)]
    mags = np.log1p(np.abs(np.fft.rfft(frames, axis=1)) * 10)
    flux = np.maximum(0, np.diff(mags, axis=0)).sum(axis=1)
    centre = (j - n // 2) // hop
    seam_flux = float(flux[max(0, centre - 2):centre + 3].max())
    before, after = float(before), float(after)
    return {'step': round(step, 5), 'step_p99': round(typical, 5), 'rms_before_db': round(before, 2),
            'rms_after_db': round(after, 2), 'flux_at_seam': round(seam_flux, 2),
            'flux_p99': round(float(np.percentile(flux, 99)), 2), 'flux_median': round(float(np.median(flux)), 2)}, joined


def seam_png(joined, path, title):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    j = len(joined) // 2
    fig, ax = plt.subplots(3, 1, figsize=(10, 5.4))
    t = (np.arange(len(joined)) - j) / SR
    ax[0].plot(t, joined, lw=0.4, color='#222'); ax[0].axvline(0, color='r', lw=0.8)
    ax[0].set_title(title + '  (end of file | loopStart; red = seam)', fontsize=8, loc='left')
    z = slice(j - int(0.01 * SR), j + int(0.01 * SR))
    ax[1].plot(t[z] * 1000, joined[z], lw=0.8, marker='.', ms=2, color='#222'); ax[1].axvline(0, color='r', lw=0.8)
    ax[1].set_xlabel('ms around the seam', fontsize=7)
    ax[2].specgram(joined + 1e-9, NFFT=1024, Fs=SR, noverlap=768, cmap='magma', vmin=-120, vmax=-20,
                   xextent=(t[0], t[-1]))
    ax[2].axvline(0, color='cyan', lw=0.8); ax[2].set_ylim(0, 16000)
    for a_ in ax:
        a_.tick_params(labelsize=6)
    fig.tight_layout(pad=0.3)
    fig.savefig(path, dpi=90)
    plt.close(fig)


def logspec(x, hop=120, n=2048):
    """Log magnitude in 64 log-spaced bands up to ~14 kHz, `hop` samples per frame."""
    m = mono(x)
    w = np.hanning(n).astype(np.float32)
    fr = 1 + (len(m) - n) // hop
    idx = np.arange(n)[None, :] + hop * np.arange(fr)[:, None]
    S = np.abs(np.fft.rfft(m[idx] * w, axis=1))[:, :600]
    edges = np.unique(np.geomspace(2, 600, 65).astype(int))
    B = np.stack([S[:, edges[i]:edges[i + 1]].sum(1) for i in range(len(edges) - 1)], 1)
    B = np.log1p(B * 10)
    return B - B.mean(1, keepdims=True)


def spec_lag(a_sig, b_sig, max_s=0.08, hop=120):
    """Seconds by which the content of `a_sig` lags `b_sig` (a(t + lag) ~ b(t)), and the mean cosine similarity.
    Re-synthesised copies (the inpainting 'kept' chunks) match in spectrum but not in phase, so align spectra."""
    A, B = logspec(a_sig, hop), logspec(b_sig, hop)
    nA = A / (np.linalg.norm(A, axis=1, keepdims=True) + 1e-9)
    nB = B / (np.linalg.norm(B, axis=1, keepdims=True) + 1e-9)
    maxlag = int(max_s * SR / hop)
    best = (-2.0, 0)
    for L in range(-maxlag, maxlag + 1):
        a = nA[max(0, L):len(nA) + min(0, L)]
        b = nB[max(0, -L):len(nB) + min(0, -L)]
        k = min(len(a), len(b))
        c = float(np.mean(np.sum(a[:k] * b[:k], 1)))
        if c > best[0]:
            best = (c, L)
    return best[1] * hop / SR, best[0]


def build(track, take, out=None):
    d = os.path.join(RAW_MUSIC, track)
    lp = load_json(os.path.join(d, f't{take}_loop.json'))
    s = decode(os.path.join(d, f't{take}.wav'))
    p = decode(os.path.join(d, f't{take}_loop.wav'))
    r0, r1 = lp['ranges_ms']
    e0 = r0['start_ms'] / 1000  # take time of pass[0]
    a0 = r1['start_ms'] / 1000  # take time of the head ref
    head_at = TAIL + lp['glue_ms'] / 1000  # nominal pass time of the head ref
    win = 2.5
    # 1. splice in the middle of the tail ref. Pass time q ~ take time e0 + q + lag1.
    q0 = TAIL / 2 - win / 2
    lag1, c1 = spec_lag(p[int(q0 * SR):int((q0 + win) * SR)], s[int((e0 + q0) * SR):int((e0 + q0 + win) * SR)])
    cut_pass = int(TAIL / 2 * SR)
    o_take = int(round((e0 + TAIL / 2 - lag1) * SR))  # take sample that sounds like pass[cut_pass]
    xf = int(4 * XF * SR)
    wv = np.linspace(0, np.pi / 2, xf)[:, None]
    head = s[:o_take].copy()
    head[-xf:] = s[o_take - xf:o_take] * np.cos(wv) + p[cut_pass - xf:cut_pass] * np.sin(wv)
    f = np.concatenate([head, p[cut_pass:]])
    # 2. the head ref: pass time head_at + u ~ take time a0 + u - lag2 (lag2 > 0: the copy sounds later)
    u0 = HEAD / 2 - win
    lag2, c2 = spec_lag(p[int((head_at + u0) * SR):int((head_at + u0 + win) * SR)],
                        s[int((a0 + u0) * SR):int((a0 + u0 + win) * SR)])
    t_end = a0 + HEAD / 2
    q_end = head_at + HEAD / 2 + lag2  # pass time that sounds like take time t_end
    end = len(head) + int(round(q_end * SR)) - cut_pass
    ls = int(round(t_end * SR))
    f = f[:end]
    # 3. bake the seam: the last 2*XF of the file crossfade into the audio that precedes loopStart (equal power: the
    # two are the same music with different phase)
    xs = int(2 * XF * SR)
    w = np.linspace(0, np.pi / 2, xs)[:, None]
    f[-xs:] = f[-xs:] * np.cos(w) + f[ls - xs:ls] * np.sin(w)
    # 4. loudness
    g_db = TARGET_LUFS - lufs(f)
    y = f * 10 ** (g_db / 20)
    tp = true_peak_db(y)
    if tp > MAX_TP:
        y *= 10 ** ((MAX_TP - 0.1 - tp) / 20)
    out = out or os.path.join(LOCAL, 'music', track, f't{take}.ogg')
    encode_opus(y.astype(np.float32), out, bitrate='112k')
    # 5. verify on the decoded file
    dec = decode(out, channels=2)
    seam, joined = seam_metrics(dec, ls)
    raw_seam, _ = seam_metrics(y, ls)
    os.makedirs(WORK, exist_ok=True)
    tag = f'{track}_t{take}'
    seam_png(joined, os.path.join(WORK, f'{tag}_seam.png'), f'{track} t{take} decoded ogg')
    loop_start = ls / SR
    spectrogram_png(dec, os.path.join(WORK, f'{tag}_full.png'), title=f'{track} t{take} final ogg; loopStart '
                    f'{loop_start:.3f} s', marks=[loop_start], width=14, height=3)
    info = {'track': track, 'take': take, 'file': out, 'seconds': round(len(dec) / SR, 4),
            'samples_in': len(y), 'samples_decoded': len(dec), 'loopStart': round(loop_start, 4),
            'loop_seconds': round((len(y) - ls) / SR, 3), 'bpm': lp['bpm'],
            'bars_in_loop': round((len(y) - ls) / SR / lp['bar'], 3),
            'lufs': round(lufs(dec), 2), 'true_peak_db': round(true_peak_db(dec), 2), 'gain_db': round(g_db, 2),
            'splice_sim': round(c1, 4), 'splice_lag_ms': round(lag1 * 1000, 1), 'head_sim': round(c2, 4),
            'head_lag_ms': round(lag2 * 1000, 1), 'splice_at': round(o_take / SR, 3),
            'seam_decoded': seam, 'seam_premaster': raw_seam, 'bytes': os.path.getsize(out)}
    save_json(os.path.join(WORK, f'{tag}.json'), info)
    print(json.dumps(info))
    return info


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['pass', 'build', 'points'])
    ap.add_argument('track')
    ap.add_argument('take', type=int)
    ap.add_argument('--out')
    a = ap.parse_args()
    if a.cmd == 'points':
        print(json.dumps(plan_points(a.track, a.take)))
    elif a.cmd == 'pass':
        do_pass(a.track, a.take)
    else:
        build(a.track, a.take, a.out)
