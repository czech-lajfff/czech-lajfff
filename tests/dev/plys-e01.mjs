// A/B E01 přes sdílenou kontrolu dávek IPR 3D.
import { readFileSync } from 'node:fs';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const tiles = [[-6, -9], [-8, -8], [-7, -9], [-9, -8]];
const terrain = decodeTerrain(readFileSync(new URL('../../public/data/terrain.bin', import.meta.url)));
function groundAt(x, z) {
  const fx = (x - terrain.x0) / terrain.cell, fz = (z - terrain.z0) / terrain.cell;
  const ix = Math.max(0, Math.min(terrain.nx - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(terrain.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const h = terrain.heights, n = terrain.nx;
  return (h[iz * n + ix] * (1 - tx) + h[iz * n + ix + 1] * tx) * (1 - tz) +
    (h[(iz + 1) * n + ix] * (1 - tx) + h[(iz + 1) * n + ix + 1] * tx) * tz;
}
const key = tile => `${tile[0]}/${tile[1]}`;
function viewsFor(tile) {
  const cx = tile[0] * 500 + 250, cz = tile[1] * 500 + 250;
  const ground = groundAt(cx, cz);
  const borderX = tile[0] === -6 || tile[0] === -7 ? -3000 : -4000;
  const borderZ = tile[1] === -9 ? -4250 : -3750;
  const borderGround = groundAt(borderX, borderZ);
  return [
    ['den', [cx, null, cz], [cx + 30, ground + 4, cz]],
    ['strechy', [cx, ground + 90, cz], [cx + 25, ground + 7, cz]],
    ['dalky', [cx - 500, ground + 180, cz], [cx, ground + 20, cz]],
    ['letadlo', [cx, ground + 320, cz], [cx, ground, cz]],
    ['hranice', [borderX, null, borderZ], [borderX + 25, borderGround + 6, borderZ]],
  ];
}

// Knihovna čte out/srovnat z argv; přepínáme je pro jednotlivé dlaždice bez změny sdílené knihovny.
async function withArg(name, value, run) {
  const index = process.argv.findIndex(arg => arg.startsWith(`--${name}=`));
  const previous = index < 0 ? undefined : process.argv[index];
  if (index < 0) process.argv.push(`--${name}=${value}`);
  else process.argv[index] = `--${name}=${value}`;
  try { await run(); }
  finally {
    if (index < 0) process.argv.pop();
    else process.argv[index] = previous;
  }
}

const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const compare = !process.argv.includes('--no-compare');
const noWalk = process.argv.includes('--no-walk');
const resultsRoot = process.env.PLYS_E01_RESULTS_DIR ?? 'test-results/plys-e01';
const only = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const requested = process.argv.find(arg => arg.startsWith('--tiles='))?.slice(8).split(',');
const wanted = only ? new Set([only]) : requested ? new Set(requested) : null;
for (const tile of tiles.filter(tile => !wanted || wanted.has(key(tile)))) {
  const [tx, tz] = tile, tileLabel = `plys-e01-${tx}_${tz}`;
  const baseline = `${resultsRoot}/${tileLabel}/main/main.json`;
  const views = viewsFor(tile);
  // Sdílená knihovna při výpadku zkracuje běh na první kameru. Spusť ji pětkrát
  // s jedním pevným pohledem, aby i chybi/chybny-hash pokryly všech pět scén.
  const cases = mode === 'chybi' || mode === 'chybny-hash' ? views.map(view => [view]) : [views];
  for (const viewSet of cases) {
    const viewSuffix = cases.length > 1 ? `-${viewSet[0][0]}` : '';
    const label = `${tileLabel}${viewSuffix}`;
    const outMode = noMulti ? 'davka-fallback' : `${mode}${viewSuffix}`;
    const out = `${resultsRoot}/${tileLabel}/${outMode}`;
    const options = {
      label, tile, previous: [], views: viewSet,
      inspect: mode === 'davka' ? async page => {
      await page.waitForFunction(() => {
        const g = window.game;
        return g.world.pendingApply === 0 && g.world.lodDone && !g.world.iprQueue.size && !g.terrain.uploading;
      }, null, { timeout: 90_000 });
      await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
      const state = await page.evaluate(() => ({
        iprQueue: window.game.world.iprQueue.size,
        iprUpgrades: window.game.world.stats.iprUpgrades,
        errors: window.game.world.stats.errors,
        settings: window.game.settings,
      }));
      const validation = await page.evaluate(async ([tx, tz]) => {
        const { buildingIprLoader, iprDigest, isIprBuildingTile } = await import('/src/data/ipr3d.ts');
        const { fitIprRoof } = await import('/src/world/iprRoof.ts');
        const file = `t_${tx}_${tz}.bin`;
        const { unpackTerrain, unpackWorld } = await import('/src/data/worldCodec.mjs');
        const terrainBytes = await unpackTerrain(await (await fetch('/data/terrain.bin')).arrayBuffer());
        const osmBytes = await unpackWorld(await (await fetch(`/data/world/${file}`)).arrayBuffer());
        const loader = buildingIprLoader('/data/', window.game.terrain.waterLevelAsl, await iprDigest(terrainBytes));
        const faces = await loader(tx, tz, () => iprDigest(osmBytes));
        const tile = window.game.world.tiles.get(`${tx},${tz}`);
        const fitting = (tile?.data.buildings ?? []).flatMap((rec, i) => {
          const surfaces = faces?.get(rec.id);
          if (!surfaces) return [];
          const roof = fitIprRoof(rec, surfaces, tile.infos[i].base);
          return [{ id: rec.id, surfaces: surfaces.length, fitted: !!roof }];
        });
        return { selected: isIprBuildingTile(file), roofs: faces?.size ?? 0,
          matched: fitting.length, fitted: fitting.filter(row => row.fitted).length,
          worldTileLoaded: !!tile, worldBuildings: tile?.data.buildings.length ?? null,
          buildingIds: tile?.data.buildings.slice(0, 3).map(row => row.id) ?? [],
          roofIds: [...(faces?.keys() ?? [])].slice(0, 3), sample: fitting.slice(0, 3) };
      }, tile);
      console.log('E01 stav vykreslení', label, JSON.stringify({ ...state, validation }));
      return { ...state, validation };
      } : undefined,
      routes: mode === 'davka' && !noMulti && !noWalk && tile[0] === -6 && tile[1] === -9
        ? [[[-3021, -4238], [-3000, -4253], [-2979, -4268]]]
        : mode === 'davka' && !noMulti && !noWalk && tile[0] === -9 && tile[1] === -8
          ? [[[-4005, -3888], [-4000, -3888], [-3995, -3886]]]
          : [],
      entrances: ['davka', 'bez', 'chybi', 'chybny-hash'].includes(mode) && !noMulti &&
        !noWalk && tile[0] === -7 && tile[1] === -9
        ? [{ osm: 1003126873, type: 'pub' }] : undefined,
    };
    await withArg('out', out, async () => {
      if (compare && (mode === 'davka' || mode === 'chybi' || mode === 'chybny-hash')) {
        await withArg('srovnat', baseline, () => checkIprBuildingBatch(options));
      } else await checkIprBuildingBatch(options);
    });
  }
}
