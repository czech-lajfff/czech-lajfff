// node tests/offline/ipr-building-west.mjs [--raw=/…/data-raw --district=/…/praha1.geojson]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import polygon from 'polygon-clipping';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { checkSheetMembers, matchBuildingWindow, prepareSheetObjects, readBuildingSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import { batch as strahov } from '../../tools/ipr-3d/candidates/p1-strahov.mjs';
import { batches } from '../../tools/ipr-3d/candidates/p1-zapadni-okraj.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects } from '../../tools/ipr-3d/pilot.mjs';
import { ATTRIBUTION, LICENSE, SOURCES, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const world = join(data, 'world');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const both = ['57-1', '58-1'];
const seam = [-2600, -600, -1900, 100];
const west = batches['-6/0'].bounds;

async function invalidInputs(dir) {
  const read = (bounds, sheets) => readBuildingSheets(dir, { bounds, sheets }, 185);
  await assert.rejects(read(seam), /chybí list IPR 58-1/);
  await assert.rejects(read(seam, ['58-1']), /chybí list IPR 57-1/);
  await assert.rejects(read(seam, [...both, '58-1']), /duplicitní/);
  await assert.rejects(read(seam, [...both, '58-2']), /Neznámý list/);
  await assert.rejects(read(seam, [...both, '56-1']), /56-1 je mimo okno/);
  await assert.rejects(read(west, both), /57-1 je mimo okno/);
  await assert.rejects(read([-2600, , -1900, 100], both), /Neplatné okno/);
  // Až lem 70 m zasáhne do obálky 58-1, a to ještě východně od čáry kladu.
  await assert.rejects(read([-2120, -140, -2080, -120]), { code: 'ENOENT' });
  await assert.rejects(read([-2190, -210, -2010, -50]), /chybí list IPR 58-1/);
  await assert.rejects(read(strahov.bounds), /chybí list IPR 58-1/);
  await assert.rejects(read(batches['-5/1'].bounds), /chybí list IPR 58-1/);

  const path = join(dir, 'BD3_Prah_8-1_shp.zip');
  await assert.rejects(read(west, ['58-1']), { code: 'ENOENT', path });
  writeFileSync(path, 'neplatný archiv');
  await assert.rejects(read(west, ['58-1']), /délka/);
  truncateSync(path, 73975268);
  await assert.rejects(read(west, ['58-1']), /SHA-256/);

  const members = ['dbf', 'shp', 'prj', 'cpg'].map(ext => 'BD3_Prah81.' + ext);
  for (const name of members) {
    const rest = members.filter(m => m !== name);
    for (const wrong of [[], [name.replace('81', '71')], [name, name]]) {
      assert.throws(() => checkSheetMembers('58-1', rest.concat(wrong)), err => err.message.includes(name));
    }
  }
  const face = { sheet: 'Prah81', id: 8, type: 'Strecha', record: 1 };
  const group = { sheet: '58-1', records: [face] };
  assert.throws(() => prepareSheetObjects([{ ...group, sheet: '57-1' }], 185), /ML v DBF/);
  const other = { sheet: '57-1', records: [{ ...face, sheet: 'Prah71' }] };
  assert.throws(() => prepareSheetObjects([group, other], 185), /ID_BUD 8.*58-1.*57-1/);
}

// Nezávisle na výběru IPR a seznamu kandidátů. Střed obálky podle inventury MČ;
// u těchto čtyř souborů navíc ověřit celý půdorys včetně děr.
function districtIds(tile, district) {
  const { buildings } = decodeTile(readFileSync(join(world, tileFile(...tile))));
  return buildings.filter(({ id, p, holes }) => {
    const center = [0, 1].map(axis => {
      const values = p.filter((_, i) => i % 2 === axis);
      return (Math.min(...values) + Math.max(...values)) / 2;
    });
    const inside = inRing(center, district[0]) && !district.slice(1).some(r => inRing(center, r));
    const footprint = [p, ...(holes ?? [])].map(ring => {
      const points = Array.from({ length: ring.length / 2 }, (_, i) => [ring[2 * i], ring[2 * i + 1]]);
      return asPolygon(points)[0][0];
    });
    const area = multiArea(polygon.intersection(district, footprint));
    assert.ok(Math.abs(area - (inside ? multiArea([footprint]) : 0)) < 0.001, 'Přesah MČ: ' + id);
    return inside;
  }).map(b => b.id);
}

// Pouze lokální sloty pro srovnání s nezávislými převody, nikdy zápis do registru.
function compareTile(tile, objects, rows, slots, expected) {
  const chosen = slots.map(([id, slot]) => {
    const row = rows.find(r => r.osmIds[0] === id);
    assert.equal(row?.status, 'accepted', 'Chybí geometrická shoda pro ' + id);
    return { ...row, slot };
  });
  const files = encodeTiles(acceptedObjects(chosen, objects));
  assert.deepEqual(files.map(f => f.file), [tileFile(...tile)]);
  const { bytes } = files[0];
  assert.equal(sha(bytes), expected);
  const faces = decodeIprTile(Uint8Array.from(bytes).buffer, ...tile);
  const links = chosen.map(({ slot, osmIds }) => ({ slot, id: osmIds[0] }));
  assert.equal(bindIprBuildingTile(faces, new Map(links.map(l => [l.slot, l.id])), links)?.size, slots.length);
  return bytes;
}

function checkTile(tile, district, bounds, objects, owner, outlines) {
  const key = tile.join('/');
  const ids = districtIds(tile, district);
  const match = list => matchBuildingWindow(world, { tile, bounds }, objects, list.map(id => ({ id })));
  // Obě části zůstanou v konkurenci, ani jedna nesmí být vybrána jen podle ID.
  let selection = ids;
  if (key === '-5/0') {
    assert.equal(ids.length, 79);
    assert.equal(ids.filter(id => id === 34686216).length, 2);
    assert.throws(() => match([34686216]), /Nejednoznačný obrys/);
    selection = ids.filter(id => id !== 34686216);
  }
  const { rows, outlineCount } = match(selection);
  assert.equal(outlineCount, outlines);
  assert.deepEqual(rows.map(r => r.osmIds[0]), selection);
  const accepted = acceptedObjects(rows, objects);
  const matches = both.map(sheet => accepted.filter(o => o.sheet === sheet).length);
  const scores = id => rows.find(r => r.osmIds[0] === id).candidates;
  // Otisky pořadí a skóre ze samostatných kontrol p1-hradcany a p1-zapadni-okraj.
  const digest = sha(JSON.stringify(rows.map(r => [r.osmIds[0], r.status,
    r.candidates.map(c => [c.id, Math.round(c.iou * 1e6), Math.round(c.offset * 1e6)])])));
  let bytes;
  if (key === '-5/-1') {
    assert.equal(ids.length, 148);
    assert.deepEqual(matches, [60, 23]);
    assert.equal(digest, 'a337b7a6c3753f032bf1641d1623aea33c65176c8ca6665387e3ad010f8f54f0');
    assert.deepEqual(scores(34686706).map(c => [c.id, owner.get(c.id)]), [[75358, '57-1'], [75375, '58-1']]);
    assert.deepEqual(scores(183138871).map(c => c.id), [68025, 68152, 68155]);
    assert.equal(owner.get(68155), '58-1');
    assert.deepEqual(accepted.find(o => o.id === 73977).dates, ['200908']);
    assert.equal(scores(42749107)[0].id, 73977);
    assert.equal(owner.get(73977), '58-1');
    bytes = compareTile(tile, objects, rows, [[42749107, 1]],
      '910b20463406fd933234519c0fce34f9de96d1c1389dd50c8c0236abff6fa258');
  } else if (key === '-5/0') {
    assert.deepEqual(matches, [5, 36]);
    // Slot diagnostiky #642, nikoli rezervace. Těsnost LOD1 zde netestujeme.
    const [roof] = scores(34686714);
    assert.equal(scores(34686714).length, 1);
    assert.deepEqual([roof.id, owner.get(roof.id), roof.iou.toFixed(3), roof.offset.toFixed(3)],
      [78123, '57-1', '0.809', '0.448']);
    bytes = compareTile(tile, objects, rows, [[34686714, 102]],
      'b870d2fbc03b7e27a72e447edaf4182824bb0449081e8031b3d7df939b7052a6');
  } else if (key === '-6/0') {
    assert.equal(ids.length, 4);
    assert.deepEqual(matches, [0, 0]);
    assert.equal(digest, '8547071a526485ad8a1f548aa50bc6344759e5545b0b991a6a3c38b69870eb30');
    assert.deepEqual(scores(166152867).map(c => c.id), [77091, 335198, 335196]);
    assert.deepEqual(scores(421744466), []);
  } else {
    assert.equal(key, '-5/1');
    assert.equal(ids.length, 6);
    assert.deepEqual(matches, [2, 0]);
    assert.equal(digest, '194509338a75fabf4c93cfcbb97baefac709bb4c3d8bfdb576423a3a4346f551');
    assert.deepEqual(accepted.map(o => o.id), [83821, 83687]);
    // Na druhém listu je také střecha bez protějšku; neopomenout ji.
    assert.equal(owner.get(83564), '58-1');
    bytes = compareTile(tile, objects, rows, [[24450071, 30], [53921697, 31]],
      '1fb777da8435e601e25b2ca297541eb0b807edc793edcac0c746174d0a958c9d');
  }
  console.log(key, 'v MČ:', ids.length, 'shody 57-1 / 58-1:', matches.join(' / '));
  return { rows, bytes };
}

async function convert(dir, district, datum, sheets) {
  const result = [];
  for (const [bounds, counts, outlines, tiles] of [
    [seam, [196, 173], 311, [[-5, -1]]],
    [strahov.bounds, [91, 131], 188, [strahov.tile]],
    [[-3100, -100, -1900, 1100], [142, 652], 484, [[-6, 0], [-5, 1]]],
  ]) {
    const { sources, objects } = await readBuildingSheets(dir, { bounds, sheets }, datum);
    assert.deepEqual(sources.map(s => s.sheet), both);
    assert.deepEqual(both.map(sheet => objects.filter(o => o.sheet === sheet).length), counts);
    const owner = new Map(objects.map(o => [o.id, o.sheet]));
    assert.equal(owner.size, objects.length);
    result.push(sources, sha(JSON.stringify(objects)));
    for (const tile of tiles) {
      result.push(checkTile(tile, district, bounds, objects, owner, outlines));
    }
  }
  return result;
}

async function archives(dir, boundary, tmp) {
  const bytes = readFileSync(boundary);
  assert.equal(sha(bytes), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const { geometry } = JSON.parse(bytes).features.find(f => f.properties.kod_mc === 500054);
  assert.equal(geometry.type, 'Polygon');
  const district = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
  const { waterLevelAsl } = decodeTerrain(readFileSync(join(data, 'terrain.bin')));
  // Ověřený 57-1 je přítomen. Ani chybějící, pozměněný nebo podvržený
  // druhý ZIP nesmí způsobit tichý návrat k prvnímu listu.
  const path = join(tmp, 'BD3_Prah_8-1_shp.zip');
  const original = join(dir, SOURCES.buildings.file);
  const read = () => readBuildingSheets(tmp, { bounds: seam, sheets: both }, waterLevelAsl);
  symlinkSync(original, join(tmp, SOURCES.buildings.file));
  await assert.rejects(read(), /SHA-256.*8-1/);
  rmSync(path);
  await assert.rejects(read(), { code: 'ENOENT', path });
  symlinkSync(original, path);
  await assert.rejects(read(), /délka.*8-1/);

  const { sources, objects } = await readBuildingSheets(dir, { bounds: west, sheets: ['58-1'] }, waterLevelAsl);
  assert.deepEqual(sources.map(s => [s.sheet, s.stem, s.revision, s.date, s.license, s.attribution]),
    [['58-1', 'BD3_Prah81', '2020-07-17', '2023-11-20', LICENSE, ATTRIBUTION]]);
  assert.ok(objects.some(o => o.id === 77091) && objects.every(o => o.sheet === '58-1'));
  const first = await convert(dir, district, waterLevelAsl, both);
  const second = await convert(dir, district, waterLevelAsl, [...both].reverse());
  assert.deepEqual(second, first);
  console.log('Obě pořadí: shodné zdroje, geometrie, skóre a bajty IPR3.');
}

const tmp = mkdtempSync(join(tmpdir(), 'pl-ipr-zapad-'));
try {
  await invalidInputs(tmp);
  console.log('Kontroly západních vstupů a lemu prošly.');
  if (process.argv.length > 2) {
    const option = name => process.argv.find(arg => arg.startsWith('--' + name + '='))?.slice(name.length + 3);
    await archives(rawDirectory(option('raw')), option('district'), tmp);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
