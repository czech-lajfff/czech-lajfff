// Stavebnice podrobných dílů s barvami vrcholů pro Ultra: tenké desky s otvory, trubky a zaoblené kvádry.
import * as THREE from 'three';
import { ColorGeo } from '../colorGeo';

export type P2 = readonly [number, number];
export type P3 = readonly [number, number, number];

/** uzavřený obrys se zaoblenými rohy */
export function roundPath<T extends THREE.Path>(out: T, pts: readonly P2[], r: number): T {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), q = Math.min(r, la / 2, lb / 2);
    const from: P2 = [p[0] + (a[0] - p[0]) / la * q, p[1] + (a[1] - p[1]) / la * q], to: P2 = [p[0] + (b[0] - p[0]) / lb * q, p[1] + (b[1] - p[1]) / lb * q];
    if (i) out.lineTo(...from); else out.moveTo(...from);
    if (q > 0.001) out.quadraticCurveTo(p[0], p[1], to[0], to[1]);
  }
  out.closePath();
  return out;
}
export const rect = (a: number, b: number, c: number, d: number): P2[] => [[a, c], [b, c], [b, d], [a, d]];

export class FineGeo extends ColorGeo {
  put(g: THREE.BufferGeometry, color: string): this { g.deleteAttribute('uv'); return this.add(g, color); }
  /** trubka mezi dvěma body */
  rod(a: P3, b: P3, r: number, color: string, seg = 10): this {
    const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from), g = new THREE.CylinderGeometry(r, r, dir.length(), seg, 1);
    g.applyMatrix4(new THREE.Matrix4().compose(from.addScaledVector(dir, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()), new THREE.Vector3(1, 1, 1)));
    return this.put(g, color);
  }
  /** svislá deska s otvory v rovině boku (z, y), vnější líc na `x` */
  wall(shape: THREE.Shape, x: number, side: number, depth: number, color: string): this {
    const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 6 });
    g.rotateY(-Math.PI / 2); // tvar (z, y), tloušťka do −x
    return this.put(g.translate(side > 0 ? x - 0.006 : -x + depth - 0.006, 0, 0), color);
  }
  /** deska čela v rovině (x, y) */
  end(shape: THREE.Shape, z: number, depth: number, color: string): this {
    const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 0.024, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 8 });
    return this.put(g.translate(0, 0, z - depth / 2 + 0.012), color);
  }
  /** kvádr se zaoblenými hranami, volitelně skloněný kolem x a natočený kolem y */
  slab(w: number, h: number, d: number, r: number, x: number, y: number, z: number, color: string, rx = 0, ry = 0): this {
    const b = Math.min(0.01, w / 4, h / 4, d / 4), s = roundPath(new THREE.Shape(), rect(-w / 2 + b, w / 2 - b, -h / 2 + b, h / 2 - b), r);
    const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 5 }).translate(0, 0, -d / 2 + b);
    return this.put(g.rotateX(rx).rotateY(ry).translate(x, y, z), color);
  }
}
