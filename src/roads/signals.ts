// Semafory: stopčáry z grafu (hrany s příznakem SIG_A / SIG_B), sdružení do řadičů křižovatek a jednoduché fáze.
// Čistá logika bez three.js; sdílí ji worker světa (vodorovné značení) i dopravní AI.
import { CAR, carNet, type CarNet } from './carNet';
import { innerLanes, laneKeyOf } from './innerStops';
import { EDGE, NODE, type RoadGraphData } from '../data/roadCodec.mjs';

const { CAR_F, CAR_B, SIG_A, SIG_B } = EDGE;

/** počet silnic pro auta u uzlu (bez vjezdů a parkovišť) a šířka nejširší z nich */
export function nodeStats(d: RoadGraphData, net: CarNet = carNet(d)): { carDegree: Uint8Array; nodeWidth: Float32Array } {
  const N = d.nodes.x.length;
  const carDegree = new Uint8Array(N), nodeWidth = new Float32Array(N);
  const { a: A, b: B, way: W } = d.edges, widths = d.ways.w, { kind } = net, ROAD = CAR.ROAD;
  for (let e = 0; e < A.length; e++) {
    if ((kind[e] & ROAD) === 0) continue;
    const ww = widths[W[e]], a = A[e], b = B[e];
    carDegree[a] = Math.min(255, carDegree[a] + 1); nodeWidth[a] = Math.max(nodeWidth[a], ww);
    carDegree[b] = Math.min(255, carDegree[b] + 1); nodeWidth[b] = Math.max(nodeWidth[b], ww);
  }
  return { carDegree, nodeWidth };
}

/** stopčára: vozidla jedoucí po hraně směrem forward zastaví ve vzdálenosti s od uzlu a */
export interface SignalStop {
  edge: number;
  forward: boolean;
  /** uzel, ke kterému vozidlo přijíždí */
  node: number;
  /** poloha stopčáry na hraně (vzdálenost od uzlu a) */
  s: number;
  x: number;
  z: number;
  /** směr jízdy atan2(dx, dz) */
  h: number;
  /** příčný rozsah stopčáry (kladně vpravo ve směru jízdy) */
  u0: number;
  u1: number;
  /** řadič křižovatky a skupina fází (0 / 1) */
  ctrl: number;
  group: 0 | 1;
}

export type SignalColor = 'green' | 'amber' | 'red';

/** délky fází v sekundách: zelená, žlutá, celá červená (stejné pro obě skupiny) */
export const PHASE = { green: 17, amber: 3, allRed: 2 };
export const CYCLE = 2 * (PHASE.green + PHASE.amber + PHASE.allRed);
/** Referenční rychlost zelené vlny: rychlostní limit v obci podle § 18 odst. 4 zákona č. 361/2000 Sb. */
export const GREEN_WAVE_SPEED = 50 / 3.6;

/** barva semaforu skupiny v čase t (s) s posunem řadiče */
export function signalColor(t: number, offset: number, group: 0 | 1): SignalColor {
  const half = PHASE.green + PHASE.amber + PHASE.allRed;
  let p = (t + offset) % CYCLE;
  if (p < 0) p += CYCLE;
  const local = group === 0 ? p : (p + half) % CYCLE;
  if (local < PHASE.green) return 'green';
  if (local < PHASE.green + PHASE.amber) return 'amber';
  return 'red';
}

/**
 * Fázový posun řadiče pro zelenou vlnu: při průjezdu vzdálenosti `distance` rychlostí 50 km/h
 * dorazí vybraná skupina právě na začátek zelené. Protisměrná skupina zůstává v původní
 * vzájemně vyloučené fázi; semafor ani přechod se nepřebarvuje zvlášť.
 */
export function greenWaveOffset(startTime: number, distance: number, group: 0 | 1, speed = GREEN_WAVE_SPEED): number {
  const half = PHASE.green + PHASE.amber + PHASE.allRed;
  return -startTime - distance / speed - (group === 1 ? half : 0);
}

/** Skupina řadiče, jejíž osa je nejblíž směru zelené vlny (úhel po směrech modulo π). */
export function greenWaveGroup(axes: readonly [number | null, number | null], heading: number): 0 | 1 {
  if (axes[0] === null) return 1;
  if (axes[1] === null) return 0;
  const diff = (axis: number) => Math.abs(Math.atan2(Math.sin(2 * (axis - heading)), Math.cos(2 * (axis - heading)))) / 2;
  return diff(axes[0]) <= diff(axes[1]) ? 0 : 1;
}

/** zbývající čas do konce zelené (s), jinak 0 */
export function greenLeft(t: number, offset: number, group: 0 | 1): number {
  const half = PHASE.green + PHASE.amber + PHASE.allRed;
  let p = (t + offset) % CYCLE;
  if (p < 0) p += CYCLE;
  const local = group === 0 ? p : (p + half) % CYCLE;
  return local < PHASE.green ? PHASE.green - local : 0;
}

/** bod na hraně ve vzdálenosti s od uzlu a (lineárně po tvaru) */
export function edgePointAt(d: RoadGraphData, e: number, s: number): { x: number; z: number; h: number } {
  const ax0 = d.nodes.x[d.edges.a[e]], az0 = d.nodes.z[d.edges.a[e]];
  let px = ax0, pz = az0, acc = 0;
  const k0 = d.edges.shapeStart[e], k1 = d.edges.shapeStart[e + 1];
  const b = d.edges.b[e];
  const n = k1 - k0 + 1;
  let last = { x: px, z: pz, h: 0 };
  for (let i = 0; i < n; i++) {
    const x = i < n - 1 ? d.shape[(k0 + i) * 2] : d.nodes.x[b];
    const z = i < n - 1 ? d.shape[(k0 + i) * 2 + 1] : d.nodes.z[b];
    const l = Math.hypot(x - px, z - pz);
    if (l > 1e-6) {
      const h = Math.atan2(x - px, z - pz);
      if (acc + l >= s) { const t = Math.max(0, (s - acc) / l); return { x: px + (x - px) * t, z: pz + (z - pz) * t, h }; }
      last = { x, z, h };
    }
    acc += l; px = x; pz = z;
  }
  return last;
}

/**
 * posun (s) stopčáry před uzlem: u křižovatky za poloměr nejširší silnice, u semaforového přechodu před zebrou
 * (zóna přechodu 2 m a 1 m rezerva), jinak přímo v uzlu
 */
export function stopOffset(carDegree: number, nodeWidth: number, crossing = false): number {
  return carDegree >= 3 ? nodeWidth / 2 + 1.5 : crossing ? 3 : 0.5;
}

/**
 * Stopčáry všech semaforů grafu (nebo jen vybraných hran) sdružené do řadičů (uzly do 45 m od sebe
 * patří k jedné křižovatce). Skupina fází podle osy směru jízdy vůči první stopčáře řadiče. Vnitřní stopčáry
 * křižovatek (`inner`, viz innerStops.ts) vynechá až po přidělení řadičů a skupin, takže fáze ostatních nezmění.
 */
export function signalStops(d: RoadGraphData, carDegree: ArrayLike<number>, nodeWidth: ArrayLike<number>, edges?: Iterable<number>,
  inner: ReadonlySet<number> = innerLanes(d, carDegree, nodeWidth)): SignalStop[] {
  const out: SignalStop[] = [];
  if (edges) { for (const e of edges) edgeStops(d, carDegree, nodeWidth, e, out); }
  else { for (let e = 0, E = d.edges.a.length; e < E; e++) if (d.edges.flags[e] & (SIG_A | SIG_B)) edgeStops(d, carDegree, nodeWidth, e, out); }
  assignControllers(out, d);
  return inner.size ? out.filter((s) => !inner.has(laneKeyOf(s.edge, s.forward))) : out;
}

/** stopčáry jedné hrany (0–2 podle směrů se semaforem) */
function edgeStops(d: RoadGraphData, carDegree: ArrayLike<number>, nodeWidth: ArrayLike<number>, e: number, out: SignalStop[]): void {
  const f = d.edges.flags[e];
  if (!(f & (SIG_A | SIG_B))) return;
  const w = d.edges.way[e];
  const hw = d.ways.w[w] / 2;
  const oneway = (f & (CAR_F | CAR_B)) !== (CAR_F | CAR_B);
  const len = d.edges.len[e];
  for (let k = 0; k < 2; k++) {
    const forward = k === 0;
    if (!(f & (forward ? SIG_B : SIG_A))) continue;
    if (!(f & (forward ? CAR_F : CAR_B))) continue;
    const node = forward ? d.edges.b[e] : d.edges.a[e];
    const off = Math.min(len * 0.8, stopOffset(carDegree[node], nodeWidth[node], (d.nodes.flags[node] & NODE.CROSSING) !== 0));
    const s = forward ? len - off : off;
    const p = edgePointAt(d, e, s);
    const h = forward ? p.h : p.h > 0 ? p.h - Math.PI : p.h + Math.PI;
    out.push({ edge: e, forward, node, s, x: p.x, z: p.z, h, u0: oneway ? -hw : 0, u1: hw, ctrl: -1, group: 0 });
  }
}

/** uzly semaforů do této vzdálenosti (m) patří k jedné křižovatce (jednomu řadiči) */
export const CTRL_LINK = 45;
const cellKey = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);

/**
 * Sdruží stopčáry do řadičů podle blízkosti uzlů a určí skupinu fází (deterministicky). Řadič = souvislá skupina
 * uzlů spojených vzdáleností < CTRL_LINK, jeho id = nejmenší uzel skupiny. Sousedy hledá v mřížce s buňkou
 * CTRL_LINK (dřív porovnání každý s každým: ~2 800 uzlů Prahy trvalo ~0,3 s v jednom snímku, #89).
 */
export function assignControllers(stops: SignalStop[], d: RoadGraphData): void {
  const nodes = [...new Set(stops.map((s) => s.node))].sort((a, b) => a - b);
  const X = d.nodes.x, Z = d.nodes.z;
  const grid = new Map<number, number[]>();
  for (const n of nodes) {
    const k = cellKey(Math.floor(X[n] / CTRL_LINK), Math.floor(Z[n] / CTRL_LINK));
    let a = grid.get(k);
    if (!a) { a = []; grid.set(k, a); }
    a.push(n);
  }
  const ctrlOf = new Map<number, number>();
  const queue: number[] = [];
  for (const n of nodes) {
    if (ctrlOf.has(n)) continue;
    const c = n; // uzly jdou vzestupně, skupina se projde celá: id řadiče = nejmenší uzel skupiny
    ctrlOf.set(n, c);
    queue.push(n);
    while (queue.length) {
      const u = queue.pop()!;
      const ix = Math.floor(X[u] / CTRL_LINK), iz = Math.floor(Z[u] / CTRL_LINK);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const cell = grid.get(cellKey(ix + dx, iz + dz));
        if (!cell) continue;
        for (const v of cell) {
          if (ctrlOf.has(v)) continue;
          if (Math.hypot(X[u] - X[v], Z[u] - Z[v]) < CTRL_LINK) { ctrlOf.set(v, c); queue.push(v); }
        }
      }
    }
  }
  const axis = new Map<number, number>();
  for (const s of [...stops].sort((a, b) => a.node - b.node || a.edge - b.edge || Number(b.forward) - Number(a.forward))) {
    const c = ctrlOf.get(s.node)!;
    s.ctrl = c;
    if (!axis.has(c)) axis.set(c, s.h);
    const a = axis.get(c)!;
    // úhel mezi osami modulo π
    let diff = Math.abs((((s.h - a) % Math.PI) + Math.PI) % Math.PI);
    if (diff > Math.PI / 2) diff = Math.PI - diff;
    s.group = diff < Math.PI / 4 ? 0 : 1;
  }
}

/** připravené semafory pro dopravní AI: statistiky uzlů a stopčáry s řadiči */
export interface SignalPrep {
  carDegree: Uint8Array;
  nodeWidth: Float32Array;
  stops: SignalStop[];
  /** vynechané vnitřní stopčáry: auta je neznají, přechody na jejich místě si z nich berou řadič a fázi */
  innerStops: SignalStop[];
  /** směry hran uvnitř světelných křižovatek (innerStops.ts) */
  inner: Set<number>;
}

/** semafory celého grafu (worker silnic, záložně hlavní vlákno) */
export function prepareSignals(d: RoadGraphData, net: CarNet = carNet(d)): SignalPrep {
  const { carDegree, nodeWidth } = nodeStats(d, net);
  const inner = innerLanes(d, carDegree, nodeWidth, net);
  const stops: SignalStop[] = [], innerStops: SignalStop[] = [];
  for (const s of signalStops(d, carDegree, nodeWidth, undefined, new Set())) (inner.has(laneKeyOf(s.edge, s.forward)) ? innerStops : stops).push(s);
  return { carDegree, nodeWidth, inner, stops, innerStops };
}

/** všechny stopčáry v pořadí hran, i vnitřní (fáze přechodů) */
export function crossingStops(p: Pick<SignalPrep, 'stops' | 'innerStops'>): SignalStop[] {
  return [...p.stops, ...p.innerStops].sort((a, b) => a.edge - b.edge || Number(b.forward) - Number(a.forward));
}

/** počet čísel na stopčáru v zabaleném poli (packStops) */
const STOP_FIELDS = 11;

/** stopčáry do jednoho pole (předání z workeru bez klonování tisíců objektů) */
export function packStops(stops: readonly SignalStop[]): Float64Array {
  const a = new Float64Array(stops.length * STOP_FIELDS);
  stops.forEach((s, i) => {
    a.set([s.edge, s.forward ? 1 : 0, s.node, s.s, s.x, s.z, s.h, s.u0, s.u1, s.ctrl, s.group], i * STOP_FIELDS);
  });
  return a;
}

export function unpackStops(a: Float64Array): SignalStop[] {
  const out: SignalStop[] = [];
  for (let o = 0; o + STOP_FIELDS <= a.length; o += STOP_FIELDS) {
    out.push({ edge: a[o], forward: a[o + 1] === 1, node: a[o + 2], s: a[o + 3], x: a[o + 4], z: a[o + 5], h: a[o + 6], u0: a[o + 7], u1: a[o + 8], ctrl: a[o + 9], group: a[o + 10] === 1 ? 1 : 0 });
  }
  return out;
}

/** posun cyklu řadiče (desynchronizace sousedních křižovatek) */
export function ctrlOffset(ctrl: number): number {
  let x = (ctrl * 2654435761) >>> 0;
  x ^= x >>> 15;
  return (x % 1000) / 1000 * CYCLE;
}
