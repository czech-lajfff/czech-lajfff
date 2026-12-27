import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { Box3, BufferGeometry, Frustum, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fantaStation } from '../../src/world/ultra/landmarks/fanta';
import { Mason, unpack, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { Hands, sortRuns, visibleRange } from '../../src/world/ultra/landmarks/runs';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { fineReach } from '../../src/world/ultra/landmarks/landmarkField';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';
import { TOWERS } from '../../src/world/landmarkRules';

const raw = inflateSync(readFileSync(new URL('../../public/models/ultra/sochy-divadlo.bin', import.meta.url)));
const m = new Mason(3); fantaStation(m, parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer));
const model = m.pack(), site = TOWERS.find((t) => t.key === 'fantaStation')!, world = new Matrix4().makeRotationY(-site.a!).setPosition(site.c[0], 0, site.c[1]);
const triangles = (g: PackedGeometry) => { const o: string[] = []; for (let i = 0; i < g.index.length; i += 3) o.push(`${g.index[i]},${g.index[i + 1]},${g.index[i + 2]}`); return o.sort(); };
const before = triangles(model.fine!), runs = { base: sortRuns(model.base!, MODELS.fantaStation.runs!), fine: sortRuns(model.fine!, MODELS.fantaStation.runs!) };
const FINE_REACH = fineReach('fantaStation');
const box = (g: PackedGeometry) => new Box3().setFromArray(g.position);
/** kamery snímků pro posouzení (výšky nad patou budovy): trojúhelníky hlavního průchodu z pevné kamery, s drobnou výzdobou */
function drawn(eye: [number, number, number], target: [number, number, number], fov: number): number {
  const c = new PerspectiveCamera(fov, 16 / 9, 0.1, 5000); c.position.set(...eye); c.lookAt(...target); c.updateMatrixWorld();
  const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).multiply(world));
  return (['base', 'fine'] as const).reduce((s, k) => s + visibleRange(runs[k], box(model[k]!), view, c.position.clone().applyMatrix4(world.clone().invert()).x, k === 'fine' ? FINE_REACH : Infinity)[1] / 3, 0);
}

describe('kreslení dlouhé památky po pásech', () => {
  it('srovnání nezmění žádný trojúhelník a pásy pokryjí celou geometrii', () => {
    expect(triangles(model.fine!)).toEqual(before);
    expect(runs.base.start.at(-1)).toBe(model.base!.index.length);
    for (const k of ['base', 'fine'] as const) { const g = model[k]!, r = runs[k]; for (let c = 0; c < r.lo.length; c++) for (let i = r.start[c]; i < r.start[c + 1]; i++) { const x = g.position[g.index[i] * 3]; if (x < r.lo[c] || x > r.hi[c]) throw new Error(`${k} ${c}: ${x}`); } }
  });
  it('každý trojúhelník v záběru je v kresleném rozsahu', () => {
    const c = new PerspectiveCamera(40, 16 / 9, 0.1, 500); c.position.set(968.5, 2, 480.5); c.lookAt(1010, 10, 450); c.updateMatrixWorld();
    const p = new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).multiply(world), view = new Frustum().setFromProjectionMatrix(p), g = model.fine!, [a, n] = visibleRange(runs.fine, box(g), view), v = new Vector3();
    expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(g.index.length);
    for (let i = 0; i < g.index.length; i++) if ((i < a || i >= a + n) && view.containsPoint(v.fromArray(g.position, g.index[i] * 3))) throw new Error(`vrchol ${i} v záběru se nekreslí`);
  });
  it('drobná výzdoba končí v dosahu podél památky, hmota zůstane celá', () => {
    const c = new PerspectiveCamera(100, 16 / 9, 0.1, 5000); c.position.set(-125, 3, -15); c.lookAt(100, 10, 0); c.updateMatrixWorld();
    const f = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)), g = model.fine!, all = visibleRange(runs.fine, box(g), f), [a, n] = visibleRange(runs.fine, box(g), f, -125, 60);
    expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(all[1]);
    for (let i = 0; i < g.index.length; i++) if (i < a || i >= a + n) {
      const x = g.position[g.index[i] * 3];
      if (!(x > -125 + 55)) expect.fail(`vrchol ${i} mimo výsek, x = ${x}`);
    }
  });
  it('zblízka přidá Fantova budova nejvýš asi 150 tisíc trojúhelníků', () => {
    const near = { chodec: drawn([968.5, 1.7, 480.5], [990.5, 12, 473.5], 72), celek: drawn([943.6, 19, 463.8], [990, 17, 474.4], 56), detail: drawn([969, 18, 457], [994.4, 19, 464.4], 52) };
    console.log('Fantova budova v záběru', near, 'celkem', model.triangles);
    for (const n of Object.values(near)) expect(n).toBeLessThan(150_000);
  });
  it('ručičky ukazují čas stejně jako samostatné díly', () => {
    const parts = model.parts.map((p) => ({ ...p, matrix: new Matrix4().fromArray(p.matrix) })), h = new Hands(parts, (p) => new Mesh(unpack(p) as BufferGeometry)), v = new Vector3(), w = new Vector3();
    expect(parts).toHaveLength(20);
    h.set(15.5); const q = h.mesh.geometry.getAttribute('position'); let n = 0;
    for (const p of parts) { const r = new Matrix4().makeRotationZ(-(p.name.startsWith('hour') ? 15.5 / 12 : 0.5) * Math.PI * 2).premultiply(p.matrix); for (let i = 0; i < p.geometry.position.length / 3; i++, n++) expect(v.fromBufferAttribute(q, n).distanceTo(w.fromArray(p.geometry.position, i * 3).applyMatrix4(r))).toBeLessThan(1e-3); }
  });
});
