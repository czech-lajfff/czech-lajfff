// Chodník dodaný po usazení lamp (pozdní onTileRoads) musí zvednout jejich paty, překážku i kužel.
import { describe, expect, it } from 'vitest';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';
import type { RoadRec } from '../../src/data/types';

const road = { id: 1, t: 'residential', w: 6, p: Float32Array.of(0, 0, 160, 0) } as unknown as RoadRec;

function setup(deck: number | null = null) {
  const state = { lift: 0 };
  let poles: { base: number }[] = [];
  const lamps = new StreetLamps({
    terrain: { heightAt: () => 0, isWater: () => false, isPortalCut: () => false }, bridges: { deckAt: () => deck },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    footLift: () => state.lift, addVehicleObstacles(_: string, p: { base: number }[]) { poles = p; }, removeVehicleObstacles() {},
  } as unknown as Collision);
  const reseat = (r: Parameters<StreetLamps['reseatIn']>[0]) => { lamps.reseatIn(r); while (lamps.pending) lamps.pump(Infinity); };
  const all = () => [...lamps['lampsById'].values()];
  lamps.addChunk('0,0', [road], []);
  lamps.pump(Infinity);
  return { lamps, state, all, reseat, poles: () => poles };
}

describe('paty lamp po pozdním chodníku', () => {
  it('nové rozmístění se stejnými místy porovná i výšku', () => {
    const { lamps, state, all, poles } = setup();
    expect(all().length).toBeGreaterThan(0);
    state.lift = 0.25;
    lamps.addChunk('0,0', [road], []);
    while (lamps.pending) lamps.pump(Infinity);
    expect(all().every((l) => l.y === 0.25)).toBe(true);
    expect(poles().every((p) => p.base === 0.25)).toBe(true);
  });

  it('pozdní pásy přepočítají jen lampy v dlaždici, kterým se výška změnila', () => {
    const { lamps, state, all, poles, reseat } = setup();
    const before = all().map((l) => l.light), revision = lamps.layoutRevision;
    reseat({ minX: 0, minZ: -500, maxX: 500, maxZ: 500 });
    expect(lamps.layoutRevision).toBe(revision);
    expect(all().map((l) => l.light)).toEqual(before);
    state.lift = 0.25;
    reseat({ minX: 500, minZ: 500, maxX: 1000, maxZ: 1000 });
    expect(all().every((l) => l.y === 0)).toBe(true);
    reseat({ minX: 0, minZ: -500, maxX: 500, maxZ: 500 });
    expect(all().every((l) => l.y === 0.25)).toBe(true);
    expect(poles()).toHaveLength(all().length);
    expect(poles().every((p) => p.base === 0.25)).toBe(true);
    expect(all().every((l, i) => l.light !== before[i] && l.light.fan === null)).toBe(true);
  });

  it('přesadí i lampu těsně za hranou dlaždice, kam dosahuje interpolace chodníku, a po odebrání ji vrátí', () => {
    const { lamps, state, all, reseat } = setup();
    const lamp = all()[0], edge = { minX: lamp.x + 0.05, minZ: -500, maxX: lamp.x + 500, maxZ: 500 };
    state.lift = 0.075;
    reseat(edge);
    expect(lamp.y).toBe(0.075);
    state.lift = 0;
    reseat(edge);
    expect(lamp.y).toBe(0);
    expect(lamps.pending).toBe(0);
  });
});
