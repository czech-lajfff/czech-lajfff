// A/B Q12 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { readFileSync } from 'node:fs';
import { tileFile } from '../../src/data/worldCodec.mjs';

const cases = {
  '-4,-9': {
    views: [
      ['den', [-1750, null, -4250], [-1715, 20, -4250]],
      ['strechy', [-1750, 85, -4250], [-1715, 18, -4250]],
      ['dalky', [-2250, 180, -4250], [-1750, 20, -4250]],
      ['letadlo', [-1750, 320, -4250], [-1750, 0, -4250]],
      ['hranice', [-1980, null, -4492], [-1980, 18, -4460]],
    ],
    routes: [[[-1980, -4492], [-1979, -4500], [-1978, -4512]]],
    entrances: [{ osm: 14272999106, type: 'shop' }],
  },
  '-7,-7': {
    views: [
      ['den', [-3250, null, -3250], [-3215, 20, -3250]],
      ['strechy', [-3250, 85, -3250], [-3215, 18, -3250]],
      ['dalky', [-3750, 180, -3250], [-3250, 20, -3250]],
      ['letadlo', [-3250, 320, -3250], [-3250, 0, -3250]],
      ['hranice', [-3010, null, -3427], [-3040, 18, -3428]],
    ],
    routes: [[[-3010, -3427], [-3000, -3428], [-2988, -3429]]],
  },
  '-9,-4': {
    views: [
      ['den', [-4250, null, -1750], [-4215, 20, -1750]],
      ['strechy', [-4250, 85, -1750], [-4215, 18, -1750]],
      ['dalky', [-4750, 180, -1750], [-4250, 20, -1750]],
      ['letadlo', [-4250, 320, -1750], [-4250, 0, -1750]],
      ['hranice', [-4494, null, -1618], [-4460, 18, -1615]],
    ],
    routes: [[[-4494, -1618], [-4500, -1617], [-4512, -1615]]],
    entrances: [{ osm: 449811634, type: 'church' }],
  },
  '-6,-8': {
    views: [
      ['den', [-2750, null, -3750], [-2715, 20, -3750]],
      ['strechy', [-2750, 85, -3750], [-2715, 18, -3750]],
      ['dalky', [-3250, 180, -3750], [-2750, 20, -3750]],
      ['letadlo', [-2750, 320, -3750], [-2750, 0, -3750]],
      ['hranice', [-2510, null, -3671], [-2540, 18, -3678]],
    ],
    routes: [[[-2510, -3671], [-2500, -3673], [-2485, -3678]]],
    entrances: [{ osm: 4899604787, type: 'restaurant' }],
  },
};

const requested = process.argv.find(arg => arg.startsWith('--tile='))?.slice('--tile='.length) ?? '-4,-9';
const testCase = cases[requested];
if (!testCase) throw new Error(`Neznámá dlaždice Q12 ${requested}; použijte --tile=-4,-9, -7,-7, -9,-4 nebo -6,-8.`);
const tile = requested.split(',').map(Number);
const batch = JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/batches/${tileFile(...tile).replace('.bin', '.json')}`, import.meta.url), 'utf8'));
const selectedIds = new Set(batch.buildings.map(b => b.id));

const inspect = async page => {
  const state = await page.evaluate(({ key, ids }) => {
    const g = window.game;
    return {
      stats: { loaded: g.world.stats.loaded, unloaded: g.world.stats.unloaded,
        iprUpgrades: g.world.stats.iprUpgrades, errors: g.world.stats.errors },
      iprQueue: g.world.iprQueue.size,
      roofLevel: g.world.roofLevel,
      targetIprSelection: g.world.tiles.get(key)?.data.buildings.filter(b => ids.includes(b.id)).length,
      requests: performance.getEntriesByType('resource').map(e => e.name)
        .filter(url => url.includes('/ipr-3d/')).map(url => url.split('/').pop()),
      tileGeometry: window.iprLodBlock(key) ? {
        lod0Meshes: g.buildings.tiles.get(key).meshes.length,
        lod0Indices: g.buildings.tiles.get(key).meshes.reduce((n, m) => n + m.geometry.index.count, 0),
        lod1Indices: window.iprLodBlock(key).range.indexCount,
      } : null,
    };
  }, { key: tile.join(','), ids: [...selectedIds] });
  console.log('Q12 stav IPR', JSON.stringify(state));
  return state;
};

await checkIprBuildingBatch({
  label: `p6-q12-${tile[0]}_${tile[1]}`, tile, previous: [],
  views: process.argv.includes('--quick') ? testCase.views.slice(0, 1) : testCase.views,
  routes: testCase.routes, entrances: testCase.entrances, inspect,
});
