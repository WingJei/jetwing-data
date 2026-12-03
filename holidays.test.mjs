import assert from 'node:assert/strict';
import { test } from 'node:test';

import { holidayDates } from './holidays.mjs';

test('keeps valid dates, sorted and unique', () => {
  assert.deepEqual(
    holidayDates([{ date: '2026-12-25' }, { date: '2026-01-01' }, { date: '2026-01-01' }, { date: 'soon' }, {}]),
    ['2026-01-01', '2026-12-25'],
  );
  assert.deepEqual(holidayDates(undefined), []);
});
