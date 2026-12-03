// Singapore public holidays (Ministry of Manpower list on data.gov.sg, public API, no key).
// Includes the extra day off when a holiday falls on a Sunday. Never fails the job: returns
// null if the list can't be read, and the caller leaves holidays out.
const API = 'https://data.gov.sg/api/action/datastore_search?resource_id=d_8ef23381f9417e4d4254ee8b4dcdb176&limit=1000';

/** Rows → sorted unique "YYYY-MM-DD" dates. */
export function holidayDates(records) {
  const dates = (records ?? []).map((r) => String(r?.date ?? '')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  return [...new Set(dates)].sort();
}

export async function fetchHolidays() {
  try {
    const res = await fetch(API, { headers: { 'user-agent': 'jetwing-data weekly file (GitHub Actions)' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const dates = holidayDates((await res.json())?.result?.records);
    if (dates.length < 20) throw new Error(`only ${dates.length} holidays`);
    return dates;
  } catch (e) {
    console.log(`::warning::Public holidays not added (${e.message}).`);
    return null;
  }
}

export const HOLIDAY_ATTRIBUTION = 'Contains information from Singapore Public Holidays (Ministry of Manpower) from data.gov.sg, made available under the terms of the Singapore Open Data Licence version 1.0.';
