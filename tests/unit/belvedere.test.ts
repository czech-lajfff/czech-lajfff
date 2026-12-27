import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { landmarkFloors } from '../../src/world/landmarkFloors';
import { AXIS, belvedere, ENTRY, singingFountain, upperNiche } from '../../src/world/belvedere';
import { TowerKit } from '../../src/world/towerModels';
import { TOWERS } from '../../src/world/landmarkRules';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';

// Stavba modelu je nedělitelná a na pomalém runneru trvá kolem čtyř sekund, proto patří k načtení souboru.
const m = new Mason(6);
MODELS.belvedere.build(m, new Map());

describe('Královská zahrada', () => {
  it('ochoz má 36 samostatných patek; mezi nimi a jádrem nechává průchod', () => {
    const k = new TowerKit();
    belvedere(k);
    const core = k.walls.find(w => w.top > 10)!, columns = k.walls.filter(w => w.top === 4.4);
    expect(columns).toHaveLength(36);
    expect(new Set(columns.map(w => w.p.join(','))).size).toBe(36);
    for (const { p } of columns) {
      expect(Math.abs(p[0]) > core.p[2] + 2 || Math.abs(p[1]) > core.p[5] + 2).toBe(true);
    }
  });

  it('stojí na 3D datech IPR (objekt 65396): hřeben 81,1 m, terasa 68,6 m, hrana hlavní zdi 74,7 m', () => {
    const palace = TOWERS.find(s => s.key === 'belvedere')!;
    for (const lod of [0, 1, 2]) {
      const k = new TowerKit();
      k.lod = lod;
      belvedere(k);
      const tops = k.group.children.map(o => new THREE.Box3().setFromObject(o));
      const roof = tops.filter(b => b.max.x - b.min.x > 40 && b.max.y > 20)[0];
      expect(palace.datum! + roof.max.y, `LOD ${lod}`).toBeCloseTo(81.1, 1);
    }
    expect(Math.abs(palace.datum! + 14.8 - 74.7)).toBeLessThan(0.3);
    expect(Math.abs(palace.datum! + 8.16 - 68.6)).toBeLessThan(0.4);
  });

  it('na ochoz se vejde ze zahrady prostředním polem, balustráda jinde drží nad podezdívkou', () => {
    const palace = TOWERS.find(s => s.key === 'belvedere')!, k = new TowerKit();
    belvedere(k);
    const c = Math.cos(palace.a), s = Math.sin(palace.a);
    const at = (u: number, v: number) => ({ x: palace.c[0] + u * c - v * s, z: palace.c[1] + u * s + v * c });
    const terrain = decodeTerrain(readFileSync(new URL('../../public/data/terrain.bin', import.meta.url)));
    const heightAt = (x: number, z: number) => sampleHeight(terrain as never, x, z);
    const col = new Collision({ bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt, water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
    for (const { p, top } of k.walls) for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, a = at(p[i], p[i + 1]), b = at(p[j], p[j + 1]);
      col.addSeg({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base: 50, top: palace.datum! + top, id: -1 });
    }
    col.sportSurfaces.push(landmarkFloors(k.floors, palace, palace.datum!));
    const walk = (u: number, from: number, to: number) => {
      let p = at(u, from), y = col.groundAt(p.x, p.z).y, rise = 0;
      for (let i = 1; i <= 80; i++) {
        const a = at(u, from + ((to - from) * (i - 1)) / 80), b = at(u, from + ((to - from) * i) / 80);
        const q = col.resolve(p.x + b.x - a.x, p.z + b.z - a.z, 0.35, y);
        p = { x: q.x, z: q.z };
        const next = col.groundAt(p.x, p.z).y;
        rise = Math.max(rise, next - y);
        y = next;
      }
      const dx = p.x - palace.c[0], dz = p.z - palace.c[1];
      return { v: -dx * s + dz * c, y, rise };
    };
    // vstup: schod ze zahrady nejvýš půl metru, zastaví až stěna paláce
    const inside = walk(0, 15, 7.2);
    expect(inside.v).toBeLessThan(7.6);
    expect(inside.y).toBe(palace.datum);
    expect(inside.rise).toBeLessThan(0.5);
    // jinde balustráda a na svahu podezdívka
    expect(walk(10, 15, 7).v).toBeGreaterThan(10.5);
    expect(walk(0, -8, -14).v).toBeGreaterThan(-10.5);
    expect(walk(0, -16, -8).v).toBeLessThan(-10.5);
  });

  it('patro na krátkých stranách má niku, okno a niku', () => {
    expect([0, 1, 2].map(upperNiche)).toEqual([true, false, true]);
  });

  it('podrobný model Ultra nechává volný stejný vstup, dlažbu ve výšce kolize a stejný obrys střechy', () => {
    const packed = m.pack(), k = new TowerKit();
    belvedere(k);
    let entry = 0, deck = 0, roof = 0;
    for (const g of [packed.base!, packed.fine!, packed.far!]) for (let i = 0; i < g.position.length; i += 3) {
      const [x, y, z] = [g.position[i], g.position[i + 1], g.position[i + 2]];
      // nic nestojí v prostředním poli zahradní strany mezi sokly sloupů
      if (y > 0.05 && y < 2 && Math.abs(x) < ENTRY - 0.6 && z > 6.2 && z < 11.4) entry++;
      if (Math.abs(y) < 1e-4 && Math.abs(z) > 6 && Math.abs(z) < AXIS.z - 0.6) deck++;
      if (y > 15) roof = Math.max(roof, Math.abs(x));
    }
    expect(entry).toBe(0);
    expect(deck).toBeGreaterThan(500);
    expect(roof).toBeCloseTo(24.3, 0);
  });

  it('fontána stojí na zahradní straně letohrádku; nádrž má kolizi a nepotřebuje vzdálený model', () => {
    const palace = TOWERS.find(s => s.key === 'belvedere')!;
    const fountain = TOWERS.find(s => s.key === 'singingFountain')!;
    const dx = fountain.c[0] - palace.c[0], dz = fountain.c[1] - palace.c[1];
    expect(-dx * Math.sin(palace.a) + dz * Math.cos(palace.a)).toBeGreaterThan(palace.d / 2);
    expect(fountain.noProxy).toBe(true);
    const k = new TowerKit();
    singingFountain(k);
    expect(k.walls[0].p[0] * 2).toBeCloseTo(fountain.w);
  });
});
