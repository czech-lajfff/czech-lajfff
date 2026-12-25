// A/B Q14 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-9,-5 | -10,-2 | -10,1 | -10,-3.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { countTile } from './lib/ipr-tile-count.mjs';

const cases = new Map([
  ['-9,-5', {
    views: [
      ['den', [-4250, null, -2250], [-4220, 20, -2250]],
      ['strechy', [-4250, 85, -2250], [-4220, 18, -2250]],
      ['dalky', [-4700, 180, -2250], [-4260, 20, -2250]],
      ['letadlo', [-4250, 320, -2250], [-4250, 0, -2250]],
      ['hranice', [-4008, null, -2250], [-3990, 18, -2250]],
    ], routes: [],
  }],
  ['-10,-2', {
    views: [
      ['den', [-4750, null, -750], [-4720, 20, -750]],
      ['strechy', [-4750, 85, -750], [-4720, 18, -750]],
      ['dalky', [-5200, 180, -750], [-4760, 20, -750]],
      ['letadlo', [-4750, 320, -750], [-4750, 0, -750]],
      ['hranice', [-4750, null, -505], [-4750, 18, -490]],
    ], routes: [],
  }],
  ['-10,1', {
    views: [
      ['den', [-4750, null, 750], [-4720, 20, 750]],
      ['strechy', [-4750, 85, 750], [-4720, 18, 750]],
      ['dalky', [-5200, 180, 750], [-4760, 20, 750]],
      ['letadlo', [-4750, 320, 750], [-4750, 0, 750]],
      ['hranice', [-4992, null, 750], [-5010, 18, 750]],
    ], routes: [],
  }],
  ['-10,-3', {
    views: [
      ['den', [-4750, null, -1250], [-4720, 20, -1250]],
      ['strechy', [-4750, 85, -1250], [-4720, 18, -1250]],
      ['dalky', [-5200, 180, -1250], [-4760, 20, -1250]],
      ['letadlo', [-4750, 320, -1250], [-4750, 0, -1250]],
      ['hranice', [-4750, null, -1005], [-4750, 18, -990]],
    ],
    // Africká–Etiopská přechází přes z = −1 000 mezi Q14 dlaždicemi −10/−2 a −10/−3.
    routes: [[[-4795, -992], [-4794, -1008]]],
    entrances: [{ osm: 11247426021, type: 'pharmacy' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-9,-5';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p6-q14';
const tile = tileArg.split(',').map(Number);
// Změř pás prolnutí přímo přes stejný čítač; pozici odvodíme z tileDist 3D a prahu 400 m,
// takže měření funguje i na výše položených dlaždicích (bez úpravy hry nebo geometrie).
const inspect = async page => {
  const placement = await page.evaluate(([tx, tz]) => {
    const g = window.game, x = tx * 500 + 250;
    const ground = g.terrain.heightAt(x, tz * 500 + 250);
    const end = g.buildings.doorEnd || 400, y = ground + 32, vertical = Math.max(0, y - 30);
    if (end - 14 <= vertical) throw new Error(`Výška terénu ${ground} m převyšuje dosažitelný práh LOD ${end} m.`);
    const edgeDistance = Math.sqrt((end - 14) ** 2 - vertical ** 2);
    const cameraZ = (tz + 1) * 500 + edgeDistance;
    g.player.spawn(x, cameraZ, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.rig.update = () => { g.camera.position.set(x, y, cameraZ); g.camera.lookAt(x, ground, tz * 500 + 250); };
    g.camera.position.set(x, y, cameraZ); g.camera.lookAt(x, ground, tz * 500 + 250);
    g.buildings.updateLod(g.camera.position, 1800, end);
    g.buildings.updateDoors(g.camera.position);
    const targetKey = `${tx},${tz}`, target = g.buildings.tiles.get(targetKey);
    const block = window.iprLodBlock(targetKey);
    return { camera: [x, y, cameraZ], targetTileDistance: end - 14, end, ground,
      tileDist: g.buildings.tileDist(tx, tz, g.camera.position),
      activeDoors: g.buildings.activeDoors.map(row => ({ key: row.key, steps: row.steps })),
      tileMeshes: target?.meshes.map(mesh => mesh.visible), lodVisible: block.visible,
      coarseReady: g.buildings.coarseReady.has(targetKey), lodRange: block.range.indexCount };
  }, tile);
  const count = await countTile(page, tile.join(','));
  console.log('Pás Q14:', JSON.stringify({ placement, state: count.state, tris: [count.lod0Tris, count.lod1Tris] }));
  assert.ok(count.state.fading && count.state.lod1, `Není aktivní pás LOD0/LOD1: ${JSON.stringify(count.state)}`);
  return { placement, crossfade: count };
};
await checkIprBuildingBatch({ label: `p6-q14-${tileArg.replace(',', '_')}`, tile, previous: [], inspect, ...test });

const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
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
