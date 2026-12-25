// Most Legií v Ultra: klenby, klenáky a pilíře z vydaných dat, v rozpočtu, s líci ven a beze změny průjezdů.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { legiiArch } from '../../src/world/legiiFacing';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { Mason, unpack, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const base = decodeBase(read('world/base.bin'));
const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const near = ({ p }: { p: ArrayLike<number> }) => Array.from({ length: p.length / 2 }, (_, i) => Math.hypot(p[i * 2] + 775, p[i * 2 + 1] - 686)).some((d) => d < 260);
const bridges = new Bridges({ ...base, bridges: base.bridges.filter(near), bridgeRails: base.bridgeRails.filter(near) }, terrain), body = bridges.legiiBody!;
const mason = new Mason(0);
MODELS.legiiBridge.build(mason, new Map(), structuredClone(body));
const model = mason.pack(), [ux, uz] = body.u;
const at = (s: number, o: number, y: number) => new THREE.Vector3(s * ux + o * uz, y, s * uz - o * ux);
const deck = (s: number) => { const i = Math.max(1, body.breaks.findIndex((b) => b >= s)), [a, b] = [body.breaks[i - 1], body.breaks[i]]; return body.heights[i - 1] + (body.heights[i] - body.heights[i - 1]) * (s - a) / (b - a); };
const each = (f: (s: number, o: number, y: number) => void) => {
  for (const g of [model.base!, model.fine!]) for (let i = 0; i < g.position.length; i += 3) { const [x, y, z] = g.position.subarray(i, i + 3); f(x * ux + z * uz, x * uz - z * ux, y); }
};

describe('most Legií v Ultra', () => {
  it('má platná čísla a drží rozpočet', () => {
    for (const g of [model.base, model.fine] as PackedGeometry[]) {
      expect(g.position.every(Number.isFinite)).toBe(true);
      expect(g.aTex.every(Number.isFinite)).toBe(true);
    }
    expect(model.triangles).toBeGreaterThan(50_000);
    expect(model.triangles).toBeLessThan(120_000);
  });

  it('nesahá pod klenby, takže podjezdná výška zůstává', () => {
    let clear = Infinity;
    each((s, o, y) => {
      const span = body.spans.find(({ a, b }) => s > a + 0.6 && s < b - 0.6);
      if (span) clear = Math.min(clear, y - Math.min(legiiArch(span.a, span.b, span.crown, span.rise, span.flat, s).y, deck(s) - span.cover));
    });
    expect(clear).toBeGreaterThan(-0.06);
  });

  it('drží obrys běžného mostu a nad deskou nic nepřidává', () => {
    let wide = 0, above = 0;
    each((s, o, y) => { wide = Math.max(wide, Math.abs(o)); if (y > deck(s) + 0.1) above++; });
    expect(wide).toBeGreaterThan(body.hw + 1.3);
    expect(wide).toBeLessThan(body.hw + 1.9);
    expect(above).toBe(0);
  });

  it('má líce ven: podhled, klenáky, poprsní zeď, zhlaví a bok pilíře', () => {
    const solid = [model.base!, model.fine!].map((g) => new THREE.Mesh(unpack(g), new THREE.MeshBasicMaterial()));
    const hit = (a: THREE.Vector3, b: THREE.Vector3) => { const p = new THREE.Raycaster(a, b.clone().sub(a).normalize()).intersectObjects(solid)[0]!.point; return { s: p.x * ux + p.z * uz, o: Math.abs(p.x * uz - p.z * ux), y: p.y }; };
    const span = body.spans[1], mid = (span.a + span.b) / 2, pier = body.piers[1], end = span.a + 1.6;
    expect(hit(at(mid, 0, 1), at(mid, 0, 9)).y).toBeCloseTo(span.crown, 1);
    expect(hit(at(mid, 0, 3), at(span.a, 0, 3)).s).toBeCloseTo(span.a, 0);
    for (const side of [-1, 1]) {
      const face = (s: number, y: number) => hit(at(s, side * 30, y), at(s, 0, y)).o;
      expect(face(mid, span.crown + 0.4)).toBeCloseTo(body.hw + 0.24, 1);
      expect(face(end, deck(end) - 0.9)).toBeCloseTo(body.hw + 0.05, 1);
      expect(face(pier.s, 3)).toBeGreaterThan(body.hw + 1.4);
      expect(face(pier.s, pier.foot + 0.8)).toBeCloseTo(body.hw + 1.25, 1);
    }
  });

  it('nemá škvíru mezi zhlavím a bokem pilíře', () => {
    const solid = [model.base!, model.fine!].map((g) => new THREE.Mesh(unpack(g), new THREE.MeshBasicMaterial()));
    let gaps = 0;
    for (const [i, p] of body.piers.entries()) for (const side of [-1, 1]) {
      const span = side < 0 ? body.spans[i - 1] : body.spans[i];
      if (!span) continue;
      const spring = legiiArch(span.a, span.b, span.crown, span.rise, span.flat, side < 0 ? span.b : span.a).y;
      // paprsek od řeky ve spárách mezi řadami, těsně před lícem zhlaví
      for (const o of [-1, 1]) for (let c = Math.ceil((Math.max(p.bottom, body.water) + 0.1) / 0.55); c * 0.55 < Math.min(spring, p.foot - 0.4); c++) {
        const y = c * 0.55, out = p.half + 0.04 + (p.river ? Math.max(0, p.foot - 0.3 - y) * 0.035 : 0);
        const ray = new THREE.Raycaster(at(p.s + side * out, o * (body.hw + 6), y), at(0, -o, 0).sub(at(0, 0, 0)).normalize(), 0, 6.5);
        if (!ray.intersectObjects(solid).length) gaps++;
      }
    }
    expect(gaps).toBe(0);
  });

  it('v Ultra skryje jen běžné klenby a pilíře a po návratu je obnoví', () => {
    const mesh = bridges.landmarkBatch.mesh, before = Float32Array.from(mesh.geometry.attributes.position.array);
    bridges.showBody('legii', false);
    let moved = 0, outside = 0;
    const p = mesh.geometry.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) if (p[i] !== before[i] || p[i + 1] !== before[i + 1]) {
      moved++;
      const x = before[i] - body.origin[0], z = before[i + 2] - body.origin[1], s = x * ux + z * uz, o = x * uz - z * ux;
      if (s < -4 || s > 349 || Math.abs(o) > 11) outside++;
    }
    expect(moved).toBeGreaterThan(500);
    expect(outside).toBe(0);
    bridges.showBody('legii', true);
    expect(p.every((v, i) => v === before[i])).toBe(true);
  });
});
