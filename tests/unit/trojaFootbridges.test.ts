import { readFileSync } from 'node:fs';
import { BatchedMesh, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { Bridges } from '../../src/world/Bridges';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask, TROJA_CHANNEL_AXIS } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import { TROJA_FOOTBRIDGES, sinkTrojaDam, trojaDamAt } from '../../src/world/trojaFootbridges';
import { sinkWeirHumps, weirWalls } from '../../src/world/weirWalls';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const water = new RiverMask(base.water, readRiver(), base.bbox);
const terrain = {
  bbox: base.bbox, water,
  heightAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  bankAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  isWater: (x: number, z: number) => water.isWater(x, z),
  waterLevelAt: (x: number, z: number) => water.levelAt(x, z),
  waterLevelAsl: dmr.waterLevelAsl,
} as Terrain;
const ids = new Set<number>(TROJA_FOOTBRIDGES.flat());
const roads = base.bridges.filter((r) => ids.has(r.id));
const bridges = new Bridges({ ...base, bridges: roads, bridgeRails: [] }, terrain);
const ray = (x: number, y: number, z: number, up = false) =>
  new Raycaster(new Vector3(x, y, z), new Vector3(0, up ? 1 : -1, 0), 0, 30).intersectObject(bridges.group, true)[0]?.point.y;

const across = (x: number) => Array.from({ length: 280 }, (_, i) => -2804 + i * 0.1).filter((z) => trojaDamAt(x, z) !== undefined);

describe('lávky přes slalomový kanál v Troji', () => {
  it('jsou v datech všech šest cest', () => expect(roads).toHaveLength(6));

  for (const way of TROJA_FOOTBRIDGES) {
    const [a, deck, b] = way.map((id) => roads.find((r) => r.id === id)!);
    const n = deck.p.length, mx = (deck.p[0] + deck.p[n - 2]) / 2, mz = (deck.p[1] + deck.p[n - 1]) / 2, level = terrain.waterLevelAt(mx, mz);

    it(`${way[1]} je nízko nad kanálem a stojí na obou koncích`, () => {
      const y = bridges.deckAt(mx, mz)!;
      expect(y - level).toBeCloseTo(2.95, 2);
      expect(ray(mx, y + 0.5, mz)).toBeCloseTo(y, 2);
      expect(ray(mx, level, mz, true)! - level).toBeGreaterThan(2.4); // vodák s pádlem
      for (const [s, o] of [[a, 0], [b, n - 2]] as const) {
        const [x, z] = [s.p[0], s.p[1]], foot = bridges.deckAt(x, z)!;
        const onDam = trojaDamAt(x, z, 0.5);
        if (onDam === undefined) expect(foot - level).toBeCloseTo(0.45, 1);
        else expect(foot).toBeCloseTo(onDam, 2);
        // schody plynule navazují na plošinu
        let last = foot;
        for (let t = 0; t <= 1; t += 0.05) {
          const h = bridges.deckAt(x + (deck.p[o] - x) * t, z + (deck.p[o + 1] - z) * t)!;
          expect(Math.abs(h - last)).toBeLessThan(0.3);
          last = h;
        }
        // patka sahá až na dno
        expect(ray(x, foot + 0.02, z)).toBeCloseTo(foot, 1);
      }
    });

    it(`${way[1]} nemá nájezd přes břeh ani desku nad řekou`, () => {
      const dx = deck.p[n - 2] - deck.p[0], dz = deck.p[n - 1] - deck.p[1], l = Math.hypot(dx, dz);
      for (const s of [-60, -40, -20, -12, l + 12, l + 20, l + 40, l + 80]) {
        const x = deck.p[0] + (dx / l) * s, z = deck.p[1] + (dz / l) * s;
        expect(bridges.deckAt(x, z)).toBeNull();
        expect(ray(x, 20, z)).toBeUndefined();
      }
    });

    it(`${way[1]} nechá v kanálu místo pro kajak`, () => {
      let checked = 0;
      for (let i = 0; i + 1 < TROJA_CHANNEL_AXIS.length; i++) for (let t = 0; t < 1; t += 0.02) {
        const [[ax, az], [bx, bz]] = [TROJA_CHANNEL_AXIS[i], TROJA_CHANNEL_AXIS[i + 1]];
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (Math.hypot(x - mx, z - mz) > 10) continue;
        checked++;
        for (const w of bridges.navigationWalls) {
          const wx = w.bx - w.ax, wz = w.bz - w.az, q = Math.max(0, Math.min(1, ((x - w.ax) * wx + (z - w.az) * wz) / (wx * wx + wz * wz)));
          expect(Math.hypot(x - w.ax - wx * q, z - w.az - wz * q)).toBeGreaterThan(2);
        }
      }
      expect(checked).toBeGreaterThan(0);
    });
  }

  it('od schodů vede po dělicí zdi souvislá cesta na ostrov', () => {
    const { p } = roads.find((r) => r.id === 313849649)!, start = bridges.deckAt(p[0], p[1])!;
    expect(start - terrain.waterLevelAt(480, -2786)).toBeGreaterThan(0.45);
    let last = start;
    // osa zdi: střed mezi hranami, které trojaDamAt ještě pustí
    for (let x = p[0]; x > 358.2; x -= 0.25) {
      const inside = across(x);
      expect(inside.length, `šířka v x ${x}`).toBeGreaterThan(20);
      const z = (inside[0] + inside.at(-1)!) / 2, y = bridges.deckAt(x, z)!, dam = trojaDamAt(x, z)!;
      expect(Math.abs(y - last)).toBeLessThan(0.1);
      expect(y).toBeCloseTo(dam, 1);
      expect(ray(x, y + 1.2, z)!).toBeCloseTo(y, 1);
      // zem korunou neprorůstá a zeď stojí na dně z obou stran
      for (const q of [inside[0], z, inside.at(-1)!]) expect(terrain.heightAt(x, q)).toBeLessThan(dam + 0.05);
      if (x < 366) expect(terrain.heightAt(x, z)).toBeGreaterThan(-12);
      last = y;
    }
    // na konci je zem ostrova nejvýš schod pod korunou
    const end = Math.max(...Array.from({ length: 10 }, (_, i) => terrain.heightAt(357, -2801 + i)));
    expect(Math.abs(end - last)).toBeLessThan(0.35);
  });

  it('dělicí zeď je z obou stran až pod dno', () => {
    for (const x of [470, 440, 400, 370]) {
      const inside = across(x);
      for (const [from, dir] of [[inside[0] - 3, 1], [inside.at(-1)! + 3, -1]] as const) {
        const top = trojaDamAt(x, inside[0])!;
        for (const y of [top - 0.2, Math.min(terrain.heightAt(x, inside[0]), terrain.heightAt(x, inside.at(-1)!)) - 0.1]) {
          const hit = new Raycaster(new Vector3(x, y, from), new Vector3(0, 0, dir), 0, 5).intersectObject(bridges.group, true)[0];
          expect(hit?.distance, `x ${x}, y ${y}`).toBeCloseTo(3, 0);
        }
      }
    }
  });

  it('plavec zdí neprojde a chodec u kraje koruny nenarazí', () => {
    const col = new Collision(terrain, bridges);
    for (const x of [463, 462, 461, 460, 459, 458, 455, 440, 420, 400, 378, 366, 360]) {
      const inside = across(x), edges = [inside[0], inside.at(-1)!];
      for (const [z, dir] of [[edges[0], 1], [edges[1], -1]] as const) {
        // Na říční straně nad jezem je koruna 60 cm nad vodou, tam se na ni dá vylézt.
        if (dir < 0 && x > 455) continue;
        const hits = Array.from({ length: 30 }, (_, i) => z - dir * 2 + dir * i * 0.1).filter((q) => col.resolve(x, q, 0.35, -9.45 - 0.9).hit);
        expect(hits.length, `plavec x ${x}, z ${z.toFixed(1)}`).toBeGreaterThan(3);
      }
    }
    for (let x = 481; x > 358.5; x -= 0.5) {
      const inside = across(x);
      for (const z of [inside[0] + 0.2, inside.at(-1)! - 0.2]) {
        expect(col.resolve(x, z, 0.35, trojaDamAt(x, z)!).hit, `chodec x ${x}, z ${z.toFixed(1)}`).toBe(false);
      }
    }
  });

  it('koruna je pochozí celá, i v lomech', () => {
    const col = new Collision(terrain, bridges);
    let points = 0;
    for (let x = 483.4; x > 358.1; x -= 0.2) for (let z = -2802; z < -2776; z += 0.2) {
      const top = trojaDamAt(x, z);
      if (top === undefined) continue;
      points++;
      expect(Math.abs(col.groundAt(x, z, top + 0.3).y - top), `x ${x.toFixed(1)}, z ${z.toFixed(1)}`).toBeLessThan(x > 470 ? 0.45 : 0.05); // u lávky leží na koruně patka a stupně schodů
    }
    expect(points).toBeGreaterThan(10_000);
  });

  it('vedle zdi z vody nevyčnívá zem z výškové mřížky', () => {
    const lowered = { ...dmr, heights: dmr.heights.slice() };
    sinkWeirHumps(lowered, water, weirWalls(base.water, water));
    const before = Float32Array.from(lowered.heights);
    expect(sinkTrojaDam(lowered, water)).toBeGreaterThan(0);
    for (let x = 384; x < 482; x += 2) for (const side of [-1, 1]) {
      const inside = across(x), z = (side < 0 ? inside[0] : inside.at(-1)!) + side;
      if (!water.isWater(x, z)) continue;
      expect(sampleHeight(lowered, x, z), `x ${x}, z ${z.toFixed(1)}`).toBeLessThan(water.levelAt(x, z));
    }
    // svah pod jezem jižně od zdi
    for (let x = 452; x <= 458; x++) for (let z = -2776; z <= -2758; z += 2) expect(sampleHeight(lowered, x, z), `x ${x}, z ${z}`).toBeLessThan(water.levelAt(x, z));
    // jinde se terén nemění
    let changed = 0;
    lowered.heights.forEach((h, i) => { if (h !== before[i]) changed++; });
    expect(changed).toBeLessThan(10);
  });

  it('zůstává v jedné dávce a v limitu trojúhelníků', () => {
    const meshes: BatchedMesh[] = [];
    bridges.group.traverse((o) => { if ((o as BatchedMesh).isBatchedMesh) meshes.push(o as BatchedMesh); });
    expect(meshes).toHaveLength(1);
    // obě lávky dohromady, plná i vzdálená podoba
    const { geometry } = meshes[0], unused = (meshes[0] as unknown as { unusedIndexCount: number }).unusedIndexCount;
    expect((geometry.index!.count - unused) / 3).toBeLessThan(3000);
  });
});
