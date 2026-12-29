import { readFileSync } from 'node:fs';
import { Ray, Triangle, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { terrainSurface } from '../../src/roads/roadGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { stefanikAxis, stefanikPlan as plan, stefanikProfile } from '../../src/world/stefanikProfile';
import { stefanikDeck, STEFANIK_THICKNESS } from '../../src/world/stefanikDeck';

const dmr = decodeTerrain(readFileSync('public/data/terrain.bin'));
const heightAt = (x: number, z: number) => sampleHeight(dmr, x, z);
const profile = stefanikProfile({ waterLevelAsl: dmr.waterLevelAsl, heightAt });
const geometry = stefanikDeck(profile);
const { position, normal } = geometry.attributes;
const indices = geometry.index!.array;
const { point, station, lateral } = stefanikAxis;
const thickness = STEFANIK_THICKNESS;
const faces = Array.from({ length: indices.length / 3 }, (_, i) => {
  const ids = Array.from(indices.slice(i * 3, i * 3 + 3));
  const [a, b, c] = ids.map(j => new Vector3().fromBufferAttribute(position, j));
  const face = new Triangle(a, b, c);
  return { ids, face, dir: face.getNormal(new Vector3()) };
});

// Nezávislý obrys návrhu #600 v (s, u), včetně obou šikmých hran na severu.
// Vnější okraj podesty z DTM Prahy 7. Na společné desce končí přesně v šikmé hraně rozšíření.
const stations = (x: number, z: number) => [station(x, z), lateral(x, z)];
const edgeDistance = ([s, u]: number[]) => u - 12.5 - (s - 244) * 7.5 / 16;
const splice = (inner: number[], outer: number[]) => {
  const t = -edgeDistance(inner) / (edgeDistance(outer) - edgeDistance(inner));
  return inner.map((v, i) => v + t * (outer[i] - v));
};
const landing = [
  [407.10, -858.43], [407.73, -858.52], [408.32, -858.79], [408.80, -859.30],
  [409.15, -859.99], [409.28, -860.97], [409.00, -860.98], [407.21, -860.66],
  [407.17, -860.52], [407.07, -860.41], [406.94, -860.35], [406.78, -860.34],
  [406.63, -860.41], [406.53, -860.57],
].map(([x, z]) => stations(x, z));
const outline = [
  [-24, -12.5], [-24, 12.5], [244, 12.5],
  splice(stations(402.67, -857.76), landing[0]), ...landing, splice(stations(402.39, -859.84), landing.at(-1)!),
  [260, 20], [264.8, 20], [274.6, 90],
  [296.6, 90], [271.4, -90], [260, -90], [260, -20], [244, -12.5],
];
const edges = outline.map(([s, u], i) => {
  const [b, v] = outline[(i + 1) % outline.length];
  const length = Math.hypot(s - b, u - v);
  return { s, u, ds: b - s, du: v - u, length };
});

// Float32 smí posunout bod na hraně o zlomek mm mimo definiční obor.
function expected(x: number, z: number) {
  const y = profile.deckAt(x, z);
  if (y !== null) return y;
  const a = station(x, z), b = lateral(x, z);
  for (const { s, u, ds, du, length } of edges) {
    const t = Math.max(0, Math.min(1, ((a - s) * ds + (b - u) * du) / length ** 2));
    const i = s + t * ds, j = u + t * du;
    if (Math.hypot(i - a, j - b) < 0.00005) return profile.deckAt(...point(i, j))!;
  }
  throw Error('Bod mimo obrys: ' + [a, b]);
}

describe('Štefánikův most – spojitá deska', () => {
  it('je uzavřená, bez překryvů, vnitřních stěn, T-spojů a obrácených normál', () => {
    const directed = new Set<string>();
    let top = 0, bottom = 0, walls = 0;
    for (const { face, dir, ids } of faces) {
      const corners = [face.a, face.b, face.c].map(p => p.toArray().join(','));
      for (let i = 0; i < 3; i++) {
        const n = new Vector3().fromBufferAttribute(normal, ids[i]);
        if (Math.abs(n.length() - 1) > 1e-5 || !(dir.dot(n) > 0.9)) throw Error('Normála: ' + ids);
        const key = corners[i] + '/' + corners[(i + 1) % 3];
        if (directed.has(key)) throw Error('Dvojí hrana: ' + key);
        directed.add(key);
      }
      const area = face.getArea();
      if (dir.y > 0) top += area * dir.y;
      else if (dir.y < 0) bottom -= area * dir.y;
      else {
        walls += area;
        const p = face.getMidpoint(new Vector3());
        if (profile.deckAt(p.x + dir.x * 0.001, p.z + dir.z * 0.001) !== null ||
            profile.deckAt(p.x - dir.x * 0.001, p.z - dir.z * 0.001) === null) throw Error('Bok mimo obrys: ' + [station(p.x, p.z), lateral(p.x, p.z), ids]);
      }
    }
    for (const key of directed) {
      if (!directed.has(key.split('/').reverse().join('/'))) throw Error('Nespárovaná hrana: ' + key);
    }
    const area = edges.reduce((a, e) => a + (e.u * e.ds - e.s * e.du) / 2, 0);
    expect(top).toBeCloseTo(area, 2);
    expect(bottom).toBeCloseTo(area, 2);
    expect(walls).toBeCloseTo(thickness * edges.reduce((sum, e) => sum + e.length, 0), 2);
    expect(faces.length).toBeLessThan(5000);
  });

  it('sedí na DMR a profilu ve vrcholech, těžištích i mezi řezy, nevynechá žádný zlom', () => {
    expect(dmr.cell).toBe(10);
    expect(Math.abs(dmr.x0 % 10) + Math.abs(dmr.z0 % 10)).toBe(0);
    expect(thickness).toBe(1.4);
    let center = 0, grid = 0, count = 0;
    for (const { face, dir } of faces) {
      if (!dir.y) continue;
      const depth = dir.y > 0 ? 0 : thickness;
      const m = face.getMidpoint(new Vector3());
      center = Math.max(center, Math.abs(m.y + depth - expected(m.x, m.z)));
      const { a, b, c } = face;
      const ss = [a, b, c].map(p => station(p.x, p.z));
      for (const [s] of plan.knots) {
        if (Math.min(...ss) < s - 0.00005 && Math.max(...ss) > s + 0.00005) throw Error('Přeskočen řez ' + s);
      }
      for (let i = 0; i <= 16; i++) for (let j = 0; i + j <= 16; j++) {
        const k = 16 - i - j;
        const x = (a.x * i + b.x * j + c.x * k) / 16;
        const z = (a.z * i + b.z * j + c.z * k) / 16;
        const y = (a.y * i + b.y * j + c.y * k) / 16;
        grid = Math.max(grid, Math.abs(y + depth - expected(x, z)));
        count++;
      }
    }
    console.log({ triangles: faces.length, vertices: position.count, center, grid, count });
    expect(center).toBeLessThan(0.02);
    expect(grid).toBeLessThan(0.02);
  });

  it('napojí líc na bilineární DMR, zvlášť změří rozdíl vůči trojúhelníkům kresleného terénu', () => {
    const seams = {
      south: (s: number, _u: number) => s - plan.south,
      north: (s: number, u: number) => s - plan.skew * u - plan.north,
      west: (_s: number, u: number) => u + plan.side,
      east: (_s: number, u: number) => u - plan.side,
    };
    for (const [name, distance] of Object.entries(seams)) {
      let count = 0, cpu = 0, low = Infinity, high = -Infinity;
      for (const { face, dir } of faces) {
        if (dir.y <= 0) continue;
        const ab = [face.a, face.b, face.c].filter(p => Math.abs(distance(station(p.x, p.z), lateral(p.x, p.z))) < 0.00005);
        if (ab.length !== 2) continue;
        for (let i = 0; i <= 32; i++) {
          const p = ab[0].clone().lerp(ab[1], i / 32);
          count++;
          cpu = Math.max(cpu, Math.abs(p.y - heightAt(p.x, p.z)));
          const delta = p.y - terrainSurface(dmr, p.x, p.z);
          low = Math.min(low, delta);
          high = Math.max(high, delta);
        }
      }
      console.log({ name, count, cpu, low, high });
      expect(count).toBeGreaterThan(0);
      expect(cpu).toBeLessThan(0.02);
      expect(Math.max(Math.abs(low), Math.abs(high))).toBeLessThan(0.40);
    }
  });

  it('má jediný zásah shora i zdola, i těsně uvnitř rozšíření a obou ramen; za hranou žádný', () => {
    const hit = new Vector3();
    function check(s: number, u: number, on: boolean, dmr = false) {
      const [x, z] = point(s, u);
      const h = profile.deckAt(x, z);
      if ((h !== null) !== on) throw Error('Neplatný vzorek ' + [s, u]);
      if (dmr) expect(h).toBeCloseTo(heightAt(x, z), 4);
      for (const dy of [-1, 1]) {
        const ray = new Ray(new Vector3(x, dy > 0 ? -10 : 30, z), new Vector3(0, dy, 0));
        let hits = 0;
        for (const { face: { a, b, c } } of faces) if (ray.intersectTriangle(a, b, c, true, hit)) {
          hits++;
          if (h === null || Math.abs(hit.y - h + (dy > 0 ? thickness : 0)) > 0.02) throw Error('Zásah ' + [s, u, hit.y]);
        }
        if (hits !== Number(on)) throw Error('Počet zásahů ' + [s, u, hits]);
      }
    }
    for (const { s, u, ds, du, length } of edges) {
      const fade = s === -24 && !ds || Math.abs(u) === 90 && (!du || du === -180);
      for (let i = 0; i < 31; i++) {
        const t = (i + 0.43) / 31;
        for (const d of [-0.001, 0.001]) check(s + t * ds + d * du / length, u + t * du - d * ds / length, d > 0, fade && d > 0);
      }
    }
    for (const [s] of plan.knots.slice(1, -1)) for (const u of [-9.3, 0.21, 10.77]) check(s, u, true);
    for (let s = -23.81; s < 283; s += 0.57) check(s, 4.12 * Math.sin(s), true);
  });
});
