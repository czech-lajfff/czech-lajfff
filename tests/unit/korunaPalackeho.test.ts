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
import { Polyline } from '../../src/core/util';
import type { StreetLamps } from '../../src/city/StreetLamps';
import { walk, walker } from '../lib/bridgeWalk';

it('koruna zdi u Palackého mostu nepřekrývá way/200172057 a mimo klenby nemění zadní hranu', async () => {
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
    let targetRoad: { w: number; p: ArrayLike<number> } | undefined;
    const benesWalks = new Map<number, Polyline>();

    world.onRequiredTileLoaded(t => {
      collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex);
      collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
      collision.setFooting(t.key, footingOf(t.render?.roads));
      collision.setBanks(t.key, banksOf(t.render?.roads));
      const found = t.data.roads?.find(r => r.id === 200172057);
      if (found) targetRoad = found;
      for (const id of [141493852, 141493857]) {
        const path = t.data.roads?.find(r => r.id === id);
        if (path) benesWalks.set(id, new Polyline(Array.from(path.p)));
      }
    });

    cutQuays(quays, terrain, collision.bridges);
    const emb = new Embankments(world, new Scene(), collision, { addFixed() {}, removeChunk() {} } as unknown as StreetLamps, new GameTime(), quays);

    const needed = new Set([tileKey(-2, 3), tileKey(-1, -1), tileKey(-2, 0), tileKey(0, -2), tileKey(-1, -2)]);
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

    // 1. Osa way/200172057 nesmí být zakrytá korunou nábřežní zdi.
    expect(targetRoad).toBeDefined();
    const p = targetRoad!.p;
    const covered: string[] = [];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(len / 0.5));
      for (let k = 0; k <= steps; k++) {
        const x = ax + (bx - ax) * k / steps, z = az + (bz - az) * k / steps;
        const cr = collision.crownAt?.(x, z, 20);
        if (cr !== undefined) covered.push(`(${x.toFixed(2)},${z.toFixed(2)}) cr=${cr.toFixed(2)}`);
      }
    }
    expect(covered).toEqual([]);

    // 2. Mimo Rašínovo nábřeží (rise === 0) musí zůstat zadní hrana koruny beze změny:
    //    412/402 nemá klesnout ze 4,17 m na 3,96 m, ani 141493857 nemá ztratit svah 6,50 m.
    expect(collision.groundAt(-415.7, -402.6, 15).y).toBeCloseTo(4.170, 2);
    expect(collision.groundAt(174.67, -819.73, 15).y).toBeCloseTo(6.505, 2);
    // Dolní odbočka leží u paty nájezdu. Vysoká dlažba zde dřív pokryla celý průchod.
    expect(collision.groundAt(-318.19, -704.07, 15).y).toBeLessThan(6.5);

    // Dolní pěšinou se projde po obou stranách lomu koruny bez převýšení a uváznutí.
    const benesWalk = benesWalks.get(141493857);
    expect(benesWalk).toBeDefined();
    const path = { id: 141493857, bridge: false, line: benesWalk!, lo: 104.5, hi: benesWalk!.length };
    const avatar = walker(collision);
    for (const dir of [-1, 1]) {
      const falls: number[] = [];
      expect(walk(avatar, path, dir, fall => falls.push(fall.drop)).events).toEqual([]);
      expect(falls).toEqual([]);
    }

    // Chodník pod nájezdem má vlastní výšku i na obou okrajích. Dotaz
    // bez stropu odhalí i dlažbu, po níž se zespoda chodit nedá.
    const lowerWalk = benesWalks.get(141493852)!;
    const reach = { id: 141493852, bridge: false, line: lowerWalk,
      lo: lowerWalk.project(285, -846.7).s, hi: lowerWalk.project(343, -850.4).s };
    for (let s = reach.lo; s <= reach.hi; s += 0.25) {
      const [x, z] = lowerWalk.sample(s);
      for (const offset of [-0.75, 0, 0.75]) {
        const y = collision.crownAt?.(x, z + offset, Infinity);
        expect(y, `koruna u chodníku (${x.toFixed(2)}, ${(z + offset).toFixed(2)})`).toBeLessThan(4.85);
      }
    }
    for (const dir of [-1, 1]) {
      const falls: number[] = [];
      expect(walk(avatar, reach, dir, fall => falls.push(fall.drop)).events).toEqual([]);
      expect(falls).toEqual([]);
    }

    // Mezi rub zdi a navýšenou ulici u Čechova mostu se dřív dala postava
    // načíst na nízkou kótu, odkud ji nepustila zeď ani zlom terénu.
    avatar.spawn(-430.8, -680.6, 0, 9.79);
    expect(avatar.pos.y).toBeCloseTo(collision.drawnStreetAt(-430.8, -680.6, Infinity) + 0.05, 4);
    expect(avatar.pos.y).toBeGreaterThan(15);
    for (let i = 0; i < 24; i++) avatar.update(0.05, Math.PI);
    expect(avatar.pos.z).toBeLessThan(-681.8);
    expect(avatar.pos.y).toBeGreaterThan(15);
    expect(collision.groundAt(-430.8, -679.8, 9.79).y).toBeCloseTo(9.229, 2);

    // Chůze z doloženého místa na nižším okraji vedla pod vozovku za zeď.
    avatar.spawn(-430.4111, -680.9889, 0, 9.8464);
    for (let i = 0; i < 16; i++) {
      avatar.update(0.05, Math.atan2(-430.8 - avatar.pos.x, -680.6 - avatar.pos.z));
      const nearPocket = Math.hypot(avatar.pos.x + 430.8, avatar.pos.z + 680.6) < 0.25;
      if (nearPocket) expect(avatar.pos.y).toBeGreaterThan(15);
    }

    // Dolní lávka a napojení na chodník jsou průchozí i s načtenými
    // vozovkami a korunou zdi. Ostění napojení nesmí zakrýt nízkou desku.
    // Na vyříznutém břehu mezi zdí a lávkou musí být viditelná plocha i pěší opora.
    emb.group.updateMatrixWorld(true);
    for (const [x, z] of [[-302.79, -706.87], [-300.06, -707.66], [-297.33, -708.40], [-295.67, -708.71]]) {
      const ray = new Raycaster(new Vector3(x, 6, z), new Vector3(0, -1, 0));
      const hit = ray.intersectObject(emb.group, true)[0];
      expect(hit?.point.y).toBeGreaterThan(1.5);
      expect(hit?.point.y).toBeLessThan(4.3);
      expect(collision.quayInfillAt?.(x, z, hit.point.y)).toBeCloseTo(hit.point.y, 4);
      expect(collision.quayInfillAt?.(x, z, hit.point.y + 2)).toBeUndefined();
      const street = collision.streetAt(x, z);
      const support = collision.groundAt(x, z, street.y);
      expect(street.water).toBe(false);
      expect(street.y).toBeGreaterThanOrEqual(hit.point.y - 0.0001);
      expect(street.y - hit.point.y).toBeLessThan(0.3);
      expect(support.water).toBe(false);
      expect(support.y).toBeCloseTo(street.y, 4);
    }

    const dock = base.bridges.find(r => r.id === 141493836)!;
    const dockLine = new Polyline(Array.from(dock.p));
    const dockAccess = { id: dock.id, bridge: true, line: dockLine, lo: 30, hi: dockLine.length };
    for (const dir of [-1, 1]) {
      // Na vodní straně začínáme na palubě. streetAt tam vybírá hladinu.
      const dockWalker = walker(collision);
      let enteredWater = false;
      dockWalker.onWaterEntry = () => { enteredWater = true; };
      expect(walk(dockWalker, dockAccess, dir).events).toEqual([]);
      expect(enteredWater).toBe(false);
      const [x, z] = dockLine.sample(dir > 0 ? dockAccess.hi : dockAccess.lo);
      expect(Math.hypot(dockWalker.pos.x - x, dockWalker.pos.z - z)).toBeLessThan(0.25);
    }
  } finally {
    vi.unstubAllGlobals();
  }
}, 30_000);
