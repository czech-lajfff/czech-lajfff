import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { hash01 } from '../../src/core/util';
import { Places, type Door } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import type { Interiors } from '../../src/interiors/Interiors';
import type { Buildings } from '../../src/world/Buildings';
import type { WorldStream } from '../../src/world/WorldStream';

type Box = { id: number; p: number[] };
const box = (id: number, x0: number, z0: number, x1: number, z1: number): Box => ({ id, p: [x0, z0, x1, z0, x1, z1, x0, z1] });
/** dvě sousední dlaždice; dům 2 patří východní, ale přesahuje hluboko do západní */
const TILES: Record<string, { x: number; buildings: Box[]; pois: { id: number; k: string; x: number; z: number }[] }> = {
  '4,4': { x: 4, buildings: [box(1, 2400, 2200, 2420, 2220)], pois: [
    { id: 11, k: 'shop', x: 2430, z: 2210 }, // 10 m od domu 1, 2 m od domu 2
    { id: 12, k: 'cafe', x: 2470, z: 2240 }, // na dosah má jen dům 2
    { id: 13, k: 'pub', x: 2402, z: 2222 }, // domu 1 se nový soused netýká
  ] },
  '5,4': { x: 5, buildings: [box(2, 2432, 2190, 2560, 2230)], pois: [] },
};

function build(order: string[], blocked = false, moves?: [Door | null, Door, boolean][]): Places {
  const loaded: string[] = [], added: ((t: unknown) => void)[] = [];
  const buildings = { infosNear: () => loaded.flatMap((k) => TILES[k].buildings.map((rec) => ({ rec }))) };
  const collision = {
    onAdded: [], groundAt: () => ({ y: 0, water: false }), freeSpot: (x: number, z: number) => blocked ? null : { x, z },
    resolve: () => ({ hit: false }),
  };
  const world = { tiles: new Map(), tilesNear: () => [] }; // dlaždice bez průchodů
  const ctx = { collision, world, scene: new Scene(), player: { pos: new Vector3(), mode: 'foot' } } as unknown as GameCtx;
  const places = new Places(ctx, { custom: new Map() } as unknown as Interiors, buildings as unknown as Buildings,
    { manifest: {}, onTileLoaded: added, onTileUnloaded: [] } as unknown as WorldStream);
  places.checkRadius = Infinity; // hráč stojí v počátku, dveře dlaždic jsou kilometry daleko
  places.onDoorMoved.push((from, to) => moves?.push([from, to, places.doors.includes(to) && !places.doors.includes(from!)]));
  for (const key of order) {
    loaded.push(key);
    const { x, ...data } = TILES[key];
    for (const cb of added) cb({ key, data, rect: { minX: x * 500, maxX: x * 500 + 500, minZ: 2000, maxZ: 2500 } });
    while (blocked && places.pendingDoorChecks) places.update(0);
  }
  return places;
}
const shopDoorsOf = (order: string[], ids: number[]) => build(order).shopDoors(ids);

function load(order: string[]): { type: string; building?: number; x: number; z: number }[];
function load(order: string[], blocked: true): { doors: number; unreachable: number[] };
function load(order: string[], blocked: false, moves: [Door | null, Door, boolean][]): unknown;
function load(order: string[], blocked = false, moves?: [Door | null, Door, boolean][]): unknown {
  const places = build(order, blocked, moves);
  if (blocked) return { doors: places.doors.length, unreachable: [...places.unreachable.values()].flat().sort() };
  return places.doors.map((d) => ({ type: d.type, building: d.buildingId, x: +d.x.toFixed(2), z: +d.z.toFixed(2) }))
    .sort((a, b) => a.type.localeCompare(b.type));
}

describe('dveře u hranice dlaždic', () => {
  it('nezávisejí na pořadí, v jakém se dlaždice načetly', () => {
    const doors = load(['4,4', '5,4']);
    expect(doors).toEqual(load(['5,4', '4,4']));
    expect(doors.map((d) => [d.type, d.building])).toEqual([['cafe', 2], ['pub', 1], ['shop', 2]]);
  });
  it('bez souseda se přichytí k tomu, co je načtené', () => {
    expect(load(['4,4']).map((d) => [d.type, d.building])).toEqual([['pub', 1], ['shop', 1]]);
  });
  it('po načtení souseda ohlásí přesunutý i nově vzniklý vstup, nový je v seznamu dveří', () => {
    const moves: [Door | null, Door, boolean][] = [];
    load(['4,4', '5,4'], false, moves);
    expect(moves.map(([from, to, listed]) => [from?.buildingId ?? null, to.type, to.buildingId, listed])).toEqual([[1, 'shop', 2, true], [null, 'cafe', 2, true]]);
    const none: typeof moves = [];
    load(['5,4', '4,4'], false, none);
    expect(none).toEqual([]);
  });
  it('mapa nedostane dveře cizího obchodu, který má jen shodný seed', () => {
    // skutečná dvojice z vydaných dat, 4,8 km od sebe
    const far = 11414473521, near = 2202184848, seed = (id: number) => Math.floor(hash01(id) * 1e6);
    expect(seed(far)).toBe(seed(near));
    const { pois } = TILES['4,4'], original = pois[0];
    pois[0] = { ...original, id: near };
    try {
      const [cizi, vlastni] = shopDoorsOf(['4,4', '5,4'], [far, near]);
      expect(cizi).toBeUndefined();
      expect(vlastni).toHaveLength(2);
    } finally { pois[0] = original; }
  });
  it('dva podniky se stejným seedem zůstanou dva', () => {
    // seed má jen milion hodnot, ve skutečných datech se v jedné dlaždici občas opakuje
    const seed = (id: number) => Math.floor(hash01(id) * 1e6), seen = new Map<number, number>();
    let a = 0, b = 100;
    for (; !a; b++) { const s = seed(b); if (seen.has(s)) { a = seen.get(s)!; break; } seen.set(s, b); }
    expect(seed(a)).toBe(seed(b));
    const { pois } = TILES['4,4'], original = [...pois];
    pois.splice(0, pois.length, { ...original[0], id: a }, { ...original[2], id: b });
    try {
      const doors = load(['4,4', '5,4']);
      expect(doors).toEqual(load(['5,4', '4,4']));
      expect(doors).toMatchObject([{ type: 'pub', building: 1 }, { type: 'shop', building: 2 }]);
    } finally { pois.splice(0, pois.length, ...original); }
  });
  it('nedosažitelné dveře se zruší jednou, i když přibývají sousedé', () => {
    expect(load(['5,4', '4,4'], true)).toEqual({ doors: 0, unreachable: [11, 12, 13] });
    expect(load(['4,4', '5,4'], true)).toEqual({ doors: 0, unreachable: [11, 12, 13] });
  });
});

describe('změna kolizí od lodí', () => {
  it('pohyblivý trup nezařadí dveře k ověření a pevné dveře botelu nemění', () => {
    TILES['9,4'] = { x: 9, buildings: [box(3, 4700, 2200, 4720, 2220)], pois: [
      { id: 21, k: 'pub', x: 4702, z: 2222 }, { id: 22, k: 'botel', x: 4760, z: 2210 },
    ] };
    const places = build(['9,4']);
    const notify = (moving: boolean) => {
      for (const cb of (places as unknown as { ctx: GameCtx }).ctx.collision.onAdded) cb(4600, 2100, 4800, 2300, moving);
    };
    while (places.pendingDoorChecks) places.update(0);
    const botel = () => places.doors.find((d) => d.poi === 22)!;
    const before = { ...botel() };
    expect(before).toMatchObject({ x: 4760, z: 2210 });
    notify(true);
    expect(places.pendingDoorChecks).toBe(0);
    notify(false);
    expect(places.pendingDoorChecks).toBe(1); // jen dveře hospody, botel se neověřuje
    while (places.pendingDoorChecks) places.update(0);
    expect(botel()).toEqual(before);
    delete TILES['9,4'];
  });
});

describe('ověřování dveří jen v okolí hráče', () => {
  const tile = () => {
    TILES['9,4'] = { x: 9, buildings: [box(3, 4700, 2200, 4720, 2220)], pois: [{ id: 21, k: 'pub', x: 4702, z: 2222 }] };
    const places = build(['9,4']);
    places.checkRadius = 200;
    delete TILES['9,4'];
    const pos = (places as unknown as { ctx: GameCtx }).ctx.player.pos;
    return { places, pos, door: () => places.doors.find((d) => d.poi === 21)! };
  };
  it('vzdálené dveře čekají a po rychlém přesunu se ověří hned', () => {
    const { places, pos, door } = tile();
    for (let i = 0; i < 10; i++) places.update(1 / 60);
    expect(places.settled(door())).toBe(false);
    expect(places.pendingDoorChecks).toBe(0);
    pos.set(door().x + 20, 0, door().z); // mimo dosah interakce, o hodiny se test nestará
    expect(places.pendingDoorChecks).toBe(1);
    for (let i = 0; i < 20 && !places.settled(door()); i++) places.update(1 / 60); // 1 ms na snímek
    expect(places.settled(door())).toBe(true);
  });
  it('vrtulník najde dveře ověřené dřív, než k nim doletí', () => {
    const { places, pos, door } = tile();
    const { x, z } = door();
    let distance = 600;
    for (; distance > 20 && !places.settled(door()); distance--) { // 60 m/s při 60 snímcích
      pos.set(x - distance, 0, z);
      places.update(1 / 60);
    }
    expect(distance).toBeGreaterThan(150);
  });
  it('vyžádané dveře se ověří i mimo dosah', () => {
    const { places, door } = tile();
    places.verify(door());
    expect(places.pendingDoorChecks).toBe(1);
    for (let i = 0; i < 20 && !places.settled(door()); i++) places.update(1 / 60); // 1 ms na snímek
    expect(places.settled(door())).toBe(true);
  });
  it('uvolněná dlaždice si své kontroly odnese', () => {
    const { places } = tile();
    const inner = places as unknown as { checks: unknown[]; inCourt: unknown[]; removeTile(key: string): void };
    expect(inner.checks.length).toBe(1);
    inner.removeTile('9,4');
    expect(inner.checks.length + inner.inCourt.length).toBe(0);
    expect(places.doors).toEqual([]);
  });
});
