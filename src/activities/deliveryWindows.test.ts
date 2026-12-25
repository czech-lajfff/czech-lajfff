import { expect, it } from 'vitest';
import { mulberry32 } from '../core/util';
import { dayClock, deliveryWindows, unloading, vanTravel, WINDOW_LENGTH, WINDOW_STEP } from './deliveryWindows';
import { planStops, timeline } from './stopPlan';

const depot = { x: 0, z: 0 }, at = [{ x: 500, z: 0 }, { x: 900, z: 300 }, { x: -700, z: 400 }];
const travel = (a: number | null, b: number) => vanTravel(a === null ? depot : at[a], at[b]);
const stops = at.map((_, id) => ({ id, service: unloading(2 + id % 2) }));

it('okna se dají stihnout všechna, začínají v celých pěti minutách a navržené pořadí nikam nepřijede pozdě', () => {
  const orders = new Set<string>();
  for (let seed = 1; seed <= 200; seed++) {
    const start = 1e9 + 137, clock = 51_037, windows = deliveryWindows(stops, start, clock, travel, mulberry32(seed));
    expect(windows).toHaveLength(3);
    for (const w of windows) {
      expect(w.to - w.from).toBe(WINDOW_LENGTH);
      expect((w.from - start + clock) % WINDOW_STEP).toBe(0);
    }
    const plan = planStops(windows, start, travel), visits = timeline(plan, start, travel);
    expect(visits.late).toBe(0);
    orders.add(plan.map((s) => s.id).join());
  }
  expect(orders.size).toBeGreaterThan(1); // nejbližší dveře nejsou vždy první
});

it('u zákazníka zbývá aspoň deset minut, i když řidič jede jen odhadnutou rychlostí', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const windows = deliveryWindows(stops, 0, 36_000, travel, mulberry32(seed));
    const { visits } = timeline(windows, 0, travel);
    for (const [i, v] of visits.entries()) {
      expect(v.wait).toBe(0);
      expect(windows[i].to - v.arrive).toBeGreaterThanOrEqual(600);
    }
  }
});

it('čas okna na hodinách přejde přes půlnoc', () => {
  expect([0, 51_300, 86_400 + 300, -60].map(dayClock)).toEqual(['00:00', '14:15', '00:05', '23:59']);
});
