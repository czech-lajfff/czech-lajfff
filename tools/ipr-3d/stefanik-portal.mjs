// Část #550. Pouze čtení; původ a omezení kontrolních kót: docs/IPR-STEFANIK-PORTAL.md.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { stefanikAxis, stefanikPlan } from '../../src/world/stefanikProfile';
import { iprToLocal, krovakBounds } from './projection.mjs';
import { readShapeArchive } from './shapefile.mjs';
import { fileDigest } from './sources.mjs';

export const hashes = {
  DI: '2e96ab691ea79115b1c1a2e470333c05f425e29d7296d2d796c04adb4e01e01d',
  ZPS_KR: '0efddf31cda528ce8763e7d87a66972baab0fc196fedc7daa1f3383d99027d1d',
  ZPS_OPL: '82996c0c6cb3958fd485e871ff8131cdcfd450bbc52237e62bbbb6de5df6c82d',
  ZPS_PB: 'e2074065de3ad43a8cc6e58daac9407f8d093bbb3f0cf38a5ffd676af706a9e7',
  bridge: 'c0ba787f95c445af95447f0841cb6b13f81c98f759d4fb58e44aa59c95d99f97',
  dmp: '259c7ba354b2a1cb9e25c1a26a3107ef4a4b7ca125adc04375eaa82debdea351',
  terrain: '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02',
};

const road = 'osa pozemní komunikace', edge = 'hranice dopravní stavby nebo plochy';
// Jen pro tento výdej. Ani dvě DI úrovně 0 nemusejí patřit ke stejné vozovce!
const roles = {
  lower: [1000414312476, road, 0],
  upperSouth: [1000414311681, road, 0],
  upperNorth: [1000414311320, road, 0],
  west: [1000414311174, road, 0],
  east: [1000414310962, road, 0],
  westRamp: [1000414312027, road, 0],
  eastRamp: [1000414311405, road, 0],
  westTunnel: [1000414311414, road, -1],
  eastTunnel: [1000414312186, road, -1],
  bankSouth: [100021764894, edge, 0],
  bankNorth: [1000360647047, edge, 0],
  wallFoot: [1000321916948, 'zeď', 0],
  wallTop: [1000321722887, 'zeď', 0],
  hillside: [100024951508, 'terénní hrana', 0],
  bridgeEdge: [100021916829, edge, 1],
  bridgeFoot: [1000320235682, 'zeď', 0],
  westEdge: [100021764883, edge, 0],
  eastEdge: [100021764873, edge, 0],
  mouth: [100021764891, edge, 0],
  crown: [100025315676, 'zeď', 0],
  pavement: [1000428618394, 'provozní plocha pozemní komunikace', 0],
};

export function local(x, h, z) {
  assert.ok([x, h, z].every(Number.isFinite) && h > 100 && h < 600, 'Chybí poloha nebo kóta Bpv');
  const s = stefanikAxis.station(x, z), u = stefanikAxis.lateral(x, z);
  return { s, u, r: s - stefanikPlan.skew * u, h };
}

export const distance = (a, b) => Math.hypot(a.s - b.s, a.u - b.u);

export function slope(a, b) {
  const d = distance(a, b);
  assert.ok(d > 0 && Number.isFinite(d) && [a.h, b.h].every(h => Number.isFinite(h) && h > 100 && h < 600),
    'Neplatný řez');
  return 100 * (b.h - a.h) / d;
}

// Právě jeden průsečík v okně; bez extrapolace a bez výběru podle nejvyššího Z.
export function cut(line, axis, value, min = -Infinity, max = Infinity) {
  assert.ok(['r', 'u'].includes(axis) && Number.isFinite(value), 'Neplatný řez');
  const other = axis === 'u' ? 'r' : 'u';
  const hits = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    if (value < Math.min(a[axis], b[axis]) || value > Math.max(a[axis], b[axis])) continue;
    assert.notEqual(a[axis], b[axis], 'Souběh s řezem');
    if (i > 1 && a[axis] === value) continue; // sdílený vrchol
    const t = (value - a[axis]) / (b[axis] - a[axis]);
    const p = {};
    for (const k of ['r', 's', 'u', 'h']) p[k] = a[k] + t * (b[k] - a[k]);
    if (p[other] < min || p[other] > max) continue;
    assert.ok([p.r, p.s, p.u, p.h].every(Number.isFinite) && [a, b].every(v => v.h > 100 && v.h < 600),
      'Chybí souřadnice řezu nebo kóta Bpv');
    hits.push(p);
  }
  assert.equal(hits.length, 1, 'Chybí jednoznačný průsečík ' + axis + '=' + value);
  return hits[0];
}

export function checkedLine(role, record) {
  const [id, type, level] = roles[role];
  assert.ok(record && record.id === id && record.type === type && record.level === level,
    'Chybí objekt nebo záměna úrovně: ' + role);
  assert.ok(record.lines?.length === (role === 'pavement' ? 2 : 1)
    && record.lines.every(line => line.length >= 2 && line.every(p =>
      [p.r, p.s, p.u, p.h].every(Number.isFinite) && p.h > 100 && p.h < 600)), 'Neúplná geometrie: ' + role);
  return role === 'pavement' ? record.lines : record.lines[0];
}

export function bankSection(lines, u) {
  const rows = {};
  let prev;
  for (const role of ['lower', 'bankSouth', 'upperSouth', 'upperNorth', 'bankNorth', 'hillside']) {
    rows[role] = cut(lines[role], 'u', u);
    if (prev) assert.ok(prev.r < rows[role].r, 'Záměna linií nábřeží');
    prev = rows[role];
  }
  assert.ok(rows.upperSouth.h > rows.lower.h && rows.upperNorth.h > rows.lower.h,
    'Záměna horní a spodní vozovky');
  return rows;
}

// JVF 1.5.0.2, pouze připnuté ZIP. OPL má zvlášť obvod a díru, nečteme 2D polygon.
// PB čteme proudově, ponecháme pouze okolí trojúhelníku.
async function readLayer(file, layer, target, records, points) {
  assert.equal((await fileDigest(file)).sha256, hashes[layer], 'Jiný výdej ' + layer);
  const wanted = new Set(Object.values(roles).map(([id]) => id));
  const child = spawn('unzip', ['-p', file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const done = once(child, 'close');
  let buffer = '', type;
  for await (const chunk of child.stdout.setEncoding('utf8')) {
    const parts = (buffer + chunk).split(/<\/\w+:ZaznamObjektuRefV>/);
    buffer = parts.pop();
    for (const xml of parts) {
      type = xml.match(/:ObjektovyTypNazev [^>]+>([^<]+)/)?.[1] ?? type;
      const id = Number(xml.match(/<atr:ID>(\d+)/)?.[1]);
      const pb = layer === 'ZPS_PB';
      if (!pb && !wanted.has(id)) continue;
      const lines = [];
      for (const [, , body] of xml.matchAll(/<gml:(Point|LineString) srsName="EPSG:5514" srsDimension="3"[^>]*>([\s\S]*?)<\/gml:\1>/g)) {
        const values = body.match(/<gml:pos(?:List)?>([^<]+)/)[1].trim().split(/\s+/).map(Number);
        assert.equal(values.length % 3, 0);
        const line = [];
        for (let i = 0; i < values.length; i += 3) {
          const [e, n, h] = values.slice(i, i + 3);
          // Pouze předvýběr v S-JTSK; vlastní vzdálenost až v metrech hry.
          if (pb && Math.hypot(e - target.e, n - target.n) > 10) continue;
          line.push(local(...iprToLocal([e, n, h], 0)));
        }
        if (line.length) lines.push(line);
      }
      if (pb && !lines.length) continue;
      const meta = { id, type, level: Number(xml.match(/:UrovenUmisteniObjektu(?:DI|ZPS)>(-?\d+)/)[1]),
        changed: xml.match(/:DatumZmeny>([^T]+)/)[1],
        xyClass: Number(xml.match(/:TridaPresnostiPoloha>(\d+)/)[1]),
        hClass: Number(xml.match(/:TridaPresnostiVyska>(\d+)/)[1]) };
      if (pb) {
        const [[p]] = lines;
        const d = distance(p, target);
        if (d <= 5) points.push({ ...meta, ...p, d });
      } else {
        assert.ok(!records.has(id), 'Duplicitní záznam');
        records.set(id, { ...meta, lines });
      }
    }
  }
  assert.equal((await done)[0], 0, 'Chyba čtení ' + layer);
}

export async function readSurvey(dir, target) {
  const records = new Map(), points = [], lines = {}, sources = {};
  for (const layer of ['DI', 'ZPS_KR', 'ZPS_OPL', 'ZPS_PB']) {
    await readLayer(resolve(dir, 'VS_CZ010_MOMC_500186_20261130_' + layer + '.jvf.zip'), layer, target, records, points);
  }
  for (const [role, [id]] of Object.entries(roles)) {
    const record = records.get(id);
    lines[role] = checkedLine(role, record);
    const { type, level, changed, xyClass, hClass } = record;
    sources[role] = { id, type, level, changed, xyClass, hClass };
  }
  assert.ok(points.some(p => p.type === 'výškový bod na terénu' && p.level === 0 && p.hClass === 3),
    'Chybí místní výškové body');
  const zip = resolve(dir, 'mosty_shp.zip');
  assert.equal((await fileDigest(zip)).sha256, hashes.bridge, 'Jiný model IPR');
  const face = readShapeArchive(zip, 'mosty', krovakBounds([300, -950, 500, -550]))
    .find(f => f.id === 1000523 && f.record === 15546);
  assert.equal(face?.rings.length, 1, 'Chybí severní plocha IPR');
  const vertices = face.rings[0].map(p => local(...iprToLocal(p, 0)));
  const range = key => [Math.min(...vertices.map(p => p[key])), Math.max(...vertices.map(p => p[key]))];
  return { sources, lines, points: points.sort((a, b) => a.d - b.d),
    ipr: { date: face.date, u: range('u'), s: range('s'), h: range('h') } };
}

// Referenční zásahy #680 b36bd714 (438;204), nikoli opakování obrazového testu.
// Vnější trojúhelník od indexu 2088, střed sítě (480; −640), krok 1.
export const exterior = [
  [312.2315673828125, 9.41639232635498, -873.0169677734375],
  [313.3067626953125, 7.856779098510742, -870.6892700195312],
  [315.61944580078125, 8.236686706542969, -871.3785400390625],
];

export function contact(face, ground) {
  assert.ok([face, ground].every(h => Number.isFinite(h) && h > 100 && h < 600), 'Chybí kóta styku');
  return { face, ground, gapMm: (face - ground) * 1000, within: ground >= face - 0.020 && ground <= face,
    cover: face + 0.040 }; // #656, nikoliv nová výška pojezdu
}

// Průsečíky jednoho konkrétního úseku DI s boky půdorysu. Porovnáváme
// výšky na totožném XY. Při jiném počtu zásahů nelze vyvodit stejný závěr.
export function throughTriangle(line, triangle) {
  assert.ok(triangle.length === 3 && [...line, ...triangle].every(p =>
    [p.s, p.u, p.h].every(Number.isFinite) && p.h > 100 && p.h < 600), 'Chybí kóta nebo souřadnice');
  const hits = [];
  const cross = (a, b) => a.s * b.u - a.u * b.s;
  const delta = (a, b) => ({ s: b.s - a.s, u: b.u - a.u });
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], ab = delta(a, b);
    for (let j = 0; j < 3; j++) {
      const c = triangle[j], d = triangle[(j + 1) % 3], cd = delta(c, d);
      const det = cross(ab, cd);
      if (det === 0) continue;
      const t = cross(delta(a, c), cd) / det, v = cross(delta(a, c), ab) / det;
      if (!(t > 0 && t < 1 && v > 0 && v < 1)) continue;
      const h = a.h + t * (b.h - a.h), ground = c.h + v * (d.h - c.h);
      const s = a.s + t * ab.s, u = a.u + t * ab.u;
      hits.push({ i, s, u, r: s - stefanikPlan.skew * u, h, ground, diff: h - ground });
    }
  }
  assert.ok(hits.length === 2 && hits[0].i === hits[1].i, 'Chybí jednoznačný průchod úseku DI');
  const [a, b] = hits.sort((p, q) => p.u - q.u);
  // Citlivost registrace XY: kolik stačí k tečnému dotyku při rovnoběžném
  // posunu osy? Vzdálenost na bližší stranu určí extrém na vrcholech.
  const offsets = triangle.map(p => cross(delta(a, b), delta(a, p)) / distance(a, b));
  const tangentShift = Math.min(Math.max(...offsets), -Math.min(...offsets));
  return { a, b, tangentShift, length: distance(a, b), roadPct: slope(a, b),
    trianglePct: slope({ ...a, h: a.ground }, { ...b, h: b.ground }) };
}

// Samostatná bodová kontrola ČÚZK, nikoli odečet z ImageServeru. LAZ
// dekóduje místní prostředí dle protokolu, žádná instalace za běhu.
export async function readDmp(dir, target) {
  const zip = resolve(dir, 'PRAH61.zip');
  assert.equal((await fileDigest(zip)).sha256, hashes.dmp, 'Jiný výdej DMP 1G');
  const script = `
import io, json, laspy, numpy as np, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    data = laspy.read(io.BytesIO(archive.read("PRAH61.laz")))
d = np.hypot(data.x - float(sys.argv[2]), data.y - float(sys.argv[3]))
i = int(np.argmin(d))
print(json.dumps([data.x[i], data.y[i], data.z[i], int(data.classification[i]), data.gps_time[i], d[i]]))
`;
  const [e, n, h, code, gps, d] = JSON.parse(execFileSync('python3', ['-I', '-c', script, zip, target.e, target.n]));
  assert.equal(code, 2, 'Nejbližší bod DMP není třídy 2');
  return { ...local(...iprToLocal([e, n, h], 0)), code, gps, d };
}
