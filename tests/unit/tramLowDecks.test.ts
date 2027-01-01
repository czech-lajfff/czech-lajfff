import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { Terrain } from '../../src/world/Terrain';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { lowDecks } from '../../src/transit/lowDecks';

const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain), collision = new Collision(terrain, bridges, [], [], []);
const rails = base.bridgeRails.filter((r) => r.t === 'tram').map((r) => new Polyline(Array.from(r.p)));
const deckAt = (x: number, z: number) => bridges.deckAt(x, z);
const onBridge = (x: number, z: number) => bridges.trojaTramAt(x, z) !== null || (bridges.cech?.deckAt(x, z) ?? null) !== null || rails.some((l) => l.project(x, z).d < 8);
const transit = JSON.parse(read('transit.json').toString()) as { routes: { short: string; mode: string; variants: { shape: number[] | number[][]; stops: { name: string; s: number }[] }[] }[] };
const tracks = transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => {
  const track = new Polyline((Array.isArray(v.shape[0]) ? v.shape.flat() : v.shape) as number[]);
  return { line: r.short, stops: v.stops, track, under: lowDecks(track, deckAt, (x, z) => terrain.heightAt(x, z), onBridge) };
}));

/** výška vozu jedoucího po trati od `from` do `to`: podlaha poblíž minulé výšky, jako ji bere Transit */
function ride(t: (typeof tracks)[number], from: number, to: number): { jump: number; s: number } {
  let y: number | undefined, jump = 0, at = from;
  for (let s = Math.max(0, from); s <= Math.min(t.track.length, to); s += 1) {
    const [x, z] = t.track.sample(s), under = t.under.some(([a, b]) => s >= a && s <= b);
    const next: number = collision.groundAt(x, z, y === undefined ? undefined : y + 3, undefined, undefined, undefined, under || undefined).y;
    if (y !== undefined && Math.abs(next - y) > jump) { jump = Math.abs(next - y); at = s; }
    y = next;
  }
  return { jump, s: at };
}

it('linka 25 u Vltavské podjíždí mosty Bubenské bez skoku', () => {
  const t = tracks.find((t) => t.line === '25' && t.under.some(([a, b]) => a < 8124 && b > 8124))!;
  expect(t).toBeDefined();
  expect(ride(t, 8090, 8160).jump).toBeLessThan(0.3);
}, 60_000);

it('u žádné zastávky vůz nevyskočí na nízkou desku nad kolejí', () => {
  const jumps = new Map<string, number>();
  let checked = 0;
  for (const t of tracks) for (const [a, b] of t.under) for (const stop of t.stops) {
    if (stop.s < a - 120 || stop.s > b + 120) continue;
    checked++;
    const { jump, s } = ride(t, a - 5, b + 5), [x, z] = t.track.sample(s);
    if (jump > 0.3) jumps.set(`${x.toFixed(0)},${z.toFixed(0)} ${stop.name}`, +jump.toFixed(2));
  }
  expect(checked).toBeGreaterThan(20);
  expect([...jumps]).toEqual([]);
}, 120_000);

it('konce článku na opačných stranách hrany podjezdu zůstávají dole, i na koleji stranou od trasy', () => {
  const t = tracks.find((t) => t.line === '25' && t.under.some(([a, b]) => a < 8124 && b > 8124))!;
  const under = (s: number) => t.under.some(([a, b]) => s >= a && s <= b);
  const high: string[] = [];
  for (const side of [-4, 0, 4]) for (let mid = 8085; mid <= 8165; mid += 0.5) for (const s of [mid - 7, mid + 7]) {
    const [x, z, h] = t.track.sample(s), px = x + Math.cos(h) * side, pz = z - Math.sin(h) * side;
    const y = collision.groundAt(px, pz, terrain.heightAt(px, pz) + 3, undefined, undefined, undefined, under(s) || undefined).y;
    if (y - terrain.heightAt(px, pz) > 0.5) high.push(`${side} ${s.toFixed(1)} ${(y - terrain.heightAt(px, pz)).toFixed(2)}`);
  }
  expect(high).toEqual([]);
}, 60_000);

it('na mostech s tramvajovou kolejí vůz na desce zůstává', () => {
  for (const t of tracks) for (const [a, b] of t.under) {
    expect(b - a).toBeLessThan(58);
    for (let s = a + 6; s <= b - 6; s += 2) expect(onBridge(...(t.track.sample(s).slice(0, 2) as [number, number]))).toBe(false);
  }
}, 120_000);
