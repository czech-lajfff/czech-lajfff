// Mapa odstupu nakresleného povrchu od výšky, se kterou počítá hra (world/footing.ts). Bez three.js, běží ve workeru silnic.
import { FOOTING_CELL, packFooting, type Footing } from '../world/footing';
import { sampleHeight } from '../world/heightfield';
import type { TerrainData } from '../data/types';
import { raisedLift } from './raisedFaces';
import { KIND, type RoadGeo } from './roadGeometry';

const N = 500 / FOOTING_CELL, MAX = 0.31, MAX_CM = Math.round(MAX * 100);
/** rozdíl odstupu uvnitř trojúhelníku, od kterého se výška počítá v každé buňce zvlášť (m) */
const EVEN = 0.025;
/** vrcholy, středy hran a těžiště */
const PROBES = [[1, 0], [0, 1], [0, 0], [0.5, 0.5], [0.5, 0], [0, 0.5], [1 / 3, 1 / 3]] as const;
let cells: Uint8Array | null = null;

/** Souřadnice vrcholů v buňkách, celé číslo = střed buňky. */
class Triangle {
  ax = 0; az = 0; bx = 0; bz = 0; cx = 0; cz = 0; det = 0;
  private ay = 0; private by = 0; private cy = 0;
  i0 = 0; i1 = 0;

  set(P: Float32Array, a: number, b: number, c: number, x0: number, z0: number): boolean {
    this.ax = (P[a] - x0) / FOOTING_CELL - 0.5; this.az = (P[a + 2] - z0) / FOOTING_CELL - 0.5; this.ay = P[a + 1];
    this.bx = (P[b] - x0) / FOOTING_CELL - 0.5; this.bz = (P[b + 2] - z0) / FOOTING_CELL - 0.5; this.by = P[b + 1];
    this.cx = (P[c] - x0) / FOOTING_CELL - 0.5; this.cz = (P[c + 2] - z0) / FOOTING_CELL - 0.5; this.cy = P[c + 1];
    this.det = (this.bx - this.ax) * (this.cz - this.az) - (this.cx - this.ax) * (this.bz - this.az);
    // svislé čelo obrubníku ani zídky není plocha k chůzi
    return Math.abs(this.det) >= 1e-3;
  }
  get j0(): number { return Math.max(0, Math.ceil(Math.min(this.az, this.bz, this.cz))); }
  get j1(): number { return Math.min(N - 1, Math.floor(Math.max(this.az, this.bz, this.cz))); }

  /** úsek řádku `j` uvnitř trojúhelníku do `i0`, `i1` */
  span(j: number): void {
    this.i0 = Infinity; this.i1 = -Infinity;
    this.cut(j, this.ax, this.az, this.bx, this.bz); this.cut(j, this.bx, this.bz, this.cx, this.cz); this.cut(j, this.cx, this.cz, this.ax, this.az);
    this.i0 = Math.max(0, Math.ceil(this.i0)); this.i1 = Math.min(N - 1, Math.floor(this.i1));
  }
  private cut(j: number, px: number, pz: number, qx: number, qz: number): void {
    if (pz === qz || j < Math.min(pz, qz) || j > Math.max(pz, qz)) return;
    const x = px + (qx - px) * (j - pz) / (qz - pz);
    if (x < this.i0) this.i0 = x;
    if (x > this.i1) this.i1 = x;
  }

  height(i: number, j: number): number {
    const v = ((i - this.ax) * (this.cz - this.az) - (this.cx - this.ax) * (j - this.az)) / this.det;
    const w = ((this.bx - this.ax) * (j - this.az) - (i - this.ax) * (this.bz - this.az)) / this.det;
    return this.ay + (this.by - this.ay) * v + (this.cy - this.ay) * w;
  }
}

export function footingMap(geo: readonly (RoadGeo | null)[], terrain: TerrainData, x0: number, z0: number): Footing | null {
  const out = cells ??= new Uint8Array(N * N), tri = new Triangle();
  out.fill(0);
  let any = false;
  for (const g of geo) if (g) {
    const P = g.position, I = g.index;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      if (((g.road[I[t] * 4 + 3] >> 8) & 15) === KIND.stairRail || !tri.set(P, a, b, c, x0, z0)) continue;
      // plochu nad terénem vrací `groundAt` sama (raisedFaces.ts), nohám zbývá jen odstup pásu
      const own = raisedLift(g, t, terrain);
      let low = Infinity, high = -Infinity;
      // sondy jen dokud rozhodují: vlastní plocha je nepotřebuje a nerovný trojúhelník se stejně počítá po buňkách
      if (own === undefined) for (const [u, v] of PROBES) {
        const w = 1 - u - v, lift = P[a + 1] * u + P[b + 1] * v + P[c + 1] * w - sampleHeight(terrain, P[a] * u + P[b] * v + P[c] * w, P[a + 2] * u + P[b + 2] * v + P[c + 2] * w);
        if (lift < low) low = lift;
        if (lift > high) high = lift;
        if (high - low >= EVEN || high > MAX) break;
      }
      // na rovném terénu je odstup v celém trojúhelníku stejný, jinde se počítá v každé buňce
      const even = own !== undefined || high - low < EVEN && high <= MAX, usual = Math.round((own ?? (low + high) / 2) * 100);
      // prázdná mapa je nula: stejný odstup bez výšky nad zemí nemá co zapsat
      if (even && !(usual > 0)) continue;
      for (let j = tri.j0, j1 = tri.j1; j <= j1; j++) {
        tri.span(j);
        for (let i = tri.i0, at = j * N + i; i <= tri.i1; i++, at++) {
          let cm = usual;
          if (!even) {
            // víc než mez už buňka mít nemůže, výšku terénu netřeba hledat
            if (out[at] >= MAX_CM) continue;
            const lift = tri.height(i, j) - sampleHeight(terrain, x0 + (i + 0.5) * FOOTING_CELL, z0 + (j + 0.5) * FOOTING_CELL);
            // ulice vysoko nad terénem (nábřeží): výšku země pod ní drží simulace dole, zvednutá postava by visela na jejím kraji
            cm = lift > MAX ? 0 : Math.round(lift * 100);
          }
          if (cm > out[at]) { out[at] = cm; any = true; }
        }
      }
    }
  }
  return any ? packFooting(x0, z0, out) : null;
}
