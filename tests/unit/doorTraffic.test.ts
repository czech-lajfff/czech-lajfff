import { expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { GameCtx } from '../../src/core/ctx';
import { decodeRoads, encodeRoads, ROAD_CLASSES, EDGE, WAY } from '../../src/data/roadCodec.mjs';
import { availableExit, occupiedExit } from '../../src/interiors/doorExit';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

it('vůz před prahem odjede i při zastavené venkovní smyčce', async () => {
  const g = new RoadGraph(decodeRoads(encodeRoads({
    names: [''],
    ways: [{ id: 1, cls: ROAD_CLASSES.indexOf('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 }],
    nodes: [0,200,400].map(x => ({ x, z: 50, flags: 0 })),
    edges: [0,1].map(a => ({ a, b: a + 1, way: 0, flags: EDGE.CAR_F | EDGE.CAR_B, shape: [] })),
  })));
  const ctx = {
    scene: new Scene(), camera: new PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles: new Map([['0,0', {}]]) },
    time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 },
    player: { pos: new Vector3(0, 0, 0), mode: 'foot' },
    audio: { context: null, muted: true, volumes: { effects: 0 } }, hud: { notify() {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear');
  traffic.maxCars = 0;
  traffic.setGraph(g);
  const car = traffic.spawnAt(0, true, 80, 10, 0)!;
  const door = { x: car.x, z: car.z, heightHint: car.y };
  const free = () => !occupiedExit(door, [{
    x: car.x, z: car.z, y: car.y, heading: car.h, bottom: car.y, top: car.y + car.spec.height,
    width: car.spec.width, length: car.spec.length,
  }]);
  expect(free()).toBe(false);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    const exit = availableExit([door], free, dt => traffic.updateTitle(dt, door));
    await vi.advanceTimersByTimeAsync(2000);
    expect(await exit).toBe(door);
    expect(traffic.cars).toContain(car);
    expect(car.x - door.x).toBeGreaterThan(car.spec.length / 2);
    expect(traffic.t).toBeLessThan(2);
  } finally { vi.useRealTimers(); }
});
