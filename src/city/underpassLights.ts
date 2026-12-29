import data from '../data/underpassLights.json';
import type { Terrain } from '../world/Terrain';

// Vějíře oříznuté o stěny, vodu a okraj mostovky připravuje tests/dev/underpass-lights.ts.
// Jeden znak na směr po půlmetru. Bez příznaku halo nevznikne další kresba.
const tiles: Record<string, (typeof data)[keyof typeof data]> = data;
export const hasUnderpassLights = (key: string) => Object.hasOwn(tiles, key);

export function underpassLights(key: string, terrain: Pick<Terrain, 'heightAt'>) {
  return tiles[key]?.map(({ x, z, h, fan }) => ({
    x, z, y: terrain.heightAt(x, z), h, power: 0.19,
    fan: new Float32Array(Array.from(fan, ch => (ch.charCodeAt(0) - 65) * 0.5)),
  })) ?? [];
}
