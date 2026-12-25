import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DoubleSide, MathUtils, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { BODIES } from '../../src/people/archetypes';
import { loadUltraBody } from '../../src/people/ultra/ultraAssets';

beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    const f = readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`);
    return this.parseAsync(new Uint8Array(f).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

/** nejnižší a vnější bod dílu ve svislé rovině pod úhlem `deg` od předku */
function lowest(mesh: Mesh, deg: number, from: number, to: number): number {
  const a = deg * MathUtils.DEG2RAD, out = new Vector3(Math.sin(a), 0, Math.cos(a)), ray = new Raycaster();
  let y = from;
  for (; y < to; y += 0.002) { ray.set(new Vector3(0, y, 0), out); ray.far = 0.24; if (ray.intersectObject(mesh).length) break; }
  return y;
}
const depth = (mesh: Mesh, deg: number, y: number): number => {
  const a = deg * MathUtils.DEG2RAD, ray = new Raycaster(new Vector3(0, y, 0), new Vector3(Math.sin(a), 0, Math.cos(a)), 0, 0.3), hit = ray.intersectObject(mesh);
  return hit.length ? hit[hit.length - 1].distance : 0;
};

describe('lem bundy na zádech', () => {
  for (const { id } of BODIES) it(`${id}: jde rovně bez zářezu a nohavice pod ním neprosvítají`, async () => {
    const body = await loadUltraBody(id), jacket = body.parts.get('jacket')!, material = new MeshBasicMaterial({ side: DoubleSide });
    const cloth = new Mesh(jacket.geometry, material), jeans = new Mesh(body.parts.get('jeans')!.geometry, material), hip = body.bones[1 + 0][1];
    const hem = [125, 135, 145, 155, 162, 168, 174, 179.5].map((a) => ({ a, y: lowest(cloth, a, hip - 0.35, hip + 0.2) }));
    const ys = hem.map((h) => h.y);
    expect(Math.max(...ys) - Math.min(...ys), JSON.stringify(hem)).toBeLessThan(0.012);
    for (let i = 1; i < ys.length; i++) expect(Math.abs(ys[i] - ys[i - 1])).toBeLessThan(0.007);
    for (const { a, y } of hem) for (const up of [0.004, 0.02, 0.04, 0.07]) expect(depth(cloth, a, y + up) - depth(jeans, a, y + up), `${a}° +${up}`).toBeGreaterThan(0.003);
  });
});
