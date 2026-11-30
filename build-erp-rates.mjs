// Weekly ERP rate file for JetWing. Runs in GitHub Actions only (the LTA key is a GitHub secret,
// never in the app or the code). Writes site/erp-rates.json for GitHub Pages.
//   LTA_DATAMALL_KEY=... node build-erp-rates.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildFile } from './normalize.mjs';

const KEY = process.env.LTA_DATAMALL_KEY;
if (!KEY) {
  console.error('LTA_DATAMALL_KEY is not set. Add it under Settings > Secrets and variables > Actions.');
  process.exit(1);
}

const URL = 'https://datamall2.mytransport.sg/ltaodataservice/ERPRates';

// DataMall returns up to 500 records per call; $skip pages through the rest.
const records = [];
for (let skip = 0; skip < 50_000; skip += 500) {
  const res = await fetch(`${URL}?$skip=${skip}`, { headers: { AccountKey: KEY, accept: 'application/json' } });
  if (!res.ok) {
    console.error(`DataMall answered HTTP ${res.status}. Check that the key is right and has API access.`);
    process.exit(1);
  }
  const page = (await res.json()).value ?? [];
  records.push(...page);
  if (page.length < 500) break;
  await new Promise((r) => setTimeout(r, 500)); // be polite to the API
}

if (records.length === 0) {
  console.error('DataMall returned no ERP rates; keeping last week\'s file.');
  process.exit(1);
}

const { file, skipped } = buildFile(records);
// Field names only (never values or the key) to help if LTA changes the format.
console.log(`Records: ${records.length}, rates kept: ${file.rates.length}, skipped: ${skipped}, zones: ${file.zones}`);
console.log(`Fields seen: ${Object.keys(records[0]).join(', ')}`);
if (file.rates.length === 0) {
  console.error('No record could be read; LTA may have changed the format.');
  process.exit(1);
}

const out = join(dirname(fileURLToPath(import.meta.url)), 'site');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'erp-rates.json'), JSON.stringify(file));
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>JetWing data</title><p>Weekly ERP rates for the JetWing app: <a href="erp-rates.json">erp-rates.json</a> (updated ${file.fetched.slice(0, 10)}).</p><p>${file.attribution}</p><p>${file.note}</p>`,
);
console.log('Wrote site/erp-rates.json');
