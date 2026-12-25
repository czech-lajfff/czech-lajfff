// A/B H02 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-1,-8 | 0,-8 | -2,-8 | -3,-8.
// Režimy: --mode=main|davka|chybi|chybny-hash; --no-multidraw ověří náhradní kreslení.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-1,-8', {
    views: [
      ['den', [-250, null, -3750], [-220, 20, -3750]],
      ['strechy', [-250, 85, -3750], [-220, 18, -3750]],
      ['dalky', [-540, 180, -3610], [-250, 20, -3750]],
      ['letadlo', [-250, 320, -3750], [-250, 0, -3750]],
      ['hranice', [-508, null, -3750], [-475, 18, -3750]],
    ],
    // Footway 180289036 překračuje x = 0 mezi −1/−8 a 0/−8.
    routes: [[[-4.6, -3856.8], [10.9, -3864.6]]],
    entrances: [
      { osm: 13970692759, type: 'fast_food' }, { osm: 13970692760, type: 'fast_food' },
      { osm: 13970692761, type: 'restaurant' },
    ],
  }],
  ['0,-8', {
    views: [
      ['den', [250, null, -3750], [280, 20, -3750]],
      ['strechy', [250, 85, -3750], [280, 18, -3750]],
      ['dalky', [-40, 180, -3610], [250, 20, -3750]],
      ['letadlo', [250, 320, -3750], [250, 0, -3750]],
      ['hranice', [8, null, -3750], [25, 18, -3750]],
    ],
    routes: [[[-4.6, -3856.8], [10.9, -3864.6]]],
  }],
  ['-2,-8', {
    views: [
      ['den', [-750, null, -3750], [-720, 20, -3750]],
      ['strechy', [-750, 85, -3750], [-720, 18, -3750]],
      ['dalky', [-1040, 180, -3610], [-750, 20, -3750]],
      ['letadlo', [-750, 320, -3750], [-750, 0, -3750]],
      ['hranice', [-1008, null, -3750], [-975, 18, -3750]],
    ],
    // Footway 32397852 překračuje x = −500 mezi −2/−8 a −1/−8.
    routes: [[[-502.7, -3536.7], [-499.3, -3532.4]]],
    entrances: [
      { osm: 3186083469, type: 'restaurant' }, { osm: 13970692758, type: 'restaurant' },
      { osm: 543540281, type: 'shop' }, { osm: 3205832907, type: 'shop' },
    ],
  }],
  ['-3,-8', {
    views: [
      ['den', [-1250, null, -3750], [-1220, 20, -3750]],
      ['strechy', [-1250, 85, -3750], [-1220, 18, -3750]],
      ['dalky', [-1540, 180, -3610], [-1250, 20, -3750]],
      ['letadlo', [-1250, 320, -3750], [-1250, 0, -3750]],
      ['hranice', [-1508, null, -3750], [-1475, 18, -3750]],
    ],
    entrances: [
      { osm: 10089953818, type: 'shop' }, { osm: 10598671696, type: 'shop' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-1,-8';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/ptroja-h02-${tileArg.replace(',', '_')}`;
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `ptroja-h02-${tileArg.replace(',', '_')}`, tile, previous: [], out, ...test, routes: test.routes ?? [] });

if (process.argv.includes('--mode=davka') && !noMulti && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/davka.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
    max: Math.max(batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
      batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris),
  }]));
  for (const [view, row] of Object.entries(delta)) {
    assert.equal(row.calls, 0, `${view}: přírůstek draw callů dlaždice musí být 0.`);
    assert.ok(row.max <= 2_000, `${view}: max(ΔLOD0, ΔLOD1) = ${row.max} > 2 000 tris.`);
  }
  console.log('A/B ΔLOD0 / ΔLOD1 / draw cally po pohledech:', JSON.stringify(delta));
  const lod0 = batch.geometry.lod0 - baseline.geometry.lod0;
  const lod1 = batch.geometry.lod1 - baseline.geometry.lod1;
  assert.ok(lod0 <= 2_000 && lod1 <= 2_000,
    `Celá geometrie dlaždice: ΔLOD0 ${lod0}, ΔLOD1 ${lod1} > 2 000 tris.`);
  console.log(`A/B Δ celé geometrie dlaždice: LOD0 ${lod0}, LOD1 ${lod1}, max ${Math.max(lod0, lod1)}.`);
  if (batch.crossfade && baseline.crossfade) {
    console.log(`Pás prolnutí (informativně): ΔLOD0 ${batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris}, ` +
      `ΔLOD1 ${batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris}.`);
  }
}
