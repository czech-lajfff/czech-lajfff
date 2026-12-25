// A/B V18 přes sdílenou kontrolu dávek. Jedna dlaždice na běh: --tile=4,-10 | -3,-11 | 10,-10 | -3,-9.
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['4,-10', {
    views: [
      ['den', [2250, null, -4750], [2280, 20, -4750]],
      ['strechy', [2250, 85, -4750], [2280, 18, -4750]],
      ['dalky', [1900, 180, -4750], [2280, 20, -4750]],
      ['letadlo', [2250, 320, -4750], [2250, 0, -4750]],
      ['hranice', [2492, null, -4850], [2510, 18, -4850]],
    ],
    // Větrušická (OSM 4662499) pokračuje přes východní hranici dlaždice.
    routes: [[[2495, -4850], [2505, -4850]]],
    entrances: [{ osm: 296685639, type: 'restaurant' }],
  }],
  ['-3,-11', {
    views: [
      ['den', [-1250, null, -5250], [-1220, 20, -5250]],
      ['strechy', [-1250, 85, -5250], [-1220, 18, -5250]],
      ['dalky', [-1450, 180, -5250], [-1220, 20, -5250]],
      ['letadlo', [-1250, 320, -5250], [-1250, 0, -5250]],
      ['hranice', [-1005, null, -5045.33], [-985, 18, -5045.33]],
    ],
    // Pěšina OSM 60748392 pokračuje přes východní hranici.
    routes: [[[-1005, -5045.33], [-995, -5045.33]]],
  }],
  ['10,-10', {
    views: [
      ['den', [5250, null, -4750], [5280, 20, -4750]],
      ['strechy', [5250, 85, -4750], [5280, 18, -4750]],
      ['dalky', [4800, 180, -4750], [5260, 20, -4750]],
      ['letadlo', [5250, 320, -4750], [5250, 0, -4750]],
      ['hranice', [5008, null, -4811.28], [4988, 18, -4811.28]],
    ],
    routes: [[[5005, -4811.28], [4995, -4811.28]]],
  }],
  ['-3,-9', {
    views: [
      ['den', [-1250, null, -4250], [-1220, 20, -4250]],
      ['strechy', [-1250, 85, -4250], [-1220, 18, -4250]],
      ['dalky', [-1450, 180, -4250], [-1220, 20, -4250]],
      ['letadlo', [-1250, 320, -4250], [-1250, 0, -4250]],
      ['hranice', [-1008, null, -4163.36], [-988, 18, -4163.36]],
    ],
    routes: [[[-1005, -4163.36], [-995, -4163.36]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,-10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const batch = `tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`;
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
if (!existsSync(batch) && mode !== 'main') {
  const rows = readFileSync(`${process.env.HOME}/vysledek/V18/inventura.tsv`, 'utf8').trimEnd().split('\n');
  const firstObstacle = rows.slice(1).map(line => line.split('\t'))
    .find(row => row[2] === `${tile[0]}/${tile[1]}`)?.at(-1) ?? 'žádný objekt nebyl vybrán';
  console.log(`V18 ${tileArg}: ${mode} se nepoužije — dlaždice nemá vydanou dávku; důvod: ${firstObstacle}`);
  process.exit(0);
}
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v18';
const noMulti = process.argv.includes('--no-multidraw');
// V18 artifacts are temporarily generated in this checkout for measurement. Simulate
// origin/main by blocking the just-generated tile BIN; the shared helper calls this "bez".
if (mode === 'main' && existsSync(batch)) {
  const index = process.argv.findIndex(arg => arg.startsWith('--mode='));
  if (index >= 0) process.argv[index] = '--mode=bez';
}
await checkIprBuildingBatch({ label: `p8-v18-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });
if (mode === 'main' && existsSync(batch)) renameSync(`${out}/bez.json`, `${out}/main.json`);

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batchResult = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batchResult.counts).map(view => [view, {
    calls: batchResult.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batchResult.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batchResult.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batchResult.geometry.lod0 - baseline.geometry.lod0,
    lod1: batchResult.geometry.lod1 - baseline.geometry.lod1,
  };
  if (geometryDelta.lod0 > 2000 || geometryDelta.lod1 > 2000) {
    throw new Error(`Celá geometrie překročila limit: ΔLOD0 ${geometryDelta.lod0}, ΔLOD1 ${geometryDelta.lod1}.`);
  }
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
