// Run: node --test pdfRates.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { pdfItems } from './pdfItems.mjs';
import { isoDate, parseReport } from './pdfRates.mjs';

const fixture = new URL('./fixtures/1PCU_ERP_Rates_Report_2026-11-23.pdf', import.meta.url);

test('dates', () => {
  assert.equal(isoDate('23 Nov 2026'), '2026-11-23');
  assert.equal(isoDate('1 Mar 2027'), '2027-03-01');
  assert.equal(isoDate('soon'), null);
});

test("reads LTA's 23 Nov 2026 report", async () => {
  const r = parseReport(await pdfItems(readFileSync(fixture)));
  assert.equal(r.effective, '2026-11-23');
  assert.deepEqual(r.factors, { motorcycle: 0.5, car: 1, heavy: 1.5, veryHeavy: 2 });
  assert.equal(r.zones.length, 15);

  const zone = (no) => r.zones.find((z) => z.gantries.includes(no) && z.day === 'weekday');
  const at = (z, start) => z.periods.find((p) => p.start === start)?.cents;
  // Checked by hand against the PDF:
  assert.equal(at(zone(36), '08:35'), 200); // AYE between Portsdown and Alexandra
  assert.equal(at(zone(68), '08:35'), 500); // CTE slip road to PIE
  assert.equal(at(zone(37), '08:55'), 50); // PIE eastbound after Adam Road
  assert.equal(at(zone(13), '11:00'), 50); // Orchard Road ("Refer to 3")
  assert.equal(at(zone(13), '12:00'), 100);
  assert.equal(at(zone(36), '12:00'), undefined); // no charge
  assert.match(zone(68).label, /CTE slip road to PIE/);
  assert.equal(r.names['72'], 'Sheares Avenue towards Sheares Link');
});

test('a changed layout fails loudly instead of guessing', () => {
  assert.throws(() => parseReport([[{ s: 'Hello', x: 1, y: 1 }]]));
});
