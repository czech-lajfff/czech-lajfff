import type { BaseData, TileData } from '../../src/data/types';

export interface Area { minX: number; minZ: number; maxX: number; maxZ: number }

const near = (area: Area, reach: number) => ({ p }: { p: ArrayLike<number> }) => {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) {
    minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]);
    minZ = Math.min(minZ, p[i + 1]); maxZ = Math.max(maxZ, p[i + 1]);
  }
  return minX <= area.maxX + reach && maxX >= area.minX - reach && minZ <= area.maxZ + reach && maxZ >= area.minZ - reach;
};

/** Základní vrstva světa jen s mosty, kolejemi na mostech a vodou, jejichž obálka zasahuje do 200 m od zkoušeného místa.
 * Mosty celé Prahy staví Bridges v CI kolem 5 s, okolí jednoho místa desetinu. Do 200 m patří i navazující úseky,
 * podle kterých most pozná volný konec a nájezd, takže tvar mostů ve zkoušené oblasti zůstává stejný jako ve hře. */
export function worldNear(world: BaseData, area: Area, reach = 200): BaseData {
  const close = near(area, reach);
  return { ...world, water: world.water.filter(close), bridges: world.bridges.filter(close), bridgeRails: world.bridgeRails.filter(close) };
}

/** Dlaždice jen se silnicemi a kolejemi do `reach` od zkoušeného místa; celou dlaždici centra staví RoadIndex v CI kolem 4 s. */
export function tileNear(tile: TileData, x: number, z: number, reach = 100): TileData {
  const close = near({ minX: x, minZ: z, maxX: x, maxZ: z }, reach);
  return { ...tile, roads: tile.roads.filter(close), rails: tile.rails.filter(close) };
}

/** Obálka bodů zapsaných za sebou jako x, z. */
export function areaOf(points: Iterable<number>): Area {
  const p = [...points], xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
  return { minX: Math.min(...xs), minZ: Math.min(...zs), maxX: Math.max(...xs), maxZ: Math.max(...zs) };
}
