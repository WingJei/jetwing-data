// Weekly ERP rate file for JetWing. Runs in GitHub Actions only (the LTA key is a GitHub secret,
// never in the app or the code). Writes site/erp-rates.json for GitHub Pages.
//   LTA_DATAMALL_KEY=... node build-erp-rates.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildFile } from './normalize.mjs';

// Problems are shown as GitHub annotations (visible on the run page without signing in).
// Messages never include the key or any response body.
const fail = (msg) => {
  console.log(`::error::${msg}`);
  process.exit(1);
};

const KEY = process.env.LTA_DATAMALL_KEY;
if (!KEY) {
  fail('LTA_DATAMALL_KEY is not set. Add it under Settings > Secrets and variables > Actions.');
}

const URL = 'https://datamall2.mytransport.sg/ltaodataservice/ERPRates';

// DataMall returns up to 500 records per call; $skip pages through the rest.
const records = [];
for (let skip = 0; skip < 50_000; skip += 500) {
  let res;
  try {
    res = await fetch(`${URL}?$skip=${skip}`, { headers: { AccountKey: KEY, accept: 'application/json' } });
  } catch (e) {
    fail(`Couldn't reach LTA DataMall: ${e?.cause?.code ?? e?.message ?? 'network error'}`);
  }
  if (!res.ok) {
    fail(`DataMall answered HTTP ${res.status} ${res.statusText}. Check that the key is right and has API access.`);
  }
  const page = (await res.json()).value ?? [];
  records.push(...page);
  if (page.length < 500) break;
  await new Promise((r) => setTimeout(r, 500)); // be polite to the API
}

if (records.length === 0) {
  fail("DataMall returned no ERP rates; keeping last week's file.");
}

const { file, skipped } = buildFile(records);
// Field names only (never values or the key) to help if LTA changes the format.
console.log(`::notice::Records: ${records.length}, rates kept: ${file.rates.length}, skipped: ${skipped}, zones: ${file.zones}`);
console.log(`Fields seen: ${Object.keys(records[0]).join(', ')}`);
if (file.rates.length === 0) {
  fail(`No record could be read; LTA may have changed the format. Fields seen: ${Object.keys(records[0]).join(', ')}`);
}

const out = join(dirname(fileURLToPath(import.meta.url)), 'site');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'erp-rates.json'), JSON.stringify(file));
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>JetWing data</title><p>Weekly ERP rates for the JetWing app: <a href="erp-rates.json">erp-rates.json</a> (updated ${file.fetched.slice(0, 10)}).</p><p>${file.attribution}</p><p>${file.note}</p>`,
);
console.log('Wrote site/erp-rates.json');
