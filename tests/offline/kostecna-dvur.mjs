// Node, bez sítě a zápisu; příprava čtyř CSV a společného ořezu viz docs/IPR-KOSTECNA-DVUR.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { triangulateFace } from '../../tools/ipr-3d/geometry.mjs';
import { checkAnchor, compareEpochs, envelope, heightAt, inBox, pixel, sampleCell, stats }
  from '../../tools/ipr-3d/kostecna-dvur.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';

const { PARIZSKA, KOSTECNA, RAW } = process.env;
assert.ok(PARIZSKA && KOSTECNA && RAW, 'Zadej PARIZSKA, KOSTECNA a RAW dle docs/IPR-KOSTECNA-DVUR.md.');
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(readFileSync('public/data/world/pipeline.json')));
function checked(path, expected) {
  const bytes = readFileSync(path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, path);
  return bytes.toString();
}
const csv = (name, hash) => checked(join(PARIZSKA, name + '.csv'), hash).trim().split('\n')
  .map(line => line.split(',').map(Number));
const laser = csv('body', '4d529813d56b0a46cf8d5a9b7c40a13fd2130918ce8fb83a1615381c7ec71d1a');
const ok = csv('ok/body', '2d101128f793e76fa929cc71863d42204a8a87cb087bb97cb84866bc9a7b4078');
assert.ok(laser.every(p => p[4] === -29425600) && ok.every(p => p[4] === 434532754 && p[5] === 36640));
const dsm = csv('DSM_1m_voda', 'f15f8b7326e176daa76ceeffc3f804f23e4a88b5c59677ebb240351873aff68a');
const raster = csv('ok', '1d1a8c66a70d9058a739f9b7bb95894b10059542fd4d81a5e082d1790ab69cd0');
const surface = en => pixel(dsm, -742916, -1042754, 1, en);
const half = en => pixel(raster, -742916.14526356757, -1042754.1189173013, .5, en);

const { file, bytes, sha256 } = SOURCES.buildings;
const archive = join(rawDirectory(RAW), file);
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
const bounds = [-742880, -1042820, -742830, -1042780];
const records = readShapeArchive(archive, 'BD3_Prah71', bounds);
const roofs = new Map(JSON.parse(checked(join(KOSTECNA, 'roofs.json'),
  '1a76bb8349b721840f4d63a543450c9ba785302a44ff64cf07fa66f87ce0a73c')));
const datum = 185.10; // #721
function back([x, y, z]) {
  const [e, n] = wgsToKrovak(...toLatLon(x, z));
  return [e, y + datum, n];
}
// Lokální vrchol hřebene ze source.peak #707 proti čelu prstence PolygonZ (#38577).
const [east, height, north] = back([-75.25375820170854, 26.6389765, -196.5238126808442]);
checkAnchor([east, north, height], records.find(r => r.record === 38577).rings[0][0]);
const convert = triangles => triangles.map(t => t.map(back));
const localOk = ok.filter(p => inBox(p, bounds));

// Kontrolní středy a kóty desek z profiles[3..8] úkolu 537, ne výšky DSM.
const cases = [
  { id: 37086981, ipr: 77043, points: [
    [-742860.40, -1042800.52, -742860.5, -1042800.5, 208.775, 208.739],
    [-742858.04, -1042809.05, -742858.5, -1042809.5, 210.092, 210.058],
    [-742861.62, -1042807.97, -742861.5, -1042807.5, 211.559, 211.523],
  ], boxes: [[0, -4, 3, -1], [-7, -4, -3, -1], [-10, -8, -6, -5], [-3, -9, -1, -6]] },
  { id: 37086982, ipr: 76952, points: [
    [-742852.10, -1042796.92, -742852.5, -1042796.5, 208.533, 208.516],
    [-742847.56, -1042804.57, -742847.5, -1042804.5, 210.257, 210.227],
    [-742845.91, -1042801.25, -742845.5, -1042801.5, 211.490, 211.457],
  ], boxes: [[7, 0, 11, 3]] },
];

function survey({ id, ipr, points, boxes }) {
  const recordsOfRoof = records.filter(r => r.id === ipr && r.type === 'Strecha');
  assert.ok(recordsOfRoof.length && recordsOfRoof.every(r => r.date === '200908'));
  const source = recordsOfRoof.flatMap(r => triangulateFace(r.rings))
    .map(t => t.map(([e, n, h]) => [e, h, n]));
  const { faces, after } = roofs.get(id);
  const raw = convert(faces.filter(f => f.kind === 1).map(f => f.points));
  const near = convert(after.near), far = convert(after.far);
  function cell(en) {
    const { center, height } = surface(en);
    const okCell = sampleCell(localOk, center);
    const range = envelope(near, center);
    return { center, height, okCell, range, aboveMax: range.full ? height - range.max : null,
      aboveOkMax: height - okCell.max, aboveOkMedian: height - okCell.median };
  }
  const probes = points.map(([e, n, x, y, h0, h1]) => {
    const en = [e, n], d = cell(en), f = half(en);
    const models = [source, raw, near, far].map((mesh, i) => {
      const center = heightAt(mesh, d.center);
      checkAnchor([...d.center, center], [x, y, i ? h1 : h0]);
      const range = envelope(mesh, d.center);
      assert.ok(range.full);
      return { query: heightAt(mesh, en), center, range, atOkCenter: heightAt(mesh, f.center),
        aboveCenter: d.height - center, aboveMax: d.height - range.max };
    });
    const atPeak = heightAt(near, d.okCell.highest);
    const okSiteDelta = d.okCell.max - atPeak;
    const sensitivity = [.25, .5, 1, 2].map(pad => {
      const area = envelope(near, d.center, pad);
      const r = .5 + pad;
      const samples = localOk.filter(p => inBox(p, [x - r, y - r, x + r, y + r]));
      return { pad, area, okMax: Math.max(...samples.map(p => p[2])) };
    });
    const old = laser.filter(p => inBox(p, [x - .5, y - .5, x + .5, y + .5]));
    const neighbours = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => cell([x + dx, y + dy])));
    return { en, dsm: d, okSiteDelta, okPixel: f, laser: old.length ? stats(old.map(p => p[2])) : null,
      models, sensitivity, neighbours };
  });
  const panels = boxes.map(offsets => {
    const box = offsets.map((v, i) => v - (i % 2 ? 1042800 : 742860));
    const epochs = compareEpochs(laser, localOk, near, box);
    const cells = [];
    for (let x = box[0] + .5; x < box[2]; x++) for (let y = box[1] + .5; y < box[3]; y++) {
      const d = cell([x, y]);
      assert.ok(d.range.full);
      cells.push(d);
    }
    const aboveMax = stats(cells.map(d => d.aboveMax));
    const aboveOkMax = stats(cells.map(d => d.aboveOkMax));
    return { offsets, epochs, aboveMax, aboveOkMax, cells };
  });
  return { id, ipr, records: recordsOfRoof.map(r => r.record), probes, panels };
}
console.log(JSON.stringify({ pipeline, datum, houses: cases.map(survey) }, null, 2));
