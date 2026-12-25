// Stavebnice hladkých povrchů pro vozidla Ultra: plocha se rozřeže podle rovinných tvarů (okno, světlomet, spára
// dveří), kousky se zapustí a dostanou vlastní materiál. Čistá logika bez DOM.

/** dvojrozměrné pole: záporné uvnitř tvaru, kladné venku, hodnota přibližně v metrech */
export type Field2 = (a: number, b: number) => number;
/** pole v prostoru, podle kterého se plocha řeže */
export type Field3 = (x: number, y: number, z: number) => number;

/** hladké maximum: průnik dvou tvarů se zaoblenou hranou (k = šířka přechodu) */
export function smax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}
/** hladké minimum: sjednocení s plynulým přechodem */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** konvexní mnohoúhelník se zaoblenými rohy */
export function convex(points: readonly (readonly [number, number])[], round = 0.04): Field2 {
  let area = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) { const [ax, ay] = points[i], [bx, by] = points[(i + 1) % n]; area += ax * by - bx * ay; }
  const s = Math.sign(area) || 1;
  const e = points.map(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % n], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
    const nx = s * dy / l, ny = -s * dx / l;
    return [nx, ny, nx * ax + ny * ay] as const;
  });
  return (a, b) => {
    let d = e[0][0] * a + e[0][1] * b - e[0][2];
    for (let i = 1; i < n; i++) d = smax(d, e[i][0] * a + e[i][1] * b - e[i][2], round);
    return d;
  };
}

/** zaoblený obdélník se středem (cx, cy) a polovičními rozměry */
export function roundRect(cx: number, cy: number, hx: number, hy: number, r: number): Field2 {
  return (a, b) => {
    const qx = Math.abs(a - cx) - hx + r, qy = Math.abs(b - cy) - hy + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
}

/** trojúhelníky části povrchu (indexy do společných vrcholů) */
export type Patch = number[];

const KEY = 4194304;

export class Surface {
  readonly pos: number[] = [];
  readonly nor: number[] = [];

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz);
    return this.pos.length / 3 - 1;
  }

  /**
   * Rozdělí část povrchu podle pole: [uvnitř (f < 0), venku]. `exact` hledá průsečík na hraně půlením; na hrubé síti by ho
   * odhad z hodnot na koncích minul, protože pole mění sklon mezi stranami výřezu.
   */
  cut(patch: Patch, f: Field3, exact = false): [Patch, Patch] {
    const P = this.pos, N = this.nor, val = new Map<number, number>(), edge = new Map<number, number>();
    const at = (i: number) => {
      let v = val.get(i);
      if (v === undefined) {
        v = f(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        if (Math.abs(v) < 1e-5) v = v < 0 ? -1e-5 : 1e-5;
        val.set(i, v);
      }
      return v;
    };
    const split = (i: number, j: number) => {
      const lo = Math.min(i, j), hi = Math.max(i, j), key = lo * KEY + hi;
      let v = edge.get(key);
      if (v === undefined) {
        const a = at(lo);
        let t = a / (a - at(hi));
        const m = (A: number[], k: number) => A[lo * 3 + k] + (A[hi * 3 + k] - A[lo * 3 + k]) * t;
        if (exact) for (let i = 0, from = 0, to = 1; i < 14; i++) { t = (from + to) / 2; if (f(m(P, 0), m(P, 1), m(P, 2)) < 0 === a < 0) from = t; else to = t; }
        const nx = m(N, 0), ny = m(N, 1), nz = m(N, 2), l = Math.hypot(nx, ny, nz) || 1;
        v = this.vertex(m(P, 0), m(P, 1), m(P, 2), nx / l, ny / l, nz / l);
        edge.set(key, v);
      }
      return v;
    };
    const inside: Patch = [], outside: Patch = [];
    for (let t = 0; t < patch.length; t += 3) {
      const a = patch[t], b = patch[t + 1], c = patch[t + 2];
      const sa = at(a) < 0, sb = at(b) < 0, sc = at(c) < 0;
      if (sa === sb && sb === sc) { (sa ? inside : outside).push(a, b, c); continue; }
      // otočit tak, aby první vrchol byl na své straně sám
      const [p, q, r, alone] = sb === sc ? [a, b, c, sa] as const : sa === sc ? [b, c, a, sb] as const : [c, a, b, sc] as const;
      const pq = split(p, q), pr = split(p, r);
      (alone ? inside : outside).push(p, pq, pr);
      (alone ? outside : inside).push(pq, q, r, pq, r, pr);
    }
    return [inside, outside];
  }

  /**
   * Zjemní síť v okolí obrysu f = 0, aby zaoblené rohy výřezu nebyly lomené. Nové vrcholy leží na původních
   * hranách, takže se tvar plochy nezmění.
   */
  refine(patch: Patch, f: Field3, size: number): Patch {
    const P = this.pos;
    return this.split(patch, (i, j, l) => l > size && Math.abs(f((P[i * 3] + P[j * 3]) / 2, (P[i * 3 + 1] + P[j * 3 + 1]) / 2, (P[i * 3 + 2] + P[j * 3 + 2]) / 2)) < l * 0.6, 5);
  }

  /**
   * Zjemní místa, kde se povrch láme víc než o úhel s kosinem `cos`, a nové vrcholy posadí přesně na plochu pole `f`.
   * Volá se na celou síť před řezáním, jinak by na rozhraní částí vznikly škvíry. `behind` omezí zjemnění na hrany se
   * středem za touto souřadnicí z.
   */
  sharpen(patch: Patch, f: Field3, cos: number, size: number, levels = 3, behind = Infinity): Patch {
    const P = this.pos, N = this.nor, e = 0.002;
    const settle = (v: number) => {
      const k = v * 3, [x, y, z] = [P[k], P[k + 1], P[k + 2]], axis = Math.abs(x) < 1e-4, d = f(x, y, z);
      let gx = axis ? 0 : (f(x + e, y, z) - f(x - e, y, z)) / (2 * e), gy = (f(x, y + e, z) - f(x, y - e, z)) / (2 * e), gz = (f(x, y, z + e) - f(x, y, z - e)) / (2 * e);
      const g = Math.hypot(gx, gy, gz) || 1, t = Math.max(-0.05, Math.min(0.05, d / g));
      gx /= g; gy /= g; gz /= g;
      P[k] = x - gx * t; P[k + 1] = y - gy * t; P[k + 2] = z - gz * t;
      N[k] = gx; N[k + 1] = gy; N[k + 2] = gz;
    };
    return this.split(patch, (i, j, l) => l > size && P[i * 3 + 2] + P[j * 3 + 2] < 2 * behind && N[i * 3] * N[j * 3] + N[i * 3 + 1] * N[j * 3 + 1] + N[i * 3 + 2] * N[j * 3 + 2] < cos, levels, settle);
  }

  private split(patch: Patch, test: (i: number, j: number, length: number) => boolean, levels: number, settle?: (v: number) => void): Patch {
    const P = this.pos, N = this.nor, mids = new Map<number, number>();
    const mid = (i: number, j: number) => {
      const key = Math.min(i, j) * KEY + Math.max(i, j);
      let v = mids.get(key);
      if (v === undefined) {
        const n = [0, 1, 2].map((k) => N[i * 3 + k] + N[j * 3 + k]), l = Math.hypot(n[0], n[1], n[2]) || 1;
        v = this.vertex((P[i * 3] + P[j * 3]) / 2, (P[i * 3 + 1] + P[j * 3 + 1]) / 2, (P[i * 3 + 2] + P[j * 3 + 2]) / 2, n[0] / l, n[1] / l, n[2] / l);
        settle?.(v);
        mids.set(key, v);
      }
      return v;
    };
    // o dělení rozhoduje hrana sama, takže oba sousední trojúhelníky ji rozdělí stejně a síť zůstane souvislá
    const flags = new Map<number, boolean>();
    const cutEdge = (i: number, j: number) => {
      const key = Math.min(i, j) * KEY + Math.max(i, j);
      let v = flags.get(key);
      if (v === undefined) {
        const l = Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]);
        v = test(i, j, l);
        flags.set(key, v);
      }
      return v;
    };
    let now = patch;
    for (let level = 0; level < levels; level++) {
      const next: Patch = [];
      for (let t = 0; t < now.length; t += 3) {
        let a = now[t], b = now[t + 1], c = now[t + 2], ab = cutEdge(a, b), bc = cutEdge(b, c), ca = cutEdge(c, a);
        const n = +ab + +bc + +ca;
        if (!n) { next.push(a, b, c); continue; }
        if (n === 3) { const p = mid(a, b), q = mid(b, c), r = mid(c, a); next.push(a, p, r, p, b, q, r, q, c, p, q, r); continue; }
        // otočit: u jedné dělené hrany je to a–b, u dvou zůstane celá c–a
        while (n === 1 ? !ab : ca) { [a, b, c] = [b, c, a]; [ab, bc, ca] = [bc, ca, ab]; }
        const p = mid(a, b);
        if (n === 1) next.push(a, p, c, p, b, c);
        else { const q = mid(b, c); next.push(p, b, q, a, p, q, a, q, c); }
      }
      if (next.length === now.length) break;
      now = next;
    }
    return now;
  }

  /** úzký pás |d| < w kolem hrany tvaru (spára): dva řezy, aby se neztratil mezi vrcholy sítě */
  band(patch: Patch, d: Field3, w: number): [Patch, Patch] {
    const [inner, rest] = this.cut(patch, (x, y, z) => d(x, y, z) + w);
    const [line, outer] = this.cut(rest, (x, y, z) => d(x, y, z) - w);
    return [line, inner.concat(outer)];
  }

  /** tatáž plocha viděná z druhé strany */
  turned(patch: Patch): Patch {
    const P = this.pos, N = this.nor, copy = new Map<number, number>(), out: Patch = [];
    const back = (i: number) => {
      let v = copy.get(i);
      if (v === undefined) copy.set(i, v = this.vertex(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], -N[i * 3], -N[i * 3 + 1], -N[i * 3 + 2]));
      return v;
    };
    for (let t = 0; t < patch.length; t += 3) out.push(back(patch[t]), back(patch[t + 2]), back(patch[t + 1]));
    return out;
  }

  /**
   * Zapustí část povrchu proti normále o `depth` (nebo ve směru `dir`) a dopočítá stěny podél jejího okraje.
   * Okraj v rovině souměrnosti x = 0 stěnu nedostane. S `flatZ` je dno rovné v rovině z = `flatZ`.
   */
  inset(patch: Patch, depth: number, dir?: readonly [number, number, number], flatZ?: number): { floor: Patch; walls: Patch } {
    const P = this.pos, N = this.nor, moved = new Map<number, number>();
    const low = (i: number) => {
      let v = moved.get(i);
      if (v === undefined) {
        const k = i * 3, dx = dir ? dir[0] : -N[k], dy = dir ? dir[1] : -N[k + 1], dz = dir ? dir[2] : -N[k + 2];
        // na ose souměrnosti zůstane vrchol na ose
        const x = Math.abs(P[k]) < 1e-4 ? P[k] : P[k] + dx * depth;
        v = flatZ === undefined ? this.vertex(x, P[k + 1] + dy * depth, P[k + 2] + dz * depth, N[k], N[k + 1], N[k + 2])
          : this.vertex(P[k], P[k + 1], flatZ, 0, 0, Math.sign(flatZ));
        moved.set(i, v);
      }
      return v;
    };
    const edges = new Map<number, [number, number] | null>();
    for (let t = 0; t < patch.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = patch[t + k], b = patch[t + (k + 1) % 3], key = Math.min(a, b) * KEY + Math.max(a, b);
      edges.set(key, edges.has(key) ? null : [a, b]);
    }
    const floor = patch.map(low), walls: Patch = [];
    for (const e of edges.values()) {
      if (!e) continue;
      const [a, b] = e;
      if (Math.abs(P[a * 3]) < 1e-4 && Math.abs(P[b * 3]) < 1e-4) continue;
      const c = low(b), d = low(a);
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
      if (l < 1e-9) continue;
      const q = [a, b, c, d].map((i) => this.vertex(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], nx / l, ny / l, nz / l));
      walls.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
    return { floor, walls };
  }
}
