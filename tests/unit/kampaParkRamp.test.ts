import { readFileSync } from 'node:fs';
import { Mesh, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { deckFrame } from '../../src/world/bridgeEdges';
import { Bridges, RAMP_SLOPE } from '../../src/world/Bridges';
import { sampleHeight } from '../../src/world/heightfield';
import { kampaParkRamp } from '../../src/world/kampaParkRamp';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const water = new RiverMask(base.water, readRiver(), base.bbox);
const terrain = {
  heightAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  bankAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  isWater: (x: number, z: number) => water.isWater(x, z),
  waterLevelAt: (x: number, z: number) => water.levelAt(x, z),
  waterLevelAsl: dmr.waterLevelAsl,
};
const road = base.bridges.find(r => r.id === 28702063)!;
const [ax, az, bx, bz] = road.p;
const { length, ux, uz } = deckFrame(ax, az, bx, bz);
const at = (s: number, n = 0): [number, number] => [ax + s * ux - n * uz, az + s * uz + n * ux];
const ramp = kampaParkRamp(road, terrain, RAMP_SLOPE)!;

describe('Pěší lávka Kampa – Nosticova zahrada', () => {
  it('odmítne i drobnou neshodu, cizí cestu a neověřené podmínky', () => {
    expect(ramp).not.toBeNull();
    for (const change of [{ id: 28702005 }, { name: 'Most' }, { t: 'steps' }, { t: 'path' }, { w: 2.6 },
      { layer: 0 }, { tram: 1 as const }, { bridge: undefined }, { tunnel: 1 as const },
      { p: new Float32Array([ax + 0.001, az, bx, bz]) }, { p: new Float32Array([bx, bz, ax, az]) },
      { p: new Float32Array([ax, az, ...at(4), bx, bz]) }]) {
      expect(kampaParkRamp({ ...road, ...change }, terrain, RAMP_SLOPE)).toBeNull();
    }
    expect(kampaParkRamp(road, terrain, 0.099)).toBeNull();
    for (const change of [{ isWater: () => true }, { isWater: () => false }, { waterLevelAt: () => 0.01 },
      { heightAt: () => NaN }, { heightAt: () => 2.8 },
      { heightAt: (x: number, z: number) => terrain.heightAt(x, z) + (z - az) * 0.2 }]) {
      expect(kampaParkRamp(road, { ...terrain, ...change }, RAMP_SLOPE)).toBeNull();
    }
  });

  it('při poruše jediného krajního řezu nebo volného boku odmítne celou náhradu', () => {
    const changed = (s: number, n: number, wet: boolean) => {
      const [x0, z0] = at(s, n);
      return { ...terrain, isWater: (x: number, z: number) =>
        Math.hypot(x - x0, z - z0) < 0.02 ? wet : terrain.isWater(x, z) };
    };
    for (const bad of [changed(-5.3, 1.55, true), changed(length + 2.2, -1.55, true),
      changed(length / 2 - 5.3, 1.5, false), changed(length / 2 + 3.9, 0, false)]) {
      expect(kampaParkRamp(road, bad, RAMP_SLOPE)).toBeNull();
    }
    const lower = { ...terrain, heightAt: (x: number, z: number) => terrain.heightAt(x, z) - 0.001 };
    expect(kampaParkRamp(road, lower, RAMP_SLOPE)).toBeNull();
  });

  it('při nejednoznačnosti nechá postavit běžný most', () => {
    const build = (bridges: typeof base.bridges) =>
      new Bridges({ ...base, bridges, bridgeRails: [] }, terrain as Terrain);
    // U zdvojeného úseku už konce nejsou volné. I kontrola proto musí mít dvě cesty.
    const plain = build([{ ...road, id: -1 }, { ...road, id: -2 }]), duplicate = build([road, road]);
    expect(build([road]).deckAt(...at(-4))).not.toBeNull();
    for (const s of [-4, 0, length / 2, length, length + 2]) {
      expect(duplicate.deckAt(...at(s))).toBe(plain.deckAt(...at(s)));
    }
    expect(duplicate.walls).toHaveLength(0);
  });

  it('má souvislou desku i podhled #717 přes celou šířku vodního pásu', () => {
    const level = terrain.waterLevelAt(...at(length / 2));
    expect(level).toBeCloseTo(1.15, 4); // Čertovka nad jezem u Velkopřevorského mlýna
    const y = (s: number) => ramp.floorAt(...at(s))!;
    const start = -5.8, end = length + 2.6;
    expect(y(start)).toBeCloseTo(3.03127, 5);
    expect(y(end)).toBeCloseTo(3.24147, 5);
    const a = start + (4.2 - y(start)) * 10, b = end - (4.2 - y(end)) * 10;
    for (const s of [start, 0, a - 0.001, a, a + 0.001, b - 0.001, b, b + 0.001, length, end]) {
      expect(y(s)).toBeCloseTo(Math.min(y(start) + (s - start) / 10, 4.2, y(end) + (end - s) / 10), 8);
    }
    for (let i = -53; i <= 39; i++) for (const n of [-1.549, -1.5, 0, 1.5, 1.549]) {
      const q = at(length / 2 + i / 10, n);
      const h = ramp.floorAt(...q)! - 0.60 - terrain.waterLevelAt(...q);
      expect(h).toBeGreaterThanOrEqual(3.4076 - 1.15 - 1e-6);
      if (Math.abs(i) <= 15) expect(h).toBeCloseTo(3.6 - 1.15, 4);
      if (i === 39) expect(h).toBeCloseTo(3.4378 - 1.15, 4);
    }
  });

  it('sdílí trojúhelníky až k otevřeným bokům, neprodlužuje je o toleranci ani půlkruh', () => {
    const mesh = new Mesh(ramp.deck), ray = new Raycaster();
    for (const s of [-5.799, -5.25, -4.7, -4, 0, 5.887, length, length + 1.5, length + 2, length + 2.599]) {
      for (let i = -180; i <= 180; i++) {
        const [x, z] = at(s, i / 100);
        const deck = ramp.floorAt(x, z);
        ray.set(new Vector3(x, 6, z), new Vector3(0, -1, 0));
        const top = ray.intersectObject(mesh)[0]?.point.y;
        // Na přesné hraně rozhoduje zaokrouhlení Float32; 0,1 mm vedle už musí souhlasit.
        if ((deck === null) !== (top === undefined)) {
          expect(ramp.floorAt(...at(s, i / 100 - Math.sign(i) * 0.0001))).not.toBeNull();
          expect(ramp.floorAt(...at(s, i / 100 + Math.sign(i) * 0.0001))).toBeNull();
        }
        if (deck === null || top === undefined) {
          expect(Math.abs(i)).toBeGreaterThanOrEqual(155);
          continue;
        }
        expect(deck).toBeCloseTo(top, 4);
        ray.set(new Vector3(x, 0, z), new Vector3(0, 1, 0));
        expect(top - ray.intersectObject(mesh)[0].point.y).toBeCloseTo(0.6, 4);
      }
    }
    for (const s of [-5.801, length + 2.601]) expect(ramp.floorAt(...at(s))).toBeNull();
  });

  it('napojí celou šířku obou pěšin, i přes jejich mírný odklon', () => {
    const { roads } = decodeTile(data('world/t_-2_0.bin'));
    for (const [id, sign] of [[28702057, -1], [1234073371, 1]]) {
      const p = roads.find(r => r.id === id)!.p;
      const [x, z, u, v] = sign < 0 ? p.slice(-4) : p.slice(0, 4);
      const dir = deckFrame(x, z, u, v);
      for (let j = -16; j <= 16; j++) {
        const n = 1.55 * j / 16;
        let prev = NaN;
        for (let i = 0; i <= 600; i++) {
          const s = sign * i / 100;
          const q: [number, number] = [(sign < 0 ? ax : bx) + s * dir.ux - n * dir.uz,
            (sign < 0 ? az : bz) + s * dir.uz + n * dir.ux];
          const h = ramp.floorAt(...q);
          if (h === null) {
            expect(i).toBeGreaterThan(sign < 0 ? 570 : 255);
            expect(terrain.isWater(...q)).toBe(false);
            expect(Math.abs(prev - terrain.heightAt(...q))).toBeLessThan(0.08);
            break;
          }
          prev = h;
          if (i === 600) throw Error('Chybí konec desky');
        }
      }
    }
  });
});
