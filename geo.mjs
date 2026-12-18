// Map helpers for the weekly ERP file (no packages): reading a zip, a shapefile (.shp + .dbf) and
// converting Singapore's SVY21 grid to GPS latitude/longitude. Tested by geo.test.mjs.
import { inflateRawSync } from 'node:zlib';

/** Files inside a zip: { 'folder/name.ext': Buffer }. Handles stored and deflated entries. */
export function unzip(buf) {
  const out = {};
  // Find the central directory from the end-of-central-directory record.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip directory');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + size);
    if (!name.endsWith('/')) out[name] = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : null;
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Rows of a .dbf attribute table, as { FIELD: 'text' }. */
export function readDbf(buf) {
  const count = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recordLen = buf.readUInt16LE(10);
  const fields = [];
  for (let o = 32; buf[o] !== 0x0d; o += 32) {
    fields.push({ name: buf.toString('latin1', o, o + 11).replace(/\0.*$/, ''), len: buf[o + 16] });
  }
  const rows = [];
  for (let i = 0; i < count; i++) {
    let p = headerLen + i * recordLen + 1; // first byte is the deleted flag
    const row = {};
    for (const f of fields) {
      row[f.name] = buf.toString('latin1', p, p + f.len).trim();
      p += f.len;
    }
    rows.push(row);
  }
  return rows;
}

/** The points of each record in a .shp (polylines and points), in file order. */
export function readShp(buf) {
  const shapes = [];
  let p = 100;
  while (p + 8 <= buf.length) {
    const contentLen = buf.readInt32BE(p + 4) * 2;
    const c = p + 8;
    const type = buf.readInt32LE(c);
    const pts = [];
    if (type === 1) pts.push([buf.readDoubleLE(c + 4), buf.readDoubleLE(c + 12)]);
    else if (type === 3 || type === 5) {
      const nParts = buf.readInt32LE(c + 36);
      const nPoints = buf.readInt32LE(c + 40);
      const start = c + 44 + nParts * 4;
      for (let i = 0; i < nPoints; i++) pts.push([buf.readDoubleLE(start + i * 16), buf.readDoubleLE(start + i * 16 + 8)]);
    }
    shapes.push(pts);
    p = c + contentLen;
  }
  return shapes;
}

// ---------- SVY21 → WGS84 (Singapore Land Authority's published formulae) ----------
const a = 6378137;
const f = 1 / 298.257223563;
const oLat = 1.366666; // degrees
const oLon = 103.833333;
const oN = 38744.572;
const oE = 28001.642;
const k = 1;
const b = a * (1 - f);
const e2 = 2 * f - f * f;
const e4 = e2 * e2;
const e6 = e4 * e2;
const A0 = 1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256;
const A2 = (3 / 8) * (e2 + e4 / 4 + (15 * e6) / 128);
const A4 = (15 / 256) * (e4 + (3 * e6) / 4);
const A6 = (35 * e6) / 3072;
const rad = Math.PI / 180;
const meridian = (lat) =>
  a * (A0 * lat - A2 * Math.sin(2 * lat) + A4 * Math.sin(4 * lat) - A6 * Math.sin(6 * lat));

/** SVY21 easting/northing (metres) → { lat, lng } in degrees. */
export function svy21ToWgs84(E, N) {
  const Nprime = N - oN;
  const Mo = meridian(oLat * rad);
  const Mprime = Mo + Nprime / k;
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n2 * n;
  const n4 = n2 * n2;
  const G = a * (1 - n) * (1 - n2) * (1 + (9 * n2) / 4 + (225 * n4) / 64) * rad;
  const sigma = (Mprime * Math.PI) / (180 * G);
  const latPrime =
    sigma +
    ((3 * n) / 2 - (27 * n3) / 32) * Math.sin(2 * sigma) +
    ((21 * n2) / 16 - (55 * n4) / 32) * Math.sin(4 * sigma) +
    ((151 * n3) / 96) * Math.sin(6 * sigma) +
    ((1097 * n4) / 512) * Math.sin(8 * sigma);
  const sinLat = Math.sin(latPrime);
  const rho = (a * (1 - e2)) / Math.pow(1 - e2 * sinLat * sinLat, 1.5);
  const v = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const psi = v / rho;
  const t = Math.tan(latPrime);
  const Eprime = E - oE;
  const x = Eprime / (k * v);
  const x2 = x * x;
  const x3 = x2 * x;
  const x5 = x3 * x2;
  const x7 = x5 * x2;
  const latFactor = t / (k * rho);
  const lat1 = latFactor * ((Eprime * x) / 2);
  const lat2 = latFactor * (((Eprime * x3) / 24) * (-4 * psi * psi + 9 * psi * (1 - t * t) + 12 * t * t));
  const lat3 =
    latFactor *
    (((Eprime * x5) / 720) *
      (8 * psi ** 4 * (11 - 24 * t * t) - 12 * psi ** 3 * (21 - 71 * t * t) + 15 * psi * psi * (15 - 98 * t * t + 15 * t ** 4) + 180 * psi * (5 * t * t - 3 * t ** 4) + 360 * t ** 4));
  const lat4 = latFactor * (((Eprime * x7) / 40320) * (1385 - 3633 * t * t + 4095 * t ** 4 + 1575 * t ** 6));
  const lat = latPrime - lat1 + lat2 - lat3 + lat4;
  const secLat = 1 / Math.cos(latPrime);
  const lon1 = x * secLat;
  const lon2 = ((x3 * secLat) / 6) * (psi + 2 * t * t);
  const lon3 = ((x5 * secLat) / 120) * (-4 * psi ** 3 * (1 - 6 * t * t) + psi * psi * (9 - 68 * t * t) + 72 * psi * t * t + 24 * t ** 4);
  const lon4 = ((x7 * secLat) / 5040) * (61 + 662 * t * t + 1320 * t ** 4 + 720 * t ** 6);
  const lng = oLon * rad + lon1 - lon2 + lon3 - lon4;
  return { lat: lat / rad, lng: lng / rad };
}

/**
 * ERP gantry number from the shapefile ("47", or newer "OS041" = 41). Null for other gantries.
 * ERP 2.0 (from 1 Jan 2027): the gantry frames come down and the same places become charging
 * zones, so LTA may rename the map file and its columns. A file without GNTRY_NUM is read from
 * the first column whose name looks like a gantry/zone/charging-point number, and the TYP_CD
 * check (structure type; "P" = ERP) only applies when the file still has that column.
 */
export function erpGantryNumber(row) {
  if ('TYP_CD' in row && row.TYP_CD !== 'P') return null; // other overhead structures (signs, height bars)
  const key =
    'GNTRY_NUM' in row
      ? 'GNTRY_NUM'
      : Object.keys(row).find((k) => /^(GNTRY|GANTRY|ERP|ZONE|CHRG|CHARG|CP)[A-Z_]*?(NUM|NO|ID)$/i.test(k));
  const m = /^(?:OS0*)?(\d{1,3})$/.exec(String((key && row[key]) ?? '').trim());
  return m ? Number(m[1]) : null;
}

/**
 * Map points for each ERP gantry number, in GPS coordinates: the middle of each of its lines.
 * A number can appear in more than one place in LTA's file (e.g. gantry 28), so every place is
 * kept rather than averaged into a point between them.
 */
export function gantryPoints(rows, shapes) {
  const byNo = new Map();
  rows.forEach((row, i) => {
    const no = erpGantryNumber(row);
    const pts = shapes[i] ?? [];
    if (no == null || pts.length === 0) return;
    const e = pts.reduce((t, p) => t + p[0], 0) / pts.length;
    const n = pts.reduce((t, p) => t + p[1], 0) / pts.length;
    const { lat, lng } = svy21ToWgs84(e, n);
    const list = byNo.get(no) ?? [];
    const point = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
    // Two lines of the same gantry (both directions) a few metres apart count as one place.
    if (!list.some((q) => Math.hypot((q.lat - point.lat) * 111_000, (q.lng - point.lng) * 111_000) < 150)) list.push(point);
    byNo.set(no, list);
  });
  return [...byNo.entries()].map(([no, points]) => ({ no, points })).sort((x, y) => x.no - y.no);
}
