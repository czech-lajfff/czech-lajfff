import { describe, expect, it } from 'vitest';
import { decodeRoads, EDGE, encodeRoads, ROAD_CLASSES, WAY } from '../../src/data/roadCodec.mjs';
import { mergeLateral, previewMerges, previewOrphanRamps } from '../../src/roads/previewTraffic';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { lanesShared } from '../../src/roads/trafficLogic';

const graphOf = (roads: [number, number, number, number, string][]) =>
  new RoadGraph(decodeRoads(encodeRoads({
    names: [],
    nodes: Array.from({ length: 5 }, (_, i) => ({ x: i * 50, z: (i % 2) * 10, flags: 0 })),
    ways: roads.map(([, , id, lanes, cls]) => ({
      id, lanes, cls: ROAD_CLASSES.indexOf(cls), speed: 70, w: 14, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: -1,
    })),
    edges: roads.map(([a, b], way) => ({ a, b, way, flags: EDGE.CAR_F, shape: [] })).sort((a, b) => a.a - b.a),
  })));

describe('Pruhy a nedokončené rampy náhledu s Blankou', () => {
  it('ponechá rampě pravý pruh a průběžnému směru oba levé, jen při ověřeném napojení', () => {
    const roads: Parameters<typeof graphOf>[0] = [
      [0, 2, 179858562, 2, 'trunk'], [2, 4, 302406273, 3, 'trunk'], [1, 2, 302406330, 1, 'trunk_link'],
    ];
    // Kodek vyžaduje seřazené cesty podle ID a hrany podle počátečního uzlu.
    const g = graphOf(roads);
    expect([...previewMerges(g, true)]).toEqual([[1, { exit: 2, firstLane: 0 }], [0, { exit: 2, firstLane: 1 }]]);
    expect(previewMerges(g, false).size).toBe(0);
    roads[1][3] = 2;
    expect(previewMerges(graphOf(roads), true).size).toBe(0);

    const lane = (n: number) => ({ lane: n, fromLane: n, laneT: 1 });
    expect(lanesShared(lane(0), lane(0), 3, 1)).toBe(false);
    expect(lanesShared(lane(0), lane(1), 3, 1)).toBe(true);
    expect(lanesShared({ ...lane(1), laneT: 0.5, fromLane: 0 }, lane(1), 3, 1)).toBe(true);
    expect([50, 22.5, 0].map(d => mergeLateral(1.8, 0, d))).toEqual([1.8, 0.9, 0]);
  });

  it('nepošle AI do společného slepého hrdla ani do jeho slepé přívodní hrany', () => {
    const roads: Parameters<typeof graphOf>[0] = [
      [0, 1, 1, 1, 'trunk_link'], [0, 4, 2, 1, 'trunk'],
      [1, 3, 198091430, 1, 'trunk_link'], [2, 3, 1561747875, 1, 'trunk_link'],
    ];
    const g = graphOf(roads);
    expect([...previewOrphanRamps(g, true)].sort()).toEqual([0, 2, 3]);
    expect(previewOrphanRamps(g, false).size).toBe(0);
    expect(previewOrphanRamps(graphOf([...roads, [3, 4, 2000000000, 1, 'trunk']]), true).size).toBe(0);
  });
});
