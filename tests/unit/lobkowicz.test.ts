import { preparedTest } from '../lib/preparedTest';
// Lobkowiczký palác (#1411) nad vydanými daty: líc podle OSM, uzavřená střecha, osy oken a průjezd k východní bráně.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { castleHallAxes, castleHallLights, castleTriangles, toWorld } from '../../src/world/castle/castleMesh';
import { hallFaces, castleHalls } from '../../src/world/castle/castlePassages';
import { CASTLE_ULTRA, type P2 } from '../../src/world/castle/castlePlan';
import { LOB, LOB_AXES, LOB_NORTH, LOB_SOUTH, LOBKOWICZ, LOBKOWICZ_PASSAGES, lobkowicz } from '../../src/world/castle/lobkowiczPlan';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';

const read = (f: string): ArrayBuffer => Uint8Array.from(readFileSync(new URL(`../../public/data/${f}`, import.meta.url))).buffer;
const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin'))), base = decodeBase(read('world/base.bin'));
const at = (x: number, z: number): number => sampleHeight(terrain, x, z);
const buildings = [-4, -3].flatMap((tx) => [-2, -1].flatMap((tz) => decodeTile(read(`world/${tileFile(tx, tz)}`)).buildings));
const rec = buildings.find((b) => b.id === LOBKOWICZ)!, plan = lobkowicz();
const outline = ([u, v]: P2): number => {
  const [x, z] = toWorld(u, v); let best = Infinity;
  for (const r of [rec.p, ...(rec.holes ?? [])]) for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], t = Math.max(0, Math.min(1, ((x - r[i]) * dx + (z - r[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - r[i] - dx * t, z - r[i + 1] - dz * t));
  }
  return best;
};

/** místa půdorysu zdí `ring`, nad kterými shora není žádná plocha obrácená vzhůru */
function coverage(id: number, away: boolean, ring: readonly P2[], r: typeof rec): string[] {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(castleTriangles(id, away, r.p)!.flatMap((t) => [...t.p]), 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), missing: string[] = [], down = new THREE.Vector3(0, -1, 0);
  const inside = (p: ArrayLike<number>, x: number, z: number): boolean => { let odd = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) odd = !odd; return odd; };
  const walls = ring.flatMap((q) => [...toWorld(...q)]), us = ring.map((q) => q[0]), vs = ring.map((q) => q[1]);
  for (let u = Math.min(...us); u < Math.max(...us); u += 0.45) for (let v = Math.min(...vs); v < Math.max(...vs); v += 0.45) {
    const [x, z] = toWorld(u, v);
    if (!inside(walls, x, z) || r.holes?.some((h) => inside(h, x, z)) || outline([u, v]) < 0.6) continue;
    const [hit] = new THREE.Raycaster(new THREE.Vector3(x, 200, z), down).intersectObject(mesh);
    if (!hit || hit.point.y < LOB.terrace - 0.1) missing.push(`${u.toFixed(1)}; ${v.toFixed(1)}`);
  }
  // rovina přes kout by za zdí visela ve vzduchu; vzdálená hmota má jižní líc schválně zjednodušený
  if (away) return missing;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0.6; s < l - 0.5; s += 0.5) {
      const u = a[0] + (b[0] - a[0]) * s / l - (b[1] - a[1]) / l * 0.2, v = a[1] + (b[1] - a[1]) * s / l + (b[0] - a[0]) / l * 0.2, [x, z] = toWorld(u, v), [hit] = new THREE.Raycaster(new THREE.Vector3(x, 200, z), down).intersectObject(mesh);
      if (hit && hit.point.y > LOB.eave - 0.1) missing.push(`přesah ${u.toFixed(1)}; ${v.toFixed(1)}`);
    }
  });
  return missing;
}

describe('Lobkowiczký palác', () => {
  it('drží líc obrysu OSM, ustupuje jen terasa nad lodžiemi', () => {
    for (const { p, low } of plan.walls) if (low !== LOB.terrace) for (const q of p) expect(outline(q), `${q}`).toBeLessThan(1.8);
    for (const s of ['west', 'risalit', 'terrace', 'east'] as const) expect(LOB_AXES[s]).toHaveLength(LOB_SOUTH[s].length - 1);
    expect(LOB_AXES.gate).toHaveLength(LOB_NORTH.gate.length - 1); expect(LOB_AXES.north).toHaveLength(LOB_NORTH.street.length - 1);
  });
  it('v dálce má na každý úsek počet os a obvod bez mezery', () => {
    const [south, north] = plan.far.walls;
    expect(south.axes).toHaveLength(south.p.length - 1);
    expect(Math.hypot(north.p.at(-1)![0] - south.p[0][0], north.p.at(-1)![1] - south.p[0][1])).toBeGreaterThan(20); // západní štít kryje Ústav šlechtičen
  });
  it('stěny míří ven a střechy vzhůru, mezi okapem a hřebenem', () => {
    for (const away of [false, true]) for (const { p, n, eave } of castleTriangles(LOBKOWICZ, away, rec.p)!) {
      const ys = [p[1], p[4], p[7]];
      for (const c of p) expect(Number.isFinite(c)).toBe(true);
      if (eave === undefined) continue;
      expect(n[1]).toBeGreaterThan(0.1); expect(Math.min(...ys)).toBeGreaterThan(LOB.eave - 0.1); expect(Math.max(...ys)).toBeLessThan(LOB.ridge + 0.1);
    }
  });
  it('střecha kryje celý půdorys kromě dvorů a nepřesahuje zdi, zblízka i v dálce', () => {
    for (const away of [false, true]) {
      const holes = coverage(LOBKOWICZ, away, [...LOB_SOUTH.west, ...LOB_SOUTH.risalit.slice(1), LOB_SOUTH.loggia[2], ...LOB_SOUTH.east.slice(1), [354.5, 1.5], ...LOB_NORTH.gate, ...LOB_NORTH.street.slice(1)], rec);
      expect(holes, away ? 'v dálce' : 'zblízka').toEqual([]);
    }
  });
  it('průjezd drží osu z OSM a dlažbu z DMR', () => {
    const [{ way, a, b, floor }] = LOBKOWICZ_PASSAGES, { p } = base.passages.find((w) => w.id === way)!;
    for (const [q, i, y] of [[a, 0, floor[0]], [b, p.length - 2, floor[1]]] as const) {
      const [x, z] = toWorld(...q); expect(Math.hypot(x - p[i], z - p[i + 1])).toBeLessThan(0.1); expect(Math.abs(at(x, z) - y)).toBeLessThan(0.05);
    }
    expect(castleHallLights(LOBKOWICZ).length).toBeGreaterThan(0);
    expect(castleHalls(plan.walls, LOBKOWICZ_PASSAGES).reduce((n, h) => n + hallFaces(h).length * 2, 0)).toBeLessThan(400);
  });
  it('postava jím projde oběma směry a vedle něj ji zeď zastaví', () => {
    const collision = new Collision({ bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt: at, water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never, base.passages.map((w) => w.p), base.passages.map((w) => w.w));
    const recs = buildings.filter((b) => [LOBKOWICZ, 422194037, 481427404].includes(b.id));
    collision.addTile('palac', recs.map((r) => { const low = Math.min(...Array.from({ length: r.p.length / 2 }, (_, i) => at(r.p[i * 2], r.p[i * 2 + 1]))); return { rec: r, base: low, top: low + r.h }; }) as never);
    const walk = (a: number[], b: number[], r = 0.35): number => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l; let [x, z] = a;
      for (let i = 0; i < l / 0.1 + 20; i++) { const q = collision.resolve(x + dx * 0.1, z + dz * 0.1, r, at(x, z)); x = q.x; z = q.z; if ((x - a[0]) * dx + (z - a[1]) * dz >= l - 0.1) return 0; }
      return l - (x - a[0]) * dx - (z - a[1]) * dz;
    };
    const [{ line: [ax, az, bx, bz] }] = castleHallAxes(LOBKOWICZ), l = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / l, dz = (bz - az) / l;
    const on = (t: number, k: number): number[] => [ax + dx * t - dz * k, az + dz * t + dx * k];
    for (const k of [-0.8, 0, 0.8]) { expect(walk(on(-1.2, k), on(l + 1.2, k)), `osa ${k}`).toBe(0); expect(walk(on(l + 1.2, k), on(-1.2, k)), `zpět ${k}`).toBe(0); }
    for (const t of [0.4, l / 2, l - 0.4]) expect(collision.inside(...on(t, 0) as [number, number], at(...on(t, 0) as [number, number]) + 0.5)).toBe(false);
    expect(walk(on(l / 2, 0), on(l / 2, 5))).toBeGreaterThan(2);
  });
  describe('plášť Ultra stojí celý před hmotou a průjezd v něm zůstává volný', () => {
    function prepare() {
      const material = new THREE.MeshBasicMaterial(), mesh = (name: string, p: ArrayLike<number>, index?: ArrayLike<number>) => {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from(p), 3)); if (index) g.setIndex(Array.from(index));
        const m = new THREE.Mesh(g, material); m.name = name; return m;
      };
      const m = new Mason(0), [cu, cv] = CASTLE_ULTRA.hradLobkowicz.c; MODELS.hradLobkowicz.build(m, undefined as never); const { base, fine } = m.pack();
      const list = [mesh('hmota', castleTriangles(LOBKOWICZ, false, rec.p)!.flatMap((t) => [...t.p])), ...[base!, fine!].map((g) => mesh('plášť', Array.from({ length: g.position.length / 3 }, (_, i) => { const [x, z] = toWorld(g.position[i * 3] + cu, g.position[i * 3 + 2] + cv); return [x, g.position[i * 3 + 1], z]; }).flat(), g.index))];
      const first = (a: P2, b: P2, y: number, far: number) => { const o = new THREE.Vector3(...[toWorld(...a)].map(([x, z]) => [x, y, z])[0] as [number, number, number]), [x, z] = toWorld(...b); return new THREE.Raycaster(o, new THREE.Vector3(x - o.x, 0, z - o.z).normalize(), 0, far).intersectObjects(list)[0]; };
      const [hall] = castleHalls(plan.walls, LOBKOWICZ_PASSAGES), holes = hall.ends.map((e) => e.at);
      const probes: { from: P2; q: P2; y: number }[] = [];
      for (const p of [[...LOB_SOUTH.west, ...LOB_SOUTH.risalit.slice(1)], LOB_SOUTH.east, LOB_NORTH.gate, LOB_NORTH.street] as P2[][]) for (let i = 0; i + 1 < p.length; i++) {
        const [a, b] = [p[i], p[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n: P2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        for (let s = 0.45; s < l - 0.4; s += 1.1) for (let y = 60.2; y < 72.8; y += 0.85) {
          const q: P2 = [a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l];
          if (holes.some((h) => Math.hypot(h[0] - q[0], h[1] - q[1]) < 2.2) && y < 62) continue;
          probes.push({ from: [q[0] + n[0] * 1.6, q[1] + n[1] * 1.6], q, y });
        }
      }
      return { first, holes, probes };
    }
    let scene: ReturnType<typeof prepare>;
    const parts = [0, 1, 2, 3, 4, 5];
    for (const part of parts) preparedTest(`plášť, díl ${part}`, 1, function* () {
      const { first, probes } = scene ??= prepare();
      expect(probes.length).toBeGreaterThan(900);
      for (let i = part; i < probes.length; i += parts.length) {
        if (i === part + parts.length * Math.floor(probes.length / (2 * parts.length))) yield;
        const { from, q, y } = probes[i];
        const hit = first(from, q, y, 4);
        expect(hit?.object.name, `${q.map((v) => v.toFixed(1))} výška ${y.toFixed(1)}`).toBe('plášť');
      }
    });
    it('volná osa průjezdu', () => {
      const { first, holes } = scene ??= prepare();
      const [f, g] = holes, l = Math.hypot(g[0] - f[0], g[1] - f[1]), d: P2 = [(g[0] - f[0]) / l, (g[1] - f[1]) / l];
      for (const k of [-1.2, 0, 1.2]) for (const y of [58.6, 59.6]) expect(first([f[0] - d[0] * 1.5 - d[1] * k, f[1] - d[1] * 1.5 + d[0] * k], [g[0] - d[1] * k, g[1] + d[0] * k], y, l + 3), `osa ${k}, výška ${y}`).toBeUndefined();
    });
  });

  it('zeď do Jiřské má v hotové síti Ultra na spoji polí shodné body, lampy na ní v noci nenechají ostrou hranu', () => {
    const m = new Mason(0), [cu, cv] = CASTLE_ULTRA.hradLobkowicz.c; MODELS.hradLobkowicz.build(m, undefined as never);
    const { position: p, index } = m.pack().base!, street = LOB_NORTH.street;
    street.slice(1).forEach((b, k) => {
      const a = street[k], l = Math.hypot(b[0] - a[0], b[1] - a[1]), d: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = LOB_AXES.north[k], bay = l / n;
      const seam = { low: new Set<string>(), high: new Set<string>() };
      for (let t = 0; t < index.length; t += 3) {
        const q = [0, 1, 2].map((i) => { const o = index[t + i] * 3, u = p[o] + cu - a[0], v = p[o + 2] + cv - a[1]; return { s: u * d[0] + v * d[1], z: v * d[0] - u * d[1], y: p[o + 1] }; });
        if (q.some((c) => Math.abs(c.z - 0.34) > 0.005 || c.s < -0.5 || c.s > l + 0.5)) continue;
        const side = Math.max(...q.map((c) => c.y)) > 63.35 ? seam.high : seam.low;
        for (const c of q) if (Math.abs(c.y - 63.3) < 0.005) side.add(c.s.toFixed(1));
      }
      expect(seam.high.size, `horní pole, zeď ${k}`).toBeGreaterThan(n * 2);
      expect([...seam.high].filter((x) => !seam.low.has(x)), `body jen v horním poli, zeď ${k}`).toEqual([]);
      for (let i = 1; i < n; i++) expect(seam.low.has((i * bay).toFixed(1)), `osa ${i}, zeď ${k}`).toBe(true);
    });
  });
});
