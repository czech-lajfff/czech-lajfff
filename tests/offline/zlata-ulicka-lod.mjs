// npx vite-node tests/offline/zlata-ulicka-lod.mjs [--raw=/…/data-raw [--s-659]]
// Vše v paměti. S listem 57-1 navíc izolovaný řez pěti střech, bez vazby do hry.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ringArea } from '../../tools/lib/outline.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, LOD_MIN_AREA, simplifyLodList } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, excluded } from '../../tools/ipr-3d/candidates/p1-hrad.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { contacts, inspect, keep, retain, targets } from '../../tools/ipr-3d/zlata-ulicka-lod.mjs';

const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(read('terrain.bin'));
const tiles = [-2, -1].map(z => decodeTile(read('world/' + tileFile(-3, z))));
const bytes = read('world/lod.bin');
const lod = decodeLod(bytes);
assert.ok(bytes.equals(encodeLod(lod)));
const registry = JSON.parse(readFileSync(new URL('../../src/data/iprBuildingTiles.json', import.meta.url)));
const approved = new Set(Object.values(registry).flat().map(r => r.id));
const models = tiles[0].buildings.filter(isHiddenBuilding).map(r => r.id);
assert.deepEqual(models, [251243578, 455283563, 1138679705]);
// V prázdném seznamu nemůže odmítnutí způsobit už existující záznam.
const empty = { tiles: [{ tx: -3, tz: -2, buildings: [] }] };
assert.throws(() => retain(empty, tiles, isHiddenBuilding, [models[0]]), /Nevhodný obrys/);

const all = tiles.flatMap(t => t.buildings.map((rec, index) => ({ rec, index, tile: t.tz })));
const records = ids => ids.map(id => {
  const found = all.filter(r => r.rec.id === id);
  assert.equal(found.length, 1, String(id));
  return found[0];
});
// finishPoly před filtrem pracuje v decimetrech. Float32 z dekodéru vrátíme
// na tuto mřížku jen při hodnocení podmínky, nikoli při měření geometrie.
const area = rec => Math.abs(ringArea(Array.from(rec.p, x => Math.round(x * 10) / 10)));
const selection = records(keep);
const existing = records([1568419080, 1568419071]);
// Výběr uzavřít právě o jeden krok po hranách a poté jen o protějšky
// přes hranici. Sousedství odvodit z obou dlaždic, ne ze seznamu keep.
const direct = new Set(records(targets));
for (const a of records(targets)) {
  for (const b of all) if (a !== b && partyWalls([a, b]).length) direct.add(b);
}
const needed = new Set(direct);
for (const a of direct) {
  for (const b of all) if (a.tile !== b.tile && partyWalls([a, b]).some(w => w.exact)) needed.add(b);
}
const far = new Set(lod.tiles.flatMap(t => t.buildings.map(b => b.id)));
const ids = [...needed].map(r => r.rec.id);
assert.deepEqual(new Set(ids.filter(id => !far.has(id))), new Set(keep));
assert.deepEqual(new Set(ids.filter(id => far.has(id))), new Set(existing.map(r => r.rec.id)));
for (const { rec } of selection) {
  assert.ok(area(rec) < 30 && rec.h >= 3 && !rec.minH);
  assert.ok(!approved.has(rec.id));
  assert.ok(!isHiddenBuilding(rec) && !far.has(rec.id));
}
assert.deepEqual(selection.slice(0, 5).map(r => r.index), [97, 98, 100, 93, 3]);

assert.deepEqual(selection.filter(({ rec }) => {
  const z = rec.p.filter((_, i) => i % 2);
  return Math.min(...z) < -500 && Math.max(...z) > -500;
}).map(r => r.rec.id), [26426920, 1568419087, 1568419088, 26426921]);

const fiveBytes = encodeLod(retain(lod, tiles, isHiddenBuilding, targets));
const trialBytes = encodeLod(retain(lod, tiles, isHiddenBuilding));
const trial = decodeLod(trialBytes);
const added = trial.tiles.flatMap((t, i) => {
  const before = lod.tiles[i].buildings;
  assert.deepEqual(t.buildings.slice(0, before.length), before);
  return t.buildings.slice(before.length).map(b => {
    const source = selection.find(r => r.rec.id === b.id);
    assert.equal(t.tz, source.tile);
    assert.deepEqual(b.p, source.rec.p);
    return { b };
  });
});
assert.deepEqual(added.map(r => r.b.id).sort(), [...keep].sort());
for (const min of LOD_MIN_AREA.slice(2)) assert.deepEqual(simplifyLodList(added, min), []);
const sizes = data => ({ bytes: data.length, gzip: gzipSync(data, { level: 9 }).length, sha256: sha(data) });
const report = { original: sizes(bytes), five: sizes(fiveBytes), group: sizes(trialBytes) };

function levels(rec) {
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  return { base: Math.min(...heights), top: Math.max(...heights) + rec.h };
}

function build({ rec, tile }, world, iprRoof) {
  const info = { rec, ...levels(rec), iprRoof };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const block = world.tiles.find(t => t.tx === -3 && t.tz === tile).buildings.find(b => b.id === rec.id);
  if (!block) {
    // Mapa střech jen nahrazuje záznamy seznamu; sama nic nevykreslí.
    if (iprRoof) assert.equal(buildLodGeometry([], undefined, true, new Map([[rec.id, info]])), null);
    return { rec, tile, lod0 };
  }
  assert.ok(!isHiddenBuilding(block));
  const { base, top } = levels(block);
  const b = { ...block, h: top - base };
  const lod1 = buildLodGeometry([{ b, base, tx: -3, tz: tile }], undefined, true,
    iprRoof ? new Map([[rec.id, info]]) : undefined);
  return { rec, tile, lod0, lod1 };
}

const sample = [...selection, ...existing];
const original = sample.map(r => build(r, lod));
const five = decodeLod(fiveBytes);
const partial = sample.map(r => build(r, five));
const group = sample.map(r => build(r, trial));
function measure({ rec, tile, lod0, lod1 }) {
  return { id: rec.id, tile, area: area(rec), h: rec.h, minH: rec.minH ?? 0,
    near: inspect(lod0, rec), far: inspect(lod1, rec) };
}
report.rows = group.map(measure);
const missing = rows => rows.filter(r => !r.lod1).map(r => r.rec.id);
assert.deepEqual(missing(original), keep);
assert.deepEqual(missing(partial), keep.slice(5));
assert.deepEqual(missing(group), []);
const cost = rows => rows.filter(r => keep.includes(r.rec.id)).reduce((n, r) => n + (r.lod1?.index.length ?? 0) / 3, 0);
assert.deepEqual([cost(original), cost(partial), cost(group)], [0, 50, 152]);
assert.deepEqual([fiveBytes.length - bytes.length, trialBytes.length - bytes.length], [212, 624]);
for (const row of report.rows.filter(r => keep.includes(r.id))) {
  for (const m of [row.near, row.far]) {
    assert.ok(m.roof && !m.unknown && !m.openings.length);
    assert.ok(Math.max(m.overlap, m.missing, m.outside) < 1e-8);
  }
}

// Záporný případ: místo druhého střešního trojúhelníku znovu první.
// Počet trojúhelníků se nezmění, test musí najít jak díru, tak dvojí krytí.
const { rec, lod1 } = group[0];
const index = lod1.index.slice();
index.copyWithin(index.length - 3, index.length - 6, index.length - 3);
const damaged = inspect({ ...lod1, index }, rec);
assert.ok(damaged.missing > 7 && damaged.overlap > 7);

report.groupContacts = contacts(group);
report.variants = [original, partial, group].map(rows => {
  const edges = rows === group ? report.groupContacts : contacts(rows);
  return {
    missing: missing(rows), triangles: cost(rows),
    farPairs: edges.filter(c => c.modes['11']).map(c => c.id),
    boundary: edges.filter(c => c.crossTile).map(c => ({ id: c.id, modes: c.modes })),
  };
});
assert.deepEqual(report.variants.map(v => v.farPairs.length), [0, 5, 20]);

const modes = ['00', '01', '10', '11'];
const pair = (a, b, list = report.groupContacts) => list.find(c => c.id[0] === a && c.id[1] === b).modes;
const close = (x, y) => assert.ok(Number.isFinite(x) && Math.abs(x - y) < 0.000001, x + ' ≠ ' + y);
const exact = report.groupContacts.filter(c => c.walls.some(w => w.exact));
assert.equal(exact.length, 14);
for (const c of exact) for (const k of modes) {
  const cut = c.modes[k];
  assert.ok(cut.states.length && cut.states.every(s => ['shoda', 'krytý'].includes(s)));
  assert.ok(cut.overlap < 1e-8 && cut.open < 0.001);
}
for (const variant of report.variants) {
  assert.equal(variant.boundary.length, 3);
  for (const c of variant.boundary) {
    assert.deepEqual(modes.filter(m => c.modes[m]), variant.triangles === 152 ? modes : ['00']);
  }
}
for (const [a, b, ...steps] of [
  [1568419087, 1568419088, 0.042053, 1.057945, 1.142059, 0.042061],
  [26426920, 26426921, 0.042915, 1.142914, 1.057083, 0.042915],
  [1568419087, 26426921, 2.645409, 1.545410, 3.745415, 2.645416],
]) modes.forEach((m, i) => close(pair(a, b)[m].step, steps[i]));
for (const m of modes) {
  close(pair(1568419079, 1568419071)[m].gaps[0], m[1] === '1' ? 0.741815 : -0.057358);
  close(pair(1568419078, 1568419079)[m].gaps[0], 0.008899);
  close(pair(26426918, 26426917)[m].gaps[0], 0.012559);
  close(pair(26426910, 1568419078)[m].overlap, 0.151325);
  close(pair(26426910, 1568419079)[m].gaps[0], 0.008899);
  const end = pair(26426910, 1568419071)[m];
  close(end.gaps[0], m[1] === '1' ? 0.532799 : -0.052302);
  close(end.overlap, m[1] === '1' ? 0 : 0.346306);
}

const overlap = faces => coverage(faces.filter(f => f.kind === 1).map(f => f.points)).overlap;
const fixed = process.argv.includes('--s-659');
const raw = process.argv.find(s => s.startsWith('--raw='));
if (fixed) assert.ok(raw, 'Pro kontrolu #659 zadejte --raw=…');
if (raw) {
  const { file, bytes, sha256 } = SOURCES.buildings;
  const path = join(rawDirectory(raw.slice(6)), file);
  assert.deepEqual(await fileDigest(path), { bytes, sha256 });
  const objects = prepareObjects(readShapeArchive(path, 'BD3_Prah71', krovakBounds(batch.bounds)), terrain.waterLevelAsl);
  const ipr = new Map();
  report.ipr = [];
  for (const row of records(targets)) {
    const { rec, tile } = row, { id } = rec;
    const { iprId } = excluded.find(b => b.id === id);
    // Jeden izolovaný objekt najednou, stejný dočasný klíč kodeku, nikoli nový slot registru.
    const matches = matchBuildings(tiles[0].buildings, objects, [{ id, iprId, slot: 1 }]);
    const picked = acceptedObjects(matches, objects);
    assert.deepEqual(picked.map(o => o.id), [iprId]);
    const files = encodeTiles(picked);
    assert.deepEqual(files.map(f => f.file), [tileFile(-3, tile)]);
    const faces = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, -3, tile).get(1);
    const roof = fitIprRoof(rec, faces, levels(rec).base);
    assert.ok(roof && !roof.details.length);
    assert.ok(!build(row, lod, roof).lod1);
    const mesh = build(row, trial, roof);
    ipr.set(id, mesh);
    report.ipr.push({ ...measure(mesh), iprId, before: overlap(picked[0].faces), decoded: overlap(faces),
      eaveDelta: roof.eave - levels(rec).top,
      farHash: sha(mesh.lod1.position), nearHash: sha(mesh.lod0.position) });
  }
  const [, , middle, east, front] = report.ipr;
  assert.deepEqual(report.ipr.map(r => [r.near.roof, r.far.roof]), [[9, 9], [10, 10], [15, 15], [12, fixed ? 12 : 11], [19, 19]]);
  for (const r of report.ipr) for (const m of [r.near, r.far]) {
    assert.ok(m.missing < 0.0002 && m.outside < 0.0002);
    if (r !== front) assert.ok(m.overlap < 1e-7);
    else close(m.overlap, 0.049913);
  }
  assert.deepEqual(report.ipr.map(r => r.far.unknown), [0, 2, 7, 0, 0]);
  assert.deepEqual(report.ipr.map(r => r.far.openings.length), [0, 0, fixed ? 0 : 2, fixed ? 0 : 1, fixed ? 2 : 6]);
  if (!fixed) {
    for (const gap of middle.far.openings) {
      close(gap.height, 0.044006);
      assert.ok(!gap.blocked);
    }
    close(east.far.openings[0].height, 0.005096);
    assert.ok(east.far.openings[0].blocked);
  }
  close(front.before, 0.000839);
  close(front.decoded, 0.049856);
  close(front.eaveDelta, 5.399405);
  for (const m of [front.near, front.far]) assert.ok(m.openings.some(g => g.height > 0.59 && !g.blocked));
  report.iprContacts = contacts(group.map(r => ipr.get(r.rec.id) ?? r)).filter(c => c.id.some(n => ipr.has(n)));
  for (const m of modes) {
    const cut = pair(middle.id, 26426918, report.iprContacts)[m];
    close(cut.open, 0.353203);
    assert.ok(cut.openLength > 0.000009 && cut.openLength < 0.000010);
    close(pair(1568419085, 1568419086, report.iprContacts)[m].step, 2.090733);
    close(pair(middle.id, east.id, report.iprContacts)[m].step, !fixed && m[0] === '1' ? 1.852724 : 1.850931);
  }
}
console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(8) : v, 2));
