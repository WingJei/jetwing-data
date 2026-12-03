// Mall, hotel and attraction car park rates (data.gov.sg "Carpark Rates", owner 3 Dec 2026) →
// rules the app can price. The source is free text ("7am-6pm: $1.20 for 1st hr; $0.60 for sub.
// ½ hr", "Aft 6pm: $2 per entry"), so this reads the common ways it is written and gives up
// (null) on anything it can't read: the app then shows the car park's name and its rate text, and
// the user types the fee. Pure, tested in mallRates.test.mjs.
//
// One day's rules are a list of time windows (minutes after midnight, Singapore time; `to` below
// `from` runs past midnight, `from === to` is all day). A window is free, a flat fee per entry, or
// tiers: [until (minutes into the stay, null = no end), block (minutes), cents per block].
// `cap`: the most a window (or, on the day, the whole day) charges.

/** data.gov.sg "Carpark Rates" (malls, hotels, attractions, URA off-street car parks). Public, no key. */
export const MALL_API = 'https://data.gov.sg/api/action/datastore_search?resource_id=d_9f6056bdb6b1dfba57f063593e4f34ae&limit=1000';

const UNIT = { min: 1, '15min': 15, '30min': 30, hr: 60 };

/** "7am", "5.30pm", "12 midnight", "0700", "11.59pm" → minutes after midnight (x.59 rounds up, x.01 down). */
export function toMinutes(t) {
  const s = t.trim().toLowerCase().replace(/\s+/g, '');
  if (/^12(midnight|mn)$/.test(s)) return 0;
  if (/^12noon$/.test(s)) return 720;
  let m = /^(\d{2})(\d{2})$/.exec(s);
  let mins;
  if (m) mins = Number(m[1]) * 60 + Number(m[2]);
  else {
    m = /^(\d{1,2})(?:[.:](\d{2}))?(am|pm)?$/.exec(s);
    if (!m) return null;
    let h = Number(m[1]) % 12;
    if (m[3] === 'pm') h += 12;
    if (!m[3] && Number(m[1]) === 24) h = 0;
    mins = h * 60 + Number(m[2] ?? 0);
  }
  if (mins % 60 === 59) mins += 1;
  if (mins % 60 === 1) mins -= 1;
  return mins % 1440;
}

const TIME = String.raw`(?:\d{1,2}(?:[.:]\d{2})?\s*(?:am|pm)|\d{4}|12\s*(?:midnight|noon|mn))`;
const RANGE = new RegExp(String.raw`^(${TIME})\s*(?:-|–|to)\s*(${TIME})\s*[:,-]?\s*`, 'i');
const AFTER = new RegExp(String.raw`^aft(?:er)?\.?\s*(${TIME})\s*[:,-]?\s*`, 'i');
const DAYS = /^(?:daily|mon\s*-\s*(?:fri|thu|sun)|sat(?:urday)?s?(?:\s*,\s*sun(?:day)?s?)?(?:\s*(?:\/|&|and)\s*ph)?|sun(?:day)?(?:\s*(?:\/|&|and)\s*ph)?|fri(?:\s*\/\s*eve of ph)?|weekdays?|wkdays?)\s*(?:\([^)]*\))?\s*[:,]?\s*/i;

function cleanText(text) {
  return String(text ?? '')
    .replace(/S\$/g, '$')
    .replace(/\b(sub|subsequent|nxt)\.\s*/gi, 'sub ')
    .replace(/\bfor for\b/gi, 'for')
    .replace(/½\s*(?:hr|hour)s?/gi, '30min')
    .replace(/half\s*(?:an\s*)?(?:hr|hour)/gi, '30min')
    .replace(/(\d+)\s*mins?\b(?!ute)/gi, (_, n) => (n === '30' ? '30min' : n === '15' ? '15min' : `${n}min`))
    .replace(/\bminutes?\b/gi, 'min')
    .replace(/\b(?:hours?|hrs?)\b/gi, 'hr')
    .replace(/\s+/g, ' ')
    .trim();
}

/** One charge clause (no time window) → { free } | { entry } | { tiers } pieces, or null. */
function readCharge(clause, current) {
  const c = clause.toLowerCase();
  const cap = /(?:capped at|max(?:imum)?(?:\s*daily charge|\/day| per day)?\s*:?)\s*\$\s*([\d.]+)/.exec(c);
  if (cap) current.cap = Math.round(Number(cap[1]) * 100);
  const body = c.replace(/\(?(?:capped at|max(?:imum)?(?:\s*daily charge|\/day| per day)?\s*:?)\s*\$\s*[\d.]+[^;]*\)?/g, '').trim();
  if (!body || /^[.,;]*$/.test(body)) return !!cap;
  if (/\bfree\b/.test(body) && !/1st\s*\d*\s*(?:hr|30min|15min)\s*:?\s*free/.test(body) && !/\$/.test(body)) {
    current.free = true;
    return true;
  }
  const entry = /\$\s*([\d.]+)\s*(?:per|\/|for each|each)\s*entry/.exec(body);
  if (entry) {
    current.entry = Math.round(Number(entry[1]) * 100);
    return true;
  }
  const perMinuteCharging = /per\s*min(?:ute)?\s*(?:charging|basis)/.test(body);
  // "1st hr: free" (Mustafa): a free first tier.
  const freeFirst = /1st\s*(\d+)?\s*(hr|30min|15min)\s*:?\s*free/.exec(body);
  if (freeFirst) {
    const until = (Number(freeFirst[1] ?? 1) || 1) * UNIT[freeFirst[2]];
    current.tiers = current.tiers ?? [];
    current.tiers.push([until, until, 0]);
  }
  // Pieces like "$1.20 for 1st hr", "1st hr: $1.20", "$0.60 for sub. 30min", "2nd hr: $0.70 per 30min", "$0.04 per min".
  const pieces = body.split(/,|;|\band\b|\.\s+(?=\$)/).map((p) => p.trim()).filter(Boolean);
  let any = !!freeFirst;
  for (const p of pieces) {
    const amount = /\$\s*([\d.]+)/.exec(p);
    if (!amount) continue;
    const cents = Number(amount[1]) * 100;
    if (!Number.isFinite(cents)) continue;
    const unitM = /(\d+)?\s*(min|15min|30min|hr)\b/.exec(p.replace(/\$\s*[\d.]+/, ''));
    if (!unitM) return false;
    const count = Number(unitM[1] ?? 1) || 1;
    const unit = UNIT[unitM[2]];
    current.tiers = current.tiers ?? [];
    const first = /\b1st\b|\bfirst\b/.exec(p);
    const second = /\b2nd\s*(?:1)?\s*hr\b/.exec(p);
    const prevUntil = current.tiers.length ? current.tiers[current.tiers.length - 1][0] : 0;
    if (first) {
      const until = count * unit;
      current.tiers.push([until, until, cents]);
    } else if (second) {
      // "2nd hr: $0.70 per 30min" → until 2 hours, in the stated blocks.
      const per = /per\s*(\d+)?\s*(min|15min|30min|hr)/.exec(p);
      const block = per ? (Number(per[1] ?? 1) || 1) * UNIT[per[2]] : 60;
      current.tiers.push([120, block, cents]);
    } else {
      if (prevUntil == null) return false; // already open-ended: something we can't read
      const block = perMinuteCharging ? 1 : count * unit;
      const perBlock = perMinuteCharging ? cents / (count * unit) : cents;
      current.tiers.push([null, block, perBlock]);
    }
    any = true;
  }
  return any;
}

/**
 * One day's text (e.g. weekday rate 1 + weekday rate 2) → windows, or null if any part can't be read.
 */
export function parseDay(text) {
  const t = cleanText(text);
  if (!t || t === '-') return null;
  const windows = [];
  let current = null;
  let after = false;
  // Clauses: split at ";" and before each new time window.
  const parts = t
    .split(new RegExp(String.raw`;|\.\s+(?=(?:${TIME}|aft|daily|mon|sat|sun|fri)\b)|,\s+(?=(?:${TIME})\s*-)|\s+(?=aft(?:er)?\.?\s+${TIME})`, 'i'))
    .map((p) => p.trim().replace(/^[.,:\s]+|[.\s]+$/g, ''))
    .filter(Boolean);
  for (let raw of parts) {
    let p = raw.replace(DAYS, '').replace(/^full day parking\s*-?\s*/i, '');
    if (/^\(.*\)$/.test(p) || /limited parking|first-come|based on the per-minute|not applicable|valid up to|excluding|including|school holiday/i.test(p) && !/\$/.test(p)) continue;
    p = p.replace(/\((?:limited|valid|excluding|including)[^)]*\)/gi, '').replace(/\*.*$/, '').trim();
    let m = RANGE.exec(p);
    let a = null;
    if (!m) a = AFTER.exec(p);
    if (m || a) {
      const from = toMinutes((m ?? a)[1]);
      const to = m ? toMinutes(m[2]) : null;
      if (from == null || (m && to == null)) return null;
      current = { from, to };
      if (a) after = true;
      windows.push(current);
      p = p.slice((m ?? a)[0].length);
    } else if (!current) {
      current = { from: 0, to: 0 };
      windows.push(current);
    }
    p = p.replace(DAYS, '');
    if (!p) continue;
    if (!readCharge(p, current)) return null;
  }
  if (windows.length === 0) return null;
  // "Aft 6pm" runs until the day's first other window starts (or all night to 7am).
  if (after) {
    const starts = windows.filter((w) => w.to != null).map((w) => w.from);
    for (const w of windows) if (w.to == null) w.to = starts.length ? Math.min(...starts) : 420;
  }
  const out = [];
  for (const w of windows) {
    const kinds = [w.free, w.entry != null, w.tiers?.length > 0].filter(Boolean).length;
    if (kinds !== 1) {
      if (kinds === 0 && w.cap != null && out.length) {
        out[out.length - 1].cap = w.cap; // "Capped at $4" on its own
        continue;
      }
      return null;
    }
    if (w.tiers && w.tiers[w.tiers.length - 1][0] != null) {
      // Only a first block ("$2 for 1st hr") and nothing after: can't price longer stays.
      const last = w.tiers[w.tiers.length - 1];
      if (w.tiers.length > 1 || last[0] !== last[1]) return null;
      w.tiers.push([null, last[1], last[2]]); // "$1 for ½ hr" said as a first block: repeat it
    }
    const win = { from: w.from, to: w.to };
    if (w.free) win.free = 1;
    if (w.entry != null) win.entry = w.entry;
    if (w.tiers) win.tiers = w.tiers.map(([u, b, c]) => [u, b, Math.round(c * 1000) / 1000]);
    if (w.cap != null) win.cap = w.cap;
    out.push(win);
  }
  return out;
}

const SAME_WEEKDAY = /^same as w(?:ee)?k\s*days?|^same as weekdays?|^same as mon/i;
const SAME_SAT = /^same as sat/i;

/**
 * One data.gov.sg row → { wd, sat, sun } (each a day's windows or null) plus a short rate text,
 * or null when no day could be read.
 */
export function parseMallRow(r) {
  const wd1 = (r.weekdays_rate_1 ?? '').trim();
  const wd2 = (r.weekdays_rate_2 ?? '').trim();
  const weekday = wd2 && wd2 !== '-' && wd2 !== wd1 ? `${wd1}; ${wd2}` : wd1;
  const satRaw = (r.saturday_rate ?? '').trim();
  const sunRaw = (r.sunday_publicholiday_rate ?? '').trim();
  const wd = parseDay(weekday);
  const sat = !satRaw || satRaw === '-' || SAME_WEEKDAY.test(satRaw) ? wd : parseDay(satRaw);
  const sun = !sunRaw || sunRaw === '-' || SAME_SAT.test(sunRaw) ? sat : SAME_WEEKDAY.test(sunRaw) ? wd : parseDay(sunRaw);
  return { rules: wd || sat || sun ? { wd, sat, sun } : null, text: weekday.slice(0, 160) };
}

/**
 * All rows → [name, lat, lng, rules or null, rate text] for car parks whose position is known
 * (`places`: name → [lat, lng] or null), plus the names with no position.
 */
export function toMalls(records, places) {
  const malls = [];
  const unplaced = [];
  for (const r of records) {
    const name = String(r.carpark ?? '').trim();
    if (!name || /not in use|closed/i.test(r.weekdays_rate_1 ?? '')) continue;
    const at = places[name];
    if (!at) {
      unplaced.push(name);
      continue;
    }
    const { rules, text } = parseMallRow(r);
    malls.push([name, at[0], at[1], rules, text]);
  }
  return { malls, unplaced };
}
