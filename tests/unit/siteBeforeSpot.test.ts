import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { Interiors } from '../../src/interiors/Interiors';
import { Metro } from '../../src/transit/Metro';
import { VehicleManager } from '../../src/vehicles/Vehicles';
import { LandmarkQueue } from '../../src/world/landmarkQueue';

/** Památka čeká ve frontě; po postavení zabírá kruh o poloměru 5 m kolem (0, 0). */
function queued() {
  let built = false;
  const world = {
    isAreaLoaded: () => true, tilesNear: () => [],
    tiles: new Map([['0,0', {}]]), manifest: { tileSize: 500 },
    prepareSite: (x: number, z: number) => queue.runNear(x, z, 300),
  };
  const queue = new LandmarkQueue<typeof world>([{ x: 0, z: 0, run: () => { built = true; } }]);
  queue.collect(world);
  const hit = (x: number, z: number) => built && Math.hypot(x, z) < 5;
  const collision = {
    groundAt: () => ({ y: 0, water: false, bridge: false, level: 0 }),
    inside: (x: number, z: number) => hit(x, z),
    resolve: (x: number, z: number) => ({ x: hit(x, z) ? x + 6 : x, z, hit: hit(x, z) }),
    blocksExit: () => false, freeSpot: () => null, standAt: () => 0,
  };
  return { world, queue, collision, hit };
}

describe('místo podle kolizí se vybírá až s památkou z fronty', () => {
  it('výstup z budovy', async () => {
    const { world, queue, collision, hit } = queued();
    const spawn = vi.fn();
    const player = { pos: new Vector3(), heading: 0, mode: 'foot', avatar: { root: new Group() }, collision: {}, spawn };
    const ctx = {
      player, collision, world, scene: new Scene(), hud: { notify: vi.fn() },
      rig: { target: new Vector3(), snap() {}, setMode() {}, collision: {} },
      fade: async (cb: () => unknown) => { await cb(); },
    } as unknown as GameCtx;
    const rooms = new Interiors(ctx);
    Object.assign(rooms, {
      scene: new Scene(), savedCollision: collision, exitPos: { x: 4, z: 0, heading: 0 },
      ultraRooms: { leave() {} },
    });
    expect(queue.size).toBe(1);
    await rooms.exit();
    expect(queue.size).toBe(0);
    const [x, z] = spawn.mock.calls[0];
    expect(hit(x, z)).toBe(false);
  });

  function fleet(parkSpots: { x: number; z: number; h: number }[]) {
    const state = queued();
    const ctx = {
      collision: state.collision, world: state.world, cityPos: new Vector3(10, 0, 0), canTravel: true,
      player: { pos: new Vector3(10, 0, 0), heading: 0, godMode: true },
    };
    const vehicles = Object.assign(Object.create(VehicleManager.prototype), { ctx, vehicles: [], parkSpots }) as VehicleManager;
    return { ...state, vehicles };
  }

  it('vznik vozidla na silnici', () => {
    const { vehicles, queue, hit } = fleet([]);
    const safe = (x: number) => (vehicles as unknown as {
      preparedRoadSpot(c: object, s: object, a: []): boolean;
    }).preparedRoadSpot({ x, z: 0, h: 0, width: 8 }, { radius: 1, width: 2, height: 2, water: false }, []);
    expect(safe(2)).toBe(false);
    expect(queue.size).toBe(0);
    expect(hit(2, 0)).toBe(true);
  });

  it('vznik člunu na vodě u památky', () => {
    const { vehicles, collision } = fleet([]);
    Object.assign(collision, {
      groundAt: () => ({ y: 0, water: true, bridge: false, level: 0 }), hitsBridgeNavigation: () => false,
    });
    const spot = (vehicles as unknown as {
      findWaterSpot(k: 'boat', s: object, x: number, z: number, a: []): { x: number; z: number };
    }).findWaterSpot('boat', { radius: 4, width: 3, height: 3, water: true }, 0, 0, []);
    expect(Math.hypot(spot.x, spot.z)).toBeGreaterThanOrEqual(5);
  });

  it('přistavení auta vynechá stání, které zakryla památka z fronty', () => {
    const { vehicles, queue } = fleet([{ x: 2, z: 0, h: 0 }, { x: 30, z: 0, h: 0 }]);
    expect(vehicles.deliverySpot()?.x).toBe(30);
    expect(queue.size).toBe(0);
  });

  type Spot = Promise<{ e: { x: number } | null; at: { x: number; z: number } } | null>;
  /** cíl se načte až voláním `update`; `free` = co vrátí hledání volného místa */
  function metro(free: (x: number, z: number) => { x: number; z: number } | null, failed = false) {
    const state = queued(), to = { x: 0, z: 0 };
    let loaded = false;
    const early = vi.fn();
    Object.assign(state.world, {
      pinFocus: () => () => {}, travelReady: () => loaded, travelFailed: () => failed, update: () => { loaded = true; },
    });
    const entrance = (x: number) => ({ st: to, x, z: 0, sign: { x, z: 0 } });
    const system = Object.assign(Object.create(Metro.prototype), {
      ctx: { world: state.world, collision: { ...state.collision, freeSpot: (x: number, z: number) => {
        if (!loaded) early();
        return free(x, z);
      } } },
      entrances: [entrance(0), entrance(40)],
    }) as unknown as { arrivalSpot(to: object): Spot };
    return { ...state, early, arrive: () => system.arrivalSpot(to) };
  }

  it('výstup z metra se ptá kolizí až s načteným cílem a památkou z fronty', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    let state: ReturnType<typeof metro> | undefined;
    state = metro((x, z) => state!.hit(x, z) ? null : { x, z });
    // první vchod zakryla památka, vybere se druhý
    expect((await state.arrive())?.e?.x).toBe(40);
    expect(state.queue.size).toBe(0);
    expect(state.early).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('bez volného místa nebo bez načteného cíle metro hráče nikam neumístí', async () => {
    expect(await metro(() => null).arrive()).toBeNull();
    const unloaded = metro((x, z) => ({ x, z }), true);
    expect(await unloaded.arrive()).toBeNull();
    expect(unloaded.early).not.toHaveBeenCalled();
  });

  it('metro zatmí až s připraveným cílem a jen z běžícího snímku', async () => {
    let done!: (v: object) => void, ready = false, asked = 0;
    const fade = vi.fn();
    const ride = { t: 10, dur: 10, distance: 1, to: { name: 'A' }, stops: [], announced: -1, ease: [false, false], left: false, carriage: new Group() };
    const system = Object.assign(Object.create(Metro.prototype), {
      ctx: { fade, renderer: {}, world: { travelReady: () => ready } }, ride, stations: [], camera: new PerspectiveCamera(),
      aimPassengerCamera() {}, passengers: { update() {} }, passengerPeople: { update() {} },
      arrivalSpot: () => new Promise(resolve => { asked++; done = resolve; }),
    }) as unknown as { updateRide(dt: number): void; ride: { spot?: object } | null };
    const found = async () => {
      done({ e: null, at: { x: 0, z: 0 } });
      await vi.waitFor(() => expect(system.ride!.spot).toBeDefined());
    };
    system.updateRide(1);
    system.updateRide(1);
    expect(asked).toBe(1);
    await found();
    // pauza nebo nabídka: snímky neběží, nic se nepřesune
    expect(fade).not.toHaveBeenCalled();
    // okolí cíle se mezitím uvolnilo, hledá se znovu
    system.updateRide(1);
    system.updateRide(1);
    expect(asked).toBe(2);
    expect(fade).not.toHaveBeenCalled();
    await found();
    ready = true;
    system.updateRide(1);
    expect(fade).toHaveBeenCalledOnce();
    expect(system.ride).toBeNull();
  });
});
