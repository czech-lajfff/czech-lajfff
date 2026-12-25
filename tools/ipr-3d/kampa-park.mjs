// #550 · Diagnostika pěšího mostu v parku. Vstupy mimo git: docs/IPR-KAMPA-PARK.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { wgsToKrovak } from '../fetch-dem.mjs';
import { toLatLon, toLocal } from '../lib/proj.mjs';
import { krovakToWgs } from './projection.mjs';
import { ATTRIBUTION } from './sources.mjs';

const hashes = {
  tile: '71390e55051740eb2f499ed45f69758e3e975eca03d659116797f83fc13e0238',
  laser: 'd402e7e16a4ef66a5c561fc10b7f947c24e12d943833eb6d891d304ee4fa64eb',
  dmr: '6d4003c7a01ec8f5c341ec5c49b23b02025a28d0c2cb8d8c224e0faacf29a20d',
  ok: '472451ba2f135bb997f2bee525053704e07a05ebebfda4701547a4348af79e55',
  spring: '44a1f6560d20cc35b6fe3c68e2eb7a745c465c746cc3b4dd89dd5329b6093786',
  edges: '7eab080da53f0a90b3ab04b483bcdf4d74e7354608f9ebbad06d97cf4b050dcd',
};

function checked(path, key) {
  const raw = readFileSync(path);
  const data = key === 'tile' ? unpackWorldSync(raw) : raw;
  assert.equal(createHash('sha256').update(data).digest('hex'), hashes[key], 'Jiný vstup: ' + key);
  return data;
}

export function parkRoute() {
  const { roads } = decodeTile(checked(new URL('../../public/data/world/t_-2_0.bin', import.meta.url), 'tile'));
  const [west, bridge, east] = [28702057, 28702063, 1234073371].map(id => roads.find(r => r.id === id));
  assert.ok(bridge.bridge && bridge.t === 'footway' && bridge.p.length === 4);
  assert.deepEqual(west.p.slice(-2), bridge.p.slice(0, 2));
  assert.deepEqual(east.p.slice(0, 2), bridge.p.slice(-2));
  const [ax, az, bx, bz] = bridge.p;
  return { osm: bridge.id, width: bridge.w + 0.6, length: Math.hypot(bx - ax, bz - az),
    path: [...west.p.slice(-4), ...east.p.slice(0, 4)] };
}

// Staničení jako v IPR-KAMPA-KOTY: na uzlech směr mostu, mimo ně sousední cesta.
export function frame({ path, length }, s) {
  const i = s < 0 ? 0 : s > length ? 4 : 2;
  const [a, b, c, d] = path.slice(i, i + 4);
  const len = Math.hypot(c - a, d - b);
  const t = i === 0 ? len + s : i === 4 ? s - length : s;
  assert.ok(t >= 0 && t <= len, 'Mimo trasu');
  const u = (c - a) / len, v = (d - b) / len;
  const x = a + t * u, z = b + t * v;
  return {
    x, z, en: wgsToKrovak(...toLatLon(x, z)),
    relative: p => ({ ...p, ds: (p.x - x) * u + (p.z - z) * v, n: (p.z - z) * u - (p.x - x) * v }),
  };
}

// Jen vodorovný průnik. Čela ZPS jsou společná dvěma plochám, nikoli stranami cesty.
export function limits(edges) {
  const hits = [];
  for (const [a, b] of edges) {
    if (a.ds === b.ds) continue;
    const t = -a.ds / (b.ds - a.ds);
    const n = a.n + t * (b.n - a.n);
    if (t >= 0 && t <= 1 && Math.abs(n) <= 6) hits.push(n);
  }
  hits.sort((a, b) => a - b);
  const left = hits.filter(n => n < 0).at(-1) ?? null;
  const right = hits.find(n => n > 0) ?? null;
  const width = left !== null && right !== null ? right - left : null;
  return { left, right, width };
}

function point(e, north, h, cls, _time, _source, red, nir) {
  const [x, z] = toLocal(...krovakToWgs(e, north));
  const contrast = nir + red > 0 ? (nir - red) / (nir + red) : null;
  return { e, north, x, z, h, cls, contrast };
}

// Podezření na zlomovou dvojici (horní a dolní bod 1G). Nevybírat vyšší za povrch.
export function paired(p, cloud) {
  return p.cls === 6 && cloud.some(q => q !== p && q.cls === 6 &&
    Math.hypot(p.e - q.e, p.north - q.north) <= 0.12 && Math.abs(p.h - q.h) >= 0.1);
}

// Výšky se nepřenášejí do osy. I pro sudý počet vracíme skutečný bod (dolní medián).
export function band(points, offset = 0, half = 0.75) {
  return points.filter(p => Math.abs(p.ds) <= 0.5 && Math.abs(p.n - offset) <= half);
}

export function stats(points) {
  if (!points.length) return null;
  const sorted = [...points].sort((a, b) => a.h - b.h);
  const { e, north, h, n, ds, cls, contrast } = sorted[(sorted.length - 1) >> 1];
  return { count: sorted.length, min: sorted[0].h, max: sorted.at(-1).h, median: { e, north, h, n, ds, cls, contrast } };
}

function optical(points) {
  const samples = stats(points);
  if (!samples) return null;
  const neutral = points.filter(p => (p.cls === 2 || p.cls === 17) && p.contrast !== null && p.contrast <= 0);
  return { ...samples, neutral: stats(neutral), classes: [...new Set(points.map(p => p.cls))].sort((a, b) => a - b) };
}

function load(raw) {
  const csv = key => checked(join(raw, key + '.csv'), key).toString().trim().split('\n').map(l => l.split(',').map(Number));
  const cloud = key => csv(key).map(row => point(...row));
  const laser = cloud('laser'), dmr = cloud('dmr'), ok = cloud('ok');
  for (const p of laser) p.pair = paired(p, laser);
  const spring = csv('spring').flatMap((row, i) => row.map((h, j) => point(-743830.5 + j, -1043117.5 - i, h)));
  // Odstranit obě kopie společných čel, aniž bychom spojili různé prstence.
  const segments = csv('edges').map(([id, , ...coords]) => {
    const ends = [coords.slice(0, 3), coords.slice(3)];
    return { id, key: ends.map(p => p.join(',')).sort().join(';'), ends };
  });
  const sides = segments.filter(a => !segments.some(b => a.id !== b.id && a.key === b.key))
    .map(({ ends }) => ends.map(p => point(...p)));
  assert.equal(segments.length - sides.length, 4);
  // Východní rozvětvení: skutečné vrcholy obvodu, ne průsečíky s dopočítanou výškou.
  const fork = segments.filter(p => p.id === 1000405520518).map(p => point(...p.ends[0]));
  return { laser, dmr, ok, spring, sides, fork };
}

export function survey(raw) {
  const route = parkRoute(), b = route.length;
  const { laser, dmr, ok, spring, sides, fork } = load(raw);
  function section(s) {
    const { x, z, en, relative } = frame(route, s);
    const edges = limits(sides.map(ends => ends.map(relative)));
    const local = ok.filter(p => Math.hypot(p.x - x, p.z - z) < 7).map(relative);
    const cells = band(spring.map(relative));
    // Mřížky jsou souosé. Konfrontace přímo na středech buněk, ne s nejbližším sousedem.
    const coincident = cells.map(p => {
      const q = local.find(q => q.e === p.e && q.north === p.north);
      assert.ok(q, 'Chybí vzorek OK ve středu DSM');
      return { e: p.e, north: p.north, spring: p.h, ok: q.h, cls: q.cls, contrast: q.contrast, delta: p.h - q.h };
    });
    const interior = band(laser.map(relative));
    const single = interior.filter(p => !p.pair && [2, 6].includes(p.cls));
    assert.ok(new Set(single.map(p => p.cls)).size <= 1, 'Nesměšovat terén s konstrukcí 1G');
    const rim = n => n === null ? null : optical(band(local, n, 0.25));
    return {
      s, x, z, en, edges,
      laser: stats(single),
      pairs: stats(interior.filter(p => p.pair)),
      terrain: stats(band(dmr.map(relative))),
      ok: optical(band(local)), coincident,
      left: rim(edges.left), right: rim(edges.right),
      // Citlivost na boční posun. Stále uvnitř pásu ±1,25 m.
      shifted: [-1, 1].map(n => stats(band(local, n, 0.25))),
    };
  }
  const stations = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, b / 4, 6, 7, 8, b / 2, 10, 11, 12, 13,
    3 * b / 4, 15, 16.179, b - 1, b, b + 1, b + 2, b + 3, b + 4, b + 5, b + 6];
  return { attribution: [ATTRIBUTION, '© ČÚZK', '© přispěvatelé OpenStreetMap'], hashes,
    route, sections: stations.map(section),
    fork: fork.map(frame(route, b + 6).relative)
      .filter(p => p.ds >= -6 && p.ds <= 2 && Math.abs(p.n) <= 6)
      .map(({ e, north, h, ds, n }) => ({ e, north, h, fromB: ds + 6, n })) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raw = process.argv[2]?.match(/^--raw=(.+)$/)?.[1];
  assert.ok(raw, 'Zadejte --raw=adresář s výřezy CSV');
  console.log(JSON.stringify(survey(raw), (_, v) => typeof v === 'number' ? +v.toFixed(4) : v, 2));
}
