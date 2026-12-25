// Část #550. Offline kontrola kót, ne předpis pro hru. Vstupy a význam řezů: docs/IPR-KAMPA-KOTY.md.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { toLocal } from '../lib/proj.mjs';
import { routes as surveyedRoutes } from './kampa.mjs';
import { krovakToWgs } from './projection.mjs';
import { ATTRIBUTION, fileDigest } from './sources.mjs';

const hashes = {
  DI: 'd175c825932993ecde46edc779b932cd7449ab3450eb63b1342681c290a9b4e5',
  ZPS_DOP: '456c7b6d59c9fa2a73ead4bf17145d719eea62696c9fe6803e59a49e022d4215',
  ZPS_KR: 'ea81e0309972c40cc835c5d9e531267ef94fb3b3e21449fce4db994a23f7e776',
  ZPS_OPL: '919a9e7128f98ed92dcc9f928737755bd531dfc9d2409da026b6405e49f38c3f',
  ZPS_PB: '3f8a60b2c113e11b317139abc4c382c5399bad50590e7938dadf410bfb48a38d',
};

// V pořadí A → B podle #586; plochy jsou předpolí, most a protější předpolí.
// Samostatné kontrolní objekty (zábradlí, zeď, body terénu…) do profilu nevstupují.
const routes = [
  {
    osm: 28702005,
    approach: 8, proposal: [188.07, 188.79, 188.86, 188.80, 188.42],
    axes: [1000414275838, 1000414276726, 1000414275151],
    surfaces: [1000210181210, 1000424557500, 1000424566364],
    faces: [100021912474, 100021912472],
    sides: [1000104951410, 1000104951409],
    controls: [100096865425, 100096865426, 100017485001, 100017451376, 100017766963],
  },
  {
    osm: 28702063,
    approach: 6, proposal: [188.09, 188.45, 189.10, 188.55, 188.48],
    axes: [1000414276369],
    surfaces: [1000405520519, 1000405520539, 1000405520518],
    faces: [100022631380, 100022631379],
    sides: [1000405292568, 1000405289255],
    controls: [1000405289337, 100029233490, 1000405241836],
  },
];

const segments = points => points.slice(1).map((b, i) => [points[i], b]);
const mix = (a, b, t) => a + (b - a) * t;
const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

export function fromJtsk(east, north, h) {
  const [x, z] = toLocal(...krovakToWgs(east, north));
  return { x, z, h }; // Bpv, nikoli výška nad hladinou
}

// x východ, z jih. n > 0 vpravo ve směru staničení, s není oříznuto na délku úseku.
export function project(a, b, p) {
  const length = distance(a, b);
  assert.ok(length > 0, 'Nulová délka osy');
  const ux = b.x - a.x, uz = b.z - a.z;
  const dx = p.x - a.x, dz = p.z - a.z;
  return { s: (dx * ux + dz * uz) / length, n: (dz * ux - dx * uz) / length, h: p.h };
}

// Průsečík úsečky s normálou, nikdy nejbližší bod prodloužené přímky.
// Souběh, chybějící kóta a nulové výšky 2D obvodů nejsou měřením.
export function cut(a, b, s) {
  if (!a || !b || ![s, a.s, b.s, a.n, b.n, a.h, b.h].every(Number.isFinite)
      || a.h <= 0 || b.h <= 0 || a.s === b.s) return null;
  const t = (s - a.s) / (b.s - a.s);
  if (t < 0 || t > 1) return null;
  return { n: mix(a.n, b.n, t), h: mix(a.h, b.h, t) };
}

export function section(left, right) {
  if (!(left?.n < 0 && right?.n > 0)) return null;
  const hit = cut({ ...left, s: left.n }, { ...right, s: right.n }, 0);
  return hit && { h: hit.h, crossPct: 100 * (right.h - left.h) / (right.n - left.n) };
}

// Pouze konkrétní otisk a serializace JVF 1.5.0.2. Nečíst polygon 2D místo Obvod3D,
// nespojit vnější a vnitřní prstenec. PB má přes 600 MB; držet jen rozpracovaný záznam.
async function readArchive(dir, layer, wanted, records) {
  const file = join(dir, 'VS_CZ010_MOMC_500054_20261130_' + layer + '.jvf.zip');
  assert.equal((await fileDigest(file)).sha256, hashes[layer], 'Jiný výdej ' + layer);
  const child = spawn('unzip', ['-p', file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const done = once(child, 'close');
  let buffer = '', type;
  const geometry = /<gml:(Point|LineString) srsName="EPSG:5514" srsDimension="3"[^>]*>([\s\S]*?)<\/gml:\1>/g;
  for await (const chunk of child.stdout.setEncoding('utf8')) {
    const parts = (buffer + chunk).split(/<\/\w+:ZaznamObjektuRefV>/);
    buffer = parts.pop();
    for (const part of parts) {
      type = part.match(/:ObjektovyTypNazev [^>]+>([^<]+)/)?.[1] ?? type;
      const id = Number(part.match(/<atr:ID>(\d+)/)?.[1]);
      if (!wanted.has(id) && type !== 'osa pozemní komunikace') continue;
      const lines = [];
      for (const [, , body] of part.matchAll(geometry)) {
        const values = body.match(/<gml:pos(?:List)?>([^<]+)/)[1].trim().split(/\s+/).map(Number);
        assert.equal(values.length % 3, 0);
        const points = [];
        for (let i = 0; i < values.length; i += 3) {
          const h = values[i + 2];
          if (wanted.has(id)) assert.ok(h > 100 && h < 600, 'Chybí kóta Bpv ' + id);
          points.push(fromJtsk(values[i], values[i + 1], h));
        }
        lines.push(points);
      }
      assert.ok(type && lines.length && !records.has(id), 'Chybí nebo se opakuje geometrie ' + id);
      records.set(id, { layer, type, lines,
        changed: part.match(/<atr:DatumZmeny>([^T]+)/)[1],
        level: Number(part.match(/<atr:UrovenUmisteniObjektu(?:DI|ZPS)>(-?\d+)/)[1]),
        heightClass: Number(part.match(/<atr:TridaPresnostiVyska>(\d+)/)[1]),
      });
    }
  }
  assert.equal((await done)[0], 0, 'Nelze přečíst ' + layer);
  if (layer === 'DI' || layer === 'ZPS_DOP') {
    assert.ok(buffer.includes('<dopinf:DatumPlatnosti>2026-11-30T00:00:00<'));
    assert.ok(buffer.includes('<dopinf:PopisDatoveSady>500054 '));
  }
}

// Trasa a šířka ze zaměření #586, ne nová aproximace ze souřadnic v dokumentaci.
export function pathFor({ path: coords, x, z, width }) {
  const path = Array.from({ length: coords.length / 2 }, (_, i) => ({ x: coords[2 * i], z: coords[2 * i + 1] }));
  const first = path.findIndex(p => p.x === x && p.z === z);
  assert.ok(first > 0 && first + 2 < path.length, 'Chybí nástup nebo výstup');
  const a = path[first], b = path[first + 1];
  const length = distance(a, b), halfWidth = width / 2;
  // Na uzlech A, B bereme normálu mostu. Za nimi pokračujeme po cestách jako v #586.
  const legs = segments(path).map(([p, q]) => ({ p, q, len: distance(p, q) }));
  legs[first].start = 0;
  for (let i = first - 1; i >= 0; i--) legs[i].start = legs[i + 1].start - legs[i].len;
  for (let i = first + 1; i < legs.length; i++) legs[i].start = legs[i - 1].start + legs[i - 1].len;
  function frame(s) {
    const leg = s >= 0 && s <= length ? legs[first] : legs.find(l => l.start <= s && s <= l.start + l.len);
    assert.ok(leg, 'Chybí předpolí ve staničení ' + s);
    const { p, q, start, len } = leg;
    const t = (s - start) / len;
    const x = mix(p.x, q.x, t), z = mix(p.z, q.z, t);
    return {
      x, z,
      relative(point) {
        const pos = project(p, q, point);
        return { ...pos, s: start + pos.s };
      },
      at: n => [x - n * (q.z - p.z) / len, z + n * (q.x - p.x) / len],
    };
  }
  return { a, b, length, halfWidth, frame };
}

function profile(route, records, survey, terrain) {
  const { osm, proposal, approach, axes, surfaces, faces, sides, controls } = route;
  const { a, b, length, halfWidth, frame } = pathFor(survey);
  const ground = (x, z) => sampleHeight(terrain, x, z) + terrain.waterLevelAsl;
  const axisPoint = p => ({ ...project(a, b, p), terrain: ground(p.x, p.z) });
  const lines = id => records.get(id).lines;
  const spans = id => lines(id).flatMap(segments);
  const sameSpan = (pair, ends) => ends.every(p => pair.some(q => distance(p, q) < 0.001 && p.h === q.h));
  // Čelo kresby musí být i společnou hranou obou ploch včetně obou kót.
  const ends = faces.map((id, i) => {
    const [pair] = spans(id);
    assert.equal(spans(id).length, 1);
    for (const surface of surfaces.slice(i, i + 2)) assert.ok(spans(surface).some(edge => sameSpan(edge, pair)));
    return pair;
  });
  // Mostní plocha = dvě čela a obě strany z kresby. V parku jsou strany zároveň zdmi.
  const border = [...ends, ...sides.flatMap(spans)];
  const deck = spans(surfaces[1]);
  assert.equal(deck.length, border.length);
  for (const pair of border) assert.ok(deck.some(edge => sameSpan(edge, pair)), 'Nesouhlasí okraj ' + osm);
  const edges = surfaces.flatMap(id => spans(id).filter(edge => !ends.some(pair => sameSpan(edge, pair)))
    .map(edge => ({ id, edge })));
  // Zkontrolovat i dlouhé osy bez vrcholu v okně. Disk pokrývá obě předpolí a normály ±6 m.
  const centre = frame(length / 2);
  const reach = 6;
  const radiusAt = s => Math.max(...[-reach, reach].map(n => {
    const [x, z] = frame(s).at(n);
    return distance({ x, z }, centre);
  }));
  const radius = Math.ceil(Math.max(radiusAt(-approach), radiusAt(length + approach)));
  const nearby = [];
  for (const [id, record] of records) {
    if (record.type === 'osa pozemní komunikace' && spans(id).some(([p, q]) => {
      const { s, n } = project(p, q, centre);
      return Math.hypot(n, Math.max(-s, s - distance(p, q), 0)) <= radius;
    })) nearby.push(id);
  }
  assert.deepEqual(nearby.sort(), [...axes].sort(), 'Nejednoznačná sada os DI ' + osm);
  const axis = axes.flatMap(id => spans(id).map(edge => ({ id, edge })));
  const stations = [-approach, 0, length / 2, length, length + approach];
  function design(s) {
    const i = stations.findIndex((v, j) => j && s <= v);
    return mix(proposal[i - 1], proposal[i], (s - stations[i - 1]) / (stations[i] - stations[i - 1]));
  }

  function row(s) {
    const { x, z, relative, at } = frame(s);
    assert.ok(radiusAt(s) <= radius);
    const proposed = design(s);
    function hits(list) {
      const result = [];
      for (const { id, edge } of list) {
        const p = cut(relative(edge[0]), relative(edge[1]), s);
        if (p && Math.abs(p.n) <= reach) result.push({ id, ...p, terrain: ground(...at(p.n)) });
      }
      return result.sort((p, q) => Math.abs(p.n) - Math.abs(q.n));
    }
    const bounds = hits(edges);
    const left = bounds.find(p => p.n < 0) ?? null, right = bounds.find(p => p.n > 0) ?? null;
    const chord = section(left, right);
    const di = hits(axis)[0] ?? null;
    const terrainBpv = [-halfWidth, 0, halfWidth].map(n => ground(...at(n)));
    // Odchylka vodorovného návrhu přes celou šířku, rozteč nejvýše 10 cm.
    const count = Math.ceil(2 * halfWidth / 0.1);
    const gaps = Array.from({ length: count + 1 }, (_, i) => proposed - ground(...at(mix(-halfWidth, halfWidth, i / count))));
    const terrainGap = [Math.min(...gaps), Math.max(...gaps)];
    return { s, x, z, proposed, terrainBpv, terrainGap, left, right, chord, di,
      chordDelta: chord ? chord.h - proposed : null, diDelta: di ? di.h - proposed : null,
      diMinusChord: di && chord && left.n <= di.n && di.n <= right.n
        ? di.h - (chord.h + chord.crossPct * di.n / 100) : null };
  }

  const samples = new Set([...stations, -approach / 2, length / 4, length * 0.75, length + approach / 2]);
  // I zlomy a skutečné konce DI, aby průměr mezi řezy nezakryl propad osy.
  for (const { edge } of axis) for (const point of edge) {
    const { s } = axisPoint(point);
    if (s >= -approach && s <= length + approach) samples.add(frame(s).relative(point).s);
  }
  const rows = [...samples].sort((u, v) => u - v).map(row);
  for (const [prev, next] of segments(rows)) {
    next.gradePct = {};
    for (const key of ['left', 'right', 'chord', 'di']) {
      next.gradePct[key] = prev[key] && next[key] ? 100 * (next[key].h - prev[key].h) / (next.s - prev.s) : null;
    }
  }
  const front = ends.map((pair, i) => {
    const [left, right] = pair.map(axisPoint).sort((p, q) => p.n - q.n);
    const { h, crossPct } = section(left, right);
    const s = mix(left.s, right.s, -left.n / (right.n - left.n));
    return { id: faces[i], left, right, s, h, crossPct, delta: h - design(s) };
  });
  const references = {};
  for (const id of [...axes, ...surfaces, ...faces, ...sides, ...controls]) {
    const { lines, ...meta } = records.get(id);
    references[id] = meta;
    if (sides.includes(id) || controls.includes(id) || axes.includes(id)) {
      references[id].points = lines[0].map(axisPoint).filter(p => p.s >= -approach && p.s <= length + approach);
    }
  }
  return { osm, a, b, length, halfWidth, radius, rows, front, references };
}

async function main(dir) {
  assert.ok(dir, 'Zadejte adresář s výdejem DTM.');
  const wanted = new Set(routes.flatMap(r => [...r.axes, ...r.surfaces, ...r.faces, ...r.sides, ...r.controls]));
  const records = new Map();
  for (const layer of Object.keys(hashes)) await readArchive(dir, layer, wanted, records);
  for (const id of wanted) assert.ok(records.has(id), 'Chybí objekt ' + id);
  assert.equal((await fileDigest('public/data/world/t_-2_0.bin')).sha256,
    '43a2d72ba8a7b59d7a0f4b3acad51308897aceb9dbc52932290a69c4f62bab55', 'Jiné cesty než #586');
  assert.equal((await fileDigest('public/data/terrain.bin')).sha256,
    '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02', 'Jiný terén než #586');
  const paths = surveyedRoutes();
  const terrain = decodeTerrain(await readFile('public/data/terrain.bin'));
  const profiles = routes.map(route => profile(route, records, paths.find(p => p.id === route.osm), terrain));
  const result = { date: '2026-11-30', attribution: ATTRIBUTION, hashes,
    proposalCommit: 'a6f30a7ad056dc8a54b197f33c2e2de953ebdb07', profiles };
  console.log(JSON.stringify(result, (_, v) => typeof v === 'number' ? Number(v.toFixed(3)) : v, 2));
}

if (!import.meta.env.VITEST) await main(process.argv[2]?.match(/^--raw=(.+)$/)?.[1]);
