import { expect, it } from 'vitest';
import { PICKUP_RADIUS, PICKUP_SHIFT, markerHeight, waitingSpot } from './taxiPickup';

const at = { x: 4, z: 0 }, road = { x: 0, z: 0 }, free = () => true;

it('zákazník čeká na chodníku, dál od osy vozovky než parkovací pruh', () => {
  expect(waitingSpot(at, road, [], free)).toEqual({ x: 6.2, z: 0 });
});
it('auto na místě vyzvednutí ho posune k nejbližší mezeře', () => {
  const p = waitingSpot(at, road, [{ x: 4, z: 0 }], free)!;
  expect(Math.abs(p.z)).toBe(4);
  expect(p.x).toBeCloseTo(6.2);
});
it('bez mezery počká za auty a zůstane v dosahu cíle', () => {
  const row = Array.from({ length: 9 }, (_, i) => ({ x: 4, z: (i - 4) * 5 })), p = waitingSpot(at, road, row, free)!;
  expect(p.x).toBeGreaterThan(5);
  expect(PICKUP_RADIUS).toBeGreaterThan(Math.hypot(PICKUP_SHIFT, 5));
});
it('nečeká na vozovce ani v průjezdu tramvaje', () => {
  // vozovka sahá do 5,5 m, kolej vede 8 m od osy (průjezd 1,55 m): stát se dá od 5,5 do 6,45 m
  const clear = (p: { x: number }) => p.x > 5.5 && Math.abs(p.x - 8) >= 1.55;
  expect(waitingSpot(at, road, [], clear)!.x).toBeCloseTo(6.2);
  // širší vozovka: chodník začíná až 7 m od osy
  expect(waitingSpot(at, road, [], (p) => p.x > 7)!.x).toBeCloseTo(7.8);
});
it('u zdi nebo uprostřed vozovky místo nevymýšlí', () => {
  expect(waitingSpot(at, road, [], () => false)).toBeNull();
  expect(waitingSpot(road, road, [], free)).toBeNull();
});

it('značka cíle je zdálky sloup, do 15 m jen nízký kruh', () => {
  expect([200, 15.1, 15, 3, 0].map(markerHeight)).toEqual([40, 40, 0.2, 0.2, 0.2]);
});
