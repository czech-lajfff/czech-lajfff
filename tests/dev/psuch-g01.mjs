// A/B G01 přes společnou kontrolu dávky; --tile=-6,-10| -7,-10 | -6,-11 | -8,-10.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-6,-10', {
    // Pěší stezka 1153491073 překračuje x = −3 000 do −7/−10.
    boundary: [-3000, -4735.96], route: [[[-3003, -4727], [-2998, -4743]]],
    entrances: [{ osm: 2066527214, type: 'shop' }],
  }],
  ['-7,-10', {
    // Pěší stezka 1062017711 překračuje x = −3 500 do −8/−10.
    boundary: [-3500, -4757.4], route: [[[-3502, -4757], [-3497, -4758]]],
    entrances: [{ osm: 1871859086, type: 'restaurant' }],
  }],
  ['-6,-11', {
    // Ulice Lysolajská 13656132 překračuje z = −5 000 do −6/−10.
    boundary: [-2753.89, -5000], route: [[[-2755, -5004], [-2753, -4996]]],
    entrances: [{ osm: 12628277865, type: 'shop' }],
  }],
  ['-8,-10', {
    // OSM cesta 12374416 překračuje x = −3 500 do −7/−10.
    boundary: [-3500, -4826.33], route: [[[-3503, -4825], [-3497, -4827]]],
    entrances: [
      { osm: 11744891998, type: 'fast_food' },
      { osm: 13592391604, type: 'cafe' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-6,-10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice: ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const [tx, tz] = tile, centerX = tx * 500 + 250, centerZ = tz * 500 + 250;
const [bx, bz] = test.boundary;
const views = [
  ['den', [centerX, null, centerZ], [centerX + 30, 20, centerZ]],
  ['strechy', [centerX, 85, centerZ], [centerX + 30, 18, centerZ]],
  ['dalky', [centerX - 240, 180, centerZ - 220], [centerX + 10, 20, centerZ]],
  ['letadlo', [centerX, 320, centerZ], [centerX, 0, centerZ]],
  ['hranice', [bx - Math.sign(bx - centerX) * 5, null, bz - Math.sign(bz - centerZ) * 5],
    [bx + Math.sign(centerX - bx) * 18, 18, bz + Math.sign(centerZ - bz) * 18]],
];
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/psuch-g01';
await checkIprBuildingBatch({ label: `psuch-g01-${tileArg.replace(',', '_')}`, tile, previous: [], views,
  routes: test.route, entrances: test.entrances });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const filename = `${mode}${noMulti ? '-fallback' : ''}.json`;
  const batch = JSON.parse(readFileSync(`${out}/${filename}`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = { lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1 };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
