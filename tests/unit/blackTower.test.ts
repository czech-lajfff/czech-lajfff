// Černá věž, předhradba a východní brána (#1411) nad vydanými daty: líc podle OSM, uzavřené střechy, průjezd brány a plášť Ultra.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { BLACK_TOWER, blackTower, EAST_GATE, EAST_PASSAGES, EAST_RING, eastGate, FORE_WALL, FOREWALL, forewall, TOWER, TOWER_RING } from '../../src/world/castle/blackTowerPlan';
import { CASTLE_FAR } from '../../src/world/castle/castleFacade';
import { castleHallAxes, castleHallLights, castleTriangles, toWorld, writeCastle } from '../../src/world/castle/castleMesh';
import { CASTLE_ULTRA, FRONT, type P2 } from '../../src/world/castle/castlePlan';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';

const read = (f: string): ArrayBuffer => Uint8Array.from(readFileSync(new URL(`../../public/data/${f}`, import.meta.url))).buffer;
const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin'))), base = decodeBase(read('world/base.bin'));
const at = (x: number, z: number): number => sampleHeight(terrain, x, z);
const buildings = [-4, -3].flatMap((tx) => [-2, -1].flatMap((tz) => decodeTile(read(`world/${tileFile(tx, tz)}`)).buildings));
const rec = (id: number) => buildings.find((b) => b.id === id)!, IDS = [BLACK_TOWER, FOREWALL, EAST_GATE];
const hull = (away = false): THREE.Mesh => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(IDS.flatMap((id) => castleTriangles(id, away, rec(id).p)!.flatMap((t) => [...t.p])), 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial());
};
const outline = (id: number, [u, v]: P2): number => {
  const [x, z] = toWorld(u, v), r = rec(id).p; let best = Infinity;
  for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], t = Math.max(0, Math.min(1, ((x - r[i]) * dx + (z - r[i + 1]) * dz) / (dx * dx + dz * dz))); best = Math.min(best, Math.hypot(x - r[i] - dx * t, z - r[i + 1] - dz * t)); }
  return best;
};

describe('Černá věž a východní brána', () => {
  it('drží líc obrysů OSM a výšky IPR', () => {
    for (const q of TOWER_RING) expect(outline(BLACK_TOWER, q), `${q}`).toBeLessThan(0.8);
    for (const q of FORE_WALL) expect(outline(FOREWALL, q), `${q}`).toBeLessThan(0.8);
    for (const i of [0, 1, 6]) expect(outline(EAST_GATE, EAST_RING[i]), `${EAST_RING[i]}`).toBeLessThan(0.8);
    const roof = blackTower().slopes.flatMap((s) => [...s.eave, ...s.ridge]).map((p) => p[2]);
    expect(Math.max(...roof)).toBe(TOWER.apex); expect(Math.min(...roof)).toBeGreaterThan(TOWER.eave - 0.2);
  });
  it('stojí málo trojúhelníků a v dálce nemá okna paláců', () => {
    const count = (away: boolean) => IDS.map((id) => castleTriangles(id, away, rec(id).p)!.length);
    const near = count(false), far = count(true);
    expect(near.reduce((a, b) => a + b)).toBeLessThanOrEqual(480); expect(far.reduce((a, b) => a + b)).toBeLessThanOrEqual(60);
    for (const part of [blackTower(), forewall(), eastGate()]) for (const w of part.far.walls) expect(w.front).toBe(FRONT.plain);
    let n = 0;
    writeCastle({ v: 0, setColor() {}, vert: (...v: number[]) => { if (v[9]) expect(v[9]).toBeLessThan(CASTLE_FAR + 1); return n++; }, tri() {}, supportTriangle() {}, roofSnow() {} } as never, IDS.flatMap((id) => [...castleTriangles(id, true, rec(id).p)!]), [0, 0]);
    expect(n).toBeGreaterThan(0);
  });
  it('střechy kryjí shora celý půdorys', () => {
    const down = new THREE.Vector3(0, -1, 0);
    for (const away of [false, true]) {
      const mesh = hull(away), missing: string[] = [];
      for (const [ring, low] of [[TOWER_RING, TOWER.eave - 0.2], [FORE_WALL, 68], [EAST_RING, 60.5]] as const) {
        const p = ring.map(([u, v]) => new THREE.Vector2(u, v)), us = ring.map((q) => q[0]), vs = ring.map((q) => q[1]);
        const inside = (u: number, v: number): boolean => { let odd = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].y > v) !== (p[j].y > v) && u < (p[j].x - p[i].x) * (v - p[i].y) / (p[j].y - p[i].y) + p[i].x) odd = !odd; return odd; };
        for (let u = Math.min(...us) + 0.1; u < Math.max(...us); u += 0.4) for (let v = Math.min(...vs) + 0.1; v < Math.max(...vs); v += 0.4) {
          if (!inside(u, v) || (ring === EAST_RING && u < 366)) continue; // konec ohradní zdi vězí ve věži
          const [x, z] = toWorld(u, v), [hit] = new THREE.Raycaster(new THREE.Vector3(x, 200, z), down).intersectObject(mesh);
          if (!hit || hit.point.y < low) missing.push(`${u.toFixed(1)}; ${v.toFixed(1)}`);
        }
      }
      expect(missing, away ? 'v dálce' : 'zblízka').toEqual([]);
    }
  });
  it('průjezd brány drží osu z OSM a dlažbu z DMR, postava jím projde a zeď vedle ji zastaví', () => {
    const [{ way, a, b, floor }] = EAST_PASSAGES, { p } = base.passages.find((w) => w.id === way)!;
    for (const [q, i, y] of [[a, 0, floor[0]], [b, p.length - 2, floor[1]]] as const) { const [x, z] = toWorld(...q); expect(Math.hypot(x - p[i], z - p[i + 1])).toBeLessThan(0.1); expect(Math.abs(at(x, z) - y)).toBeLessThan(0.05); }
    expect(castleHallLights(EAST_GATE).length).toBeGreaterThan(0);
    const collision = new Collision({ bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt: at, water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never, base.passages.map((w) => w.p), base.passages.map((w) => w.w));
    collision.addTile('brana', [...IDS, 3367881, 481427404].map(rec).map((r) => { const low = Math.min(...Array.from({ length: r.p.length / 2 }, (_, i) => at(r.p[i * 2], r.p[i * 2 + 1]))); return { rec: r, base: low, top: low + r.h }; }) as never);
    const walk = (s: number[], e: number[]): number => {
      const l = Math.hypot(e[0] - s[0], e[1] - s[1]), dx = (e[0] - s[0]) / l, dz = (e[1] - s[1]) / l; let [x, z] = s;
      for (let i = 0; i < l / 0.1 + 20; i++) { const q = collision.resolve(x + dx * 0.1, z + dz * 0.1, 0.35, at(x, z)); x = q.x; z = q.z; if ((x - s[0]) * dx + (z - s[1]) * dz >= l - 0.1) return 0; }
      return l - (x - s[0]) * dx - (z - s[1]) * dz;
    };
    const [{ line: [ax, az, bx, bz] }] = castleHallAxes(EAST_GATE), l = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / l, dz = (bz - az) / l, on = (t: number, k: number): number[] => [ax + dx * t - dz * k, az + dz * t + dx * k];
    for (const k of [-0.8, 0, 0.8]) { expect(walk(on(-1.5, k), on(l + 1.5, k)), `osa ${k}`).toBe(0); expect(walk(on(l + 1.5, k), on(-1.5, k)), `zpět ${k}`).toBe(0); }
    expect(walk(on(l / 2, 0), on(l / 2, 4))).toBeGreaterThan(1.5); expect(walk(on(l / 2, 0), on(l / 2, -4))).toBeGreaterThan(1.5);
  });
  it('reflektory svítí na věž, předhradba a brána zůstávají jen pod lampami', () => {
    const m = new Mason(0), [cu, cv] = CASTLE_ULTRA.hradCernaVez.c;
    MODELS.hradCernaVez.build(m, undefined as never);
    const pack = m.pack();
    let tower = 0, gate = 0, fore = 0;
    for (const g of [pack.base, pack.fine, pack.far]) if (g) {
      for (let i = 0; i < g.position.length / 3; i++) {
        const u = g.position[i * 3] + cu, y = g.position[i * 3 + 1], v = g.position[i * 3 + 2] + cv;
        const off = g.aKind[i * 4 + 3] === 255;
        if (y > 80) { tower++; if (off) throw new Error('Zhasnutá věž'); }
        if (u > 374) { gate++; if (!off) throw new Error('Nasvícená brána'); }
        if (v < -16) { fore++; if (!off) throw new Error('Nasvícená předhradba'); }
      }
    }
    expect(Math.min(tower, gate, fore)).toBeGreaterThan(0);
  });
  function towerScene() {
    const material = new THREE.MeshBasicMaterial(), m = new Mason(0), [cu, cv] = CASTLE_ULTRA.hradCernaVez.c; MODELS.hradCernaVez.build(m, undefined as never); const pack = m.pack();
    const shell = [pack.base!, pack.fine!].map((g) => { const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: g.position.length / 3 }, (_, i) => { const [x, z] = toWorld(g.position[i * 3] + cu, g.position[i * 3 + 2] + cv); return [x, g.position[i * 3 + 1], z]; }).flat(), 3)); o.setIndex(Array.from(g.index)); const q = new THREE.Mesh(o, material); q.name = 'plášť'; return q; });
    const list = [hull(), ...shell]; list[0].name = 'hmota';
    const first = (a: P2, b: P2, y: number, far: number) => { const [x0, z0] = toWorld(...a), [x, z] = toWorld(...b); return new THREE.Raycaster(new THREE.Vector3(x0, y, z0), new THREE.Vector3(x - x0, 0, z - z0).normalize(), 0, far).intersectObjects(list)[0]; };
    return { pack, first };
  }

  describe('plášť Ultra stojí před hmotou i s okny a průjezd v něm zůstává volný', () => {
    let built: ReturnType<typeof towerScene>;
    const scene = () => built ??= towerScene();
    const [{ line }] = castleHallAxes(EAST_GATE), C = Math.cos(-0.36), S = Math.sin(-0.36), back = (x: number, z: number): P2 => [(x + 1500) * C + (z + 355) * S, -(x + 1500) * S + (z + 355) * C], f = back(line[0], line[1]), g = back(line[2], line[3]);
    const rays: { from: P2; q: P2; y: number }[] = [];
    for (const [p, y0, y1] of [[[...TOWER_RING, TOWER_RING[0]], 75.5, 83.4], [FORE_WALL.slice(0, 3), 58, 67.6], [EAST_RING.slice(0, 3), 54.5, 60.2]] as [P2[], number, number][]) for (let i = 0; i + 1 < p.length; i++) {
      const [a, b] = [p[i], p[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n: P2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      for (let s = 0.5; s < l - 0.4; s += 0.7) for (let y = y0; y < y1; y += 0.6) {
        const q: P2 = [a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l];
        if ([f, g].some((h) => Math.hypot(h[0] - q[0], h[1] - q[1]) < 2) && y < 58.4) continue;
        rays.push({ from: [q[0] + n[0] * 1.5, q[1] + n[1] * 1.5], q, y });
      }
    }

    it('dodrží rozpočet trojúhelníků a počet paprsků', () => {
      const { pack } = scene();
      expect(pack.base!.index.length / 3).toBeLessThan(3000);
      expect(pack.triangles).toBeLessThan(16000);
      expect(rays.length).toBeGreaterThan(900);
    });
    const size = 300;
    it.each(Array.from({ length: Math.ceil(rays.length / size) }, (_, i) => i))('paprsky narazí nejprve na plášť, díl %i', part => {
      const { first } = scene();
      for (const { from, q, y } of rays.slice(part * size, (part + 1) * size)) {
        expect(first(from, q, y, 4)?.object.name, `${q.map((v) => v.toFixed(1))} výška ${y.toFixed(1)}`).toBe('plášť');
      }
    });
    it('průjezd zůstává volný', () => {
      const { first } = scene();
      const l = Math.hypot(g[0] - f[0], g[1] - f[1]), d: P2 = [(g[0] - f[0]) / l, (g[1] - f[1]) / l];
      for (const k of [-1.1, 0, 1.1]) for (const y of [55.2, 56]) expect(first([f[0] - d[0] * 1.5 - d[1] * k, f[1] - d[1] * 1.5 + d[0] * k], [g[0] - d[1] * k, g[1] + d[0] * k], y, l + 3), `osa ${k}, výška ${y}`).toBeUndefined();
    });
  });
});
