import { describe, expect, it, vi } from 'vitest';
import { buildWalkGraph, buildWalkGraphSteps, IncrementalWalkDistances, walkDistances } from '../../src/sports/chaseLogic';
import { patrolSpawn, routeAway, routeToPlayer } from '../../src/law/arrestRoute';
const graph = buildWalkGraph([{ id: 1, t: 'footway', p: [-80, 0, 80, 0] }, { id: 2, t: 'footway', p: [0, 55, 60, 55] }], () => ({ y: 0, water: false }), () => true);
const player = { x: 0, y: 0, z: 0 }, camera = player, direction = { x: 1, z: 0 };
describe('trasa policejní hlídky', () => {
  it('vybere dosažitelný uzel za kamerou mezi 40 a 70 metry', () => {
    const id = patrolSpawn(graph, player, camera, direction);
    expect(id).not.toBeNull();
    const node = graph.nodes[id!];
    expect(node.x).toBeLessThanOrEqual(-40);
    expect(routeToPlayer(graph, node, player)).not.toBeNull();
  });
  it('najde vzdálenější připojený chodník i když je nejbližší úsek odříznutý', () => {
    const split = buildWalkGraph([{ id: 1, t: 'footway', p: [-2, 0, 2, 0] }, { id: 2, t: 'footway', p: [-70, 15, 0, 15] }], () => ({ y: 0, water: false }), () => true);
    const spawn = patrolSpawn(split, player, camera, direction);
    expect(spawn).not.toBeNull();
    expect(routeToPlayer(split, split.nodes[spawn!], player)).not.toBeNull();
    expect(routeToPlayer(split, split.nodes[spawn!], player, () => false)).toBeNull();
  });
  it('ověří přímý úsek až u prvního vhodného uzlu', () => {
    const clear = vi.fn(() => true);
    expect(patrolSpawn(graph, player, camera, direction, clear)).not.toBeNull();
    expect(clear).toHaveBeenCalledTimes(1);
  });
  it('vede odchod mimo dohled po spojené trase', () => {
    const route = routeAway(graph, player, player, camera, direction);
    expect(route).not.toBeNull();
    expect(graph.nodes[route!.at(-1)!].x).toBeLessThanOrEqual(-40);
  });
  it('bez vhodné trasy nebo směru kamery vrací null', () => {
    expect(patrolSpawn(graph, player, camera, { x: 0, z: 0 })).toBeNull();
    expect(routeToPlayer(graph, { x: 1000, y: 0, z: 1000 }, player)).toBeNull();
  });
  it('prohledá graf postupně se stejnými vzdálenostmi jako úplné hledání', () => {
    const search = new IncrementalWalkDistances(graph, 0);
    let time = 0, calls = 0;
    while (!search.advance(time + 2, () => time++)) calls++;
    expect(calls).toBeGreaterThan(0);
    const expected = walkDistances(graph, 0, Infinity);
    for (const n of graph.nodes) expect(search.distanceTo(n.id)).toBe(expected[n.id]);
    const reachable = graph.nodes.find(n => n.id !== 0 && Number.isFinite(expected[n.id]))!;
    expect(search.routeTo(reachable.id)?.at(-1)).toBe(reachable.id);
    expect(search.routeTo(reachable.id)?.[0]).toBe(0);
    const unreachable = graph.nodes.find(n => !Number.isFinite(expected[n.id]))!;
    expect(search.routeTo(unreachable.id)).toBeNull();
  });
  it('sestaví graf po jednotlivých krocích bez změny výsledku', () => {
    const roads = [{ id: 1, t: 'footway', p: [-20, 0, 20, 0] }];
    const ground = () => ({ y: 0, water: false });
    const steps = buildWalkGraphSteps(roads, ground, () => true);
    let result = steps.next(), count = 0;
    while (!result.done) { count++; result = steps.next(); }
    expect(count).toBeGreaterThan(1);
    expect(result.value).toEqual(buildWalkGraph(roads, ground, () => true));
  });
  it('při pozastavené kolizní kontrole zachová stejné uzly a hrany', () => {
    const roads = [{ id: 1, t: 'footway', p: [-20, 0, 20, 0] }], seen = new Set<string>();
    const ground = () => ({ y: 0, water: false });
    const steps = buildWalkGraphSteps(roads, ground, (x, z, y) => {
      const key = `${x},${z},${y}`; if (!seen.has(key)) { seen.add(key); return undefined; } return true;
    });
    let result = steps.next();
    while (!result.done) result = steps.next();
    expect(result.value).toEqual(buildWalkGraph(roads, ground, () => true));
  });
});
