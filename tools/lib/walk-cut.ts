// Dlažba a trávník mezi ulicí a souběžnou pěšinou (bankWall.ts, `walk`) leží v úrovni ulice: kde je tam zem výš,
// terén se nekreslí stejně jako pod vozovkou (streetCut.ts).
import { existsSync, readFileSync } from 'node:fs';
import type { BankPiece } from '../../src/roads/bankWall';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { TerrainData, TransitData } from '../../src/data/types';
import { surfaceHeight } from '../../src/world/heightfield';
import { levelStreetGround, streetHeights, STREET_LEVELS } from '../../src/world/streetLevels';
import { fitTileRoads, isEdgeRail, type RoadIndex } from '../../src/roads/workerRoads';
import { curveTracks } from '../../src/roads/trackCurve';
import { edgeTileKeys } from '../../src/roads/walkGauge';
import { tramTileKeys } from '../../src/transit/tramClearance';
import { streetCover } from './street-cover';
import { cutBit, cutMask, CUT_BLOCK, type CutMask } from '../../src/world/streetCut';

const DIR = 'public/data/world/', T = 500;

/** uzly masky [x, z, …] po metru */
export function maskNodes(c: CutMask | null): number[] {
  const out: number[] = [];
  if (c) for (let k = 0; k < c.index.length; k++) if (c.index[k]) {
    const x = (k % c.bx) * CUT_BLOCK, z = Math.floor(k / c.bx) * CUT_BLOCK;
    for (let j = z; j < z + CUT_BLOCK; j++) for (let i = x; i < x + CUT_BLOCK; i++) if (cutBit(c, i, j)) out.push(c.x0 + i, c.z0 + j);
  }
  return out;
}
/**
 * Uzly, které musí do masky přibýt, aby zem z plochy mezi ulicí a pěšinou nikde nevyčnívala. Terén se nekreslí tam, kde
 * je lineárně čtená maska nad 0,5 (`inStreetCut`): v každém takovém bodě plochy se berou nejbližší rohy, dokud to neplatí.
 */
export function walkNodes(pieces: readonly BankPiece[], land: (x: number, z: number) => number, cut: CutMask | null): number[] {
  const on = new Set<string>(), out: number[] = [], base = maskNodes(cut);
  for (let k = 0; k < base.length; k += 2) on.add(`${base[k]},${base[k + 1]}`);
  for (const { ax, az, bx, bz, walk } of pieces) if (walk) {
    for (let t = 0; t <= 1.001; t += 0.05) for (let u = 0; u <= 1.001; u += 0.1) {
      // bod plochy: `t` podél ulice, `u` od kraje vozovky k pěšině
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t, x = px + (walk.ax + (walk.bx - walk.ax) * t - px) * u, z = pz + (walk.az + (walk.bz - walk.az) * t - pz) * u;
      if (land(x, z) <= walk.y + (walk.yB - walk.y) * t + 0.01) continue;
      const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j;
      const corners = [[i, j, (1 - a) * (1 - b)], [i + 1, j, a * (1 - b)], [i, j + 1, (1 - a) * b], [i + 1, j + 1, a * b]].sort((p, q) => q[2] - p[2]);
      let sum = corners.reduce((v, [c, d, w]) => v + (on.has(`${c},${d}`) ? w : 0), 0);
      for (const [c, d, w] of corners) if (sum <= 0.5 && !on.has(`${c},${d}`)) { on.add(`${c},${d}`); out.push(c, d); sum += w; }
    }
  }
  return out;
}
/** maska rozšířená o uzly `add`; nic z ní neubude */
export function addToCut(c: CutMask | null, add: readonly number[]): { cut: CutMask | null; added: number[] } {
  const all = maskNodes(c), has = new Set<string>(), added: number[] = [];
  for (let k = 0; k < all.length; k += 2) has.add(`${all[k]},${all[k + 1]}`);
  for (let k = 0; k < add.length; k += 2) if (!has.has(`${add[k]},${add[k + 1]}`)) { has.add(`${add[k]},${add[k + 1]}`); added.push(add[k], add[k + 1]); }
  return { cut: cutMask([...all, ...added]), added };
}

const tile = (tx: number, tz: number) => {
  const file = DIR + tileFile(tx, tz);
  return existsSync(file) ? decodeTile(readFileSync(file)) : null;
};
/** dlaždice s tramvají podle tras GTFS, stejně jako worker světa */
let tramTiles: Set<string> | undefined;
function tramKeys(): Set<string> {
  const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
  return tramTiles ??= new Set(tramTileKeys(routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape))));
}

/**
 * Díly dlažby k pěšině tak, jak je postaví hra: dlaždice projde stejnými úpravami a silnice staví `RoadIndex.build`
 * s týmiž kolejemi sousedů jako worker světa. Jen dlaždice se srovnanou ulicí.
 */
export function cityWalkPieces(tiles: readonly (readonly [number, number])[], terrain: TerrainData, index: RoadIndex): BankPiece[] {
  const out: BankPiece[] = [];
  for (const [tx, tz] of tiles) {
    if (!streetHeights(terrain, { minX: tx * T, minZ: tz * T, maxX: (tx + 1) * T, maxZ: (tz + 1) * T })) continue;
    const t = tile(tx, tz);
    if (!t) continue;
    fitTileRoads(t);
    t.rails = curveTracks(t.rails);
    const beside = edgeTileKeys(t.roads, tx, tz, T).filter((key) => tramKeys().has(key)).flatMap((key) => {
      const [x, z] = key.split(',').map(Number), other = tile(x, z);
      return other ? curveTracks(other.rails).filter(isEdgeRail) : [];
    });
    index.build(t, terrain, undefined, beside, out);
  }
  return out;
}

/**
 * Uzly, které dlažba k pěšině v daných dlaždicích přidá do masky. Díl vzniká jen u vynechaného terénu, takže rozšířená
 * maska může přinést další díly: opakuje se, dokud přibývají uzly. Jinak by hra dláždila i tam, kde generátor nevyřízl.
 */
export function cityWalkNodes(tiles: readonly (readonly [number, number])[], terrain: TerrainData, index: RoadIndex): number[] {
  const out: number[] = [], land = (x: number, z: number) => surfaceHeight({ ...terrain, cut: undefined }, x, z);
  let cut = terrain.cut;
  for (let pass = 0; pass < 6; pass++) {
    const add = walkNodes(cityWalkPieces(tiles, { ...terrain, cut }, index), land, cut ?? null);
    if (!add.length) return out;
    out.push(...add);
    cut = { ...cut!, ...addToCut(cut ?? null, add).cut! };
  }
  throw Error('maska pod dlažbou k pěšině se neustálila');
}

/**
 * Záplaty (jako v build-street-levels.ts) tam, kde v nové masce nic nakresleno není: okraj plochy k pěšině, který maska
 * přesáhla o půl metru. `terrain` je zem před srovnáním ulic, `levels` musí mít i novou masku.
 */
export function walkPatches(terrain: TerrainData, levels: typeof STREET_LEVELS, index: RoadIndex): number[] {
  const t: TerrainData = { ...terrain, cut: undefined, heights: Float32Array.from(terrain.heights) };
  Object.assign(STREET_LEVELS, levels); levelStreetGround(t, STREET_LEVELS);
  return streetCover(t, index).holes.flatMap((h) => [Math.round(h.x * 2 - 0.5), Math.round(h.z * 2 - 0.5), Math.round(h.y * 100), h.kind]);
}
