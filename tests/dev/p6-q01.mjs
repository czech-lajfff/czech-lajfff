// A/B Q01 přes sdílenou kontrolu dávek IPR 3D; `--tile=-3,-3` atd. vybere jednu dlaždici.
// Režimy main, davka, chybi a chybny-hash předává sdílené knihovně.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-3,-3', {
    views: [
      ['den', [-1250, null, -1250], [-1220, 20, -1250]],
      ['strechy', [-1250, 85, -1250], [-1220, 18, -1250]],
      ['dalky', [-1700, 180, -1650], [-1250, 20, -1250]],
      ['letadlo', [-1250, 320, -1250], [-1250, 0, -1250]],
      ['hranice', [-1008, null, -1389], [-990, 18, -1389]],
    ],
    // Bubenečská překračuje z = −1 500 mezi dlaždicemi −3/−3 a −3/−4.
    routes: [[[-1194.63, -1509.7], [-1199.47, -1490.3]]],
    entrances: [{ osm: 305996877, type: 'restaurant' }],
  }],
  ['-3,-4', {
    views: [
      ['den', [-1250, null, -1750], [-1220, 20, -1750]],
      ['strechy', [-1250, 85, -1750], [-1220, 18, -1750]],
      ['dalky', [-1700, 180, -2150], [-1250, 20, -1750]],
      ['letadlo', [-1250, 320, -1750], [-1250, 0, -1750]],
      ['hranice', [-1197, null, -1490], [-1197, 18, -1510]],
    ],
    routes: [[[-1199.47, -1490.3], [-1194.63, -1509.7]]],
  }],
  ['-4,-3', {
    views: [
      ['den', [-1750, null, -1250], [-1720, 20, -1250]],
      ['strechy', [-1750, 85, -1250], [-1720, 18, -1250]],
      ['dalky', [-2200, 180, -1650], [-1750, 20, -1250]],
      ['letadlo', [-1750, 320, -1250], [-1750, 0, -1250]],
      ['hranice', [-1490, null, -1462], [-1510, 18, -1462]],
    ],
    // Československé armády překračuje x = −1 500 do dlaždice −3/−3.
    routes: [[[-1509.85, -1464.17], [-1490.15, -1460.74]]],
  }],
  ['-4,-4', {
    views: [
      ['den', [-1750, null, -1750], [-1720, 20, -1750]],
      ['strechy', [-1750, 85, -1750], [-1720, 18, -1750]],
      ['dalky', [-2200, 180, -2150], [-1750, 20, -1750]],
      ['letadlo', [-1750, 320, -1750], [-1750, 0, -1750]],
      ['hranice', [-1758, null, -1493], [-1774, 18, -1507]],
    ],
    // Vítězné náměstí překračuje z = −1 500 mezi dlaždicemi −4/−3 a −4/−4.
    routes: [[[-1758.68, -1493.54], [-1773.96, -1506.46]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-3,-3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p6-q01';
const tileKey = tileArg.replace(',', '_');
const tileOut = `${out}/${tileKey}`;
const tile = tileArg.split(',').map(Number);
const outArg = process.argv.findIndex(arg => arg.startsWith('--out='));
if (outArg >= 0) process.argv[outArg] = `--out=${tileOut}`;
else process.argv.push(`--out=${tileOut}`);
await checkIprBuildingBatch({ label: `p6-q01-${tileKey}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${tileOut}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ celé dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    console.log('Pás prolnutí (mimo samostatný limit):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
    }));
  }
}
