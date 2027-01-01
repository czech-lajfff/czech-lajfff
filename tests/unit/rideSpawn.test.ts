import { describe, expect, it, vi } from 'vitest';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { carPose, cyclePose, openWaterHeading, canDriveOff, pickRideSpot, rideCandidates, RideHazards, runwayPoses, type RideTiles, crowded, wideStart } from '../../src/vehicles/rideSpawn';
import { VehicleManager } from '../../src/vehicles/Vehicles';

const road = (t: string, p: number[], extra: Record<string, unknown> = {}) => ({ id: 1, t, w: 8, p: new Float32Array(p), ...extra });
const tile = (roads: ReturnType<typeof road>[], rails: number[][] = [], plazas: number[][] = []): RideTiles => ({
  roads, rails: rails.map((p, i) => ({ id: i, t: 'tram', p: new Float32Array(p) })),
  areas: plazas.map((p, i) => ({ id: i, k: 'plaza' as const, p: new Float32Array(p) })),
});
const fits = () => true;

describe('místa startu režimu Jízda', () => {
  it('nenabídne mosty, tunely, schody, chodníky ani pěší zónu', () => {
    const roads = [road('residential', [0, 0, 0, 100], { bridge: 1 }), road('primary', [20, 0, 20, 100], { tunnel: 1 }),
      road('steps', [40, 0, 40, 100]), road('footway', [60, 0, 60, 100]), road('pedestrian', [80, 0, 80, 100])];
    expect(rideCandidates([tile(roads)], 'car')).toEqual([]);
    expect(rideCandidates([tile(roads)], 'cycle')).toEqual([]);
  });

  it('vyřadí křižovatku, přechod, koleje a pro kola náměstí', () => {
    const hazards = new RideHazards([tile([
      road('residential', [-100, 0, 0, 0, 100, 0]), road('residential', [0, 0, 0, 100]),
      road('footway', [50, -10, 50, 10]),
    ], [[-100, 30, 100, 30]], [[200, 200, 260, 200, 260, 260, 200, 260]])]);
    expect(hazards.blocked(5, 0, 'car')).toBe(true);
    expect(hazards.blocked(52, 1, 'car')).toBe(true);
    expect(hazards.blocked(-40, 31, 'car')).toBe(true);
    expect(hazards.blocked(-40, 0, 'car')).toBe(false);
    expect(hazards.blocked(230, 230, 'car')).toBe(false);
    expect(hazards.blocked(230, 230, 'cycle')).toBe(true);
  });

  it('najde přechod i uprostřed dlouhého šikmého chodníku', () => {
    const hazards = new RideHazards([tile([road('footway', [0, 30, 64, 94]), road('residential', [33, 62.5, 33, 63.5])])]);
    expect(hazards.blocked(33, 63, 'car')).toBe(true);
  });

  it('kolo dá přednost cyklostezce do 300 m, dál bere klidnou ulici', () => {
    const tiles = [tile([road('residential', [0, 0, 0, 100]), road('cycleway', [150, 0, 150, 100])])];
    const candidates = rideCandidates(tiles, 'cycle'), hazards = new RideHazards(tiles);
    expect(pickRideSpot({ x: 0, z: 0 }, candidates, 'cycle', hazards, null, fits)!.x).toBeGreaterThan(140);
    expect(pickRideSpot({ x: -400, z: 0 }, candidates, 'cycle', hazards, null, fits)!.x).toBeLessThan(10);
  });

  it('staví ke kraji nebo do pruhu vpravo po směru jízdy', () => {
    const south = { x: 0, z: 0, h: 0, width: 8, cycleway: false };
    // jede na jih (+z), vpravo je západ (−x)
    expect(cyclePose(south).x).toBeCloseTo(-3.3);
    expect(carPose(south, null).x).toBeCloseTo(-2);
    const east = { ...south, h: Math.PI / 2 };
    expect(carPose(east, null).z).toBeCloseTo(2);
  });

  it('dává na dráze místa od prahu 24 směrem vzletu', () => {
    const poses = runwayPoses({ ref: '06/24', w: 45, length: 3700, ends: [
      { id: '06', x: -3000, z: 0, course: Math.PI / 2 }, { id: '24', x: 700, z: 0, course: -Math.PI / 2 }] });
    expect(poses[0].x).toBeCloseTo(660);
    expect(poses.every(p => Math.abs(p.z) < 1e-6 && p.x < 700 && p.x > 0)).toBe(true);
    expect(Math.sin(poses[0].h)).toBeCloseTo(-1);
  });
});

describe('místo na dráze', () => {
  const runway = { ref: '06/24', w: 45, length: 3700, ends: [
    { id: '06', x: -3000, z: 0, course: Math.PI / 2 }, { id: '24', x: 700, z: 0, course: -Math.PI / 2 }] };
  const find = (hitUntil: number, built = true) => (VehicleManager.prototype as unknown as {
    findRunwaySpot(shape: unknown, actors: unknown[]): { x: number } | null;
  }).findRunwaySpot.call({
    rideSources: { runway: () => (built ? runway : null) }, clearOfActors: () => true,
    ctx: { collision: { groundAt: () => ({ y: 0, water: false, bridge: false }), inside: () => false,
      resolve: (x: number) => ({ hit: x > hitUntil }) } },
  }, { radius: 6.5, height: 3.6 }, []);

  it('přeskočí místo v kolizi se stavbou a bez postaveného letiště nevrátí nic', () => {
    expect(find(1000)!.x).toBeCloseTo(660);
    expect(find(650)!.x).toBeCloseTo(600);
    expect(find(-1)).toBeNull();
    expect(find(1000, false)).toBeNull();
  });
});

describe('přivolání vozidla podle režimu', () => {
  const summon = (gameMode: string, godMode: boolean, kind: string) => {
    const calls = { ride: vi.fn(() => null), road: vi.fn(() => []), water: vi.fn(() => null) };
    const self = {
      ctx: { gameMode, player: { godMode, pos: { x: 0, z: 0 } }, canTravel: true, canSwapRide: true }, rideSpot: calls.ride,
      loadedRoadSpots: calls.road, findWaterSpot: calls.water, nearbyActors: () => [],
      spawnShape: () => ({ radius: 1, width: 1, height: 2, water: kind === 'kayak' }),
    };
    (VehicleManager.prototype.summonGodVehicle as (this: unknown, k: string) => unknown).call(self, kind);
    return calls;
  };

  it('v Real life nic nehledá', () => {
    const calls = summon('real-life', false, 'car');
    expect(calls.ride).not.toHaveBeenCalled();
    expect(calls.road).not.toHaveBeenCalled();
  });

  it('božský režim hledá po svém', () => {
    const calls = summon('god', true, 'car');
    expect(calls.road).toHaveBeenCalledOnce();
    expect(calls.ride).not.toHaveBeenCalled();
  });

  it('Jízda hledá pruh nebo cyklostezku a na vodě míří po proudu', () => {
    expect(summon('ride', false, 'car').ride).toHaveBeenCalledWith('car', expect.anything(), expect.anything(), undefined);
    expect(summon('ride', false, 'ebike').ride).toHaveBeenCalledWith('cycle', expect.anything(), expect.anything(), undefined);
    expect((summon('ride', false, 'kayak').water.mock.calls[0] as unknown[])[5]).toBe(true);
  });
});

describe('start plavidla', () => {
  // řeka podél osy z, břehy v x = ±40
  const river = (x: number) => Math.abs(x) < 40;
  it('odmítne místo do 15 m od břehu', () => {
    expect(openWaterHeading(30, 0, 0, river)).toBeNull();
    expect(openWaterHeading(20, 0, 0, river)).not.toBeNull();
  });
  it('drží směr po proudu, a když míří do břehu, otočí příď do volné vody', () => {
    expect(openWaterHeading(0, 0, 0, river)).toBe(0);
    const h = openWaterHeading(0, 0, Math.PI / 2, river)!;
    expect(Math.abs(Math.sin(h) * 40)).toBeLessThan(40);
  });
  it('v uzavřené tůni nevrátí nic', () => {
    expect(openWaterHeading(0, 0, 0, (x, z) => Math.hypot(x, z) < 25)).toBeNull();
  });
});

describe('z místa startu se dá odjet', () => {
  const pose = { x: 0, z: 0, h: 0 };
  const ground = (height: (x: number, z: number) => number, blocked = (_x: number, _z: number) => false) =>
    ({ height: (x: number, z: number) => height(x, z), blocked: (x: number, z: number) => blocked(x, z) });

  it('na rovině ano, ve svahu ulice také', () => {
    expect(canDriveOff(pose, ground(() => 0))).toBe(true);
    expect(canDriveOff(pose, ground((_x, z) => z * 0.12))).toBe(true);
  });
  it('v korytě pod zdí vedle vozovky ne', () => {
    expect(canDriveOff(pose, ground(x => (x > 4 ? 3.5 : 0)))).toBe(false);
    expect(canDriveOff(pose, ground(x => (x < -4 ? 3.5 : 0)))).toBe(false);
  });
  it('se schodem nebo překážkou před prostředkem ne', () => {
    expect(canDriveOff(pose, ground((_x, z) => (z > 6 ? -2 : 0)))).toBe(false);
    expect(canDriveOff(pose, ground(() => 0, (_x, z) => z > 9 && z < 10.5))).toBe(false);
  });
});

/** přímé úseky [x0, z0, x1, z1, šířka] navazující přes shodné konce */
function fakeGraph(edges: readonly (readonly [number, number, number, number, number])[]) {
  const nodes: [number, number][] = [], node = (x: number, z: number) => {
    const hit = nodes.findIndex(n => n[0] === x && n[1] === z);
    return hit >= 0 ? hit : nodes.push([x, z]) - 1;
  };
  const a = edges.map(e => node(e[0], e[1])), b = edges.map(e => node(e[2], e[3]));
  const adj = nodes.map((_, n) => edges.flatMap((__, e) => (a[e] === n || b[e] === n ? [e] : [])));
  const adjStart = [0];
  for (const list of adj) adjStart.push(adjStart[adjStart.length - 1] + list.length);
  const project = (x: number, z: number, [x0, z0, x1, z1]: readonly number[]) => {
    const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
    return { s: t * Math.hypot(dx, dz), dist: Math.hypot(x - x0 - dx * t, z - z0 - dz * t) };
  };
  return {
    d: { edges: { a, b, flags: edges.map(() => EDGE.CAR_F | EDGE.CAR_B) }, ways: { w: edges.map(e => e[4]), lanes: edges.map(() => 2) } },
    adjStart, adjEdge: adj.flat(), wayOf: (e: number) => e, allowed: () => true,
    forEachSeg: (e: number, fn: (ax: number, az: number, bx: number, bz: number) => void) => fn(edges[e][0], edges[e][1], edges[e][2], edges[e][3]),
    nearest: (x: number, z: number, _mode: string, max: number) => {
      const hits = edges.map((e, edge) => ({ edge, ...project(x, z, e) })).sort((p, q) => p.dist - q.dist);
      return hits[0].dist <= max ? hits[0] : null;
    },
    pointAt: (e: number, s: number) => {
      const [x0, z0, x1, z1] = edges[e], t = s / Math.hypot(x1 - x0, z1 - z0);
      return { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, h: Math.atan2(x1 - x0, z1 - z0) };
    },
  } as never;
}

describe('výběr místa ve světě', () => {
  const road = (z: number, w = 8) => ({ t: 'residential', w, p: [0, z, 200, z] });
  const spot = (ready: (z: number) => boolean, people: (z: number) => boolean = () => false, world: {
    water?: (x: number, z: number) => boolean; hit?: (x: number, z: number, y: number, height: number) => boolean;
    prepare?: (x: number, z: number) => void; graph?: unknown;
  } = {}, height = 2, nearWidth = 12) => {
    const self = {
      ctx: { player: { pos: { x: 0, z: 0 } },
        world: { tiles: new Map([['0,0', { data: { roads: [road(0, nearWidth), road(60, 12)], rails: [], areas: [] } }]]),
          travelReady: (_x: number, z: number) => ready(z), prepareSite: world.prepare },
        collision: { groundAt: (x: number, z: number) => ({ y: 0, bridge: false, water: !!world.water?.(x, z) }),
          resolve: (x: number, z: number, _r: number, y: number, h: number) => ({ hit: !!world.hit?.(x, z, y, h) }) } },
      rideSources: { graph: () => world.graph ?? null, people: (x: number, z: number) => (people(z) ? [{ x, z }] : []) }, roadSpotSafe: () => true,
      peopleAt: (VehicleManager.prototype as unknown as { peopleAt: unknown }).peopleAt,
    };
    return (VehicleManager.prototype.rideSpot as (this: unknown, s: string, shape: unknown, a: unknown[]) => { z: number } | null)
      .call(self, 'car', { radius: 2.5, width: 2, height }, []);
  };

  it('nevybere místo, před kterým je voda nebo překážka ve výši vozu', () => {
    const ahead = (x: number, z: number) => x > 12 && z < 10;
    expect(spot(() => true, undefined, { water: ahead })!.z).toBeGreaterThan(50);
    const lintel = (x: number, z: number, _y: number, height: number) => ahead(x, z) && height > 2.5;
    expect(spot(() => true, undefined, { hit: lintel }, 3.2)!.z).toBeGreaterThan(50);
    expect(spot(() => true, undefined, { hit: lintel }, 2)!.z).toBeLessThan(10);
  });

  it('památku z fronty nechá dostavět jen u vybraného místa a pak hledá dál', () => {
    let built = false;
    const prepare = vi.fn(() => { built = true; });
    const monument = (x: number, z: number) => built && x > 12 && z < 10;
    expect(spot(() => true, undefined, { prepare, hit: monument })!.z).toBeGreaterThan(50);
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it('přeskočí místo na dlaždici bez kolizí', () => {
    expect(spot(() => true)!.z).toBeLessThan(10);
    expect(spot(z => z > 30)!.z).toBeGreaterThan(50);
  });
  it('velký vůz začne na široké ulici, když tam je', () => {
    // bližší ulice má 6 m, vzdálenější 12 m; pruh je kousek vedle osy
    const graph = fakeGraph([[0, 0, 200, 0, 6], [0, 60, 200, 60, 12]]);
    expect(spot(() => true, undefined, { graph }, 2.3, 6)!.z).toBeGreaterThan(50);
    expect(spot(() => true, undefined, { graph }, 1.5, 6)!.z).toBeLessThan(10);
    expect(spot(z => z < 30, undefined, { graph }, 2.3, 6)!.z).toBeLessThan(10);
  });

  it('dá přednost místu bez lidí, ale lidé ho nezakážou', () => {
    expect(spot(() => true, z => z < 30)!.z).toBeGreaterThan(50);
    expect(spot(() => true, () => true)!.z).toBeLessThan(10);
  });
});

describe('start velkého vozu', () => {
  const pose = { x: 0, z: 0, h: 0 }, on = (width: number) => ({ ...pose, width, cycleway: false });

  it('jde po navazujících širokých úsecích do 80 m', () => {
    expect(wideStart(pose, on(11), fakeGraph([[0, -10, 0, 30, 11], [0, 30, 4, 100, 11]]))).toBe(true);
    expect(wideStart(pose, on(11), fakeGraph([[0, -10, 0, 200, 11]]))).toBe(true);
  });
  it('úzká nebo slepá cesta vpřed široká není', () => {
    expect(wideStart(pose, on(11), fakeGraph([[0, -10, 0, 30, 11], [0, 30, 0, 100, 6]]))).toBe(false);
    expect(wideStart(pose, on(11), fakeGraph([[0, -10, 0, 60, 11]]))).toBe(false);
    expect(wideStart(pose, on(11), fakeGraph([[0, -10, 0, 30, 11], [0, 30, 60, 30, 11]]))).toBe(false);
  });
  it('z pruhu nepřeskočí na sousední rovnoběžnou ulici; bez grafu nic nezaručí', () => {
    const two = fakeGraph([[0, -10, 0, 60, 11], [-3, -10, -3, 200, 11]]);
    expect(wideStart({ x: -1.8, z: 10, h: 0 }, { x: 0, z: 10, h: 0, width: 11, cycleway: false }, two)).toBe(false);
    expect(wideStart(pose, on(11), null)).toBe(false);
  });
  it('široké odbočky vedle úzké ulice nestačí', () => {
    const near = fakeGraph([[0, -10, 0, 100, 6], [6, -5, 6, 5, 11], [6, 35, 6, 45, 11], [6, 75, 6, 85, 11]]);
    expect(wideStart(pose, on(6), near)).toBe(false);
  });
});

describe('volno kolem vozu při startu', () => {
  const pose = { x: 0, z: 0, h: 0 }, at = (x: number, z: number, y?: number) => () => [{ x, z, y }];
  it('měří od obrysu, ne od středu', () => {
    expect(crowded(pose, 0, 3.4, 1, at(0, -6.3))).toBe(true);
    expect(crowded(pose, 0, 3.4, 1, at(0, -6.5))).toBe(false);
    expect(crowded(pose, 0, 3.4, 1, at(3.9, 0))).toBe(true);
    expect(crowded(pose, 0, 3.4, 1, at(4.1, 0))).toBe(false);
  });
  it('hlídá cestu před vozem a přehlíží jiné patro', () => {
    expect(crowded(pose, 0, 2, 1, at(2, 12))).toBe(true);
    expect(crowded(pose, 0, 2, 1, at(2, -12))).toBe(false);
    expect(crowded(pose, 0, 2, 1, at(0, 0, 8))).toBe(false);
  });
});
