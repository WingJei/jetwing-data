import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseDay, parseMallRow, toMalls, toMinutes } from './mallRates.mjs';

test('times', () => {
  assert.equal(toMinutes('7am'), 420);
  assert.equal(toMinutes('5.30pm'), 1050);
  assert.equal(toMinutes('11.59pm'), 0); // rounds up to midnight
  assert.equal(toMinutes('0700'), 420);
  assert.equal(toMinutes('12 midnight'), 0);
  assert.equal(toMinutes('8.01am'), 480);
});

test('first hour, then half hours', () => {
  assert.deepEqual(parseDay('Daily: $1.20 for 1st hr or part thereof; $0.60 for sub. ½ hr or part thereof.'), [
    { from: 0, to: 0, tiers: [[60, 60, 120], [null, 30, 60]] },
  ]);
});

test('day rate and a flat evening fee after 6pm', () => {
  assert.deepEqual(parseDay('7am-6pm: $1.60 for 1st hr; $0.80 for sub. ½ hr; Aft 6pm: $2.20 per entry'), [
    { from: 420, to: 1080, tiers: [[60, 60, 160], [null, 30, 80]] },
    { from: 1080, to: 420, entry: 220 },
  ]);
});

test('per minute, capped', () => {
  assert.deepEqual(parseDay('$0.035 per min. Capped at $35 per 24hrs.'), [{ from: 0, to: 0, tiers: [[null, 1, 3.5]], cap: 3500 }]);
  assert.deepEqual(parseDay('Daily: 0700-0700: $0.50 /30 mins (Per Minute Charging)')[0].tiers, [[null, 1, 1.667]]);
});

test('free', () => {
  // "Daily free: 7am-11pm" (IKEA): free whenever it's open.
  assert.deepEqual(parseDay('Daily free: 7am-11pm'), [{ from: 0, to: 0, free: 1 }]);
  assert.deepEqual(parseDay('7am-11pm: Free'), [{ from: 420, to: 1380, free: 1 }]);
});

test("text it can't read gives null, never a wrong price", () => {
  assert.equal(parseDay('Carpark not in use'), null);
  assert.equal(parseDay('-'), null);
});

test('a row: Saturday and Sunday follow "Same as" and "-"', () => {
  const { rules } = parseMallRow({
    weekdays_rate_1: 'Daily: $1.12 per hr',
    weekdays_rate_2: '-',
    saturday_rate: 'Same as wkdays',
    sunday_publicholiday_rate: '$2 per entry',
  });
  assert.deepEqual(rules.wd, [{ from: 0, to: 0, tiers: [[null, 60, 112]] }]);
  assert.deepEqual(rules.sat, rules.wd);
  assert.deepEqual(rules.sun, [{ from: 0, to: 0, entry: 200 }]);
});

test('only car parks with a known position, closed ones left out', () => {
  const rows = [
    { carpark: 'Plaza One', weekdays_rate_1: 'Daily: $2 per entry', weekdays_rate_2: '-', saturday_rate: '-', sunday_publicholiday_rate: '-' },
    { carpark: 'Nowhere Mall', weekdays_rate_1: 'Daily: $2 per entry', weekdays_rate_2: '-', saturday_rate: '-', sunday_publicholiday_rate: '-' },
    { carpark: 'Old Building', weekdays_rate_1: 'Carpark not in use', weekdays_rate_2: '-', saturday_rate: '-', sunday_publicholiday_rate: '-' },
  ];
  const { malls, unplaced } = toMalls(rows, { 'Plaza One': [1.3, 103.8], 'Old Building': [1.2, 103.8] });
  assert.equal(malls.length, 1);
  assert.equal(malls[0][0], 'Plaza One');
  assert.deepEqual(unplaced, ['Nowhere Mall']);
});
