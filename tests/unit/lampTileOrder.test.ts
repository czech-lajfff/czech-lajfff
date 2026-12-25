import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { LampStyle } from '../../src/city/lampLayout';
import { StreetLamps } from '../../src/city/StreetLamps';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { Collision } from '../../src/world/Collision';

const keys = ['-1,-1', '-1,0', '0,-1', '0,0'];
const tiles = new Map([...keys, '1,0'].map((key) => [
  key, decodeTile(readFileSync(`public/data/world/t_${key.replace(',', '_')}.bin`)),
]));

type Pole = { x: number; z: number; radius: number };
function makeLayout() {
  const poles = new Map<string, Pole[]>();
  let blocked: Pole | undefined;
  const collision = {
    terrain: { isWater: (x: number, z: number) => !!blocked && Math.hypot(x - blocked.x, z - blocked.z) < 0.1, isPortalCut: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity,
    resolve: () => ({ hit: false }),
    standAt: () => 0, groundAt: () => ({ y: 0 }),
    bridges: { deckAt: () => 0 },
    addVehicleObstacles: (key: string, lamps: Pole[]) => poles.set(key, lamps),
    removeVehicleObstacles: (key: string) => poles.delete(key),
  } as unknown as Collision;
  const lamps = new StreetLamps(collision);
  const drain = () => {
    for (let steps = 0; lamps.pending && steps < 20_000; steps++) lamps.pump(0);
    expect(lamps.pending).toBe(0);
  };
  return {
    lamps,
    block(pole: Pole) { blocked = pole; },
    add(key: string) {
      const tile = tiles.get(key)!;
      lamps.addChunk(key, tile.roads, tile.areas);
      drain();
    },
    remove(key: string) {
      lamps.removeChunk(key);
      drain();
    },
    snapshot() {
      return [...poles.entries()].sort(([a], [b]) => a.localeCompare(b));
    },
  };
}

it('dlaždice kolem Staroměstského náměstí mají stejné lampy i po obrácení pořadí a obnovení souseda', () => {
  const first = makeLayout(), reversed = makeLayout();
  keys.forEach(first.add);
  [...keys].reverse().forEach(reversed.add);
  const expected = first.snapshot();
  expect(expected.flatMap(([, poles]) => poles).length).toBeGreaterThan(50);
  expect(reversed.snapshot()).toEqual(expected);
  reversed.remove(keys[0]);
  reversed.add(keys[0]);
  expect(reversed.snapshot()).toEqual(expected);

  let nearest = Infinity;
  for (const [i, [, poles]] of expected.entries()) {
    for (const [, neighbours] of expected.slice(i + 1)) {
      for (const a of poles) for (const b of neighbours) {
        nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
  }
  expect(nearest).toBeGreaterThanOrEqual(7.85);
});

it.each(['off', 'blink'] as const)('přepočet ponechá efekt %s na stejném ID', (effect) => {
  const layout = makeLayout();
  const key = '1,0';
  layout.add(key);
  const { lamps } = layout;
  const [target, moved] = [...lamps['lampsById'].values()].filter((lamp) => lamp.style === LampStyle.Modern);
  expect(lamps.temporarilySet(target.id!, effect, 0, 60)).toBe(true);
  lamps.updateEffects(1);
  const before = lamps['effects'].get(target.id!);
  const disabled = lamps['disabledUntil'].get(target.id!);

  layout.block({ x: moved.x, z: moved.z, radius: 0 });
  layout.add(key);
  expect(lamps['lampsById'].has(moved.id!)).toBe(false);
  expect(lamps['lampsById'].get(target.id!)).not.toBe(target);
  expect(lamps['effects'].get(target.id!)).toBe(before);
  expect(lamps['disabledUntil'].get(target.id!)).toBe(disabled);
  expect(lamps.effectAction(target.id!, 1)).toBe(effect);
});


it('nulový rozpočet poskytne frontě čas a postupně ji vyprázdní', () => {
  const layout = makeLayout();
  const lamps = layout.lamps;
  const tile = tiles.get('1,0')!;
  lamps.addChunk('1,0', tile.roads, tile.areas);
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => { now += 0.1; return now; });
  try {
    lamps.pump(0);
    expect(now).toBeGreaterThanOrEqual(0.4);
    let calls = 1;
    while (lamps.pending && calls++ < 20_000) lamps.pump(0);
    expect(lamps.pending).toBe(0);
    expect(calls).toBeGreaterThan(1);
  } finally { clock.mockRestore(); }
});
