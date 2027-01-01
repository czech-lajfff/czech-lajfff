import { readFileSync } from 'node:fs';
import { Raycaster, Scene, Vector3 } from 'three';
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

it('klíny za korunou nábřeží (−462; −330, −491; −272, −472; −312) jsou zakrytý dlažbou, chůze nevisí nad kresbou', async () => {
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

    // Schody 335577975 nábřeží napřed zatajíme: dorazí až po jeho postavení ze sousední dlaždice.
    const stairs: unknown[] = [];
    const listeners = world.onTileLoaded.splice(0);
    world.onTileLoaded.push(tile => {
      const roads = tile.data?.roads?.filter(r => r.id !== 335577975 || !stairs.push(r));
      for (const listener of listeners) listener(tile.data ? { ...tile, data: { ...tile.data, roads: roads! } } : tile);
    });
    const needed = new Set([tileKey(-1, -1), tileKey(-2, -1), tileKey(-2, 1)]);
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
    expect(stairs).toHaveLength(1);
    listeners[listeners.length - 1]({ key: tileKey(-2, -2), data: { roads: stairs, rails: [] } } as never);  // jen nábřeží (registrovalo se poslední)
    while (emb.refresh()) { /* sousední schody musí korunu přestavět */ }

    // Před opravou tu paprsek shora nic netrefil: koruna končila u x = −461,3 a kreslený terén byl až o 0,7 m níž než chůze.
    const ray = new Raycaster();
    emb.group.updateMatrixWorld(true);
    for (const [x, z] of [[-461.1, -331.7], [-461.1, -331.1], [-461.0, -331.0], [-460.7, -330.7],
      // Konce záplat nesmějí končit uprostřed díry (p05, p10): sousední vzorky dotáhne záplata až ke kresbě.
      [-491.1, -272.6], [-471.9, -312.6], [-472.1, -311.3],
      // U čapadla nestačí krátká záplata, pod korunou ještě pokračuje propadlý trojúhelník.
      [-603.3, 555.2], [-602.4, 556.1], [-601.4, 557], [-602, 558.4]]) {
      const walk = collision.groundAt(x, z, 20).y;
      ray.set(new Vector3(x, 30, z), new Vector3(0, -1, 0));
      const hit = ray.intersectObjects(emb.group.children, true)[0];
      const drawn = terrain.drawnHeightAt(x, z);
      expect(walk - Math.max(hit?.point.y ?? -Infinity, drawn), `(${x}, ${z})`).toBeLessThan(0.15);
    }

    // Růžek u Mánesova mostu je jen několik centimetrů vysoký, proto ověřit přímo plochu nové dlažby.
    ray.set(new Vector3(-510.4, 30, -219.9), new Vector3(0, -1, 0));
    const corner = ray.intersectObjects(emb.group.children, true)[0]?.point.y;
    expect(corner).toBeGreaterThan(4.225);
    expect(corner).toBeLessThan(4.27);

    // Přes schody 335577975 se dotažená záplata nestaví: nad bodem zůstávají jen dvě dosavadní plochy.
    ray.set(new Vector3(-520.3, 30, -186.4), new Vector3(0, -1, 0));
    expect(ray.intersectObjects(emb.group.children, true)).toHaveLength(2);

    // Skutečné převýšení u 412/402 zůstává nedotčené.
    expect(collision.groundAt(-415.7, -402.6, 15).y).toBeCloseTo(4.170, 2);
  } finally {
    vi.unstubAllGlobals();
  }
}, 30_000);
