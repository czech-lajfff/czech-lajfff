import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { cutQuays, Embankments } from '../../src/world/embankment';
import { RASIN_WIDTH, quayProfile } from '../../src/world/promenades';
import { Player } from '../../src/player/Player';
import { GameTime } from '../../src/core/GameTime';
import { readRiver } from '../../tools/lib/river-files.mjs';

it('zábradlí u Masarykova nábřeží drží odstup w/2 + 0,3 m od 203160833 a sloupky pustí chodce, ale zastaví auto', () => {
  const read = (f: string) => readFileSync('public/data/' + f);
  const base = decodeBase(read('world/base.bin'));
  const grid = decodeTerrain(read('terrain.bin'));
  const quays = fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain);
  cutQuays(quays, terrain, bridges);
  const col = new Collision(terrain, bridges);
  const world = { onTileLoaded: [] as ((t: unknown) => void)[], onTileUnloaded: [] };
  const emb = new Embankments(world as never, new Scene(), col, { addFixed() {}, removeChunk() {} } as never, new GameTime(), quays);
  for (const k of ['-2,2', '-1,2']) {
    const [tx, tz] = k.split(',').map(Number);
    const td = decodeTile(read(`world/t_${tx}_${tz}.bin`));
    for (const fn of world.onTileLoaded) fn({ key: k, data: td });
  }
  while (emb.refresh()) { /* přestavba */ }

  const td22 = decodeTile(read('world/t_-2_2.bin'));
  const r203 = (td22.roads ?? []).find((r: { id: number }) => r.id === 203160833)!;
  const pts: [number, number][] = [];
  for (let i = 0; i < r203.p.length; i += 2) pts.push([r203.p[i], r203.p[i + 1]]);
  const ptSeg = (px: number, pz: number, x0: number, z0: number, x1: number, z1: number) => {
    const ex = x1 - x0, ez = z1 - z0, l2 = ex * ex + ez * ez;
    const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - x0) * ex + (pz - z0) * ez) / l2)) : 0;
    return Math.hypot(px - x0 - ex * t, pz - z0 - ez * t);
  };
  const segDist = (ax: number, az: number, bx: number, bz: number) => {
    let d = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [cx, cz] = pts[i], [dx, dz] = pts[i + 1];
      d = Math.min(d, ptSeg(ax, az, cx, cz, dx, dz), ptSeg(bx, bz, cx, cz, dx, dz), ptSeg(cx, cz, ax, az, bx, bz), ptSeg(dx, dz, ax, az, bx, bz));
    }
    return d;
  };

  // 1. Po celém úseku podél way/203160833 (w = 4,2 m) musí zůstat odstup zábradlí ≥ 2,40 m (w/2 + 0,3 m).
  const minClearance = r203.w / 2 + 0.3;
  let checked = 0;
  for (const sp of quays.tiles.get('-2,2') ?? []) {
    if ((sp.width ?? 0) !== RASIN_WIDTH || sp.a.z > 1235) continue;
    const pA = quayProfile(sp.a, RASIN_WIDTH), pB = quayProfile(sp.b, RASIN_WIDTH);
    const ax = sp.a.x + sp.a.nx * pA.front, az = sp.a.z + sp.a.nz * pA.front;
    const bx = sp.b.x + sp.b.nx * pB.front, bz = sp.b.z + sp.b.nz * pB.front;
    expect(segDist(ax, az, bx, bz)).toBeGreaterThanOrEqual(minClearance);
    checked++;
  }
  expect(checked).toBeGreaterThan(6);

  // 2. Jižně od z = 1216 zůstává Rašínovo nábřeží beze změny (front = 13).
  expect(quayProfile({ x: -533, z: 1216, nx: 1, nz: 0, s: 0 }, RASIN_WIDTH).front).toBeCloseTo(RASIN_WIDTH, 6);

  // 3. Auto (r = 0,95 m) mezerou mezi holou zdí a novým zábradlím neprojede v žádném místě.
  const carBlockedEverywhere = [];
  for (let t = 0; t <= 1; t += 0.05) {
    const x = -509.24 + (-506.23 + 509.24) * t;
    const z = 1147.07 + (1147.44 - 1147.07) * t;
    carBlockedEverywhere.push(col.resolve(x, z, 0.95, 6.5, 1.5).hit);
  }
  expect(carBlockedEverywhere.every(Boolean)).toBe(true);

  // 4. Skutečný Player (r = 0,35 m) projde oběma směry mezerami mezi sloupky, po ose chodníku 555781236 i ±0,3 m vedle ní
  //    a z konce přechodu 203160840 (-506,60; 1156,80) má kudy odejít na sever i na jih.
  const walk = (from: [number, number], to: [number, number]) => {
    const p = new Player({ axis: (_: string, k: string) => Number(k === 'KeyW'), isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, col);
    p.spawn(from[0], from[1], 0, col.groundAt(from[0], from[1], 15).y + 0.05);
    let left = Infinity;
    for (let k = 0; k < 2400 && left > 0.6; k++) {
      p.update(1 / 60, Math.atan2(to[0] - p.pos.x, to[1] - p.pos.z));
      left = Math.hypot(p.pos.x - to[0], p.pos.z - to[1]);
    }
    return left;
  };
  for (const [a, b] of [
    [[-506.20, 1145.5], [-506.66, 1149.0]], // osa 555781236
    [[-506.50, 1145.5], [-506.96, 1149.0]], // 555781236 − 0,3 m (náplavka)
    [[-505.90, 1145.5], [-506.36, 1149.0]], // 555781236 + 0,3 m (vozovka)
    [[-506.80, 1145.5], [-507.00, 1149.0]], // mezera mezi východním sloupkem a zábradlím
    [[-507.92, 1145.5], [-508.15, 1149.0]], // mezera mezi oběma sloupky
    [[-506.60, 1156.80], [-506.80, 1144.0]], // z konce přechodu na sever na náplavku
    [[-506.60, 1156.80], [-515.0, 1205.0]],  // z konce přechodu na jih podél nábřeží
  ] as [[number, number], [number, number]][]) {
    expect(walk(a, b)).toBeLessThanOrEqual(0.6);
    if (a[1] < 1150) expect(walk(b, a)).toBeLessThanOrEqual(0.6);
  }
}, 30_000);
