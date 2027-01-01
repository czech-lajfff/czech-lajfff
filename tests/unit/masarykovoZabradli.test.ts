import { readFileSync } from 'node:fs';
import { Color, Scene, type Mesh } from 'three';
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
import supports from '../../src/transit/tramSupports.json';
import { RoadIndex } from '../../src/roads/workerRoads';
import { KIND } from '../../src/roads/roadGeometry';
import { readRoads } from '../../tools/lib/road-files.mjs';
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
  const lamps = new Map<string, { x: number; y: number; z: number }[]>();
  const scene = new Scene();
  const emb = new Embankments(world as never, scene, col, {
    addFixed(key: string, rows: { x: number; y: number; z: number }[]) { lamps.set(key, rows); },
    removeChunk(key: string) { lamps.delete(key); },
  } as never, new GameTime(), quays);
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

  // Horní chodník od obrubníku přes celý průběžný úsek, po 25 cm v délce i šířce.
  const west = td22.roads.filter(r => [203160833, 518100744].includes(r.id));
  const missing: string[] = [], steep: string[] = [];
  let checkedPaving = 0;
  for (const r of west) for (let k = 2; k < r.p.length; k += 2) {
    const ax = r.p[k - 2], az = r.p[k - 1], dx = r.p[k] - ax, dz = r.p[k + 1] - az;
    const length = Math.hypot(dx, dz);
    for (let d = 0.25; d < length; d += 0.25) {
      const x = ax + dx * d / length, z = az + dz * d / length;
      if (z < 1170 || z > 1268) continue;
      const at = (out: number) => col.crownAt?.(x - dz / length * out, z + dx / length * out, Infinity);
      const near = at(r.w / 2 + 0.25);
      for (let out = 0.25; out <= 2.5; out += 0.25) {
        const offset = r.w / 2 + out;
        const px = x - dz / length * offset, pz = z + dx / length * offset;
        // Zaoblený začátek širšího úseku překrývá kraj užšího ramene.
        const other = west.find(road => road.id !== r.id)!;
        const overlaps = Array.from({ length: other.p.length / 2 - 1 }, (_, i) => i * 2)
          .some(i => ptSeg(px, pz, other.p[i], other.p[i + 1], other.p[i + 2], other.p[i + 3]) < other.w / 2 + 0.22);
        if (overlaps) continue;
        const y = at(offset);
        if (y === undefined) missing.push(`${z.toFixed(2)}/${out}`);
        // u mostu má chodník příčný sklon podle desky, na kterou navazuje
        else if (z <= 1262 && near !== undefined && Math.abs(y - near) > 0.18) steep.push(`${z.toFixed(2)}/${out} (${near.toFixed(2)} → ${y.toFixed(2)})`);
        checkedPaving++;
      }
    }
  }
  expect(checkedPaving).toBeGreaterThan(3900);
  expect(missing.slice(0, 10), `${missing.length} bodů bez chodníku`).toEqual([]);
  expect(steep.slice(0, 10), `${steep.length} bodů na svahu`).toEqual([]);

  const poles = supports['-2,2'];
  let checkedMasts = 0;
  for (let i = 0; i < poles.length; i += 9) {
    const x = poles[i + 4] / 10 - 1000, z = poles[i + 5] / 10 + 1000;
    if (x < -530 || x > -510 || z < 1170 || z > 1268 || (poles[i + 8] & 1)) continue;
    const y = col.quayCrownAt?.(x, z, Infinity);
    expect(y).toBeDefined();
    // Patka stožáru sahá pod povrch chodníku, výška a poloha závěsu zůstávají.
    expect(col.standAt(x, z)).toBeLessThanOrEqual(y! + 0.02);
    expect(y! - col.standAt(x, z)).toBeLessThan(0.35);
    checkedMasts++;
  }
  expect(checkedMasts).toBe(3);
  const localLamps = [...lamps.values()].flat().filter(l => l.x > -540 && l.x < -505 && l.z > 1170 && l.z < 1268);
  expect(localLamps.length).toBeGreaterThanOrEqual(2);
  for (const lamp of localLamps) expect(col.quayCrownAt?.(lamp.x, lamp.z, Infinity)).toBeCloseTo(lamp.y, 1);

  // Pásy silnic a pěších cest nesmí prosvítat dlažbou chodníku ani s ní splývat v téže rovině.
  const tris: number[][] = [], paths: number[][] = [];
  for (const g of new RoadIndex(readRoads('public/data/roads.bin')).build(td22, grid)) if (g) for (let i = 0; i < g.index.length; i += 3) {
    const v = [0, 1, 2].map(k => g.index[i + k]);
    const p = v.map(n => Array.from(g.position.subarray(n * 3, n * 3 + 3)));
    if (p.every(q => q[2] < 1150 || q[0] > -495) || p.every(q => q[2] > 1270 || q[0] < -545)) continue;
    const kind = (g.road[v[0] * 4 + 3] >> 8) & 15;
    if (kind === KIND.footway) paths.push(p.flat());
    if (kind !== KIND.stairRail) tris.push(p.flat());
  }
  const roadAt = (x: number, z: number, from = tris) => {
    let y = -Infinity;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of from) {
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) y = Math.max(y, u * ay + w * by + (1 - u - w) * cy);
    }
    return y;
  };
  // před lícem zdi u Jiráskova mostu nevisí pás schodů v úrovni terénu
  for (const [x, z] of [[-531.99, 1265.76], [-534.18, 1270.28], [-533.6, 1272]]) expect(roadAt(x, z), `${x}/${z}`).toBe(-Infinity);
  const kerbLine = [[1148, -505.42], [1157.1, -506.93], [1232.7, -519.65], [1236, -521.50], [1276.7, -528.46]];
  const poking: string[] = [], holes: string[] = [];
  let worst = 0;
  for (let z = 1152; z <= 1268; z += 0.25) {
    const i = kerbLine.findIndex(([kz]) => kz >= z), [az, ax] = kerbLine[i - 1], [bz, bx] = kerbLine[i];
    const kerb = ax + (bx - ax) * (z - az) / (bz - az);
    const top = col.quayCrownAt?.(kerb - 0.3, z, Infinity) ?? Infinity;
    for (let out = 0.05; out <= 2.5; out += 0.1) {
      const x = kerb - out, y = col.quayCrownAt?.(x, z, Infinity);
      if (y === undefined) { holes.push(`${z}/${out.toFixed(2)}`); continue; }
      // u severního konce je koruna ještě úzká, pod ní sjíždí pěšina k náplavce
      if (z < 1155 && y < top - 0.15) continue;
      const over = roadAt(x, z) - (y - 0.008);
      if (over > 0) { poking.push(`${z}/${out.toFixed(2)}`); worst = Math.max(worst, over); }
    }
  }
  // Pěší pásy nepřesahují přes obrubník na vozovku (přechod u Mánesa je výjimka).
  const over: string[] = [];
  for (let z = 1148; z <= 1232; z += 0.25) {
    if (z > 1153 && z < 1161) continue;
    const i = Math.max(1, kerbLine.findIndex(([kz]) => kz >= z)), [az, ax] = kerbLine[i - 1], [bz, bx] = kerbLine[i];
    const kerb = ax + (bx - ax) * (z - az) / (bz - az);
    for (let out = 0.08; out <= 0.6; out += 0.08) if (roadAt(kerb + out, z, paths) > -Infinity) over.push(`${z}/${out.toFixed(2)}`);
  }
  expect(over.slice(0, 10), `${over.length} bodů pásu na vozovce`).toEqual([]);
  expect(holes.slice(0, 10), `${holes.length} bodů bez dlažby u obrubníku`).toEqual([]);
  expect(poking.slice(0, 10), `${poking.length} bodů prosvítá (nejvíc ${worst.toFixed(3)} m)`).toEqual([]);

  // Pás u přechodu drží plnou šířku, dlažba uvnitř pásu nemá obrubník.
  for (const offset of [0.5, 1, 1.5, 2, 2.5]) {
    let previous: number | undefined;
    for (let z = 1155; z <= 1167; z += 0.25) {
      const x = -504.8 - 0.168 * (z - 1157.1) - 2.1 - offset;
      const y = col.quayCrownAt?.(x, z, Infinity);
      expect(y).toBeDefined();
      if (previous !== undefined) expect(Math.abs(y! - previous)).toBeLessThan(0.015);
      previous = y;
    }
  }

  // Zelené zábradlí končí sloupkem před vstupem na schody a nepřesahuje do mezery.
  const iron = new Color(0x42544b), stone = new Color(0xab9f8c), rail: number[][] = [], posts: number[][] = [];
  scene.traverse((o) => {
    const g = (o as Mesh).geometry, color = g?.getAttribute('color'), pos = g?.getAttribute('position');
    if (color && pos) for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      if (z <= 1262 || z >= 1284 || x <= -546 || x >= -525) continue;
      if (Math.abs(color.getX(i) - iron.r) < .01 && Math.abs(color.getY(i) - iron.g) < .01) rail.push([x, pos.getY(i), z]);
      if (Math.abs(color.getX(i) - stone.r) < .01 && Math.abs(color.getY(i) - stone.g) < .01) posts.push([x, pos.getY(i), z]);
    }
  });
  expect(rail.length).toBeGreaterThan(0);
  const endZ = Math.max(...rail.map(p => p[2]));
  expect(endZ).toBeLessThan(1268.25);
  const [endX] = rail.find(p => p[2] === endZ)!;
  const post = posts.filter(p => Math.hypot(p[0] - endX, p[2] - endZ) < .3);
  expect(Math.max(...post.map(p => p[1])) - Math.min(...post.map(p => p[1]))).toBeGreaterThan(1);
  expect(col.resolve(endX, endZ - .05, .1, Math.min(...post.map(p => p[1]))).hit).toBe(true);
  const z = 1272.15, x = -533.6, y = col.feetAt(x, z, Infinity);
  expect(col.resolve(x, z, .35, y).hit).toBe(false);

  // Na předmostí Jiráskova mostu se z chodníku přejde bez schodu po celé šířce.
  const floorAt = (x: number, z: number) => col.quayCrownAt?.(x, z, Infinity) ?? bridges.deckAt(x, z) ?? NaN;
  const stairs: string[] = [];
  for (let x = -531.5; x <= -527.5; x += 0.25) for (let z = 1262; z < 1274; z += 0.25) {
    const [here, next] = [floorAt(x, z), floorAt(x, z + 0.25)];
    if (here < 5.5 || next < 5.5) continue; // před lícem zdi je dolní pás
    const step = Math.abs(next - here);
    if (!(step < 0.08)) stairs.push(`${x}/${z} (${step.toFixed(2)})`);
  }
  expect(stairs.slice(0, 10), `${stairs.length} schodů u mostu`).toEqual([]);

  // Za koncem mostního zábradlí leží koruna i čela celé pod deskou, jinak po mostě vedou tenké čáry.
  const above: string[] = [];
  scene.traverse((o) => {
    const g = (o as Mesh).geometry, pos = g?.getAttribute('position'), index = g?.index;
    if (!pos || !index) return;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => index.getX(i + k));
      if (Math.max(pos.getZ(a), pos.getZ(b), pos.getZ(c)) < 1272.4 || Math.min(pos.getZ(a), pos.getZ(b), pos.getZ(c)) > 1284
        || Math.max(pos.getX(a), pos.getX(b), pos.getX(c)) < -542 || Math.min(pos.getX(a), pos.getX(b), pos.getX(c)) > -524) continue;
      const color = g.getAttribute('color');
      if (Math.abs(color.getX(a) - iron.r) < 0.01 && Math.abs(color.getY(a) - iron.g) < 0.01) continue; // zábradlí
      for (let u = 0; u <= 1; u += 0.1) for (let v = 0; u + v <= 1; v += 0.1) {
        const at = (get: (n: number) => number) => get(a) + (get(b) - get(a)) * u + (get(c) - get(a)) * v;
        const x = at(n => pos.getX(n)), y = at(n => pos.getY(n)), z = at(n => pos.getZ(n));
        const deck = z > 1272.4 ? bridges.deckAt(x, z) : null;
        if (deck !== null && y > deck - 0.01 && y < deck + 0.5) above.push(`${x.toFixed(2)}/${z.toFixed(2)} (+${(y - deck).toFixed(3)})`);
      }
    }
  });
  expect(above.slice(0, 10), `${above.length} bodů koruny nad deskou`).toEqual([]);

  // U jižního konce má chodník příčný sklon desky, ale žádný schod.
  for (let z = 1262.25; z <= 1268; z += 0.25) {
    const i = kerbLine.findIndex(([kz]) => kz >= z), [az, ax] = kerbLine[i - 1], [bz, bx] = kerbLine[i];
    const kerb = ax + (bx - ax) * (z - az) / (bz - az);
    for (let out = 0.15; out <= 2.4; out += 0.1) {
      const y = col.quayCrownAt?.(kerb - out, z, Infinity), next = col.quayCrownAt?.(kerb - out - 0.1, z, Infinity);
      expect(Math.abs(y! - next!), `${z}/${out.toFixed(2)}`).toBeLessThan(0.03);
    }
  }

  // Jižní konec před deskou nájezdu má dvě viditelné úrovně oddělené zdí.
  const quayTop = col.quayCrownAt?.(-535.04, 1272.07, Infinity);
  const quayFoot = col.quayCrownAt?.(-535.70, 1271.92, Infinity);
  expect(quayTop).toBeGreaterThan(6.6);
  expect(quayFoot).toBeLessThan(3.9);
  expect(terrain.quayAt(-535.70, 1271.92)).toBeLessThan(0);
  expect(col.resolve(-535.04, 1272.07, 0.35, quayTop!).hit).toBe(true);

  // Chodí se po tom, co je vidět: po celém dolním pásu i horním chodníku po 0,5 m souhlasí kresba s kolizí.
  const floors: number[][] = [];
  const addFloor = (t: number[]) => {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t;
    if (Math.max(az, bz, cz) < 1150 || Math.min(az, bz, cz) > 1284 || Math.min(ax, bx, cx) > -495) return;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    // Jen pochozí plochy. Vrcholky sloupků leží nad 7,2 m.
    if (Math.abs(ny) > 0.8 * Math.hypot(nx, ny, nz) && Math.max(ay, by, cy) < 7.2) floors.push(t);
  };
  scene.traverse((o) => {
    const g = (o as Mesh).geometry, pos = g?.getAttribute('position'), index = g?.index;
    if (!pos || !index) return;
    for (let i = 0; i < index.count; i += 3) {
      addFloor([0, 1, 2].flatMap(k => { const n = index.getX(i + k); return [pos.getX(n), pos.getY(n), pos.getZ(n)]; }));
    }
  });
  const steps = bridges.jiraskuvStairs!.mesh.getAttribute('position').array;
  for (let i = 0; i < steps.length; i += 9) addFloor(Array.from(steps.slice(i, i + 9)));
  const off: string[] = [];
  let low = 0, high = 0;
  for (let z = 1152; z <= 1280; z += 0.5) {
    const i = Math.max(1, kerbLine.findIndex(([kz]) => kz >= z) < 0 ? kerbLine.length - 1 : kerbLine.findIndex(([kz]) => kz >= z));
    const [az, ax] = kerbLine[i - 1], [bz, bx] = kerbLine[i], kerb = ax + (bx - ax) * (z - az) / (bz - az);
    for (let w = 0.5; w <= 18; w += 0.5) {
      const x = kerb - w;
      let y = roadAt(x, z, floors);
      // Mimo řez je vidět terén. Jeho kolize (heightAt) se od kresby liší všude ve městě, tady u rampy Mánesa až o 15 cm.
      if (terrain.quayAt(x, z) >= 0 && terrain.drawnHeightAt(x, z) > y - 0.2) y = Math.max(y, terrain.heightAt(x, z));
      const deck = bridges.deckAt(x, z);
      if (y === -Infinity || (deck !== null && deck > y - 0.1 && deck < y + 1.3) || roadAt(x, z, floors) === -Infinity) continue;
      const got = col.groundAt(x, z, y + 0.1).y;
      if (Math.abs(got - y) > 0.08) off.push(`${z}/${w} (${y.toFixed(2)} → ${got.toFixed(2)})`);
      if (y < 4.5) low++; else high++;
    }
  }
  expect(low).toBeGreaterThan(500);
  expect(high).toBeGreaterThan(500);
  expect(off.slice(0, 10), `${off.length} bodů, kde se chodí jinde, než je vidět`).toEqual([]);

  // Dolní pás pokračuje pod Jiráskovým mostem bez neviditelného schodu (osa náplavky 138244927).
  const band: [number, number][] = [[-535, 1252], [-543, 1278.2], [-546.3, 1289.4], [-551.5, 1311.3], [-555.1, 1338.9]];
  const jumps: string[] = [];
  let previous = col.groundAt(band[0][0], band[0][1], 4.8).y;
  for (let i = 1; i < band.length; i++) {
    const [ax, az] = band[i - 1], [bx, bz] = band[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25);
    for (let k = 1; k <= n; k++) {
      const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, y = col.groundAt(x, z, previous + 0.3).y;
      if (Math.abs(y - previous) > 0.15) jumps.push(`${z.toFixed(2)} (${previous.toFixed(2)} → ${y.toFixed(2)})`);
      previous = y;
    }
  }
  expect(jumps.slice(0, 10), `${jumps.length} schodů na dolním pásu`).toEqual([]);

  // Hráč projde dolním pásem pod most a zpět, stále dole.
  const lower: [number, number][] = [[-530, 1235], [-535, 1252], [-539.5, 1267], [-543, 1278.2]];
  for (const route of [lower, [...lower].reverse()]) {
    const p = new Player({ axis: (_: string, k: string) => Number(k === 'KeyW'), isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, col);
    p.spawn(route[0][0], route[0][1], 0, col.groundAt(route[0][0], route[0][1], 4.5).y + 0.05);
    let top = p.pos.y;
    for (const [tx, tz] of route.slice(1)) {
      let left = Infinity;
      for (let k = 0; k < 2400 && left > 0.8; k++) {
        p.update(1 / 60, Math.atan2(tx - p.pos.x, tz - p.pos.z));
        left = Math.hypot(p.pos.x - tx, p.pos.z - tz);
        top = Math.max(top, p.pos.y);
      }
      expect(left, `k bodu ${tx}/${tz}`).toBeLessThanOrEqual(0.8);
    }
    expect(top).toBeLessThan(5); // horní chodník je o 1,6 m výš
  }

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

  // 2. Za předmostím zůstává Rašínovo nábřeží beze změny (front = 13).
  expect(quayProfile({ x: -533, z: 1320, nx: 1, nz: 0, s: 0 }, RASIN_WIDTH).front).toBeCloseTo(RASIN_WIDTH, 6);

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
