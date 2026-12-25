// node tests/offline/ipr-building-sheets.mjs [--raw=/…/data-raw]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, encodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { checkSheetMembers, matchBuildingWindow, prepareSheetObjects, readBuildingSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import { batch, candidates, source } from '../../tools/ipr-3d/candidates/p1-vychod-sever.mjs';
import { asPolygon } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, BUILDING_BOUNDS } from '../../tools/ipr-3d/pilot.mjs';
import { ATTRIBUTION, LICENSE, SOURCES, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const east = { ...batch, sheets: ['56-1'] };
const seam = { tile: [0, -1], bounds: [-100, -600, 600, 100], sheets: ['57-1', '56-1'] };

async function invalidInputs(dir) {
  const read = sheets => readBuildingSheets(dir, { ...seam, sheets }, 185);
  await assert.rejects(read([]), /Prázdný/);
  await assert.rejects(read(['57-1', '57-1']), /duplicitní/);
  await assert.rejects(read(['58-3']), /Neznámý list/);
  await assert.rejects(read(['56-1']), /chybí list IPR 57-1/);
  await assert.rejects(read(['57-1']), /chybí list IPR 56-1/);
  // Jádro leží na východě. Teprve lem zasahuje za okraj SHP souseda.
  const window = bounds => readBuildingSheets(dir, { bounds, sheets: ['56-1'] }, 185);
  await assert.rejects(window([350, -100, 390, -50]), { code: 'ENOENT' });
  await assert.rejects(window([250, -200, 490, 50]), /chybí list IPR 57-1/);
  await assert.rejects(readBuildingSheets(dir, batch, 185), /chybí list IPR 56-1/);
  await assert.rejects(readBuildingSheets(dir, east, 185), { code: 'ENOENT' });
  const path = join(dir, source.file);
  writeFileSync(path, 'není ZIP');
  await assert.rejects(readBuildingSheets(dir, east, 185), /délka/);
  truncateSync(path, source.bytes);
  await assert.rejects(readBuildingSheets(dir, east, 185), /SHA-256/);

  const members = ['dbf', 'shp', 'prj', 'cpg'].map(ext => 'BD3_Prah61.' + ext);
  checkSheetMembers('56-1', [...members, 'BD3_Prah61.shp.xml']);
  for (const name of members.slice(0, 2)) {
    const rest = members.filter(m => m !== name);
    for (const wrong of [[], [name.replace('61', '71')], [name, name]]) {
      assert.throws(() => checkSheetMembers('56-1', rest.concat(wrong)), err => err.message.includes(name));
    }
  }

  const ring = [[-742500, -1043000, 220], [-742490, -1043000, 220], [-742490, -1043010, 220]];
  const face = { sheet: 'Prah61', id: 8, type: 'Strecha', date: '01/2020', record: 1, rings: [ring] };
  const group = { sheet: '56-1', records: [face, { ...face, record: 2, type: 'Detail' }] };
  const [object] = prepareSheetObjects([group], 185);
  assert.deepEqual(object.faces.map(f => f.kind), [1, 2]);
  assert.throws(() => prepareSheetObjects([{ ...group, sheet: '57-1' }], 185), /ML v DBF/);
  for (const rings of [[ring], [ring.map(([x, y, z]) => [x, y, z + 1])]]) {
    const other = { sheet: '57-1', records: group.records.map(f => ({ ...f, sheet: 'Prah71', rings })) };
    assert.throws(() => prepareSheetObjects([group, other], 185), /ID_BUD 8.*56-1.*57-1/);
  }
}

function competition(dir) {
  const write = (tz, buildings) => {
    const tile = encodeTile({ tx: 0, tz, buildings, roads: [], areas: [], rails: [], pois: [], trees: [] });
    writeFileSync(join(dir, tileFile(0, tz)), new Uint8Array(tile));
  };
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ list: [[0, -1], [0, 0]] }));
  const house = { id: 10, h: 12, p: [250, -6, 260, -6, 260, 4, 250, 4] };
  write(-1, [house]);
  const roof = { id: 4, sheet: '56-1', footprint: asPolygon([[250, -6], [260, -6], [260, 4], [250, 4]]) };
  const match = (...others) => matchBuildingWindow(dir, seam, [roof, ...others], [{ id: 10, iprId: 4, slot: 1 }]).rows[0];
  assert.throws(() => match(), { code: 'ENOENT' });
  write(0, []);
  assert.equal(match().status, 'accepted');
  assert.equal(match({ ...roof, id: 5, sheet: '57-1' }).status, 'ambiguous');
  // První část v sousední dlaždici si nárokuje stejnou střechu. Mapa
  // podle OSM ID by ji přepsala druhou, prostorově vzdálenou částí.
  write(0, [{ ...house, id: 11, p: [250, -3, 260, -3, 260, 7, 250, 7] },
    { ...house, id: 11, p: [100, 0, 110, 0, 110, 10, 100, 10] }]);
  assert.equal(match().status, 'ambiguous');
  assert.deepEqual(match().osmIds, [10]);
  write(-1, [house, house]);
  assert.throws(() => match(), /Nejednoznačný obrys/);
}

async function archives(dir, temp) {
  const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
  const world = join(data, 'world');
  const { waterLevelAsl } = decodeTerrain(readFileSync(join(data, 'terrain.bin')));
  const read = batch => readBuildingSheets(dir, batch, waterLevelAsl);
  // Ve zkušebním adresáři je poškozený 56-1. Výchozí převod ho nesmí otevřít.
  symlinkSync(join(dir, SOURCES.buildings.file), join(temp, SOURCES.buildings.file));
  const pilot = await readBuildingSheets(temp, { bounds: BUILDING_BOUNDS }, waterLevelAsl);
  assert.equal(pilot.sources.length, 1);
  assert.ok(pilot.objects.length && pilot.objects.every(o => o.sheet === '57-1'));

  const { objects, sources } = await read(east);
  assert.deepEqual(sources, [{ sheet: '56-1', stem: batch.stem, ...source, license: LICENSE, attribution: ATTRIBUTION }]);
  assert.equal(objects.length, 591);
  // Pouze lokální klíče pro kodek, nikoli rezervace slotů.
  const selected = candidates.map((row, i) => ({ ...row, slot: i + 1 }));
  const { rows, outlineCount } = matchBuildingWindow(world, east, objects, selected);
  assert.equal(outlineCount, 520);
  const accepted = acceptedObjects(rows, objects);
  assert.deepEqual(accepted.map(o => [o.sheet, o.id, o.dates]),
    [['56-1', 77319, ['200908']], ['56-1', 76806, ['200908']]]);
  assert.deepEqual(rows.map(r => [r.osmIds[0], r.candidates[0].iou.toFixed(4)]),
    [[179172304, '0.9130'], [2390722, '0.9076']]);
  const files = encodeTiles(accepted);
  assert.deepEqual(files.map(f => f.file), [tileFile(...batch.tile)]);
  const faces = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
  const links = rows.map(r => ({ slot: r.slot, id: r.osmIds[0] }));
  assert.ok(bindIprBuildingTile(faces, new Map(selected.map(r => [r.slot, r.id])), links));

  const both = await read(seam);
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  assert.equal(hash(both), hash(await read({ ...seam, sheets: [...seam.sheets].reverse() })));
  assert.deepEqual(both.sources.map(s => s.sheet), ['56-1', '57-1']);
  assert.equal(both.objects.length, 716);
  const owner = new Map(both.objects.map(o => [o.id, o.sheet]));
  assert.equal(owner.size, both.objects.length);
  const check = matchBuildingWindow(world, seam, both.objects, [{ id: 2319985 }]);
  assert.equal(check.outlineCount, 740);
  assert.deepEqual(check.rows[0].candidates.map(c => [c.id, owner.get(c.id)]),
    [[76189, '56-1'], [76306, '57-1'], [76627, '57-1']]);

  // N11, 1/5: čtyři připnuté listy společně pokryjí dlaždici i 100m lemu.
  const p2 = await readBuildingSheets(dir, {
    tile: [1, 5], bounds: [400, 2400, 1100, 3100], sheets: ['56-2', '56-3', '57-2', '57-3'],
  }, waterLevelAsl);
  assert.deepEqual(p2.sources.map(s => s.sheet), ['56-2', '56-3', '57-2', '57-3']);
  assert.ok(p2.objects.length > 0 && p2.objects.every(o => p2.sources.some(s => s.sheet === o.sheet)));
  assert.equal(new Set(p2.objects.map(o => o.id)).size, p2.objects.length);
  console.log('Ověřeny oba archivy, Truhlářská a šev listů včetně lemu.');
}

const tmp = mkdtempSync(join(tmpdir(), 'pl-ipr-listy-'));
try {
  await invalidInputs(tmp);
  competition(tmp);
  console.log('Prošly kontroly vstupů, identit a konkurence.');
  const arg = process.argv[2];
  if (arg) await archives(rawDirectory(arg.match(/^--raw=(.+)$/)?.[1]), tmp);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
