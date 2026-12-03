// Weekly ERP file for JetWing (runs in GitHub Actions in the public jetwing-data repo).
// LTA removed its ERP Rates API on 30 Sep 2024, so this reads LTA's official static files on
// DataMall instead (public downloads, no key needed):
//   - "ERP Rates.zip" → the base rate report PDF (cars; motorcycles x0.5 etc. from its last page)
//   - "ERPGantry_<Mon><Year>.zip" → gantry positions (shapefile, SVY21 grid)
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
const gantryUrl = link(/href="([^"]*\/ERPGantry_[A-Za-z]+\d{4}\.zip)"/, '"ERPGantry" map');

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

// 3. Gantry positions from the shapefile.
const gantryZip = unzip(Buffer.from(await (await get(gantryUrl, 'ERPGantry zip')).arrayBuffer()));
const shp = Object.entries(gantryZip).find(([n]) => /\.shp$/i.test(n))?.[1];
const dbf = Object.entries(gantryZip).find(([n]) => /\.dbf$/i.test(n))?.[1];
if (!shp || !dbf) fail('The ERPGantry zip has no .shp/.dbf; LTA may have changed the format.');
const located = new Map(gantryPoints(readDbf(dbf), readShp(shp)).map((g) => [g.no, g.points]));
if (located.size < 30) fail(`Only ${located.size} ERP gantries found on the map; something is wrong.`);

// 4. The public file.
const charged = [...new Set(report.zones.flatMap((z) => z.gantries))].sort((a, b) => a - b);
const missing = charged.filter((no) => !located.has(no));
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
