import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { BufferGeometry, Ray, Triangle, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { terrainSurface } from '../../src/roads/roadGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { buildClipmapGeometry } from '../../src/world/Terrain';
import { stefanikAxis, stefanikProfile } from '../../src/world/stefanikProfile';
import { stefanikClipmap, stefanikTerrainJoin } from '../../src/world/stefanikTerrainJoin';

const dmr = decodeTerrain(readFileSync('public/data/terrain.bin'));
const heightAt = (x: number, z: number) => sampleHeight(dmr, x, z);
const { deckAt } = stefanikProfile({ waterLevelAsl: dmr.waterLevelAsl, heightAt });
const { point } = stefanikAxis;
const patch = stefanikTerrainJoin(dmr);
const base = buildClipmapGeometry(10, 8);
const roads = decodeTile(readFileSync('public/data/world/t_0_-2.bin')).roads;

// Záporný aMorph.z = hotová výška; jinak stejné čtení a průměrování
// jako ve vertex shaderu Terrain. Pouze uvnitř městské mřížky.
function faces(g: BufferGeometry, cx = 0, cz = 0, scale = 1) {
  const pos = g.attributes.position, morph = g.attributes.aMorph;
  const vertices = Array.from({ length: pos.count }, (_, i) => {
    const x = pos.getX(i) * scale + cx, z = pos.getZ(i) * scale + cz;
    if (!morph || morph.getZ(i) < 0) return new Vector3(x, pos.getY(i), z);
    const dx = morph.getX(i) * scale, dz = morph.getY(i) * scale;
    return new Vector3(x, (heightAt(x - dx, z - dz) + heightAt(x + dx, z + dz)) / 2, z);
  });
  const result = [];
  const ids = g.index!.array;
  for (let i = 0; i < ids.length; i += 3) {
    const a = vertices[ids[i]], b = vertices[ids[i + 1]], c = vertices[ids[i + 2]];
    // Okno i s druhou půlkou dělených hran okolních prstenců (do 320 m).
    if (Math.min(a.x, b.x, c.x) > 875 || Math.max(a.x, b.x, c.x) < -125 ||
        Math.min(a.z, b.z, c.z) > -185 || Math.max(a.z, b.z, c.z) < -1325) continue;
    result.push(new Triangle(a, b, c));
  }
  return result;
}

// Jediná přípustná výjimka ze shodného dělení jsou původní švy dvou
// prstenců. Společný bod pak musí ležet v polovině i výškově.
function continuous(tris: Triangle[]) {
  const edges = new Map<string, [Vector3, Vector3]>();
  const key = (a: Vector3, b: Vector3) => a.toArray().join(',') + '/' + b.toArray().join(',');
  for (const { a, b, c } of tris) for (const [v, w] of [[a, b], [b, c], [c, a]]) {
    if (!edges.delete(key(w, v))) edges.set(key(v, w), [v, w]);
  }
  for (const [id, [a, b]] of edges) {
    const m = a.clone().lerp(b, 0.5);
    if (edges.has(key(m, a)) && edges.has(key(b, m))) {
      edges.delete(id);
      edges.delete(key(m, a));
      edges.delete(key(b, m));
    }
  }
  for (const [id, [a, b]] of edges) {
    if (Math.max(a.x, b.x) < 240 || Math.min(a.x, b.x) > 540 ||
        Math.max(a.z, b.z) < -980 || Math.min(a.z, b.z) > -530) continue;
    throw Error('Nespojitý prstenec ' + id);
  }
}

function cast(faces: Triangle[]) {
  const tris = faces.filter(({ a, b, c }) => Math.min(a.x, b.x, c.x) <= 480 && Math.max(a.x, b.x, c.x) >= 290
    && Math.min(a.z, b.z, c.z) <= -580 && Math.max(a.z, b.z, c.z) >= -930);
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0)), hit = new Vector3();
  return (x: number, z: number) => {
    let y: number | undefined;
    ray.origin.set(x, 100, z);
    for (const { a, b, c } of tris) {
      if (x < Math.min(a.x, b.x, c.x) || x > Math.max(a.x, b.x, c.x) ||
          z < Math.min(a.z, b.z, c.z) || z > Math.max(a.z, b.z, c.z)) continue;
      if (!ray.intersectTriangle(a, b, c, true, hit)) continue;
      if (y !== undefined && Math.abs(y - hit.y) > 1e-6) throw Error('Dvojí zem ' + [x, z]);
      y = hit.y;
    }
    if (y === undefined) throw Error('Mezera ' + [x, z]);
    return y;
  };
}

describe('Štefánikův most – spojení s kresleným terénem', () => {
  it('pokrývá oba obdélníky právě jednou a má správně orientované normály', () => {
    const tris = faces(patch);
    const directed = new Set<string>();
    const id = (v: Vector3) => v.toArray().join(',');
    let area = 0, perimeter = 0, up = 1;
    const n = new Vector3();
    const normals = patch.attributes.normal;
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i], { a, b, c } = t;
      const dir = t.getNormal(new Vector3());
      up = Math.min(up, dir.y);
      area += t.getArea() * dir.y;
      for (let j = 0; j < 3; j++) {
        n.fromBufferAttribute(normals, patch.index!.getX(3 * i + j));
        if (!(n.y > 0 && n.dot(dir) > 0 && Math.abs(n.length() - 1) < 1e-6)) throw Error('Normála ' + i);
      }
      for (const [v, w] of [[a, b], [b, c], [c, a]]) {
        const edge = id(v) + '/' + id(w);
        if (directed.has(edge)) throw Error('Zdvojená hrana ' + edge);
        directed.add(edge);
      }
    }
    for (const edge of directed) {
      const [a, b] = edge.split('/');
      if (directed.has(b + '/' + a)) continue;
      const [x, , z] = a.split(',').map(Number), [u, , v] = b.split(',').map(Number);
      if (!(x === u && [290, 480, 400, 450].includes(x) || z === v && [-930, -850, -650, -580].includes(z))) {
        throw Error('Vnitřní hrana bez protějšku ' + edge);
      }
      perimeter += Math.hypot(u - x, v - z);
    }
    expect(area).toBeCloseTo(190 * 80 + 50 * 70, 6);
    expect(perimeter).toBeCloseTo(780, 6);
    expect(up).toBeGreaterThan(0.7);
    expect(tris.length).toBeLessThan(1150);
  });

  it('měří obě strany čel i bočních větví po 5 cm, včetně konců a průniků dál pod deskou', () => {
    const ray = cast(faces(patch));
    // (s, u), směr podél hrany a dovnitř. Neomezit se na osy vozovek.
    for (const [s, u, ds, du, length, a, b] of [
      [-24, -12.5, 0, 1, 25, 1, 0], [271.4, -90, 0.14, 1, 180, -1, 0],
      [260, -90, 1, 0, 11.4, 0, 1], [274.6, 90, 1, 0, 22, 0, -1],
    ]) {
      let low = Infinity, high = -Infinity, before = 0;
      const count = Math.ceil(length * 20);
      for (let i = 0; i <= count; i++) {
        const t = length * i / count;
        for (const d of [-0.001, 0, 0.001]) {
          const [x, z] = point(s + ds * t + a * d, u + du * t + b * d);
          const diff = (deckAt(x, z) ?? heightAt(x, z)) - ray(x, z);
          low = Math.min(low, diff);
          high = Math.max(high, diff);
          before = Math.max(before, Math.abs(terrainSurface(dmr, x, z) - heightAt(x, z)));
        }
      }
      console.log({ s, count, before, low, high });
      expect(low).toBeGreaterThan(0);
      expect(high).toBeLessThan(0.02);
      if (length === 180) expect(before).toBeGreaterThan(0.38);
    }
    let peak = -Infinity, original = -Infinity;
    for (const t of faces(patch)) {
      for (let i = 0; i <= 16; i++) for (let j = 0; i + j <= 16; j++) {
        const p = t.a.clone().multiplyScalar(i / 16).addScaledVector(t.b, j / 16).addScaledVector(t.c, 1 - (i + j) / 16);
        const y = deckAt(p.x, p.z);
        if (y === null) continue;
        peak = Math.max(peak, p.y - y);
        original = Math.max(original, terrainSurface(dmr, p.x, p.z) - y);
      }
    }
    console.log({ peak, original });
    expect(peak).toBeLessThan(0);
    expect(original).toBeGreaterThan(0.5);
  });

  preparedTest('při přechodu prstenců ani z výšky nepřidá patro, mezeru nebo posun podjezdů', 10, function* () {
    for (const [cx, cz, scale] of [[320, -800, 1], [480, -640, 1], [0, -960, 1], [-160, -1120, 1],
      [320, -800, 2], [-640, -800, 2], [-1120, -3200, 1], [2080, 960, 1], [-4000, 0, 2], [-5760, -3200, 1]]) {
      yield;
      const g = stefanikClipmap(base, patch, cx, cz, scale);
      const tris = faces(g, cx, cz, scale), ray = cast(tris);
      continuous(tris);
      const ends = g.userData.levelEnd;
      expect(ends[7]).toBe(g.index!.count);
      expect(ends[5] - base.userData.levelEnd[5]).toBeLessThan(1600 * 3);
      let area = 0;
      const ids = g.index!.array, pos = g.attributes.position;
      for (let i = 0; i < ids.length; i += 3) {
        const a = ids[i], b = ids[i + 1], c = ids[i + 2];
        const dy = (pos.getX(c) - pos.getX(a)) * (pos.getZ(b) - pos.getZ(a))
          - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
        if (!(dy > 0)) throw Error('Obrácená plocha ' + [cx, cz, scale, i]);
        area += dy / 2;
        if (i + 3 === ends[6 - scale]) expect(area).toBeCloseTo((640 * 2 ** (6 - scale)) ** 2, 4);
      }
      expect(area).toBeCloseTo((640 * 2 ** 7) ** 2, 4);
      for (const id of [141493831, 106516483]) {
        const { p, w } = roads.find(r => r.id === id)!;
        const dx = p[2] - p[0], dz = p[3] - p[1], len = Math.hypot(dx, dz);
        let change = 0;
        for (let i = 0; i <= 160; i++) for (const u of [-w / 2, 0, w / 2]) {
          const x = p[0] + dx * i / 160 - u * dz / len, z = p[1] + dz * i / 160 + u * dx / len;
          change = Math.max(change, Math.abs(ray(x, z) - terrainSurface(dmr, x, z)));
        }
        expect(change, String(id)).toBeLessThan(0.0001);
      }
      for (const u of [-12.4, 0, 12.4]) for (let s = -23.99; s < 284 + 0.14 * u; s += 0.5) {
        const [x, z] = point(s, u);
        if (ray(x, z) >= deckAt(x, z)!) throw Error('Průnik ' + [x, z]);
      }
    }
  });

  it('odmítne jinou mřížku, neplatnou výšku i posun mimo SNAP', () => {
    expect(() => stefanikTerrainJoin({ ...dmr, cell: 20 })).toThrow();
    const heights = dmr.heights.slice();
    heights.fill(NaN);
    expect(() => stefanikTerrainJoin({ ...dmr, heights })).toThrow();
    expect(() => stefanikClipmap(base, patch, 10, 0, 1)).toThrow();
  });
});
