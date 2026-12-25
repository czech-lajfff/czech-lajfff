// Pohyb po letišti pěšky (čistá logika): dveře terminálu na obrysu budovy, pásy drah (bezpečnostní zóna),
// vytlačení z pásu, nejbližší volné stání.
import type { AirportBuilding, RunwayRec } from '../data/regionTypes';

export interface Door {
  /** bod na obrysu budovy */
  x: number; z: number;
  /** normála ven z budovy */
  nx: number; nz: number;
  /** místo před dveřmi (2 m ven), kde stojí hráč */
  sx: number; sz: number;
}

/** dvojnásobek plochy se znaménkem ve tvaru Σ (x_j + x_i)(z_j − z_i): záporný pro obrys proti směru hodinových
 *  ručiček v rovině (x, z) s osou z „nahoru“ */
function orient(p: ArrayLike<number>): number {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += (p[j] + p[i]) * (p[j + 1] - p[i + 1]);
  return a;
}

/** nejbližší bod na obrysu polygonu [x0, z0, ...] k bodu (x, z) a vnější normála hrany */
export function nearestOnRing(p: ArrayLike<number>, x: number, z: number): { x: number; z: number; nx: number; nz: number; d: number } {
  const n = p.length / 2;
  // pro orient < 0 leží vnějšek vpravo od směru hrany (ez, −ex), jinak vlevo
  const sg = orient(p) < 0 ? 1 : -1;
  let best = { x: p[0], z: p[1], nx: 0, nz: 1, d: Infinity };
  for (let i = 0; i < n; i++) {
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[((i + 1) % n) * 2], bz = p[((i + 1) % n) * 2 + 1];
    const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
    if (l2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    const qx = ax + ex * t, qz = az + ez * t;
    const d = Math.hypot(x - qx, z - qz);
    if (d < best.d) {
      const l = Math.sqrt(l2);
      best = { x: qx, z: qz, nx: (sg * ez) / l, nz: (-sg * ex) / l, d };
    }
  }
  return best;
}

/** dveře terminálu nejblíž k bodu (x, z): bod na obrysu, normála a místo před nimi */
export function terminalDoor(buildings: AirportBuilding[], x: number, z: number, out = 2): Door | null {
  let best: ReturnType<typeof nearestOnRing> | null = null;
  for (const b of buildings) {
    if (b.k !== 'terminal') continue;
    const q = nearestOnRing(b.p, x, z);
    if (!best || q.d < best.d) best = q;
  }
  if (!best) return null;
  return { x: best.x, z: best.z, nx: best.nx, nz: best.nz, sx: best.x + best.nx * out, sz: best.z + best.nz * out };
}

/** pás dráhy: osa mezi prahy a poloviční šířka (dráha + bezpečnostní okraj), přesah za prahy */
export interface RunwayStrip { ax: number; az: number; bx: number; bz: number; half: number; over: number; ref: string }

export function runwayStrips(runways: RunwayRec[], margin = 25, over = 120): RunwayStrip[] {
  return runways.map((r) => ({ ax: r.ends[0].x, az: r.ends[0].z, bx: r.ends[1].x, bz: r.ends[1].z, half: r.w / 2 + margin, over, ref: r.ref }));
}

/** souřadnice bodu v pásu: t = podél osy (m od prahu A), s = kolmo (m) */
function local(s: RunwayStrip, x: number, z: number): { t: number; s: number; len: number; ux: number; uz: number } {
  const ex = s.bx - s.ax, ez = s.bz - s.az, len = Math.hypot(ex, ez) || 1;
  const ux = ex / len, uz = ez / len;
  const dx = x - s.ax, dz = z - s.az;
  return { t: dx * ux + dz * uz, s: -dx * uz + dz * ux, len, ux, uz };
}

export function inStrip(s: RunwayStrip, x: number, z: number): boolean {
  const q = local(s, x, z);
  return q.t > -s.over && q.t < q.len + s.over && Math.abs(q.s) < s.half;
}

/** nejbližší bod těsně za okrajem pásu (kolmo k ose, nebo za koncem podél osy) */
export function pushOutOfStrip(s: RunwayStrip, x: number, z: number): { x: number; z: number } {
  if (!inStrip(s, x, z)) return { x, z };
  const q = local(s, x, z);
  const side = q.s < 0 ? -1 : 1;
  const ds = s.half + 0.3 - Math.abs(q.s);
  const dBack = q.t + s.over + 0.3, dFwd = q.len + s.over + 0.3 - q.t;
  // kolmý směr +s je (−uz, ux)
  if (ds <= Math.min(dBack, dFwd)) return { x: x - q.uz * side * ds, z: z + q.ux * side * ds };
  return dBack < dFwd ? { x: x - q.ux * dBack, z: z - q.uz * dBack } : { x: x + q.ux * dFwd, z: z + q.uz * dFwd };
}

/** nejbližší stání do maxD m, které neobsadilo stojící letadlo */
export function nearestStand<T extends { x: number; z: number }>(stands: T[], x: number, z: number, maxD: number, taken: { x: number; z: number }[] = [], gap = 30): T | null {
  let best: T | null = null, bd = maxD;
  for (const s of stands) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d >= bd) continue;
    if (taken.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < gap)) continue;
    best = s; bd = d;
  }
  return best;
}
