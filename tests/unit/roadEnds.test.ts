import { Polyline } from '../../src/core/util';
import { highDeck } from '../../src/world/highDecks';
import { palackehoWalkPath } from '../../src/world/palackehoWalks';
import { PALACKEHO_FRAME as frame, PALACKEHO_ROAD } from '../../src/world/palackehoLayout';
import { stefanikClipmap, stefanikTerrainJoin } from '../../src/world/stefanikTerrainJoin';
import { Collision } from '../../src/world/Collision';
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain, buildClipmapGeometry } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { tileNear } from '../lib/worldNear';

const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin'));
let collision: Collision;
beforeAll(() => {
  const grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  collision = new Collision(terrain, new Bridges(base, terrain));
  const roads = new RoadIndex(readRoads());
  for (const [x, z] of [[2898, 5562], [3133, 5066], [-1836, 5749], [5940, 2807], [4125, 3498], [4126, 3501], [4540, -1650], [-536, 1601]]) {
    const i = Math.floor(x / 500), j = Math.floor(z / 500), key = `${i},${j}`;
    const tile = decodeTile(read(`world/t_${i}_${j}.bin`));
    const geo = roads.build(i === -4 && j === 11 ? tile : tileNear(tile, x, z, 90), grid);
    collision.setBanks(key, banksOf(geo));
    collision.setRaisedRoads(key, raisedOf(geo), { minX: i * 500, minZ: j * 500, maxX: i * 500 + 500, maxZ: j * 500 + 500 });
  }
}, 30000);

/** Koncový bod osy a jednotkový směr ven z ní. */
function endOf(p: ArrayLike<number>, start: boolean) {
  const i = start ? 0 : p.length - 2, j = start ? 2 : i - 2;
  const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], length = Math.hypot(dx, dz);
  return { x: p[i], z: p[i + 1], ux: dx / length, uz: dz / length };
}

function meetsStreet(p: ArrayLike<number>, start: boolean, w: number) {
  const end = endOf(p, start), { ux, uz } = end;
  for (const offset of [-w / 2, -w / 4, 0, w / 4, w / 2]) {
    const x = end.x + uz * offset, z = end.z - ux * offset;
    const at = (s: number, hint = Infinity) => collision.groundAt(x + ux * s, z + uz * s, hint);
    expect(at(-0.01).bridge).toBe(true);
    const where = `konec ${x.toFixed(1)}, ${z.toFixed(1)}, příčně ${offset}: deska ${at(-0.01).y.toFixed(3)}, za ní ${at(0.01).y.toFixed(3)}, terén ${collision.terrain.heightAt(x, z).toFixed(3)}`;
    // Souběžný chodník může přesahovat za čelo. Rozhoduje výška obou povrchů.
    expect(Math.abs(at(0.01).y - collision.terrain.heightAt(x, z)), where).toBeLessThan(0.05);
    expect(Math.abs(at(-0.01).y - at(0.01).y), where).toBeLessThan(0.05);
    for (const dir of [-1, 1]) {
      let y = at(-12 * dir).y;
      for (let k = -47; k <= 48; k++) {
        const next = at(k * dir / 4, y).y;
        expect(Math.abs(next - y), `příčně ${offset}, podélně ${k * dir / 4}`).toBeLessThan(0.16);
        y = next;
      }
    }
  }
}

for (const [name, id, start] of [
  ['Jižní spojka', 25923942, false], ['5. května', 1058830967, true],
  ['Jižní spojka zpět', 25923937, true], ['5. května zpět', 913591235, false],
  ['5. května odbočka', 4844921, false],
  ['5. května východ', 913591234, false], ['5. května východ zpět', 913591235, true],
] as const) it(`${name} – čelo mostu dosedá na ulici po celé šířce`, () => {
  const { p: axis, w } = base.bridges.find(r => r.id === id)!;
  const p = id === 913591235 && start ? [3203.59, 5096.53, ...axis.slice(2)] : axis;
  // Desky Jižní spojky na tomto konci nekončí na ulici: dál stoupá nájezd na opěrách. Kontroluje se proto zvlášť,
  // že deska navazuje na nájezd, a že konec nájezdu dosedá na ulici stejně přísně jako čelo desky jinde.
  const line = name.startsWith('Jižní spojka') ? highDeck(id, p, w / 2, collision.terrain)!.p : undefined;
  if (line) {
    const { x: dx0, z: dz0, ux, uz } = endOf(p, start);
    for (const offset of [-w / 2, -w / 4, 0, w / 4, w / 2]) {
      const x = dx0 + uz * offset, z = dz0 - ux * offset;
      const before = collision.groundAt(x - ux * 0.01, z - uz * 0.01), after = collision.groundAt(x + ux * 0.01, z + uz * 0.01);
      expect(before.bridge && after.bridge, `deska → nájezd, příčně ${offset}`).toBe(true);
      expect(Math.abs(before.y - after.y)).toBeLessThan(0.05);
    }
  }
  meetsStreet(line ?? p, start, w);
});

for (const [name, x, z, angle, half, height] of [
  ['Průběžná', 5940.3, 2807.7, 2.935, 2.1, 49.3],
  ['Záběhlická', 4125.2, 3497.8, 1.3803, 4, 35.4],
  ['Spojovací sever', 4553.2, -1642.3, -2.2089, 6, 16.4],
  ['Spojovací jih', 4534.8, -1642, 0.93, 6, 16.2],
] as const) it(`${name} – vozovka pod tratí zůstává na spodní úrovni`, () => {
  const ux = Math.sin(angle), uz = Math.cos(angle);
  for (const offset of [-half, 0, half]) for (const dir of [-1, 1]) {
    let y: number = height, step = 0, clearance = Infinity;
    for (let k = -160; k <= 160; k++) {
      const s = k * dir / 4, px = x + s * ux + offset * uz, pz = z + s * uz - offset * ux;
      const next = collision.groundAt(px, pz, y + 0.3).y;
      if (k > -160) step = Math.max(step, Math.abs(next - y));
      y = next;
      const deck = collision.bridges.deckAt(px, pz);
      if (deck !== null && deck > y + 1) clearance = Math.min(clearance, deck - y - 1.4);
    }
    expect(step).toBeLessThan(0.16);
    expect(Number.isFinite(clearance)).toBe(true);
    expect(clearance).toBeGreaterThan(4);
  }
});

it('zářez Spojovací se vejde do podrobné sítě terénu', () => {
  const grid = collision.terrain.data;
  const patch = stefanikTerrainJoin(grid, grid, 'spojovaci');
  const clip = stefanikClipmap(buildClipmapGeometry(10, 8), patch, 4480, -1600, 1);
  expect(clip.getAttribute('position').count).toBeLessThan(65536);
});

it('5. května – odbočka i hlavní pás zůstávají nad spodní silnicí', () => {
  for (const id of [1058830967, 913591234, 4844921]) {
    const { p } = base.bridges.find(r => r.id === id)!;
    for (let k = 0; k <= 100; k++) {
      const t = k / 100;
      const h = collision.groundAt(p[0] + (p[2] - p[0]) * t, p[1] + (p[3] - p[1]) * t);
      expect(h.bridge).toBe(true);
      expect(h.y).toBeGreaterThan(63);
    }
  }
});

it('Palackého most – jízdní pásy a pěší trasy na předmostí mají volný průchod', () => {
  const tile = decodeTile(read('world/t_-2_3.bin'));
  for (const id of [996102488, 133330965, 996102487, 152460914]) {
    const { p } = tile.roads.find(r => r.id === id)!;
    const path = palackehoWalkPath(id, p);
    let previous: number | undefined;
    for (let i = 2; i < path.length; i += 2) {
      const dx = path[i] - path[i - 2], dz = path[i + 1] - path[i - 1];
      const n = Math.ceil(Math.hypot(dx, dz) * 10);
      for (let k = 0; k <= n; k++) {
        const x = path[i - 2] + dx * k / n, z = path[i - 1] + dz * k / n;
        if (Math.abs(frame.offset(x, z)) > 16) continue;
        const h = collision.groundAt(x, z, 12.47).y;
        expect(h).toBeGreaterThan(12);
        if (previous !== undefined) expect(Math.abs(h - previous), String(id)).toBeLessThan(0.15);
        previous = h;
        expect(collision.resolve(x, z, 0.35, h).hit, String(id)).toBe(false);
      }
    }
  }
  for (const side of [-1, 1]) for (let i = -68; i <= 150; i++) {
    const s = i / 10;
    const half = PALACKEHO_ROAD + Math.max(0, -s / 6.9) * (11.5 - PALACKEHO_ROAD);
    for (const o of [2.4, (half + 2.4) / 2, half - 0.1]) {
      const { x, z } = frame.at(s, side * o);
      const h = collision.groundAt(x, z, 12.47).y;
      expect(Math.abs(h - 12.47)).toBeLessThan(0.2);
      expect(collision.resolve(x, z, 0.85, h).hit).toBe(false);
    }
  }
});

it('5. května – vnitřní hrana čela nemá svodidlo ani úchop, vnější zůstává', () => {
  const { p } = base.bridges.find(r => r.id === 1058830967)!;
  const dx = p[2] - p[0], dz = p[3] - p[1], length = Math.hypot(dx, dz);
  const ux = dx / length, uz = dz / length;
  const at = (s: number, o: number) => ({ x: p[0] + ux * s + uz * o, z: p[1] + uz * s - ux * o });
  const guard = (side: number) => {
    const { x, z } = at(0, side * 8.79);
    return collision.bridges.parapets.some(w => Math.hypot(w.ax - x, w.az - z) < 0.1);
  };
  expect(guard(1)).toBe(false);
  expect(guard(-1)).toBe(true);
  for (const dir of [-1, 1]) for (const o of [0, 8.79, 13.2]) {
    let y = 64.3;
    for (let k = -60; k <= 60; k++) {
      const { x, z } = at(3 + dir * k / 10, o);
      const h = collision.groundAt(x, z, y + 0.3).y;
      if (k > -60) expect(Math.abs(h - y)).toBeLessThan(0.15);
      expect(collision.resolve(x, z, 0.95, h, 1.5).hit).toBe(false);
      y = h;
    }
  }
});

it('K Barrandovu – oba pásy jsou nad pěšinou v úrovni mostovky IPR', () => {
  for (const [x, z, y] of [[-1832.28, 5759.92, 69.112], [-1829.74, 5748.19, 68.775]]) {
    expect(collision.bridges.deckAt(x, z)).toBeCloseTo(y, 1);
    const floor = collision.terrain.heightAt(x, z);
    expect(y - floor - 1.7).toBeGreaterThan(2.2);
    expect(collision.groundAt(x, z, floor).bridge).toBe(false);
  }
});

for (const ids of [[1276552595, 59450699, 753289524, 926289766], [59450704, 753289522, 962420209], [753289524, 753289525]]) {
  it('K Barrandovu – průjezd po celé ose v obou směrech od ' + ids[0], () => {
    const { roads } = decodeTile(read('world/t_-4_11.bin'));
    const line = new Polyline(ids.flatMap((id, i) => Array.from(roads.find(r => r.id === id)!.p).slice(i ? 2 : 0)));
    for (const dir of [-1, 1]) for (const side of ids.length > 2 ? [-3, 0, 3] : [0]) {
      let y = Infinity, worst = 0, hits = 0;
      for (let k = 0; k < line.length * 10; k++) {
        const [cx, cz, angle] = line.sample(dir === 1 ? k / 10 : line.length - k / 10);
        const x = cx + Math.cos(angle) * side, z = cz - Math.sin(angle) * side;
        const h = collision.groundAt(x, z, y + 0.3).y;
        if (k) worst = Math.max(worst, Math.abs(h - y));
        if (collision.resolve(x, z, 0.9, h, 1.5).hit) hits++;
        y = h;
      }
      expect(hits).toBe(0);
      expect(worst).toBeLessThan(ids.length === 2 ? 0.03 : 0.21);
    }
  });
}

it('K Barrandovu – chodník 926293978 začíná na desce, pěšina 1499123225 dole', () => {
  expect(collision.streetAt(-1836.8, 5743.4).y).toBeCloseTo(69.076, 1);
  expect(collision.streetAt(-1829.74, 5748.19).bridge).toBe(false);
});

it('K Barrandovu – pěšina 135167614 navazuje bez schodu na lávku 576226776', () => {
  const path = new Polyline([-1851.3, 5737.1, -1856, 5737.7]);
  for (const dir of [-1, 1]) {
    let y = Infinity;
    for (let i = 0; i <= 40; i++) {
      const [x, z] = path.sample(dir === 1 ? i / 10 : 4 - i / 10);
      const next = collision.groundAt(x, z, y + 0.3).y;
      if (i) expect(Math.abs(next - y)).toBeLessThan(0.03);
      y = next;
    }
  }
});

it('5. května – násep nezvedne pěšinu 116767548 na úroveň dálnice', () => {
  expect(collision.terrain.heightAt(3202.4, 5080)).toBeCloseTo(58.88, 1);
  expect(collision.streetAt(3204.23, 5076.44).y).toBeCloseTo(58.3, 1);
});

it('5. května – osm pruhů a obě místa bývalých vnitřních zábradlí jsou volná', () => {
  for (const [id, offsets] of [
    [913591234, [-3.5, 0, 3.5]], [913591235, [-5.25, -1.75, 1.75, 5.25]], [4844921, [0]],
  ] as const) {
    const { p } = base.bridges.find(r => r.id === id)!;
    const axis = new Polyline(Array.from(p));
    for (const offset of offsets) for (let k = 0; k <= 150; k++) {
      const [x, z, angle] = axis.sample(id === 913591235 ? k / 10 : axis.length - k / 10);
      const px = x + Math.cos(angle) * offset, pz = z - Math.sin(angle) * offset;
      const y = collision.groundAt(px, pz, 65).y;
      expect(collision.resolve(px, pz, 0.95, y, 1.5).hit, String(id)).toBe(false);
    }
  }
  for (const [x, z] of [[3183.4, 5109.05], [3195.48, 5101.77]]) {
    expect(collision.resolve(x, z, 0.95, 64.7, 1.5).hit).toBe(false);
    expect(collision.bridges.parapets.some(w => Math.hypot((w.ax + w.bx) / 2 - x, (w.az + w.bz) / 2 - z) < 0.1)).toBe(false);
  }
  for (const [x, z] of [[3180.37, 5110.42], [3208.34, 5089.13]]) {
    expect(collision.bridges.parapets.some(w => Math.min(Math.hypot(w.ax - x, w.az - z), Math.hypot(w.bx - x, w.bz - z)) < 0.1)).toBe(true);
  }
});
