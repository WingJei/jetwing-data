// Reads LTA's "1PCU ERP Rates Report" (inside ERP Rates.zip on DataMall static datasets) from the
// text pieces and positions produced by pdfItems.mjs. Pure, tested by pdfRates.test.mjs.
//
// Layout (Nov 2026): rate tables with a "Gantry No." row of column headers ("47,49", "Refer to 1"),
// time rows down the left ("07:30 - 07:35") and "$1.00" amounts in the cells (empty = no charge),
// grouped under "Weekdays" / "Saturdays". A last page lists the gantries behind "Refer to N" and
// the factors for other vehicles (motorcycles pay 0.5 x the base rate).
// If the layout changes, this throws instead of guessing.

const TIME = /^(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})$/;
const MONEY = /^\$(\d+)\.(\d{2})$/;
const COLUMN = /^(Refer to \d+|\d+(\s*,\s*\d+)*)$/;

const near = (a, b, tol) => Math.abs(a - b) <= tol;

/** The "Gantry No." row: the line with the most column headers on it. */
function headerRow(items) {
  const cols = items.filter((t) => COLUMN.test(t.s));
  let best = [];
  for (const c of cols) {
    const row = cols.filter((t) => near(t.y, c.y, 3));
    if (row.length > best.length) best = row;
  }
  return best.sort((a, b) => a.x - b.x);
}

/** "Refer #1:" lists on the last page: { 1: [1, 2, 9, ...] } plus each gantry's road name. */
export function parseRefers(items) {
  const heads = items
    .map((t) => ({ t, m: /^Refer #(\d+):?$/.exec(t.s) }))
    .filter((h) => h.m)
    .sort((a, b) => a.t.y - b.t.y);
  const groups = {};
  const names = {};
  heads.forEach(({ t, m }, i) => {
    const until = heads[i + 1]?.t.y ?? Infinity;
    const nums = items.filter((it) => /^\d+$/.test(it.s) && it.y > t.y && it.y < until);
    groups[m[1]] = nums.map((n) => Number(n.s));
    for (const n of nums) {
      const name = items.find((it) => near(it.y, n.y, 2) && it.x > n.x + 40 && !/^\d+$/.test(it.s));
      if (name) names[n.s] = name.s;
    }
  });
  return { groups, names };
}

/** Vehicle factors from the last page ("Motorcycles Base ERP Rate * 0.5"). */
export function parseFactors(items) {
  const text = items.map((t) => t.s).join(' ');
  const factor = (re) => {
    const m = re.exec(text);
    return m ? Number(m[1]) : null;
  };
  return {
    motorcycle: factor(/Motorcycles\s+Base ERP Rate\s*\*\s*([\d.]+)/i),
    car: 1,
    heavy: factor(/Heavy Goods Vehicles\/?\s*Small Buses\s+Base ERP Rate\s*\*\s*([\d.]+)/i),
    veryHeavy: factor(/Very Heavy Goods Vehicles\/?\s*Big Buses\s+Base ERP Rate\s*\*\s*([\d.]+)/i),
  };
}

const toCents = (m) => Number(m[1]) * 100 + Number(m[2]);

/**
 * All rate tables in the report: one entry per column (a gantry or group of gantries on a day
 * type) with its charging periods in whole cents. Periods with no amount are left out.
 */
export function parseRatePages(pages) {
  const columns = new Map(); // key "47,49|weekday"
  let effective = null;
  for (const items of pages) {
    const title = items.find((t) => /With Effect From/i.test(t.s));
    const eff = title && /With Effect From\s+(\d{1,2} \w{3} \d{4})/i.exec(title.s);
    if (eff && !effective) effective = eff[1];

    const header = headerRow(items);
    if (header.length < 2) continue; // not a rate table page
    const step = Math.min(...header.slice(1).map((h, i) => h.x - header[i].x));
    const tol = step / 2;
    const days = items.filter((t) => /^(Weekdays|Saturdays)$/.test(t.s));
    if (days.length === 0) throw new Error('Rate table without Weekdays/Saturdays heading');

    for (const h of header) {
      const day = days.reduce((a, b) => (Math.abs(b.x - h.x) < Math.abs(a.x - h.x) ? b : a));
      // Road name: header text in this column between the day heading and the gantry row.
      const label = items
        .filter((t) => near(t.x, h.x, tol * 0.9) && t.y > day.y + 2 && t.y < h.y - 2 && !COLUMN.test(t.s) && !/^(Time|Weekdays|Saturdays)$/.test(t.s))
        .sort((a, b) => a.y - b.y)
        .map((t) => t.s)
        .join(' ')
        .replace(/\s+/g, ' ')
        .replace(/- /g, '-')
        .trim();
      const key = `${h.s}|${day.s === 'Saturdays' ? 'saturday' : 'weekday'}`;
      if (!columns.has(key)) columns.set(key, { column: h.s, day: day.s === 'Saturdays' ? 'saturday' : 'weekday', label, periods: [] });
    }

    for (const row of items.filter((t) => TIME.test(t.s))) {
      const [, h1, m1, h2, m2] = TIME.exec(row.s);
      for (const cell of items.filter((t) => MONEY.test(t.s) && near(t.y, row.y, 3))) {
        const col = header.reduce((a, b) => (Math.abs(b.x - cell.x) < Math.abs(a.x - cell.x) ? b : a));
        if (!near(col.x, cell.x, tol)) throw new Error(`Amount ${cell.s} at ${row.s} is not under any gantry column`);
        const day = days.reduce((a, b) => (Math.abs(b.x - col.x) < Math.abs(a.x - col.x) ? b : a));
        const key = `${col.s}|${day.s === 'Saturdays' ? 'saturday' : 'weekday'}`;
        columns.get(key).periods.push({ start: `${h1}:${m1}`, end: `${h2}:${m2}`, cents: toCents(MONEY.exec(cell.s)) });
      }
    }
  }
  if (columns.size === 0) throw new Error('No ERP rate tables found');
  return { effective, columns: [...columns.values()] };
}

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };

/** "23 Nov 2026" → "2026-11-23" */
export function isoDate(s) {
  const m = /^(\d{1,2}) (\w{3}) (\d{4})$/.exec(s ?? '');
  if (!m || !MONTHS[m[2]]) return null;
  return `${m[3]}-${String(MONTHS[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/**
 * Everything the app needs from the report: zones (gantry numbers + road name + day type +
 * periods), "Refer to N" expanded, and the vehicle factors.
 */
export function parseReport(pages) {
  const last = pages[pages.length - 1];
  const { groups, names } = parseRefers(last);
  const factors = parseFactors(last);
  if (!factors.motorcycle) throw new Error('Vehicle factors not found on the last page');
  const { effective, columns } = parseRatePages(pages);
  const zones = columns
    .map((c) => {
      const refer = /^Refer to (\d+)$/.exec(c.column);
      const gantries = refer ? (groups[refer[1]] ?? []) : c.column.split(',').map((n) => Number(n.trim()));
      if (gantries.length === 0) throw new Error(`No gantry list for ${c.column}`);
      return { gantries, label: c.label, day: c.day, periods: c.periods.sort((a, b) => a.start.localeCompare(b.start)) };
    })
    .filter((z) => z.periods.length > 0);
  return { effective: isoDate(effective), factors, zones, names };
}
