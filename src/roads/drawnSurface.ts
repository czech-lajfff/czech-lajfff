import { KIND } from './roadGeometry';

/**
 * Výška nakresleného povrchu pod koly. Kolize a jízda znají jen terén, pásy silnic ale leží o 4–7 cm výš a chodník
 * o dalších 12 cm; bez toho se pneumatiky boří do vozovky. Výška je skutečná (z trojúhelníků pásů), ne přídavek
 * k terénu: když kolize časem vrátí plochu silnice sama, nic se nezapočítá dvakrát.
 */
interface Strip { id: number; x0: number; x1: number; z0: number; z1: number; pos: ArrayLike<number>; road: ArrayLike<number>; idx: ArrayLike<number>; cells: Cells | null }
interface Cells { nx: number; start: Uint32Array; tris: Uint32Array }

const CELL = 4, BLOCK = 250;
/** o kolik smí pás ležet pod a nad nakresleným terénem nebo výškou z kolizí (most nad ulicí a ulice nad tunelem jsou jinde) */
const BELOW = 0.1, ABOVE = 0.4;
/** nátěr a zábradlí: kolo stojí na vozovce pod nimi */
const SKIP = new Set([KIND.zebra, KIND.stopline, KIND.arrow, KIND.stairRail]);

export class DrawnSurface {
  /** roste s každou změnou pásů; stojící vozidla se podle ní posadí znovu */
  version = 0;
  /** Nakreslený terén (trojúhelníky mřížky) místo hladké plochy kolizí; null = bod, kde platí výška z kolizí. */
  terrain: ((x: number, z: number, ground: number) => number | null) | null = null;
  private strips = new Map<string, Strip[]>();
  private serial = 0;
  private blocks = new Map<number, Strip[]>();

  set(key: string, parts: readonly { position: ArrayLike<number>; road: ArrayLike<number>; index: ArrayLike<number> }[]): void {
    this.remove(key);
    const list = parts.filter(p => p.index.length).map(({ position: pos, road, index: idx }): Strip => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], z = pos[i + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      return { id: ++this.serial, x0, x1, z0, z1, pos, road, idx, cells: null };
    });
    if (!list.length) return;
    this.strips.set(key, list);
    for (const s of list) this.each(s, k => { const b = this.blocks.get(k); if (b) b.push(s); else this.blocks.set(k, [s]); });
    this.version++;
  }

  /** Značka pásů, které zasahují do obdélníku, i těch ze sousední dlaždice; změní se s jejich výměnou. */
  stamp(x0: number, z0: number, x1: number, z1: number): number {
    let sum = 0;
    for (let i = Math.floor(x0 / BLOCK); i <= Math.floor(x1 / BLOCK); i++) for (let j = Math.floor(z0 / BLOCK); j <= Math.floor(z1 / BLOCK); j++)
      for (const s of this.blocks.get(i * 4096 + j) ?? []) if (s.x1 >= x0 && s.x0 <= x1 && s.z1 >= z0 && s.z0 <= z1) sum += s.id * s.id;
    return sum;
  }

  remove(key: string): void {
    const list = this.strips.get(key);
    if (!list) return;
    this.strips.delete(key);
    for (const s of list) this.each(s, k => {
      const rest = this.blocks.get(k)!.filter(o => o !== s);
      if (rest.length) this.blocks.set(k, rest); else this.blocks.delete(k);
    });
    this.version++;
  }

  private each(s: Strip, fn: (key: number) => void): void {
    for (let i = Math.floor(s.x0 / BLOCK); i <= Math.floor(s.x1 / BLOCK); i++)
      for (let j = Math.floor(s.z0 / BLOCK); j <= Math.floor(s.z1 / BLOCK); j++) fn(i * 4096 + j);
  }

  /** výška nakresleného povrchu v bodě, kde kolize vrátily `ground` */
  at(x: number, z: number, ground: number): number {
    const base = this.terrain?.(x, z, ground) ?? ground;
    let best = base;
    for (const s of this.blocks.get(Math.floor(x / BLOCK) * 4096 + Math.floor(z / BLOCK)) ?? []) {
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
      const c = s.cells ??= sort(s), P = s.pos;
      const k = Math.floor((z - s.z0) / CELL) * c.nx + Math.floor((x - s.x0) / CELL);
      for (let n = c.start[k]; n < c.start[k + 1]; n++) {
        const t = c.tris[n], a = s.idx[t] * 3, b = s.idx[t + 1] * 3, d = s.idx[t + 2] * 3;
        const ux = P[b] - P[a], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vz = P[d + 2] - P[a + 2];
        const det = ux * vz - vx * uz, px = x - P[a], pz = z - P[a + 2];
        const u = (px * vz - vx * pz) / det, v = (ux * pz - px * uz) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        const y = P[a + 1] + u * (P[b + 1] - P[a + 1]) + v * (P[d + 1] - P[a + 1]);
        if (y > best && y < base + ABOVE && y > base - BELOW) best = y;
      }
    }
    return best;
  }
}

/** Trojúhelníky pásu po buňkách; třídí se až při prvním dotazu, tedy jen kolem vozidel. */
function sort(s: Strip): Cells {
  const { pos: P, idx } = s, nx = Math.floor((s.x1 - s.x0) / CELL) + 1, nz = Math.floor((s.z1 - s.z0) / CELL) + 1;
  const start = new Uint32Array(nx * nz + 1);
  const cells = (fn: (k: number, t: number) => void) => {
    for (let t = 0; t < idx.length; t += 3) {
      if (SKIP.has((s.road[idx[t] * 4 + 3] + 0.5) >> 8)) continue;
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      // svislé stěny obrubníků nemají půdorys
      if (Math.abs((P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2])) < 1e-4) continue;
      const i0 = Math.floor((Math.min(P[a], P[b], P[c]) - s.x0) / CELL), i1 = Math.floor((Math.max(P[a], P[b], P[c]) - s.x0) / CELL);
      const j0 = Math.floor((Math.min(P[a + 2], P[b + 2], P[c + 2]) - s.z0) / CELL), j1 = Math.floor((Math.max(P[a + 2], P[b + 2], P[c + 2]) - s.z0) / CELL);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * nx + i, t);
    }
  };
  cells(k => { start[k + 1]++; });
  for (let k = 0; k < nx * nz; k++) start[k + 1] += start[k];
  const tris = new Uint32Array(start[nx * nz]), at = start.slice();
  cells((k, t) => { tris[at[k]++] = t; });
  return { nx, start, tris };
}

/** povrch, který právě kreslí `RoadMeshes` */
export const drawnSurface = new DrawnSurface();
