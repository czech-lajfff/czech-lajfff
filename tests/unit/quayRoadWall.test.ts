// Zeď pod hranou koruny nábřeží (cheek() v embankment.ts) nesmí přehradit vyvýšenou automobilovou vozovku
// východně od Palackého mostu (way/200172057), kde je terén pod raisedRoads o několik metrů níž.
// Mimo automobilovou vozovku zůstává původní zeď beze změny a při odebrání sousední dlaždice se obnoví.
import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { expect, it, vi } from 'vitest';
import { GameTime } from '../../src/core/GameTime';
import type { StreetLamps } from '../../src/city/StreetLamps';
import type { WorldManifest } from '../../src/data/types';
import { decodeBase, decodeTerrain, tileKey } from '../../src/data/worldCodec.mjs';
import { isRingTube } from '../../src/roads/ringPortals';
import { Bridges } from '../../src/world/Bridges';
import { Collision, type Seg } from '../../src/world/Collision';
import { cutQuays, Embankments, quayTiles } from '../../src/world/embankment';
import { footingOf } from '../../src/world/footing';
import { isArcade } from '../../src/world/passageRoad';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import type { FromWorker, ToWorker } from '../../src/world/workerProtocol';
import { WorldStream, type LoadedTile, type TileListener } from '../../src/world/WorldStream';
import { readRiver } from '../../tools/lib/river-files.mjs';

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function segSegDist(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number {
  const cross = (ux: number, uz: number, vx: number, vz: number) => ux * vz - uz * vx;
  const d1x = bx - ax, d1z = bz - az, d2x = dx - cx, d2z = dz - cz;
  const denom = cross(d1x, d1z, d2x, d2z);
  if (Math.abs(denom) > 1e-9) {
    const t = cross(cx - ax, cz - az, d2x, d2z) / denom;
    const u = cross(cx - ax, cz - az, d1x, d1z) / denom;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(
    segDist(ax, az, cx, cz, dx, dz),
    segDist(bx, bz, cx, cz, dx, dz),
    segDist(cx, cz, ax, az, bx, bz),
    segDist(dx, dz, ax, az, bx, bz),
  );
}

it('cheek() přesně dělí zeď na okraji vozovky, nepoužívá groundAt nad rámec raisedRoads a obnoví zeď po unloadu souseda', () => {
  const tileWalls = new Map<string, Seg[]>();
  const raisedRoadAt = vi.fn((x: number, z: number) => (z >= 589.6 && z <= 590.4 && x > -620 && x < -590 ? 7.08 : -Infinity));
  const groundAt = vi.fn((_x: number, _z: number, hint = Infinity) => ({ y: hint === -Infinity ? 1.0 : 9.0, water: false, bridge: false, level: 0 }));
  const world = { onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[] };
  const collision = {
    terrain: { heightAt: () => 1, drawnHeightAt: () => 1, waterLevelAt: () => 5 },
    bridges: { deckAt: () => null },
    groundAt,
    raisedRoadAt,
    onRaisedRoads: [] as ((key: string) => void)[],
    addSegs: (key: string, segs: Seg[]) => { tileWalls.set(key, segs); },
    removeTile: (key: string) => { tileWalls.delete(key); },
    newCrowns: new Set<string>(),
  };
  const lamps = { addFixed: vi.fn(), removeChunk: vi.fn() };
  const emb = new Embankments(
    world as unknown as WorldStream,
    new Scene(),
    collision as unknown as Collision,
    lamps as unknown as StreetLamps,
    new GameTime(),
    { tiles: quayTiles({ p: Float32Array.from([-700, 510, -601, 510, -601, 650, -700, 650]) }), crown: () => 7, street: () => -Infinity },
  );

  // Nejprve načti nábřežní dlaždici -2,1 (zeď tam stojí všude).
  world.onTileLoaded[0]({ key: '-2,1' } as LoadedTile);
  // s.az / s.bz jsou násobky 10 m (580 -> 590, 590 -> 600), nebo po 2 m (588 -> 590, 590 -> 592)
  const covers590 = (s: Seg) => Math.abs(s.ax - s.bx) < 0.01 && Math.min(s.az, s.bz) <= 590.01 && Math.max(s.az, s.bz) >= 589.99;
  const fullWalls = (tileWalls.get('quay:-2,1') ?? []).filter(s => s.ax > -600 && covers590(s));
  expect(fullWalls.length).toBeGreaterThan(0);

  // Později dorazí sousední dlaždice -1,1 s úzkou vozovkou (w = 0.8 m) přes z = 590.
  const roadTile = {
    key: '-1,1',
    data: { roads: [{ id: 1, t: 'residential', w: 0.8, p: Float32Array.from([-620, 590, -590, 590]) }] },
  } as unknown as LoadedTile;
  world.onTileLoaded[0](roadTile);
  while (emb.refresh()) { /* přestavba souseda */ }

  // groundAt se nesmí volat s nenegativní nápovědou (žádná mostovka, patro ani sousední koruna).
  expect(groundAt.mock.calls.every(c => c[2] === -Infinity)).toBe(true);
  expect(raisedRoadAt).toHaveBeenCalled();

  const afterLoad = (tileWalls.get('quay:-2,1') ?? []).filter(s => s.ax > -600 && Math.abs(s.ax - s.bx) < 0.01 && Math.min(s.az, s.bz) < 590.35 && Math.max(s.az, s.bz) > 589.65);
  // Pás přímo uvnitř vozovky (589.6–590.4) musí zůstat bez stěny.
  expect(afterLoad.filter(s => segSegDist(s.ax, s.az, s.bx, s.bz, -620, 590, -590, 590) < 0.35)).toEqual([]);

  // Odebrání sousední dlaždice musí označit sousední kus a obnovit původní zeď.
  world.onTileUnloaded[0]({ key: '-1,1' } as LoadedTile);
  while (emb.refresh()) { /* přestavba souseda */ }
  const afterUnload = (tileWalls.get('quay:-2,1') ?? []).filter(s => s.ax > -600 && covers590(s));
  expect(afterUnload.length).toBe(fullWalls.length);

  // Opačné pořadí: nejprve sousední dlaždice, pak nábřežní dlaždice -2,1.
  world.onTileUnloaded[0]({ key: '-2,1' } as LoadedTile);
  world.onTileLoaded[0](roadTile);
  world.onTileLoaded[0]({ key: '-2,1' } as LoadedTile);
  while (emb.refresh()) { /* přestavba souseda */ }
  const reverseWalls = (tileWalls.get('quay:-2,1') ?? []).filter(s => s.ax > -600 && Math.abs(s.ax - s.bx) < 0.01 && Math.min(s.az, s.bz) < 590.35 && Math.max(s.az, s.bz) > 589.65);
  expect(reverseWalls.some(s => segSegDist(s.ax, s.az, s.bx, s.bz, -620, 590, -590, 590) < 0.35)).toBe(false);
});

it('pozdní obnova roads.bin (onRaisedRoads) při už známé ose silnice odstraní zeď z vozovky', () => {
  const tileWalls = new Map<string, Seg[]>();
  let ready = false;
  const onRaisedRoads: ((key: string) => void)[] = [];
  const world = { onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[] };
  const collision = {
    terrain: { heightAt: () => 1, drawnHeightAt: () => 1, waterLevelAt: () => 5 },
    bridges: { deckAt: () => null },
    groundAt: () => ({ y: 1.0, water: false, bridge: false, level: 0 }),
    raisedRoadAt: (x: number, z: number) => (ready && z >= 589.6 && z <= 590.4 && x > -620 && x < -590 ? 7.08 : -Infinity),
    onRaisedRoads,
    addSegs: (key: string, segs: Seg[]) => { tileWalls.set(key, segs); },
    removeTile: (key: string) => { tileWalls.delete(key); },
    newCrowns: new Set<string>(),
  };
  const lamps = { addFixed: vi.fn(), removeChunk: vi.fn() };
  const emb = new Embankments(
    world as unknown as WorldStream,
    new Scene(),
    collision as unknown as Collision,
    lamps as unknown as StreetLamps,
    new GameTime(),
    { tiles: quayTiles({ p: Float32Array.from([-700, 510, -601, 510, -601, 650, -700, 650]) }), crown: () => 7, street: () => -Infinity },
  );

  // Oba díly i osa silnice už jsou načtené, ale raisedRoads ještě nedorazilo -> zeď ve vozovce stojí.
  world.onTileLoaded[0]({ key: '-2,1' } as LoadedTile);
  world.onTileLoaded[0]({
    key: '-1,1',
    data: { roads: [{ id: 1, t: 'residential', w: 0.8, p: Float32Array.from([-620, 590, -590, 590]) }] },
  } as unknown as LoadedTile);
  while (emb.refresh()) { /* přestavba souseda před roads.bin */ }
  const blockingAt = () => (tileWalls.get('quay:-2,1') ?? []).filter(s => s.ax > -600 && Math.abs(s.ax - s.bx) < 0.01 && segSegDist(s.ax, s.az, s.bx, s.bz, -620, 590, -590, 590) < 0.35);
  expect(blockingAt().length).toBeGreaterThan(0);

  // Pozdní roads.bin aktualizuje raisedRoads a zavolá onRaisedRoads pro sousední dlaždici -1,1.
  ready = true;
  for (const cb of onRaisedRoads) cb('-1,1');
  expect(emb.refresh()).toBe(true);
  expect(blockingAt()).toEqual([]);

  // Stejně funguje i vlastní dlaždice -2,1: po pozdním onRaisedRoads se přestaví.
  ready = false;
  for (const cb of onRaisedRoads) cb('-2,1');
  expect(emb.refresh()).toBe(true);
  expect(blockingAt().length).toBeGreaterThan(0);
  ready = true;
  for (const cb of onRaisedRoads) cb('-2,1');
  expect(emb.refresh()).toBe(true);
  expect(blockingAt()).toEqual([]);
});

it('cheek() nestaví zeď napříč vyvýšenou automobilovou vozovkou way/200172057 u Palackého mostu', async () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const manifest: WorldManifest = JSON.parse(read('world/index.json').toString());
  const bytes = read('world/base.bin'), base = decodeBase(bytes), grid = decodeTerrain(read('terrain.bin'));
  const quays = fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const river = readRiver();

  type Tile = Extract<FromWorker, { t: 'tile' }>;
  let receive!: (tile: Tile) => void;
  const local = {
    onmessage: undefined as unknown as (e: { data: ToWorker }) => void,
    postMessage(m: FromWorker) {
      if (m.t === 'tileError') throw Error(JSON.stringify(m));
      if (m.t === 'tile') receive(m);
    },
  };
  vi.stubGlobal('self', local);
  vi.stubGlobal('fetch', async (url: string) => {
    try { return new Response(new Uint8Array(read(new URL(url).pathname.slice(1)))); }
    catch { return new Response(null, { status: 404 }); }
  });
  vi.stubGlobal('window', { addEventListener() {}, setInterval: () => 0 });
  vi.stubGlobal('location', { href: 'http://localhost/' });
  try {
    await import('../../src/world/worldWorker');
    class LocalWorker { postMessage(data: ToWorker) { local.onmessage({ data }); } }
    vi.stubGlobal('Worker', LocalWorker);

    const world = new WorldStream(manifest, base, new Uint8Array(bytes).buffer, grid, 'http://localhost/', null, river);
    const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
    if (world.canal) terrain.setCanal(world.canal);
    const passages = base.passages.filter(r => !isRingTube(r.id));
    const collision = new Collision(terrain, new Bridges(base, terrain), passages.map(r => r.p), passages.map(r => r.w), passages.map(isArcade));

    // Držíme jen poslední verzi zdí pro každé key (stejně jako skutečná Collision).
    const activeWalls = new Map<string, Seg[]>();
    let targetRoad: { w: number; p: ArrayLike<number> } | undefined;
    const origAddSegs = collision.addSegs.bind(collision);
    const origRemoveTile = collision.removeTile.bind(collision);
    collision.addSegs = (key, segs) => {
      const r = origAddSegs(key, segs);
      if (key === 'quay:-2,3') activeWalls.set(key, segs);
      return r;
    };
    collision.removeTile = (key) => {
      if (key === 'quay:-2,3') activeWalls.delete(key);
      return origRemoveTile(key);
    };

    world.onRequiredTileLoaded(t => {
      collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex);
      collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
      collision.setFooting(t.key, footingOf(t.render?.roads));
      collision.setBanks(t.key, banksOf(t.render?.roads));
      const found = t.data.roads?.find(r => r.id === 200172057);
      if (found) targetRoad = found;
    });

    cutQuays(quays, terrain, collision.bridges);
    const lamps = { addFixed() {}, removeChunk() {} } as unknown as StreetLamps;
    const emb = new Embankments(world, new Scene(), collision, lamps, new GameTime(), quays);

    // way/200172057 leží uvnitř dlaždice -2,3 daleko od hranice sousedů, stačí načíst jen -2,3.
    const needed = new Set([tileKey(-2, 3)]);
    for (const [tx, tz] of manifest.list) {
      const key = tileKey(tx, tz);
      if (!needed.has(key)) continue;
      const message = await new Promise<Tile>(resolve => {
        receive = resolve;
        local.onmessage({ data: { t: 'tile', tx, tz } });
      });
      (world as unknown as { apply: (m: Tile) => void }).apply(message);
      const applying = (world as unknown as { applying: unknown[]; applyStep: (x: unknown) => void });
      while (applying.applying.length) applying.applyStep(applying.applying[0]);
      world.tiles.delete(key);
    }
    while (emb.refresh()) { /* přestavba po sousedních dlaždicích */ }

    expect(targetRoad).toBeDefined();
    const p = targetRoad!.p, half = targetRoad!.w / 2;
    const walls = activeWalls.get('quay:-2,3') ?? [];
    const blocking = walls.filter(s => {
      for (let i = 0; i + 3 < p.length; i += 2) {
        if (segSegDist(s.ax, s.az, s.bx, s.bz, p[i], p[i + 1], p[i + 2], p[i + 3]) < half) {
          const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
          const roadY = collision.raisedRoadAt(mx, mz, s.top);
          if (roadY > -Infinity && s.top > roadY - 0.5 && s.base < roadY - 0.5) return true;
        }
      }
      return false;
    });
    expect(blocking).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
}, 30_000);
