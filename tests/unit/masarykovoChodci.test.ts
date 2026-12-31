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
import { layoutLamps } from '../../src/city/lampLayout';
import supports from '../../src/transit/tramSupports.json';
import { placeQuayRecycling } from '../../src/world/quayStreet';
import { Pedestrians } from '../../src/city/Pedestrians';
import { FOOT_ROADS } from '../../src/city/pedLogic';
import { GameTime } from '../../src/core/GameTime';
import { readRiver } from '../../tools/lib/river-files.mjs';

function banks() {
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
  const td = decodeTile(read('world/t_-2_2.bin'));
  for (const fn of world.onTileLoaded) fn({ key: '-2,2', data: td });
  while (emb.refresh()) { /* přestavba */ }
  return { col, terrain, td };
}

it('chodci na náplavce u Masarykova nábřeží stojí na viditelné ploše, ne na vyříznutém terénu', () => {
  const { col, terrain, td } = banks();

  const road = td.roads.find(r => r.id === 138244926)!;
  const groundY = (Pedestrians.prototype as unknown as { groundY(this: unknown, path: unknown, x: number, z: number): number }).groundY;
  const self = { ctx: { terrain, collision: col } }, path = { src: { road }, bridge: false };
  const floating: string[] = [];
  let checked = 0;
  for (let i = 2; i < road.p.length; i += 2) {
    const ax = road.p[i - 2], az = road.p[i - 1], dx = road.p[i] - ax, dz = road.p[i + 1] - az, length = Math.hypot(dx, dz);
    for (let d = 0; d < length; d += 0.5) for (const side of [-1.5, 0, 1.5]) {
      const x = ax + dx * d / length - dz / length * side, z = az + dz * d / length + dx / length * side;
      const floor = col.quayCrownAt?.(x, z, Infinity);
      if (z < 1155 || z > 1230 || floor === undefined || terrain.quayAt(x, z) >= 0) continue;
      const above = groundY.call(self, path, x, z) - floor;
      if (above > 0.05) floating.push(`${z.toFixed(1)}/${side} (+${above.toFixed(2)})`);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(300);
  expect(floating.slice(0, 10), `${floating.length} bodů ve vzduchu`).toEqual([]);
}, 30_000);

it('chodci nevstupují na chybějící schody k náplavce, po kterých by vyskočili na zeď', () => {
  const { col, terrain, td } = banks();
  const added: { id: number; p: ArrayLike<number> }[] = [];
  const self = {
    walkVersion: 0, removeChunk() {}, ctx: { world: { manifest: {} } }, crossingWays: new Set(), places: { along: () => 1, at: () => 1 },
    sources: { add(_: string, s: { road?: { id: number; p: ArrayLike<number> } }) { if (s.road) added.push(s.road); } },
  };
  (Pedestrians.prototype as unknown as { addChunk(k: string, r: unknown, a: unknown[]): void }).addChunk.call(self, '-2,2', td.roads, []);
  const groundY = (Pedestrians.prototype as unknown as { groundY(path: unknown, x: number, z: number): number }).groundY;
  const jumps: string[] = [];
  for (const road of added) {
    if (!FOOT_ROADS.has((road as { t?: string }).t!)) continue;
    let previous: number | undefined;
    for (let i = 2; i < road.p.length; i += 2) {
      const ax = road.p[i - 2], az = road.p[i - 1], dx = road.p[i] - ax, dz = road.p[i + 1] - az, n = Math.ceil(Math.hypot(dx, dz) / 0.5);
      for (let k = 0; k <= n; k++) {
        const x = ax + dx * k / n, z = az + dz * k / n;
        if (x < -545 || x > -520 || z < 1250 || z > 1280) { previous = undefined; continue; }
        const y = groundY.call({ ctx: { terrain, collision: col } }, { src: { road }, bridge: !!(road as { bridge?: boolean }).bridge }, x, z);
        if (previous !== undefined && Math.abs(y - previous) > 0.6) jumps.push(`${road.id} ${z.toFixed(1)} (${previous.toFixed(2)} → ${y.toFixed(2)})`);
        previous = y;
      }
    }
  }
  expect(added.length).toBeGreaterThan(20);
  expect(jumps).toEqual([]);
}, 30_000);

it('paty lamp, stožárů a mobiliáře na Masarykově nábřeží stojí na viditelné ploše', () => {
  const { col, terrain, td } = banks();
  const inArea = (x: number, z: number) => x > -575 && x < -495 && z > 1147 && z < 1275;
  const floating: string[] = [];
  let checked = 0;
  const check = (tag: string, x: number, z: number, base: number) => {
    const crown = col.quayCrownAt?.(x, z, Infinity);
    if (!inArea(x, z) || crown === undefined) return;
    // nad řezem je vidět jen koruna, mimo něj i terén pod ní
    const top = terrain.quayAt(x, z) < 0 ? crown : Math.max(crown, terrain.drawnHeightAt(x, z));
    // nad řezem nesmí být pata ani zapuštěná, jinde ji smí krýt terén
    const off = terrain.quayAt(x, z) < 0 ? Math.abs(base - top) : base - top;
    if (off > 0.08) floating.push(`${tag} ${x.toFixed(1)}/${z.toFixed(1)} (${(base - top).toFixed(2)})`);
    checked++;
  };
  for (const l of layoutLamps(td.roads, td.areas, {}))
    check('lampa', l.x, l.z, col.groundAt(l.x, l.z, col.standAt(l.x, l.z) + 0.5).y);
  const m = (supports as unknown as Record<string, number[]>)['-2,2'];
  for (let i = 0; i < m.length; i += 9) for (const k of [4, 6]) {
    const x = -1000 + m[i + k] / 10, z = 1000 + m[i + k + 1] / 10;
    check('stožár', x, z, col.standAt(x, z));
  }
  const furn = td.furn!;
  for (let i = 0; i < furn.length; i += 4) check('mobiliář', furn[i], furn[i + 1], col.standAt(furn[i], furn[i + 1]));
  expect(checked).toBeGreaterThan(8);
  expect(floating).toEqual([]);
}, 30_000);

it('kontejnery z OSM stojí před zábradlím na horním chodníku a nechají průchod', () => {
  const { col, td } = banks();
  const furn = td.furn!.slice();
  placeQuayRecycling(furn);
  const moved = [...Array(furn.length / 4).keys()].map(k => k * 4).filter(i => furn[i] !== td.furn![i]);
  expect(moved).toHaveLength(1);
  const x = furn[moved[0]], z = furn[moved[0] + 1], yaw = furn[moved[0] + 3];
  // rohy řady 4,0 × 0,96 m: od vozovky k nim musí být volno (zábradlí je za nimi), k obrubníku aspoň 1 m
  for (const u of [-2, 0, 2]) for (const v of [-0.48, 0.48]) {
    const px = x + u * Math.cos(yaw) + v * Math.sin(yaw), pz = z - u * Math.sin(yaw) + v * Math.cos(yaw);
    expect(col.quayCrownAt?.(px, pz, Infinity), `${px.toFixed(1)}/${pz.toFixed(1)}`).toBeGreaterThan(6.4);
    for (let t = px; t < -522; t += 0.05) expect(col.resolve(t, pz, 0.02, 6.5, 1).hit, `zábradlí ${t.toFixed(2)}/${pz.toFixed(1)}`).toBe(false);
  }
  expect(-521.5 - (x + 0.48)).toBeGreaterThan(1);
}, 30_000);
