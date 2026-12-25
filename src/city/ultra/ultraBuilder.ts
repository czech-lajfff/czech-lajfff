// Stavebnice podrobných předmětů Ultra: díly se skládají do jedné geometrie s jediným materiálem (ultraMaterials.ts).
import * as THREE from 'three';

/** povrch dílu: barva (sRGB), podíl kresby dřeva, drsnost, kovovost, vlastní svit */
export interface Surface { color: string; wood?: number; rough?: number; metal?: number; glow?: number }

/** prken na dlaždici textury prkna.webp, odsazení první spáry a délka dlaždice (m) */
const BOARDS = 13, SEAM = 0.0383, TILE = 1.9;

export function mulberry(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class UltraBuilder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly surf: number[] = [];
  readonly idx: number[] = [];
  rnd: () => number;
  private readonly c = new THREE.Color();
  private readonly v = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();

  /** `coarse` = tytéž díly s hrubými oblouky a bez sražených hran, pro stejný předmět o kus dál */
  constructor(seed = 1, readonly coarse = false) { this.rnd = mulberry(seed); }

  get triangles(): number { return this.idx.length / 3; }

  /** díly z `parts` losují vlastním generátorem, takže nezmění vzhled dílů po nich (jinak by při zavření stánku přeskočily šindele) */
  aside(seed: number, parts: () => void): void { const main = this.rnd; this.rnd = mulberry(seed); parts(); this.rnd = main; }

  /** přidá geometrii s maticí; `shade` násobí barvu podle místní polohy (zastínění), `uvAt` mění souřadnice textury */
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, s: Surface, shade?: (p: THREE.Vector3) => number, uvAt?: (i: number, p: THREE.Vector3, n: THREE.Vector3) => [number, number]): void {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), base = this.pos.length / 3, v = this.v, w = new THREE.Vector3();
    this.nm.getNormalMatrix(m);
    this.c.set(s.color);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); w.fromBufferAttribute(n, i);
      const uv = uvAt ? uvAt(i, v, w) : [0, 0];
      const k = shade ? shade(v) : 1;
      v.applyMatrix4(m); w.applyMatrix3(this.nm).normalize();
      this.pos.push(v.x, v.y, v.z); this.nor.push(w.x, w.y, w.z); this.uv.push(uv[0], uv[1]);
      this.col.push(this.c.r * k, this.c.g * k, this.c.b * k);
      this.surf.push(s.wood ?? 0, s.rough ?? 0.7, s.metal ?? 0, s.glow ?? 0);
    }
    const index = g.getIndex(), flip = m.determinant() < 0;
    const count = index ? index.count : p.count, at = (i: number) => base + (index ? index.getX(i) : i);
    for (let i = 0; i < count; i += 3) this.idx.push(at(i), at(i + (flip ? 2 : 1)), at(i + (flip ? 1 : 2)));
  }

  /**
   * Prkno: délka podél x, výška podél y, tloušťka podél z, střed v počátku matice. Každé má vlastní výřez textury,
   * nepatrně jiný odstín a sražené hrany.
   */
  board(m: THREE.Matrix4, len: number, height: number, thick: number, s: Surface, vary = 0.16): void {
    const r = this.rnd, row = Math.floor(r() * BOARDS), off = r(), tone = 1 + (r() - 0.5) * 2 * vary, e = Math.min(0.006, thick * 0.3, height * 0.2);
    // průřez se sraženými hranami
    const y = height / 2, z = thick / 2, ring: [number, number][] = this.coarse ? [[-y, z], [y, z], [y, -z], [-y, -z]] : [[-y + e, z], [y - e, z], [y, z - e], [y, -z + e], [y - e, -z], [-y + e, -z], [-y, -z + e], [-y, z - e]], sides = ring.length;
    const g = new THREE.BufferGeometry(), pos: number[] = [], nor: number[] = [], uvs: [number, number][] = [], idx: number[] = [];
    const vOf = (t: number) => 1 - (SEAM + (row + 0.06 + 0.88 * t) / BOARDS);
    for (let i = 0; i < sides; i++) {
      const a = ring[i], b = ring[(i + 1) % sides], ny = -(b[1] - a[1]), nz = b[0] - a[0], l = Math.hypot(ny, nz), base = pos.length / 3;
      for (const [x, q] of [[-len / 2, a], [len / 2, a], [len / 2, b], [-len / 2, b]] as [number, [number, number]][]) {
        pos.push(x, q[0], q[1]); nor.push(0, ny / l, nz / l);
        uvs.push([off + x / TILE, vOf(q[0] / height + 0.5)]);
      }
      // normála ven: (0, ny, nz) míří od středu
      if (ny * a[0] + nz * a[1] < 0) for (let k = nor.length - 12; k < nor.length; k++) nor[k] = -nor[k] || 0;
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    for (const side of [-1, 1]) {
      const base = pos.length / 3;
      for (const q of ring) { pos.push(side * len / 2, q[0], q[1]); nor.push(side, 0, 0); uvs.push([off + q[1] / TILE, vOf(q[0] / height + 0.5)]); }
      for (let i = 1; i < sides - 1; i++) if (side > 0) idx.push(base, base + i + 1, base + i); else idx.push(base, base + i, base + i + 1);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    // pořadí vrcholů srovná podle normály
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]].map((k) => new THREE.Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]));
      if (b.sub(a).cross(c.sub(a)).dot(this.v.set(nor[idx[i] * 3], nor[idx[i] * 3 + 1], nor[idx[i] * 3 + 2])) < 0) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    }
    g.setIndex(idx);
    this.add(g, m, { wood: 1, rough: 0.82, ...s }, () => tone, (i) => uvs[i]);
  }

  /** hladký kvádr bez kresby */
  box(m: THREE.Matrix4, w: number, h: number, d: number, s: Surface): void { this.add(new THREE.BoxGeometry(w, h, d), m, s); }

  /** soustružený tvar: profil [poloměr, výška] zdola */
  lathe(m: THREE.Matrix4, profile: [number, number][], s: Surface, seg = 18, shade?: (p: THREE.Vector3) => number): void {
    this.add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), this.coarse ? Math.min(6, seg) : seg), m, s, shade);
  }

  /** trubka po bodech */
  tube(points: THREE.Vector3[], r: number, s: Surface, seg = 6, steps = points.length * 4, closed = false): void {
    if (this.coarse) { steps = Math.max(2, Math.ceil(steps / 6)); seg = 3; }
    this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), steps, r, seg, closed), new THREE.Matrix4(), s);
  }

  ball(x: number, y: number, z: number, r: number, s: Surface, seg = 12, sy = 1): void {
    if (this.coarse) seg = Math.min(6, seg);
    this.add(new THREE.SphereGeometry(r, seg, this.coarse ? 4 : Math.max(6, Math.round(seg * 0.7))), new THREE.Matrix4().makeScale(1, sy, 1).setPosition(x, y, z), s);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.surf, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** matice z polohy a Eulerových úhlů (XYZ) */
export function at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
}

/** větvička z atlasu jedle.webp: poměr šířky k výšce a vodorovná poloha stonku */
const SPRIGS = [
  { aspect: 237 / 266, stem: 0.53, u: 0, v: 0.5 }, { aspect: 230 / 268, stem: 0.48, u: 0.5, v: 0.5 },
  { aspect: 202 / 236, stem: 0.545, u: 0, v: 0 }, { aspect: 169 / 190, stem: 0.49, u: 0.5, v: 0 },
];

/** Jehličí z karet s větvičkami; karty jsou prohnuté (4 trojúhelníky). */
export class SprigBuilder {
  private cards: number[][] = [];
  private readonly rnd: () => number;
  constructor(seed = 7) { this.rnd = mulberry(seed); }
  get count(): number { return this.cards.length; }

  /**
   * Karta od `p` ve směru `d` (jednotkový) délky `len`; `up` přibližná normála, `out` směr od středu keře pro měkké
   * stínování, `tone` jas (zastínění), `warm` světlo žárovek, `snow` podíl zasněžení (bez něj podle sklonu karty)
   */
  card(p: THREE.Vector3, d: THREE.Vector3, up: THREE.Vector3, out: THREE.Vector3, len: number, tone: number, warm: number, bend = 0.12, snow = Math.min(1, Math.max(0, 0.55 + 0.75 * d.y))): void {
    const s = SPRIGS[Math.floor(this.rnd() * 4)], w = new THREE.Vector3().crossVectors(d, up).normalize(), n = new THREE.Vector3().crossVectors(w, d).normalize();
    if (n.dot(out) < 0) n.negate();
    n.multiplyScalar(0.4).addScaledVector(out, 0.75).normalize();
    const width = len * s.aspect, row: number[] = [], q = new THREE.Vector3(), eps = 0.004, mirror = this.rnd() < 0.5;
    for (let k = 0; k < 3; k++) {
      const t = k / 2;
      for (const e of [0, 1]) {
        const u = mirror ? 1 - e : e;
        q.copy(p).addScaledVector(d, t * len).addScaledVector(w, (u - s.stem) * width * (mirror ? -1 : 1));
        q.y -= bend * len * t * t;
        row.push(q.x, q.y, q.z, n.x, n.y, n.z, s.u + eps + u * (0.5 - 2 * eps), s.v + eps + t * (0.5 - 2 * eps), tone, warm * (0.6 + 0.4 * t), snow);
      }
    }
    this.cards.push(row);
  }

  /** karty v náhodném pořadí: `setDrawRange` na dálku rovnoměrně prořídne */
  build(): THREE.BufferGeometry {
    for (let i = this.cards.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]]; }
    const n = this.cards.length * 6, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), leaf = new Float32Array(n * 2), snow = new Float32Array(n), idx = new Uint32Array(this.cards.length * 12);
    this.cards.forEach((c, i) => {
      for (let k = 0; k < 6; k++) {
        const v = i * 6 + k, o = k * 11;
        pos.set(c.slice(o, o + 3), v * 3); nor.set(c.slice(o + 3, o + 6), v * 3); uv.set(c.slice(o + 6, o + 8), v * 2); leaf.set(c.slice(o + 8, o + 10), v * 2); snow[v] = c[o + 10];
      }
      const b = i * 6;
      idx.set([b, b + 1, b + 3, b, b + 3, b + 2, b + 2, b + 3, b + 5, b + 2, b + 5, b + 4], i * 12);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aLeaf', new THREE.BufferAttribute(leaf, 2));
    g.setAttribute('aSnow', new THREE.BufferAttribute(snow, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}
