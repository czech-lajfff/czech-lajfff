import { Raycaster, Vector3 } from 'three';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { DECK_JOINS, joinDeck } from '../../src/world/deckJoins';
import { carriageLift } from '../../src/roads/surfaceLevels';
import { onUnderPath } from '../../src/world/underPaths';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { nextTurn } from '../lib/nextTurn';

const read = (file: string) => readFileSync('public/data/' + file);
type Way = { id: number; p: ArrayLike<number>; w: number; t: string; bridge?: 1; tunnel?: 1 };
let bridges: Bridges, before: Bridges, terrain: Terrain, ways: Way[];
// Příprava po krocích: každý má vlastní mez, dohromady se na vytíženém stroji do jedné nevejdou.
let base: ReturnType<typeof decodeBase>, grid: ReturnType<typeof decodeTerrain>;
beforeAll(async () => {
  await nextTurn();
  base = decodeBase(read('world/base.bin')); grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base); levelStreetGround(grid);
});
beforeAll(async () => {
  await nextTurn();
  terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  ways = base.bridges as Way[];
});
beforeAll(async () => { await nextTurn(); bridges = new Bridges(base, terrain); });
beforeAll(async () => {
  await nextTurn();
  const joins = [...DECK_JOINS];
  DECK_JOINS.clear();
  try { before = new Bridges(base, terrain); } finally { for (const [id, join] of joins) DECK_JOINS.set(id, join); }
});

/** výšky desky po 0,5 m po ose úseku od konce u uzlu */
function fromNode(id: number): number[] {
  const way = ways.find((w) => w.id === id)!, [nx, nz] = DECK_JOINS.get(id)!;
  const pts = Array.from({ length: way.p.length / 2 }, (_, i) => [way.p[2 * i], way.p[2 * i + 1]]);
  if (Math.hypot(pts[0][0] - nx, pts[0][1] - nz) > 2) pts.reverse();
  const out: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], dx = pts[i][0] - ax, dz = pts[i][1] - az, len = Math.hypot(dx, dz);
    for (let t = 0; t < len; t += 0.5) out.push(bridges.deckAt(ax + dx * t / len, az + dz * t / len)!);
  }
  return out;
}

describe('sjezdy navazují na mostovku bez schodu', () => {
  for (const id of DECK_JOINS.keys()) it(`úsek ${id}`, () => {
    const heights = fromNode(id);
    for (let i = 1; i < Math.min(heights.length, 100); i++) expect(Math.abs(heights[i] - heights[i - 1])).toBeLessThan(0.5);
  });

  it('plošina drží výšku mostovky a klesat začne až za ní', () => {
    expect(DECK_JOINS.get(171671982)?.[3]).toBe(11.2);
    const p = [0, 0, 8, 0, 20, 0], cum = [0, 8, 20], heights = [4, 4, 4];
    joinDeck(p, cum, heights, [0, 0, 20, 8], () => 10);
    expect(heights).toEqual([10, 10, 4]);
    const without = [4, 4, 4];
    joinDeck(p, cum, without, [0, 0, 20], () => 10);
    expect(without[1]).toBeCloseTo(7.6, 5);
  });
});

/** silnice a cesty, které úsek kříží bez společného uzlu */
function crossings(way: Way): { id: number; x: number; z: number }[] {
  const tiles = new Set<string>();
  for (let i = 0; i < way.p.length; i += 2) for (const dx of [-60, 0, 60]) for (const dz of [-60, 0, 60])
    tiles.add(`${Math.floor((way.p[i] + dx) / 500)}_${Math.floor((way.p[i + 1] + dz) / 500)}`);
  const roads = [...tiles].flatMap((key) => decodeTile(read(`world/t_${key}.bin`)).roads as Way[]).filter((r) => !r.bridge && !r.tunnel);
  const nodes = (p: ArrayLike<number>) => Array.from({ length: p.length / 2 }, (_, i) => `${p[2 * i].toFixed(1)},${p[2 * i + 1].toFixed(1)}`);
  const own = new Set(nodes(way.p)), out: { id: number; x: number; z: number }[] = [];
  for (const road of roads) {
    if (nodes(road.p).some((n) => own.has(n))) continue;
    for (let j = 2; j < road.p.length; j += 2) for (let i = 2; i < way.p.length; i += 2) {
      const ax = way.p[i - 2], az = way.p[i - 1], rx = way.p[i] - ax, rz = way.p[i + 1] - az;
      const bx = road.p[j - 2], bz = road.p[j - 1], sx = road.p[j] - bx, sz = road.p[j + 1] - bz;
      const den = rx * sz - rz * sx;
      if (!den) continue;
      const t = ((bx - ax) * sz - (bz - az) * sx) / den, u = ((bx - ax) * rz - (bz - az) * rx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push({ id: road.id, x: ax + rx * t, z: az + rz * t });
    }
  }
  return out;
}

describe('Jiráskův most, smíchovské nájezdy', () => {
  it('vozovka naváže na most a nechá projet Nábřežní', () => {
    const bridge = [-857.3, 1354.9] as const, street = [-874.2, 1369.5] as const;
    expect(Math.abs(bridges.deckAt(bridge[0], bridge[1])! - 9.1)).toBeLessThan(0.15);
    expect(bridges.deckAt(street[0], street[1])!).toBeLessThan(8.05);
    const way = ways.find((w) => w.id === 1112129284)!;
    let prev: number | null = null;
    for (let i = 0; i < way.p.length; i += 2) {
      const deck = bridges.deckAt(way.p[i], way.p[i + 1])!;
      if (prev !== null) expect(Math.abs(deck - prev)).toBeLessThan(1.2);
      prev = deck;
    }
    expect(bridges.deckAt(-868.9, 1363.3)! - terrain.heightAt(-868.9, 1363.3)).toBeGreaterThan(2.2);
  });

  it('protisměr naváže na most a sjede k Dienzenhoferovým sadům', () => {
    const bridge = [-864.2, 1345.7] as const, street = [-881.8, 1343] as const;
    expect(Math.abs(bridges.deckAt(bridge[0], bridge[1])! - 9.1)).toBeLessThan(0.15);
    expect(bridges.deckAt(street[0], street[1])!).toBeLessThan(7.85);
    const collision = new Collision(terrain, bridges, [], []);
    expect(collision.groundAt(-882.7, 1342.8, 8).y).toBeLessThan(7.85);
    const way = ways.find((w) => w.id === 172909891)!;
    let prev: number | null = null;
    for (let i = 0; i < way.p.length; i += 2) {
      const deck = bridges.deckAt(way.p[i], way.p[i + 1])!;
      if (prev !== null) expect(Math.abs(deck - prev)).toBeLessThan(1.2);
      prev = deck;
    }
    const cross = crossings(way).find((c) => c.id === 23093595);
    expect(cross).toBeTruthy();
    expect(bridges.deckAt(cross!.x, cross!.z)! - terrain.heightAt(cross!.x, cross!.z)).toBeGreaterThan(2.2);
  });

  it('dolní konec obou ramp naváže na ulici do 5 cm v rozích i uprostřed', () => {
    for (const id of [1112129284, 172909891]) {
      const way = ways.find((w) => w.id === id)!;
      const [nx, nz] = DECK_JOINS.get(id)!;
      const n = way.p.length / 2;
      const streetAtStart = Math.hypot(way.p[0] - nx, way.p[1] - nz) > 2;
      const end = streetAtStart ? 0 : n - 1, inner = streetAtStart ? 1 : n - 2;
      const ex = way.p[2 * end], ez = way.p[2 * end + 1];
      const len = Math.hypot(ex - way.p[2 * inner], ez - way.p[2 * inner + 1]) || 1;
      const ux = (ex - way.p[2 * inner]) / len, uz = (ez - way.p[2 * inner + 1]) / len;
      const hw = way.w / 2, lift = carriageLift(way.t);
      for (const o of [-hw, 0, hw]) {
        const x = ex + uz * o, z = ez - ux * o;
        const deck = bridges.deckAt(x, z, undefined, id);
        const street = terrain.heightAt(x, z) + lift;
        expect(deck, `${id} o ${o}`).not.toBeNull();
        expect(Math.abs(deck! - street), `${id} o ${o}: deska ${deck!.toFixed(3)}, ulice ${street.toFixed(3)}`).toBeLessThan(0.05);
      }
    }
  });

  it('sousední díly ramp mají na společné hraně stejné rohy', () => {
    for (const id of [1112129284, 172909891]) {
      const way = ways.find((w) => w.id === id)!;
      const hw = way.w / 2 - 0.2;
      for (let i = 2; i < way.p.length - 2; i += 2) {
        const ax = way.p[i - 2], az = way.p[i - 1], bx = way.p[i], bz = way.p[i + 1];
        const cx = way.p[i + 2], cz = way.p[i + 3];
        const back = Math.hypot(bx - ax, bz - az) || 1, next = Math.hypot(cx - bx, cz - bz) || 1;
        const ux = (bx - ax) / back, uz = (bz - az) / back, vx = (cx - bx) / next, vz = (cz - bz) / next;
        const beforeC = bridges.deckAt(bx - ux * 0.01, bz - uz * 0.01, undefined, id);
        const afterC = bridges.deckAt(bx + vx * 0.01, bz + vz * 0.01, undefined, id);
        expect(Math.abs(beforeC! - afterC!), `${id} osa ${i}`).toBeLessThan(0.08);
        // V lomu se obdélníky dílů překrývají; rohy porovnávám jen na přímém spoji.
        if (ux * vx + uz * vz < 0.995) continue;
        for (const o of [-hw, hw]) {
          const before = bridges.deckAt(bx - ux * 0.01 + uz * o, bz - uz * 0.01 - ux * o, undefined, id);
          const after = bridges.deckAt(bx + vx * 0.01 + vz * o, bz + vz * 0.01 - vx * o, undefined, id);
          expect(before, `${id} ${i}`).not.toBeNull();
          expect(after, `${id} ${i}`).not.toBeNull();
          expect(Math.abs(before! - after!), `${id} hrana ${i} o ${o.toFixed(1)}: ${before!.toFixed(3)} / ${after!.toFixed(3)}`).toBeLessThan(0.05);
        }
      }
    }
  });

  it('pěší sjezd klesá bez zpětného stoupání', () => {
    const way = ways.find((w) => w.id === 171671982)!;
    let prev = bridges.deckAt(way.p[0], way.p[1])!;
    expect(prev).toBeGreaterThan(8.9);
    let s = 0;
    for (let i = 2; i < way.p.length; i += 2) {
      const ax = way.p[i - 2], az = way.p[i - 1], bx = way.p[i], bz = way.p[i + 1];
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 0.5));
      for (let k = 1; k <= n; k++) {
        s += len / n;
        const deck = bridges.deckAt(ax + (bx - ax) * k / n, az + (bz - az) * k / n)!;
        // poslední metry navazují na chodník o pár centimetrů výš
        if (s < 30) expect(deck - prev).toBeLessThan(0.08);
        prev = deck;
      }
    }
    expect(prev).toBeLessThan(7.6);
  });
});

describe('Jiráskův most, volné dráhy u smíchovského konce', () => {
  it('zábradlí ani zeď nepřehrazuje silnici ani pěší trasu', () => {
    const collision = new Collision(terrain, bridges, [], []);
    const tiles = new Set<string>();
    for (const way of ways) for (let i = 0; i < way.p.length; i += 2)
      if (Math.hypot(way.p[i] + 868, way.p[i + 1] - 1358) < 40)
        tiles.add(`${Math.floor(way.p[i] / 500)}_${Math.floor(way.p[i + 1] / 500)}`);
    const roads = [...ways, ...[...tiles].flatMap((key) => decodeTile(read(`world/t_${key}.bin`)).roads as Way[])];
    const kinds = new Set(['secondary', 'residential', 'footway', 'cycleway', 'path', 'steps']);
    let checked = 0;
    for (const way of roads) {
      if (!kinds.has(way.t)) continue;
      let near = false;
      for (let i = 0; i < way.p.length; i += 2) if (Math.hypot(way.p[i] + 868, way.p[i + 1] - 1358) < 40) near = true;
      if (!near) continue;
      const radius = way.t === 'secondary' || way.t === 'residential' ? 1 : 0.35;
      let prev: number | null = null;
      const check = (x: number, z: number) => {
        const g = collision.groundAt(x, z, prev ?? Infinity);
        expect(collision.resolve(x, z, radius, g.y, radius > 0.5 ? 2.4 : 1.8).hit, `${way.t} ${way.id} u ${x.toFixed(1)},${z.toFixed(1)}`).toBe(false);
        prev = g.y; checked++;
      };
      check(way.p[0], way.p[1]);
      for (let i = 2; i < way.p.length; i += 2) {
        const ax = way.p[i - 2], az = way.p[i - 1], bx = way.p[i], bz = way.p[i + 1];
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 0.5));
        for (let k = 1; k <= n; k++) check(ax + (bx - ax) * k / n, az + (bz - az) * k / n);
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('sjezdy nezahradí cesty pod sebou', () => {
  for (const id of DECK_JOINS.keys()) it(`úsek ${id}`, () => {
    for (const c of crossings(ways.find((w) => w.id === id)!)) {
      const was = before.deckAt(c.x, c.z)!, now = bridges.deckAt(c.x, c.z)!, ground = terrain.heightAt(c.x, c.z);
      // buď zůstane zhruba v úrovni (nejvýš obrubník), nebo se pod ní dá projet
      // vypsaná pěšina projde i pod nižší deskou (viz underPaths)
      expect(now - was < 0.3 || now - ground > 2.2 || (onUnderPath(c.x, c.z) && now - ground > 1.2), `cesta ${c.id} u ${c.x.toFixed(0)},${c.z.toFixed(0)}: terén ${ground.toFixed(2)}, deska ${was.toFixed(2)} → ${now.toFixed(2)}`).toBe(true);
    }
  });
});

it('vykreslený asfalt obou smíchovských ramp dosedá po celé šířce na ulici', () => {
  const ray = new Raycaster(), down = new Vector3(0, -1, 0);
  bridges.updateVisibility(new Vector3(-878, 10, 1355));
  for (const id of [1112129284, 172909891]) {
    const { p, w, t } = ways.find(way => way.id === id)!;
    const i = id === 1112129284 ? 0 : p.length - 2, j = i ? i - 2 : 2;
    const dx = p[j] - p[i], dz = p[j+1] - p[i+1], length = Math.hypot(dx, dz);
    for (let offset = -w/2 + 0.5; offset < w/2; offset += 0.5) {
      const x = p[i] + (dz * offset + dx * 0.01) / length;
      const z = p[i+1] + (dz * 0.01 - dx * offset) / length;
      const street = terrain.heightAt(x, z) + carriageLift(t);
      ray.set(new Vector3(x, street + 1, z), down);
      const hit = ray.intersectObject(bridges.group, true)[0];
      expect(hit, String(id)).toBeDefined();
      expect(Math.abs(hit.point.y - street), id + ' / ' + offset).toBeLessThan(0.03);
    }
  }
});

it('na vnější straně zlomu mezi ulicí a rampou nezůstane odkrytý terén', () => {
  bridges.updateVisibility(new Vector3(-878, 10, 1355));
  const roads = decodeTile(read('world/t_-2_2.bin')).roads;
  for (const [id, street] of [[1112129284, 27122524], [172909891, 555781232]]) {
    const side = (way: number, start: boolean, distance: number) => {
      const { p } = roads.find(r => r.id === way)!;
      const i = start ? 0 : p.length - 4;
      const dx = p[i+2] - p[i], dz = p[i+3] - p[i+1], len = Math.hypot(dx, dz);
      const k = start ? i : i + 2;
      const offset = id === 1112129284 ? distance : -distance;
      return [p[k] + offset * dz / len, p[k+1] - offset * dx / len];
    };
    for (const distance of [0.3, 0.9, 1.5, 3, 4.5]) {
      const a = side(id, id === 1112129284, distance), b = side(street, id !== 1112129284, distance);
      const x = (a[0]+b[0])/2, z = (a[1]+b[1])/2;
      const ray = new Raycaster(new Vector3(x, terrain.heightAt(x,z) + 0.3, z), new Vector3(0,-1,0), 0, 0.3);
      expect(ray.intersectObject(bridges.group, true).length, String(id)).toBeGreaterThan(0);
    }
  }
});
