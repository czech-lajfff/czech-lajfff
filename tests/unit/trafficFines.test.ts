import { describe, expect, it } from 'vitest';
import { encodeRoads, decodeRoads, EDGE } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Offences } from '../../src/roads/Offences';
import { accountTrafficOffence, trafficFine } from '../../src/roads/trafficFines';

describe('sazebník a účtování dopravních přestupků', () => {
  it('používá zjednodušené herní částky podle pásma', () => {
    expect([0, 1, 2, 3, 4].map(band => trafficFine('speed', band))).toEqual([0, 500, 1500, 2500, 7000]);
    expect(trafficFine('red', 0)).toBe(4500);
    expect(trafficFine('wrongWay', 0)).toBe(1000);
    expect(trafficFine('sidewalk', 0)).toBe(1000);
    expect(trafficFine('pedestrian', 0)).toBe(1000);
  });

  it('první přestupek odpustí jako upozornění a další samostatný účtuje jednou', () => {
    expect(accountTrafficOffence(false, 'speed', 2)).toEqual({ firstWarning: true, firstWarningUsed: true, fineKc: 0 });
    expect(accountTrafficOffence(true, 'speed', 2)).toEqual({ firstWarning: false, firstWarningUsed: true, fineKc: 1500 });
  });

  it('opakované vzorky jedné souvislé jízdy vyvolají jediný záznam k účtování', () => {
    const graph = new RoadGraph(decodeRoads(encodeRoads({
      nodes: [{ x: -40, z: 0, flags: 0 }, { x: 40, z: 0, flags: 0 }],
      names: [], ways: [{ id: 1, speed: 20, limit: 20, cls: 0, lanes: 2, w: 6, flags: 0, surf: 0, name: -1 }],
      edges: [{ a: 0, b: 1, way: 0, shape: [], flags: EDGE.CAR_F | EDGE.CAR_B }],
    })));
    const offences = new Offences((_x, _z, y) => ({ bridge: false, y }));
    const vehicle = { kind: 'car', pos: { x: 0, y: 0, z: 0 }, speed: 40 / 3.6 };
    const charged: string[] = [];
    const account = (record: { kind: string }) => charged.push(record.kind);
    offences.update(0.1, 1, graph, vehicle as never, account);
    offences.update(0.1, 1.1, graph, vehicle as never, account);
    offences.update(0.1, 1.2, graph, vehicle as never, account);
    expect(charged).toEqual(['speed']);
    vehicle.speed = 0;
    offences.update(0.1, 1.3, graph, vehicle as never, account);
    vehicle.speed = 40 / 3.6;
    offences.update(0.1, 1.4, graph, vehicle as never, account);
    expect(charged).toEqual(['speed', 'speed']);
  });
});
