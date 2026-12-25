import { expect, it } from 'vitest';
import { mulberry32 } from '../core/util';
import { EXACT_STOPS, planStops, timeline, type PlannedStop } from './stopPlan';

/** zastávky na přímce, 10 m/s, výchozí místo v nule */
const line = (at: Record<number, number>) => (a: number | null, b: number) => Math.abs((a === null ? 0 : at[a]) - at[b]) / 10;
const stop = (id: number, from: number, to: number, service = 60): PlannedStop => ({ id, from, to, service });
const ids = (s: readonly PlannedStop[]) => s.map((x) => x.id);

it('rozpis počítá čekání před oknem i zpoždění po něm', () => {
  const plan = timeline([stop(1, 300, 600), stop(2, 0, 400)], 0, line({ 1: 1000, 2: 2000 }));
  expect(plan.visits).toEqual([
    { id: 1, arrive: 100, wait: 200, late: 0, leave: 360 },
    { id: 2, arrive: 460, wait: 0, late: 60, leave: 520 },
  ]);
  expect(plan).toMatchObject({ late: 60, end: 520 });
});

it('bez spěchu jede po cestě, těsné okno má přednost', () => {
  const travel = line({ 1: 3000, 2: 1000, 3: 2000 }), free = [1, 2, 3].map((id) => stop(id, 0, 1e6));
  expect(ids(planStops(free, 0, travel))).toEqual([2, 3, 1]);
  expect(ids(planStops([stop(1, 0, 310), free[1], free[2]], 0, travel))[0]).toBe(1);
});

it('návrh do sedmi zastávek není horší než žádné jiné pořadí', () => {
  const rnd = mulberry32(7);
  const orders = <T>(a: T[]): T[][] => a.length < 2 ? [a] : a.flatMap((x, i) => orders([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r]));
  for (let n = 0; n < 20; n++) {
    const at = Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, (rnd() - 0.5) * 8000]));
    const stops = [1, 2, 3, 4, 5].map((id) => { const from = rnd() * 1500; return stop(id, from, from + 300 + rnd() * 600); });
    const mine = timeline(planStops(stops, 0, line(at)), 0, line(at)), all = orders(stops).map((o) => timeline(o, 0, line(at)));
    const late = Math.min(...all.map((p) => p.late));
    expect(mine.late).toBeCloseTo(late, 6);
    expect(mine.end).toBeCloseTo(Math.min(...all.filter((p) => p.late <= late + 1e-6).map((p) => p.end)), 6);
  }
});

it('delší trasa obslouží každou zastávku jednou a nezhorší pořadí podle oken', () => {
  const rnd = mulberry32(3), count = EXACT_STOPS + 5, at: Record<number, number> = {};
  const stops = Array.from({ length: count }, (_, i) => { at[i] = rnd() * 9000; const from = rnd() * 3000; return stop(i, from, from + 900); });
  const plan = planStops(stops, 0, line(at)), byWindow = [...stops].sort((a, b) => a.to - b.to);
  expect(ids(plan).sort((a, b) => a - b)).toEqual(ids(stops));
  expect(timeline(plan, 0, line(at)).late).toBeLessThanOrEqual(timeline(byWindow, 0, line(at)).late);
  expect(planStops(stops, 0, line(at))).toEqual(plan);
});

it('prázdný plán a vstup beze změny', () => {
  expect(planStops([], 5, () => 0)).toEqual([]);
  const stops = [stop(2, 0, 10), stop(1, 0, 5)];
  planStops(stops, 0, () => 1);
  expect(ids(stops)).toEqual([2, 1]);
});
