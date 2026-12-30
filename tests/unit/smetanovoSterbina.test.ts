import { readFileSync } from 'node:fs';
import { Mesh, PerspectiveCamera, Raycaster, Scene, Vector2 } from 'three';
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
import type { StreetLamps } from '../../src/city/StreetLamps';

it('štěrbina na Smetanově nábřeží je zakrytá vodorovnou dlažbou (cap) bez změny 412/402', async () => {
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

    world.onRequiredTileLoaded(t => {
      collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex);
      collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
      collision.setFooting(t.key, footingOf(t.render?.roads));
      collision.setBanks(t.key, banksOf(t.render?.roads));
    });

    cutQuays(quays, terrain, collision.bridges);
    const emb = new Embankments(world, new Scene(), collision, { addFixed() {}, removeChunk() {} } as unknown as StreetLamps, new GameTime(), quays);

    const needed = new Set([tileKey(-2, 0), tileKey(-2, 1), tileKey(-1, -1)]);
    for (const [tx, tz] of manifest.list) {
      const key = tileKey(tx, tz);
      if (!needed.has(key)) continue;
      const message = await new Promise<Tile>(resolve => {
        receive = resolve;
        local.onmessage({ data: { t: 'tile', tx, tz } });
      });
      (world as unknown as { apply: (m: Tile) => void }).apply(message);
      const applying = world as unknown as { applying: unknown[]; applyStep: (x: unknown) => void };
      while (applying.applying.length) applying.applyStep(applying.applying[0]);
      world.tiles.delete(key);
    }
    while (emb.refresh()) { /* přestavba */ }

    // Paprsek ze Smetanova nábřeží (quay-0, px=1235, py=495) nesmí projít pod korunou na zeď (-587.67, 3.48),
    // ale musí narazit na vodorovnou dlažbu (cap, normála míří vzhůru) u hrany chodníku.
    const cam = new PerspectiveCamera(44, 1280 / 720, 0.1, 1000);
    cam.position.set(-573.831, 6.783, 470.713);
    cam.lookAt(-578.666, 6.133, 472.627);
    cam.updateMatrixWorld(true);
    const rc = new Raycaster();
    rc.setFromCamera(new Vector2(1235 / 640 - 1, 1 - 495 / 360), cam);
    const hit = rc.intersectObjects(emb.group.children, true)[0];
    expect(hit).toBeDefined();
    expect(hit.point.x).toBeGreaterThan(-582);
    expect(hit.point.y).toBeGreaterThan(5.05);
    expect(hit.face?.normal.y ?? 0).toBeGreaterThan(0.8);

    // Skutečné převýšení u 412/402 zůstává nedotčené.
    expect(collision.groundAt(-415.7, -402.6, 15).y).toBeCloseTo(4.170, 2);
  } finally {
    vi.unstubAllGlobals();
  }
}, 30_000);

it('closeSlit nevytáhne pás přes zaoblený konec vozovky mezi paprsky ani když terén nedostihne výšku', () => {
  const build = (drawn: (x: number) => number, road?: number[]) => {
    const col = {
      terrain: { heightAt: () => 5.0, drawnHeightAt: (x: number) => drawn(x), waterLevelAt: () => 0 },
      bridges: { deckAt: () => null, stefanik: null },
      groundAt: () => ({ y: 5.0 }),
      raisedRoadAt: () => -Infinity,
      onRaisedRoads: [] as ((key: string) => void)[],
      addSegs: vi.fn(),
      removeTile: vi.fn(),
      newCrowns: new Set<string>(),
      crownAt: undefined as Collision['crownAt'],
    };
    const world = { onTileLoaded: [] as ((t: unknown) => void)[], onTileUnloaded: [] };
    const span = {
      width: 3,
      a: { x: -10, z: 0, nx: 1, nz: 0, s: 0 },
      b: { x: -10, z: 0.5, nx: 1, nz: 0, s: 0.5 },
    };
    const quays = {
      tiles: new Map([['0,0', [span]]]),
      gates: [],
      frames: [],
      crown: () => 5.0,
      street: () => -Infinity,
      edges: new Map(),
      spans: [span],
    };
    const emb = new Embankments(world as never, new Scene(), col as unknown as Collision, { addFixed() {}, removeChunk() {} } as never, new GameTime(), quays as never);
    const roads = road ? [{ t: 'residential', w: 2, p: road }] : [];
    for (const fn of world.onTileLoaded) fn({ key: '0,0', data: { roads, rails: [] } });
    while (emb.refresh()) {}
    let maxX = -Infinity;
    for (const child of emb.group.children) {
      if (!(child instanceof Mesh)) continue;
      const pos = child.geometry.attributes.position.array;
      for (let i = 0; i < pos.length; i += 3) maxX = Math.max(maxX, pos[i]);
    }
    return maxX;
  };

  // 1. Zaoblený konec vozovky u (2.59, 0.25), poloviční šířka 1 m zasahuje k x = 1.59 mezi z = 0 a z = 0.5 -> žádný pás nad x = 0.01.
  expect(build((x) => (x >= 1.6 ? 5.0 : 4.6), [2.59, 0.25, 6.0, 0.25])).toBeLessThanOrEqual(0.01);

  // 2. Zaoblený konec vozovky z (-0.995, 0.125) do (-3, 0.125) zasahuje k x = 0.005 u vnitřní hrany -> žádný pás nad x = 0.01.
  expect(build((x) => (x >= 1.6 ? 5.0 : 4.6), [-0.995, 0.125, -3.0, 0.125])).toBeLessThanOrEqual(0.01);

  // 3. Terén nikdy nedostihne cílovou výšku (4.6 v celém dosahu 1.6 m) -> žádný pás.
  expect(build(() => 4.6)).toBeLessThanOrEqual(0.01);
});
