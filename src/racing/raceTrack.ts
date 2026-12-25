// Dráha závodu (#1144): vyhlazená osa ulic po stejných krocích s koridorem, křivostí a semafory. Podle ní jedou soupeři,
// počítá se pořadí a kreslí směr k dalšímu bodu. Příčná poloha `lat` je kladná vpravo ve směru jízdy. Čistá logika.
import { EDGE, NODE } from '../data/roadCodec.mjs';
import { angleDiff } from '../core/util';
import type { RoadGraph } from '../roads/RoadGraph';
import type { RoadSurface } from '../vehicles/roadPhysics';
import { SURFACES } from '../data/roadCodec.mjs';
import { oneWay, type RaceRoute } from './raceRoutes';

/** krok vzorků osy (m) a počet vyhlazení: pravý úhel vyjde na poloměr asi 11 m jako skutečná stopa auta */
const STEP = 4, SMOOTH = 6;
/** o kolik metrů se koridor zúží nebo rozšíří na metr jízdy */
const TAPER = 0.08;
/** délka dojezdu za cílem (m) */
const RUNOUT = 110;

export interface TrackSignal { s: number; edge: number; forward: boolean }
export interface TrackPoint { x: number; z: number; s: number; radius: number }
export interface Projection { s: number; lat: number; dist: number }

export class RaceTrack {
  readonly n: number;
  /** délka jednoho kola a celého závodu */
  readonly length: number;
  readonly total: number;
  readonly closed: boolean;
  readonly laps: number;
  readonly ds: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly h: Float32Array;
  /** změna směru na metr (záporná = zatáčka vpravo) */
  readonly bend: Float32Array;
  /** meze polohy středu vozu: vlastní strana a u obousměrné ulice i protisměr (`far`) */
  readonly right: Float32Array;
  readonly left: Float32Array;
  readonly far: Float32Array;
  readonly surface: Uint8Array;
  readonly signals: TrackSignal[] = [];
  readonly points: TrackPoint[];
  /** ulice za cílem otevřené trati (body po `ds`), kde soupeři dobrzdí */
  private readonly runout: { x: number; z: number; h: number }[] = [];

  constructor(g: RoadGraph, route: RaceRoute) {
    this.closed = route.kind === 'circuit';
    this.laps = route.laps;
    const raw = resample(route.points, STEP, this.closed);
    const n = this.n = raw.length / 2;
    const m = n - 1;
    let px = new Float64Array(n), pz = new Float64Array(n);
    for (let i = 0; i < n; i++) { px[i] = raw[i * 2]; pz[i] = raw[i * 2 + 1]; }
    for (let k = 0; k < SMOOTH; k++) {
      const qx = px.slice(), qz = pz.slice();
      for (let i = 0; i < n; i++) {
        if (!this.closed && (i === 0 || i === m)) continue;
        const a = i === 0 ? m - 1 : i - 1, b = i === m ? 1 : i + 1;
        qx[i] = (px[a] + 2 * px[i] + px[b]) / 4; qz[i] = (pz[a] + 2 * pz[i] + pz[b]) / 4;
      }
      px = qx; pz = qz;
    }
    // vyhlazením se osa v zatáčkách zkrátí, proto znovu stejné kroky
    const pts: number[] = [];
    for (let i = 0; i < n; i++) pts.push(px[i], pz[i]);
    const even = resample(pts, STEP, this.closed, n);
    this.x = new Float32Array(n); this.z = new Float32Array(n);
    let len = 0;
    for (let i = 0; i < n; i++) {
      this.x[i] = even[i * 2]; this.z[i] = even[i * 2 + 1];
      if (i) len += Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    }
    this.length = len; this.total = len * this.laps; this.ds = len / m;
    this.h = new Float32Array(n); this.bend = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = i ? i - 1 : this.closed ? m - 1 : 0, b = i < m ? i + 1 : this.closed ? 1 : m;
      this.h[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]);
    }
    for (let i = 0; i < n; i++) {
      const a = i ? i - 1 : this.closed ? m - 1 : 0, b = i < m ? i + 1 : this.closed ? 1 : m;
      this.bend[i] = angleDiff(this.h[a], this.h[b]) / (2 * this.ds);
    }
    this.right = new Float32Array(n); this.left = new Float32Array(n); this.far = new Float32Array(n);
    this.surface = new Uint8Array(n);
    // vlastnosti ulic podle poměrné polohy na původní trase
    let i = 0, s = 0;
    const scale = len / route.length;
    for (const st of route.steps) {
      const w = g.wayOf(st.edge), half = g.d.ways.w[w] / 2, one = oneWay(g, st.edge);
      const end = s + Math.abs(st.s1 - st.s0) * scale;
      for (; i < n && i * this.ds <= end + 1e-3; i++) this.setLane(i, half, one, g.d.ways.surf[w]);
      const node = st.forward ? g.d.edges.b[st.edge] : g.d.edges.a[st.edge];
      const whole = Math.abs((st.forward ? g.d.edges.len[st.edge] : 0) - st.s1) < 0.05;
      const signal = (g.d.edges.flags[st.edge] & (st.forward ? EDGE.SIG_B : EDGE.SIG_A)) || (g.d.nodes.flags[node] & NODE.SIGNAL);
      if (signal && whole) this.signals.push({ s: Math.max(0, end - g.nodeWidth[node] / 2), edge: st.edge, forward: st.forward });
      s = end;
    }
    for (; i < n; i++) { this.right[i] = this.right[i - 1]; this.left[i] = this.left[i - 1]; this.far[i] = this.far[i - 1]; this.surface[i] = this.surface[i - 1]; }
    this.taper();
    if (!this.closed) this.extend(g, route);
    let hint = 0;
    this.points = route.checkpoints.map((c, k) => {
      if (k === route.checkpoints.length - 1) return { x: this.x[m], z: this.z[m], s: len, radius: c.radius };
      hint = this.project(c.x, c.z, c.s * scale, 60).s;
      return { x: c.x, z: c.z, s: hint, radius: c.radius };
    });
  }

  private setLane(i: number, half: number, one: boolean, surface: number): void {
    const edge = Math.max(0.3, half - 1.1);
    this.right[i] = edge;
    this.far[i] = -edge;
    this.left[i] = one ? -edge : Math.min(edge, 1.1);
    this.surface[i] = surface;
  }

  private extend(g: RoadGraph, route: RaceRoute): void {
    const E = g.d.edges, last = route.steps[route.steps.length - 1], p: number[] = [this.x[this.n - 1], this.z[this.n - 1]];
    let e = last.edge, f = last.forward, s = last.s1, h = this.h[this.n - 1], left = RUNOUT;
    for (let k = 0; k < 12 && left > 0; k++) {
      for (let len = E.len[e]; left > 0 && (f ? s < len : s > 0);) {
        const step = Math.min(this.ds, f ? len - s : s);
        s += f ? step : -step; left -= step;
        const q = g.pointAt(e, s);
        if (Math.hypot(q.x - p[p.length - 2], q.z - p[p.length - 1]) > 0.5) { h = Math.atan2(q.x - p[p.length - 2], q.z - p[p.length - 1]); p.push(q.x, q.z); }
      }
      const n = f ? E.b[e] : E.a[e];
      let best = -1, turn = 0.9;
      for (let i = g.adjStart[n]; i < g.adjStart[n + 1]; i++) {
        const q = g.adjEdge[i], qf = E.a[q] === n;
        if (q === e || !g.allowed(q, qf, 'car')) continue;
        const a = g.pointAt(q, qf ? 0 : E.len[q]), ax = a.x, az = a.z, b = g.pointAt(q, qf ? Math.min(8, E.len[q]) : Math.max(0, E.len[q] - 8));
        const d = Math.abs(angleDiff(h, Math.atan2(b.x - ax, b.z - az)));
        if (d < turn) { turn = d; best = q; }
      }
      if (best < 0) break;
      f = E.a[best] === n; e = best; s = f ? 0 : E.len[e];
    }
    if (p.length < 4) return;
    const even = resample(p, this.ds, false);
    for (let i = 2; i + 1 < even.length; i += 2) this.runout.push({ x: even[i], z: even[i + 1], h: Math.atan2(even[i] - even[i - 2], even[i + 1] - even[i - 1]) });
  }

  /** Užší ulice za křižovatkou: koridor se zúží už před ní, aby auta najela do svého místa včas. */
  private taper(): void {
    const m = this.n - 1, d = this.ds * TAPER;
    for (let pass = this.closed ? 2 : 1; pass > 0; pass--) for (const dir of [-1, 1]) for (let k = 0; k <= m; k++) {
      const i = dir < 0 ? m - k : k, from = i - dir;
      const j = this.closed ? ((from % m) + m) % m : from;
      if (j < 0 || j > m) continue;
      this.right[i] = Math.min(this.right[i], this.right[j] + d);
      this.far[i] = Math.max(this.far[i], this.far[j] - d);
      this.left[i] = Math.min(this.right[i], Math.max(this.left[i], this.far[i]));
    }
  }

  /** index vzorku; u okruhu se poloha za koncem kola přetočí */
  index(s: number): number {
    const m = this.n - 1;
    let i = Math.round(s / this.ds);
    if (this.closed) i = ((i % m) + m) % m;
    return Math.max(0, Math.min(m, i));
  }

  surfaceAt(s: number): RoadSurface { return SURFACES[this.surface[this.index(s)]] as RoadSurface; }

  /** bod dráhy s příčnou odchylkou */
  at(s: number, lat = 0, out: { x: number; z: number; h: number } = { x: 0, z: 0, h: 0 }): { x: number; z: number; h: number } {
    const m = this.n - 1;
    if (!this.closed && s > this.length && this.runout.length) {
      const k = Math.min(this.runout.length, (s - this.length) / this.ds), i = Math.min(this.runout.length - 1, Math.floor(k)), t = k - i;
      const a = i ? this.runout[i - 1] : { x: this.x[m], z: this.z[m], h: this.h[m] }, b = this.runout[i], h = a.h + angleDiff(a.h, b.h) * t;
      out.x = a.x + (b.x - a.x) * t - Math.cos(h) * lat; out.z = a.z + (b.z - a.z) * t + Math.sin(h) * lat; out.h = h;
      return out;
    }
    const u = (this.closed ? ((s % this.length) + this.length) % this.length : Math.max(0, Math.min(this.length, s))) / this.ds;
    const i = Math.min(m - 1, Math.floor(u)), t = u - i;
    const h = this.h[i] + angleDiff(this.h[i], this.h[i + 1]) * t;
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t - Math.cos(h) * lat;
    out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * t + Math.sin(h) * lat;
    out.h = h;
    return out;
  }

  /** Nejbližší bod dráhy do `window` m od očekávané polohy `near` (v celém závodě, přes kola). */
  project(x: number, z: number, near: number, window = 80): Projection {
    const m = this.n - 1, k0 = Math.floor((near - window) / this.ds), k1 = Math.ceil((near + window) / this.ds);
    let best = Infinity, bs = near, lat = 0;
    for (let k = k0; k < k1; k++) {
      let i = k;
      if (this.closed) i = ((k % m) + m) % m;
      else if (k < 0 || k >= m) continue;
      const ax = this.x[i], az = this.z[i], dx = this.x[i + 1] - ax, dz = this.z[i + 1] - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const ex = x - ax - dx * t, ez = z - az - dz * t, d = ex * ex + ez * ez;
      if (d < best) { best = d; bs = (k + t) * this.ds; lat = (ez * dx - ex * dz) / Math.sqrt(l2); }
    }
    return { s: bs, lat, dist: Math.sqrt(best) };
  }
}

/** body po stejných krocích; `count` vynutí jejich počet */
function resample(p: readonly number[], step: number, closed: boolean, count?: number): number[] {
  const cum = [0];
  for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  const len = cum[cum.length - 1], n = count ?? Math.max(3, Math.round(len / step) + 1), out: number[] = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const s = (len * i) / (n - 1);
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const t = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
    out.push(p[k * 2] + (p[k * 2 + 2] - p[k * 2]) * t, p[k * 2 + 1] + (p[k * 2 + 3] - p[k * 2 + 1]) * t);
  }
  if (closed) { out[out.length - 2] = out[0]; out[out.length - 1] = out[1]; }
  return out;
}
