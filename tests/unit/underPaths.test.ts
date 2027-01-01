// Pěšina pod smíchovským koncem Jiráskova mostu: chodec projde po zemi a na desku ho nevynese.
import { walk as walkPath, walker } from '../lib/bridgeWalk';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { Player } from '../../src/player/Player';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { onUnderPath } from '../../src/world/underPaths';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { nextTurn } from '../lib/nextTurn';

const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin'));
let grid: ReturnType<typeof decodeTerrain>, terrain: Terrain, collision: Collision, bridges: Bridges;
// Příprava po krocích: každý má vlastní mez, dohromady se na vytíženém stroji do jedné nevejdou.
beforeAll(async () => {
  await nextTurn();
  grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base); levelStreetGround(grid);
});
beforeAll(async () => {
  await nextTurn();
  terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
});
beforeAll(async () => { await nextTurn(); bridges = new Bridges(base, terrain); });
beforeAll(async () => { await nextTurn(); collision = new Collision(terrain, bridges, [], []); });

/** chůze s klávesou vpřed od `from` k `to`; vrací největší výšku nad terénem a zbývající vzdálenost */
function walk(from: readonly [number, number], to: readonly [number, number]): { above: number; left: number } {
  const player = new Player({ axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false,
    pressed: () => false, takeEdges: () => [] } as never, collision);
  player.spawn(from[0], from[1], 0, terrain.heightAt(from[0], from[1]) + 0.1);
  let above = 0, left = Infinity;
  for (let k = 0; k < 4000 && left > 1; k++) {
    player.update(1 / 60, Math.atan2(to[0] - from[0], to[1] - from[1]));
    above = Math.max(above, player.pos.y - terrain.heightAt(player.pos.x, player.pos.z));
    left = Math.hypot(player.pos.x - to[0], player.pos.z - to[1]);
  }
  return { above, left };
}

const cases = [
  ['pěšina pod Jiráskovým mostem (983836364)', [-885.5, 1321], [-865.6, 1384.5]],
  ['pěšina pod sjezdem z Barrandovského mostu (1256320418)', [-1080, 5266], [-1054.3, 5218.9]],
] as const;

for (const [name, a, b] of cases) describe(name, () => {
  for (const [side, from, to] of [['tam', a, b], ['zpět', b, a]] as const) {
    it(`projde po zemi ${side}`, () => {
      const { above, left } = walk(from, to);
      expect(left).toBeLessThanOrEqual(1);
      expect(above).toBeLessThan(0.5);
    });
  }
});

it('projde po spodní cyklostezce 812628280 pod oběma větvemi nájezdu', () => {
  const tile = decodeTile(read('world/t_-2_11.bin'));
  const road = tile.roads.find(r => r.id === 812628280)!;
  const line = new Polyline(Array.from(road.p));
  const path = { id: road.id, line, bridge: false, lo: 0, hi: 109 };
  for (const dir of [1, -1]) {
    const player = walker(collision), falls: number[] = [];
    const result = walkPath(player, path, dir, fall => falls.push(fall.drop));
    expect(falls).toEqual([]);
    expect(result.events).toEqual([]);
    const [x, z] = line.sample(dir === 1 ? path.hi : path.lo);
    expect(Math.hypot(player.pos.x - x, player.pos.z - z)).toBeLessThan(0.25);
  }
});

describe('sjezd 4087937 z Barrandovského mostu', () => {
  // od vzdáleného konce k uzlu na mostě a zpět, bez skoku nahoru i dolů
  const node = [-1062.2, 5272.3] as const, far = [-1061.4, 5222.6] as const;
  for (const [side, from, to] of [['nahoru k mostu', far, node], ['od mostu', node, far]] as const) {
    it(`projde ${side}`, () => {
      let y = collision.groundAt(from[0], from[1], 1e9).y;
      for (let s = 0.25; s <= 49; s += 0.25) {
        const t = s / Math.hypot(to[0] - from[0], to[1] - from[1]);
        const next = collision.groundAt(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, y).y;
        expect(Math.abs(next - y), `v ${s} m`).toBeLessThan(0.45);
        y = next;
      }
      expect(y).toBeGreaterThan(8.5);
    });
  }
});

describe('kdo na pěšinu přijde po desce, nepropadne', () => {
  const crossings = base.bridges.flatMap(({ id, p }) => {
    const pts = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]] as const);
    const crosses = pts.slice(1).some(([x, z], i) => Array.from({ length: 41 }, (_, k) => k / 40)
      .some((t) => onUnderPath(pts[i][0] + (x - pts[i][0]) * t, pts[i][1] + (z - pts[i][1]) * t)));
    return crosses ? [{ id, dir: 'tam', line: pts }, { id, dir: 'zpět', line: [...pts].reverse() }] : [];
  });

  // Jen směry, kde se začíná na desce mimo pěšinu.
  const startHeight = ([x, z]: readonly [number, number]) => onUnderPath(x, z) ? null : bridges.deckAt(x, z);

  it('ověřuje více než čtyři průchody s nástupem na desce', () => {
    expect(crossings.filter(({ line }) => startHeight(line[0]) !== null).length).toBeGreaterThan(4);
  });

  it.for(crossings)('projde po desce úseku $id ($dir)', ({ id, line }, { skip }) => {
    const from = line[0], start = startHeight(from);
    if (start === null) return skip();
    const player = new Player({ axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false,
      pressed: () => false, takeEdges: () => [] } as never, collision);
    player.spawn(from[0], from[1], 0, start);
    let next = 1;
    for (let k = 0; k < 6000 && next < line.length; k++) {
      const [tx, tz] = line[next];
      if (Math.hypot(player.pos.x - tx, player.pos.z - tz) < 0.6) { next++; continue; }
      player.update(1 / 60, Math.atan2(tx - player.pos.x, tz - player.pos.z));
      // Pravidlo se na něj nikdy nevztáhne, chodí tedy stejně jako bez pěšin.
      if ((player as unknown as { underDeck?: boolean }).underDeck === true) {
        throw new Error(`Chodec pod deskou na úseku ${id} u ${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)}`);
      }
    }
  });
});

describe('přesun mimo chůzi (prkno, kolo)', () => {
  it('kdo na pěšině nasedl na zemi a sesedl na desce, nepropadne', () => {
    const player = new Player({ axis: () => 0, isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, collision);
    player.spawn(-885.5, 1321, 0, terrain.heightAt(-885.5, 1321) + 0.1);
    player.update(1 / 60, 0);
    const on = [-871, 1366] as const;
    const deck = bridges.deckAt(on[0], on[1])!;
    expect(onUnderPath(on[0], on[1])).toBe(true);
    player.pos.set(on[0], deck, on[1]);
    for (let k = 0; k < 30; k++) player.update(1 / 60, 0);
    expect(player.pos.y).toBeCloseTo(deck, 1);
  });
});

it('ochrana spodní pěšiny u Mrázovky nezasahuje do příčného chodníku 1425089757', () => {
  expect(onUnderPath(-1621.13, 1751.25)).toBe(false);
  expect(onUnderPath(-1623.2, 1765.7)).toBe(true);
});

describe('dolní chodníky u Bubenské', () => {
  const roads = decodeTile(read('world/t_2_-3.bin')).roads;
  for (const [id, sampleFromStart, limit, inset = 0] of [
    [28160878, true], [633360699, false], [637630676, false, undefined, 2.5], [633360700, true, 7],
  ] as const) {
    it(`zachová dolní trasu ${id} v obou směrech`, () => {
      const road = roads.find((r) => r.id === id)!;
      const line = new Polyline(Array.from(road.p));
      const hi = limit ?? line.length;
      const [x, z] = line.sample(sampleFromStart ? 0 : hi - inset);
      const deck = bridges.deckAt(x, z);
      const street = collision.streetAt(x, z);
      expect(street.bridge).toBe(false);
      // Na konci 637630676 už chodník vychází zpod vozovky. Pokračování
      // 633360700 za hranou desky nemá žádnou mostovku nad sebou.
      if (id === 633360700) expect(deck).toBeNull();
      else {
        expect(deck).not.toBeNull();
        expect(deck! - street.y).toBeGreaterThan(1.2);
        expect(collision.groundAt(x, z, deck!).y).toBeCloseTo(deck!, 5);
      }
      for (const dir of [1, -1]) {
        const falls: number[] = [];
        const result = walkPath(walker(collision), { id, line, bridge: false, lo: 0, hi }, dir, (fall) => falls.push(fall.drop));
        expect(falls).toEqual([]);
        expect(result.events).toEqual([]);
      }
    });
  }
  it('souběžná pěšina 28552964 dosáhne napojení mimo jízdní pás', () => {
    const road = roads.find(r => r.id === 28552964)!;
    const line = new Polyline(Array.from(road.p));
    const path = { id: road.id, line, bridge: false, lo: 0, hi: line.length };
    for (const dir of [-1, 1]) {
      const player = walker(collision);
      const falls: number[] = [];
      const result = walkPath(player, path, dir, fall => falls.push(fall.drop));
      const [x, z] = line.sample(dir > 0 ? line.length : 0);
      expect(Math.hypot(player.pos.x - x, player.pos.z - z)).toBeLessThan(0.35);
      expect(result.events).toEqual([]);
      expect(falls).toEqual([]);
    }
  });
});

it('projde přes východní nástup lávky na Slovanský ostrov v obou směrech', () => {
  const road = base.bridges.find((r) => r.id === 1393111532)!;
  const line = new Polyline(Array.from(road.p));
  const path = { id: road.id, line, bridge: true, lo: 0, hi: line.length };
  for (const dir of [1, -1]) {
    const falls: number[] = [];
    const player = walker(collision);
    const result = walkPath(player, path, dir, (fall) => falls.push(fall.drop));
    expect(falls).toEqual([]);
    expect(result.events).toEqual([]);
    const [x, z] = line.sample(dir === 1 ? line.length : 0);
    expect(Math.hypot(player.pos.x - x, player.pos.z - z)).toBeLessThan(0.25);
  }
});

describe('západní výstupy na Žofíně', () => {
  const roads = decodeTile(read('world/t_-2_1.bin')).roads;
  for (const [bridgeId, pathId] of [[1393111532, 1393111534], [1393111533, 1393111535]]) {
    it(`navazuje z mostovky ${bridgeId} na cestu ${pathId} v obou směrech`, () => {
      const bridge = base.bridges.find(r => r.id === bridgeId)!;
      const road = roads.find(r => r.id === pathId)!;
      const line = new Polyline([...bridge.p.slice(-4, -2), ...road.p]);
      const fromBridge = line.project(road.p[0], road.p[1]).s - 3;
      for (const dir of [1, -1]) {
        const player = walker(collision);
        const from = dir === 1 ? fromBridge : line.length;
        const to = dir === 1 ? line.length : fromBridge;
        const [sx, sz, heading] = line.sample(from);
        const hint = dir === 1 ? bridges.roadDeckAt(sx, sz, bridgeId)! : collision.streetAt(sx, sz).y;
        player.spawn(sx, sz, heading + (dir < 0 ? Math.PI : 0), hint);
        const [x, z] = line.sample(to);
        let y = player.pos.y;
        for (let step = 0; step < 250 && Math.hypot(player.pos.x - x, player.pos.z - z) > 0.18; step++) {
          const s = line.project(player.pos.x, player.pos.z).s;
          const [tx, tz] = line.sample(s + dir * 0.5);
          player.update(0.05, Math.atan2(tx - player.pos.x, tz - player.pos.z));
          expect(player.swimming).toBe(false);
          expect(Math.abs(player.pos.y - y)).toBeLessThan(0.5);
          y = player.pos.y;
        }
        expect(Math.hypot(player.pos.x - x, player.pos.z - z)).toBeLessThan(0.25);
        if (dir < 0) expect(player.pos.y).toBeCloseTo(bridges.roadDeckAt(x, z, bridgeId)!, 1);
      }
    });
  }
});

it('projde přes východní spojku severního chodníku mostu Legií v obou směrech', () => {
  const road = base.bridges.find(r => r.id === 1234076188)!;
  const line = new Polyline(Array.from(road.p));
  const path = { id: road.id, line, bridge: true, lo: 0, hi: line.length };
  for (const dir of [1, -1]) {
    const falls: number[] = [];
    const player = walker(collision);
    const result = walkPath(player, path, dir, fall => falls.push(fall.drop));
    expect(result.events).toEqual([]);
    expect(falls).toEqual([]);
    const [x, z] = line.sample(dir === 1 ? line.length : 0);
    expect(Math.hypot(player.pos.x - x, player.pos.z - z)).toBeLessThan(0.25);
  }
});

it('balustráda u Národního divadla zastaví chodce na chodníku mostu Legií', () => {
  for (const [x, z] of [[-628, 673], [-620, 672], [-608, 672]]) {
    const player = walker(collision);
    const deck = bridges.roadDeckAt(x, z, 250682927)!;
    expect(deck).toBeGreaterThan(6);
    player.spawn(x, z, 0, deck);
    for (let frame = 0; frame < 120; frame++) player.update(1 / 60, Math.PI);
    expect(player.pos.z).toBeLessThan(z - 0.5);
    expect(player.pos.z).toBeGreaterThan(669);
    expect(player.pos.y).toBeCloseTo(bridges.roadDeckAt(player.pos.x, player.pos.z, 250682927)!, 1);
    expect(collision.blocksExit({ x, z, y: 1.15 }, { x, z: 668, y: 1.15 })).toBe(false);
  }
  expect(collision.blocksExit({ x: -603, z: 666, y: 5.51 }, { x: -605, z: 666, y: 5.51 })).toBe(true);
});

describe('pěšiny křížící více mostovek', () => {
  // Třetí položka: konec, který leží pod deskou, nejde jako začátek (postavu by na ni postavil už spawn).
  for (const [id, points, dirs = [1, -1]] of [
    [148597347, [-1620.5, 1751.4, -1623.2, 1765.7, -1629.5, 1809.9, -1649.3, 1805.5]],
    [171552908, [4125.4, 3489.5, 4167.7, 3470.5, 4176.1, 3456.2]],
    [1499123225, [-1838.8, 5777.3, -1834.6, 5770.8, -1830.3, 5750.6, -1825.2, 5728.7, -1818.4, 5717]],
    [106402089, [-2704.5, 265.9, -2704.5, 267.8, -2701.7, 284.5, -2705.1, 291.2]],
    [445727759, [1305.7, 62.5, 1328.4, 52.9, 1354.8, 43.3, 1408.6, 32.7]],
    [80169464, [943.7, 2457.1, 930.3, 2454.2, 908.7, 2438.4]],
    [168239371, [3602.2, 4731.4, 3563.5, 4697.5, 3524.8, 4663.5]],
    [1494436438, [-962.8, 5792.2, -958.6, 5788.6, -943.5, 5775.5, -930.6, 5760.2, -923.1, 5751]],
    [30983761, [2580.2, 5502.5, 2569.1, 5519.1, 2557.9, 5535.7, 2548.7, 5553.4]],
    [431095424, [914.3, 521.8, 905.3, 517.4]],
    [324755522, [1161, -310.1, 1163.9, -310.4, 1169.2, -310.9], [1]],
    [475504225, [1159.8, -337.6, 1165.1, -341.7, 1174, -345.1, 1184.6, -340, 1188.1, -335.2]],
    [398499616, [1194, -314.1, 1184, -313.4], [1]],
    [488241407, [1184, -310.8, 1194, -311.6], [-1]],
    [246111869, [1154.2, -410.9, 1171.1, -409, 1184.3, -404.2]],
    [115927386, [648.2, 2772.1, 648.1, 2779.1]],
    [1423398582, [1902.8, -2757.8, 1889.5, -2762]],
  ] as [number, number[], number[]?][]) {
    it.each(dirs)(`pěšina ${id} zůstane pod mosty ve směru %i`, (dir) => {
      const line = new Polyline(points);
      const player = new Player({ axis: (_: string, key: string) => Number(key === 'KeyW'),
        isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, collision);
      const [x, z] = line.sample(dir > 0 ? 0 : line.length);
      player.spawn(x, z, 0, terrain.heightAt(x, z));
      let left = line.length, above = 0;
      for (let k = 0; k < 1200 && left > 0.2; k++) {
        const p = player.pos;
        const { s } = line.project(p.x, p.z);
        left = dir > 0 ? line.length - s : s;
        const [tx, tz] = line.sample(s + dir * 0.5);
        player.update(0.05, Math.atan2(tx - p.x, tz - p.z));
        above = Math.max(above, p.y - terrain.heightAt(p.x, p.z));
      }
      expect(left).toBeLessThanOrEqual(0.2);
      expect(above).toBeLessThan(0.5);
    });
  }
});

describe('Valčíkova – dolní pěšina 53804188 od schodů podél horního chodníku', () => {
  const corner = [2556.7, -3386.8] as const;
  const stairs = [2573.8, -3396.9] as const;
  it('od schodů až za okraj lávky zůstane chodec na zemi', () => {
    const player = new Player({ axis: (_: string, key: string) => Number(key === 'KeyW'),
      isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, collision);
    player.spawn(...stairs, 0, collision.streetAt(...stairs).y);
    for (const [x, z] of [corner, [2546, -3376.6]]) {
      let left = Infinity;
      for (let k = 0; k < 300 && left > 0.2; k++) {
        const p = player.pos;
        player.update(0.05, Math.atan2(x - p.x, z - p.z));
        expect(Math.abs(p.y - terrain.heightAt(p.x, p.z))).toBeLessThan(0.5);
        left = Math.hypot(x - p.x, z - p.z);
      }
      expect(left).toBeLessThanOrEqual(0.2);
    }
  });
  it('horní chodník 458069646 zůstane průchozí', () => {
    let y = bridges.deckAt(2572.1, -3397.7)!;
    for (let i = 0; i <= 200; i++) {
      const g = collision.groundAt(2572.1 - 17.4 * i / 200, -3397.7 + 10.7 * i / 200, y);
      expect(g.bridge).toBe(true);
      expect(Math.abs(g.y - y)).toBeLessThan(0.1);
      y = g.y;
    }
  });
});

describe('kryté schody 303049011 nad chodníkem 303049010', () => {
  it('sonda na spodním nástupu začne na chodníku a vystoupá na lávku', () => {
    const tile = decodeTile(read('world/t_-1_5.bin'));
    const way = tile.roads.find((r: { id: number }) => r.id === 303049011)!;
    const line = new Polyline(Array.from<number>(way.p));
    const player = walker(collision);
    const result = walkPath(player, { id: way.id, line, bridge: !!way.bridge, lo: 0, hi: line.length }, 1);
    expect(result.events).toEqual([]);
    expect(player.pos.y).toBeCloseTo(bridges.deckAt(-100.4, 2788.1)!, 0);
  });

  it.each([
    { dir: 1, stairs: false }, { dir: -1, stairs: false },
    { dir: 1, stairs: true }, { dir: -1, stairs: true },
  ])('plynulý průchod, schody $stairs, směr $dir', ({ dir, stairs }) => {
    const line = new Polyline(stairs
      ? [-97, 2789.3, -97, 2793.5, -100.6, 2793.2, -100.4, 2788.1]
      : [-99.6, 2797.8, -100, 2789.5, -97, 2789.3]);
    const p = new Player({ axis: (_: string, key: string) => Number(key === 'KeyW'),
      isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, collision);
    const [x, z] = line.sample(dir > 0 ? 0 : line.length);
    p.spawn(x, z, 0, stairs && dir < 0 ? Infinity : collision.streetAt(x, z).y);
    let left = line.length;
    for (let k = 0; k < 200 && left > 0.2; k++) {
      const { s } = line.project(p.pos.x, p.pos.z);
      left = dir > 0 ? line.length - s : s;
      const [tx, tz] = line.sample(s + dir * 0.5);
      const y = p.pos.y;
      p.update(0.05, Math.atan2(tx - p.pos.x, tz - p.pos.z));
      expect(Math.abs(p.pos.y - y)).toBeLessThan(0.35);
      if (!stairs) expect(Math.abs(p.pos.y - terrain.heightAt(p.pos.x, p.pos.z))).toBeLessThan(0.5);
    }
    expect(left).toBeLessThanOrEqual(0.2);
    if (stairs && dir > 0) expect(p.pos.y).toBeCloseTo(bridges.deckAt(-100.4, 2788.1)!, 0);
  });
  it('obě ramena stoupají a pod horním je místo pro chodce', () => {
    const start = collision.streetAt(-97, 2789.3).y;
    const turn = bridges.deckAt(-97, 2793.5)!;
    const top = bridges.deckAt(-100.4, 2788.1)!;
    expect(turn).toBeGreaterThan(start);
    expect(top).toBeGreaterThan(turn);
    expect(bridges.deckAt(-100, 2790)! - terrain.heightAt(-100, 2790)).toBeGreaterThan(3.4);
  });
});

it('z lávky 303049012 nelze projít zábradlím na spodní nástup schodů', () => {
  const p = new Player({ axis: (_: string, key: string) => Number(key === 'KeyW'),
    isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, collision);
  p.spawn(-100.4, 2788.1);
  const y = bridges.deckAt(-100.4, 2788.1)!;
  for (let k = 0; k < 30; k++) p.update(0.05, Math.PI / 2);
  expect(p.pos.x).toBeGreaterThan(-97.5);
  for (let k = 0; k < 35; k++) p.update(0.05, 0);
  expect(p.pos.y).toBeCloseTo(y, 1);
  expect(p.pos.z).toBeLessThan(2789.4);
  // Zpět na podestu a do otvoru nad horním ramenem.
  for (let k = 0; k < 32; k++) p.update(0.05, Math.atan2(-100.4 - p.pos.x, 2788.1 - p.pos.z));
  expect(p.pos.x).toBeCloseTo(-100.4, 0);
  expect(p.pos.y).toBeCloseTo(y, 1);
  for (let k = 0; k < 23; k++) p.update(0.05, 0);
  expect(p.pos.z).toBeGreaterThan(2790);
  expect(p.pos.y).toBeLessThan(y - 0.25);
  expect(p.pos.y).toBeGreaterThan(y - 1.5);
});

it('na pokračování spirály ze Spořilova se nastupuje na rampu i pod horním ramenem', () => {
  const tile = decodeTile(read('world/t_7_10.bin'));
  const way = tile.roads.find((r: { id: number }) => r.id === 491566180)!;
  const route = new Polyline(Array.from(way.p));
  const [x, z] = route.sample(0);
  expect(collision.streetAt(x, z).y).toBeCloseTo(74.94, 1);
  expect(collision.streetAt(3741.1, 5328.6).y).toBeCloseTo(74.62, 1);
  expect(bridges.deckAt(3741.1, 5328.6)).toBeGreaterThan(78);
  const path = { id: 491566180, line: route, bridge: false, lo: 0, hi: route.length };
  for (const dir of [1, -1]) expect(walkPath(walker(collision), path, dir).events).toEqual([]);
});

it('vozovka 185761530 plynule navazuje na ostrovní cestu 7649967', () => {
  const tile = decodeTile(read('world/t_-2_1.bin'));
  const road = tile.roads.find(r => r.id === 7649967)!;
  const bridge = tile.roads.find(r => r.id === 185761530)!;
  const line = new Polyline([...road.p.slice(-8), ...bridge.p.slice(2)]);
  const start = line.length - Math.hypot(bridge.p[2] - bridge.p[0], bridge.p[3] - bridge.p[1]);
  // Nová opora je ještě před původním čelem a spolu s vozovkou stoupá k mostu.
  const [x0, z0] = line.sample(start - 2), [x1, z1] = line.sample(start - 0.6);
  const lower = bridges.roadwayAt(x0, z0)!;
  const upper = bridges.roadwayAt(x1, z1)!;
  expect(upper - lower).toBeGreaterThan(0.1);
  expect(upper - lower).toBeLessThan(0.25);
  for (const dir of [-1, 1]) {
    const from = dir > 0 ? 0 : start + 2, to = dir > 0 ? start + 2 : 0;
    const player = walker(collision), [x, z] = line.sample(from);
    player.spawn(x, z, 0, dir > 0 ? terrain.heightAt(x, z) : bridges.roadDeckAt(x, z, bridge.id)!);
    const [tx, tz] = line.sample(to);
    for (let k = 0; k < 150 && Math.hypot(player.pos.x - tx, player.pos.z - tz) > 0.15; k++) {
      const along = line.project(player.pos.x, player.pos.z).s;
      const [u, v] = line.sample(along + dir * 0.5), prev = player.pos.y;
      player.update(0.05, Math.atan2(u - player.pos.x, v - player.pos.z));
      expect(Math.abs(player.pos.y - prev)).toBeLessThan(0.18);
      expect(player.swimming).toBe(false);
    }
    expect(Math.hypot(player.pos.x - tx, player.pos.z - tz)).toBeLessThan(0.18);
  }
});
