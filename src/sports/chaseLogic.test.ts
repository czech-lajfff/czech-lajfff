import { describe, expect, it } from 'vitest';
import { buildWalkGraph, chooseWalkDestination, nearestWalkNode, walkPathLength, walkRoute } from './chaseLogic';

const surface = (_x: number, _z: number, _hint: number) => ({ y: 0, water: false });

describe('street-chase pedestrian network', () => {
  it('builds from loaded footpaths, connects a junction and ignores other road types', () => {
    const graph = buildWalkGraph([
      { id: 1, t: 'footway', p: [0, 0, 8, 0] },
      { id: 2, t: 'steps', p: [4, -4, 4, 0] },
      { id: 3, t: 'residential', p: [8, 0, 20, 0] },
    ], surface, () => true);
    const start = nearestWalkNode(graph, { x: 0, y: 0, z: 0 }, 1)!;
    const branch = nearestWalkNode(graph, { x: 4, y: 0, z: 0 }, 1)!;
    const stair = nearestWalkNode(graph, { x: 4, y: 0, z: -4 }, 1)!;
    const route = walkRoute(graph, start, stair)!;
    expect(graph.nodes[branch].edges.length).toBe(3);
    expect(graph.nodes[stair].edges.length).toBe(1);
    expect(walkPathLength(graph, route)).toBeCloseTo(8);
    expect(nearestWalkNode(graph, { x: 15, y: 0, z: 0 }, 2)).toBeNull();
  });

  it('does not route through water, blocked collision segments or a disconnected path', () => {
    const graph = buildWalkGraph([
      { id: 10, t: 'footway', p: [0, 0, 12, 0] },
      { id: 11, t: 'path', p: [12, 0, 18, 0] },
    ], (x, z, hint) => ({ y: x > 14 ? hint : 0, water: x > 14 && z < 1 }),
    x => !(x > 5 && x < 7) && !(x > 12 && x < 15));
    const start = nearestWalkNode(graph, { x: 0, y: 0, z: 0 }, 1)!;
    const nearBlocked = nearestWalkNode(graph, { x: 4, y: 0, z: 0 }, 1)!;
    const farSide = nearestWalkNode(graph, { x: 10, y: 0, z: 0 }, 1)!;
    const beyond = nearestWalkNode(graph, { x: 17, y: 0, z: 0 }, 1);
    expect(walkRoute(graph, start, nearBlocked)).not.toBeNull();
    expect(walkRoute(graph, start, farSide)).toBeNull();
    expect(beyond).toBeNull();
  });

  it('selects a destination reachable by the generated path network', () => {
    const graph = buildWalkGraph([{ id: 1, t: 'pedestrian', p: [0, 0, 100, 0] }], surface, () => true);
    const start = nearestWalkNode(graph, { x: 0, y: 0, z: 0 }, 1)!;
    const goal = chooseWalkDestination(graph, start, () => 0.99, 55, 75)!;
    expect(walkPathLength(graph, walkRoute(graph, start, goal)!)).toBeGreaterThanOrEqual(55);
    expect(walkPathLength(graph, walkRoute(graph, start, goal)!)).toBeLessThanOrEqual(75);
  });
});
