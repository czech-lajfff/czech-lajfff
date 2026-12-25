// A/B U08 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=3,-4 | 2,-4 | -2,-5.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['3,-4', {
    views: [
      ['den', [1750, null, -1750], [1780, 20, -1750]],
      ['strechy', [1750, 85, -1750], [1780, 18, -1750]],
      ['dalky', [1300, 180, -1600], [1760, 20, -1600]],
      ['letadlo', [1750, 320, -1750], [1750, 0, -1750]],
      ['hranice', [1492, null, -1733], [1510, 18, -1733]],
    ],
    // Footway 1251947292 (Nicholase Wintona) překračuje x = 1 500 m mezi dlaždicemi 2/−4 a 3/−4.
    routes: [[[1494, -1733], [1506, -1733]]],
    entrances: [{ osm: 3008347768, type: 'cafe' }],
    inspect: async (page, { active }) => {
      const result = await page.evaluate(async active => {
      const g = window.game, tile = await fetch('/data/world/t_3_-4.bin').then(r => r.arrayBuffer());
      const { unpackTerrain } = await import('/src/data/worldCodec.mjs');
      const terrain = await unpackTerrain(await fetch('/data/terrain.bin').then(r => r.arrayBuffer()));
      const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        value => value.toString(16).padStart(2, '0')).join('');
      const terrainSha = await hash(terrain);
      const { loadBuildingIpr } = await import('/src/data/ipr3d.ts');
      const loaded = await loadBuildingIpr(`${location.origin}/data/`, 3, -4,
        g.terrain.waterLevelAsl, terrainSha, async () => tile);
      const result = { active, directObjects: loaded?.size ?? 0, pendingIpr: g.world.iprQueue?.size ?? null,
        workerErrors: g.world.stats.errors, selected: g.buildings.tiles.has('3,-4') };
      return result;
      }, active);
      console.log('U08 kontrola aktivace IPR:', JSON.stringify(result));
      assert.equal(result.directObjects, active ? 38 : 0, 'Runtime loader musí ověřit přesně 38 střech v dávce.');
      return result;
    },
  }],
  ['2,-4', {
    views: [
      ['den', [1250, null, -1750], [1280, 20, -1750]],
      ['strechy', [1250, 85, -1750], [1280, 18, -1750]],
      ['dalky', [800, 180, -1600], [1260, 20, -1600]],
      ['letadlo', [1250, 320, -1750], [1250, 0, -1750]],
      ['hranice', [1492, null, -1733], [1510, 18, -1733]],
    ],
    routes: [],
  }],
  ['-2,-5', {
    views: [
      ['den', [-750, null, -2350], [-720, 20, -2350]],
      ['strechy', [-750, 85, -2350], [-720, 18, -2350]],
      ['dalky', [-1200, 180, -2200], [-740, 20, -2200]],
      ['letadlo', [-750, 320, -2350], [-750, 0, -2350]],
      ['hranice', [-492, null, -2200], [-510, 18, -2200]],
    ],
    routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '3,-4';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const tile = tileArg.split(',').map(Number);
const label = `p7-u08-${tileArg.replace(',', '_')}`;
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/${label}`;
await checkIprBuildingBatch({ label, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--baseline='))) {
  // Celou geometrii porovnáváme odděleně: sdílený helper měří také část viditelnou z kamery,
  // která není rozpočtem dlaždice. Rozhoduje geometrie celé dlaždice po převodu.
  const baselinePath = process.argv.find(arg => arg.startsWith('--baseline='))?.slice(11);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  assert.notDeepEqual(batch.shape.near, baseline.shape.near, 'Dávka změní geometrii LOD0.');
  assert.notEqual(batch.shape.far, baseline.shape.far, 'Dávka změní geometrii LOD1.');
  for (const [view, change] of Object.entries(delta)) assert.equal(change.calls, 0, `${view}: draw cally dlaždice zůstávají stejné.`);
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
