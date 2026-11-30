#!/usr/bin/env python3
"""Budget-guarded wrapper around `genmedia run` (fal.ai). EVERY paid fal call of the assets-v2 work goes through it.

usage:
  python3 scripts/assets/fal.py run --tag <worker> --asset <asset-id> <endpoint> [genmedia params...]
  python3 scripts/assets/fal.py spend            # totals per tag and overall
  python3 scripts/assets/fal.py status|upload ...  # forwarded to genmedia unchanged (free)

* Estimates the cost before submitting (unit price x images or seconds of video), refuses when the overall total or
  the tag's own cap would be exceeded, appends one JSON line per submitted job to the shared ledger, and prints
  genmedia's JSON (request_id ...). `--async --json` are added if missing.
* Ledger: $DS_ASSET_LEDGER or <main checkout>/local/assets-v2/spend.jsonl (shared by every worktree).
  Caps: <ledger dir>/budgets.json {"total": 35, "tags": {"enemies": 10, ...}}.
"""
import json, os, subprocess, sys, time

LEDGER = os.environ.get('DS_ASSET_LEDGER', '/Users/noghartt/www/dungeonslash/local/assets-v2/spend.jsonl')
BUDGETS = os.path.join(os.path.dirname(LEDGER), 'budgets.json')

# USD per unit (genmedia pricing <endpoint>); unit 'images' or 'seconds'
PRICES = {
    'fal-ai/nano-banana-pro/edit': (0.15, 'images'),
    'fal-ai/nano-banana-pro': (0.15, 'images'),
    'bytedance/seedream/v5.5/edit': (0.03, 'images'),
    'kling/v4/image-to-video': (0.157, 'seconds'),
    'alibaba/wan-3.0/image-to-video': (0.05, 'seconds'),
}
DEFAULT_SECONDS = {'kling/v4/image-to-video': 5, 'alibaba/wan-3.0/image-to-video': 5}


def ledger():
    if not os.path.exists(LEDGER):
        return []
    return [json.loads(l) for l in open(LEDGER) if l.strip()]


def budgets():
    if os.path.exists(BUDGETS):
        return json.load(open(BUDGETS))
    return {'total': 35, 'tags': {}}


def param(args, name, default=None):
    for i, a in enumerate(args):
        if a == f'--{name}' and i + 1 < len(args):
            return args[i + 1]
        if a.startswith(f'--{name}='):
            return a.split('=', 1)[1]
    return default


def price_of(endpoint, args):
    if endpoint not in PRICES:
        out = subprocess.run(['genmedia', 'pricing', endpoint, '--json'], capture_output=True, text=True)
        p = json.loads(out.stdout)['prices'][0]
        unit_price, unit = p['unit_price'], p['unit']
    else:
        unit_price, unit = PRICES[endpoint]
    if unit.startswith('second'):
        secs = float(param(args, 'duration', DEFAULT_SECONDS.get(endpoint, 5)))
        return round(unit_price * secs, 4)
    n = int(param(args, 'num_images', 1))
    return round(unit_price * n, 4)


def spend(rows=None):
    rows = ledger() if rows is None else rows
    tags = {}
    for r in rows:
        tags[r['tag']] = round(tags.get(r['tag'], 0) + r['usd'], 4)
    return round(sum(r['usd'] for r in rows), 4), tags


def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(2)
    cmd = sys.argv[1]
    if cmd in ('status', 'upload', 'schema', 'pricing'):
        os.execvp('genmedia', ['genmedia', *sys.argv[1:]])
    if cmd == 'unlog':
        rows = [r for r in ledger() if r['request_id'] != sys.argv[2]]
        with open(LEDGER, 'w') as f:
            f.writelines(json.dumps(r) + '\n' for r in rows)
        return
    if cmd == 'spend':
        total, tags = spend()
        b = budgets()
        print(json.dumps({'total_usd': total, 'cap_usd': b.get('total'), 'tags': tags, 'tag_caps': b.get('tags', {})}, indent=1))
        return
    if cmd != 'run':
        print(__doc__); sys.exit(2)
    args = sys.argv[2:]
    tag = param(args, 'tag'); asset = param(args, 'asset')
    if not tag or not asset:
        sys.exit('fal.py run needs --tag <worker> and --asset <asset-id>')
    rest = []
    skip = False
    for i, a in enumerate(args):
        if skip:
            skip = False; continue
        if a in ('--tag', '--asset'):
            skip = True; continue
        rest.append(a)
    endpoint, gargs = rest[0], rest[1:]
    usd = price_of(endpoint, gargs)
    total, tags = spend()
    b = budgets()
    if total + usd > b.get('total', 35):
        sys.exit(f'REFUSED: total ${total:.2f} + ${usd:.2f} > cap ${b.get("total")}')
    cap = b.get('tags', {}).get(tag)
    if cap is not None and tags.get(tag, 0) + usd > cap:
        sys.exit(f'REFUSED: tag {tag} ${tags.get(tag, 0):.2f} + ${usd:.2f} > tag cap ${cap}')
    sync = '--sync' in gargs
    gargs = [g for g in gargs if g != '--sync']
    if not sync and '--async' not in gargs:
        gargs.append('--async')
    if '--json' not in gargs:
        gargs.append('--json')
    out = subprocess.run(['genmedia', 'run', endpoint, *gargs], capture_output=True, text=True)
    print(out.stdout, end=''); print(out.stderr, end='', file=sys.stderr)
    try:
        res = json.loads(out.stdout)
        # async: a submitted request id; sync: only a completed result is billed (errors carry details.request_id)
        rid = res.get('request_id') if (not sync or res.get('status') == 'completed') else None
    except Exception:
        rid = None
    if rid:
        os.makedirs(os.path.dirname(LEDGER), exist_ok=True)
        with open(LEDGER, 'a') as f:
            f.write(json.dumps({'t': time.strftime('%Y-%m-%dT%H:%M:%S'), 'tag': tag, 'asset': asset, 'endpoint': endpoint,
                                'request_id': rid, 'usd': usd}) + '\n')
        print(f'# logged ${usd:.3f}; total now ${total + usd:.2f}', file=sys.stderr)
    else:
        sys.exit(out.returncode or 1)


if __name__ == '__main__':
    main()
