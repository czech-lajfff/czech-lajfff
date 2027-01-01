import { readFileSync } from 'node:fs';
import { Color, Scene, type Mesh } from 'three';
import { expect, it } from 'vitest';
import { COVERED, outsideLowerRoad } from '../../src/world/masarykLowerRoad';
import { Polyline } from '../../src/core/util';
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
import { placeQuayPath, placeQuayRecycling } from '../../src/world/quayStreet';
import { Pedestrians } from '../../src/city/Pedestrians';
import { FOOT_ROADS } from '../../src/city/pedLogic';
import { GameTime } from '../../src/core/GameTime';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walk, walker } from '../lib/bridgeWalk';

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
  return { col, terrain, td, emb };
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

it('chodci používají schody k náplavce bez výškového skoku', () => {
  const { col, terrain, td } = banks();
  const added: { id: number; p: ArrayLike<number> }[] = [];
  const self = {
    walkVersion: 0, removeChunk() {}, ctx: { world: { manifest: {} }, collision: col }, crossingWays: new Set(), places: { along: () => 1, at: () => 1 },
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
  for (const id of [335571834, 87249741]) expect(added.some(road => road.id === id)).toBe(true);
  expect(jumps).toEqual([]);
}, 30_000);

it('paty lamp, stožárů a mobiliáře na Masarykově nábřeží stojí na viditelné ploše', () => {
  const { col, terrain, td } = banks();
  const inArea = (x: number, z: number) => x > -575 && x < -495 && z > 1147 && z < 1290;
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
  expect(moved).toHaveLength(2);
  for (const i of moved) {
  const x = furn[i], z = furn[i + 1], yaw = furn[i + 3];
  // rohy řady 4,0 × 0,96 m: od vozovky k nim musí být volno (zábradlí je za nimi), k obrubníku aspoň 1 m
  for (const u of [-2, 0, 2]) for (const v of [-0.48, 0.48]) {
    const px = x + u * Math.cos(yaw) + v * Math.sin(yaw), pz = z - u * Math.sin(yaw) + v * Math.cos(yaw);
    expect(col.quayCrownAt?.(px, pz, Infinity), `${px.toFixed(1)}/${pz.toFixed(1)}`).toBeGreaterThan(6.4);
    for (let t = px; t < px + 1.5; t += 0.05) expect(col.resolve(t, pz, 0.02, 6.5, 1).hit, `zábradlí ${t.toFixed(2)}/${pz.toFixed(1)}`).toBe(false);
  }
  expect(x).toBeLessThan(-513);
  }
}, 30_000);

it('spodní cesta klesá k rovině nad hladinou bez schodů a strmých míst', () => {
  const { col, terrain, td } = banks();
  const water = terrain.waterLevelAt(-545, 1240);
  const steps: string[] = [];
  for (const id of [138244926, 138244927, 168680240, 1198231609]) {
    const road = td.roads.find(r => r.id === id)!;
    let previous: { x: number; z: number; y: number } | undefined;
    for (let i = 2; i < road.p.length; i += 2) {
      const ax = road.p[i - 2], az = road.p[i - 1], dx = road.p[i] - ax, dz = road.p[i + 1] - az, length = Math.hypot(dx, dz);
      for (let d = 0; d <= length; d += 0.25) {
        const x = ax + dx * d / length, z = az + dz * d / length;
        const y = col.groundAt(x, z, (previous?.y ?? col.standAt(x, z)) + 0.5).y;
        // severně od z = 1150 se nic neměnilo a hrana pásu tam vybírá i horní chodník
        if (previous && z > 1150 && Math.abs(y - previous.y) > 0.2) steps.push(`${id} ${z.toFixed(1)} (${previous.y.toFixed(2)} → ${y.toFixed(2)})`);
        previous = { x, z, y };
        if (z > 1232 && z < 1276) expect(y - 3.3, `${id} ${z.toFixed(1)}`).toBeCloseTo(0, 1);
        if (z > 1185 && z < 1296) expect(y - water).toBeGreaterThan(0.8);
      }
    }
  }
  expect(steps).toEqual([]);
  // po 5 m nejvýš 6,6 %; obě cesty jako jedna lomená čára od severu k jihu, aby se měřilo i přes lomy a spoj
  const points = [138244926, 138244927].flatMap(id => {
    const p = td.roads.find(r => r.id === id)!.p;
    return Array.from({ length: p.length / 2 }, (_, i) => ({ x: p[2 * i], z: p[2 * i + 1] })).reverse();
  });
  const line = new Polyline(points.flatMap(p => [p.x, p.z]));
  let measured = 0;
  for (let d = 0; d + 5 <= line.length; d++) {
    const [px, pz] = line.sample(d), [qx, qz] = line.sample(d + 5);
    if (pz < 1182 || qz > 1296) continue;
    const grade = Math.abs(col.standAt(qx, qz) - col.standAt(px, pz)) / 5;
    expect(grade, `${pz.toFixed(1)}`).toBeLessThan(0.066);
    measured++;
  }
  expect(measured).toBeGreaterThan(90);
}, 30_000);

it('dlažba spodní cesty je napříč rovná a žádný nakreslený terén ani pás z osy nad ni nevystupuje', () => {
  const { col, terrain, td } = banks();
  const off: string[] = [];
  let checked = 0;
  for (const id of [138244926, 138244927]) {
    const road = td.roads.find(r => r.id === id)!;
    for (let i = 2; i < road.p.length; i += 2) {
      const ax = road.p[i - 2], az = road.p[i - 1], dx = road.p[i] - ax, dz = road.p[i + 1] - az, length = Math.hypot(dx, dz);
      for (let d = 0; d <= length; d += 0.5) {
        const x = ax + dx * d / length, z = az + dz * d / length, at = col.quayCrownAt!(x, z, Infinity)!;
        if (z < 1200 || z > 1278) continue;
        for (let side = -4; side <= 3; side++) {
          const px = x - dz / length * side, pz = z + dx / length * side, floor = col.quayCrownAt!(px, pz, Infinity);
          if (floor === undefined || floor > at + 1) continue;
          if (Math.abs(floor - at) > 0.12 || (terrain.quayAt(px, pz) >= 0 && terrain.drawnHeightAt(px, pz) > floor + 0.08)) off.push(`${pz.toFixed(1)}/${side} ${(floor - at).toFixed(2)}`);
          checked++;
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(700);
  expect(off.slice(0, 10), `${off.length} bodů`).toEqual([]);
  // pásy z os OSM nad sníženou dlažbou se nekreslí
  for (const id of COVERED) for (const part of outsideLowerRoad(id, td.roads.find(r => r.id === id)!.p))
    for (let i = 1; i < part.length; i += 2) expect(part[i] <= 1180.01 || part[i] >= 1295.99, `${id} ${part[i].toFixed(1)}`).toBe(true);
}, 30_000);

it('chodci u Masarykova nábřeží nestojí pod dlažbou ani se nepřichytí jinam', () => {
  const { col, terrain, td } = banks();
  const groundY = (Pedestrians.prototype as unknown as { groundY(path: unknown, x: number, z: number): number }).groundY;
  // „dříve“ = stejná funkce bez koruny nábřeží; kolize sama čte `crownAt`, takže se nemění
  const without = Object.create(col, { quayCrownAt: { value: undefined } }) as typeof col;
  const below: string[] = [], raised: string[] = [], lowered: string[] = [];
  let checked = 0, elsewhere = 0;
  for (const road of td.roads) {
    if (!['footway', 'pedestrian', 'path', 'steps'].includes(road.t) || road.bridge) continue;
    for (let i = 2; i < road.p.length; i += 2) {
      const ax = road.p[i - 2], az = road.p[i - 1], dx = road.p[i] - ax, dz = road.p[i + 1] - az, length = Math.hypot(dx, dz);
      for (let d = 0; d < length; d += 0.5) for (let side = -4; side <= 4; side++) {
        const x = ax + dx * d / length - dz / length * side, z = az + dz * d / length + dx / length * side;
        const path = { src: { road }, bridge: false };
        const y = groundY.call({ ctx: { terrain, collision: col } }, path, x, z);
        const before = groundY.call({ ctx: { terrain, collision: without } }, path, x, z);
        const floor = col.quayCrownAt!(x, z, Infinity);
        if (x < -575 || x > -495 || z < 1147 || z > 1340) { expect(y).toBe(before); elsewhere++; continue; }
        if (y < before - 0.001) lowered.push(`${road.id} ${x.toFixed(1)}/${z.toFixed(1)}`);
        // horní chodník zůstal, kde byl
        if (before > 6 && Math.abs(y - before) > 0.001) raised.push(`${road.id} ${x.toFixed(1)}/${z.toFixed(1)} ${before.toFixed(2)} → ${y.toFixed(2)}`);
        if (floor === undefined || terrain.quayAt(x, z) >= 0 || z < 1180 || z > 1296) continue;
        if (floor - y > 0.08) below.push(`${road.id}/${side} ${z.toFixed(1)} ${y.toFixed(2)} < ${floor.toFixed(2)}`);
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(3000);
  expect(elsewhere).toBeGreaterThan(1000);
  expect(below.slice(0, 10), `${below.length} z ${checked} pod dlažbou`).toEqual([]);
  expect(raised.slice(0, 10), `${raised.length} změn na horní ulici`).toEqual([]);
  expect(lowered.slice(0, 10), `${lowered.length} snížených`).toEqual([]);
}, 60_000);

it('vázací pacholata na Masarykově nábřeží jsou po 24 m a stojí na dlažbě', () => {
  const { col, emb } = banks();
  const iron = new Color(0x463d37);
  const posts: { x: number; z: number; base: number; vertices: number }[] = [];
  for (const mesh of (emb as unknown as { group: { children: Mesh[] } }).group.children) {
    const p = mesh.geometry.getAttribute('position'), c = mesh.geometry.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (x < -575 || x > -495 || z < 1140 || z > 1260 || Math.hypot(c.getX(i) - iron.r, c.getY(i) - iron.g, c.getZ(i) - iron.b) > 0.01) continue;
      let post = posts.find(k => Math.hypot(k.x - x, k.z - z) < 0.5);
      if (!post) posts.push(post = { x, z, base: y, vertices: 0 });
      post.base = Math.min(post.base, y); post.vertices++;
    }
  }
  // kruhy v líci zdi mají málo vrcholů, pacholata na dlažbě hodně
  const bollards = posts.filter(k => k.vertices > 100).sort((a, b) => a.z - b.z);
  expect(bollards.map(k => Math.round(k.z))).toEqual([1160, 1183, 1207, 1230, 1253]);
  for (const k of bollards) expect(Math.abs(k.base - col.quayCrownAt!(k.x, k.z, Infinity)!), `z ${k.z.toFixed(1)}`).toBeLessThan(0.08);
}, 30_000);

it('chodník u Mánesova mostu neprochází zábradlím koruny', () => {
  const { col, td } = banks();
  placeQuayPath(td.roads);
  const p = td.roads.find(r => r.id === 555781236)!.p;
  const hits: string[] = [];
  let checked = 0;
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, length = Math.hypot(dx, dz);
    for (let d = 0; d < length; d += 0.1) {
      const x = ax + dx * d / length, z = az + dz * d / length;
      if (z < 1143 || z > 1160) continue;
      // poloměr chodce při odsunování od zdí
      if (col.resolve(x, z, 0.35, col.feetAt(x, z, col.standAt(x, z) + 0.5), 1).hit) hits.push(`${x.toFixed(2)}/${z.toFixed(1)}`);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(100);
  expect(hits).toEqual([]);
}, 30_000);

it('Jiráskovy schody jsou průchozí při obou okrajích i uprostřed', () => {
  const { col, td } = banks();
  const stair = col.bridges.jiraskuvStairs!;
  expect(stair.rise).toBeLessThanOrEqual(0.15);
  expect(stair.count * stair.rise).toBeCloseTo(stair.top - stair.bottom);

  const read = (id: number) => Array.from(td.roads.find(r => r.id === id)!.p);
  const a = read(168680240), b = read(335571834), c = read(87249741), d = read(1414327920);
  for (const offset of [-0.65, 0, 0.65]) {
    const line = new Polyline([...a.slice(2), b[0] + offset, b[1], b[2] + offset, b[3],
      c[0] + offset, c[1], ...d.slice(4, 6)]);
    for (const dir of [-1, 1]) {
      const path = { id: 335571834, line, bridge: false, lo: 0, hi: line.length };
      expect(walk(walker(col), path, dir).events, `${offset} / ${dir}`).toEqual([]);
      const falls: number[] = [];
      walk(walker(col), path, dir, fall => falls.push(fall.drop));
      expect(falls, `${offset} / ${dir}`).toEqual([]);
    }
  }

  for (const id of [335571834, 87249741]) {
    const line = new Polyline(read(id)), drops: number[] = [];
    walk(walker(col), { id, line, bridge: false, lo: 0, hi: line.length }, -1, fall => drops.push(fall.drop));
    expect(drops).toEqual([]);
  }

  expect(col.feetAt(-537, 1266, 3.3)).toBeCloseTo(3.3, 5);
  const guard = stair.guards.find(g => g.side < 0 && g.bz - g.az > 10)!;
  const x = (guard.ax + guard.bx) / 2, z = (guard.az + guard.bz) / 2;
  for (const side of [-.08, .08]) expect(col.resolve(x + side, z, .35, (guard.ha + guard.hb) / 2, 1.8).hit).toBe(true);
}, 30_000);
