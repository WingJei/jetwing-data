// Run: node --test geo.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';

import { erpGantryNumber, gantryPoints, svy21ToWgs84, unzip } from './geo.mjs';

test('SVY21 origin is 1.366666N 103.833333E', () => {
  const o = svy21ToWgs84(28001.642, 38744.572);
  assert.ok(Math.abs(o.lat - 1.366666) < 1e-6);
  assert.ok(Math.abs(o.lng - 103.833333) < 1e-6);
});

test('1 km east of the origin is about 0.009 degrees of longitude, same latitude', () => {
  const o = svy21ToWgs84(28001.642, 38744.572);
  const p = svy21ToWgs84(29001.642, 38744.572);
  assert.ok(Math.abs(p.lng - o.lng - 1000 / 111_320) < 0.0001, `lng step ${p.lng - o.lng}`);
  assert.ok(Math.abs(p.lat - o.lat) < 0.00001);
});

test('only ERP gantries (type P), including the newer OS0NN numbers', () => {
  assert.equal(erpGantryNumber({ TYP_CD: 'P', GNTRY_NUM: '47' }), 47);
  assert.equal(erpGantryNumber({ TYP_CD: 'P', GNTRY_NUM: 'OS041' }), 41);
  assert.equal(erpGantryNumber({ TYP_CD: 'E', GNTRY_NUM: '47' }), null);
  assert.equal(erpGantryNumber({ TYP_CD: 'P', GNTRY_NUM: 'UNK' }), null);
});

test('ERP 2.0 map files with renamed columns still give the number', () => {
  assert.equal(erpGantryNumber({ ZONE_NO: '47' }), 47);
  assert.equal(erpGantryNumber({ CHRG_PT_ID: 'OS041 ' }), 41);
  assert.equal(erpGantryNumber({ NAME: 'Bukit Timah' }), null);
  assert.equal(erpGantryNumber({ TYP_CD: 'E', ZONE_NO: '47' }), null);
});

test('a number found in two places keeps both; both directions of one gantry count once', () => {
  const rows = [
    { TYP_CD: 'P', GNTRY_NUM: '28' },
    { TYP_CD: 'P', GNTRY_NUM: '28' },
    { TYP_CD: 'P', GNTRY_NUM: '28' },
  ];
  const shapes = [[[30000, 30000]], [[30010, 30005]], [[31500, 29000]]];
  const [g] = gantryPoints(rows, shapes);
  assert.equal(g.no, 28);
  assert.equal(g.points.length, 2);
});

test('reads a zip', () => {
  // A one-file zip built by hand (deflated).
  const data = Buffer.from('hello erp');
  const comp = deflateRawSync(data);
  const name = Buffer.from('a/b.txt');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(comp.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(comp.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = 30 + name.length + comp.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + name.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  const zip = Buffer.concat([local, name, comp, central, name, eocd]);
  assert.deepEqual(Object.keys(unzip(zip)), ['a/b.txt']);
  assert.equal(unzip(zip)['a/b.txt'].toString(), 'hello erp');
});
