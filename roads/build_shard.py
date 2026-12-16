"""Builds one group of road map packs (one job of .github/workflows/road-packs.yml).

    python build_shard.py <shards.json> <group number> <out dir>

For each pack: download its Geofabrik extract, build <id>.jwrp and <id>.meta.json (what the
catalogue lists), then delete the extract to keep disk use low. Geofabrik slows and sometimes cuts
big downloads, so a cut download carries on where it stopped, and a pack that still fails gets one
more try after the rest of the group. A pack that fails twice is skipped until next month.
"""

import json
import os
import sys
import time
import traceback
import urllib.request

from build_pack import main as build

AGENT = 'jetwing-data road packs'


def download(url, path, size, tries=6):
    """Downloads url to path, resuming after a cut connection."""
    if os.path.exists(path):
        os.remove(path)
    for attempt in range(tries):
        have = os.path.getsize(path) if os.path.exists(path) else 0
        if size and have >= size:
            return
        headers = {'User-Agent': AGENT}
        if have:
            headers['Range'] = f'bytes={have}-'
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=120) as r:
                mode = 'ab' if have and r.status == 206 else 'wb'
                with open(path, mode) as f:
                    while chunk := r.read(1 << 20):
                        f.write(chunk)
            if not size or os.path.getsize(path) >= size:
                return
        except Exception as e:
            print(f'   download cut ({e}), try {attempt + 2} of {tries}', flush=True)
            time.sleep(30 * (attempt + 1))
    raise RuntimeError(f'could not download {url}')


def build_one(p, out_dir):
    src = os.path.join(out_dir, 'extract.osm.pbf')
    try:
        print(f"== {p['name']} ({p['pbf_bytes'] / 1e6:.0f} MB extract)", flush=True)
        download(p['pbf'], src, p['pbf_bytes'])
        # Written under a temporary name, so a build cut off by the time limit is never uploaded.
        part = os.path.join(out_dir, f"{p['id']}.jwrp.part")
        info = build(src, part)
        meta = {'id': p['id'], 'name': p['name'], 'countries': p['countries'], **info}
        with open(os.path.join(out_dir, f"{p['id']}.meta.json"), 'w', encoding='utf-8') as f:
            json.dump(meta, f, ensure_ascii=False)
        os.replace(part, os.path.join(out_dir, f"{p['id']}.jwrp"))
        return True
    except Exception:
        traceback.print_exc()
        print(f"!! failed {p['id']}", flush=True)
        return False
    finally:
        if os.path.exists(src):
            os.remove(src)


def main(shards_path, group, out_dir):
    with open(shards_path, encoding='utf-8') as f:
        packs = json.load(f)[group]
    os.makedirs(out_dir, exist_ok=True)
    failed = [p for p in packs if not build_one(p, out_dir)]
    if failed:
        print(f'== second try for {len(failed)} pack(s)', flush=True)
        failed = [p for p in failed if not build_one(p, out_dir)]
    for p in failed:
        print(f"!! skipped {p['id']}", flush=True)


if __name__ == '__main__':
    main(sys.argv[1], int(sys.argv[2]), sys.argv[3])
