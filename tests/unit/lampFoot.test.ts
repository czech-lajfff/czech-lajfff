import { readFileSync } from 'node:fs';
import { Scene, type Mesh } from 'three';
import { expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, tileKey } from '../../src/data/worldCodec.mjs';
import type { WorldManifest } from '../../src/data/types';
import { WorldStream } from '../../src/world/WorldStream';
import type { FromWorker, ToWorker } from '../../src/world/workerProtocol';
import { Terrain } from '../../src/world/Terrain';
import { Collision } from '../../src/world/Collision';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { raisedOf, banksOf } from '../../src/world/raisedRoads';
import { footingOf } from '../../src/world/footing';
import { isArcade } from '../../src/world/passageRoad';
import { isRingTube } from '../../src/roads/ringPortals';
import { cutQuays, Embankments } from '../../src/world/embankment';
import { GameTime } from '../../src/core/GameTime';
import { StreetLamps } from '../../src/city/StreetLamps';
import { TramClearance } from '../../src/transit/tramClearance';
import { filterParkingTrees } from '../../src/vehicles/parkingObstacles';
import { lampNeighbourKeys } from '../../src/city/lampLayout';
import { CHARLES_LAMPS, CHARLES_STATUES } from '../../src/data/charlesBridge';
import { lampSpots, statueFrames } from '../../src/world/charlesLayout';
import { toLocal } from '../../src/geo/proj';


it('paty pouličních lamp stojí do 10 cm na kreslené ploše (svah, chodník, nábřeží)', async () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const manifest: WorldManifest = JSON.parse(read('world/index.json').toString());
  const bytes = read('world/base.bin'), base = decodeBase(bytes), grid = decodeTerrain(read('terrain.bin'));
  const quays = fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const river = readRiver();
  type Tile = Extract<FromWorker, { t: 'tile' }>;
  let receive!: (tile: Tile) => void;
  const local = { onmessage: undefined as unknown as (e: { data: ToWorker }) => void,
    postMessage(m: FromWorker) { if (m.t === 'tileError') throw Error(JSON.stringify(m)); if (m.t === 'tile') receive(m); } };
  vi.stubGlobal('self', local);
  vi.stubGlobal('fetch', async (url: string) => { try { return new Response(new Uint8Array(read(new URL(url).pathname.slice(1)))); } catch { return new Response(null, { status: 404 }); } });
  vi.stubGlobal('window', { addEventListener() {}, setInterval: () => 0 });
  vi.stubGlobal('location', { href: 'http://localhost/' });
  await import('../../src/world/worldWorker');
  class LocalWorker { postMessage(data: ToWorker) { local.onmessage({ data }); } }
  vi.stubGlobal('Worker', LocalWorker);
  const world = new WorldStream(manifest, base, new Uint8Array(bytes).buffer, grid, 'http://localhost/', null, river);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
  if (world.canal) terrain.setCanal(world.canal);
  const passages = base.passages.filter(r => !isRingTube(r.id));
  const collision = new Collision(terrain, new Bridges(base, terrain), passages.map(r => r.p), passages.map(r => r.w), passages.map(isArcade));
  const renderByTile: Record<string, unknown> = {};
  world.onRequiredTileLoaded(t => {
    collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex);
    collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
    collision.setFooting(t.key, footingOf(t.render?.roads));
    collision.setBanks(t.key, banksOf(t.render?.roads));
  });
  cutQuays(quays, terrain, collision.bridges);
  const emb = new Embankments(world, new Scene(), collision, { addFixed() {}, removeChunk() {} } as unknown as StreetLamps, new GameTime(), quays);

  // trojúhelníky nakreslených ploch v mřížce 2 m: silnice a chodníky (worker) a nábřeží
  const cells = new Map<number, number[]>(), tri: number[] = [];
  const addTri = (p: ArrayLike<number>, a: number, b: number, c: number, kind: number) => {
    const ax = p[a * 3], az = p[a * 3 + 2], bx = p[b * 3], bz = p[b * 3 + 2], cx = p[c * 3], cz = p[c * 3 + 2];
    if (Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) < 1e-6) return;
    const at = tri.length; tri.push(ax, p[a * 3 + 1], az, bx, p[b * 3 + 1], bz, cx, p[c * 3 + 1], cz, kind);
    for (let i = Math.floor(Math.min(ax, bx, cx) / 2); i <= Math.floor(Math.max(ax, bx, cx) / 2); i++)
      for (let j = Math.floor(Math.min(az, bz, cz) / 2); j <= Math.floor(Math.max(az, bz, cz) / 2); j++) {
        const k = i * 100000 + j; let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(at);
      }
  };
  const tileData = new Map<string, { roads: never[]; areas: never[]; trees: Float32Array; cars?: Float32Array; rails: never[] }>();
  world.onRequiredTileLoaded(t => {
    tileData.set(t.key, t.data as never);
    for (const g of (t.render?.roads ?? []) as ({ position: Float32Array; index: Uint32Array } | null)[]) if (g)
      for (let i = 0; i < g.index.length; i += 3) addTri(g.position, g.index[i], g.index[i + 1], g.index[i + 2], 1);
  });
  // dřív visící (svah u vody) a zapuštěná lampa
  const T = [[1033.9, -715.2], [-857.3, 1153]];
  const want = manifest.list.filter(([a, b]) => T.some(([x, z]) => Math.abs((a + 0.5) * 500 - x) < 500 && Math.abs((b + 0.5) * 500 - z) < 500));
  for (const [tx, tz] of want) {
    const key = tileKey(tx, tz);
    const message = await new Promise<Tile>(resolve => { receive = resolve; local.onmessage({ data: { t: 'tile', tx, tz } }); });
    (world as unknown as { apply: (m: Tile) => void }).apply(message);
    const applying = world as unknown as { applying: unknown[]; applyStep: (x: unknown) => void };
    while (applying.applying.length) applying.applyStep(applying.applying[0]);
    world.tiles.delete(key);
  }
  while (emb.refresh()) {}
  emb.group.updateMatrixWorld(true);
  emb.group.traverse(o => {
    const m = o as Mesh; if (!m.isMesh) return;
    const pos = m.geometry.attributes.position.array, idx = m.geometry.index!.array;
    for (let i = 0; i < idx.length; i += 3) addTri(pos, idx[i], idx[i + 1], idx[i + 2], 2);
  });

  const parking = new Map([...tileData].map(([key, t]) => [key, filterParkingTrees(t.cars ?? new Float32Array(), [key, ...lampNeighbourKeys(key)].map(k => tileData.get(k)?.trees).filter((a): a is Float32Array => !!a))]));
  const tram = new TramClearance((JSON.parse(read('transit.json').toString()) as { routes: { mode: string; variants: { shape: never }[] }[] }).routes.filter(r => r.mode === 'tram').flatMap(r => r.variants.map(v => v.shape)));
  for (const [key, t] of tileData) tram.addTile(key, t.rails);
  const lamps = new StreetLamps(collision, key => parking.get(key), () => {});
  const bridges = collision.bridges as never as { named: { name: string }[]; historicLamps: never; manesLamps: never; palackehoLamps: never };
  const charles = bridges.named.filter(b => b.name === 'Karlův most');
  lamps.addFixed('charles', lampSpots(charles as never, CHARLES_LAMPS, statueFrames(charles as never, CHARLES_STATUES, toLocal), toLocal));
  lamps.addFixed('historic-bridges', bridges.historicLamps);
  lamps.addFixed('manes', bridges.manesLamps);
  lamps.addFixed('palackeho', bridges.palackehoLamps);
  lamps.tramClear = tram;
  for (const [key, t] of tileData) lamps.addChunk(key, t.roads, t.areas);
  for (let i = 0; lamps.pending && i < 1e6; i++) lamps.pump(1000);
  const all = [...(lamps as never as { lampsById: Map<string, { x: number; y: number; z: number; style: number; bridge?: boolean; ceiling?: boolean; head?: number; generatedBy?: string }> }).lampsById.values()].filter(l => !l.ceiling);


  const rows: { x: number; z: number; y: number; surf: number; gap: number; from: string; group: string; deck: number | null; drawn: number }[] = [];
  for (const l of all) {
    const top = l.y + 1.0, drawn = terrain.drawnHeightAt(l.x, l.z);
    let surf = drawn <= top ? drawn : -Infinity, from = 'terén';
    const list = cells.get(Math.floor(l.x / 2) * 100000 + Math.floor(l.z / 2)) ?? [];
    for (const at of list) {
      const ax = tri[at], ay = tri[at + 1], az = tri[at + 2], bx = tri[at + 3], by = tri[at + 4], bz = tri[at + 5], cx = tri[at + 6], cy = tri[at + 7], cz = tri[at + 8];
      const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      const u = ((l.x - ax) * (cz - az) - (cx - ax) * (l.z - az)) / det, v = ((bx - ax) * (l.z - az) - (l.x - ax) * (bz - az)) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = ay + u * (by - ay) + v * (cy - ay);
      if (y <= top && y > surf) { surf = y; from = tri[at + 9] === 1 ? 'silnice' : 'nábřeží'; }
    }
    const deck = collision.bridges.deckAt(l.x, l.z);
    if (deck !== null && deck <= top && deck > surf) { surf = deck; from = 'mostovka'; }
    const group = l.bridge ? 'most/pevná' : l.generatedBy ? 'ulice' : 'jiná';
    rows.push({ x: +l.x.toFixed(2), z: +l.z.toFixed(2), y: +l.y.toFixed(3), surf: +surf.toFixed(3), gap: +(l.y - surf).toFixed(3), from, group, deck: deck === null ? null : +deck.toFixed(2), drawn: +drawn.toFixed(2) });
  }
  const street = rows.filter(r => r.group === 'ulice');
  for (const [x, z] of T) {
    const spot = street.find(r => Math.hypot(r.x - x, r.z - z) < 1)!;
    expect(Math.abs(spot.gap), `(${x}; ${z})`).toBeLessThanOrEqual(0.1);
  }
  const bad = street.filter(r => !(Math.abs(r.gap) <= 0.1));
  expect(street.length).toBeGreaterThan(500);
  // zbytek jsou paty u nábřežních zdí, kde terén pod nimi není nakreslený
  expect(bad.length / street.length).toBeLessThan(0.015);
}, 600_000);
