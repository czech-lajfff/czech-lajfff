import { describe, expect, it } from 'vitest';
import {
  buildWalkGraph, chooseWalkDestination, nearestWalkNode, walkDistances, walkPathLength, walkRoute,
  type WalkGraph, type WalkNode,
} from '../../src/sports/chaseLogic';

const flat = () => ({ y: 0, water: false });
const clear = () => true;
// Ruční graf: čtyři uzly v řadě po 100 m s obousměrnými hranami.
const line = (n = 4): WalkGraph => {
  const nodes: WalkNode[] = Array.from({ length: n }, (_, i) => ({
    id: i, x: i * 100, y: 0, z: 0,
    edges: [
      ...(i > 0 ? [{ to: i - 1, length: 100 }] : []),
      ...(i < n - 1 ? [{ to: i + 1, length: 100 }] : []),
    ],
  }));
  return { nodes };
};

describe('chaseLogic buildWalkGraph okraje', () => {
  it('cestu v tunelu přeskočí úplně', () => {
    const graph = buildWalkGraph([
      { id: 1, t: 'footway', tunnel: 1, p: [0, 0, 10, 0] },
      { id: 2, t: 'footway', p: [20, 0, 30, 0] },
    ], flat, clear);
    expect(nearestWalkNode(graph, { x: 0, y: 0, z: 0 }, 1)).toBeNull();
    expect(nearestWalkNode(graph, { x: 25, y: 0, z: 0 }, 1)).not.toBeNull();
  });

  it('vodní povrch uprostřed cesty síť rozpojí na dvě části', () => {
    const graph = buildWalkGraph(
      [{ id: 1, t: 'footway', p: [0, 0, 12, 0] }],
      (x) => ({ y: 0, water: x > 4 && x < 9 }),
      clear,
    );
    const start = nearestWalkNode(graph, { x: 0, y: 0, z: 0 }, 1)!;
    const end = nearestWalkNode(graph, { x: 12, y: 0, z: 0 }, 1)!;
    expect(walkRoute(graph, start, end)).toBeNull();
  });

  it('nekonečná výška terénu vzorek přeskočí stejně jako voda', () => {
    const graph = buildWalkGraph(
      [{ id: 1, t: 'footway', p: [0, 0, 12, 0] }],
      (x) => ({ y: x > 4 && x < 9 ? Number.NaN : 0, water: false }),
      clear,
    );
    const start = nearestWalkNode(graph, { x: 0, y: 0, z: 0 }, 1)!;
    const end = nearestWalkNode(graph, { x: 12, y: 0, z: 0 }, 1)!;
    expect(walkRoute(graph, start, end)).toBeNull();
  });

  it('dva průchody posunuté o půl metru sdílejí uzly, o dva metry už ne', () => {
    const merged = buildWalkGraph([
      { id: 1, t: 'footway', p: [0, 0, 10, 0] },
      { id: 2, t: 'footway', p: [0, 0.5, 10, 0.5] },
    ], flat, clear);
    expect(merged.nodes).toHaveLength(5);
    const apart = buildWalkGraph([
      { id: 1, t: 'footway', p: [0, 0, 10, 0] },
      { id: 2, t: 'footway', p: [0, 2, 10, 2] },
    ], flat, clear);
    expect(apart.nodes).toHaveLength(10);
    const a = nearestWalkNode(apart, { x: 0, y: 0, z: 0 }, 1)!;
    const b = nearestWalkNode(apart, { x: 10, y: 0, z: 2 }, 1)!;
    expect(walkRoute(apart, a, b)).toBeNull();
  });
});

describe('chaseLogic dotazy na hotovém grafu', () => {
  it('nearestWalkNode na přesnou maximální vzdálenost nesáhne a výšku počítá do vzdálenosti', () => {
    const graph = line(1);
    expect(nearestWalkNode(graph, { x: 5, y: 0, z: 0 }, 5)).toBeNull();
    expect(nearestWalkNode(graph, { x: 5, y: 0, z: 0 }, 5.001)).toBe(0);
    expect(nearestWalkNode(graph, { x: 0, y: 5, z: 0 }, 6)).toBe(0);
    expect(nearestWalkNode(graph, { x: 0, y: 5, z: 0 }, 5)).toBeNull();
  });

  it('walkRoute pro stejný uzel vrací jednočlennou cestu a pro chybějící či nedosažitelný null', () => {
    const graph = line();
    expect(walkRoute(graph, 2, 2)).toEqual([2]);
    expect(walkRoute(graph, 0, 999)).toBeNull();
    expect(walkRoute(graph, 999, 0)).toBeNull();
    const broken: WalkGraph = { nodes: graph.nodes.map(n => ({ ...n, edges: [] })) };
    expect(walkRoute(broken, 0, 3)).toBeNull();
  });

  it('walkDistances ořízne vzdálenosti maximem a pro chybějící start vrací nekonečna', () => {
    const graph = line();
    const near = walkDistances(graph, 0, 150);
    expect(near[0]).toBe(0);
    expect(near[1]).toBe(100);
    expect(near[2]).toBe(Infinity);
    expect(near[3]).toBe(Infinity);
    expect(walkDistances(graph, 999)[0]).toBe(Infinity);
  });

  it('chooseWalkDestination volí podle náhody jen z povoleného pásma vzdáleností a náhodu 1 ořízne', () => {
    const graph = line();
    // Pásmo 55–225 m: uzly 1 (100 m) a 2 (200 m).
    expect(chooseWalkDestination(graph, 0, () => 0, 55, 225)).toBe(1);
    expect(chooseWalkDestination(graph, 0, () => 0.999, 55, 225)).toBe(2);
    expect(chooseWalkDestination(graph, 0, () => 1, 55, 225)).toBe(2);
    expect(chooseWalkDestination(graph, 0, () => -1, 55, 225)).toBe(1);
  });

  it('walkPathLength sčítá jen skutečné hrany a chybějící spoj počítá nulou', () => {
    const graph = line();
    expect(walkPathLength(graph, [0, 1, 2, 3])).toBe(300);
    expect(walkPathLength(graph, [0, 2])).toBe(0);
    expect(walkPathLength(graph, [1])).toBe(0);
    expect(walkPathLength(graph, [])).toBe(0);
  });
});
