import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toCarparks } from './carparks.mjs';

const row = (o) => ({
  car_park_no: 'ACM', address: 'BLK 98A ALJUNIED CRESCENT', x_coord: '33758.4143', y_coord: '33695.5198',
  type_of_parking_system: 'ELECTRONIC PARKING', short_term_parking: 'WHOLE DAY',
  free_parking: 'SUN & PH FR 7AM-10.30PM', night_parking: 'YES', ...o,
});

test('converts position and flags', () => {
  const [cp] = toCarparks([row({})]);
  assert.equal(cp[0], 'ACM');
  assert.ok(Math.abs(cp[1] - 1.3216) < 0.002 && Math.abs(cp[2] - 103.8856) < 0.002, `${cp[1]},${cp[2]}`);
  assert.equal(cp[3], 'nf7');
  assert.equal(cp[4], 'BLK 98A ALJUNIED CRESCENT');
});

test('central, 1pm free parking, coupon, no night parking', () => {
  const [cp] = toCarparks([row({ car_park_no: 'ACB', night_parking: 'NO', free_parking: 'SUN & PH FR 1PM-10.30PM', type_of_parking_system: 'COUPON PARKING' })]);
  assert.equal(cp[3], 'cf13k');
});

test('skips car parks without short-term parking and bad rows', () => {
  assert.equal(toCarparks([row({ short_term_parking: 'NO' }), row({ x_coord: '0' }), row({ car_park_no: '' })]).length, 0);
});
