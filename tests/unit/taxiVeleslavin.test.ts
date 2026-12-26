import { expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { refresh59, catches59, VELESLAVIN, veleslavinRide } from '../../src/activities/taxiVeleslavin';
import { estimateFare, TAXI, TaxiMeter, taxiRating } from '../../src/activities/taxiMeter';

it('přestup zahrnuje nástup, dojezd i cestu na zastávku a respektuje půlnoc', () => {
  const day = { y: 2026, m: 12, d: 26 };
  expect(catches59(day, 5 * 3600 + 12 * 60, 900)).toBe(false);
  expect(catches59(day, 5 * 3600 + 13 * 60, 900)).toBe(true);
  expect(catches59(day, 23 * 3600 + 57 * 60, 1200)).toBe(true);
  expect(catches59(day, 23 * 3600 + 57 * 60, 1201)).toBe(false);
  expect(catches59(day, 0, 900)).toBe(true);
  expect(catches59({ ...day, d: 25 }, 0, 900)).toBe(false);
  expect(catches59({ y: 2027, m: 1, d: 1 }, 7200, 900)).toBe(true);
  expect(catches59(day, 7200, 900)).toBe(false);
});

it('taxametr účtuje jen jízdu s rodinou na parkoviště u Veleslavína', () => {
  const graph = new RoadGraph(readRoads());
  const { x, z } = VELESLAVIN;
  const at = graph.nearest(x, z, 'car', 3)!;
  expect(graph.d.ways.id[graph.d.edges.way[at.edge]]).toBe(360383731);
  const origin = graph.nearest(0, 0, 'car', 300)!;
  const path = graph.routeXZ(origin.x, origin.z, x, z, 'car')!;
  const pickup = { x: path.points[20], z: path.points[21] };
  const ride = veleslavinRide(graph, origin, pickup)!;
  const route = graph.routeXZ(pickup.x, pickup.z, x, z, 'car')!;
  expect(ride.drive).toBeGreaterThan(route.time);
  expect(ride.metres).toBe(route.length);
  const meter = new TaxiMeter();
  meter.sample(route.time, route.length, route.length / route.time);
  expect(taxiRating(meter, ride.metres, false).pay).toBe(estimateFare(route.length));
  meter.sample(600, 0, 0);
  const cap = estimateFare(route.length) + 2 * TAXI.minute;
  expect(meter.fare).toBeGreaterThan(cap);
  expect(taxiRating(meter, ride.metres, false)).toMatchObject({ pay: cap, tip: Math.round(cap * .15) });
});

it('před stažením nabídky i přijetím rozhoduje nový dojezd pro rodinu', () => {
  const day = { y: 2026, m: 12, d: 26 };
  expect(catches59(day, 0, 1000)).toBe(true);
  expect(catches59(day, 30, 1000)).toBe(false);
  for (const accepting of [true, false]) {
    expect(refresh59(day, 30, 1000, accepting, () => ({ drive: 970 }))).toBe(970);
    expect(refresh59(day, 30, 1000, accepting, () => null)).toBeNull();
  }
  expect(refresh59(day, 30, 970, true, () => ({ drive: 1000 }))).toBeNull();
});
