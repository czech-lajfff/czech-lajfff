// A/B U02 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=3,-5 | 3,-3 | 0,-5 | -3,-5.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['3,-5', {
    views: [
      ['den', [1750, null, -2250], [1780, 20, -2250]],
      ['strechy', [1750, 85, -2250], [1780, 18, -2250]],
      ['dalky', [1300, 180, -2150], [1760, 20, -2150]],
      ['letadlo', [1750, 320, -2150], [1750, 0, -2150]],
      ['hranice', [1618, null, -1996], [1621, 18, -2005]],
    ],
    // Footway 1211622581 přechází přes z = −2 000 m na jižním okraji.
    routes: [[[1618.7, -1999.5], [1619.9, -2002]]],
    entrances: [{ osm: 1921821455, type: 'restaurant' }],
  }],
  ['3,-3', {
    views: [
      ['den', [1750, null, -1250], [1780, 20, -1250]],
      ['strechy', [1750, 85, -1250], [1780, 18, -1250]],
      ['dalky', [1300, 180, -1150], [1760, 20, -1150]],
      ['letadlo', [1750, 320, -1150], [1750, 0, -1150]],
      ['hranice', [1760, null, -994], [1760, 18, -1008]],
    ],
    // Footway Štvanická lávka (way 1020334254) přechází přes z = −1 000 m.
    routes: [[[1760.2, -999.5], [1759.2, -1008.5]]],
  }],
  ['0,-5', {
    views: [
      ['den', [250, null, -2250], [280, 20, -2250]],
      ['strechy', [250, 85, -2250], [280, 18, -2250]],
      ['dalky', [-200, 180, -2150], [260, 20, -2150]],
      ['letadlo', [250, 320, -2150], [250, 0, -2150]],
      ['hranice', [490, null, -2010], [504, 18, -1988]],
    ],
    // Pěší cesta Královská obora (way 377460846) míří přes východní okraj x = 500 m.
    routes: [[[497, -2010], [503, -1988]]],
  }],
  ['-3,-5', {
    views: [
      ['den', [-1250, null, -2250], [-1220, 20, -2250]],
      ['strechy', [-1250, 85, -2250], [-1220, 18, -2250]],
      ['dalky', [-1700, 180, -2150], [-1240, 20, -2150]],
      ['letadlo', [-1250, 320, -2150], [-1250, 0, -2150]],
      ['hranice', [-1341, null, -1994], [-1341, 18, -2007]],
    ],
    // Residential way 4648385 pokračuje přes jižní okraj z = −2 000 m.
    routes: [[[-1341.2, -1999.4], [-1341.4, -2003.9]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '3,-5';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u02';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p7-u02-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const name = noMulti ? 'davka-fallback' : 'davka';
  const batch = JSON.parse(readFileSync(`${out}/${name}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
