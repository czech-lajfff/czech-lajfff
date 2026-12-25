// Část #550. Pouze měření, bez zápisu do dat nebo registrů. Postup: docs/IPR-KAMPA.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Ray, Vector3 } from 'three';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { decodeRoads, EDGE, ROAD_CLASSES, SURFACES } from '../../src/data/roadCodec.mjs';
import { round1, toLocal } from '../lib/proj.mjs';
import { asPolygon, multiArea, overlap } from './geometry.mjs';
import { prepareObjects } from './pilot.mjs';
import { krovakBounds } from './projection.mjs';
import { readShapeArchive } from './shapefile.mjs';
import { ATTRIBUTION, LICENSE, SOURCES, fileDigest, json, rawDirectory } from './sources.mjs';

const data = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const selection = [
  { id: 28702005, version: 11, surface: 'sett', car: true, before: [286250086], after: [28702004, 1150751895] },
  { id: 28702063, version: 5, surface: 'asphalt', car: false, before: [28702057], after: [1234073371] },
];

// Oba mosty jsou rovné, jednosegmentové, s užším pásem než 6 m (Bridges.ts).
export function routes() {
  const { bridges } = decodeBase(data('world/base.bin'));
  const { roads } = decodeTile(data('world/t_-2_0.bin'));
  const { ways, edges } = decodeRoads(data('roads.bin'), null);
  return selection.map(({ id, version, surface, car, before, after }) => {
    const road = bridges.find(r => r.id === id);
    assert.ok(road?.bridge && !road.tunnel && road.p.length === 4 && road.w < 6, String(id));
    const i = ways.id.indexOf(id);
    assert.equal(ROAD_CLASSES[ways.cls[i]], road.t);
    assert.equal(SURFACES[ways.surf[i]], surface);
    const flags = Array.from(edges.flags.filter((_, j) => edges.way[j] === i));
    assert.equal(flags.length, 1);
    const mask = EDGE.BRIDGE | EDGE.FOOT | EDGE.CAR_F | EDGE.CAR_B;
    assert.equal(flags[0] & mask, car ? mask : EDGE.BRIDGE | EDGE.FOOT);
    const path = [];
    for (const key of [...before, id, ...after]) {
      const { p } = roads.find(r => r.id === key);
      if (key === id) assert.deepEqual(p, road.p);
      if (path.length) assert.deepEqual(path.slice(-2), Array.from(p.slice(0, 2)));
      path.push(...p.slice(path.length ? 2 : 0));
    }
    const [x, z, bx, bz] = road.p;
    const length = Math.hypot(bx - x, bz - z);
    return { id, version, surface, car, highway: road.t, path, width: road.w + 0.6,
      x, z, ux: (bx - x) / length, uz: (bz - z) / length, length };
  });
}

function checkOsm(raw, { id, version, highway, surface, x, z, ux, uz, length }) {
  const { elements } = JSON.parse(readFileSync(join(raw, id + '.json')));
  const way = elements.find(e => e.type === 'way' && e.id === id);
  assert.equal(way.version, version);
  const tags = way.tags;
  assert.deepEqual([tags.bridge, tags['bridge:structure'], tags.highway, tags.surface], ['yes', 'arch', highway, surface]);
  assert.equal(way.nodes.length, 2);
  return way.nodes.map((node, i) => {
    const n = elements.find(e => e.type === 'node' && e.id === node);
    const [a, b] = toLocal(n.lat, n.lon);
    const error = Math.hypot(a - x - i * length * ux, b - z - i * length * uz);
    assert.equal(round1(a), round1(x + i * length * ux));
    assert.equal(round1(b), round1(z + i * length * uz));
    return { node, version: n.version, error };
  });
}

function survey(archive, { x, z, ux, uz, length, width }, datum) {
  const at = (s, o = 0) => [x + ux * s - uz * o, z + uz * s + ux * o];
  const [mx, mz] = at(length / 2);
  const bounds = krovakBounds([mx - 25, mz - 25, mx + 25, mz + 25]);
  const faces = readShapeArchive(archive, 'mosty', bounds);
  const hw = width / 2;
  // roadFootprint pilotu přidává 4 m, tady porovnáváme půdorys segmentBox bez nepatrného zkrácení sklonem.
  const deck = asPolygon([at(-0.3, hw), at(length + 0.3, hw), at(length + 0.3, -hw), at(-0.3, -hw)]);
  const candidates = [];
  for (const obj of prepareObjects(faces, datum)) {
    const { iou, offset } = overlap(deck, obj.footprint);
    if (!iou) continue;
    assert.deepEqual(obj.invalid, []);
    const triangles = obj.faces.map(f => f.points.map(p => new Vector3(...p)));
    const cut = s => {
      const [a, b] = at(s);
      const ray = new Ray(new Vector3(a, 100, b), new Vector3(0, -1, 0));
      const hits = triangles.map(t => ray.intersectTriangle(...t, false, new Vector3())).filter(Boolean);
      return hits.map(p => p.y + datum).sort((a, b) => b - a);
    };
    candidates.push({ id: obj.id, dates: obj.dates, triangles: triangles.length, area: multiArea(obj.footprint),
      iou, centerDistance: offset, bpv: { a: cut(0), mid: cut(length / 2), beforeB3: cut(length - 3), b: cut(length) } });
  }
  return { recordsInWindow: faces.length, deckArea: multiArea(deck), candidates };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const raw = rawDirectory(process.argv.find(arg => arg.startsWith('--raw='))?.slice(6));
  const source = SOURCES.bridges;
  const archive = join(raw, source.file);
  const { bytes, sha256 } = await fileDigest(archive);
  assert.equal(bytes, source.bytes);
  assert.equal(sha256, source.sha256);
  const { waterLevelAsl } = decodeTerrain(data('terrain.bin'));
  const bridges = routes().map(route => {
    const nodes = checkOsm(raw, route);
    const ipr = survey(archive, route, waterLevelAsl);
    return { ...route, nodes, ipr };
  });
  assert.deepEqual(bridges.map(b => b.nodes.map(n => [n.node, n.version])), [
    [[315519175, 2], [315519174, 3]], [[315519814, 5], [315519815, 4]],
  ]);
  assert.deepEqual(bridges[0].ipr.candidates.map(c => c.id), [1000480]);
  const [{ iou, bpv }] = bridges[0].ipr.candidates;
  assert.ok(iou > 0.46 && iou < 0.47 && bpv.b.length === 0);
  assert.ok(Math.abs(bpv.mid[0] - 188.859) < 0.001 && Math.abs(bpv.mid[1] - 188.359) < 0.001);
  assert.equal(bridges[1].ipr.recordsInWindow, 0);
  const osm = { snapshot: '2026-12-01', attribution: '© přispěvatelé OpenStreetMap', license: 'ODbL 1.0' };
  process.stdout.write(json({ ipr: { ...source, license: LICENSE, attribution: ATTRIBUTION }, osm, waterLevelAsl, bridges }));
}
