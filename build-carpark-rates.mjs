// Weekly car park rate file for JetWing (runs after build-erp-rates.mjs in the jetwing-data repo).
// Source: data.gov.sg "HDB Carpark Information" (public API, no key). HDB charges the same
// published rates at all its car parks, so the file is the car park list plus those rules.
// If data.gov.sg is down, last week's published file is copied so the app keeps working.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HDB_RULES, toCarparks } from './carparks.mjs';
import { fetchHolidays, HOLIDAY_ATTRIBUTION } from './holidays.mjs';
import { MALL_API, toMalls } from './mallRates.mjs';

const API = 'https://data.gov.sg/api/action/datastore_search?resource_id=d_23f946fa557947f93a8043bbef41dd09&limit=5000';
const PUBLISHED = 'https://wingjei.github.io/jetwing-data/carpark-rates.json';
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'site');
// Where each mall is (looked up once by geocode-malls.mjs, committed next to this script).
const PLACES = join(here, 'mall-places.json');
mkdirSync(out, { recursive: true });
const headers = { 'user-agent': 'jetwing-data weekly car park file (GitHub Actions)' };

async function build() {
  const res = await fetch(API, { headers });
  if (!res.ok) throw new Error(`data.gov.sg: HTTP ${res.status}`);
  const body = await res.json();
  const carparks = toCarparks(body?.result?.records ?? []);
  if (carparks.length < 1500) throw new Error(`only ${carparks.length} car parks; something is wrong`);
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const holidays = await fetchHolidays(); // free parking on public holidays too
  const malls = await fetchMalls();
  return {
    format: 'jetwing-carpark-rates',
    version: 1,
    fetched: now.toISOString(),
    attribution: `Contains information from HDB Carpark Information${malls ? ' and Carpark Rates' : ''} accessed on ${day} from data.gov.sg, made available under the terms of the Singapore Open Data Licence version 1.0.${malls ? ' Car park positions © OpenStreetMap contributors (ODbL).' : ''}${holidays ? ` ${HOLIDAY_ATTRIBUTION}` : ''}`,
    note: 'Short-term parking estimates only. The actual charge is the one on your parking receipt or OBU.',
    rules: { hdb: HDB_RULES },
    carparks,
    // Singapore public holidays ("YYYY-MM-DD"): Free Parking Scheme car parks are free, like Sundays.
    ...(holidays ? { holidays } : {}),
    // Malls, hotels and attractions: [name, lat, lng, rules or null, rate as published].
    ...(malls ? { malls } : {}),
  };
}

/** Mall car parks with a known position; null if data.gov.sg can't be read (the HDB file still goes out). */
async function fetchMalls() {
  try {
    const places = existsSync(PLACES) ? JSON.parse(readFileSync(PLACES, 'utf8')) : {};
    const res = await fetch(MALL_API, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { malls, unplaced } = toMalls((await res.json())?.result?.records ?? [], places);
    if (unplaced.length) console.log(`::notice::${unplaced.length} car parks have no position yet (run geocode-malls.mjs): ${unplaced.slice(0, 10).join(', ')}`);
    console.log(`::notice::${malls.length} mall car parks, ${malls.filter((m) => m[3]).length} with rates the app can price.`);
    return malls.length ? malls : null;
  } catch (e) {
    console.log(`::warning::Mall car park rates skipped (${e.message}).`);
    return null;
  }
}

let text;
try {
  const file = await build();
  text = JSON.stringify(file);
  console.log(`::notice::${file.carparks.length} HDB car parks with short-term parking.`);
} catch (e) {
  console.log(`::warning::Car park file not rebuilt (${e.message}); keeping last week's copy.`);
  try {
    const res = await fetch(PUBLISHED, { headers });
    if (res.ok) text = await res.text();
  } catch {}
}
if (text) {
  writeFileSync(join(out, 'carpark-rates.json'), text);
  appendFileSync(join(out, 'index.html'), `\n<p>HDB car parks and rates: <a href="carpark-rates.json">carpark-rates.json</a>. Contains information from HDB Carpark Information from data.gov.sg (Singapore Open Data Licence v1.0). Estimates only.</p>`);
  console.log('Wrote site/carpark-rates.json');
}
