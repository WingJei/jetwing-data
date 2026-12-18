// Weekly ERP file for JetWing (runs in GitHub Actions in the public jetwing-data repo).
// LTA removed its ERP Rates API on 30 Sep 2024, so this reads LTA's official static files on
// DataMall instead (public downloads, no key needed):
//   - "ERP Rates.zip" → the base rate report PDF (cars; motorcycles x0.5 etc. from its last page)
//   - "ERPGantry_<Mon><Year>.zip" → gantry positions (shapefile, SVY21 grid)
// ERP 2.0 (1 Jan 2027): the gantry frames come down (by about Jun 2027) and the same places
// become charging zones the OBU finds by satellite. Charging still happens at those places, so
// the positions stay right, but LTA may rename or drop the map file. So the map is read from any
// "ERP…_<Mon><Year>.zip" on the Geospatial list, and a zone the map can't place keeps its position
// from last week's published file. Only the rates must come from LTA each week.
// Writes site/erp-rates.json and site/index.html for GitHub Pages. If anything looks wrong it
// stops (shown as a GitHub annotation) and last week's file stays up.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { gantryPoints, readDbf, readShp, unzip } from './geo.mjs';
import { fetchHolidays, HOLIDAY_ATTRIBUTION } from './holidays.mjs';
import { pdfItems } from './pdfItems.mjs';
import { parseReport } from './pdfRates.mjs';

const fail = (msg) => {
  console.log(`::error::${msg}`);
  process.exit(1);
};

const SITE = 'https://datamall.lta.gov.sg';
const STATIC_PAGE = `${SITE}/content/datamall/en/static-data.html`;

async function get(url, what) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'jetwing-data weekly ERP file (GitHub Actions)' } });
    if (!res.ok) fail(`${what}: HTTP ${res.status} ${res.statusText}`);
    return res;
  } catch (e) {
    return fail(`${what}: couldn't connect (${e?.cause?.code ?? e?.message ?? 'network error'})`);
  }
}

// 1. Find this month's file links on the static datasets page (the gantry file name has the month in it).
const page = await (await get(STATIC_PAGE, 'DataMall static datasets page')).text();
const link = (re, what) => {
  const m = re.exec(page);
  if (!m) fail(`Couldn't find the ${what} link on the DataMall static datasets page; LTA may have moved it.`);
  return SITE + m[1].replace(/ /g, '%20');
};
const ratesUrl = link(/href="([^"]*\/ERP%20Rates\.zip|[^"]*\/ERP Rates\.zip)"/i, '"ERP Rates.zip"');
// The map: "ERPGantry_Sep2026.zip" today; any "ERP…_<Mon><Year>.zip" in Geospatial after ERP 2.0.
const mapMatch =
  /href="([^"]*\/ERPGantry_[A-Za-z]+\d{4}\.zip)"/.exec(page) ??
  /href="([^"]*\/Geospatial\/ERP[A-Za-z]*_[A-Za-z]+\d{4}\.zip)"/i.exec(page);
const gantryUrl = mapMatch ? SITE + mapMatch[1].replace(/ /g, '%20') : null;
const warn = (msg) => console.log(`::warning::${msg}`);

// 2. Rates from the PDF report.
const ratesZip = unzip(Buffer.from(await (await get(ratesUrl, 'ERP Rates.zip')).arrayBuffer()));
const pdfName = Object.keys(ratesZip).find((n) => /\.pdf$/i.test(n));
if (!pdfName) fail('ERP Rates.zip has no PDF inside; LTA may have changed the format.');
let report;
try {
  report = parseReport(await pdfItems(ratesZip[pdfName]));
} catch (e) {
  fail(`Couldn't read the ERP rate report (${e.message}); LTA may have changed its layout.`);
}
if (!report.effective) fail('No "With Effect From" date found in the ERP rate report.');

// 3. Gantry / charging-zone positions from the shapefile. A map problem doesn't stop the job by
// itself: whatever the map can't place comes from last week's file (step 3b).
async function readMap() {
  if (!gantryUrl) {
    warn("Couldn't find the ERP map on the DataMall static datasets page (renamed for ERP 2.0?).");
    return new Map();
  }
  try {
    const res = await fetch(gantryUrl, { headers: { 'user-agent': 'jetwing-data weekly ERP file (GitHub Actions)' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const zip = unzip(Buffer.from(await res.arrayBuffer()));
    const shp = Object.entries(zip).find(([n]) => /\.shp$/i.test(n))?.[1];
    const dbf = Object.entries(zip).find(([n]) => /\.dbf$/i.test(n))?.[1];
    if (!shp || !dbf) throw new Error('no .shp/.dbf inside');
    return new Map(gantryPoints(readDbf(dbf), readShp(shp)).map((g) => [g.no, g.points]));
  } catch (e) {
    warn(`Couldn't read the ERP map ${gantryUrl.split('/').pop()} (${e.message}); LTA may have changed it.`);
    return new Map();
  }
}
const located = await readMap();

// 3b. Places the map didn't give: keep last week's position (the places don't move under ERP 2.0).
const charged = [...new Set(report.zones.flatMap((z) => z.gantries))].sort((a, b) => a - b);
const fromLastWeek = [];
if (charged.some((no) => !located.has(no))) {
  try {
    const res = await fetch('https://wingjei.github.io/jetwing-data/erp-rates.json');
    const last = res.ok ? await res.json() : null;
    for (const g of last?.gantries ?? []) {
      if (!located.has(g.no) && charged.includes(g.no) && Array.isArray(g.points) && g.points.length > 0) {
        located.set(g.no, g.points);
        fromLastWeek.push(g.no);
      }
    }
  } catch (e) {
    warn(`Couldn't read last week's erp-rates.json (${e.message}).`);
  }
}
if (fromLastWeek.length) warn(`Positions kept from last week's file for: ${fromLastWeek.join(', ')}. Check the ERP map on DataMall.`);

// 4. The public file.
const missing = charged.filter((no) => !located.has(no));
// More than half the charging places with no position: the departure alert would be mostly blind.
if (missing.length > charged.length / 2) {
  fail(`Only ${charged.length - missing.length} of ${charged.length} ERP charging places have a map position; something is wrong.`);
}
const now = new Date();
const day = now.toISOString().slice(0, 10);
// No ERP charging on public holidays (left out if the list can't be read).
const holidays = await fetchHolidays();
const file = {
  format: 'jetwing-erp-rates',
  version: 1,
  fetched: now.toISOString(),
  effective: report.effective,
  attribution: `Contains information from ERP Rates and ERP Gantry accessed on ${day} from LTA DataMall, made available under the terms of the Singapore Open Data Licence version 1.0.${holidays ? ` ${HOLIDAY_ATTRIBUTION}` : ''}`,
  note: 'Base rates for estimates and reminders only. The actual ERP charge is the one deducted by your OBU.',
  // Other vehicles pay the base (car) rate times this.
  vehicleFactors: report.factors,
  zones: report.zones,
  gantries: charged.map((no) => ({ no, name: report.names[String(no)] ?? null, points: located.get(no) ?? [] })),
  // Charging gantries LTA's map file has no position for yet: no departure alert near these.
  missingLocations: missing,
  // Singapore public holidays ("YYYY-MM-DD"): no ERP charging.
  ...(holidays ? { holidays } : {}),
};

console.log(
  `::notice::Rates effective ${file.effective}: ${file.zones.length} zones, ${charged.length} charging gantries, ${charged.length - missing.length} with map positions${missing.length ? ` (no position yet: ${missing.join(', ')})` : ''}.`,
);

const out = join(dirname(fileURLToPath(import.meta.url)), 'site');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'erp-rates.json'), JSON.stringify(file));
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>JetWing data</title>
<p>Weekly ERP rates for the JetWing app: <a href="erp-rates.json">erp-rates.json</a> (rates effective ${file.effective}, checked ${day}).</p>
<p>${file.attribution}</p><p>${file.note}</p>`,
);
console.log('Wrote site/erp-rates.json');
