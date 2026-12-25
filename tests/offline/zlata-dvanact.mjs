// npx vite-node tests/offline/zlata-dvanact.mjs [--raw=/…/data-raw [--s-659]]
// Žádný zápis dat. Přepínač --s-659 mění jen očekávání v kopii s #659.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, tileFile } from '../../src/data/worldCodec.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { buildLodGeometry, buildTileGeometry, LOD_MIN_AREA, simplifyLodList } from '../../src/world/buildingGeometry';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { batch, excluded } from '../../tools/ipr-3d/candidates/p1-hrad.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { inspectSurface } from '../../tools/ipr-3d/fragment-seams.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { modes, sections, stripGap, surface, variants } from '../../tools/ipr-3d/zlata-dvanact.mjs';

const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const close = (x, y) => assert.ok(Number.isFinite(x) && Math.abs(x - y) < 1e-6, x + ' ≠ ' + y);
const terrain = decodeTerrain(read('terrain.bin'));
const tiles = [-2, -1].map(z => decodeTile(read('world/' + tileFile(-3, z))));
const north = tiles[0].buildings;
const house = north[3], neighbour = north[84], east = north[91];
assert.deepEqual([house.id, neighbour.id, east.id], [26426910, 1568419071, 1568419079]);
const bytes = read('world/lod.bin');
const tile = (lod, tz) => lod.tiles.find(t => t.tx === -3 && t.tz === tz);
const coarse = tile(decodeLod(bytes), -2).buildings.find(b => b.id === neighbour.id);
const options = variants(neighbour, coarse);
assert.equal(options.length, 64);
assert.deepEqual(options[0].indices, [0, 3, 5, 6, 7, 10, 12]);

// Přesně B z #674, zde označeno A. Indexy v pořadí souboru, nikoli nová výjimka filtru.
const added = [[3, 9, 10, 11, 12, 90, 91, 93, 97, 98, 99, 100], [66, 213]];
function convert(p) {
  const copy = decodeLod(bytes);
  for (const [i, t] of tiles.entries()) {
    const list = tile(copy, t.tz).buildings;
    for (const index of added[i]) {
      const rec = t.buildings[index];
      assert.ok(!isHiddenBuilding(rec) && !rec.minH && !rec.holes?.length && !list.some(b => b.id === rec.id));
      list.push(rec);
    }
  }
  const matches = tile(copy, -2).buildings.filter(b => b.id === neighbour.id);
  assert.equal(matches.length, 1);
  matches[0].p = p;
  const binary = encodeLod(copy);
  const decoded = decodeLod(binary);
  assert.deepEqual(tile(decoded, -2).buildings.find(b => b.id === neighbour.id).p, p);
  return { decoded, cost: { bytes: binary.length, gzip: gzipSync(binary, { level: 9 }).length, sha256: sha(binary) } };
}

function levels(b) {
  const heights = Array.from({ length: b.p.length / 2 }, (_, i) => sampleHeight(terrain, b.p[2 * i], b.p[2 * i + 1]));
  return { base: Math.min(...heights), top: Math.max(...heights) + b.h };
}
function entry(b, tz) {
  const { base, top } = levels(b);
  return { b: { ...b, h: top - base }, base, tx: -3, tz };
}
function build(rec, b, tz = -2, iprRoof) {
  assert.ok(!isHiddenBuilding(rec));
  const placed = { rec, ...levels(rec), iprRoof };
  const map = iprRoof && new Map([[rec.id, placed]]);
  const near = buildTileGeometry([placed], isHiddenBuilding);
  const far = b && buildLodGeometry([entry(b, tz)], undefined, true, map);
  return { rec, lod: [surface(rec, near), surface(rec, far)] };
}

// Nejméně bodů pro návrat obou lokálních kontaktů do stavu LOD0.
// Ani úplná obnova souseda není důkazem společné hranice.
const fronts = [house, east].map(rec => build(rec, rec));
const walls = fronts.map(({ rec }) => {
  const cuts = partyWalls([{ rec }, { rec: neighbour }]);
  assert.equal(cuts.length, 1);
  assert.ok(!cuts[0].exact);
  return cuts[0];
});
const original = build(neighbour, coarse);
const reference = [...original.lod[0].footprint, ...coverage(original.lod[1].roof).shape];
const search = options.map(({ added, p }) => {
  const b = { ...coarse, p };
  const far = surface(neighbour, buildLodGeometry([entry(b, -2)], undefined, true));
  const cuts = fronts.map((a, i) => {
    const { middle, intersection } = sections(a, { rec: neighbour, lod: [null, far] })['11'];
    return { middle: middle[0], intersection, strip: stripGap(walls[i], a.lod[1], far) };
  });
  // Zvlášť zkontrolovat indexaci proti vlastnímu prstenci každé varianty.
  const own = surface(b, far.mesh).stats;
  assert.ok(own.gap < 1e-8 && own.outside < 1e-8 && own.overlap < 1e-8);
  const newOutside = coverage(far.roof, reference).outside;
  return { added, ...far.stats, newOutside, cuts };
});
const restores = search.filter(r => r.cuts.every(c => c.strip < 1e-8));
assert.equal(restores.length, 32);
close(search[0].cuts[0].strip, 3.528167);
close(search[0].cuts[1].strip, 1.925867);
close(search[1].newOutside, 0.453974);
const local = restores.filter(r => r.newOutside < 1e-8);
assert.equal(local.length, 16);
assert.ok(local.every(r => r.added.includes(2)));
assert.deepEqual(local.filter(r => r.added.length <= 2).map(r => r.added), [[1, 2]]);
assert.deepEqual(search.filter(r => r.gap < 1e-8 && r.outside < 1e-8).map(r => r.added), [[1, 2, 4, 8, 9, 11]]);
assert.ok(search.every(r => r.cuts.every(c => c.strip > 1e-8 || c.intersection > 1e-8)));
assert.ok(restores.every(r => r.added.includes(1)));
assert.deepEqual(restores.filter(r => r.added.length === 1).map(r => r.added), [[1]]);
for (const r of restores) for (const [i, c] of r.cuts.entries()) {
  close(c.intersection, [0.346306, 0.149017][i]);
  close(c.middle, [-0.052302, -0.057358][i]);
}
const missing = build(neighbour, null);
const absent = { forward: sections(fronts[0], missing), reverse: sections(missing, fronts[0]) };
const report = { offsets: walls.map(w => w.offset), search, absent, cases: {} };
assert.deepEqual(modes.filter(m => absent.forward[m]), ['00', '10']);
assert.deepEqual(modes.filter(m => absent.reverse[m]), ['00', '01']);
assert.deepEqual(variants(null, coarse), []);

// Přední a zadní řada včetně tří spojů přes z = −500 a dalšího souseda 109.
// Za hranicí výběru #674 zkoušíme také plné protějšky, ale bez přidání do lod.bin.
const indices = [[...added[0], 84, 92, 109, 4, 5, 6, 7, 8, 88, 89, 94, 95, 96, 101], added[1]];
const selected = indices.flatMap((list, i) => list.map(index => ({ rec: tiles[i].buildings[index], tz: tiles[i].tz })));
const pairs = partyWalls(selected);
const pairIds = wall => wall.pair.map(b => b.id);
assert.equal(pairs.length, 37);
assert.equal(pairs.filter(w => w.exact).length, 29);
const reversed = m => m[1] + m[0];

function compare(a, b, wall) {
  const forward = sections(a, b), reverse = sections(b, a);
  for (const m of modes) {
    const l = forward[m], r = reverse[reversed(m)];
    assert.ok(l && r);
    if (!wall.exact) {
      assert.equal(l.middle.length, 1);
      assert.ok(Number.isFinite(l.middle[0]) && Number.isFinite(r.middle[0]));
      assert.equal(Math.sign(l.middle[0]), Math.sign(r.middle[0]));
    }
    for (const key of ['gap', 'outside', 'intersection']) close(l[key], r[key]);
    if (wall.exact) for (const cut of [l, r]) {
      close(cut.length, wall.length);
      assert.ok(cut.states.length && cut.states.every(s => ['shoda', 'krytý'].includes(s)));
      assert.ok(Number.isFinite(cut.open) && cut.open < 0.001 && cut.intersection < 1e-8);
    }
  }
  return { id: pairIds(wall), exact: wall.exact, forward, reverse };
}

// Při společném sestavení ověříme i posun indexů druhé budovy v dávce.
function combined(list, rows, iprRoof) {
  const placed = list.map(b => {
    const { rec } = rows.get(b.id);
    return { rec, ...levels(rec), iprRoof: b.id === house.id ? iprRoof : undefined };
  });
  const near = buildTileGeometry(placed, isHiddenBuilding);
  const roofs = iprRoof && new Map([[house.id, { rec: house, ...levels(house), iprRoof }]]);
  const neighbours = collectIprLodNeighbours(north, [house]);
  const mesh = buildLodGeometry(list.map(b => entry(b, -2)), undefined, true, roofs, neighbours);
  checkBatch(near, list, rows, 0);
  checkBatch(mesh, list, rows, 1);
}

function checkBatch(mesh, list, rows, level) {
  const position = [], caps = [], rest = [];
  for (const b of list) {
    const part = rows.get(b.id).lod[level].mesh;
    const shifted = Array.from(part.index, i => i + position.length / 3);
    // LOD0 přesouvá vodorovné krytiny před stěny podle výšky.
    let start = 0;
    for (const { y, end } of part.capLevels ?? []) {
      caps.push({ y, indices: shifted.slice(start, end) });
      start = end;
    }
    rest.push(...shifted.slice(start));
    position.push(...part.position);
  }
  assert.deepEqual([...mesh.position], position);
  const prefix = caps.sort((a, b) => b.y - a.y).flatMap(c => c.indices);
  assert.deepEqual([...mesh.index], [...prefix, ...rest]);
}

// IPR jen v paměti, jeden dočasný klíč jako v #674. Měříme nezávisle
// překryv uvnitř jedné střechy a průnik s protějškem.
async function survey(raw) {
  const { file, bytes, sha256 } = SOURCES.buildings;
  const path = join(rawDirectory(raw), file);
  assert.deepEqual(await fileDigest(path), { bytes, sha256 });
  const objects = prepareObjects(readShapeArchive(path, 'BD3_Prah71', krovakBounds(batch.bounds)), terrain.waterLevelAsl);
  const { id, iprId } = excluded.find(b => b.id === house.id);
  const picked = acceptedObjects(matchBuildings(north, objects, [{ id, iprId, slot: 1 }]), objects);
  assert.deepEqual(picked.map(b => b.id), [68895]);
  const files = encodeTiles(picked);
  assert.deepEqual(files.map(f => f.file), [tileFile(-3, -2)]);
  const faces = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, -3, -2).get(1);
  const roof = fitIprRoof(house, faces, levels(house).base);
  assert.ok(roof && !roof.details.length);
  const overlap = faces => coverage(faces.filter(f => f.kind === 1).map(f => f.points)).overlap;
  const row = build(house, house, -2, roof);
  const lod = row.lod.map((s, level) => {
    const { defects } = inspectSurface(s.roof);
    const heights = defects.map(d => Math.max(d.from.open, d.to.open)).sort((a, b) => a - b);
    const expected = level && !fixed ? [0.005417, 0.008743, 0.008743, 0.013107, 0.599998, 0.599998] : [0.599998, 0.599998];
    assert.equal(heights.length, expected.length, 'V kopii s #659 použijte --s-659.');
    assert.ok(defects.every(d => d.state === 'otevřený'));
    heights.forEach((v, i) => close(v, expected[i]));
    close(s.stats.overlap, 0.049913);
    return { ...s.stats, defects, position: sha(s.mesh.position), index: sha(s.mesh.index) };
  });
  const eave = roof.eave - levels(house).top;
  report.ipr = { iprId, sha256: sha(files[0].bytes), before: overlap(picked[0].faces), decoded: overlap(faces), eave, lod };
  close(report.ipr.before, 0.000839);
  close(report.ipr.decoded, 0.049856);
  close(eave, 5.399405);
  return { roof, row };
}

const raw = process.argv.find(s => s.startsWith('--raw='));
const fixed = process.argv.includes('--s-659');
if (fixed) assert.ok(raw, 'Pro kontrolu #659 zadejte --raw=…');
const surveyResult = raw && await survey(raw.slice(6));
const cases = { A: options[0], B: options[1], C: options[3], full: options.at(-1) };
assert.deepEqual(cases.B.added, [1]);
assert.deepEqual(cases.C.added, [1, 2]);
for (const [name, candidate] of Object.entries(cases)) {
  const { decoded, cost } = convert(candidate.p);
  const blocks = tile(decoded, -2).buildings;
  const block = blocks.find(b => b.id === neighbour.id);
  assert.deepEqual(levels(block), levels(neighbour));
  for (const min of LOD_MIN_AREA.slice(2)) assert.deepEqual(simplifyLodList([{ b: block }], min), []);
  const rows = new Map(), extra = [];
  for (const { rec, tz } of selected) {
    const b = tile(decoded, tz).buildings.find(b => b.id === rec.id);
    if (!b) extra.push(rec.id);
    rows.set(rec.id, build(rec, b ?? rec, tz));
  }
  assert.deepEqual(extra, [4, 5, 6, 7, 8, 88, 89, 94, 96].map(i => north[i].id));
  const actual = pairs.filter(w => pairIds(w).every(k => !extra.includes(k)));
  assert.equal(actual.length, 21);
  assert.equal(actual.filter(w => w.exact).length, 14);
  const trial = surveyResult && new Map(rows).set(house.id, surveyResult.row);
  const duo = [blocks.find(b => b.id === house.id), block];
  combined([duo[0]], rows);
  if (trial) combined([duo[0]], trial, surveyResult.roof);
  for (const reverse of [false, true]) {
    const ordered = list => reverse ? [...list].reverse() : list;
    combined(ordered(duo), rows);
    if (trial) combined(ordered(duo), trial, surveyResult.roof);
    const neighbours = collectIprLodNeighbours(ordered(north), [house]);
    assert.equal(neighbours.size, 0);
    assert.equal(restoreIprLodSeams(ordered(blocks), neighbours, new Map([[house.id, house]])).size, 0);
    // Také při násilném předání přesného obrysu chybí protilehlá tětiva.
    const forced = new Map([[neighbour.id, neighbour.p]]);
    assert.equal(restoreIprLodSeams(ordered(blocks), forced, new Map([[house.id, house]])).size, 0);
  }
  const contacts = pairs.map(w => compare(...pairIds(w).map(k => rows.get(k)), w));
  // Ani napříč obrysem mimo blízké rovnoběžné hrany nesmí vzniknout nový průnik.
  const adjacent = contacts.filter(c => c.id.includes(neighbour.id)).flatMap(c => c.id);
  for (const [id, row] of rows) if (!adjacent.includes(id)) {
    const cuts = sections(rows.get(neighbour.id), row);
    for (const m of modes) assert.ok(cuts[m].intersection < 1e-8, 'Průnik s ' + id);
  }
  const pair = (a, b) => contacts.find(c => c.id[0] === a && c.id[1] === b)?.forward
    ?? contacts.find(c => c.id[0] === b && c.id[1] === a).reverse;
  for (const m of modes) {
    const simplified = name === 'A' && m[1] === '1';
    const end = pair(house.id, neighbour.id)[m];
    close(end.middle[0], simplified ? 0.532799 : -0.052302);
    close(end.intersection, simplified ? 0 : 0.346306);
    close(pair(neighbour.id, house.id)[reversed(m)].middle[0], simplified ? 0.532913 : -0.052302);
    close(pair(neighbour.id, east.id)[reversed(m)].middle[0], simplified ? 0.741495 : -0.057356);
    close(pair(east.id, neighbour.id)[m].middle[0], simplified ? 0.741815 : -0.057358);
    close(pair(house.id, 1568419078)[m].intersection, 0.151325);
    close(pair(house.id, east.id)[m].middle[0], 0.008899);
    close(pair(1568419078, east.id)[m].middle[0], 0.008899);
    close(pair(neighbour.id, 476956161)[m].middle[0], -0.011907);
    close(pair(neighbour.id, 476956161)[m].intersection, name !== 'full' && m[0] === '1' ? 0.018506 : 0.018481);
    close(pair(26426911, 1568419128)[m].intersection, 0.101349);
    close(pair(26426918, 26426917)[m].middle[0], 0.012559);
  }
  const stats = [...rows.values()].map(({ rec, lod }) => ({ id: rec.id, lod: lod.map(s => s.stats) }));
  for (const { id, lod } of stats) for (const [level, s] of lod.entries()) {
    assert.ok(s.overlap < 1e-8);
    if (!level || ![neighbour.id, 476956161].includes(id)) assert.ok(s.gap < 1e-8 && s.outside < 1e-8);
  }
  const analysis = search[options.indexOf(candidate)];
  for (const key of ['gap', 'outside', 'vertices', 'triangles', 'bytes']) {
    close(rows.get(neighbour.id).lod[1].stats[key], analysis[key]);
  }
  const ipr = trial && pairs.filter(w => pairIds(w).includes(house.id)).map(w => compare(...pairIds(w).map(k => trial.get(k)), w));
  if (ipr) for (const m of modes) {
    const cut = ipr.find(c => c.id.includes(neighbour.id)).forward[m];
    const simplified = name === 'A' && m[1] === '1';
    close(cut.middle[0], simplified ? 0.532791 : -0.052311);
    close(cut.intersection, simplified ? 0 : 0.346272);
  }
  report.cases[name] = { cost, extra, stats, contacts, ipr };
}
assert.equal(report.cases.A.cost.sha256, '412c395d00a2c61d99c0fc6a108f59c7dd7cc87fc4fae86a501b0a838a82f9e3');
const baseline = report.cases.A;
const unaffected = c => !c.id.includes(neighbour.id);
for (const [name, data] of Object.entries(report.cases)) {
  assert.deepEqual(data.contacts.filter(unaffected), baseline.contacts.filter(unaffected));
  assert.equal(data.cost.bytes - baseline.cost.bytes, 4 * cases[name].added.length);
}
console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(8) : v, 2));
