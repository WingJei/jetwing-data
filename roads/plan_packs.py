"""Decides which road map packs to build, from Geofabrik's list of OpenStreetMap extracts.

One pack per country; a country whose extract is bigger than SPLIT_BYTES comes as its areas
(states, provinces) instead, if Geofabrik has them. Writes packs.json (every pack) and
shards.json (the packs split into groups of about equal size, one group per build job).

    python plan_packs.py <index-v1-nogeom.json> <out dir> [shards]
"""

import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

SPLIT_BYTES = 700_000_000
# Groups of areas listed next to the same areas (the US has both regions and states): skip them.
OVERLAPS = {'us-midwest', 'us-northeast', 'us-pacific', 'us-south', 'us-west'}
# Areas Geofabrik lists without their own country codes (they would show as their parent's).
CODES = {'hong-kong': ['HK'], 'macau': ['MO'], 'gcc-states': ['QA', 'AE', 'OM', 'BH', 'KW', 'SA']}


def size_of(url, tries=6):
    # Geofabrik turns busy callers away for a while: wait and ask again.
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, method='HEAD', headers={'User-Agent': 'jetwing-data road packs'})
            with urllib.request.urlopen(req, timeout=60) as r:
                return int(r.headers.get('Content-Length') or 0)
        except Exception as e:
            if attempt == tries - 1:
                raise
            print(f'.. size of {url} failed ({e}), trying again', flush=True)
            time.sleep(20 * (attempt + 1))


def main(index_path, out_dir, shards=20):
    with open(index_path, encoding='utf-8') as f:
        regions = [x['properties'] for x in json.load(f)['features']]
    by_id = {r['id']: r for r in regions}
    children = {}
    for r in regions:
        children.setdefault(r.get('parent'), []).append(r)

    def iso(r):
        return r.get('iso3166-1:alpha2') or []

    # Countries: regions with country codes whose parent isn't the same country.
    countries = [r for r in regions if iso(r) and not (r.get('parent') in by_id and iso(by_id[r['parent']]))]
    packs = []
    # Every extract's size, 4 at a time.
    with_pbf = [r for r in regions if 'pbf' in r.get('urls', {})]
    with ThreadPoolExecutor(4) as pool:
        sizes = dict(zip([r['id'] for r in with_pbf], pool.map(lambda r: size_of(r['urls']['pbf']), with_pbf)))

    def add(r, codes, country_name):
        url = r['urls']['pbf']
        size = sizes.get(r['id'], 0)
        kids = [k for k in children.get(r['id'], []) if 'pbf' in k.get('urls', {}) and k['id'] not in OVERLAPS]
        if size > SPLIT_BYTES and kids:
            for k in kids:
                add(k, CODES.get(k['id'], codes), country_name)
            return
        name = r['name'] if r['name'] == country_name or r['id'] in CODES else f"{r['name']}, {country_name}"
        packs.append({'id': r['id'].replace('/', '-'), 'name': name, 'countries': codes, 'pbf': url, 'pbf_bytes': size})

    for c in countries:
        add(c, CODES.get(c['id'], iso(c)), c['name'])
    print(f'{len(packs)} packs from {len(countries)} countries, {sum(p["pbf_bytes"] for p in packs) / 1e9:.1f} GB of extracts')

    # Biggest first into the lightest group.
    groups = [[] for _ in range(shards)]
    load = [0] * shards
    for p in sorted(packs, key=lambda p: -p['pbf_bytes']):
        i = load.index(min(load))
        groups[i].append(p)
        load[i] += p['pbf_bytes']
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, 'packs.json'), 'w', encoding='utf-8') as f:
        json.dump(packs, f, ensure_ascii=False, indent=1)
    with open(os.path.join(out_dir, 'shards.json'), 'w', encoding='utf-8') as f:
        json.dump(groups, f, ensure_ascii=False)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 20)
