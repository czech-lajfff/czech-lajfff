import { BoxGeometry, Color, CylinderGeometry, SphereGeometry, type BufferGeometry } from 'three';
import type { MergeMesh } from './StreetFurniture';

const models = new Map<number, MergeMesh>();
const scarves = [0x9d3341, 0x254979, 0x377354, 0xae7630];

/** Tři různá těla, dvě/ tři koule, čepice nebo větve; stupně tání pouze mění výšku a průměr. */
export function snowmanModel(shape: number, scarf: number, tier: number, far: boolean): MergeMesh {
  const key = ((shape * scarves.length + scarf) * 4 + tier - 1) * 2 + Number(far);
  const old = models.get(key);
  if (old) return old;
  const pos: number[] = [], nrm: number[] = [], col: number[] = [];
  const scale = [0.62, 0.87, 1.15][shape], height = [0.24, 0.53, 0.78, 1][tier - 1];
  function add(g: BufferGeometry, color: number) {
    g.scale(scale * (0.72 + height * 0.28), scale * height, scale * (0.72 + height * 0.28));
    const a = g.getAttribute('position'), n = g.getAttribute('normal'), c = new Color(color), idx = g.getIndex();
    for (let i = 0; i < (idx?.count ?? a.count); i++) {
      const k = idx ? idx.getX(i) : i;
      pos.push(a.getX(k), a.getY(k), a.getZ(k));
      nrm.push(n.getX(k), n.getY(k), n.getZ(k));
      col.push(c.r, c.g, c.b);
    }
    g.dispose();
  }
  function sphere(r: number, y: number, color: number, x = 0, z = 0, sy = 1) {
    add(new SphereGeometry(r, far ? 6 : 10, far ? 4 : 7).scale(1, sy, 1).translate(x, y, z), color);
  }
  const head = shape === 0 ? 0.84 : 1.23;
  sphere(0.38, 0.29, 0xdde8ee, 0, 0, 0.87);
  if (shape !== 0) sphere(0.29, 0.79, 0xe9f0f3, -0.025, 0, 0.93);
  sphere(0.211, head, 0xf3f6f7);
  add(new CylinderGeometry(0.185, 0.205, 0.08, far ? 6 : 10).translate(0, head - 0.16, 0.01), scarves[scarf]);
  if (tier >= 2 && !far) {
    for (const x of [-0.072, 0.072]) sphere(0.029, head + 0.047, 0x342f30, x, 0.19);
    add(new CylinderGeometry(0.006, 0.044, 0.20, 6).rotateX(Math.PI / 2 + 0.12).translate(0, head, 0.29), 0xde721f);
    add(new BoxGeometry(0.095, 0.23, 0.035).rotateZ(-0.2).translate(0.12, head - 0.26, 0.15), scarves[scarf]);
    if (shape > 0) {
      for (const sign of [-1, 1]) add(new CylinderGeometry(0.009, 0.021, 0.35, 5)
        .rotateZ(sign * -0.95).rotateX(sign * 0.28).translate(sign * 0.39, 0.87, 0.015), 0x5d4434);
      for (const y of [0.73, 0.87]) sphere(0.03, y, 0x352e30, 0, 0.282);
    }
  }
  if (shape === 2 && tier >= 2) {
    add(new CylinderGeometry(0.165, 0.18, 0.135, 9).translate(0, head + 0.23, 0), 0x4a4948);
    add(new CylinderGeometry(0.23, 0.23, 0.025, 9).translate(0, head + 0.16, 0), 0x34383b);
  }
  const mesh = { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), verts: pos.length / 3 };
  models.set(key, mesh);
  return mesh;
}
