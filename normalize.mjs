// Turns LTA DataMall ERP Rates records into JetWing's small public rate file.
// Pure (no network), tested by normalize.test.mjs with `node --test`.

export const FORMAT = 'jetwing-erp-rates';
export const FORMAT_VERSION = 1;

const pick = (r, ...names) => {
  for (const n of names) if (r[n] != null && r[n] !== '') return r[n];
  return null;
};

/** "07:30" from "07:30", "0730" or "7:30". Null if it isn't a time. */
export function hhmm(v) {
  const s = String(v ?? '').trim();
  const m = /^(\d{1,2}):?(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 24 && min < 60 ? `${String(h).padStart(2, '0')}:${m[2]}` : null;
}

/** Dollars ("1.00", 1) to whole cents (100). Null if it isn't a sensible charge. */
export function toCents(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100);
}

/**
 * One tidy rate per record. Field names follow LTA's ERP Rates API (VehicleType, DayType,
 * StartTime, EndTime, ZoneID, ChargeAmount, EffectiveDate); a few spellings are accepted in case
 * LTA renames them. Records that can't be read are skipped and counted, never guessed.
 */
export function normalize(records) {
  const rates = [];
  let skipped = 0;
  for (const r of records) {
    const zone = pick(r, 'ZoneID', 'ZoneId', 'Zone');
    const vehicle = pick(r, 'VehicleType', 'Vehicle');
    const day = pick(r, 'DayType', 'Day');
    const start = hhmm(pick(r, 'StartTime', 'Start'));
    const end = hhmm(pick(r, 'EndTime', 'End'));
    const cents = toCents(pick(r, 'ChargeAmount', 'Charge', 'Amount'));
    const effective = pick(r, 'EffectiveDate', 'Effective');
    if (!zone || !vehicle || !day || !start || !end || cents == null) {
      skipped++;
      continue;
    }
    rates.push({
      zone: String(zone).trim(),
      vehicle: String(vehicle).trim(),
      day: String(day).trim(),
      start,
      end,
      cents,
      effective: effective ? String(effective).slice(0, 10) : null,
    });
  }
  rates.sort((a, b) => a.zone.localeCompare(b.zone) || a.vehicle.localeCompare(b.vehicle) || a.day.localeCompare(b.day) || a.start.localeCompare(b.start));
  return { rates, skipped };
}

export function buildFile(records, now = new Date()) {
  const { rates, skipped } = normalize(records);
  const day = now.toISOString().slice(0, 10);
  return {
    file: {
      format: FORMAT,
      version: FORMAT_VERSION,
      fetched: now.toISOString(),
      attribution: `Contains information from ERP Rates accessed on ${day} from LTA DataMall, made available under the terms of the Singapore Open Data Licence version 1.0.`,
      note: 'Estimates for reminders only. The actual ERP charge is the one deducted by your OBU.',
      zones: [...new Set(rates.map((r) => r.zone))].length,
      rates,
    },
    skipped,
  };
}
