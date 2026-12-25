// Čelenka: pruh pružného úpletu napnutý přes čelo a vlasy. Obvod vychází ze skutečné hlavy a účesu téhož člověka, takže nikde
// neodstává; prohlubně (spánky, místo za ušima) přepne rovně jako látka.
import * as THREE from 'three';
import type { UltraPart } from './ultraAssets';
import type { HeadFit } from './ultraGear';
import { Surface } from './ultraGuard';

export type BandKind = 'headband' | 'sweatband';
/** střed pruhu nad okem vpředu, o kolik je vzadu níž, poloviční výška vpředu a nad ušima, tloušťka (m) */
const SHAPE: Record<BandKind, { front: number; drop: number; half: number; wide: number; thick: number }> = {
  headband: { front: 0.062, drop: 0.05, half: 0.023, wide: 0.034, thick: 0.004 },
  sweatband: { front: 0.066, drop: 0.018, half: 0.0125, wide: 0.0125, thick: 0.0022 },
};
const TAU = Math.PI * 2, AROUND = 96;
/** průřez shora dolů: [místo na výšku −1 až 1, odstup od hlavy: 0 = pod povrchem, 1 = celá tloušťka] */
const PROFILE: readonly (readonly [number, number])[] = [[0.93, -0.8], [1, 0.45], [0.8, 0.9], [0.3, 1], [-0.3, 1], [-0.8, 0.9], [-1, 0.45], [-0.93, -0.8]];
/** vlasy dál od kůže už pruh nesvírá; u stažených vlasů pod něj nepatří ani kořen culíku */
const HAIR = 0.035, TIED = 0.016;
/** v kolika výškách pruhu se hlava měří */
const LEVELS = 9;

/** pruh jako rovina pro shader vlasů: výška středu v `z`, sklon, `z` čela a poloviční výška */
export function bandPlane(kind: BandKind, f: HeadFit): THREE.Vector4 {
  const s = SHAPE[kind];
  return new THREE.Vector4(f.eye + s.front, s.drop / (2 * f.rz), f.z + f.rz, s.wide);
}

/** poloměry konvexního obalu v týchž směrech */
export function tighten(radii: readonly number[]): number[] {
  const n = radii.length, at = radii.map((r, i) => [Math.sin(i / n * TAU) * r, Math.cos(i / n * TAU) * r]);
  return radii.map((r, i) => {
    const sx = Math.sin(i / n * TAU), sz = Math.cos(i / n * TAU);
    let best = r;
    // nejvzdálenější spojnice dvou bodů po obou stranách směru
    for (let a = 1; a < n / 2; a++) for (let b = 1; a + b < n / 2; b++) {
      const p = at[(i + a) % n], q = at[(i + n - b) % n], ex = q[0] - p[0], ez = q[1] - p[1], det = sx * ez - sz * ex;
      if (Math.abs(det) > 1e-9) best = Math.max(best, (p[0] * ez - p[1] * ex) / det);
    }
    return best;
  });
}

/** síť čelenky vůči kosti hlavy `offset`; `uv.x` = podíl obvodu, `uv.y` = výška v metrech; `tied` = culík nebo drdol */
export function* bandSteps(kind: BandKind, f: HeadFit, skin: UltraPart, hair: UltraPart | undefined, offset: readonly number[], tied: boolean): Generator<void, THREE.BufferGeometry> {
  const { front, drop, half, wide, thick } = SHAPE[kind], head = new Surface().add(skin, 0), locks = hair && new Surface().add(hair, 0);
  const rows = PROFILE.length, r: number[][] = [], y = (az: number, up: number) => {
    const c = Math.cos(az);
    return f.eye + front - drop * (1 - c) / 2 + up * (half + (wide - half) * THREE.MathUtils.smoothstep(-c, -0.85, -0.1));
  };
  const raw: number[][] = [];
  for (let l = 0; l < LEVELS; l++) {
    raw.push(Array.from({ length: AROUND }, (_, i) => {
      const az = i / AROUND * TAU, dx = Math.sin(az), dz = Math.cos(az), h = y(az, 1 - 2 * l / (LEVELS - 1)), bare = head.far(0, h, f.z, dx, 0, dz, 0.2, f.rx);
      return locks ? Math.max(bare, locks.far(0, h, f.z, dx, 0, dz, bare + (tied ? TIED : HAIR))) : bare;
    }));
    yield;
  }
  // látka leží na nejvyšším místě v okolí: ofina ani boltec pod ní nevykouknou mezi měřenými výškami
  for (let l = 0; l < LEVELS; l++) { r.push(tighten(raw[l].map((v, i) => Math.max(v, raw[Math.max(0, l - 1)][i], raw[Math.min(LEVELS - 1, l + 1)][i])))); yield; }
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= AROUND; i++) for (let j = 0; j < rows; j++) {
    const az = i / AROUND * TAU, q = i % AROUND, [up, out] = PROFILE[j], l = (1 - up) / 2 * (LEVELS - 1), k = Math.min(LEVELS - 2, Math.floor(l)), t = l - k;
    const wideAt = r[k][q] * (1 - t) + r[k + 1][q] * t + 0.0012 + thick * out, h = y(az, up);
    pos.push(Math.sin(az) * wideAt - offset[0], h - offset[1], f.z + Math.cos(az) * wideAt - offset[2]);
    uv.push(i / AROUND, h);
    if (i && j) { const a = (i - 1) * rows + j - 1; idx.push(a, a + 1, a + rows, a + rows, a + 1, a + rows + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // spoj na čele: krajní sloupce mají společnou normálu
  const n = g.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j < rows; j++) { const e = AROUND * rows + j; a.fromBufferAttribute(n, j).add(b.fromBufferAttribute(n, e)).normalize(); n.setXYZ(j, a.x, a.y, a.z); n.setXYZ(e, a.x, a.y, a.z); }
  return g;
}
