// Výřez terénu pro zářez lanovky u Újezdu: obrys v shaderu, kolizích, pásech silnic i u stromů musí sedět s tratí.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { sampleHeight } from '../../src/world/heightfield';
import { FunicularCut } from '../../src/transit/funicularCut';
import { inUjezdCut, treeInUjezdCut, UJEZD_CUT, UJEZD_CUT_GLSL } from '../../src/world/ujezdCut';
import { CANAL_CUT, CANAL_GLSL, CANAL_GRASS_CUT } from '../../src/world/canal';
import { treesAshore } from '../../src/world/planting';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { Collision } from '../../src/world/Collision';
import type { Terrain } from '../../src/world/Terrain';
import type { Bridges } from '../../src/world/Bridges';
import { preparedTest } from '../lib/preparedTest';

const dem = decodeTerrain(readFileSync('public/data/terrain.bin')), ground = (x: number, z: number) => sampleHeight(dem, x, z);
const up = JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes.find((r: { mode: string }) => r.mode === 'funicular').variants
  .find((v: { stops: { name: string }[] }) => v.stops[0].name === 'Újezd');
const cut = new FunicularCut(new Polyline(up.shape), 1.75, ground);
const tile = () => decodeTile(readFileSync('public/data/world/t_-3_1.bin'));

describe('výřez terénu u Újezdu', () => {
  it('obrys odpovídá řezům z trati lanovky na centimetr', () => {
    const S = cut.sections, a = S[0], b = S.at(-1)!, st = S.find((q) => q.half > a.half)!, C = UJEZD_CUT;
    expect(Math.hypot(a.x - C.ax, a.z - C.az)).toBeLessThan(0.01);
    expect(Math.hypot(b.x - C.bx, b.z - C.bz)).toBeLessThan(0.01);
    expect(C.half).toBe(a.half); expect(C.station.half).toBe(b.half);
    expect(Math.hypot(st.x - a.x, st.z - a.z)).toBeCloseTo(C.station.from, 2);
    // mezi řezy je osa rovná
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    for (const q of S) expect(Math.abs((q.x - a.x) * (b.z - a.z) - (q.z - a.z) * (b.x - a.x)) / l).toBeLessThan(0.01);
  });

  it('kde se terén nekreslí, tam má dno z trati, a jinde ne', () => {
    let inside = 0;
    for (let x = -1350; x < -1258; x += 0.37) for (let z = 533; z < 546; z += 0.23) {
      if (inUjezdCut(x, z, 0.02) !== inUjezdCut(x, z, -0.02)) continue; // na hraně rozhoduje zaokrouhlení
      expect(cut.height(x, z) !== undefined).toBe(inUjezdCut(x, z));
      if (inUjezdCut(x, z)) inside++;
    }
    expect(inside).toBeGreaterThan(5000);
  });

  it('shader terénu řeže přesně po obrysu a tráva o kus dál, aby nerostla skrz korunu zdi', () => {
    expect(CANAL_GLSL).toContain(UJEZD_CUT_GLSL);
    const [, whole, scale] = /inUjezdCut\(p, \(([\d.]+) - cut\) \* ([\d.]+)\)/.exec(CANAL_GLSL)!;
    expect(Number(whole)).toBe(Number(CANAL_CUT));
    expect((Number(CANAL_CUT) - Number(CANAL_GRASS_CUT)) * Number(scale)).toBeCloseTo(0.35, 2);
  });

  it('kolize uvnitř vrátí dno místo terénu, vedle terén', () => {
    const terrain = { bbox: { minX: -6000, minZ: -5000, maxX: 6000, maxZ: 5000 }, heightAt: ground, water: { pool: () => 0, levelAt: () => 0 }, isWater: () => false } as unknown as Terrain;
    const c = new Collision(terrain, { deckAt: () => null, walls: [] } as unknown as Bridges, [], []);
    c.trenchFloor = (x, z) => cut.height(x, z);
    const [x, z] = cut.sample(20);
    expect(c.groundAt(x, z).y).toBeCloseTo(cut.floor(20), 3);
    expect(ground(x, z) - c.groundAt(x, z).y).toBeGreaterThan(3);
    expect(c.groundAt(x, z + 4).y).toBeCloseTo(ground(x, z + 4), 6);
  });

  it('kamera má v zářezu volno i pod lávkou, mostovkou ani stěnou terénu neprojde', () => {
    const terrain = { bbox: { minX: -6000, minZ: -5000, maxX: 6000, maxZ: 5000 }, heightAt: ground, water: { pool: () => 0, levelAt: () => 0 }, isWater: () => false } as unknown as Terrain;
    let deck: number | null = null;
    const c = new Collision(terrain, { deckAt: () => deck, walls: [] } as unknown as Bridges, [], []);
    const eye = (s: number, up = 1.6) => { const [x, z] = cut.sample(s); return { x, y: cut.floor(s) + up, z }; };
    const back = (s: number) => c.cameraClearFraction(eye(s), eye(s - 3));
    expect(back(20)).toBe(0); // bez dna v kolizích by zářez byl plný
    c.trenchFloor = (x, z) => cut.height(x, z);
    for (const s of [5, 20, 40, 60]) expect(back(s)).toBe(1);
    const side = eye(20);
    expect(c.cameraClearFraction(side, { ...side, z: side.z + 6 })).toBeLessThan(0.7);
    deck = cut.floor(20) + 3.5;
    expect(back(20)).toBe(1);
    expect(c.cameraClearFraction(eye(20), eye(20, 5))).toBeLessThan(0.7); // svisle vzhůru narazí na mostovku
    expect(c.cameraClearFraction(eye(20, 5.2), eye(17, 5.2))).toBe(1); // nad lávkou je volno
  });

  preparedTest('chodník ulice U Lanové dráhy do stanice nezasahuje, vedle ní zůstal', 2, function* () {
    const index = new RoadIndex(readRoads('public/data/roads.bin'));
    yield;
    const geo = index.build(tile(), dem);
    yield;
    let near = 0;
    for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
      const v = [0, 1, 2].map((k) => g.index[i + k] * 3), x = v.reduce((s, k) => s + g.position[k], 0) / 3, z = v.reduce((s, k) => s + g.position[k + 2], 0) / 3;
      expect(inUjezdCut(x, z, -0.05)).toBe(false);
      if (inUjezdCut(x, z, 3)) near++;
    }
    expect(near).toBeGreaterThan(5);
  });

  it('stromy těsně u zdi poodstoupí, žádný se neztratí', () => {
    const t = tile(), n = t.trees.length, close = () => { let c = 0; for (let i = 0; i < t.trees.length; i += 2) if (treeInUjezdCut(t.trees[i], t.trees[i + 1])) c++; return c; };
    expect(close()).toBe(2);
    treesAshore(t, 500, treeInUjezdCut);
    expect(close()).toBe(0);
    expect(t.trees.length).toBe(n);
  });
});
