// A/B E02 přes sdílenou kontrolu dávek IPR 3D; jedna dlaždice na běh.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-8,-9', {
    views: [
      ['den', [-3750, null, -4250], [-3720, 20, -4250]],
      ['strechy', [-3750, 85, -4250], [-3720, 18, -4250]],
      ['dalky', [-4050, 180, -4250], [-3740, 20, -4250]],
      ['letadlo', [-3750, 320, -4250], [-3750, 0, -4250]],
      ['hranice', [-4008, null, -4428], [-3988, 18, -4428]],
    ],
    // OSM pěšina 34303796 překračuje x = −4 000 m mezi −8/−9 a −9/−9.
    routes: [[[-3990, -4212], [-4010, -4203]]],
    entrances: [{ osm: 1994167335, type: 'pub' }],
  }],
  ['-9,-9', {
    views: [
      ['den', [-4250, null, -4250], [-4220, 20, -4250]],
      ['strechy', [-4250, 85, -4250], [-4220, 18, -4250]],
      ['dalky', [-4550, 180, -4250], [-4240, 20, -4250]],
      ['letadlo', [-4250, 320, -4250], [-4250, 0, -4250]],
      ['hranice', [-4056, null, -4495], [-4061, 18, -4510]],
    ],
    // Way 22758751, Podholí, přechází z/−4 500 m do dlaždice −9/−10.
    routes: [[[-4056, -4495], [-4061, -4510]]],
  }],
  ['-10,-9', {
    views: [
      ['den', [-4750, null, -4250], [-4720, 20, -4250]],
      ['strechy', [-4750, 85, -4250], [-4720, 18, -4250]],
      ['dalky', [-5050, 180, -4250], [-4740, 20, -4250]],
      ['letadlo', [-4750, 320, -4250], [-4750, 0, -4250]],
      ['hranice', [-4495, null, -4103], [-4520, 18, -4104]],
    ],
    // OSM pěšina 34303792 překračuje x = −4 500 m mezi −9/−9 a −10/−9.
    routes: [[[-4495, -4103], [-4522.8, -4103.9]]],
  }],
  ['-9,-10', {
    views: [
      ['den', [-4250, null, -4750], [-4220, 20, -4750]],
      ['strechy', [-4250, 85, -4750], [-4220, 18, -4750]],
      ['dalky', [-4550, 180, -4750], [-4240, 20, -4750]],
      ['letadlo', [-4250, 320, -4750], [-4250, 0, -4750]],
      ['hranice', [-4061, null, -4510], [-4056, 18, -4495]],
    ],
    routes: [[[-4061, -4510], [-4056, -4495]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-8,-9';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/plys-e02';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `plys-e02-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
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
