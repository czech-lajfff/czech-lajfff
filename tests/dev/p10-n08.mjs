// A/B N08 přes sdílenou kontrolu dávek IPR 3D; `--tile=X,Z`, `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const assignment = new Map([
  ['10,4', { tile: [10, 4], name: '10_4' }],
  ['9,6', { tile: [9, 6], name: '9_6' }],
  ['11,0', { tile: [11, 0], name: '11_0' }],
  ['11,1', { tile: [11, 1], name: '11_1' }],
]);
const requested = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '10,4';
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const selected = assignment.get(requested);
if (!selected) throw new Error(`Neplatná dlaždice N08: ${requested}.`);
const [tx, tz] = selected.tile;
const x = tx * 500 + 250, z = tz * 500 + 250;
const edge = tx * 500 + 500;
const walkZ = Number(process.argv.find(arg => arg.startsWith('--walk-z='))?.slice(9) ?? z);
const doorArg = process.argv.find(arg => arg.startsWith('--door='))?.slice(7);
const entrances = doorArg ? [{ osm: Number(doorArg.split(':')[0]), type: doorArg.split(':')[1] }] : undefined;
const views = [
  ['den', [x, null, z], [x + 30, 20, z]],
  ['strechy', [x, 85, z], [x + 30, 18, z]],
  ['dalky', [x - 500, 180, z], [x, 20, z]],
  ['letadlo', [x, 320, z], [x, 0, z]],
  ['hranice', [edge - 10, null, z], [edge + 15, 18, z]],
];

await checkIprBuildingBatch({
  label: `p10-n08-${selected.name}`, tile: selected.tile, previous: [], views,
  // Pěší trasa překročí východní hranici dlaždice a vrátí se.
  routes: process.argv.includes('--no-walk') ? [] : [[[edge - 8, walkZ], [edge + 8, walkZ]]],
  entrances,
  inspect: async page => page.evaluate(async ({ key, skipLoad }) => {
    const g = window.game;
    const catalog = await import('/src/data/iprCatalogParts.json');
    const tile = g.buildings.tiles.get(key);
    const [tx, tz] = key.split(',').map(Number);
    const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      value => value.toString(16).padStart(2, '0')).join('');
    const { unpackTerrain, unpackWorld } = await import('/src/data/worldCodec.mjs');
    const terrain = await unpackTerrain(await (await fetch('/data/terrain.bin')).arrayBuffer());
    const osm = await unpackWorld(await (await fetch(`/data/world/t_${tx}_${tz}.bin`)).arrayBuffer());
    let loaded;
    if (!skipLoad) {
      const { buildingIprLoader } = await import('/src/data/ipr3d.ts');
      loaded = await buildingIprLoader('/data/', g.terrain.waterLevelAsl, await sha(terrain))
        (tx, tz, async () => sha(osm));
    }
    const edge = (tx + 1) * 500, routes = [];
    for (let z = tz * 500 + 12; z <= (tz + 1) * 500 - 12; z += 4) {
      let clear = true;
      for (let x = edge - 8; x <= edge + 8; x += 0.5) {
        if (!g.collision.freeSpot(x, z, .35, 0)) { clear = false; break; }
      }
      if (clear) routes.push(Math.round(z * 10) / 10);
    }
    return {
      catalogPart: catalog.default[`t_${key.replace(',', '_')}.bin`], directLoad: loaded?.size, clearCrossingZ: routes.slice(0, 10),
      quality: g.settings.quality, roofDetail: g.settings.roofDetail,
      stats: g.world.stats, iprQueue: [...g.world.iprQueue.keys()],
      tileMeshes: tile?.meshes.map(mesh => mesh.geometry.index.count / 3),
      detailStarts: tile?.details.map(detail => detail.start / 3),
      lod: g.buildings.lodTiles.find(row => row.key === key)?.count,
    };
  }, { key: `${tx},${tz}`, skipLoad: mode === 'chybi' || mode === 'main' }),
});
