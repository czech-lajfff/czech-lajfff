import { describe, expect, it, vi } from 'vitest';
import { availableExit, doorExits, occupiedExit } from '../../src/interiors/doorExit';

const from = { x: 0, z: .9, heightHint: 2 };
const wall = { x: 0, z: 0 };
const world = { tilesNear: () => [{ doorFronts: [0,0,0,0,1], data: { roads: [{ t: 'residential', w: 10, p: [-20,2,20,2] }] } }] };
const street = {
  groundAt: () => ({ y: 2, water: false }),
  inside: (_x: number, z: number) => z <= 0,
  resolve: (_x: number, z: number) => ({ hit: z < .35 }),
  blocksExit: () => false,
};

describe('návrat do úzké ulice', () => {
  it('vrací před líc zdi, čelem ven a v dosahu dveří', () => {
    const job = doorExits(street as never, world as never, wall, from);
    let s = job.next();
    expect(s.done).toBe(false);
    while (!s.done) s = job.next();
    expect(s.value[0]).toEqual({ x: 0, z: .7, heading: 0, heightHint: 2 });
    expect(s.value.every(p => Math.hypot(p.x, p.z) <= 3)).toBe(true);
  });

  it('neprojde zdí ani při hledání podél ní', () => {
    const job = doorExits({ ...street, blocksExit: () => true } as never, world as never, wall, from);
    let s = job.next();
    while (!s.done) s = job.next();
    expect(s.value).toEqual([]);
  });

  it('zohlední natočení a výšku auta', () => {
    const car = { x: 2, z: .9, y: 2, heading: Math.PI / 2, length: 4, width: 2, bottom: 2, top: 3.6 };
    expect(occupiedExit(from, [car])).toBe(true);
    expect(occupiedExit(from, [{ ...car, heading: 0 }])).toBe(false);
    expect(occupiedExit(from, [{ ...car, bottom: 6, top: 8 }])).toBe(false);
  });

  it('počká na průjezd a po dvou sekundách zkusí nejbližší volný bod', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const along = { ...from, x: 2 };
      const car = { x: 0, z: .9, y: 2, heading: Math.PI / 2, length: 4, width: 2, bottom: 2, top: 3.6 };
      const driving = availableExit([from, along], p => !occupiedExit(p, [car]), dt => { car.x += dt * 10; });
      await vi.advanceTimersByTimeAsync(300);
      expect(car.x).toBeGreaterThan(2.35);
      expect(await driving).toBe(from);
      const parked = availableExit([from, along], p => p === along);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await parked).toBe(along);
      const full = availableExit([from, along], () => false);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await full).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
});
