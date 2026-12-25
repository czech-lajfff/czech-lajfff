// A/B Q20 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-12,1 | -12,-3 | -12,-4 | -12,-5.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-12,1', {
    routes: [],
    views: [
      ['den', [-5750, null, 750], [-5720, 205, 750]],
      ['strechy', [-5750, 270, 750], [-5720, 203, 750]],
      ['dalky', [-6200, 365, 950], [-5760, 205, 750]],
      ['letadlo', [-5750, 505, 750], [-5750, 185, 750]],
      ['hranice', [-5750, null, 990], [-5750, 203, 1020]],
    ],
  }],
  ['-12,-3', {
    views: [
      ['den', [-5750, null, -1250], [-5720, 138, -1250]],
      ['strechy', [-5750, 203, -1250], [-5720, 136, -1250]],
      ['dalky', [-6200, 298, -1050], [-5760, 138, -1250]],
      ['letadlo', [-5750, 438, -1250], [-5750, 118, -1250]],
      ['hranice', [-5854, null, -1492], [-5854, 136, -1518]],
    ],
    // Way 486359332 crosses z = −1 500 m between −12/−3 and −12/−4.
    routes: [[[-5854, -1490], [-5854, -1510]]],
    entrances: [
      { osm: 330094140, type: 'restaurant' },
      { osm: 3732517330, type: 'hotel' },
    ],
  }],
  ['-12,-4', {
    views: [
      ['den', [-5750, null, -1750], [-5720, 150, -1750]],
      ['strechy', [-5750, 215, -1750], [-5720, 148, -1750]],
      ['dalky', [-6200, 310, -1550], [-5760, 150, -1750]],
      ['letadlo', [-5750, 450, -1750], [-5750, 130, -1750]],
      ['hranice', [-5555, null, -1992], [-5555, 148, -2018]],
    ],
    // OSM paths cross z = −2 000 m between −12/−4 and −12/−5.
    routes: [[[-5556.5, -1999], [-5551.5, -2003.5]]],
  }],
  ['-12,-5', {
    routes: [],
    views: [
      ['den', [-5750, null, -2250], [-5720, 72, -2250]],
      ['strechy', [-5750, 137, -2250], [-5720, 70, -2250]],
      ['dalky', [-6200, 232, -2050], [-5760, 72, -2250]],
      ['letadlo', [-5750, 372, -2250], [-5750, 52, -2250]],
      ['hranice', [-5555, null, -2008], [-5555, 70, -1982]],
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-12,-3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p6-q20';
const tile = tileArg.split(',').map(Number);
// Na vysočině Prahy 6 je terénní y kladné. Testovací helper volí pás prolnutí
// přes `doorEnd`; zajistíme jen v A/B měření jeho 3D vzdálenostní práh nad kamerou.
const crossfadeSetup = async page => page.evaluate(() => {
  const b = window.game.buildings;
  if (!b.__q20UpdateLod) {
    b.__q20UpdateLod = b.updateLod;
    const original = b.updateLod.bind(b);
    b.updateLod = (camera, farDist, maxDist, drawDistance, spectatorShare) =>
      original(camera, farDist, Math.max(Number.isFinite(maxDist) ? maxDist : 900, camera.y + 50),
        drawDistance, spectatorShare);
  }
  return { crossfadeSetup: 'upraven jen práh měřicí kamery, herní zdroj beze změny' };
});
await checkIprBuildingBatch({ label: `p6-q20-${tileArg.replace(',', '_')}`, tile, previous: [], inspect: crossfadeSetup, ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ celé dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
