// A/B Q13 přes sdílenou kontrolu dávek IPR 3D; `--tile=x,z` a `--mode=` přebírá knihovna.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { countTile, crossfadeView } from './lib/ipr-tile-count.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { Q13_TILES } from '../../tools/ipr-3d/p6-q13-rules.mjs';

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
if (!tileArg) throw new Error('Zadejte --tile=-8,-6, --tile=-10,-1, --tile=-10,0 nebo --tile=-5,-9.');
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !Q13_TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Dlaždice ${tileArg} není součástí oddílu p6-13.`);
}
const [tx, tz] = tile, cx = tx * 500 + 250, cz = tz * 500 + 250;
const label = `p6-q13-${tx}_${tz}`;
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
const noMulti = process.argv.includes('--no-multidraw');
// Knihovna V16 má pro pás pevnou výšku 250 m, která je nad dosahem LOD0 na pahorcích Prahy 6.
// Pás měříme v téže browser session vlastní kamerou 20 m nad terénem.
if (['main', 'davka'].includes(mode) && !process.argv.includes('--bez-prolnuti')) process.argv.push('--bez-prolnuti');
// Knihovna starší V16 hlídá mez na viditelných trojúhelnících každého pohledu.
// Politika Q13 měří celé dlaždice, proto její A/B kontrolu provádíme níže nad tileGeometry.
if (mode === 'davka' && baselinePath) {
  process.argv = process.argv.filter(arg => !arg.startsWith('--srovnat='));
}

// Jediný doložený průchod mezi dvěma dlaždicemi Q13: cesta OSM 53095379 překračuje z=0.
const crossing = [[-4827.6, -3.5], [-4829.7, 2.6], [-4830.2, 29.2]];
const views = [
  ['den', [cx, null, cz], [cx + 30, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
  ['dalky', [cx - 500, 180, cz], [cx - 10, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', [cx - 245, null, tz * 500 + (tz < 0 ? 8 : 492)],
    [cx - 235, 18, tz * 500 + (tz < 0 ? -12 : 512)]],
];

await checkIprBuildingBatch({
  label, tile, previous: [], views,
  routes: tx === -10 && tz === -1 ? [crossing] : [],
  entrances: tx === -10 && tz === 0 ? [
    { osm: 672698665, type: 'restaurant' },
    { osm: 672698666, type: 'shop' },
  ] : undefined,
  inspect: async (page, { key, active }) => {
    let crossfade;
    if (['main', 'davka'].includes(mode) && !noMulti) {
      const base = mode === 'davka' && baselinePath
        ? JSON.parse(readFileSync(baselinePath, 'utf8')).geometry : null;
      await crossfadeView(page, tile, { altitude: 20, settle: (x, z) => page.waitForFunction(
        ([x, z, key, baseline]) => {
          const g = window.game;
          if (!g.world.isAreaLoaded(x, z, 600) || g.world.pendingApply !== 0 || !g.world.lodDone ||
              !g.buildings.tiles.has(key) || g.world.iprQueue.size || g.terrain.uploading) return false;
          if (!baseline) return true;
          const t = g.buildings.tiles.get(key);
          const lod0 = t.meshes.reduce((n, mesh) => n + mesh.geometry.index.count / 3, 0);
          const lod1 = window.iprLodBlock(key).range.indexCount / 3;
          return lod0 !== baseline.lod0 || lod1 !== baseline.lod1;
        }, [x, z, key, base], { timeout: 360_000 }) });
      // countTile is the shared band counter; the overlap is reported but not charged to the limit.
      crossfade = { eye: await page.evaluate(() => [Math.round(window.game.camera.position.x),
        Math.round(window.game.camera.position.y), Math.round(window.game.camera.position.z)]), ...await countTile(page, key) };
      if (!crossfade.state.fading || !crossfade.state.lod1) throw new Error('V měřeném pásu nejsou vidět LOD0 i LOD1.');
      if (mode === 'davka' && baselinePath) {
        const main = JSON.parse(readFileSync(join(dirname(baselinePath), 'crossfade.json'), 'utf8'));
        crossfade.deltaLod0 = crossfade.lod0Tris - main.lod0Tris;
        crossfade.deltaLod1 = crossfade.lod1Tris - main.lod1Tris;
      }
      const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/${label}`;
      writeFileSync(join(out, 'crossfade.json'), JSON.stringify(crossfade, null, 2) + '\n');
      console.log(`Pás prolnutí ${tile.join('/')}: LOD0 ${crossfade.lod0Tris}, LOD1 ${crossfade.lod1Tris}, ` +
        `ΔLOD0 ${crossfade.deltaLod0 ?? 'n/a'}, ΔLOD1 ${crossfade.deltaLod1 ?? 'n/a'}.`);
    }
    return { active, crossfade };
  },
});

if (mode === 'davka' && baselinePath) {
  const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/${label}`;
  const main = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const resultName = noMulti ? 'davka-fallback.json' : 'davka.json';
  const batch = JSON.parse(readFileSync(join(out, resultName), 'utf8'));
  assert.notDeepEqual(batch.shape.near, main.shape.near, 'A/B musí změnit geometrii LOD0.');
  assert.notEqual(batch.shape.far, main.shape.far, 'A/B musí změnit geometrii LOD1.');
  for (const view of Object.keys(batch.counts).filter(view => Object.hasOwn(main.counts ?? {}, view))) {
    assert.equal(batch.counts[view].tileCalls, main.counts[view].tileCalls, `${view}: +0 draw callů.`);
  }
  const deltas = Object.fromEntries(['lod0', 'lod1'].map(level => [level, batch.geometry[level] - main.geometry[level]]));
  assert.ok(Math.max(deltas.lod0, deltas.lod1) <= 2000,
    `Celá dlaždice ${tile.join('/')}: max(ΔLOD0, ΔLOD1) = ${Math.max(deltas.lod0, deltas.lod1)} > 2 000.`);
  batch.wholeTileDelta = deltas;
  writeFileSync(join(out, resultName), JSON.stringify(batch, null, 2) + '\n');
  console.log(`Celá dlaždice ${tile.join('/')}: ΔLOD0 ${deltas.lod0}, ΔLOD1 ${deltas.lod1}; max ${Math.max(deltas.lod0, deltas.lod1)}.`);
}

