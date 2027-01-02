// Křesomyslova: tři železniční koleje nad tramvají (highDecks.ts). Desky stojí ve výšce podle DMP, tramvaj se svým
// vedením i chodci pod nimi projdou a koleje na násep navazují bez schodu.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { trainTrack } from '../../src/transit/railPaths';
import { onSlopeTrack } from '../../src/transit/trackOnSlope';
import { Transit } from '../../src/transit/Transit';
import { contactHeight } from '../../src/transit/tramWireHeight';
import { Collision } from '../../src/world/Collision';
import { highDeck } from '../../src/world/highDecks';
import { builtSolidParapets } from '../lib/solid-parapets';

const DECKS = [158905787, 115925360, 25922387];
const SLAB = .45;
const bytes = (file: string) => new Uint8Array(readFileSync(new URL('../../public/data/world/' + file, import.meta.url))).buffer;
const { rails, roads } = decodeTile(bytes('t_1_4.bin'));

/** body po půl metru podél cesty */
const along = (p: ArrayLike<number>) => {
  const out: [number, number][] = [];
  for (let i = 2; i < p.length; i += 2) {
    const length = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    for (let s = 0; s < length; s += .5) out.push([p[i - 2] + (p[i] - p[i - 2]) * s / length, p[i - 1] + (p[i + 1] - p[i - 1]) * s / length]);
  }
  return out;
};

describe('Křesomyslova', () => {
  let world: Awaited<ReturnType<typeof builtSolidParapets>>;
  beforeAll(async () => { world = await builtSolidParapets(); }, 120_000);

  it('tramvaj má pod všemi deskami aspoň 4,8 m a drát zůstane pod nimi', () => {
    let clearance = Infinity;
    const checked = new Map<number, number>();
    for (const rail of rails.filter((r) => r.id === 1379110227 || r.id === 1379110228)) for (const [x, z] of along(rail.p)) {
      for (const id of DECKS) {
        const deck = world.bridges.deckAt(x, z, undefined, id);
        if (deck === null) continue;
        checked.set(id, (checked.get(id) ?? 0) + 1);
        const street = world.terrain.heightAt(x, z);
        clearance = Math.min(clearance, deck - SLAB - street);
        expect(street + contactHeight(x, z)).toBeLessThan(deck - SLAB - .1);
      }
    }
    for (const id of DECKS) expect(checked.get(id) ?? 0, `deska ${id}`).toBeGreaterThan(5);
    expect(clearance).toBeGreaterThan(4.8);
    expect(clearance).toBeLessThan(6);
  });

  it('opěry nezavírají ulice ani pěšiny pod mosty', () => {
    const collision = new Collision(world.terrain, world.bridges, [], [], []);
    const ways = roads.filter((r) => [133626198, 917414934, 80169464, 152460888, 152460937, 911530403].includes(r.id));
    expect(ways.length).toBeGreaterThan(3);
    for (const way of ways) for (const [x, z] of along(way.p)) {
      if (Math.hypot(x - 902, z - 2455) > 60) continue;
      const y = world.terrain.heightAt(x, z);
      expect(collision.resolve(x, z, .3, y + .1, 1.6).hit, `${way.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(false);
    }
  });

  it('koleje na násep navazují plynule', () => {
    for (const line of [
      [1016, 2346, 981, 2378, 914.7, 2439.6, 885.1, 2466.3, 872, 2476, 846, 2494, 814, 2511, 771, 2526],
      [1011, 2368, 990, 2386, 925.9, 2445.2, 898, 2470, 880, 2485, 858, 2500, 819, 2520, 773, 2535],
      [1018, 2352, 985, 2382, 919.3, 2441.9, 888.6, 2469.6, 866, 2488, 841, 2503, 803, 2520, 757, 2533],
    ]) {
      const points = along(line).map(([x, z]) => world.bridges.deckAt(x, z) ?? world.terrain.heightAt(x, z));
      for (let i = 20; i < points.length; i++) expect(Math.abs(points[i] - points[i - 20]) / 10).toBeLessThan(.046);
      for (let i = 1; i < points.length; i++) expect(Math.abs(points[i] - points[i - 1])).toBeLessThan(.2);
    }
  });

  it('na obou nájezdech a na náspu za nimi terén neprorůstá tratí a vlaky stojí na kolejích', () => {
    const { bridges, terrain } = world;
    const base = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))) as any;
    const pieces = DECKS.flatMap((id) => highDeck(id, base.bridgeRails.find((r: any) => r.id === id)!.p, 2, terrain)!.approaches.flat());
    // a násep za východními konci desek, kde byla hvězda terénu (950, 2410)
    const onApproach = (x: number, z: number) => x > 935 && x < 975 && z > 2390 && z < 2430 || pieces.some((p) => {
      const dx = p.bx - p.ax, dz = p.bz - p.az, t = Math.max(0, Math.min(1, ((x - p.ax) * dx + (z - p.az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - p.ax - dx * t, z - p.az - dz * t) < 4;
    });
    // skutečné pásy z `Transit.railGeometry` nad skutečnou podlahou
    const collision = new Collision(terrain, bridges, [], [], []);
    const railBuckets = new Map<string, { pos: number[]; col: number[] }>();
    const transit = Object.assign(Object.create(Transit.prototype), { ctx: { collision, terrain }, railBuckets, railSeen: [new Map(), new Map(), new Map()] });
    const tracks: Polyline[] = JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes.filter((r: any) => r.mode === 'rail')
      .flatMap((route: any) => route.variants.map((v: any) => new Polyline(trainTrack(route, v).p)));
    for (const track of tracks) transit.railGeometry(track, .75, 6, undefined, true);
    const ballast = new THREE.Color('#77706a');
    const cells = new Map<string, number[][]>();
    for (const { pos, col } of railBuckets.values()) for (let i = 0; i < pos.length; i += 9) {
      if (Math.abs(col[i] - ballast.r) > 1e-3 || pos[i] < 700 || pos[i] > 1060 || pos[i + 2] < 2340 || pos[i + 2] > 2560) continue;
      const t = pos.slice(i, i + 9), xs = [t[0], t[3], t[6]], zs = [t[2], t[5], t[8]];
      for (let x = Math.floor(Math.min(...xs) / 8); x <= Math.floor(Math.max(...xs) / 8); x++)
        for (let z = Math.floor(Math.min(...zs) / 8); z <= Math.floor(Math.max(...zs) / 8); z++) cells.set(`${x},${z}`, [...cells.get(`${x},${z}`) ?? [], t]);
    }
    const stripAt = (x: number, z: number) => {
      let best = -Infinity;
      for (const t of cells.get(`${Math.floor(x / 8)},${Math.floor(z / 8)}`) ?? []) {
        const den = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8]);
        const u = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / den, v = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / den;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) best = Math.max(best, u * t[1] + v * t[4] + (1 - u - v) * t[7]);
      }
      return best;
    };
    let covered = -Infinity, checked = 0;
    for (const triangles of cells.values()) for (const t of triangles) for (let i = 0; i <= 6; i++) for (let j = 0; i + j <= 6; j++) {
      const u = i / 6, v = j / 6, w = 1 - u - v, x = u * t[0] + v * t[3] + w * t[6], z = u * t[2] + v * t[5] + w * t[8];
      if (!onApproach(x, z)) continue;
      checked++;
      covered = Math.max(covered, terrain.drawnHeightAt(x, z) - stripAt(x, z));
    }
    // výška vozu (jako v `Transit.place`) proti pásu pod jeho středem; pás leží 3 cm nad osou
    let wheels = 0;
    for (const track of tracks) for (let s = 0; s <= track.length; s += .5) {
      const [x, z, h] = track.sample(s);
      if (!onSlopeTrack(x, z)) continue;
      const floor = collision.groundAt(x, z, Math.max(terrain.heightAt(x, z), bridges.deckAt(x, z) ?? -Infinity) + 2).y;
      const strip = stripAt(x, z);
      if (strip > -Infinity) wheels = Math.max(wheels, Math.abs(transit.trainHeight(x, z, h, floor) + .03 - strip));
    }
    expect(checked).toBeGreaterThan(1000);
    expect(covered).toBeLessThan(.015);
    expect(wheels).toBeLessThan(.05);
  }, 90_000);

  it('zábradlí vede po obou vnějších hranách v kuse až k náspu, bez pahýlů', () => {
    const guards = (world.bridges.deckGuards ?? []).filter((g) => g.top !== undefined && Math.abs(g.top - g.base - 1.05) < 1e-6
      && g.ax > 730 && g.ax < 1030 && g.az > 2370 && g.az < 2545);
    const runs: (typeof guards)[] = [];
    for (const g of guards) {
      const run = runs.find((r) => Math.hypot(r.at(-1)!.bx - g.ax, r.at(-1)!.bz - g.az) < .35);
      if (run) run.push(g); else runs.push([g]);
    }
    const lengths = runs.map((r) => r.reduce((sum, g) => sum + Math.hypot(g.bx - g.ax, g.bz - g.az), 0));
    expect(runs.length).toBe(2);
    for (const length of lengths) expect(length).toBeGreaterThan(140);
    // nikde utopené: zem pod zábradlím nedosahuje výšky desky
    for (const g of guards) expect(world.terrain.drawnHeightAt(g.bx, g.bz), `${g.bx.toFixed(1)}, ${g.bz.toFixed(1)}`).toBeLessThan(g.endBase!);
  });
});
