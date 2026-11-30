#!/usr/bin/env python3
"""Budget-guarded wrapper around the `elevenlabs` CLI. EVERY paid ElevenLabs call of the audio-v2 work goes through it.

usage:
  python3 scripts/assets/eleven.py run --tag <tag> --asset <id> sfx   --json '<body>' --out <file.mp3> [--format-out mp3_44100_128]
  python3 scripts/assets/eleven.py run --tag <tag> --asset <id> music --json '<body>' --out <file.mp3> [--format-out mp3_48000_192]
  python3 scripts/assets/eleven.py run --tag <tag> --asset <id> plan  --json '<body>' --out <plan.json>   # composition-plan create
  python3 scripts/assets/eleven.py spend           # totals per tag and overall, against the caps
  python3 scripts/assets/eleven.py estimate sfx|music --json '<body>'   # projected credits, no call

* `sfx`   = `elevenlabs text-to-sound-effects convert`, `music` = `elevenlabs music compose`,
  `plan`  = `elevenlabs music composition-plan create` (a JSON plan; logged too, whatever it costs).
* The CLI runs with `--format http --no-retry`: the status line and headers are split from the body, the body is
  written to --out, the `character-cost` header (credits) is logged. Any non-2xx status prints the JSON error and
  exits non-zero (nothing is written, nothing logged unless the server says it charged).
* Music responses carry NO `character-cost` header: the ledger logs the measured rate (credits/s of music, from the
  usage API: 1279 credits for 93 s of music_v2_5 = 13.75/s) and marks `credits_source: "rate"`. `spend` also asks
  the usage API (`elevenlabs usage get`, credits per product since the first ledger line) so the two can be compared;
  the budget guard uses the larger of ledger and API totals.
* Before calling, the cost is projected from the ledger (highest credits/second seen for that kind, or a
  conservative default) and the call is REFUSED when the total or the tag's cap would be exceeded.
* Ledger: $DS_ELEVEN_LEDGER or <main checkout>/local/assets-v2/eleven-spend.jsonl (shared by every worktree).
  Caps: <ledger dir>/eleven-budgets.json {"total": 60000, "tags": {"music": 35000, "sfx": 20000}}.
* The API key is read by the CLI itself; this script never touches it.
"""
import json, os, re, subprocess, sys, time

LEDGER = os.environ.get('DS_ELEVEN_LEDGER', '/Users/noghartt/www/dungeonslash/local/assets-v2/eleven-spend.jsonl')
BUDGETS = os.path.join(os.path.dirname(LEDGER), 'eleven-budgets.json')

# Conservative credits per second until the ledger has a measurement of that kind.
DEFAULT_RATE = {'sfx': 40.0, 'music': 60.0, 'plan': 0.0}
# Measured (usage API, 2026-11-30): music_v2_5 bills 13.75 credits per second of requested music.
MUSIC_RATE = 13.75
FLAGS_WITH_VALUE = ('--tag', '--asset', '--json', '--out', '--format-out')
COMMANDS = {
    'sfx': ['text-to-sound-effects', 'convert'],
    'music': ['music', 'compose'],
    'plan': ['music', 'composition-plan', 'create'],
}


def ledger():
    if not os.path.exists(LEDGER):
        return []
    return [json.loads(l) for l in open(LEDGER) if l.strip()]


def budgets():
    if os.path.exists(BUDGETS):
        return json.load(open(BUDGETS))
    return {'total': 60000, 'tags': {}}


def param(args, name, default=None):
    for i, a in enumerate(args):
        if a == f'--{name}' and i + 1 < len(args):
            return args[i + 1]
        if a.startswith(f'--{name}='):
            return a.split('=', 1)[1]
    return default


def seconds_of(kind, body):
    if kind == 'sfx':
        return float(body.get('duration_seconds') or 5.0)
    if kind == 'music' and body.get('composition_plan'):
        plan = body['composition_plan']
        if isinstance(plan, str):
            plan = json.loads(plan)
        parts = plan.get('chunks') or plan.get('sections') or []
        total = 0
        for c in parts:
            if 'duration_ms' in c:
                total += c['duration_ms']
            elif 'range' in c:
                total += c['range']['end_ms'] - c['range']['start_ms']
        return total / 1000
    return (body.get('music_length_ms') or 60000) / 1000


def rate_of(kind, rows):
    if kind == 'music':
        return MUSIC_RATE
    seen = [r['credits'] / r['seconds'] for r in rows if r.get('kind') == kind and r.get('seconds') and r.get('credits')]
    return max(seen) if seen else DEFAULT_RATE[kind]


def estimate(kind, body, rows):
    if kind == 'plan':
        return 0
    return round(rate_of(kind, rows) * seconds_of(kind, body) * 1.1 + 5)


def spend(rows=None):
    rows = ledger() if rows is None else rows
    tags = {}
    for r in rows:
        tags[r['tag']] = tags.get(r['tag'], 0) + r['credits']
    return sum(r['credits'] for r in rows), tags


def api_usage(since_ms):
    """Credits per product type since `since_ms` from the usage API (None when it cannot be read)."""
    now = int(time.time() * 1000)
    start = since_ms - since_ms % 3600000
    try:
        p = subprocess.run(['elevenlabs', 'usage', 'get', '--start-unix', str(start), '--end-unix', str(now),
                            '--metric', 'credits', '--aggregation-interval', 'cumulative',
                            '--breakdown-type', 'product_type', '--format', 'json'],
                           capture_output=True, text=True, timeout=30)
        d = json.loads(p.stdout)
        return {k: round(sum(v)) for k, v in d['usage'].items()}
    except Exception:
        return None


def first_ms(rows):
    if not rows:
        return int(time.time() * 1000)
    return int(time.mktime(time.strptime(rows[0]['t'], '%Y-%m-%dT%H:%M:%S')) * 1000)


def split_http(raw):
    """`--format http` output -> (status, headers{lower: value}, body bytes). Skips interim 1xx responses."""
    while True:
        cut = raw.find(b'\r\n\r\n')
        sep = 4
        alt = raw.find(b'\n\n')
        if cut < 0 or (0 <= alt < cut):
            cut, sep = alt, 2
        if cut < 0:
            raise ValueError('no header/body separator in the CLI output')
        head, raw = raw[:cut].decode('latin-1'), raw[cut + sep:]
        lines = head.splitlines()
        m = re.match(r'HTTP/\S+\s+(\d+)', lines[0])
        if not m:
            raise ValueError(f'unexpected status line: {lines[0]!r}')
        status = int(m.group(1))
        if 100 <= status < 200 and raw.startswith(b'HTTP/'):
            continue
        headers = {}
        for l in lines[1:]:
            if ':' in l:
                k, v = l.split(':', 1)
                headers[k.strip().lower()] = v.strip()
        return status, headers, raw


def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(2)
    cmd = sys.argv[1]
    if cmd == 'spend':
        rows = ledger()
        total, tags = spend(rows)
        b = budgets()
        kinds = {}
        for r in rows:
            k = kinds.setdefault(r.get('kind', '?'), {'calls': 0, 'credits': 0, 'seconds': 0.0})
            k['calls'] += 1; k['credits'] += r['credits']; k['seconds'] = round(k['seconds'] + (r.get('seconds') or 0), 2)
        api = api_usage(first_ms(rows))
        print(json.dumps({'total_credits': total, 'cap': b.get('total'), 'tags': tags, 'tag_caps': b.get('tags', {}),
                          'kinds': kinds, 'rates_per_s': {k: round(rate_of(k, rows), 2) for k in ('sfx', 'music')},
                          'api_usage_since_first_call': api,
                          'api_total': sum(api.values()) if api else None}, indent=1))
        return
    if cmd == 'estimate':
        kind = sys.argv[2]
        body = json.loads(param(sys.argv, 'json'))
        print(estimate(kind, body, ledger()))
        return
    if cmd != 'run':
        print(__doc__); sys.exit(2)
    args = sys.argv[2:]
    tag, asset, out = param(args, 'tag'), param(args, 'asset'), param(args, 'out')
    body_s = param(args, 'json')
    fmt = param(args, 'format-out')
    positional, skip = [], False
    for a in args:
        if skip:
            skip = False; continue
        if a in FLAGS_WITH_VALUE:
            skip = True; continue
        if not a.startswith('--'):
            positional.append(a)
    if not (tag and asset and out and body_s and len(positional) == 1 and positional[0] in COMMANDS):
        sys.exit(f'eleven.py run needs --tag, --asset, ONE of sfx|music|plan, --json and --out (got {positional})')
    kind = positional[0]
    body = json.loads(body_s)
    rows = ledger()
    est = estimate(kind, body, rows)
    total, tags = spend(rows)
    b = budgets()
    if os.environ.get('DS_ELEVEN_API_CHECK', '1') != '0':
        api = api_usage(first_ms(rows))
        if api:
            total = max(total, sum(api.values()))
    if total + est > b.get('total', 60000):
        sys.exit(f'REFUSED: total {total} + ~{est} > cap {b.get("total")}')
    cap = b.get('tags', {}).get(tag)
    if cap is not None and tags.get(tag, 0) + est > cap:
        sys.exit(f'REFUSED: tag {tag} {tags.get(tag, 0)} + ~{est} > tag cap {cap}')
    cli = ['elevenlabs', *COMMANDS[kind], '--json', json.dumps(body), '--format', 'http', '--no-retry']
    if fmt:
        cli += ['--output-format', fmt]
    t0 = time.time()
    proc = subprocess.run(cli, capture_output=True)
    dt = round(time.time() - t0, 1)
    if proc.stderr:
        sys.stderr.write(proc.stderr.decode('utf-8', 'replace'))
    try:
        status, headers, data = split_http(proc.stdout)
    except ValueError as e:
        sys.stderr.write(proc.stdout[:2000].decode('utf-8', 'replace') + '\n')
        sys.exit(f'FAILED ({kind} {asset}): {e}; exit {proc.returncode}')
    credits = int(float(headers.get('character-cost', '0') or 0))
    source = 'header'
    if kind == 'music' and 'character-cost' not in headers and 200 <= status < 300:
        credits, source = round(MUSIC_RATE * seconds_of(kind, body)), 'rate'
    rid = headers.get('request-id') or headers.get('x-request-id') or headers.get('x-trace-id')
    song = headers.get('song-id')
    if not (200 <= status < 300):
        try:
            err = json.dumps(json.loads(data), indent=1)
        except Exception:
            err = data[:2000].decode('utf-8', 'replace')
        sys.stderr.write(f'HTTP {status} for {kind} {asset}:\n{err}\n')
        if credits:  # never happens in practice, but a charge must be logged
            with open(LEDGER, 'a') as f:
                f.write(json.dumps({'t': time.strftime('%Y-%m-%dT%H:%M:%S'), 'tag': tag, 'asset': asset, 'kind': kind,
                                    'request_id': rid, 'credits': credits, 'seconds': 0, 'status': status}) + '\n')
        sys.exit(1)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, 'wb') as f:
        f.write(data)
    row = {'t': time.strftime('%Y-%m-%dT%H:%M:%S'), 'tag': tag, 'asset': asset, 'kind': kind, 'request_id': rid,
           'song_id': song, 'credits': credits, 'credits_source': source,
           'seconds': seconds_of(kind, body) if kind != 'plan' else 0,
           'estimate': est, 'out': os.path.abspath(out), 'bytes': len(data), 'wall_s': dt}
    os.makedirs(os.path.dirname(LEDGER), exist_ok=True)
    with open(LEDGER, 'a') as f:
        f.write(json.dumps(row) + '\n')
    print(json.dumps({**row, 'headers': {k: v for k, v in headers.items()
                                         if k in ('character-cost', 'request-id', 'song-id', 'x-trace-id',
                                                  'content-type', 'history-item-id')}}))
    print(f'# logged {credits} credits; total now {total + credits} / {b.get("total")}', file=sys.stderr)


if __name__ == '__main__':
    main()
