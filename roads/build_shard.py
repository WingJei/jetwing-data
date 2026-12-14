"""Builds one group of road map packs (one job of .github/workflows/road-packs.yml).

    python build_shard.py <shards.json> <group number> <out dir>

For each pack: download its Geofabrik extract, build <id>.jwrp and <id>.meta.json (what the
catalogue lists), then delete the extract to keep disk use low. A pack that fails is skipped.
"""

import json
import os
import sys
import traceback
import urllib.request

from build_pack import main as build


def main(shards_path, group, out_dir):
    with open(shards_path, encoding='utf-8') as f:
        packs = json.load(f)[group]
    os.makedirs(out_dir, exist_ok=True)
    for p in packs:
        src = os.path.join(out_dir, 'extract.osm.pbf')
        try:
            print(f"== {p['name']} ({p['pbf_bytes'] / 1e6:.0f} MB extract)", flush=True)
            req = urllib.request.Request(p['pbf'], headers={'User-Agent': 'jetwing-data road packs'})
            with urllib.request.urlopen(req, timeout=600) as r, open(src, 'wb') as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            info = build(src, os.path.join(out_dir, f"{p['id']}.jwrp"))
            meta = {'id': p['id'], 'name': p['name'], 'countries': p['countries'], **info}
            with open(os.path.join(out_dir, f"{p['id']}.meta.json"), 'w', encoding='utf-8') as f:
                json.dump(meta, f, ensure_ascii=False)
        except Exception:
            traceback.print_exc()
            print(f"!! skipped {p['id']}", flush=True)
        finally:
            if os.path.exists(src):
                os.remove(src)


if __name__ == '__main__':
    main(sys.argv[1], int(sys.argv[2]), sys.argv[3])
