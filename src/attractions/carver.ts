// Stavebnice vyřezávaných modelů pouti: hladké trubky podle průřezů, pásky kolem nich, plochy a hranoly v jedné
// indexované geometrii. Každý vrchol nese barvu a povrch `aFinish` (viz FINISH), materiál je v fairMaterial.ts.
import * as THREE from 'three';

export type V3 = readonly [number, number, number];
/** průřez trubky: střed a poloosy do strany (osa x) a kolmo k ní */
export interface Ring { at: V3; w: number; h: number }
export type Paint = string | ((x: number, y: number, z: number) => THREE.Color);

/** povrch: dřevo a látka, lak, zlacení, zrcadlo; od `bulb` výš žárovka, desetinná část je fáze běžícího světla */
export const FINISH = { matte: 0, lacquer: 0.5, gold: 1, mirror: 2, bulb: 3 } as const;

export interface TubeOpts { sides: number; paint: Paint; finish?: number; /** dílků mezi průřezy */ sub?: number; mirror?: boolean; flatEnd?: boolean; open?: boolean }

const v = (p: V3) => new THREE.Vector3(...p);

/** hladce prolnuté průřezy (Catmullova–Romova křivka), krajní zůstávají přesně */
export function smoothRings(rings: readonly Ring[], sub: number): Ring[] {
  if (sub <= 1) return [...rings];
  const out: Ring[] = [];
  for (let i = 0; i + 1 < rings.length; i++) for (let s = 0; s < sub; s++) out.push(ringAt(rings, i + s / sub));
  out.push(rings[rings.length - 1]);
  return out;
}

/** průřez v místě `t` (pořadí průřezu s desetinnou částí) */
export function ringAt(rings: readonly Ring[], t: number): Ring {
  const i = Math.min(Math.max(0, Math.floor(t)), rings.length - 2), f = t - i;
  const a = rings[Math.max(0, i - 1)], b = rings[i], c = rings[i + 1], d = rings[Math.min(rings.length - 1, i + 2)];
  const mix = (p: number, q: number, r: number, s: number) =>
    0.5 * (2 * q + (r - p) * f + (2 * p - 5 * q + 4 * r - s) * f * f + (3 * q - p - 3 * r + s) * f * f * f);
  const size = (p: number, q: number, r: number, s: number) => Math.max(Math.min(q, r) * 0.9, mix(p, q, r, s));
  return {
    at: [0, 1, 2].map((k) => mix(a.at[k], b.at[k], c.at[k], d.at[k])) as unknown as V3,
    w: size(a.w, b.w, c.w, d.w), h: size(a.h, b.h, c.h, d.h),
  };
}

/** osy průřezu `i`: do strany a nahoru (kolmo k ose trubky) */
function axes(rings: readonly Ring[], i: number): [THREE.Vector3, THREE.Vector3] {
  const t = v(rings[Math.min(rings.length - 1, i + 1)].at).sub(v(rings[Math.max(0, i - 1)].at)).normalize();
  const side = new THREE.Vector3(1, 0, 0).addScaledVector(t, -t.x);
  if (side.lengthSq() < 1e-4) side.set(0, 0, 1).addScaledVector(t, -t.z);
  side.normalize();
  return [side, new THREE.Vector3().crossVectors(t, side).normalize()];
}

export class Carver {
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private fin: number[] = [];
  private idx: number[] = [];

  get triangles(): number { return this.idx.length / 3; }

  /** přidá plochy s vlastními vrcholy; hladké normály se počítají jen uvnitř nich */
  mesh(points: readonly THREE.Vector3[], tris: readonly number[], paint: Paint, finish: number = FINISH.matte, flat = false): void {
    if (flat) {
      const own: THREE.Vector3[] = [];
      for (const i of tris) own.push(points[i]);
      this.mesh(own, own.map((_, i) => i), paint, finish);
      return;
    }
    const base = this.pos.length / 3, n = points.map(() => new THREE.Vector3());
    const e = new THREE.Vector3(), f = new THREE.Vector3();
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]];
      e.subVectors(points[b], points[a]).cross(f.subVectors(points[c], points[a]));
      n[a].add(e); n[b].add(e); n[c].add(e);
      this.idx.push(base + a, base + b, base + c);
    }
    const fixed = typeof paint === 'string' ? new THREE.Color(paint) : null;
    points.forEach((p, i) => {
      const c = fixed ?? (paint as (x: number, y: number, z: number) => THREE.Color)(p.x, p.y, p.z);
      n[i].normalize();
      this.pos.push(p.x, p.y, p.z); this.nrm.push(n[i].x, n[i].y, n[i].z); this.col.push(c.r, c.g, c.b); this.fin.push(finish);
    });
  }

  tube(source: readonly Ring[], o: TubeOpts): void {
    const rings = smoothRings(source, o.sub ?? 1), pts: THREE.Vector3[] = [], tris: number[] = [], n = o.sides, mx = o.mirror ? -1 : 1;
    rings.forEach((r, i) => {
      const [side, up] = axes(rings, i);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + Math.PI / 2;
        const p = v(r.at).addScaledVector(side, Math.cos(a) * r.w).addScaledVector(up, Math.sin(a) * r.h);
        p.x *= mx;
        pts.push(p);
      }
    });
    const tri = (a: number, b: number, c: number) => { if (o.mirror) tris.push(a, c, b); else tris.push(a, b, c); };
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) {
      const a = i * n + k, b = i * n + (k + 1) % n;
      tri(a, b, a + n); tri(b, b + n, a + n);
    }
    if (!o.open) for (const end of [0, rings.length - 1]) {
      const own = end > 0 && o.flatEnd, base = own ? pts.length : end * n;
      if (own) for (let k = 0; k < n; k++) pts.push(pts[end * n + k].clone());
      const mid = pts.length;
      pts.push(v(rings[end].at)); pts[mid].x *= mx;
      for (let k = 0; k < n; k++) { const a = base + k, b = base + (k + 1) % n; if (end) tri(a, b, mid); else tri(b, a, mid); }
    }
    this.mesh(pts, tris, o.paint, o.finish);
  }

  /** drát nebo provaz stálé tloušťky */
  wire(points: readonly V3[], r: number, o: Omit<TubeOpts, 'sides'> & { sides?: number }): void {
    this.tube(points.map((at) => ({ at, w: r, h: r })), { sides: 5, ...o });
  }

  /** pásek kolem trubky `source` od místa `t0` do `t1`, o `lift` nad jejím povrchem */
  band(source: readonly Ring[], t0: number, t1: number, lift: number, sides: number, paint: Paint, finish: number = FINISH.lacquer): void {
    // osy bere z okolí, aby úzký pásek držel sklon trubky
    const near = [t0 - 0.05, t0, t1, t1 + 0.05].map((t) => ringAt(source, Math.min(Math.max(0, t), source.length - 1)));
    const pts: THREE.Vector3[] = [], tris: number[] = [];
    const rows: [number, number][] = [[1, 0], [1, lift], [2, lift], [2, 0]];
    for (const [i, up] of rows) {
      const [side, normal] = axes(near, i), r = near[i];
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2 + Math.PI / 2;
        pts.push(v(r.at).addScaledVector(side, Math.cos(a) * (r.w + up)).addScaledVector(normal, Math.sin(a) * (r.h + up)));
      }
    }
    for (let i = 0; i < 3; i++) for (let k = 0; k < sides; k++) {
      const a = i * sides + k, b = i * sides + (k + 1) % sides;
      tris.push(a, b, a + sides, b, b + sides, a + sides);
    }
    this.mesh(pts, tris, paint, finish);
  }

  /** plocha `at(u, v)`, u a v od 0 do 1; `twoSided` přidá rub */
  patch(nu: number, nv: number, at: (u: number, v: number) => V3, paint: Paint, finish: number = FINISH.matte, twoSided = false): void {
    const pts: THREE.Vector3[] = [], tris: number[] = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) pts.push(v(at(i / nu, j / nv)));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j, b = a + nv + 1;
      tris.push(a, b, a + 1, b, b + 1, a + 1);
    }
    this.mesh(pts, tris, paint, finish);
    if (twoSided) { const back: number[] = []; for (let i = 0; i < tris.length; i += 3) back.push(tris[i], tris[i + 2], tris[i + 1]); this.mesh(pts, back, paint, finish); }
  }

  /** běžná geometrie three.js s vlastní maticí */
  solid(geo: THREE.BufferGeometry, m: THREE.Matrix4, paint: Paint, finish: number = FINISH.matte): void {
    const p = geo.attributes.position as THREE.BufferAttribute, points: THREE.Vector3[] = [];
    for (let i = 0; i < p.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m));
    this.mesh(points, geo.index ? Array.from(geo.index.array) : points.map((_, i) => i), paint, finish);
    geo.dispose();
  }

  /** hranol se středem v `at`, natočený kolem svislé osy */
  box(at: V3, size: V3, paint: Paint, finish: number = FINISH.matte, turn = 0, tilt = 0): void {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt, turn, 0, 'YXZ')).setPosition(...at);
    this.solid(new THREE.BoxGeometry(...size), m, paint, finish);
  }

  ball(at: V3, size: V3, paint: Paint, finish: number, w = 8, h = 6): void {
    this.solid(new THREE.SphereGeometry(1, w, h), new THREE.Matrix4().makeScale(...size).setPosition(...at), paint, finish);
  }

  /** osmistěnná žárovka se společnými vrcholy: normály míří od středu, takže ji shader může zvětšit celou */
  gem([x, y, z]: V3, r: number, paint: Paint, finish: number): void {
    const p = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([a, b, c]) => new THREE.Vector3(x + a * r, y + b * r, z + c * r));
    this.mesh(p, [2, 4, 0, 2, 0, 5, 2, 5, 1, 2, 1, 4, 3, 0, 4, 3, 5, 0, 3, 1, 5, 3, 4, 1], paint, finish);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aFinish', new THREE.Float32BufferAttribute(this.fin, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
