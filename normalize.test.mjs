// Run: node --test scripts/erp-rates/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildFile, hhmm, normalize, toCents } from './normalize.mjs';

const rec = (over = {}) => ({
  VehicleType: 'Passenger Cars/Light Goods Vehicles/Taxis',
  DayType: 'Weekdays',
  StartTime: '07:30',
  EndTime: '08:00',
  ZoneID: 'AYC',
  ChargeAmount: '1.00',
  EffectiveDate: '2026-11-23',
  ...over,
});

test('times and money', () => {
  assert.equal(hhmm('7:30'), '07:30');
  assert.equal(hhmm('0730'), '07:30');
  assert.equal(hhmm('late'), null);
  assert.equal(toCents('1.00'), 100);
  assert.equal(toCents(0.5), 50);
  assert.equal(toCents('-1'), null);
  assert.equal(toCents('abc'), null);
});

test('tidy records, skip broken ones', () => {
  const { rates, skipped } = normalize([rec(), rec({ ZoneID: 'CTE', StartTime: 'x' }), rec({ ZoneId: 'PIE', ZoneID: undefined, ChargeAmount: 2 })]);
  assert.equal(skipped, 1);
  assert.deepEqual(rates.map((r) => [r.zone, r.cents]), [
    ['AYC', 100],
    ['PIE', 200],
  ]);
});

test('the public file says where the data is from and that it is an estimate', () => {
  const { file } = buildFile([rec()], new Date('2026-11-30T00:00:00Z'));
  assert.equal(file.format, 'jetwing-erp-rates');
  assert.match(file.attribution, /Singapore Open Data Licence/);
  assert.match(file.note, /OBU/);
  assert.equal(file.zones, 1);
});
