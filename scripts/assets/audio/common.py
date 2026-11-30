"""Shared helpers of the audio-v2 pipeline: paths, ffmpeg decode/encode, loudness, plots.

Run everything with `/tmp/ppa-venv/bin/python` (numpy, scipy, soundfile, pyloudnorm, matplotlib); ffmpeg comes from
`nix shell nixpkgs#ffmpeg` (resolved once and cached in FFMPEG below).
"""
import json, os, shutil, subprocess, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
MAIN = '/Users/noghartt/www/dungeonslash'  # main checkout: the uncommitted local/ folder is shared by worktrees
LOCAL = os.environ.get('DS_AUDIO_LOCAL', os.path.join(MAIN, 'local', 'assets-v2', 'audio'))
RAW_SFX = os.path.join(LOCAL, 'raw', 'sfx')
RAW_MUSIC = os.path.join(LOCAL, 'raw', 'music')
PLANS_LOCAL = os.path.join(LOCAL, 'plans')
PACK = os.path.join(REPO, 'assets', 'v2', 'audio')
MANIFESTS = os.path.join(REPO, 'scripts', 'assets', 'manifests', 'audio')
ELEVEN = os.path.join(REPO, 'scripts', 'assets', 'eleven.py')
SR = 48000


def _ffmpeg_bin():
    found = shutil.which('ffmpeg')
    if found:
        return os.path.dirname(found)
    cache = '/tmp/ds-ffmpeg-bin'
    if os.path.exists(cache):
        return open(cache).read().strip()
    out = subprocess.run(['nix', 'shell', 'nixpkgs#ffmpeg', '-c', 'sh', '-c', 'dirname $(which ffmpeg)'],
                         capture_output=True, text=True, check=True).stdout.strip()
    open(cache, 'w').write(out)
    return out


FFBIN = _ffmpeg_bin()
FFMPEG = os.path.join(FFBIN, 'ffmpeg')
FFPROBE = os.path.join(FFBIN, 'ffprobe')


def decode(path, sr=SR, channels=None):
    """Any audio file -> float32 array (frames, ch) at `sr`. Opus pre-skip is honoured by ffmpeg."""
    args = [FFMPEG, '-v', 'error', '-i', path, '-f', 'f32le', '-acodec', 'pcm_f32le', '-ar', str(sr)]
    if channels:
        args += ['-ac', str(channels)]
    probe = channels or int(subprocess.run([FFPROBE, '-v', 'error', '-select_streams', 'a:0', '-show_entries',
                                            'stream=channels', '-of', 'csv=p=0', path],
                                           capture_output=True, text=True, check=True).stdout.strip().split(',')[0])
    raw = subprocess.run(args + ['-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, probe).copy()


def encode_opus(x, path, sr=SR, bitrate='64k', application='audio'):
    """float array (frames, ch) -> Ogg Opus file. Writes a temp 32-bit float WAV first (no clipping on the way)."""
    import soundfile as sf
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp.wav'
    sf.write(tmp, x, sr, subtype='FLOAT')
    subprocess.run([FFMPEG, '-v', 'error', '-y', '-i', tmp, '-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'on',
                    '-application', application, '-frame_duration', '20', '-map_metadata', '-1', path], check=True)
    os.remove(tmp)


def lufs(x, sr=SR):
    import pyloudnorm as pyln
    return pyln.Meter(sr).integrated_loudness(x if x.ndim == 2 else x[:, None])


def true_peak_db(x, sr=SR):
    """4x oversampled peak (dBTP approximation of BS.1770)."""
    from scipy.signal import resample_poly
    y = resample_poly(x, 4, 1, axis=0)
    return 20 * np.log10(max(1e-9, float(np.max(np.abs(y)))))


def peak_db(x):
    return 20 * np.log10(max(1e-9, float(np.max(np.abs(x)))))


def mono(x):
    return x.mean(axis=1) if x.ndim == 2 else x


def spectrogram_png(x, path, sr=SR, title='', width=10, height=2.6, fmax=16000, marks=()):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    m = mono(x)
    fig, axes = plt.subplots(2, 1, figsize=(width, height), sharex=True, gridspec_kw={'height_ratios': [1, 2.2]})
    t = np.arange(len(m)) / sr
    step = max(1, len(m) // 4000)
    axes[0].plot(t[::step], m[::step], lw=0.5, color='#222')
    axes[0].set_ylim(-1, 1)
    axes[0].set_yticks([])
    nfft = 2048 if len(m) > sr * 4 else 512
    axes[1].specgram(m + 1e-9, NFFT=nfft, Fs=sr, noverlap=nfft // 2, cmap='magma', vmin=-120, vmax=-20)
    axes[1].set_ylim(0, fmax)
    for mk in marks:
        for ax in axes:
            ax.axvline(mk, color='cyan', lw=0.8)
    axes[0].set_title(title, fontsize=8, loc='left')
    axes[1].tick_params(labelsize=6)
    fig.tight_layout(pad=0.2)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fig.savefig(path, dpi=90)
    plt.close(fig)


def run_eleven(tag, asset, kind, body, out, fmt=None):
    """One paid call through the budget wrapper; returns its ledger row (dict) or raises."""
    args = [sys.executable if False else 'python3', ELEVEN, 'run', '--tag', tag, '--asset', asset, kind,
            '--json', json.dumps(body), '--out', out]
    if fmt:
        args += ['--format-out', fmt]
    import time
    for attempt in range(30):  # the plan allows 2 concurrent requests: a 429 (not billed) waits and retries
        p = subprocess.run(args, capture_output=True, text=True)
        if p.returncode != 0 and 'HTTP 429' in p.stderr:
            time.sleep(4 + attempt)
            continue
        break
    if p.returncode != 0:
        raise RuntimeError(f'eleven.py failed for {asset}: {p.stderr.strip()[-1500:]}')
    line = [l for l in p.stdout.splitlines() if l.startswith('{')][-1]
    return json.loads(line)


def load_json(path, default=None):
    if os.path.exists(path):
        return json.load(open(path))
    return default


def save_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        json.dump(data, f, indent=1)
        f.write('\n')
