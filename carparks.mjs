// HDB car park rows (data.gov.sg "HDB Carpark Information") → the compact list in carpark-rates.json.
// Pure, tested in carparks.test.mjs.
import { svy21ToWgs84 } from './geo.mjs';

// HDB car parks inside the Central Area (higher short-term rate on Mon-Sat 7am-5pm).
export const CENTRAL = ['ACB', 'BBB', 'BRB1', 'CY', 'DUXM', 'HLM', 'KAB', 'KAM', 'KAS', 'PRM', 'SLS', 'SR1', 'SR2', 'TPM', 'UCS', 'WCB'];

/** HDB's published short-term parking rules, in cents and minutes after midnight (SGT). */
export const HDB_RULES = {
  car: {
    centsPer30: 60,
    central: { centsPer30: 120, days: [1, 2, 3, 4, 5, 6], from: 7 * 60, to: 17 * 60 },
    dayCap: { from: 7 * 60, to: 22 * 60 + 30, cents: 1200, centralCents: 2000 },
    nightCap: { cents: 500 },
  },
  freeParking: { days: [0], to: 22 * 60 + 30 },
};

const round5 = (x) => Math.round(x * 1e5) / 1e5;

/**
 * One row per car park that sells short-term parking:
 * [no, lat, lng, flags, address], flags: c = central, n = night parking (night cap),
 * f7 / f13 = free on Sundays from 7am / 1pm to 10.30pm, k = coupon parking (charged per 30 min).
 */
export function toCarparks(records) {
  const out = [];
  for (const r of records) {
    if (!r.car_park_no || String(r.short_term_parking).toUpperCase() === 'NO') continue;
    const E = Number(r.x_coord);
    const N = Number(r.y_coord);
    if (!Number.isFinite(E) || !Number.isFinite(N) || E < 1000 || N < 1000) continue;
    const { lat, lng } = svy21ToWgs84(E, N);
    if (lat < 1.15 || lat > 1.48 || lng < 103.6 || lng > 104.1) continue; // not in Singapore: bad row
    let flags = '';
    if (CENTRAL.includes(r.car_park_no)) flags += 'c';
    if (String(r.night_parking).toUpperCase() === 'YES') flags += 'n';
    const free = String(r.free_parking).toUpperCase();
    if (free.includes('7AM')) flags += 'f7';
    else if (free.includes('1PM')) flags += 'f13';
    if (/COUPON/i.test(r.type_of_parking_system)) flags += 'k';
    out.push([r.car_park_no, round5(lat), round5(lng), flags, String(r.address ?? '').trim()]);
  }
  return out;
}
