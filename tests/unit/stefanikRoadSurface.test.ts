import { readFileSync } from 'node:fs';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { cross, type Point } from '../../src/roads/platformProfile';
import * as geometry from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { sampleHeight } from '../../src/world/heightfield';
import { stefanikAxis as axis, stefanikProfile } from '../../src/world/stefanikProfile';
import { streetField } from '../../src/world/streetLevels';
import { stefanikRailHeads, stefanikRoadSurface, stefanikSurfaceFaces, stefanikSurfaceIds } from '../../src/world/stefanikRoadSurface';

const base = decodeBase(readFileSync('public/data/world/base.bin'));
const grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
const tile = decodeTile(readFileSync('public/data/world/t_0_-2.bin'));
const street = streetField(grid, { minX: 280, minZ: -930, maxX: 490, maxZ: -570 });
const { deckAt } = stefanikProfile({ waterLevelAsl: grid.waterLevelAsl, heightAt: (x, z) => sampleHeight(street, x, z) });
function fixture() {
  const index = RoadIndex.decode(new Uint8Array(readFileSync('public/data/roads.bin')).buffer);
  const spy = vi.spyOn(geometry, 'buildRoadTile');
  try {
    const original = index.build(tile, grid);
    return { original, input: spy.mock.calls[0][0] };
  } finally {
    spy.mockRestore();
  }
}
const { original, input } = fixture();
const { surface, ground } = stefanikRoadSurface(input);

// Porovnat skutečné kreslené trojúhelníky (ne pouze nepozměněná ID v datech).
/** `skip`: bez zídek, výplně a dlážděného okraje, který zídku v nízkém svahu nahrazuje: ty závisí i na sousedních cestách */
function triangles(list: typeof original, skip: readonly number[] = []) {
  const keys = new Set<string>();
  for (const g of list) {
    if (!g) continue;
    for (let i = 0; i < g.index.length; i += 3) {
      const code = g.road[4 * g.index[i] + 3], kind = (code >> 8) & 15;
      if (skip.includes(kind) || skip.length && kind === geometry.KIND.sidewalk && (code & 7) === geometry.BANK_EDGE) continue;
      keys.add([0, 1, 2].map(j => {
        const k = g.index[i+j];
        return [g.position.slice(3*k, 3*k+3), g.color.slice(3*k, 3*k+3), g.road.slice(4*k, 4*k+4), g.lane[k], g.mask[k]];
      }).join('/'));
    }
  }
  return keys;
}

// Mimo desku kreslí hlavu shader v |aRoad.x| = 0,7175.
// Protnout hrany ořezu se stejnou izolinií v atributech.
function workerJoint(p: Point, signed: (p: Point) => number) {
  let gap = Infinity, step = Infinity;
  for (const g of ground) {
    if (!g) continue;
    const xy = (v: number): Point => [g.position[3 * v], g.position[3 * v + 2]];
    for (let k = 0; k < g.index.length; k += 3) {
      if (g.road[g.index[k] * 4 + 3] >> 8 !== geometry.KIND.tram) continue;
      for (let m = 0; m < 3; m++) {
        const a = g.index[k + m], b = g.index[k + (m + 1) % 3];
        if (Math.max(Math.abs(signed(xy(a))), Math.abs(signed(xy(b)))) > 0.0001) continue;
        for (const u of [-0.7175, 0.7175]) {
          const f = (u - g.road[a * 4]) / (g.road[b * 4] - g.road[a * 4]);
          if (!(f >= 0 && f <= 1)) continue;
          const at = (c: number) => g.position[3 * a + c] * (1 - f) + g.position[3 * b + c] * f;
          const d = Math.hypot(at(0) - p[0], at(2) - p[1]);
          if (d < gap) {
            gap = d;
            step = Math.abs(at(1) - deckAt(...p)! - 0.04);
          }
        }
      }
    }
  }
  return { gap, step };
}

describe('Štefánikův most – kryt líce bez úpravy společné sítě', () => {
  it('uzavře spáru mezi jízdními pásy a naváže dlažbu na chodník', () => {
    const heightAt = (x: number, z: number, kind: number) => {
      let height = -Infinity;
      for (const g of ground) if (g) for (let i = 0; i < g.index.length; i += 3) {
        const [a, b, c] = g.index.subarray(i, i + 3);
        if (g.road[4 * a + 3] >> 8 !== kind) continue;
        const xy = (v: number): Point => [g.position[3 * v], g.position[3 * v + 2]];
        const u = xy(a), v = xy(b), w = xy(c), p: Point = [x, z];
        const area = cross(u, v, w);
        if (Math.abs(area) < 1e-8) continue;
        const bv = cross(u, p, w) / area, bw = cross(u, v, p) / area, ba = 1 - bv - bw;
        if (Math.min(ba, bv, bw) >= -1e-5) {
          height = Math.max(height, ba * g.position[3 * a + 1] + bv * g.position[3 * b + 1] + bw * g.position[3 * c + 1]);
        }
      }
      return height;
    };
    for (const [x, z] of [[282, -863.02], [286, -862.98], [290, -862.72]]) {
      const patch = heightAt(x, z, geometry.KIND.carriage);
      expect(patch).toBeGreaterThan(10);
      expect(patch).toBeLessThan(heightAt(x, -864.15, geometry.KIND.carriage));
    }
    for (const [x, inner, outer] of [
      [248, -861.2, -858.84], [258, -860.98, -859.0], [261.9, -860.9, -859.0],
      [264, -860.85, -858.90], [272, -860.52, -858.70], [286, -859.93, -858.63], [298, -859.83, -858.86],
    ]) {
      const verge = heightAt(x, inner, geometry.KIND.footway);
      const walk = heightAt(x, outer, geometry.KIND.footway);
      expect(Number.isFinite(verge) && Number.isFinite(walk), `dlažba v řezu x=${x}`).toBe(true);
      expect(Math.abs(verge - walk) / (outer - inner)).toBeLessThanOrEqual(0.08);
    }

    const asphalt = heightAt(286, -860.3, geometry.KIND.carriage);
    const verge = heightAt(286, -859.5, geometry.KIND.footway);
    const banks = original.find(g => g?.banks)?.banks ?? [];
    let wall: { lower: number; upper: number } | undefined;
    let guardTop = -Infinity;
    let westGuardTop = -Infinity;
    for (let i = 0; i + 6 < banks.length; i += 7) {
      if (banks[i] === 264 && banks[i + 1] > -860.84 && banks[i + 1] < -860.78) guardTop = banks[i + 5];
      if (banks[i] === 250 && banks[i + 1] > -861.2 && banks[i + 1] < -861.1) westGuardTop = banks[i + 5];
      if (banks[i] === 286 && banks[i + 1] > -860 && banks[i + 1] < -859.8) {
        wall = { lower: banks[i + 4], upper: banks[i + 5] };
      }
    }
    expect(wall).toBeDefined();
    expect(wall!.lower).toBeLessThan(verge);
    expect(Math.abs(wall!.upper - asphalt)).toBeLessThan(0.05);
    expect(guardTop).toBeGreaterThan(heightAt(264, -861, geometry.KIND.carriage) + 1);
    expect(westGuardTop).toBeGreaterThan(heightAt(250, -861.2, geometry.KIND.carriage) + 1);

    // Původní přesah boku vozovky leží uvnitř pěšího pásu. Jeho líc končí pod povrchem chodníku.
    let oldWallTop = -Infinity;
    for (const g of ground) if (g) for (let k = 0; k < g.position.length; k += 3) {
      const [x, y, z] = g.position.subarray(k, k + 3);
      const attr = (k / 3) * 4;
      if (x > 246.1 && x < 262 && z > -858.8 && z < -858.3 && (g.road[attr + 3] >> 8) === geometry.KIND.curb
        && g.road[attr + 2] > 3.8) oldWallTop = Math.max(oldWallTop, y);
    }
    expect(Number.isFinite(oldWallTop)).toBe(true);
    expect(oldWallTop).toBeLessThan(heightAt(250, -858.6, geometry.KIND.footway));
  });

  it('ověřuje všech 23 os včetně šesti mostních tratí a nepočítá obslužné pásy dvakrát', () => {
    const ids = stefanikSurfaceIds(base);
    expect(ids.size).toBe(23);
    expect(base.bridgeRails.filter(r => ids.has(r.id))).toHaveLength(6);
    expect(base.bridges.filter(r => ids.has(r.id) && r.name === 'Štefánikův most')).toHaveLength(6);
    expect(surface.asphalt).toHaveLength(6 + 27 + 20 + 1);
    expect(surface.zebras).toHaveLength(8);
    expect(surface.rails).toHaveLength(40);
    expect(surface.paint).toHaveLength(46);
    expect(surface.lanes).toHaveLength(10);
  });

  it('při jiné dlaždici, chybějící ose, změně šířky, patra či stopčáry nevrátí částečný návrh', () => {
    expect(() => stefanikSurfaceIds({ ...base, bridges: base.bridges.filter(r => r.id !== 144075031) })).toThrow(/osy/);
    expect(() => stefanikRoadSurface({ ...input, rect: { ...input.rect, minX: 500 } })).toThrow(/dlaždice/);
    expect(() => stefanikRoadSurface({ ...input, roads: input.roads.map(r => r.id === 905486581 ? { ...r, w: 7 } : r) })).toThrow(/osy/);
    expect(() => stefanikRoadSurface({ ...input, rails: input.rails.map(r => r.id === 416051005 ? { ...r, tunnel: 1 } : r) })).toThrow(/osy/);
    expect(() => stefanikRoadSurface({ ...input, stops: [] })).toThrow(/značení/);
  });

  it('nepřenese na líc spodní patro ani nezmění jeho atributy ve workeru', () => {
    const before = triangles(original), after = triangles(ground);
    for (const id of [141493831, 106516483, 22897804, 106516486, 141493845]) {
      const roads = input.roads.filter(r => r.id === id);
      expect(roads).toHaveLength(1);
      expect(surface.asphalt.some(l => l.path[0][0] === roads[0].p[0] && l.path[0][1] === roads[0].p[1])).toBe(false);
      const only = triangles(geometry.buildRoadTile({ ...input, roads, rails: [], platforms: [], arrows: [], crossings: [], stops: [] }), [geometry.KIND.curb]);
      if (!roads[0].tunnel) expect(only.size).toBeGreaterThan(0);
      for (const key of only) {
        expect(before.has(key), String(id)).toBe(true);
        expect(after.has(key), String(id)).toBe(true);
      }
    }
  });

  it('výhybka na nábřeží má asfalt i mezi jízdními pásy a hlavy kolejnic pokračují za rozvětvením', () => {
    let bed = 0, heads = 0;
    for (const g of ground) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const i = g.index[t], code = g.road[4*i+3];
      if (code >> 8 !== geometry.KIND.tram || Math.hypot(g.position[3*i] - 489, g.position[3*i+2] + 913) > 12) continue;
      expect(code & (64 | 128 | 1)).toBe(0);
      if ([i, g.index[t+1], g.index[t+2]].every(v => Math.abs(Math.abs(g.road[4*v]) - 0.7) < 0.071)) {
        if (g.position[3*i] > 490) heads++;
      } else bed++;
    }
    expect(bed).toBeGreaterThan(0);
    expect(heads).toBeGreaterThan(0);
  });

  it('odstraní jen zakryté části značení a kolejí a zachová pokračování za šikmým řezem', () => {
    function counts(list: typeof original) {
      let inside = 0, outside = 0;
      for (const g of list) {
        if (!g) continue;
        for (let i = 0; i < g.index.length; i += 3) {
          const code = g.road[4 * g.index[i] + 3] >> 8;
          if (![geometry.KIND.zebra, geometry.KIND.tram, geometry.KIND.stopline, geometry.KIND.arrow].includes(code)) continue;
          const p = [0, 1, 2].map((j): Point => {
            const k = 3 * g.index[i+j];
            return [g.position[k], g.position[k+2]];
          });
          if (Math.abs(cross(p[0], p[1], p[2])) < 1e-6) continue;
          const x = (p[0][0]+p[1][0]+p[2][0])/3, z = (p[0][1]+p[1][1]+p[2][1])/3;
          if (deckAt(x, z) !== null) inside++;
          else outside++;
        }
      }
      return { inside, outside };
    }
    const a = counts(original), b = counts(ground);
    expect(a.inside).toBeGreaterThan(100);
    expect(b.inside).toBe(0);
    expect(b.outside).toBeGreaterThanOrEqual(a.outside);
  });

  it('vede každou hlavu kolejnice přes řezy v její vlastní poloze', () => {
    const cuts = [-24, 262, 284].map(r => {
      const points: Point[] = [];
      const signed = ([x, z]: Point) => axis.station(x, z) - (r < 0 ? 0 : 0.14 * axis.lateral(x, z)) - r;
      for (const rail of surface.rails) for (let j = 1; j < rail.length; j++) {
        const a = rail[j-1], b = rail[j];
        if (signed(a) * signed(b) >= 0) continue;
        const t = signed(a) / (signed(a) - signed(b));
        const p: Point = [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t];
        if (Math.abs(axis.lateral(...p)) > 90) continue;
        expect(Math.abs(signed(p))).toBeLessThan(1e-9);
        expect(deckAt(...p)).not.toBeNull();
        expect(deckAt(...p)! + 0.04 - geometry.terrainSurface(grid, ...p)).toBeGreaterThan(0.03);
        if (r !== 262) {
          const { gap, step } = workerJoint(p, signed);
          expect(gap).toBeLessThan(0.0005); // pás zaokrouhluje staničení zlomu na centimetr: 5 mm podél krát zlom do 5° je příčně 0,43 mm
          expect(step).toBeLessThan(0.055); // pás leží na vozovce, kterou terén zvedl až o CONFORM_RAISE; odchylka vzorkování pásu od terénu; na samotném švu výšku srovná stefanikApproach
        }
        points.push(p);
      }
      return points.length;
    });
    expect(cuts).toEqual([4, 8, 2]);
  });
});

function triangle(s: number[]) {
  const geo = new BufferGeometry();
  const positions = s.flatMap((v, i) => {
    const [x, z] = axis.point(v, i - 1);
    return [x, 7 + i, z];
  });
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new Float32BufferAttribute([0,1,0, 0,1,0, 0,1,0], 3));
  geo.setIndex([0, 1, 2]);
  return geo;
}

it('nevyrovnává nesourodé výšky a nepropojí přes šev dva různé výřezy atlasu', () => {
  for (const s of [-24, 110, 244, 260, 280]) {
    const g = triangle([s, s, s+1]), { position, uv } = stefanikSurfaceFaces(g);
    for (let i = 0; i < 9; i++) expect(position[i] - g.attributes.position.array[i]).toBeCloseTo(i % 3 === 1 ? 0.04 : 0, 5);
    expect(uv.every(v => v >= 0 && v <= 1)).toBe(true);
  }
  expect(() => stefanikSurfaceFaces(triangle([109, 110, 111]))).toThrow(/šev/);
});

it('napojí také hlavy kolejnic v uzlech výhybek', () => {
  const ends = surface.rails.flatMap(line => [line[0], line.at(-1)!]);
  for (const p of ends) if (deckAt(...p) !== null) {
    expect(ends.some(q => q !== p && q[0] === p[0] && q[1] === p[1])).toBe(true);
  }
});

it('kolejnice na krytu: oblouky bez ostrých zlomů, žlábek uvnitř rozchodu, trojúhelníky čelem nahoru', () => {
  let sharpest = 0;
  for (const line of surface.rails) for (let i = 2; i < line.length; i++) {
    const [a, b, c] = line.slice(i - 2, i + 1), l0 = Math.hypot(b[0] - a[0], b[1] - a[1]), l1 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (Math.min(l0, l1) < 0.3) continue; // spojení hlav v uzlu výhybky
    sharpest = Math.max(sharpest, Math.abs(Math.asin(cross(a, b, c) / l0 / l1)) * 180 / Math.PI);
  }
  expect(sharpest).toBeLessThan(9.5); // nejtěsnější oblouk výhybky po metru; osy z OSM mají 14° mezi úseky po 5–12 m
  // jedna kolej na východ na rovné desce přes oba okraje: jih (+z) je vpravo
  const flat = (x: number) => x > 5 && x < 95 ? 2 : null;
  const [g] = stefanikRailHeads([[[0, -800.7175], [100, -800.7175]], [[0, -799.2825], [100, -799.2825]]], flat);
  expect(Math.min(...g.position.filter((_, i) => i % 3 === 0))).toBeCloseTo(5, 1);
  expect(Math.max(...g.position.filter((_, i) => i % 3 === 0))).toBeCloseTo(95, 1);
  for (let i = 0; i < g.mask.length; i++) expect(g.road[4 * i]).toBeCloseTo(g.position[3 * i + 2] + 800, 3);
  for (let i = 0; i < g.index.length; i += 3) {
    const p = [0, 1, 2].map((j): Point => [g.position[3 * g.index[i + j]], g.position[3 * g.index[i + j] + 2]]);
    expect(cross(p[0], p[1], p[2])).toBeLessThan(0);
  }
});
