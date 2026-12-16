"""Writes index.json, the list of road map packs the app reads (src/logic/roadPacks.ts).

    python write_catalogue.py <folder of *.meta.json> <download base URL> <out index.json> [plan packs.json]

Every pack file on the "roads" release is listed, so a pack is never dropped from the list while
its file is there:
- packs built this run: from their <id>.meta.json (written by build_shard.py);
- packs not rebuilt this time (failed, or their group ran out of time): last list's entry, or if
  the last list doesn't have it, worked out from the file's own header (its tiles and build date)
  plus its name from the plan.
"""

import glob
import json
import os
import struct
import sys
import time
import urllib.request

TILE_DEG = 0.25
UA = {'User-Agent': 'jetwing-data road packs'}


def fetch(url, headers=None, tries=5):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={**UA, **(headers or {})})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:
            if attempt == tries - 1:
                raise
            print(f'.. {url} failed ({e}), trying again', flush=True)
            time.sleep(10 * (attempt + 1))


def release_assets():
    """{pack id: size in bytes} for every .jwrp on the roads release."""
    repo = os.environ.get('GITHUB_REPOSITORY', 'WingJei/jetwing-data')
    headers = {'Accept': 'application/vnd.github+json'}
    if os.environ.get('GH_TOKEN'):
        headers['Authorization'] = f"Bearer {os.environ['GH_TOKEN']}"
    release = json.loads(fetch(f'https://api.github.com/repos/{repo}/releases/tags/roads', headers))
    out = {}
    page = 1
    while True:
        assets = json.loads(fetch(f"https://api.github.com/repos/{repo}/releases/{release['id']}/assets?per_page=100&page={page}", headers))
        if not assets:
            return out
        for a in assets:
            if a['name'].endswith('.jwrp'):
                out[a['name'][:-5]] = a['size']
        page += 1


def from_header(url):
    """Build date and area of a pack file, read from its header only."""
    head = fetch(url, {'Range': 'bytes=0-15'})
    magic, (version, n, built) = head[:4], struct.unpack('<III', head[4:16])
    if magic != b'JWRP' or version != 1 or n == 0:
        return None
    index = fetch(url, {'Range': f'bytes=16-{16 + 12 * n - 1}'})
    rows = [struct.unpack_from('<hh', index, 12 * i)[0] for i in range(n)]
    cols = [struct.unpack_from('<hh', index, 12 * i)[1] for i in range(n)]
    # south, west, north, east (as build_pack.py writes it)
    return {'built': built, 'bbox': [min(rows) * TILE_DEG, min(cols) * TILE_DEG, (max(rows) + 1) * TILE_DEG, (max(cols) + 1) * TILE_DEG]}


def main(meta_dir, base_url, out, plan_path=None):
    base = base_url.rstrip('/')
    packs = {}
    for path in sorted(glob.glob(os.path.join(meta_dir, '**', '*.meta.json'), recursive=True)):
        with open(path, encoding='utf-8') as f:
            m = json.load(f)
        packs[m['id']] = m
    built_now = len(packs)

    try:
        previous = {p['id']: p for p in json.loads(fetch(f'{base}/index.json'))['packs']}
    except Exception as e:
        print(f'.. no previous list ({e})')
        previous = {}
    planned = {}
    if plan_path and os.path.exists(plan_path):
        with open(plan_path, encoding='utf-8') as f:
            planned = {p['id']: p for p in json.load(f)}

    files = release_assets()
    kept = recovered = 0
    for pid, size in sorted(files.items()):
        if pid in packs:
            continue
        if pid in previous:
            packs[pid] = {k: v for k, v in previous[pid].items() if k != 'url'}
            # A planned name or codes may have changed since (e.g. Hong Kong got its own code).
            if pid in planned:
                packs[pid].update(name=planned[pid]['name'], countries=planned[pid]['countries'])
            packs[pid]['bytes'] = size
            kept += 1
        elif pid in planned:
            info = from_header(f'{base}/{pid}.jwrp')
            if info:
                packs[pid] = {'id': pid, 'name': planned[pid]['name'], 'countries': planned[pid]['countries'], 'bytes': size, **info}
                recovered += 1
    # Only packs whose file is really there.
    listed = [dict(p, url=f'{base}/{pid}.jwrp') for pid, p in sorted(packs.items()) if pid in files]
    if len(listed) < 50:
        raise SystemExit(f'Only {len(listed)} packs: not publishing a short list')
    built = max(p['built'] for p in listed)
    with open(out, 'w', encoding='utf-8') as f:
        json.dump({'built': built, 'packs': listed}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(listed)} packs listed ({built_now} built now, {kept} kept from the last list, {recovered} read from their files) -> {out}')


if __name__ == '__main__':
    main(*sys.argv[1:5])
