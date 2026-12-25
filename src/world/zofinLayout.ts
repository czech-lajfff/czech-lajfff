// Osy podle hlavního sálu (OSM 456787738): +x k Masarykovu nábřeží, +z k zahradě.
import type { TowerSite } from './landmarkRules';

export const ZOFIN: TowerSite = {
  key: 'zofin', name: 'Palác Žofín', ref: 456787738, c: [-604.25, 944.4], a: -0.055, w: 32, d: 22.6,
  ids: [7649966, 456787738, 488200450, 1369596079, 1369596080, 1369596081, 1369596082], noProxy: true,
};

export const TERRACE = { left: -15.85, right: 16.15, back: 17.6, front: 23.5, height: 4.3 } as const;
// Dvě krátká ramena od dveří k terase, nikoli od terasy do zahrady.
export const STAIRS = { centers: [-8.9, 4.55], halfWidth: 0.81, end: 19.31, steps: 5, rise: 0.7 } as const;

export function zofinLocal(x: number, z: number): [number, number] {
  const dx = x - ZOFIN.c[0], dz = z - ZOFIN.c[1];
  return [dx * C + dz * S, dz * C - dx * S];
}

export function zofinWorld(x: number, z: number): [number, number] {
  return [ZOFIN.c[0] + x * C - z * S, ZOFIN.c[1] + x * S + z * C];
}

const C = Math.cos(ZOFIN.a), S = Math.sin(ZOFIN.a);

/** Pochůzná deska a plynulý kolizní sklon pod vykreslenými stupni. */
export function zofinTerraceFloor(x: number, z: number, top: number): number | undefined {
  if (z < TERRACE.back || z > TERRACE.front || x < TERRACE.left || x > TERRACE.right) return undefined;
  if (z < STAIRS.end && STAIRS.centers.some(center => Math.abs(x - center) <= STAIRS.halfWidth)) {
    return top + STAIRS.rise * (STAIRS.end - z) / (STAIRS.end - TERRACE.back);
  }
  return top;
}

/** Nízký palác z uličních pohledů dál kryje nábřeží a okolní bloky; z výšky se uplatní běžný LOD. */
export function zofinInView(x: number, y: number, z: number, wasHidden: boolean): boolean {
  const reach = wasHidden ? 930 : 960;
  return y >= (wasHidden ? 42 : 38) || (x - ZOFIN.c[0]) ** 2 + (z - ZOFIN.c[1]) ** 2 <= reach * reach;
}
