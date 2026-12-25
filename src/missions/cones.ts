import { CylinderGeometry, InstancedMesh, Matrix4, MeshStandardMaterial } from 'three';
import { ColorGeo } from '../vehicles/colorGeo';
import { applyLampLight } from '../world/lampLight';
import type { Point } from './MissionRunner';

/** Výstražné kužely 50 cm s bílými pruhy a těžkou patkou, všechny jedním voláním kreslení. */
export function makeCones(count: number, name: string): InstancedMesh {
  const g = new ColorGeo();
  g.box(0.36, 0.035, 0.36, 0, 0.018, 0, '#25272a');
  const band = (y0: number, y1: number, color: string) => {
    const r = (q: number) => 0.13 * (1 - q / 0.56);
    const part = new CylinderGeometry(r(y1), r(y0), y1 - y0, 12, 1, y1 < 0.48);
    part.deleteAttribute('uv');
    g.add(part.translate(0, (y0 + y1) / 2 + 0.035, 0), color);
  };
  band(0, 0.14, '#f0501c'); band(0.14, 0.23, '#f2f0ea'); band(0.23, 0.33, '#f0501c'); band(0.33, 0.41, '#f2f0ea'); band(0.41, 0.48, '#f0501c');
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  applyLampLight(material, 'object');
  const mesh = new InstancedMesh(g.build(), material, count);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.count = 0;
  return mesh;
}

export function placeCones(mesh: InstancedMesh, points: readonly Point[], ground: (x: number, z: number) => number): void {
  const m = new Matrix4();
  points.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, ground(p.x, p.z), p.z)));
  mesh.count = points.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

/** Řady napříč uzavřenou ulicí po obou stranách zásahu; řada, ve které stojí vůz, se vynechá. */
export function closureCones(at: (s: number) => Point & { h: number }, length: number, middle: number, width: number, keepOff: Point): Point[] {
  const rows = [Math.max(4, middle - 28), Math.min(length - 4, middle + 28)];
  return rows.flatMap(s => {
    const p = at(s);
    if (Math.abs(s - middle) < 8 || Math.hypot(p.x - keepOff.x, p.z - keepOff.z) < 8) return [];
    return [-1, -1 / 3, 1 / 3, 1].map(k => {
      const off = k * Math.max(1, width / 2 - 0.5);
      return { x: p.x + Math.cos(p.h) * off, z: p.z - Math.sin(p.h) * off };
    });
  });
}

export function disposeCones(mesh: InstancedMesh): void {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  (mesh.material as MeshStandardMaterial).dispose();
  mesh.dispose();
}
