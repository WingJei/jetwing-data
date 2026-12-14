"""Writes index.json, the list of road map packs the app reads (src/logic/roadPacks.ts).

    python write_catalogue.py <folder of *.meta.json> <download base URL> <out index.json>

Each built pack leaves a <id>.meta.json (written by build_shard.sh); packs that failed to build
this month are simply missing, and the app keeps the copy it already has.
"""

import glob
import json
import os
import sys
from datetime import date


def main(meta_dir, base_url, out):
    packs = []
    for path in sorted(glob.glob(os.path.join(meta_dir, '**', '*.meta.json'), recursive=True)):
        with open(path, encoding='utf-8') as f:
            m = json.load(f)
        m['url'] = f"{base_url.rstrip('/')}/{m['id']}.jwrp"
        packs.append(m)
    if len(packs) < 50:
        raise SystemExit(f'Only {len(packs)} packs built: not publishing a short list')
    with open(out, 'w', encoding='utf-8') as f:
        json.dump({'built': int(date.today().strftime('%Y%m%d')), 'packs': packs}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(packs)} packs listed -> {out}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
