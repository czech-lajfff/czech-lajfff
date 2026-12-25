// Vánoční trh, kluziště a pouť proti stánkům, košům a lavičkám ve skutečných datech: nic se s dočasnou plochou nekříží.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FURN_FOOT } from '../../src/city/furnitureFoot';
import type { FurnKind } from '../../src/city/furnitureModels';
import { squareFurniture } from '../../src/city/squareFurniture';
import { decodeTile, FURN_KINDS, tileFile, tileOf } from '../../src/data/worldCodec.mjs';
import { osmFurniture, placeProps, PROP_SPECS } from '../../src/physics/propLogic';
import { inFootprint, temporaryFootprints, temporarySiteAt } from '../../src/world/temporarySites';

type Quad = [number, number][];
const quad = (x: number, z: number, h: number, hx: number, hz: number): Quad => {
  const c = Math.cos(h), s = Math.sin(h);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) => [x + u * hx * c + v * hz * s, z - u * hx * s + v * hz * c]);
};
/** překrývají se dva natočené obdélníky? */
const overlap = (a: Quad, b: Quad) => [a, b].every((q) => q.every((p, i) => {
  const n = q[(i + 1) % 4], nx = n[1] - p[1], nz = p[0] - n[0], span = (r: Quad) => { const v = r.map(([x, z]) => x * nx + z * nz); return [Math.min(...v), Math.max(...v)]; };
  const [a0, a1] = span(a), [b0, b1] = span(b);
  return a1 > b0 && b1 > a0;
}));

const sites = temporaryFootprints(), tiles = new Map<string, [number, number]>();
for (const f of sites) for (const dx of [-25, 0, 25]) for (const dz of [-25, 0, 25]) { const t = tileOf(f.x + dx, f.z + dz); tiles.set(t.join(), t); }
const data = [...tiles.values()].map(([tx, tz]) => ({ tx, tz, t: decodeTile(readFileSync(`public/data/world/${tileFile(tx, tz)}`)) }));

describe('dočasné plochy a předměty ve městě', () => {
  it('stánky, koše a lavičky hry stojí mimo stánky trhu, kluziště i pouť', () => {
    let count = 0;
    for (const { tx, tz, t } of data) {
      const rect = { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 };
      for (const p of placeProps(tx, tz, rect, t.roads, t.pois, t.areas, 140, osmFurniture(t.furn), t.furn)) {
        count++;
        expect(sites.find((f) => inFootprint(f, p.x, p.z, PROP_SPECS[p.kind].radius))?.name, `${p.kind} ${p.x.toFixed(1)};${p.z.toFixed(1)}`).toBeUndefined();
      }
    }
    expect(count).toBeGreaterThan(200);
  });
  it('mobiliář z OSM, který do dočasné plochy zasahuje, se po dobu akce skryje', () => {
    const hidden: string[] = [];
    for (const { t } of data) {
      const furn = squareFurniture(t);
      if (furn) for (let i = 0; i < furn.length; i += 4) {
        const [x, z, k, h] = furn.subarray(i, i + 4), kind = FURN_KINDS[k] as FurnKind, [hx, hz] = FURN_FOOT[kind].map((v) => Math.max(v, 0.05));
        const hit = sites.find((f) => f.round ? inFootprint(f, x, z, Math.max(hx, hz)) : overlap(quad(x, z, h, hx, hz), quad(f.x, f.z, f.heading, f.hw, f.hl)));
        if (!hit) continue;
        expect(temporarySiteAt(x, z, 0.3), `${kind} ${x.toFixed(1)};${z.toFixed(1)} v ${hit.name}`).not.toBeNull();
        hidden.push(`${hit.name} ${kind}`);
      }
    }
    expect(hidden.sort()).toEqual(['market-stall-12 bench', 'market-stall-12 waste_basket']);
  });
});
