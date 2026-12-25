// Čechův most v Ultra: ocelová konstrukce a pilíře z vydaných dat, v rozpočtu, s líci ven a beze změny průjezdů.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { archAt } from '../../src/world/charlesLayout';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { Mason, unpack, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const base = decodeBase(read('world/base.bin'));
const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const near = ({ p }: { p: ArrayLike<number> }) => Array.from({ length: p.length / 2 }, (_, i) => Math.hypot(p[i * 2] + 300, p[i * 2 + 1] + 610)).some((d) => d < 220);
const bridges = new Bridges({ ...base, bridges: base.bridges.filter(near), bridgeRails: base.bridgeRails.filter(near) }, terrain), body = bridges.cechBody!;
const mason = new Mason(0);
MODELS.cechBridge.build(mason, new Map(), structuredClone(body));
const model = mason.pack(), [ux, uz] = body.u;
const at = (s: number, o: number, y: number) => new THREE.Vector3(s * ux + o * uz, y, s * uz - o * ux);
const deck = (s: number) => { const i = Math.max(1, body.breaks.findIndex((b) => b >= s)), [a, b] = [body.breaks[i - 1], body.breaks[i]]; return body.heights[i - 1] + (body.heights[i] - body.heights[i - 1]) * (s - a) / (b - a); };
const each = (f: (s: number, o: number, y: number) => void) => {
  for (const g of [model.base!, model.fine!]) for (let i = 0; i < g.position.length; i += 3) { const [x, y, z] = g.position.subarray(i, i + 3); f(x * ux + z * uz, x * uz - z * ux, y); }
};

describe('Čechův most v Ultra', () => {
  it('má platná čísla a drží rozpočet', () => {
    for (const g of [model.base, model.fine, model.far] as PackedGeometry[]) {
      expect(g.position.every(Number.isFinite)).toBe(true);
      expect(g.aTex.every(Number.isFinite)).toBe(true);
    }
    expect(model.triangles).toBeGreaterThan(60_000);
    expect(model.triangles).toBeLessThan(120_000);
  });

  it('nesahá pod oblouky, takže podjezdná výška zůstává', () => {
    let clear = Infinity;
    each((s, o, y) => {
      if (Math.abs(o) > body.hw + 0.05) return;
      const span = body.spans.find(({ a, b }) => s > a + 0.6 && s < b - 0.6);
      if (span) clear = Math.min(clear, y - Math.min(archAt(span.a, span.b, span.crown, span.rise, s).y, deck(s) - span.cover));
    });
    expect(clear).toBeGreaterThan(-0.06);
  });

  it('drží obrys běžného mostu a nad deskou nechává jen sloupky u zábradlí', () => {
    const ends = body.piers.filter((p) => p.river);
    let min = Infinity, max = -Infinity, inside = 0;
    each((s, o, y) => {
      min = Math.min(min, o); max = Math.max(max, o);
      if (y > deck(s) + 0.2 && Math.abs(o) < body.hw - 0.4) inside++;
    });
    expect(min).toBeGreaterThan(Math.min(...ends.map((p) => p.left)) - 1.5);
    expect(max).toBeLessThan(Math.max(...ends.map((p) => p.right)) + 1.5);
    expect(inside).toBe(0);
  });

  it('má líce ven: žebra zespodu a z boku, zhlaví pilíře a průchod', () => {
    const solid = [model.base!, model.fine!].map((g) => new THREE.Mesh(unpack(g), new THREE.MeshBasicMaterial()));
    const hit = (a: THREE.Vector3, b: THREE.Vector3) => new THREE.Raycaster(a, b.clone().sub(a).normalize()).intersectObjects(solid)[0]?.point;
    const { a, b } = body.spans[1], mid = (a + b) / 2, pier = body.piers[1];
    for (const side of [-1, 1]) {
      const web = hit(at(mid + 0.6, side * 30, body.spans[1].crown + 0.36), at(mid + 0.6, 0, body.spans[1].crown + 0.36))!;
      expect(Math.abs(web.x * uz - web.z * ux)).toBeCloseTo(body.hw - 0.15, 0);
      const nose = hit(at(pier.s, side * 40, 2), at(pier.s, 0, 2))!;
      expect(Math.abs(nose.x * uz - nose.z * ux)).toBeGreaterThan(12.5);
    }
    const rib = hit(at(mid + 0.6, body.hw - 0.05, 1), at(mid + 0.6, body.hw - 0.05, 9))!;
    expect(rib.y).toBeCloseTo(body.spans[1].crown, 1);
    // skrz pilíř je v ose vidět na druhou stranu
    expect(hit(at(pier.s - 20, 0, 1.5), at(pier.s, 0, 1.5))?.distanceTo(at(pier.s, 0, 1.5)) ?? Infinity).toBeGreaterThan(pier.half + 1);
  });

  it('na zhlaví po proudu nese kartuš s hydrami, které stojí na římse a nesahají před ni', () => {
    const solid = [model.base!, model.fine!].map((g) => new THREE.Mesh(unpack(g), new THREE.MeshBasicMaterial()));
    for (const p of body.piers.filter((q) => q.river)) {
      const tip = Math.abs(p.left) + 0.15, front = (x: number, y: number) => {
        const q = new THREE.Raycaster(at(p.s + x, -(tip + 8), y), at(0, 1, 0).sub(at(0, 0, 0)).normalize()).intersectObjects(solid)[0]?.point;
        return q ? q.z * ux - q.x * uz : -Infinity;
      };
      const ledge = Math.min(...[0, 1].map((k) => body.spans[body.piers.indexOf(p) - k]).map((q) => q.crown - q.rise)) - 0.2 + 1.25;
      expect(front(0, ledge + 1.96)).toBeGreaterThan(tip - 1);
      expect(front(0, ledge + 1.96)).toBeLessThan(tip);
      for (const x of [-1.5, 1.5]) {
        expect(front(x, ledge + 0.7)).toBeGreaterThan(tip - 1.6);
        expect(front(x, ledge + 0.7)).toBeLessThan(tip - 0.4);
      }
    }
  });

  it('v Ultra skryje jen běžné oblouky a pilíře a po návratu je obnoví', () => {
    const mesh = bridges.landmarkBatch.mesh, before = Float32Array.from(mesh.geometry.attributes.position.array);
    bridges.showBody('cech', false);
    let moved = 0, outside = 0;
    const p = mesh.geometry.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) if (p[i] !== before[i] || p[i + 1] !== before[i + 1]) {
      moved++;
      const x = before[i] - body.origin[0], z = before[i + 2] - body.origin[1], s = x * ux + z * uz, o = x * uz - z * ux;
      if (s < -4 || s > 173 || Math.abs(o) > 18) outside++;
    }
    expect(moved).toBeGreaterThan(500);
    expect(outside).toBe(0);
    bridges.showBody('cech', true);
    expect(p.every((v, i) => v === before[i])).toBe(true);
  });
});
