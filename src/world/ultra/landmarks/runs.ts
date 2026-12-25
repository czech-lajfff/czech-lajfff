// Dlouhá památka se kreslí jen v úseku, který je v záběru: trojúhelníky jsou srovnané podél osy x po pásech a jeden draw call
// vybere souvislý rozsah pásů. Ručičky všech hodin památky tvoří jedinou geometrii.
import * as THREE from 'three';
import type { PackedGeometry } from './mason';

/** pásy podél x: pořadí prvního indexu každého pásu (o jeden víc než pásů) a skutečný rozsah jeho trojúhelníků v x */
export interface Runs { start: Uint32Array; lo: Float32Array; hi: Float32Array }

/** srovná trojúhelníky do pásů šířky `step` podle těžiště; vzhled ani počet se nemění */
export function sortRuns(g: PackedGeometry, step: number): Runs {
  const { index, position: p } = g, n = index.length / 3, X = (i: number) => p[index[i] * 3], mid = new Float32Array(n);
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < n; i++) { const x = mid[i] = (X(i * 3) + X(i * 3 + 1) + X(i * 3 + 2)) / 3; x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const cells = Math.floor((x1 - x0) / step) + 1, start = new Uint32Array(cells + 1), lo = new Float32Array(cells).fill(Infinity), hi = new Float32Array(cells).fill(-Infinity), out = index.slice();
  const cell = (i: number) => Math.min(cells - 1, Math.floor((mid[i] - x0) / step));
  for (let i = 0; i < n; i++) { const c = cell(i); start[c + 1] += 3; for (let k = 0; k < 3; k++) { lo[c] = Math.min(lo[c], X(i * 3 + k)); hi[c] = Math.max(hi[c], X(i * 3 + k)); } }
  for (let i = 0; i < cells; i++) start[i + 1] += start[i];
  const next = start.slice();
  for (let i = 0; i < n; i++) { const c = cell(i); for (let k = 0; k < 3; k++) out[next[c]++] = index[i * 3 + k]; }
  g.index = out;
  return { start, lo, hi };
}

/** souvislý rozsah indexů [začátek, počet] všech pásů, které zasahují do záběru (`view` v rámci památky) a leží podél x do `reach` metrů od oka */
export function visibleRange(r: Runs, box: THREE.Box3, view: THREE.Frustum, eye = 0, reach = Infinity): [number, number] {
  let a = -1, b = -1;
  for (let i = 0; i < r.lo.length; i++) {
    if (r.start[i] === r.start[i + 1] || r.lo[i] - eye > reach || eye - r.hi[i] > reach) continue;
    _b.copy(box); _b.min.x = r.lo[i]; _b.max.x = r.hi[i];
    if (view.intersectsBox(_b)) { if (a < 0) a = i; b = i; }
  }
  return a < 0 ? [0, 0] : [r.start[a], r.start[b + 1] - r.start[a]];
}
const _b = new THREE.Box3(), _p = new THREE.Vector3(), _f = new THREE.Frustum(), _m = new THREE.Matrix4();

/** Hlavní průchod kreslí jen pásy v záběru (drobnou výzdobu do `reach` metrů podél památky), stínový celou památku: stín může do záběru padat z boku. */
export function cullRuns(mesh: THREE.Mesh, runs: Runs, reach = Infinity): void {
  const g = mesh.geometry;
  g.computeBoundingBox();
  mesh.onBeforeRender = (_r, _s, camera) => {
    _f.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld), camera.coordinateSystem, camera.reversedDepth);
    g.setDrawRange(...visibleRange(runs, g.boundingBox!, _f, mesh.worldToLocal(_p.setFromMatrixPosition(camera.matrixWorld)).x, reach));
  };
  mesh.onBeforeShadow = () => { g.setDrawRange(0, Infinity); };
}

/** ručičky hodin: hodinová a minutová kolem vlastní osy z, natočené přepisem vrcholů při změně času; `…Vlevo` jdou opačně (hebrejské hodiny) */
export class Hands {
  readonly mesh: THREE.Mesh;
  private shown = NaN;
  private readonly rest: Float32Array;
  constructor(private readonly parts: { name: string; matrix: THREE.Matrix4; geometry: PackedGeometry }[], make: (p: PackedGeometry) => THREE.Mesh) {
    const join = <T extends Float32Array | Int8Array | Uint8Array>(f: (g: PackedGeometry) => T): T => { const a = parts.map((p) => f(p.geometry)), o = new (a[0].constructor as new (n: number) => T)(a.reduce((s, x) => s + x.length, 0)); let k = 0; for (const x of a) { o.set(x, k); k += x.length; } return o; };
    this.rest = join((g) => g.position);
    const index: number[] = [], normal = join((g) => g.normal), v = new THREE.Vector3(), m = new THREE.Matrix3();
    let n = 0;
    for (const p of parts) {
      m.getNormalMatrix(p.matrix);
      // ručička je plochá, otáčení kolem osy ciferníku její normálu nemění
      for (let i = 0; i < p.geometry.position.length / 3; i++) { v.fromArray(normal, (n + i) * 4).applyMatrix3(m).normalize().multiplyScalar(127).round(); normal[(n + i) * 4] = v.x; normal[(n + i) * 4 + 1] = v.y; normal[(n + i) * 4 + 2] = v.z; }
      for (const i of p.geometry.index) index.push(n + i);
      n += p.geometry.position.length / 3;
    }
    this.mesh = make({ position: this.rest.slice(), normal, color: join((g) => g.color), aSurf: join((g) => g.aSurf), aKind: join((g) => g.aKind), aTex: join((g) => g.aTex), index: Uint16Array.from(index) });
    this.set(0);
    this.mesh.geometry.computeBoundingSphere(); this.mesh.geometry.boundingSphere!.radius += 3;
  }
  /** denní čas v hodinách; přepíše se nejvýš jednou za deset sekund času simulace */
  set(hours: number): void {
    if (Math.abs(hours - this.shown) < 1 / 360) return;
    this.shown = hours;
    const p = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, v = new THREE.Vector3(), m = new THREE.Matrix4();
    let n = 0;
    for (const { name, matrix, geometry } of this.parts) {
      m.makeRotationZ((name.endsWith('Vlevo') ? 1 : -1) * (name.startsWith('hour') ? hours / 12 : hours % 1) * Math.PI * 2).premultiply(matrix);
      for (let i = 0; i < geometry.position.length / 3; i++, n++) { v.fromArray(this.rest, n * 3).applyMatrix4(m); p.setXYZ(n, v.x, v.y, v.z); }
    }
    p.needsUpdate = true;
  }
}
