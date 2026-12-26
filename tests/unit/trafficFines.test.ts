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

it.each(['police', 'ambulance', 'fire', 'responseVan'])('%s má výjimku jen ve vlastním služebním voze s majáky i bez sirény', kind => {
  const graph = new RoadGraph(decodeRoads(encodeRoads({
    nodes: [{ x: -40, z: 0, flags: 0 }, { x: 40, z: 0, flags: 0 }],
    names: [], ways: [{ id: 1, speed: 50, limit: 50, cls: 0, lanes: 1, w: 6, flags: 0, surf: 0, name: -1 }],
    edges: [{ a: 0, b: 1, way: 0, shape: [], flags: EDGE.CAR_F }],
  })));
  const vehicle = { kind, pos: { x: 1, y: 0, z: 0 }, speed: 80 / 3.6, beacons: true, siren: true };
  const offences = new Offences((_x, _z, y) => ({ bridge: false, y }), () => 'red');
  offences.setStops([{ x: 0, z: 0, h: -Math.PI / 2, u0: -3, u1: 3, edge: 0, ctrl: 0, node: 1, group: 0, forward: false, s: 40 }]);
  const reported: string[] = [];
  let time = 0;
  const drive = () => {
    for (const x of [1, -1]) {
      vehicle.pos.x = x;
      offences.update(0.1, time += 0.1, graph, vehicle as never, r => reported.push(r.kind));
    }
    expect(offences.speedLimit).toBe(50);
    return reported.splice(0);
  };
  const violations = ['speed', 'wrongWay', 'red'];
  const other = { ...vehicle };
  offences.onDuty = v => v === other;
  expect(drive()).toEqual(violations);
  offences.onDuty = v => v === vehicle;
  expect(drive()).toEqual([]);
  vehicle.siren = false; // noční výjezd jen s majáky
  expect(drive()).toEqual([]);
  vehicle.siren = true;
  expect(drive()).toEqual([]);
  vehicle.beacons = false;
  expect(drive()).toEqual(violations);
});
