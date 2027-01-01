// Svislé dopravní značky odvozené ze silničního grafu (#213), bez přestavby dat. Čistá logika bez three.js.
// Pravidla:
// - IP6 „Přechod pro chodce“ u nesemaforových přechodů: oboustranná značka na obou koncích přechodu,
// - P4 „Dej přednost v jízdě!“ a P6 „Stůj, dej přednost v jízdě!“ z uzlů OSM highway=give_way / stop, směr
//   ke křižovatce; u neoznačených křižovatek vedlejší silnice s hlavní silnicí vyšší třídy P4 na vedlejší
//   a P2 „Hlavní pozemní komunikace“ na hlavní,
// - IP4b „Jednosměrný provoz“ na začátku a B2 „Zákaz vjezdu všech vozidel“ na konci jednosměrky u křižovatky,
// - chodecké semafory na obou koncích semaforového přechodu (hlavu a světla kreslí TrafficRender).
// Poloha je pata sloupku, h natočení modelu (model hledí do +z, +z → (sin h, cos h)), tedy směr, kam hledí líc.
import { kerbToKerb } from '../data/parizskaParking.mjs';
import { EDGE, NODE, WAY, ROAD_CLASSES, type RoadGraphData } from '../data/roadCodec.mjs';
import type { Crossing } from './crossings';
import { edgePointAt, type SignalStop } from './signals';
import { tunnelFloor } from './tunnels';
import type { Spot, TramClearance } from '../transit/tramClearance';
import type { Collision } from '../world/Collision';

export const SIGN_KINDS = ['crossing', 'giveWay', 'stop', 'mainRoad', 'oneWay', 'noEntry', 'pedSignal'] as const;
export type SignKind = typeof SIGN_KINDS[number];

/** Bod v ose konkrétní hrany. Stanice se měří od uzlu a. */
export interface SignRoad extends Spot { edge: number; s: number }
export interface SignPlace { kind: SignKind; x: number; z: number; h: number; y?: number; crossing?: Crossing; road?: SignRoad }

/** co pravidla potřebují ze silničního grafu (RoadGraph to splňuje) */
export interface SignGraph {
  d: RoadGraphData;
  adjStart: ArrayLike<number>;
  adjEdge: ArrayLike<number>;
  carDegree: ArrayLike<number>;
  nodeWidth: ArrayLike<number>;
}

/** sloupek značky od okraje vozovky (m); norma: hrana značky ≥ 0,5 m od vozovky */
export const SIGN_KERB = 0.55;
/** značka u přechodu stojí kousek před ním (podél silnice), aby nestála v cestě chodcům na zebře */
export const CROSSING_SHIFT = 2.4;
/** chodecký semafor vedle přechodu (podél silnice od osy přechodu) */
export const PED_SIGNAL_SHIFT = 2.2;
/** nejkratší hrana, na kterou se dává P4 / IP4b / B2 (kratší jsou spojky uvnitř křižovatek) */
export const MIN_EDGE = 12;
/** značky téhož druhu blíž než toto se nezdvojují (m) */
export const DEDUP = 4;
/** Rozdíl výšek sloupků v témže patře při deduplikaci (m). */
export const POST_LEVEL = 1.25;

/** místo pro sloupek: (ox, oz) = směr od silnice, r = poloměr toho, co na něm je; bridge = stojí na mostě; null = není kam, vynechat */
export type SignFit = (x: number, z: number, ox: number, oz: number, r: number, bridge?: boolean) => Spot | null;
const ANYWHERE: SignFit = (x, z) => ({ x, z });
/** polovina šířky tabule značky, hlavy chodeckého a vozidlového semaforu (m) */
const PLATE_R = 0.35, PED_R = 0.2, HEAD_R = 0.25;

const kerbs = (d: RoadGraphData, e: number): number => kerbToKerb(d.ways.id[d.edges.way[e]], d.ways.w[d.edges.way[e]]);

/** o kolik smí sloupek z místa u obrubníku couvnout před domem k vozovce (m); u vozovky mu zbude 0,2 m */
const KERB_BACK = SIGN_KERB - 0.2;

/**
 * Sloupky mimo průjezdný profil tramvají, mimo vozovky a mimo domy. `indoors` = bod je pod domem, i v podloubí a průjezdu:
 * značka ustoupí k obrubníku před sloupy, a když tam není místo ani na tabuli, vynechá se.
 */
export function signFit(g: SignGraph & { edgesNear(x: number, z: number, r: number, filter?: (e: number) => boolean): number[] }, tram: TramClearance | null | undefined, indoors?: (x: number, z: number) => boolean, street?: StreetHeight): SignFit {
  const fit = tramFit(g, tram), base = street ? onStreet(fit, street, offRoad(g), tram) : fit;
  if (!indoors) return base;
  return (x, z, ox, oz, r, bridge) => {
    const p = base(x, z, ox, oz, r, bridge);
    if (!p || !(indoors(p.x, p.z) || indoors(p.x + ox * r, p.z + oz * r))) return p;
    for (let d = 0.05; d < KERB_BACK + 0.01; d += 0.05) {
      const q = { x: p.x - ox * d, z: p.z - oz * d };
      if (!indoors(q.x, q.z) && !indoors(q.x + ox * r, q.z + oz * r)) return tram?.blocked(q.x, q.z, r, bridge) ? null : q;
    }
    return indoors(p.x, p.z) ? null : p;
  };
}

/** jak daleko od sloupku k vozovce se zjišťuje výška ulice, o kolik níž už sloupek stojí mimo ni, kam až smí couvnout a kam se posunout podél ní (m) */
const STREET_IN = 3, STREET_DROP = 1, STREET_ALONG = 8;
/** výška ulice nad zemí i těsně vedle ní a skutečná výška, na které sloupek stojí, i s mostovkou (`Collision`) */
export interface StreetHeight { standAt(x: number, z: number): number; streetAbove(x: number, z: number): number; topAt(x: number, z: number): number }
/**
 * Ulice zvednutá nad zem (konec mostu na nábřeží): místo za jejím krajem je o patro níž na náplavce, sloupek proto
 * ustoupí zpátky na ulici nebo podél ní, vždy mimo vozovku (`free`). Sloupek ve výšce ulice nebo mostovky se nehne.
 */
export function onStreet(fit: SignFit, street: StreetHeight, free: (x: number, z: number) => boolean, tram?: Pick<TramClearance, 'blocked' | 'between'> | null): SignFit {
  return (x, z, ox, oz, r, bridge) => {
    const p = fit(x, z, ox, oz, r, bridge);
    if (!p) return p;
    const ix = p.x - ox * STREET_IN, iz = p.z - oz * STREET_IN;
    if (street.streetAbove(ix, iz) < STREET_DROP) return p;
    const y = street.standAt(ix, iz), level = (a: number, b: number) => street.topAt(a, b) > y - STREET_DROP;
    // stojí ve výšce ulice, nebo na jiné zvednuté ulici pod ní
    const land = street.standAt(p.x, p.z) - street.streetAbove(p.x, p.z);
    if (level(p.x, p.z) || street.topAt(p.x, p.z) > land + STREET_DROP) return p;
    let best: Spot | null = null, near = Infinity;
    for (let s = -STREET_ALONG; s <= STREET_ALONG; s += 0.4) for (let d = 0; d <= STREET_IN; d += 0.2) {
      const q = { x: p.x - ox * d - oz * s, z: p.z - oz * d + ox * s }, l = Math.hypot(d, s);
      if (l < near && level(q.x, q.z) && free(q.x, q.z) && !tram?.blocked(q.x, q.z, r, bridge) && !tram?.between(q.x, q.z)) { best = q; near = l; }
    }
    // na ulici místo není: o málo níž u ní sloupek zůstane, na náplavku o patro níž nepatří
    return best ?? (y - street.topAt(p.x, p.z) > 2 ? null : p);
  };
}

type FitGraph = Parameters<typeof signFit>[0];
/** místo mimo vozovky, u kraje zbývá 0,2 m */
const offRoad = (g: FitGraph) => (x: number, z: number): boolean => {
  for (const e of g.edgesNear(x, z, 12, (o) => carEdge(g.d, o))) if (edgeDist(g.d, e, x, z) < kerbs(g.d, e) / 2 + 0.2) return false;
  return true;
};
function tramFit(g: FitGraph, tram: TramClearance | null | undefined): SignFit {
  if (!tram) return ANYWHERE;
  const free = offRoad(g);
  return (x, z, ox, oz, r, bridge) => tram.fit(x, z, ox, oz, r, free, bridge);
}

/** vzdálenost bodu od osy hrany (m) */
export function edgeDist(d: RoadGraphData, e: number, x: number, z: number): number {
  const k1 = d.edges.shapeStart[e + 1];
  let ax = d.nodes.x[d.edges.a[e]], az = d.nodes.z[d.edges.a[e]], best = Infinity;
  for (let k = d.edges.shapeStart[e]; k <= k1; k++) {
    const last = k === k1, bx = last ? d.nodes.x[d.edges.b[e]] : d.shape[2 * k], bz = last ? d.nodes.z[d.edges.b[e]] : d.shape[2 * k + 1];
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    ax = bx; az = bz;
  }
  return best;
}

/** leží hrana na mostě? */
export const onBridge = (d: RoadGraphData, e: number): boolean => (d.edges.flags[e] & EDGE.BRIDGE) !== 0;

type SignGround = Pick<Collision, 'streetAt' | 'standAt'> & {
  bridges: Pick<Collision['bridges'], 'deckAt' | 'roadDeckAt'>
};
const DECK_TOLERANCE = 1.25;

/** Podpěru hledáme v patře řízené silnice. Bez podpěry v daném patře sloupek vynecháme. */
export function roadSignHeight(d: RoadGraphData, road: SignRoad, p: Spot, collision: SignGround,
  base: number, portalCut = false): number | null {
  if (d.tunnels?.size) {
    const axis = edgePointAt(d, road.edge, road.s);
    const fx = Math.sin(axis.h), fz = Math.cos(axis.h), dx = p.x - axis.x, dz = p.z - axis.z;
    const s = Math.max(0, Math.min(d.edges.len[road.edge], road.s + fx * dx + fz * dz));
    const y = tunnelFloor(d, road.edge, true, s, -fz * dx + fx * dz);
    if (y !== undefined) return y;
  }
  if (portalCut) return null;

  const { bridges } = collision, id = d.ways.id[d.edges.way[road.edge]];
  // Společné desky historických mostů mohou pokrývat několik os OSM bez vlastního ID.
  const level = bridges.roadDeckAt(road.x, road.z, id) ??
    (onBridge(d, road.edge) ? bridges.deckAt(road.x, road.z) : null);
  if (level !== null) {
    const own = bridges.roadDeckAt(p.x, p.z, id);
    if (own !== null && Math.abs(own - level) <= DECK_TOLERANCE) return own;
    const support = bridges.deckAt(p.x, p.z, level + DECK_TOLERANCE);
    return support !== null && support >= level - DECK_TOLERANCE ? support : null;
  }
  // Semafor pod cizí mostovkou nesmí převzít její výšku.
  const overhead = bridges.deckAt(p.x, p.z);
  return overhead !== null && Math.abs(base - overhead) < 0.1 && base > collision.streetAt(road.x, road.z).y + DECK_TOLERANCE
    ? Math.min(base, collision.standAt(p.x, p.z)) : base;
}

/** Uzel přechodu může spojovat dvě hrany téže ulice. Upřednostni hranu s vlastním výškovým profilem. */
export function crossingRoad(d: RoadGraphData, c: Crossing): SignRoad {
  const edge = c.edges.find(e => d.tunnels?.has(e) || onBridge(d, e)) ?? c.edges[0];
  return { x: c.x, z: c.z, edge, s: d.edges.a[edge] === c.node ? 0 : d.edges.len[edge] };
}

/** Nejprve vyber patro přechodu, pak podpěru pod odsunutým sloupkem. */
export function pedSignalHeight(d: RoadGraphData, c: Crossing, p: Spot,
  collision: Pick<Collision, 'streetAt' | 'standAt'> & { bridges: Pick<Collision['bridges'], 'deckAt' | 'roadDeckAt'> }, base: number): number {
  const { bridges } = collision;
  const ways = c.edges.filter(edge => onBridge(d, edge)).map(edge => d.ways.id[d.edges.way[edge]]);
  let level: number | null = null;
  for (const id of ways) {
    const height = bridges.roadDeckAt(c.x, c.z, id);
    if (height === null) continue;
    level = height;
    break;
  }
  // Společná deska nebo nájezd může být širší než OSM úsek mostu. Přechod
  // bez mostního úseku uznej jen tam, kde ulice na desku přímo navazuje.
  if (level === null) {
    const street = collision.streetAt(c.x, c.z);
    if (street.bridge && (ways.length || street.y <= collision.standAt(c.x, c.z) + 1)) level = street.y;
  }
  if (level === null) return base;
  const post = bridges.deckAt(p.x, p.z, level + 1.25);
  return post !== null && post >= level - 1.25 ? Math.max(base, post) : base;
}

/** sloupek semaforu pro auta: vpravo za stopčárou */
export function signalPole(s: SignalStop, fit: SignFit = ANYWHERE, bridge?: boolean): Spot | null {
  const fx = Math.sin(s.h), fz = Math.cos(s.h), off = s.u1 + 0.9;
  return fit(s.x - fz * off + fx * 0.6, s.z + fx * off + fz * 0.6, -fz, fx, HEAD_R, bridge);
}

const CLS = (name: string) => ROAD_CLASSES.indexOf(name);
const TIER = new Map<number, number>([
  [CLS('motorway'), 4], [CLS('trunk'), 4], [CLS('primary'), 4], [CLS('secondary'), 3], [CLS('tertiary'), 2],
  [CLS('unclassified'), 1], [CLS('residential'), 1],
  [CLS('primary_link'), 3], [CLS('secondary_link'), 2], [CLS('tertiary_link'), 1], [CLS('trunk_link'), 3],
]);
/** význam silnice pro přednost (0 = obslužná, obytná zóna a jiné bez značení) */
export const tierOf = (cls: number): number => TIER.get(cls) ?? 0;

const carEdge = (d: RoadGraphData, e: number) => (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0 && d.edges.a[e] !== d.edges.b[e];

/** bod na hraně ve vzdálenosti s od uzlu n (po tvaru) a směr jízdy od n v tom místě */
export function pointFrom(d: RoadGraphData, e: number, n: number, s: number): { x: number; z: number; h: number } {
  const atA = d.edges.a[e] === n;
  const k0 = d.edges.shapeStart[e], k1 = d.edges.shapeStart[e + 1];
  const pts: number[] = [d.nodes.x[d.edges.a[e]], d.nodes.z[d.edges.a[e]]];
  for (let k = k0; k < k1; k++) pts.push(d.shape[k * 2], d.shape[k * 2 + 1]);
  pts.push(d.nodes.x[d.edges.b[e]], d.nodes.z[d.edges.b[e]]);
  if (!atA) { const r: number[] = []; for (let i = pts.length - 2; i >= 0; i -= 2) r.push(pts[i], pts[i + 1]); pts.splice(0, pts.length, ...r); }
  let acc = 0, h = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const dx = pts[i + 2] - pts[i], dz = pts[i + 3] - pts[i + 1], l = Math.hypot(dx, dz);
    if (l < 1e-6) continue;
    h = Math.atan2(dx, dz);
    if (acc + l >= s) { const t = (s - acc) / l; return { x: pts[i] + dx * t, z: pts[i + 1] + dz * t, h }; }
    acc += l;
  }
  return { x: pts[pts.length - 2], z: pts[pts.length - 1], h };
}

/** přechod má značky nebo chodecké semafory (ne místo pro přecházení, ne v obytné a pěší zóně a na účelových cestách) */
export function crossingSigned(d: RoadGraphData, c: Crossing): boolean {
  const cls = c.edges.length ? d.ways.cls[d.edges.way[c.edges[0]]] : -1;
  if (cls < 0 || d.nodes.flags[c.node] & NODE.UNMARKED) return false;
  return cls !== CLS('living_street') && cls !== CLS('pedestrian') && cls !== CLS('service_minor');
}

/** konec přechodu je na chodníku (half = (hw + 1,1) / sin šikmosti), sloupek stojí u obrubníku */
const kerbDist = (c: Crossing) => c.half * (c.hw + SIGN_KERB) / (c.hw + 1.1);

/**
 * Chodecké semafory semaforového přechodu: na obou koncích vedle zebry, líc k protějšímu konci (chodec vidí
 * semafor přes silnici). Sdílí StreetSigns (sloupek a hlava) i TrafficRender (rozsvícená čočka).
 */
export function pedSignalPoses(c: Crossing, fit: SignFit = ANYWHERE, bridge?: boolean): { x: number; z: number; h: number }[] {
  const a = kerbDist(c), rx = c.az, rz = -c.ax;
  return ([0, 1] as const).flatMap((k) => {
    const sg = k === 0 ? -1 : 1, t = PED_SIGNAL_SHIFT * (k === 0 ? 1 : -1);
    const p = fit(c.x + c.ax * a * sg + rx * t, c.z + c.az * a * sg + rz * t, c.ax * sg, c.az * sg, PED_R, bridge);
    return p ? [{ ...p, h: Math.atan2(-c.ax * sg, -c.az * sg) }] : [];
  });
}

/**
 * Světla na postavených sloupcích: sloupek stojí na ose přechodu proti stejnému konci, jen může být odsunutý mimo koleje.
 * Semafor bez sloupku (sloučený s vedlejším, v budově, bez místa) světlo nemá, viselo by ve vzduchu.
 */
type PedPost = Spot & { h: number; node?: number; y?: number };
export function onPosts<T extends PedPost>(poses: readonly T[], posts: readonly PedPost[]): (T & { y?: number })[] {
  return poses.flatMap((p) => {
    const fx = Math.sin(p.h), fz = Math.cos(p.h);
    let best: PedPost | null = null, bd = POST_SHIFT;
    for (const q of posts) {
      if (p.node !== q.node) continue;
      const dx = q.x - p.x, dz = q.z - p.z, along = Math.abs(dx * fx + dz * fz);
      if (along < bd && Math.abs(dx * fz - dz * fx) < 0.05 && Math.cos(q.h - p.h) > 0.99) { best = q; bd = along; }
    }
    return best ? [{ ...p, x: best.x, z: best.z, y: best.y ?? p.y }] : [];
  });
}
/** sloupek ustoupí před tramvají nejvýš o tolik m (TramClearance.fit) */
const POST_SHIFT = 9.3;

/** vozidla smí jet po hraně e od uzlu n dál */
const canLeave = (d: RoadGraphData, e: number, n: number) => (d.edges.flags[e] & (d.edges.a[e] === n ? EDGE.CAR_F : EDGE.CAR_B)) !== 0;
/** vozidla smí jet po hraně e k uzlu n */
const canReach = (d: RoadGraphData, e: number, n: number) => (d.edges.flags[e] & (d.edges.a[e] === n ? EDGE.CAR_B : EDGE.CAR_F)) !== 0;

/**
 * Značka vpravo u silnice: vozidlo na hraně e jede k uzlu n (toward = true) nebo od něj, značka stojí `s` metrů
 * od n po hraně; líc hledí proti jízdě (k přijíždějícím).
 */
function roadside(g: SignGraph, kind: SignKind, e: number, n: number, s: number, toward: boolean, fit: SignFit): SignPlace[] {
  const d = g.d, along = Math.min(s, d.edges.len[e] * 0.6), p = pointFrom(d, e, n, along);
  // směr jízdy: od n = p.h, k n = opačně
  const h = toward ? p.h + Math.PI : p.h;
  const fx = Math.sin(h), fz = Math.cos(h);
  const off = kerbs(d, e) / 2 + SIGN_KERB;
  // vpravo od směru jízdy = (−fz, fx)
  const q = fit(p.x - fz * off, p.z + fx * off, -fz, fx, PLATE_R, onBridge(d, e));
  const road = { x: p.x, z: p.z, edge: e, s: d.edges.a[e] === n ? along : d.edges.len[e] - along };
  return q ? [{ kind, ...q, h: h + Math.PI, road }] : [];
}

/**
 * Značky pro uzly `nodes` (např. uzly jedné dlaždice) a přechody `crossings` téže oblasti. `signalNode` = uzel
 * se semafory (stopčára nebo OSM traffic_signals): tam se přednost značkami neurčuje.
 */
export function placeSigns(g: SignGraph, nodes: Iterable<number>, crossings: readonly Crossing[], signalNode: (n: number) => boolean,
  fit: SignFit = ANYWHERE, height?: (s: SignPlace) => number | null): SignPlace[] {
  const d = g.d, out: SignPlace[] = [];
  const living = CLS('living_street'), pedestrian = CLS('pedestrian'), service = CLS('service'), minorSvc = CLS('service_minor');
  // ---- přechody ----
  for (const c of crossings) {
    if (!crossingSigned(d, c)) continue;
    const road = crossingRoad(d, c);
    if (c.ctrl >= 0) { for (const p of pedSignalPoses(c, fit, onBridge(d, road.edge))) out.push({ kind: 'pedSignal', ...p, crossing: c, road }); continue; }
    const a = kerbDist(c);
    for (const k of [0, 1] as const) {
      const sg = k === 0 ? -1 : 1;
      const bx = c.x + c.ax * a * sg, bz = c.z + c.az * a * sg;
      // oboustranná IP6 kolmo k silnici; stojí před přechodem pro jízdu, která má tento konec vpravo
      // (vpravo od směru (fx, fz) je (−fz, fx) = sg · osa)
      const fx = c.az * sg, fz = -c.ax * sg;
      const p = fit(bx - fx * CROSSING_SHIFT, bz - fz * CROSSING_SHIFT, c.ax * sg, c.az * sg, PLATE_R, onBridge(d, road.edge));
      if (p) out.push({ kind: 'crossing', ...p, h: Math.atan2(-fx, -fz), crossing: c, road });
    }
  }
  // ---- přednost a jednosměrky ----
  const tagged: number[] = [];
  const nodeSet = new Set<number>();
  for (const n of nodes) nodeSet.add(n);
  for (const n of nodeSet) {
    const f = d.nodes.flags[n];
    if (f & (NODE.GIVE_WAY | NODE.STOP)) { tagged.push(n); placeTagged(g, n, (f & NODE.STOP) ? 'stop' : 'giveWay', out, fit); }
  }
  const nearTagged = (x: number, z: number, r: number) => {
    for (const t of tagged) if (Math.hypot(d.nodes.x[t] - x, d.nodes.z[t] - z) < r) return true;
    return false;
  };
  for (const n of nodeSet) {
    if (g.carDegree[n] < 3 || signalNode(n)) continue;
    const edges: number[] = [];
    for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
      const e = g.adjEdge[k];
      if (!carEdge(d, e)) continue;
      const cls = d.ways.cls[d.edges.way[e]];
      if (cls === minorSvc) continue;
      edges.push(e);
    }
    if (edges.length < 3) continue;
    // kruhový objezd: přednost dává vjezd (značí se jinak), tady nic
    if (edges.some((e) => d.ways.flags[d.edges.way[e]] & WAY.ROUNDABOUT)) continue;
    const tiers = edges.map((e) => tierOf(d.ways.cls[d.edges.way[e]]));
    const top = Math.max(...tiers);
    const mains = edges.filter((_, i) => tiers[i] === top);
    // hlavní silnice = právě dvě větve nejvyšší třídy (průběžná ulice), vedlejší aspoň o třídu níž
    if (top >= 1 && mains.length === 2 && tiers.some((t) => t < top)) {
      let any = false;
      edges.forEach((e, i) => {
        if (tiers[i] === top || d.edges.len[e] < MIN_EDGE || !canReach(d, e, n)) return;
        const cls = d.ways.cls[d.edges.way[e]];
        // výjezd z obytné zóny, pěší zóny a od domu je bez značky (přednost plyne z pravidel)
        if (cls === living || cls === pedestrian || cls === service) return;
        if (nearTagged(d.nodes.x[n], d.nodes.z[n], 40)) return;
        out.push(...roadside(g, 'giveWay', e, n, g.nodeWidth[n] / 2 + 2, true, fit));
        any = true;
      });
      if (any) for (const e of mains) {
        if (d.edges.len[e] < 30 || !canReach(d, e, n)) continue;
        out.push(...roadside(g, 'mainRoad', e, n, g.nodeWidth[n] / 2 + 12, true, fit));
      }
    }
    // jednosměrky: IP4b na vjezdu, B2 na výjezdu do křižovatky
    for (const e of edges) {
      const fl = d.edges.flags[e];
      if ((fl & EDGE.CAR_F) && (fl & EDGE.CAR_B)) continue;
      const w = d.edges.way[e], cls = d.ways.cls[w];
      if (d.edges.len[e] < MIN_EDGE || tierOf(cls) > 2 || cls === service || cls === living) continue;
      if (canLeave(d, e, n)) out.push(...roadside(g, 'oneWay', e, n, g.nodeWidth[n] / 2 + 2, false, fit));
      else out.push(...roadside(g, 'noEntry', e, n, g.nodeWidth[n] / 2 + 1.5, false, fit));
    }
  }
  return dedup(height ? out.flatMap(s => {
    const y = height(s);
    return y === null ? [] : [{ ...s, y }];
  }) : out);
}

/** P4 / P6 z OSM uzlu: směr ke křižovatce, do které vedlejší silnice ústí (jinak nic) */
function placeTagged(g: SignGraph, n: number, kind: 'giveWay' | 'stop', out: SignPlace[], fit: SignFit): void {
  const d = g.d;
  if (g.carDegree[n] >= 3) return;
  let best = -1, bd = Infinity;
  for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
    const e = g.adjEdge[k];
    if (!carEdge(d, e) || !canLeave(d, e, n)) continue;
    const o = d.edges.a[e] === n ? d.edges.b[e] : d.edges.a[e];
    if (g.carDegree[o] < 3) continue;
    const l = d.edges.len[e];
    if (l < 40 && l < bd) { bd = l; best = e; }
  }
  if (best < 0) return;
  // vozidlo jede od n ke křižovatce: značka v uzlu n vpravo, líc proti jízdě
  out.push(...roadside(g, kind, best, n, 0, false, fit));
}

function dedup(list: SignPlace[]): SignPlace[] {
  const out: SignPlace[] = [];
  const grid = new Map<string, SignPlace[]>();
  for (const s of list) {
    const ix = Math.floor(s.x / DEDUP), iz = Math.floor(s.z / DEDUP);
    let dup = false;
    for (let j = -1; j <= 1 && !dup; j++) for (let i = -1; i <= 1 && !dup; i++) {
      for (const o of grid.get(`${ix + i},${iz + j}`) ?? []) {
        if (o.kind === s.kind && Math.abs((o.y ?? 0) - (s.y ?? 0)) < POST_LEVEL && Math.hypot(o.x - s.x, o.z - s.z) < DEDUP) {
          dup = true;
          break;
        }
      }
    }
    if (dup) continue;
    const k = `${ix},${iz}`;
    let a = grid.get(k);
    if (!a) { a = []; grid.set(k, a); }
    a.push(s);
    out.push(s);
  }
  return out;
}
