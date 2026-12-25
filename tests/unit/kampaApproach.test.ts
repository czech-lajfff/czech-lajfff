import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildRoadTile, KIND } from '../../src/roads/roadGeometry';
import { kampaCuts, kampaWallCut } from '../../src/roads/kampaApproach';

const tile = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(-2, 0)}`, import.meta.url)));
const geo = buildRoadTile({
  rect: { minX: -1000, minZ: 0, maxX: -500, maxZ: 500 }, roads: tile.roads, rails: [], way: () => undefined,
  junctions: new Map(), crossings: [], stops: [], height: () => 0,
});

/** nakreslená vozovka přesně v bodě (x, z) */
function drawn(x: number, z: number, kinds = [KIND.carriage, KIND.nonAsphalt, KIND.zebra]): boolean {
  return geo.some(g => {
    if (!g) return false;
    for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => g.index[i + k]);
      const kind = g.road[a * 4 + 3] >> 8;
      if (!kinds.includes(kind)) continue;
      const side = (p: number, q: number) => (g.position[q * 3] - g.position[p * 3]) * (z - g.position[p * 3 + 2]) - (g.position[q * 3 + 2] - g.position[p * 3 + 2]) * (x - g.position[p * 3]);
      const s = [side(a, b), side(b, c), side(c, a)];
      if (s.every(v => v > 0) || s.every(v => v < 0)) return true;
    }
    return false;
  });
}

describe('ulice u mostku na Kampu', () => {
  it('nekreslí se přes vozovku mostku a jeho předpolí ani přes přechod', () => {
    for (const cut of kampaCuts(tile.roads)) for (const u of [0.03, 0.25, 0.5, 0.75, 0.97]) for (const v of [0.03, 0.35, 0.65, 0.97]) {
      const [a, b, c, d] = cut, at = (k: 0 | 1) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v;
      expect(drawn(at(0), at(1)), `${at(0)}, ${at(1)}`).toBe(false);
    }
  });
  it('navazuje hned za domluvenými konci v celé šířce', () => {
    // osa směřuje k severozápadu; bod 20 cm za koncem, uprostřed a 2,5 m do stran
    const ux = -0.4161, uz = -0.9093;
    for (const [x, z, out] of [[-942.15, 30.11, 1], [-930.25, 56.09, -1]] as const) for (const n of [-2.5, 0, 2.5]) {
      expect(drawn(x + 0.2 * out * ux - n * uz, z + 0.2 * out * uz + n * ux), `${x}, ${z}, ${n}`).toBe(true);
    }
  });
  it('schody a pěšina u Čertovky končí u koruny zdi', () => {
    // hrana koryta (−971,5; 69,4) – (−949,3; 43,3), normála na souš
    const nx = -0.7617, nz = -0.6479, dx = 0.6479, dz = -0.7617, end = Math.hypot(22.2, 26.1);
    let land = 0;
    for (let s = end - 12; s < end; s += 0.25) for (const n of [-1.2, -0.8, -0.3, 0.1, 0.35, 0.6, 1]) {
      const over = drawn(-971.5 + s * dx + n * nx, 69.4 + s * dz + n * nz, [KIND.footway]);
      if (n < 0.4) expect(over, `${s}, ${n}`).toBe(false); else if (over) land++;
    }
    expect(land).toBeGreaterThan(10);
  });
  it('v jiné dlaždici nic neřeže', () => expect(kampaCuts([{ id: 1 }])).toEqual([]));
  it('zeď řeže jen dlaždici se schody', () => expect(kampaWallCut([{ id: 1 }])).toBeNull());
});
