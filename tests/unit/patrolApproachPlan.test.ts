import { expect, it } from 'vitest';
import { buildWalkGraph } from '../../src/sports/chaseLogic';
import { PatrolApproachPlan, PatrolDeparturePlan } from '../../src/law/patrolApproachPlan';

it('naplánuje příchod mimo záběr po grafu a místní cestě', () => {
  const graph = buildWalkGraph([{ id: 1, t: 'footway', p: [-70, 0, 0, 0] }], () => ({ y: 0, water: false }), () => true);
  const player = { x: 0, y: 0, z: 8 };
  const plan = new PatrolApproachPlan(graph, player, player, { x: 1, z: 0 }, {
    groundAt: () => ({ y: 0, water: false }), clearAt: () => true,
  });
  let time = 0, result, slices = 0;
  do { result = plan.advance(time + 2, () => { time += 0.05; return time; }); slices++; } while (result === undefined && slices < 10000);
  expect(result).not.toBeUndefined();
  expect(slices).toBeGreaterThan(1);
  expect(result).not.toBeNull();
  expect(result!.spawn.x).toBeLessThan(-35);
  expect(result!.graphRoute[0]).toBe(result!.spawn.id);
  expect(result!.localRoute.at(-1)).toEqual(player);
});

it('postupně naplánuje odchod po dostupném grafu mimo záběr', () => {
  const graph = buildWalkGraph([{ id: 1, t: 'footway', p: [-70, 0, 0, 0] }], () => ({ y: 0, water: false }), () => true);
  const p = { x: 0, y: 0, z: 0 };
  const plan = new PatrolDeparturePlan(graph, p, p, p, { x: 1, z: 0 });
  let time = 0, route, slices = 0;
  do { route = plan.advance(time + 2, () => { time += 0.05; return time; }); slices++; } while (route === undefined && slices < 10000);
  expect(slices).toBeGreaterThan(1);
  expect(route).not.toBeNull();
  expect(graph.nodes[route!.at(-1)!].x).toBeLessThanOrEqual(-40);
});

it('po odříznuté části vybere jinou připojenou část grafu', () => {
  const graph = { nodes: [
    { id: 0, x: 0, y: 0, z: 0, edges: [{ to: 1, length: 2 }] },
    { id: 1, x: 2, y: 0, z: 0, edges: [{ to: 0, length: 2 }] },
    { id: 2, x: 0, y: 0, z: 5, edges: [{ to: 3, length: 50 }] },
    { id: 3, x: -50, y: 0, z: 5, edges: [{ to: 2, length: 50 }] },
  ] };
  const p = { x: 0, y: 0, z: 0 };
  const plan = new PatrolApproachPlan(graph, p, p, { x: 1, z: 0 }, {
    groundAt: () => ({ y: 0, water: false }), clearAt: () => true,
  });
  let time = 0, result, slices = 0;
  do { result = plan.advance(time + 2, () => { time += 0.05; return time; }); slices++; } while (result === undefined && slices < 10000);
  expect(result?.spawn.id).toBe(3);
  expect(result?.graphRoute.at(-1)).toBe(2);
});

it('upřednostní kratší skutečnou cestu před bližším bodem s oklikou', () => {
  const graph = { nodes: [
    { id: 0, x: 0, y: 0, z: 0, edges: [{ to: 1, length: 200 }, { to: 2, length: 50 }] },
    { id: 1, x: -40, y: 0, z: 0, edges: [{ to: 0, length: 200 }] },
    { id: 2, x: -50, y: 0, z: 0, edges: [{ to: 0, length: 50 }] },
  ] };
  const p = { x: 0, y: 0, z: 0 };
  const plan = new PatrolApproachPlan(graph, p, p, { x: 1, z: 0 }, {
    groundAt: () => ({ y: 0, water: false }), clearAt: () => true,
  });
  let time = 0, result, slices = 0;
  do { result = plan.advance(time + 2, () => { time += 0.05; return time; }); slices++; } while (result === undefined && slices < 10000);
  expect(result?.spawn.id).toBe(2);
});

it('bez běžného příchodu připustí skrytý bod dál, nejvýš 150 m po cestě', () => {
  const p = { x: 0, y: 0, z: 0 };
  const run = (x: number, length: number, direction = { x: 1, z: 0 }) => {
    const graph = { nodes: [
      { id: 0, x: 0, y: 0, z: 0, edges: [{ to: 1, length }] },
      { id: 1, x, y: 0, z: 0, edges: [{ to: 0, length }] },
    ] };
    const plan = new PatrolApproachPlan(graph, p, p, direction, { groundAt: () => ({ y: 0, water: false }), clearAt: () => true });
    let time = 0, result, slices = 0;
    do { result = plan.advance(time + 2, () => { time += 0.05; return time; }); slices++; } while (result === undefined && slices < 10000);
    expect(result).not.toBeUndefined(); return result;
  };
  expect(run(-90, 100)?.spawn.id).toBe(1);
  expect(run(-90, 151)).toBeNull();
  expect(run(90, 100)).toBeNull();
});

it('upřednostní běžný příchod i před vzdáleným příchodem z jiné části grafu', () => {
  const graph = { nodes: [
    { id: 0, x: 0, y: 0, z: 0, edges: [{ to: 1, length: 90 }] },
    { id: 1, x: -90, y: 0, z: 0, edges: [{ to: 0, length: 90 }] },
    { id: 2, x: 0, y: 0, z: 5, edges: [{ to: 3, length: 65 }] },
    { id: 3, x: -60, y: 0, z: 5, edges: [{ to: 2, length: 65 }] },
  ] };
  const p = { x: 0, y: 0, z: 0 };
  const plan = new PatrolApproachPlan(graph, p, p, { x: 1, z: 0 }, { groundAt: () => ({ y: 0, water: false }), clearAt: () => true });
  let time = 0, result, slices = 0;
  do { result = plan.advance(time + 2, () => { time += 0.05; return time; }); slices++; } while (result === undefined && slices < 10000);
  expect(result?.spawn.id).toBe(3);
});

it('viditelný nástup je poslední možnost, nejdále od hráče a do 200 m trasy', () => {
  const p = { x: 0, y: 0, z: 0 };
  const run = (hidden: boolean) => {
    const graph = { nodes: [
      { id: 0, ...p, edges: [{ to: 1, length: 95 }, { to: 2, length: 130 }, { to: 3, length: 205 }, ...(hidden ? [{ to: 4, length: 160 }] : [])] },
      { id: 1, x: 95, y: 0, z: 0, edges: [{ to: 0, length: 95 }] },
      { id: 2, x: 130, y: 0, z: 0, edges: [{ to: 0, length: 130 }] },
      { id: 3, x: 180, y: 0, z: 0, edges: [{ to: 0, length: 205 }] },
      ...(hidden ? [{ id: 4, x: -160, y: 0, z: 0, edges: [{ to: 0, length: 160 }] }] : []),
    ] };
    const plan = new PatrolApproachPlan(graph, p, p, { x: 1, z: 0 }, { groundAt: () => ({ y: 0, water: false }), clearAt: () => true }, null, true);
    let time = 0, result, slices = 0;
    do { result = plan.advance(time + 2, () => { time += 0.05; return time; }); slices++; } while (result === undefined && slices < 10000);
    return result;
  };
  expect(run(false)?.spawn.id).toBe(2);
  expect(run(false)?.visibleFallback).toBe(true);
  expect(run(true)?.spawn.id).toBe(4);
  expect(run(true)?.visibleFallback).toBeUndefined();
});

it('v posledním stupni dojde po trávě i k síti cest za osamocenou pěšinou', () => {
  const p = { x: 0, y: 0, z: 0 }, graph = { nodes: [
    { id: 0, x: -10, y: 0, z: 0, edges: [{ to: 1, length: 4 }] },
    { id: 1, x: -14, y: 0, z: 0, edges: [{ to: 0, length: 4 }] },
    { id: 2, x: -45, y: 0, z: 5, edges: [{ to: 3, length: 15 }] },
    { id: 3, x: -60, y: 0, z: 5, edges: [{ to: 2, length: 15 }] },
  ] };
  const run = (last: boolean) => new PatrolApproachPlan(graph, p, p, { x: 1, z: 0 },
    { groundAt: () => ({ y: 0, water: false }), clearAt: () => true }, null, last).advance(1, () => 0);
  expect(run(false)).toBeNull();
  const plan = run(true)!;
  expect([2, 3]).toContain(plan.spawn.id);
  expect(plan.localRoute.at(-1)).toEqual(p);
  for (let i = 1; i < plan.localRoute.length; i++) {
    const a = plan.localRoute[i - 1], b = plan.localRoute[i];
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThanOrEqual(1.5);
  }
});
