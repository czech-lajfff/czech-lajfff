// Graf silnic po výpadku sítě: lampy rozmístěné bez portálů se po jeho načtení postaví znovu.
import { describe, expect, it } from 'vitest';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';
import type { RoadRec } from '../../src/data/types';

async function setup(graph: unknown) {
  let ground = 0, arrive!: (late: unknown) => void;
  const collision = {
    version: 0, terrain: { heightAt: () => 0, isWater: () => false, isPortalCut: () => false }, rayDistance: () => Infinity, resolve: () => ({ hit: false }),
    standAt: () => ground, groundAt: () => ({ y: ground }), addVehicleObstacles() {}, removeVehicleObstacles() {},
  } as unknown as Collision;
  const lamps = new StreetLamps(collision);
  const ready = new Promise<unknown>((resolve) => { arrive = resolve; });
  lamps.waitForPortals(Promise.resolve(graph), ready);
  lamps.addChunk('0,0', [{ id: 1, t: 'residential', w: 6, p: Float32Array.of(0, 0, 160, 0) }] as unknown as RoadRec[], []);
  await Promise.resolve();
  lamps.pump(Infinity);
  const heights = () => [...lamps['lampsById'].values()].map((l) => l.y);
  return { lamps, heights, load: async () => { ground = -7; arrive({}); await ready; lamps.pump(Infinity); } };
}

describe('lampy po pozdním grafu silnic', () => {
  it('po obnovení sítě dostanou novou výšku', async () => {
    const { heights, load } = await setup(null);
    const count = heights().length;
    expect(count).toBeGreaterThan(0);
    await load();
    expect(heights()).toHaveLength(count);
    expect(heights().every((y) => y === -7)).toBe(true);
  });

  it('s grafem načteným napoprvé se nepřepočítávají', async () => {
    const { lamps, heights, load } = await setup({});
    const revision = lamps.layoutRevision;
    await load();
    expect(lamps.layoutRevision).toBe(revision);
    expect(heights().every((y) => y === 0)).toBe(true);
  });
});
