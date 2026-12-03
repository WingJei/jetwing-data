// One-off helper (run by hand, not in the weekly job): finds where each car park in data.gov.sg
// "Carpark Rates" is, using OpenStreetMap's free Nominatim search (1 request a second, per its
// usage policy), and saves them in mall-places.json, which is committed. Only names not in the file
// yet are looked up, so a new mall costs one request. Check odd results by hand afterwards.
//   node geocode-malls.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MALL_API } from './mallRates.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FILE = join(here, 'mall-places.json');
const headers = { 'user-agent': 'jetwing-data car park geocoder (weekly open-data file; github.com/wingjei/jetwing-data)' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Names as written by data.gov.sg → a search phrase OpenStreetMap understands. */
export function searchName(name) {
  return name
    .replace(/\(.*?\)/g, '')
    .replace(/\bOff-Street\b/i, '')
    .replace(/\s+-\s+.*$/, '')
    .trim();
}

const places = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
const res = await fetch(MALL_API, { headers });
const rows = (await res.json()).result.records;
let found = 0;
let missed = 0;
for (const r of rows) {
  const name = r.carpark.trim();
  if (places[name] !== undefined) continue;
  const q = `${searchName(name)}, Singapore`;
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=sg&limit=1&q=${encodeURIComponent(q)}`;
  try {
    const hit = (await (await fetch(url, { headers })).json())[0];
    if (hit) {
      places[name] = [Math.round(Number(hit.lat) * 1e5) / 1e5, Math.round(Number(hit.lon) * 1e5) / 1e5];
      found++;
    } else {
      places[name] = null;
      missed++;
      console.log(`not found: ${name}`);
    }
  } catch (e) {
    console.log(`error for ${name}: ${e.message}`);
  }
  writeFileSync(FILE, `${JSON.stringify(places, null, 0).replace(/],"/g, '],\n"').replace(/null,"/g, 'null,\n"')}\n`);
  await wait(1100);
}
console.log(`found ${found}, not found ${missed}, total ${Object.keys(places).length}`);
