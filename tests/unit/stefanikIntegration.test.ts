import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { railHead } from '../../src/roads/raisedFaces';
import { buildRoofIndex, indexedRoofHeight } from '../../src/world/roofIndex';
import { RAISED_GRID } from '../../src/world/raisedRoads';
import { STEFANIK_COVER_LIFT } from '../../src/world/stefanikRoadSurface';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareSignals } from '../../src/roads/signals';
import { pedRig, quietRoads } from './support/pedRig';

vi.mock('../../src/roads/laneSymbols', () => ({ laneSymbols: () => ({ dispose() {} }) }));
import { readFileSync } from 'node:fs';
import { GameTime } from '../../src/core/GameTime';
import { Embankments } from '../../src/world/embankment';
import { Object3D, Scene, BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { KIND, RAIL_BED_ONLY, RAIL_STEADY, roadGeoTransfer } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { stefanikAxis, stefanikPlan, stefanikProfile } from '../../src/world/stefanikProfile';
import { stefanikBasePaint, stefanikRailHeads, stefanikSurfaceIds } from '../../src/world/stefanikRoadSurface';
import { stefanikRoads, StefanikSurface } from '../../src/world/stefanikSurface';
import { addCurbs } from '../../src/world/ultra/curbs';
import { RoadMeshes } from '../../src/roads/RoadMeshes';
import type { LoadedTile, TileListener, WorldStream } from '../../src/world/WorldStream';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { Polyline } from '../../src/core/util';
import { Player } from '../../src/player/Player';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const world = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
const ids = stefanikSurfaceIds(world);
const local = { ...world, bridges: world.bridges.filter(w => ids.has(w.id)), bridgeRails: world.bridgeRails.filter(r => ids.has(r.id)) };
const quays = fitStartTerrain(grid, world);
levelStreetGround(grid);
const water = new RiverMask(world.water, readRiver(), world.bbox);
const terrain = new Terrain(grid, world.bbox, water, 1);
const bridges = new Bridges(local, terrain);
const collision = new Collision(terrain, bridges);
const { point } = stefanikAxis;
// nábřeží Edvarda Beneše před mostem stojí nad zemí, jeho výšku dodá dlaždice silnic
const data = readRoads('public/data/roads.bin');
const northRoads = new RoadIndex(data).build(decodeTile(read('world/t_0_-2.bin')), grid);
collision.setBanks('0,-2', banksOf(northRoads));
collision.setRaisedRoads('0,-2', raisedOf(northRoads), { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });

// Tyto tři zkoušky používají tutéž geometrii workeru. Každá dostane vlastní kopii,
// protože skutečný přenos do hlavního vlákna odpojí její buffery.
const roadTile = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer)
  .build(decodeTile(read('world/t_0_-2.bin')), grid);

/** vyvýšené plochy po úpravě pásů; hra je počítá po snímcích */
function raisedAfter(list: Parameters<typeof stefanikRoads>[1]) {
  const steps = stefanikRoads(bridges.stefanik!, list)!.raised!;
  for (let n = 1; ; n++) {
    const step = steps.next();
    if (step.done) { expect(n).toBeGreaterThan(4); return step.value; }
  }
}

/** všechny výšky trojúhelníků v bodě */
function heightsOf(data: Float32Array) {
  const cells = new Map<number, number[]>(), index = buildRoofIndex(data, RAISED_GRID);
  for (let at = 0; at < index.length; at += 2 + index[at + 1]) cells.set(index[at], [...index.subarray(at + 2, at + 2 + index[at + 1])]);
  return (x: number, z: number) => {
    const out: number[] = [], key = Math.floor((z - RAISED_GRID.minZ) / RAISED_GRID.cell) * RAISED_GRID.nx + Math.floor((x - RAISED_GRID.minX) / RAISED_GRID.cell);
    for (const i of cells.get(key) ?? []) { const y = indexedRoofHeight(data, i, x, z); if (y !== undefined) out.push(y); }
    return out;
  };
}

describe('Štefánikův most ve hře', () => {
  it('zastaví postavu i auto na vykresleném parapetu, průchod pod ním zůstane volný', () => {
    const x = 380.9, z = -838, y = bridges.stefanik!.deckAt(382.58, -838.25)!;
    const guard = collision.segmentsNear(x, z, 2).find(s => s.noGrip &&
      Math.min(s.az, s.bz) < z && Math.max(s.az, s.bz) > z &&
      Math.abs(s.ax + (s.bx - s.ax) * (z - s.az) / (s.bz - s.az) - x) < 0.3);
    expect(guard).toBeDefined();
    expect(collision.resolve(x, z, 0.35, y).hit).toBe(true);
    expect(collision.resolve(x, z, 0.9, y + 0.1, 1.5).hit).toBe(true);
    expect(collision.resolve(x, z, 0.9, y - 3.5, 1.5).hit).toBe(false);
    // Ani vysoké vozidlo v podjezdu těsně pod deskou o parapet nahoře nezavadí.
    expect(collision.resolve(x, z, 0.9, y - 2.3, 2.4).hit).toBe(false);
    expect(collision.gripSegmentsNear(x, z, 2)).not.toContain(guard);
  });

  it('na předmostí drží vyvýšené plochy jen tam, kde po oříznutí zůstala kresba', () => {
    const list = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer).build(decodeTile(read('world/t_0_-2.bin')), grid);
    const col = new Collision(terrain, bridges);
    col.setRaisedRoads('0,-2', raisedOf(list), { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });
    // chodník ústím křižovatky ležel 0,5 m nad krytem: odříznutý je na obou místech a chodec stojí na krytu
    const island = [373.1, -865.9] as const, gone = [380.9, -868.3] as const;
    // výška, na které stojí chodec (`Collision.drawnStreetAt`)
    expect(col.drawnStreetAt(...gone, 12.4)).toBeGreaterThan(11.9);
    col.setRaisedRoads('0,-2', raisedAfter(list), { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });
    expect(col.drawnStreetAt(...island, 12.4)).toBeCloseTo(bridges.stefanik!.deckAt(...island)!, 2);
    // odříznutý pás zmizel a zůstal jen kryt, po kterém se chodí
    expect(col.drawnStreetAt(...gone, 12.4)).toBeCloseTo(bridges.stefanik!.deckAt(...gone)!, 2);
    // nález revize: za krajem krytu leží jen nakreslený kraj vozovky předmostí (11,83), plocha drží jeho výšku a nic nad ním
    expect(col.drawnStreetAt(356.5124, -884.5014, 12.2991)).toBeCloseTo(11.79, 1);
    // dlouhý trojúhelník, který má kryt jen u těžiště, nesmí čnít nad kresbu
    expect(col.drawnStreetAt(384.6, -888, 12.4)).toBeLessThan(11.91);
    // na kraji vozovky pod krytem dál jezdí auto po nakresleném krytu, nepropadne o metr
    expect(col.drawnStreetAt(461.2, -900.8, 10.9)).toBeGreaterThan(10.7);
  });

  it('během krokovaného výpočtu nestojí chodec výš než na mainu a po výměně ploch platí nový stav', () => {
    const rect = { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 };
    const list = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer).build(decodeTile(read('world/t_0_-2.bin')), grid);
    const col = new Collision(terrain, bridges);
    col.setRaisedRoads('0,-2', raisedOf(list), rect);
    const { ctx, peds } = pedRig(0, 0);
    ctx.terrain.heightAt = (x, z) => terrain.heightAt(x, z);
    ctx.collision = col;
    // chodník bez ulice (nápověda z terénu) a chodník ulice na předmostí ve výšce 11,9 m (nápověda 12,4 m)
    const tops = [undefined, 11.9];
    ctx.terrain.streetTop = (id) => tops[id];
    const walker = (x: number, z: number, id: number) => (peds as unknown as { groundY(p: unknown, x: number, z: number): number })
      .groundY({ src: { road: { id } }, bridge: false }, x, z);
    // main 3c0c507baf chodce nezvedá a plochy po úpravě pásů nemění
    const main = (x: number, z: number, id: number) => col.feetAt(x, z, Math.max(terrain.heightAt(x, z), tops[id] ?? -Infinity) + 0.5);
    const spots: [number, number, number][] = [[380.9, -868.3, 1]];
    for (let x = 340; x <= 480; x += 1) for (let z = -915; z <= -850; z += 1) spots.push([x, z, 0], [x, z, 1]);
    const before = spots.map(([x, z, id]) => main(x, z, id));
    const world = { onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[], onTileRoads: [], forEachTile: () => {} };
    const surface = Object.assign(new Object3D(), { geometry: new BufferGeometry() });
    surface.geometry.computeBoundingSphere();
    const cover = {
      mesh: surface, raised: null as Generator<void, unknown> | null, setHigh() {},
      unload() { this.raised = null; },
      load(l: Parameters<typeof stefanikRoads>[1]) { const next = stefanikRoads(bridges.stefanik!, l)!; this.raised = next.raised; return next.roads; },
    };
    let replaced = 0;
    const meshes = new RoadMeshes(world as unknown as WorldStream, cover as unknown as StefanikSurface, undefined,
      (t, faces) => { replaced++; col.setRaisedRoads(t.key, faces, t.rect); }, (key, r) => col.holdRaised(key, r));
    const tile = { key: '0,-2', rect, data: { roads: [], areas: [] }, render: { roads: list } } as unknown as LoadedTile;
    const load = () => world.onTileLoaded.forEach(fn => fn(tile));
    const frame = () => meshes.updateVisibility(new Vector3(410, 400, -880));
    const notAboveMain = () => expect(spots.filter(([x, z, id], i) => walker(x, z, id) > before[i] + 1e-6)).toEqual([]);

    // uvolnění uprostřed výpočtu: zámek nesmí zůstat viset
    load();
    for (let i = 0; i < 5; i++) frame();
    notAboveMain();
    world.onTileUnloaded.forEach(fn => fn(tile));
    expect(col.raisedStale(380.9, -868.3)).toBe(false);
    for (let i = 0; i < 40; i++) frame();
    expect(replaced).toBe(0);

    load();
    let steps = 0;
    for (; !replaced && steps < 100; steps++) {
      expect(col.raisedStale(380.9, -868.3)).toBe(true);
      // původní plochy tu drží ulici o 45 cm nad krytem, bez zámku by ji větev převzala
      expect(col.drawnStreetAt(380.9, -868.3, 12.4)).toBeGreaterThan(before[0] + 0.3);
      notAboveMain();
      frame();
    }
    expect(steps).toBeGreaterThan(4);
    expect(col.raisedStale(380.9, -868.3)).toBe(false);
    const deck = bridges.stefanik!.deckAt(380.9, -868.3)!;
    expect(before[0]).toBeCloseTo(deck, 1); // na mainu stojí chodec na mostovce, původní pás nad ním ho nezvedá
    expect(walker(380.9, -868.3, 1)).toBeCloseTo(main(380.9, -868.3, 1), 6);
    expect(walker(380.9, -868.3, 1)).toBeCloseTo(deck, 1);
    // po výměně ploch se zámek pustí a zapadlého na krytu větev zase zvedá
    const lifted = spots.filter(([x, z, id]) => walker(x, z, id) > main(x, z, id) + 0.05).length;
    const changed = spots.filter(([x, z, id], i) => Math.abs(walker(x, z, id) - before[i]) > 0.05).length;
    console.log('po výměně jinak', changed, 'zvednutých', lifted, 'z', spots.length, 'bod', before[0].toFixed(3), walker(380.9, -868.3, 1).toFixed(3));
    expect(changed).toBeGreaterThan(20);
  }, 120_000);

  it('v husté síti kolem krytu a předmostí odpovídá každá zachytitelná výška kresbě nebo terénu a pod krytem žádná nechybí', () => {
    const list = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer).build(decodeTile(read('world/t_0_-2.bin')), grid);
    const roads = stefanikRoads(bridges.stefanik!, list)!.roads;
    const raised = raisedAfter(list), col = new Collision(terrain, bridges);
    const inner = col as unknown as { streetTerrain(x: number, z: number): number; raisedRoads: { at(x: number, z: number, hint: number): number } };
    col.setRaisedRoads('0,-2', raised, { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });
    // všechno nakreslené: pásy po úpravě, kryt a mostovka
    const triangles: number[] = [];
    const add = (position: ArrayLike<number>, index?: ArrayLike<number> | null) => {
      for (let t = 0; t < (index ? index.length : position.length / 3); t++) {
        const i = (index ? index[t] : t) * 3;
        triangles.push(position[i], position[i + 1], position[i + 2]);
      }
    };
    for (const g of roads) if (g) add(g.position, g.index);
    // po čem se dá jet: bez ocelových hlav kolejnic, ty samy nad vyříznutým ložem auto neunesou
    const solid: number[] = [];
    for (const g of roads) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const v = g.index[t] * 4;
      if (!railHead((g.road[v + 3] >> 8) & 15, g.road[v])) for (let k = 0; k < 3; k++) solid.push(...g.position.subarray(g.index[t + k] * 3, g.index[t + k] * 3 + 3));
    }
    const cover = bridges.stefanik!.faces.position, deck = bridges.stefanik!.deck;
    add(cover);
    solid.push(...cover);
    add(deck.getAttribute('position').array, deck.getIndex()!.array);
    const heights = heightsOf(new Float32Array(triangles)), faces = heightsOf(raised.faces), covered = heightsOf(cover), before = heightsOf(raisedOf(list)!.faces), rideable = heightsOf(new Float32Array(solid));
    const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
    for (let i = 0; i < cover.length; i += 3) {
      bounds.minX = Math.min(bounds.minX, cover[i] - 30); bounds.maxX = Math.max(bounds.maxX, cover[i] + 30);
      bounds.minZ = Math.min(bounds.minZ, cover[i + 2] - 30); bounds.maxZ = Math.max(bounds.maxZ, cover[i + 2] + 30);
    }
    const invisible: string[] = [], missing: string[] = [], dropped: string[] = [];
    let points = 0, caught = 0;
    for (let x = bounds.minX; x <= bounds.maxX; x += 0.5) for (let z = bounds.minZ; z <= bounds.maxZ; z += 0.5) {
      points++;
      const drawn = heights(x, z), ground = [inner.streetTerrain(x, z), terrain.heightAt(x, z)];
      // plocha smí být pod terénem (pak na ni nikdo nedosáhne), jinak musí sedět na kresbě
      const matches = (y: number) => drawn.some((h) => Math.abs(h - y) <= 0.2), all = faces(x, z);
      // níž o kus smí jen tehdy, když ji překrývá vyšší plocha na kresbě (pás předmostí se zvedl nad původní)
      const shown = (y: number) => y <= Math.max(...ground) + 0.2 || matches(y) || all.some((top) => top > y && top - y <= 0.6 && matches(top));
      for (const y of all) { caught++; if (!shown(y)) invisible.push(`plocha ${x.toFixed(2)};${z.toFixed(2)} ${y.toFixed(2)}`); }
      // výšky, které skutečně vrátí kolize při vodítku shora i zdola
      for (const from of [...drawn, ...ground]) for (const hint of [from - 0.6, from + 0.05, from + 0.5]) {
        for (const [name, y] of [['ground', col.groundAt(x, z, hint).y], ['feet', col.feetAt(x, z, hint)], ['drawn', col.drawnStreetAt(x, z, hint)]] as const) {
          // mostovka a voda mají vlastní pravidla; hlídají se jen výšky z vyvýšených ploch
          if (y === inner.raisedRoads.at(x, z, hint) && !shown(y)) invisible.push(`${name} ${x.toFixed(2)};${z.toFixed(2)} ${y.toFixed(2)}`);
        }
      }
      // kde dřív stála plocha a kresba tam zůstala (i o kus jinak vysoko), nesmí auto propadnout
      for (const y of before(x, z)) {
        if (!rideable(x, z).some((h) => h >= y - 0.2 && h <= y + 0.4)) continue;
        // o 20–30 cm níž se auto dostane jen tam, kde nad krytem zmizel starý pás
        if (Math.max(inner.streetTerrain(x, z), inner.raisedRoads.at(x, z, y)) < y - 0.3) dropped.push(`${x.toFixed(2)};${z.toFixed(2)} dřív ${y.toFixed(2)}`);
      }
      for (const top of covered(x, z)) {
        const under = top - STEFANIK_COVER_LIFT;
        if (Math.max(inner.streetTerrain(x, z), inner.raisedRoads.at(x, z, under)) < under - 0.2) missing.push(`${x.toFixed(2)};${z.toFixed(2)} kryt ${top.toFixed(2)}`);
      }
    }
    expect({ n: invisible.length, first: invisible.slice(0, 8) }).toEqual({ n: 0, first: [] });
    expect({ n: missing.length, first: missing.slice(0, 8) }).toEqual({ n: 0, first: [] });
    expect({ n: dropped.length, first: dropped.slice(0, 8) }).toEqual({ n: 0, first: [] });
    // síť opravdu prošla kryt i okolí
    expect(points).toBeGreaterThan(200_000);
    expect(caught).toBeGreaterThan(15_000);
    console.log('síť', points, 'bodů', caught, 'ploch');
  }, 300_000);

  it('nad krytem nekreslí chodník ani pěšinu výš než obrubník', () => {
    const list = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer).build(decodeTile(read('world/t_0_-2.bin')), grid);
    const roads = stefanikRoads(bridges.stefanik!, list)!.roads;
    const walks: number[] = [KIND.sidewalk, KIND.footway, KIND.mosaic];
    const floating: string[] = [];
    for (const g of roads) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.index[t + k]);
      if (!walks.includes((g.road[a * 4 + 3] >> 8) & 15)) continue;
      // uvnitř celé plochy, ne jen v těžišti: velký trojúhelník může nad kryt zasahovat jen rohem nebo hranou
      for (const w of [[1, 1, 1], [98, 1, 1], [1, 98, 1], [1, 1, 98], [49, 49, 2], [49, 2, 49], [2, 49, 49]]) {
        const sum = w[0] + w[1] + w[2];
        const [x, y, z] = [0, 1, 2].map((axis) => (g.position[a * 3 + axis] * w[0] + g.position[b * 3 + axis] * w[1] + g.position[c * 3 + axis] * w[2]) / sum);
        const deck = bridges.stefanik!.deckAt(x, z);
        if (deck !== null && y - deck > 0.25) floating.push(`${x.toFixed(2)};${z.toFixed(2)} +${(y - deck).toFixed(2)}`);
      }
    }
    // dvě místa z revize kódu, nad nimiž po rozhodování podle těžiště pěší pás zůstal
    for (const [x, z] of [[408.878, -876.86], [408.202, -879.189]]) {
      const deck = bridges.stefanik!.deckAt(x, z)!;
      for (const g of roads) if (g) for (let t = 0; t < g.index.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => g.index[t + k]);
        if (!walks.includes((g.road[a * 4 + 3] >> 8) & 15)) continue;
        const P = (i: number) => [g.position[i * 3], g.position[i * 3 + 1], g.position[i * 3 + 2]];
        const [A, B, C] = [P(a), P(b), P(c)];
        const det = (B[0] - A[0]) * (C[2] - A[2]) - (C[0] - A[0]) * (B[2] - A[2]);
        if (Math.abs(det) < 1e-9) continue;
        const u = ((x - A[0]) * (C[2] - A[2]) - (C[0] - A[0]) * (z - A[2])) / det, v = ((B[0] - A[0]) * (z - A[2]) - (x - A[0]) * (B[2] - A[2])) / det;
        if (u >= 0 && v >= 0 && u + v <= 1) expect(A[1] + u * (B[1] - A[1]) + v * (C[1] - A[1]) - deck, `${x};${z}`).toBeLessThanOrEqual(0.25);
      }
    }
    expect({ n: floating.length, first: floating.slice(0, 8) }).toEqual({ n: 0, first: [] });
  }, 120_000);

  it('vede hráče oběma směry po schodech mezi mostem a nábřežím', () => {
    const col = new Collision(terrain, bridges);
    const guards = bridges.stefanik!.guards;
    col.setRaisedRoads('stefanik:stairs', bridges.stefanik!.stairs.raised, { minX: 401, minZ: -867, maxX: 410, maxZ: -857 });
    col.setBanks('0,-2', banksOf(northRoads));
    col.setRaisedRoads('0,-2', raisedOf(northRoads), { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });
    col.addSegs('stefanik:guards', guards.map(({ ax, az, bx, bz, ha, hb }) => ({
      ax, az, bx, bz, id: -1, base: ha, endBase: hb, top: ha + 1.1, topB: hb + 1.1, slopedGuard: true,
    })));
    const tile = decodeTile(read('world/t_0_-2.bin'));
    const stream = { base: world, onTileLoaded: [] as TileListener[], onTileUnloaded: [] };
    new Embankments(stream as never, new Scene(), col, { addFixed: vi.fn(), removeChunk: vi.fn() } as never, new GameTime(), quays);
    for (const load of stream.onTileLoaded) load({ key: '0,-2', data: tile } as never);
    // Koruna pokračuje pod konzolou, ale její rub nezasahuje do dolní obrátky.
    expect(col.quayCrownAt?.(408, -858, Infinity)).toBeGreaterThan(9);
    for (const [x, z] of [[404.6, -858.9], [408, -860], [410, -862]]) {
      const paving = col.quayCrownAt?.(x, z, Infinity)!;
      expect(paving).toBeGreaterThan(terrain.heightAt(x, z));
      expect(paving).toBeLessThan(4.6);
    }
    // Na zlomu mřížky u podesty procházela tráva dlažbou. Mimo původní
    // rub zdi směrem k chodníku zůstane volný pás zeleně.
    for (let x = 400; x <= 411; x += 0.25) {
      const y = col.quayCrownAt?.(x, -860, 4);
      expect(y).toBeGreaterThan(terrain.drawnHeightAt(x, -860) + 0.05);
    }
    expect(col.quayCrownAt?.(410, -865, 4)).toBeUndefined();
    const upper = tile.roads.find(r => r.id === 144075031)!;
    const stairs = tile.roads.find(r => r.id === 33773021)!;
    const route = [144075031, -33773021, -904256665, -904256664, -904256668, -904256666, -904256667].flatMap((id, i) => {
      const p = tile.roads.find(r => r.id === Math.abs(id))!.p;
      const points = Array.from({ length: p.length / 2 }, (_, k) => [p[k * 2], p[k * 2 + 1]]);
      return (id < 0 ? points.reverse() : points).slice(i ? 1 : 0);
    });
    const player = new Player({
      axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false, pressed: () => false, takeEdges: () => [],
    } as never, col);
    try {
      for (const reverse of [false, true]) {
        // Půdorysy ramen se překrývají, nejbližší bod celé trasy by hráče vracel o patro výš.
        const points = reverse ? route.slice().reverse() : route;
        player.spawn(points[0][0], points[0][1]);
        if (reverse) player.pos.y = terrain.heightAt(player.pos.x, player.pos.z);
        let jump = 0;
        for (const [x, z] of points.slice(1)) {
          const distance = () => Math.hypot(player.pos.x - x, player.pos.z - z);
          for (let i = 0; i < 180 && distance() > 0.18; i++) {
            const y = player.pos.y;
            player.update(1 / 60, Math.atan2(x - player.pos.x, z - player.pos.z));
            jump = Math.max(jump, Math.abs(player.pos.y - y));
          }
          expect(distance(), `${player.pos.toArray()} → ${x},${z}`).toBeLessThan(0.2);
        }
        expect(jump).toBeLessThan(0.35);
        expect(player.pos.y).toBeCloseTo(reverse ? 11.43 : 4.39, 1);
      }
    } finally {
      player.avatar.dispose();
    }
    const { ctx, peds } = pedRig(408, -860);
    Object.assign(ctx, { collision: col, terrain });
    const graph = new RoadGraph(data), signals = prepareSignals(data);
    const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(data));
    crossings.ensureTile('0,-2');
    peds.setRoads(quietRoads(graph, crossings, () => 0));
    peds.addChunk('0,-2', [upper, stairs], []);
    expect(peds['sources'].query(408, -860, 10).map(src => src.road?.id)).toEqual(expect.arrayContaining([upper.id, stairs.id]));
    expect(peds.walkPathsNear(408, -860, 10)).toHaveLength(0);
  });

  it('pustí hráče i chodce přes nízký konec zídky na západě, vyšší líc je zastaví', () => {
    // „Pěší západ“ ze stefanik-profile.mjs. Stejná stopa, řízení i časový krok.
    const track = new Polyline([[286, -10], [251, -10.8], [55, -9.7], [-28, -10.4]].flatMap(([s, u]) => point(s, u)));
    const player = new Player({
      axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false, pressed: () => false, takeEdges: () => [],
    } as never, collision);
    try {
      player.spawn(...track.sample(0));
      for (let k = 0; k < 3300; k++) {
        const { s } = track.project(player.pos.x, player.pos.z);
        if (s >= track.length - 0.5) break;
        const [tx, tz] = track.sample(s + 1);
        player.update(0.05, Math.atan2(tx - player.pos.x, tz - player.pos.z));
      }
      const { s, d } = track.project(player.pos.x, player.pos.z);
      expect(s).toBeGreaterThanOrEqual(track.length - 0.5);
      expect(d).toBeLessThan(0.5);
    } finally {
      player.avatar.dispose();
    }
    for (const radius of [0.3, 0.35]) {
      for (const [x, z] of [[375.03, -891.67], [375.06, -891.4]]) {
        expect(collision.resolve(x, z, radius, collision.groundAt(x, z).y, 1.8).hit).toBe(false);
      }
      expect(collision.resolve(373, -890.55, radius, 12.06, 1.8).hit).toBe(true);
    }
  });

  it('osadí jednu desku i bez IPR3 a detailní dlaždice, nápověda ponechá podjezd a řeku dole', () => {
    expect(bridges.stefanik?.ids.size).toBe(23);
    expect(bridges.named.filter(r => r.name === 'Štefánikův most')).toHaveLength(6);
    expect(bridges['grid'].size).toBe(0);
    const street = terrain.stefanikStreet(), profile = stefanikProfile({ waterLevelAsl: terrain.waterLevelAsl, heightAt: (x, z) => sampleHeight(street, x, z) });
    for (const u of [-10, -6, -1.5, 1.5, 6, 10]) {
      let y = terrain.heightAt(...point(-25, u));
      for (let s = -24; s <= 286; s++) {
        const p = point(s, u), floor = collision.groundAt(...p, y);
        const deck = profile.deckAt(...p);
        if (deck !== null && deck !== undefined) expect(floor.y).toBeCloseTo(deck, 9); else expect(floor.y).toBeGreaterThanOrEqual(terrain.heightAt(...p));
        expect(Math.abs(y - floor.y)).toBeLessThan(0.4);
        y = floor.y;
      }
    }
    for (const s of [28.7, 259.8]) {
      const p = point(s, 0), y = terrain.heightAt(...p);
      const low = collision.groundAt(...p, y);
      expect(low).toMatchObject({ bridge: false, water: false });
      // Na severu leží asfalt spojky nad terénem, na jihu přímo na něm.
      expect(Math.abs(low.y - (s === 259.8 ? 5.82 : y))).toBeLessThan(0.05);
      expect(bridges.deckAt(...p)! - low.y).toBeGreaterThan(5);
    }
    const p = point(147.83, 1.82);
    expect(collision.groundAt(...p, terrain.waterLevelAt(...p))).toMatchObject({ bridge: false, water: true });
    expect(stefanikBasePaint(local, ids).rails).toHaveLength(12);
  });

  it('po změně měřítka a návratu nepřidává další záplatu a nemění dolní patro', () => {
    const p = point(259.8, 0), y = terrain.heightAt(...p);
    const cam = new Vector3(410, 15, -855);
    terrain.follow(cam);
    const first = terrain.mesh.geometry;
    const disposed = vi.fn();
    first.addEventListener('dispose', disposed);
    terrain.follow(cam);
    expect(terrain.mesh.geometry).toBe(first);
    terrain.setViewHeight(200);
    expect(disposed).toHaveBeenCalledOnce();
    terrain.follow(new Vector3(8000, 200, 0));
    terrain.setViewHeight(15);
    terrain.follow(cam);
    expect(terrain.mesh.geometry.drawRange.count).toBe(first.drawRange.count);
    expect(terrain.mesh.geometry.index!.count).toBe(first.index!.count);
    expect(terrain.heightAt(...p)).toBe(y);
  });

  it('po přenosu nahradí jen ověřené pásy; při neúplném vstupu neodebere nic', () => {
    const raw = structuredClone(roadTile);
    const list = structuredClone(raw, { transfer: roadGeoTransfer(raw) });
    const deck = bridges.stefanik!;
    expect(stefanikRoads(deck, list.slice(1))).toBeNull();
    const detail = stefanikRoads(deck, list)!;
    expect(detail.paint.rails).toHaveLength(40);
    expect(detail.roads).toHaveLength(4);
    // Výplň mezi pásy před osazením mostu uzavírá zářez. Po osazení
    // nesmí nad krytem zůstat ani čtverec u zebry před schody do Letné.
    const fillAtCrossing = (roads: typeof list) => roads.some(g => {
      if (!g) return false;
      for (let i = 0; i < g.index.length; i += 3) {
        const a = g.index[i], b = g.index[i+1], c = g.index[i+2];
        if (g.road[4*a+3] !== KIND.carriage || g.road[4*a+2] !== 50) continue;
        const center = (k: number) => (g.position[3*a+k] + g.position[3*b+k] + g.position[3*c+k]) / 3;
        const x = center(0), z = center(2);
        if (x > 401 && x < 404 && z > -890 && z < -888 && bridges.stefanikDeckAt(x, z) !== null) return true;
      }
      return false;
    });
    expect(fillAtCrossing(list)).toBe(true);
    expect(fillAtCrossing(detail.roads)).toBe(false);
    // Za hranou desky u schodů do Letné musí všechny díly navazovat na pruhy z plátna.
    const geos = detail.roads.map(g => new BufferGeometry()
      .setAttribute('position', new BufferAttribute(g.position, 3))
      .setAttribute('aRoad', new BufferAttribute(g.road, 4))
      .setIndex(new BufferAttribute(g.index, 1)));
    addCurbs(geos);
    let tracks = 0, heads = 0, zebra = 0;
    for (const [q, g] of detail.roads.entries()) {
      const src = list[q]!, { indices } = src.stefanik!;
      // Stejné trojúhelníky ostatních cest ve stejném pořadí, včetně původních podjezdů. Chybět smí jen
      // pěší pásy nad krytem, jejich odříznuté zbytky nesou nové vrcholy.
      const walks: number[] = [KIND.sidewalk, KIND.footway, KIND.mosaic];
      let at = 0;
      for (let i = 0; i < indices; i += 3) {
        if ([0, 1, 2].every(k => g.index[at + k] === src.index[i + k])) at += 3;
        else {
          const v = src.index[i];
          expect(walks).toContain(src.road[4*v+3] >> 8);
          while (g.index[at] >= src.mask.length) at += 3;
        }
      }
      for (let i = indices; i < g.index.length; i += 3) {
        const a = g.index[i], b = g.index[i+1], c = g.index[i+2];
        if (g.road[4*a+3] >> 8 === KIND.zebra && Math.hypot(g.position[3*a] - 402, g.position[3*a+2] + 899) < 4) {
          zebra++;
          for (const v of [a, b, c]) expect(geos[q].getAttribute('aCurb').getX(v)).toBe(0);
        }
        if (g.road[4*a+3] >> 8 !== KIND.tram) continue;
        const center = (k: number) => (g.position[3*a+k] + g.position[3*b+k] + g.position[3*c+k]) / 3;
        const y = bridges.stefanikDeckAt(center(0), center(2));
        // na desce jen pásky kolejnic těsně nad krytem, nikdy celý pás trati
        if (y !== null) {
          heads++;
          expect(center(1) - y).toBeGreaterThan(0.05);
          expect(center(1) - y).toBeLessThan(0.09);
          for (const v of [a, b, c]) expect(Math.abs(Math.abs(g.road[4*v]) - 0.7)).toBeLessThan(0.0701);
        } else tracks++;
      }
    }
    expect(zebra).toBeGreaterThan(1);
    expect(tracks).toBeGreaterThan(0);
    expect(heads).toBeGreaterThan(400);
    expect(heads).toBeLessThan(4000);
  });

  it('žádná kamenná zídka netrčí z krytu mostu', () => {
    const deck = bridges.stefanik!;
    const detail = stefanikRoads(deck, structuredClone(roadTile))!;
    let walls = 0;
    for (const g of detail.roads) for (let i = 0; i < g.mask.length; i++) {
      const code = g.road[4 * i + 3];
      if (code >> 8 !== KIND.curb || !(code & 8)) continue;
      const y = deck.deckAt(g.position[3 * i], g.position[3 * i + 2]);
      if (y === null) continue;
      walls++;
      // líc leží 4 cm nad deskou
      expect(g.position[3 * i + 1]).toBeLessThanOrEqual(y + 1e-4);
    }
    expect(walls).toBeGreaterThan(20);
  });

  it('na východě se oba kraje šesti hlav dotýkají pásu a bok vozovky zůstává pod zebrou', () => {
    const deck = bridges.stefanik!;
    const detail = stefanikRoads(deck, structuredClone(roadTile))!;
    expect(detail.paint.asphalt.filter(l => l.width === 3.4 && l.path.some(([x,z]) =>
      Math.hypot(x - 405.5, z + 888.4) < 0.01))).toHaveLength(2);
    const heads = stefanikRailHeads(detail.paint.rails, deck.deckAt);
    const ends: number[][] = [], strip: number[][] = [];
    let wall = 0, beds = 0, path = 0;
    for (const [q, g] of detail.roads.entries()) {
      const firstHead = g.position.length - heads[q].position.length;
      for (let i = 0; i < g.position.length; i += 3) {
        const x = g.position[i], y = g.position[i+1], z = g.position[i+2];
        const code = g.road[i/3*4+3], u = g.road[i/3*4];
        if (code === (KIND.curb << 8 | 8) && u === -9 && Math.hypot(x - 406.26, z + 886.96) < 1) {
          expect(y).toBeLessThanOrEqual(deck.deckAt(x, z)! - 0.079);
          wall++;
        }
        if (code >> 8 === KIND.footway && Math.hypot(x - 400.7, z + 900.3) < 1) {
          expect(z).toBeLessThan(-900.7);
          path++;
        }
        if (code === (KIND.tram << 8 | RAIL_BED_ONLY | RAIL_STEADY)) {
          const d = stefanikAxis.lateral(x, z) - stefanikPlan.side;
          expect(d).toBeGreaterThan(-0.001);
          expect(d).toBeLessThan(3.001);
          beds++;
        }
        if (code >> 8 !== KIND.tram || Math.abs(stefanikAxis.lateral(x, z) - stefanikPlan.side) > 0.0001) continue;
        (i >= firstHead ? ends : strip).push([x, y, z]);
      }
    }
    expect(wall).toBeGreaterThan(0);
    expect(beds).toBeGreaterThan(0);
    expect(path).toBeGreaterThan(0);
    expect(ends).toHaveLength(12);
    for (const [x,y,z] of ends) expect(strip.some(([a,b,c]) => Math.hypot(x-a,y-b,z-c) < 0.001)).toBe(true);
  });

  it('z výšky, odkud se pásy silnic nekreslí, má kryt kolejnice malované', () => {
    const strokes = new Map<object, number>(); // tahy kolejnic (šířka hlavy) na každém plátně
    vi.stubGlobal('document', { createElement: () => {
      const canvas = { width: 0, height: 0, getContext: () => new Proxy({ lineWidth: 0 } as Record<string, unknown>, {
        get: (o, k) => k in o ? o[k as string] : () => { if (k === 'stroke' && o.lineWidth === 0.07) strokes.set(canvas, (strokes.get(canvas) ?? 0) + 1); },
      }) };
      return canvas;
    } });
    try {
      const surface = new StefanikSurface(bridges.stefanik!, local), world = { onTileLoaded: [], onTileUnloaded: [], forEachTile: () => {} };
      const meshes = new RoadMeshes(world as unknown as WorldStream, surface);
      const rails = () => strokes.get(surface.mesh.material.map!.image as object) ?? 0;
      meshes['setRoads']({ key: '0,-2' } as LoadedTile, structuredClone(roadTile));
      const visible = () => meshes.group.children.filter((m) => m.name === 'roads:0,-2' && m.visible).length;
      const [x, z] = point(250, 0);
      meshes.updateVisibility(new Vector3(x, 20, z));
      expect([visible() > 0, rails()]).toEqual([true, 0]);
      meshes.updateVisibility(new Vector3(x, 170, z));
      expect([visible(), surface.mesh.visible, rails()]).toEqual([0, true, 3 * 40]); // tři výřezy atlasu
      meshes.updateVisibility(new Vector3(x, 20, z));
      expect([visible() > 0, rails()]).toEqual([true, 0]);
      meshes['removeTile']('0,-2');
      expect(rails()).toBe(3 * 12);
    } finally { vi.unstubAllGlobals(); }
  });

  it('při neúplné sestavě base ponechá původní desky i terén', () => {
    const t = new Terrain(grid, world.bbox, water, 1), base = t.mesh.geometry;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const old = new Bridges({ ...local, bridgeRails: local.bridgeRails.slice(1) }, t);
      expect(old.stefanik).toBeNull();
      expect(old.deckAt(...point(143, 0))).not.toBeNull();
      expect(t.mesh.geometry).toBe(base);
      expect(warn).toHaveBeenCalledOnce();
    } finally { warn.mockRestore(); }
  });
});
