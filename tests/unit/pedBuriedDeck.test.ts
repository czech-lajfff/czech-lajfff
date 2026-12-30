// Nohy chodce nad zasypaným koncem mostovky (src/city/Pedestrians.ts, `groundY`): výšky z nábřeží E. Beneše u koše.
import { describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { RAISED_GRID, RaisedRoads } from '../../src/world/raisedRoads';
import { pedRig } from './support/pedRig';

const X = -389, Z = -702;

/** skutečná kolizní zem a vyvýšené plochy: vodorovné trojúhelníky [posun od bodu chodce, výška, poloměr] */
function street(terrain: number, faces: [number, number, number][]): Collision {
  const roads = new RaisedRoads();
  faces.forEach(([dx, y, r], n) => {
    const cx = X + dx, cell = Math.floor((Z - RAISED_GRID.minZ) / RAISED_GRID.cell) * RAISED_GRID.nx + Math.floor((X - RAISED_GRID.minX) / RAISED_GRID.cell);
    roads.add(`${n}`, { faces: new Float32Array([cx - r, y, Z - r, cx + r, y, Z - r, cx, y, Z + r]), index: new Int32Array([cell, 1, 0]) });
  });
  return Object.assign(Object.create(Collision.prototype) as Collision, { raisedRoads: roads, streetTerrain: () => terrain, bridges: {} });
}

/** mostovka v 11,44 m (kolize ji vrací jako zem), ulice dlaždice v 11,48 m */
function feet({ terrain, faces = [], lift = 0, deck = 11.44 as number | null, trench }: { terrain: number; faces?: [number, number, number][]; lift?: number; deck?: number | null; trench?: number }) {
  const { ctx, peds } = pedRig(0, 0), city = street(terrain, faces);
  ctx.terrain.heightAt = () => terrain;
  ctx.terrain.streetTop = () => 11.48;
  ctx.collision.feetAt = () => 11.44;
  ctx.collision.drawnStreetAt = (x, z, hint) => city.drawnStreetAt(x, z, hint);
  ctx.collision.footLift = () => lift;
  ctx.collision.bridges.deckAt = () => deck;
  if (trench !== undefined) ctx.collision.trenchFloor = () => trench;
  const path = { src: { road: { id: 115721672 } }, bridge: false };
  return (peds as unknown as { groundY(p: unknown, x: number, z: number): number }).groundY(path, X, Z);
}

describe('nohy nad zasypanou mostovkou', () => {
  it('nad deskou pod svahem stojí chodec na zemi', () => {
    expect(feet({ terrain: 11.88 })).toBeCloseTo(11.88);
    expect(feet({ terrain: 12.49 })).toBeCloseTo(12.49);
  });

  it('u koruny zdi stojí na nakresleném povrchu i s jeho odstupem', () => {
    // terén pod korunou je nízko, nakreslená je zvednutá ulice přímo v bodě
    expect(feet({ terrain: 10.52, faces: [[0, 11.7, 0.5]], lift: 0.17 })).toBeCloseTo(11.87);
  });

  it('pár centimetrů pod ulicí zůstane a odstup chodníku ho nad ni nezvedne', () => {
    expect(feet({ terrain: 11.5, lift: 0.17 })).toBeCloseTo(11.44);
  });

  it('chodník vedle bodu ho nezvedne', () => {
    const faces: [number, number, number][] = [[0.7, 11.8, 0.3]];
    // `standAt` pro mobiliář se vedle dívá, chodec ne
    expect(street(11.44, faces).standAt(X, Z)).toBeCloseTo(11.8);
    expect(feet({ terrain: 11.44, faces })).toBeCloseTo(11.44);
  });

  it('na plochu nad dosahem neskočí a vezme dosažitelnou pod ní', () => {
    expect(feet({ terrain: 10.47, faces: [[0, 14, 0.5]] })).toBeCloseTo(11.44);
    expect(feet({ terrain: 10.47, faces: [[0, 14, 0.5], [0, 11.9, 0.5]] })).toBeCloseTo(11.9);
  });

  it('na mostovce, pod kterou zem leží, zůstane', () => {
    expect(feet({ terrain: 8 })).toBeCloseTo(11.44);
  });

  it('mimo mostovku a ve výkopu se výška nemění', () => {
    expect(feet({ terrain: 12, deck: null })).toBeCloseTo(11.44);
    expect(feet({ terrain: 12, trench: 11.44 })).toBeCloseTo(11.44);
  });
});
