import * as THREE from 'three';
import { shadowDepth } from '../world/colorBatch';
import { BONE } from './avatarPose';

// Popruhy a výstroj obepnuté kolem skutečné sítě postavy: jednoduché i podrobné (Ultra). Každý bod se položí paprskem na
// povrch oděvu v klidové póze a převezme jeho váhy kostí, takže se výstroj ohýbá s tělem. Jeden mesh.

type V3 = readonly [number, number, number];
/** Bod popruhu: vnitřní bod těla, směr ven, kterým se hledá povrch. */
export interface StrapPoint { from: V3; out: V3 }

export const TORSO: ReadonlySet<number> = new Set([BONE.PELVIS, BONE.SPINE, BONE.CHEST]);
export const HEAD: ReadonlySet<number> = new Set([BONE.HEAD]);
const REACH = 0.6, STEP = 0.022, ROW = 0.03;
const SKIP = /^ultra-(hair|eyes|brows|lashes|beard|scarf)|^body-gear/;

interface Hit { t: number; index: number[]; weight: number[] }

/** Trojúhelníky viditelných sítí postavy v klidové póze a kost, ke které patří. */
export class BodySurface {
  readonly mesh: THREE.SkinnedMesh;
  private readonly tri: number[] = [];
  private readonly bone: number[] = [];
  private readonly skin: { index: number[]; weight: number[] }[] = [];
  private readonly corner: number[] = [];
  /** Trojúhelníky podle výškových pásů, aby paprsek neprocházel celou podrobnou postavu. */
  private readonly rows = new Map<number, number[]>();

  constructor(root: THREE.Object3D) {
    const meshes: THREE.SkinnedMesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && m.layers.mask !== 0 && !SKIP.test(m.name)) meshes.push(m);
    });
    if (!meshes.length) throw new Error('postava nemá síť');
    this.mesh = meshes[0];
    for (const m of meshes) this.add(m);
  }

  private add(mesh: THREE.SkinnedMesh): void {
    const g = mesh.geometry, p = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), ix = g.index, bones = mesh.skeleton.bones;
    // podrobná kostra má navíc prsty a zápěstí: patří k nejbližší kosti ze základních čtrnácti
    const base = bones.map((b) => { let o: THREE.Object3D | null = b; while (o) { const i = bones.indexOf(o as THREE.Bone); if (i >= 0 && i < 14) return i; o = o.parent; } return -1; });
    const first = this.skin.length, owner: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const index = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], weight = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
      this.skin.push({ index, weight });
      owner.push(base[index[weight.indexOf(Math.max(...weight))]] ?? -1);
    }
    for (let i = 0, n = ix ? ix.count : p.count; i < n; i += 3) {
      const v = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k));
      for (const k of v) this.tri.push(p.getX(k), p.getY(k), p.getZ(k));
      this.corner.push(first + v[0], first + v[1], first + v[2]);
      const n = this.bone.push(owner[v[0]]) - 1, y = v.map((k) => p.getY(k));
      for (let r = Math.floor(Math.min(...y) / ROW), end = Math.floor(Math.max(...y) / ROW); r <= end; r++) { const list = this.rows.get(r); if (list) list.push(n); else this.rows.set(r, [n]); }
    }
  }

  /** Nejvyšší bod vybraných částí těla: podrobné postavy nemají výšku jednoduché. */
  top(parts: ReadonlySet<number>): number {
    let y = 0;
    this.bone.forEach((b, n) => { if (parts.has(b)) y = Math.max(y, this.tri[n * 9 + 1], this.tri[n * 9 + 4], this.tri[n * 9 + 7]); });
    return y;
  }

  /** Nejvzdálenější povrch od bodu `from` ve směru `out` (jednotkový), jen na vybraných částech těla. */
  hit(from: V3, out: V3, parts: ReadonlySet<number>): Hit | null {
    const t = this.tri, [ox, oy, oz] = from, [dx, dy, dz] = out, y0 = Math.min(oy, oy + dy * REACH), y1 = Math.max(oy, oy + dy * REACH);
    let best = 0, tri = -1, bu = 0, bv = 0;
    for (let r = Math.floor(y0 / ROW), end = Math.floor(y1 / ROW); r <= end; r++) for (const n of this.rows.get(r) ?? []) {
      if (!parts.has(this.bone[n])) continue;
      const i = n * 9;
      const ay = t[i + 1], by = t[i + 4], cy = t[i + 7];
      if ((ay < y0 && by < y0 && cy < y0) || (ay > y1 && by > y1 && cy > y1)) continue;
      const ax = t[i], az = t[i + 2], e1x = t[i + 3] - ax, e1y = by - ay, e1z = t[i + 5] - az, e2x = t[i + 6] - ax, e2y = cy - ay, e2z = t[i + 8] - az;
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const at = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (at > best && at <= REACH) { best = at; tri = n; bu = u; bv = v; }
    }
    if (tri < 0) return null;
    // váhy se míchají podle polohy v trojúhelníku: u jednoduché postavy sahá jeden trojúhelník od kyčle ke kolenu
    const sum = new Map<number, number>();
    [1 - bu - bv, bu, bv].forEach((w, k) => { const s = this.skin[this.corner[tri * 3 + k]]; s.index.forEach((bone, q) => { if (s.weight[q] * w > 0) sum.set(bone, (sum.get(bone) ?? 0) + s.weight[q] * w); }); });
    const top = [...sum].sort((p, q) => q[1] - p[1]).slice(0, 4), total = top.reduce((q, e) => q + e[1], 0) || 1;
    while (top.length < 4) top.push([0, 0]);
    return { t: best, index: top.map((e) => e[0]), weight: top.map((e) => e[1] / total) };
  }
}

const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const mix = (a: V3, b: V3, w: number): V3 => [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
const along = (a: V3, d: V3, t: number): V3 => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];

/** Body kolem svislé osy v `cx`: úhel 0 je vpředu, výška podle úhlu. Celý kruh se uzavírá v `strap`. */
export const loopPoints = (cx: number, y: (a: number) => number, from = 0, to = Math.PI * 2, n = 12): StrapPoint[] =>
  Array.from({ length: n + (to - from < Math.PI * 2 ? 1 : 0) }, (_, i) => { const a = from + (to - from) * i / n; return { from: [cx, y(a), 0], out: [Math.sin(a), 0, Math.cos(a)] }; });

/** Skládá popruhy a pevné kusy do jedné kostrou ohýbané sítě. */
export class BodyGear {
  private readonly p: number[] = [];
  private readonly c: number[] = [];
  private readonly si: number[] = [];
  private readonly sw: number[] = [];
  private readonly i: number[] = [];

  constructor(readonly body: BodySurface) {}

  /** počet dosavadních vrcholů: pořadí prvního vrcholu dalšího kusu */
  get count(): number { return this.p.length / 3; }

  private vertex(at: V3, color: THREE.Color, skin: { index: number[]; weight: number[] }): number {
    this.p.push(...at); this.c.push(color.r, color.g, color.b); this.si.push(...skin.index); this.sw.push(...skin.weight);
    return this.p.length / 3 - 1;
  }

  /**
   * Popruh šířky `width` přes dané body. Prohlubně přemostí jako napnutý pás. Vrací středy na povrchu (pro přezky a madla).
   */
  strap(points: readonly StrapPoint[], width: number, color: THREE.ColorRepresentation, o: { parts?: ReadonlySet<number>; closed?: boolean; thick?: number; taut?: number } = {}): V3[] {
    const { parts = TORSO, closed = false, thick = 0.006, taut = 6 } = o, k = new THREE.Color(color), row: { from: V3; out: V3; hit: Hit }[] = [];
    const pts = closed ? [...points, points[0]] : points;
    // rovnoměrné vzorky podle odhadnuté délky na povrchu
    for (let s = 0; s + 1 < pts.length; s++) {
      const a = pts[s], b = pts[s + 1], ha = this.body.hit(a.from, unit(a.out), parts), hb = this.body.hit(b.from, unit(b.out), parts);
      const pa = along(a.from, unit(a.out), ha?.t ?? 0.12), pb = along(b.from, unit(b.out), hb?.t ?? 0.12);
      const n = Math.max(1, Math.ceil(Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) / STEP));
      for (let j = 0; j < n + (s + 2 === pts.length && !closed ? 1 : 0); j++) {
        const from = mix(a.from, b.from, j / n), out = unit(mix(unit(a.out), unit(b.out), j / n)), hit = this.body.hit(from, out, parts);
        if (hit) row.push({ from, out, hit });
      }
    }
    const n = row.length;
    if (n < 2) return [];
    const at = (j: number): number => (closed ? (j + n) % n : Math.max(0, Math.min(n - 1, j)));
    let mid = row.map((r) => along(r.from, r.out, r.hit.t));
    for (let pass = 0; pass < taut; pass++) mid = mid.map((m, j) => {
      const a = mid[at(j - 1)], b = mid[at(j + 1)], d = row[j].out, up = ((a[0] + b[0]) / 2 - m[0]) * d[0] + ((a[1] + b[1]) / 2 - m[1]) * d[1] + ((a[2] + b[2]) / 2 - m[2]) * d[2];
      return up > 0 ? along(m, d, up) : m;
    });
    const rings = row.map((r, j) => {
      const a = mid[at(j - 1)], b = mid[at(j + 1)], t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), d = r.out;
      const side = unit([t[1] * d[2] - t[2] * d[1], t[2] * d[0] - t[0] * d[2], t[0] * d[1] - t[1] * d[0]]);
      const edge = (s: number): [V3, V3] => {
        const from = along(r.from, side, s * width / 2), hit = this.body.hit(from, d, parts);
        const base = along(mid[j], side, s * width / 2), rel = (hit ? (from[0] + d[0] * hit.t - base[0]) * d[0] + (from[1] + d[1] * hit.t - base[1]) * d[1] + (from[2] + d[2] * hit.t - base[2]) * d[2] : 0);
        const lift = Math.max(-0.012, Math.min(0.03, rel));
        return [along(base, d, lift - 0.004), along(base, d, lift + thick)];
      };
      const [li, lo] = edge(-1), [ri, ro] = edge(1);
      return [li, lo, ro, ri].map((v) => this.vertex(v, k, r.hit));
    });
    for (let j = 0; j + (closed ? 0 : 1) < n; j++) {
      const a = rings[j], b = rings[at(j + 1)];
      for (let e = 0; e < 3; e++) this.i.push(a[e], b[e], a[e + 1], a[e + 1], b[e], b[e + 1]);
    }
    return mid;
  }

  /** Mřížka bodů; každá řada má váhy podle povrchu těla v bodě `skin(v)`. */
  sheet(cols: number, rows: number, color: THREE.ColorRepresentation, at: (u: number, v: number) => V3, skin: (v: number) => Hit): void {
    const k = new THREE.Color(color), grid: number[][] = [];
    for (let r = 0; r <= rows; r++) { const s = skin(r / rows); grid.push(Array.from({ length: cols + 1 }, (_, q) => this.vertex(at(q / cols, r / rows), k, s))); }
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) this.i.push(grid[r][q], grid[r + 1][q], grid[r][q + 1], grid[r][q + 1], grid[r + 1][q], grid[r + 1][q + 1]);
  }

  /** Pevný kus (madlo, přezka) v klidové poloze, který drží na těle v místě `hold`. */
  solid(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, at: V3, hold: Hit | null): void {
    const k = new THREE.Color(color), p = g.getAttribute('position'), ix = g.index, base = this.p.length / 3, skin = hold ?? { index: [BONE.CHEST, 0, 0, 0], weight: [1, 0, 0, 0] };
    for (let i = 0; i < p.count; i++) this.vertex([p.getX(i) + at[0], p.getY(i) + at[1], p.getZ(i) + at[2]], k, skin);
    for (let i = 0, n = ix ? ix.count : p.count; i < n; i++) this.i.push(base + (ix ? ix.getX(i) : i));
    g.dispose();
  }

  /** Hotový mesh na kostře postavy; volající ho přidá vedle její sítě a uvolní přes `dropGear`. */
  build(): THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
    const g = new THREE.BufferGeometry(), src = this.body.mesh;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.i);
    g.computeVertexNormals();
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }));
    mesh.name = 'body-gear';
    mesh.bind(src.skeleton, src.bindMatrix.clone());
    mesh.boundingSphere = src.boundingSphere?.clone() ?? null;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDepthMaterial = shadowDepth.skinned;
    return mesh;
  }
}

export function dropGear(mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>): void {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  mesh.material.dispose();
}
