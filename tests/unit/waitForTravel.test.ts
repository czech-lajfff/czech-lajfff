import { afterEach, expect, it, vi } from 'vitest';
import { waitForTravel } from '../../src/world/waitForTravel';

afterEach(() => vi.useRealTimers());
it('počká i na pomalé načítání delší než deset sekund', async () => {
  vi.useFakeTimers();
  let steps = 0;
  const world = { travelReady: () => steps >= 400, travelFailed: () => false, update: vi.fn(() => { steps++; }) };
  const result = waitForTravel(world, 1, 2, 80);
  await vi.advanceTimersByTimeAsync(12_100);
  expect(await result).toBe(true);
  expect(world.update).toHaveBeenCalled();
});
it('skončí ihned při trvalém selhání dlaždice', async () => {
  const world = { travelReady: () => false, travelFailed: () => true, update: vi.fn() };
  expect(await waitForTravel(world, 1, 2, 80)).toBe(false);
  expect(world.update).not.toHaveBeenCalled();
});

it('předává požadovaný poloměr do kontroly připravenosti i chyby', async () => {
  const world = { travelReady: vi.fn(() => false), travelFailed: vi.fn(() => true), update: vi.fn() };
  expect(await waitForTravel(world, 3, 4, 45)).toBe(false);
  expect(world.travelReady).toHaveBeenCalledWith(3, 4, 45);
  expect(world.travelFailed).toHaveBeenCalledWith(3, 4, 45);
});

it('cíl přesunu připraví jen po úspěšném načtení, běžný dotaz travelReady nic nestaví', async () => {
  const prepareSite = vi.fn();
  const world = { travelReady: () => true, travelFailed: () => false, update: vi.fn(), prepareSite };
  world.travelReady();
  expect(prepareSite).not.toHaveBeenCalled();
  expect(await waitForTravel(world, 5, 6, 45)).toBe(true);
  expect(prepareSite).toHaveBeenCalledWith(5, 6);
  prepareSite.mockClear();
  expect(await waitForTravel({ ...world, travelReady: () => false, travelFailed: () => true }, 5, 6, 45)).toBe(false);
  expect(prepareSite).not.toHaveBeenCalled();
});

const site = { x: 10, z: 20, radius: 100 };
const travel = (ready: (radius: number) => boolean, failed = (_: number) => false) => {
  const release = vi.fn();
  return {
    release,
    travelReady: vi.fn((_x: number, _z: number, radius: number) => ready(radius)),
    travelFailed: (_x: number, _z: number, radius: number) => failed(radius),
    update: vi.fn(), prepareSite: vi.fn(), waitingSites: () => [site], prioritize: vi.fn(() => release),
  };
};

it('na dlaždice blízkých památek počká a dá je ve frontě dopředu', async () => {
  vi.useFakeTimers();
  let steps = 0;
  const world = travel((radius) => radius === 45 || steps >= 5);
  world.update.mockImplementation(() => { steps++; });
  const result = waitForTravel(world, 1, 2, 45);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await result).toBe(true);
  expect(world.prioritize).toHaveBeenCalledWith([{ x: 1, z: 2, radius: 110 }, site]);
  expect(steps).toBe(5);
  expect(world.release).toHaveBeenCalled();
  expect(world.prepareSite).toHaveBeenCalledWith(1, 2);
});

it('na dlaždice památek nečeká déle než 2 s a cíl i tak připraví', async () => {
  vi.useFakeTimers();
  const world = travel((radius) => radius === 45);
  let done: boolean | undefined;
  void waitForTravel(world, 1, 2, 45).then((ok) => { done = ok; });
  await vi.advanceTimersByTimeAsync(1900);
  expect(done).toBeUndefined();
  await vi.advanceTimersByTimeAsync(200);
  expect(done).toBe(true);
  expect(world.release).toHaveBeenCalled();
  expect(world.prepareSite).toHaveBeenCalled();
});

it('náhradní dlaždice u památky čekání hned ukončí', async () => {
  const world = travel((radius) => radius === 45, (radius) => radius === site.radius);
  expect(await waitForTravel(world, 1, 2, 45)).toBe(true);
  expect(world.update).not.toHaveBeenCalled();
});

it('cíl bez čekajících památek se nezdržuje', async () => {
  const world = { ...travel(() => true), waitingSites: () => [] };
  expect(await waitForTravel(world, 1, 2, 45)).toBe(true);
  expect(world.prioritize).not.toHaveBeenCalled();
  expect(world.update).not.toHaveBeenCalled();
});

it.each(['čekání na památky', 'stahování navíc'])('po ztrátě cíle během %s ho před úspěchem znovu načte', async (phase) => {
  vi.useFakeTimers();
  let lost = false;
  const order: string[] = [];
  const lose = () => { lost = true; };
  const world = {
    travelReady: (_x: number, _z: number, radius: number) => (radius === 45 ? !lost : lost),
    travelFailed: () => false,
    update: vi.fn(() => { order.push('update'); lost = false; }),
    prepareSite: vi.fn(() => { order.push('prepare'); expect(lost).toBe(false); }),
    waitingSites: () => (phase === 'čekání na památky' ? [site] : []),
    prioritize: () => { lose(); return () => {}; },
    travelExtra: () => { if (phase !== 'stahování navíc') return undefined; lose(); return Promise.resolve(); },
  };
  const result = waitForTravel(world, 1, 2, 45);
  await vi.advanceTimersByTimeAsync(3000);
  expect(await result).toBe(true);
  expect(world.update).toHaveBeenCalled();
  expect(lost).toBe(false);
  expect(order.at(-1)).toBe('prepare');
});

it('cíl ztracený a dál nedostupný vrátí neúspěch', async () => {
  let lost = false;
  const world = {
    travelReady: (_x: number, _z: number, radius: number) => radius === 45 && !lost,
    travelFailed: () => lost, update: vi.fn(), prepareSite: vi.fn(),
    waitingSites: () => [site], prioritize: () => { lost = true; return () => {}; },
  };
  expect(await waitForTravel(world, 1, 2, 45)).toBe(false);
  expect(world.prepareSite).not.toHaveBeenCalled();
});
