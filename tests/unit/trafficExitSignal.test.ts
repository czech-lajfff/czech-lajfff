// Výjezdová stopčára v protilehlé fázi téhož řadiče (#219): vůz čeká mezi stopčarami, červenou neprojíždí.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { IDM, fitsBetweenStopLines, HOLD } from '../../src/roads/trafficLogic';

const C = (name: string) => ROAD_CLASSES.indexOf(name);

describe('výjezdová stopčára: čistá logika', () => {
  it('mezi stopčarami se musí vejít celý vůz a brzdná mezera IDM', () => {
    expect(fitsBetweenStopLines(3.6, 21.4, 4.1)).toBe(true);
    expect(fitsBetweenStopLines(3.65, 9.95, 4.1)).toBe(false);
    expect(fitsBetweenStopLines(0, 4.1 + IDM.minGap, 4.1)).toBe(true);
    expect(fitsBetweenStopLines(0, 4.1 + IDM.minGap - 0.01, 4.1)).toBe(false);
  });
});

function sim(input: RoadGraphInput) {
  const g = new RoadGraph(decodeRoads(encodeRoads(input)));
  const tiles = new Map<string, unknown>();
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) tiles.set(`${x},${z}`, {});
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0, streetAt: () => ({ y: 0, bridge: false }), bridges: { roadDeckAt: () => null, deckAt: () => null } },
    player: { pos: new THREE.Vector3(150, 0, 250), mode: 'foot' },
    audio: { context: null, muted: true, volumes: { effects: 0 } },
    hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear');
  traffic.maxCars = 0;
  traffic.emergencyAt = Infinity;
  traffic.setGraph(g);
  const edge = (a: number, b: number) => { for (let i = 0; i < g.edgeCount; i++) if (g.d.edges.a[i] === a && g.d.edges.b[i] === b) return i; return -1; };
  return { traffic, g, edge };
}

describe('výjezdová stopčára v protilehlé fázi (#219)', () => {
  it('auto dostane zelenou na vlastní stopčáře, nesmí ho navždy zablokovat červená na výjezdu jiné skupiny', () => {
    // křižovatka v uzlu 0, krátký výjezd na sever (uzel 4, 10 m) se semaforem na konci (uzel 4, skupina 1)
    const nodes = [
      { x: 0, z: 0, flags: 0 }, { x: 150, z: 0, flags: 0 }, { x: 0, z: 150, flags: 0 }, { x: -150, z: 0, flags: 0 },
      { x: 0, z: -10, flags: 0 }, { x: 0, z: -150, flags: 0 },
    ];
    const ways = [
      { id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 },
      { id: 2, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 1 },
    ];
    const TWO = EDGE.CAR_F | EDGE.CAR_B;
    const edges = [
      { a: 0, b: 1, way: 0, flags: TWO, shape: [] },
      { a: 0, b: 4, way: 1, flags: TWO | EDGE.SIG_B, shape: [] }, // krátký výjezd na sever: stopčára u uzlu 4 (skupina 1)
      { a: 2, b: 0, way: 1, flags: TWO, shape: [] },
      { a: 3, b: 0, way: 0, flags: TWO | EDGE.SIG_B, shape: [] }, // příjezd od západu: vlastní stopčára u uzlu 0 (skupina 0)
      { a: 4, b: 5, way: 1, flags: TWO, shape: [] },
    ];
    const { traffic, g, edge } = sim({ names: ['Hlavní', 'Příčná'], ways, nodes, edges });
    const e30 = edge(3, 0), e04 = edge(0, 4), e45 = edge(4, 5);
    const own = traffic.signalStops.find((s) => s.edge === e30 && s.forward)!;
    const exit = traffic.signalStops.find((s) => s.edge === e04 && s.forward)!;
    expect(own.ctrl).toBe(exit.ctrl);
    expect(own.group).not.toBe(exit.group);

    const car = traffic.spawnAt(e30, true, 130, 8, 0)!;
    const step = (e: number, junction: boolean) => ({ edge: e, forward: true, turn: 0, len: g.d.edges.len[e], lanes: 1, junction });
    car.route.length = 0;
    car.route.push(step(e04, true), step(e45, false));

    let sawGreen = false, redWait = false, crossedRed = false;
    for (let i = 0; i < 60 * 60 && car.edge !== e45; i++) {
      traffic.update(1 / 60);
      const red = traffic.colorOf(exit) === 'red';
      if (traffic.colorOf(own) === 'green') sawGreen = true;
      if (red && car.edge === e04 && car.v < 0.3 && car.hold === HOLD.red) redWait = true;
      if (red && car.edge === e04 && car.s + car.len / 2 > exit.s) crossedRed = true;
    }
    expect(sawGreen).toBe(true);
    expect(redWait).toBe(true); // zastaví před červenou výjezdovou stopčarou mezi stopčarami
    expect(crossedRed).toBe(false); // červenou nikdy neprojede
    expect(car.edge).toBe(e45);
  });
});
