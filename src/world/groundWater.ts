import { bankPaintHeight } from './vysehradBank';
// Hladiny pro texturu země: tytéž úseky Vltavy jako pro hladinu ve hře, ostatní vodní plochy
// na jejich vlastní kótě z terénu. Výsledek je vzorkovací rastr, aby malování textur nemělo
// smyčku přes všechny vodní polygony pro každý pixel.
import type { AreaRec, TerrainData } from '../data/types';
import { pointInRing } from '../core/util';
import { sampleHeight, surfaceHeight, waterLevelOf } from './heightfield';
import { RiverMask, type RiverData } from './river';
import { STREAM_ABOVE, streamLevel } from './streamLevel';
import { rasterRings } from './riverPools.mjs';
import { SparseRaster } from './sparseRaster.mjs';

export interface GroundWaterSampler {
  heightAt(x: number, z: number): number;
  waterLevelAt(x: number, z: number): number | undefined;
  /** Potok, nebo země u řeky pod její hladinou, i za obrysem z mapy: voda tam sahá až k terénu. */
  sunk(x: number, z: number): boolean;
  /** hladina řeky do asi 20 m od místa na souši; dál `undefined` */
  riverLevelNear(x: number, z: number): number | undefined;
}

export type WaterRect = { minX: number; minZ: number; maxX: number; maxZ: number };

/**
 * Vytvoří statické hladiny vodních ploch pro texturu země. Vltava se řídí `RiverMask.levelAt`
 * (včetně samostatných zdrží na obou stranách jezů); rybníky, tůně, komory mimo označený tok a díry
 * v ostrovech respektují vlastní obrysy. Dynamické přelévání komor nemění podkladovou mapu.
 */
export function groundWaterSampler(
  areas: AreaRec[], terrain: TerrainData, bbox: WaterRect, riverData: RiverData | null,
  /** výšky pro hladiny rybníků, když se terén po načtení upravil (canal.ts) */ before?: (x: number, z: number) => number,
): GroundWaterSampler {
  const water = areas.filter(a => a.k === 'water');
  const ringBox = (p: ArrayLike<number>) => {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < p.length; i += 2) { minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minZ = Math.min(minZ, p[i + 1]); maxZ = Math.max(maxZ, p[i + 1]); }
    return { minX, minZ, maxX, maxZ };
  };
  const holes = water.flatMap(a => a.holes ?? []).map(p => ({ p, ...ringBox(p) }));
  // číselný klíč: `waterLevelAt` se ptá za každý pixel vody a řetězec by se alokoval pokaždé
  const HOLE_CELL = 64, holeBuckets = new Map<number, typeof holes>(), holeKey = (ix: number, iz: number) => ix * 65536 + iz;
  for (const hole of holes) for (let ix = Math.floor(hole.minX / HOLE_CELL); ix <= Math.floor(hole.maxX / HOLE_CELL); ix++)
    for (let iz = Math.floor(hole.minZ / HOLE_CELL); iz <= Math.floor(hole.maxZ / HOLE_CELL); iz++) {
      const key = holeKey(ix, iz), bucket = holeBuckets.get(key) ?? [];
      bucket.push(hole);
      holeBuckets.set(key, bucket);
    }
  const levels = new Map(water.map(a => [a, waterLevelOf(a, terrain, !riverData, before)]));
  const river = new RiverMask(water, riverData, bbox, water.filter(a => levels.get(a) === 0));
  const cell = riverData?.cell || 4;
  const grid = riverData?.bbox ?? bbox;
  const nx = Math.ceil((grid.maxX - grid.minX) / cell), nz = Math.ceil((grid.maxZ - grid.minZ) / cell);
  const NO_WATER = -32768;
  // Potok sleduje terén: buňka 4 m by ve svahu dala na okraji hladinu vedle, proto se počítá až v dotazovaném bodě.
  const STREAM = 32767, levelOf = (v: number, x: number, z: number) => v === STREAM ? sampleHeight(terrain, x, z) + STREAM_ABOVE : v / 100;
  // Hladina rybníka může končit na +0,25 m; setiny zachovají i tento údaj a int16 zabere polovinu Float32 rastru.
  const sampled = new SparseRaster(nx, nz, Int16Array, NO_WATER);
  for (const area of water) {
    const level = levels.get(area) ?? 0, slope = streamLevel(area, terrain);
    rasterRings([area.p, ...(area.holes ?? [])], grid, cell, nx, nz, i => {
      const x = grid.minX + ((i % nx) + 0.5) * cell;
      const z = grid.minZ + (Math.floor(i / nx) + 0.5) * cell;
      const pool = river.pool(x, z);
      sampled.set(i, pool ? Math.round(river.levelAt(x, z) * 100) : slope ? STREAM : Math.round(level * 100));
    });
  }
  sampled.trim();
  // rastr po 4 m úzký potok místy vynechá, pro stromy proto platí přesný obrys
  const streams = water.filter(a => streamLevel(a, terrain)).map(({ p }) => ({ p, box: ringBox(p) }));
  return {
    // Kosárkovo nábřeží a navazující břehy. Mezi rohy desetimetrové buňky
    // může být bilineární výška přes metr pod viditelným trojúhelníkem.
    // Barvu dna určuje kresba, pohyb a hladina dál používají vlastní výšky.
    heightAt: (x, z) => bankPaintHeight(x, z,
      x >= -700 && x <= -490 && z >= -560 && z <= -280
        ? surfaceHeight(terrain, x, z) : sampleHeight(terrain, x, z)),
    sunk: (x, z) => {
      if (streams.some(({ p, box: b }) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && pointInRing(x, z, p))) return true;
      const pool = river.pool(x, z) || river.poolNear(x, z, 3);
      return !!pool && sampleHeight(terrain, x, z) < river.levelAt(x, z, pool) - 0.1;
    },
    riverLevelNear: (x, z) => {
      const pool = river.pool(x, z) || river.poolNear(x, z, Math.ceil(20 / cell));
      return pool ? river.levelAt(x, z, pool) : undefined;
    },
    waterLevelAt: (x, z) => {
      // Ostrovy a jiné díry v ploše vody nesmějí převzít hladinu sousedního toku.
      if (holeBuckets.get(holeKey(Math.floor(x / HOLE_CELL), Math.floor(z / HOLE_CELL)))?.some(h => x >= h.minX && x <= h.maxX && z >= h.minZ && z <= h.maxZ && pointInRing(x, z, h.p))) return undefined;
      const pool = river.pool(x, z) || river.poolNear(x, z, 1);
      if (pool) return river.levelAt(x, z, pool);
      const ix = Math.floor((x - grid.minX) / cell), iz = Math.floor((z - grid.minZ) / cell);
      if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) return undefined;
      const level = sampled.at(ix, iz);
      if (level !== NO_WATER) return levelOf(level, x, z);
      // Zjednodušený přehled vody může ležet o buňku vedle přesné plochy. Hladinu převezmeme
      // jen z bezprostředního okolí; kresba ji stejně ořízne proti výšce terénu.
      for (let r = 1; r <= 2; r++) {
        let nearest = Number.NaN, distance = Infinity;
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const xx = ix + dx, zz = iz + dz;
          if (xx < 0 || zz < 0 || xx >= nx || zz >= nz) continue;
          const candidate = sampled.at(xx, zz), d = dx * dx + dz * dz;
          if (candidate !== NO_WATER && d < distance) { nearest = levelOf(candidate, x, z); distance = d; }
        }
        if (Number.isFinite(nearest)) return nearest;
      }
      return undefined;
    },
  };
}

/** Mělčina, pod kterou je vidět dno: namaluje se mokrý povrch místa, ne modrá voda (m). */
export const SHALLOW = 0.15;
/** Nad hladinou se z vody stává mokrý břeh, výše zůstává okolní povrch. */
export const WET_BANK_HEIGHT = 0.7;
export function isWetBank(ground: number, waterLevel: number): boolean {
  return ground > waterLevel && ground <= waterLevel + WET_BANK_HEIGHT;
}
