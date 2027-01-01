// Staničení AI je ve směru jízdy, profil vždy ve směru OSM.
import { EDGE, type RoadGraphData, type TunnelSpan } from '../data/roadCodec.mjs';

import { profileHeight } from '../data/tunnelProfile.mjs';
import type { RoadGraph } from './RoadGraph';

interface ProfileRow { station: number; y: number }
/** Hotová niveleta trouby i se zářezy před ústím. Mezi řádky je přímá; stejné zlomy má i osa trubky (`Bore.axis`). */
const portalProfiles = new WeakMap<RoadGraphData, Map<number, ProfileRow[]>>();

/**
 * Zářez na povrchové hraně před ústím: `atA` = k ústí je blíž začátek hrany, `from` = vzdálenost hrany od ústí, `y` výška vozovky
 * na jeho vnějším konci. Hrany jednoho zářezu jsou v seznamu od ústí ven.
 */
interface PortalLead { tube: number; end: 0 | 1; edge: number; atA: boolean; from: number; length: number; total: number; y: number; cover?: number; trim: number; flare?: BoreFlare;
  /** příčný profil silnice na vnějším konci: výška nad osou po 1 m zprava doleva při pohledu do tunelu */
  cross?: readonly number[] }
/** Jednostranné rozšíření ústí: od uzlu dovnitř, o `width` m u uzlu a po `length` metrech nic. `side` jako `Bore.mouth` (+1/−1). */
export interface BoreFlare { side: 1 | -1; width: number; length: number }
/** O kolik je trouba širší `s` metrů za uzlem ústí na straně `inner` (kladné jako `flare.side`). */
export const flareWidth = (flare: BoreFlare | undefined, s: number, inner: number): number =>
  flare && inner * flare.side > 0 && s >= -1 && s < flare.length ? flare.width * Math.min(1, 1 - s / flare.length) : 0;
const portalLeads = new WeakMap<RoadGraphData, PortalLead[]>();

const tubeSpans = (d: RoadGraphData, tube: number) =>
  [...d.tunnels ?? []].filter(([, span]) => span.tube === tube).sort((a, b) => a[1].s0 - b[1].s0);

/** Vozovka začne klesat `length` metrů před ústím. Povrchové hrany v grafu se nemění. */
export function setPortalLead(graph: RoadGraph, tube: number, end: 0 | 1, length: number, y: number,
  { cover, trim = 0, flare }: { cover?: number; trim?: number; flare?: BoreFlare } = {}): void {
  const { d } = graph, spans = tubeSpans(d, tube);
  const list = (portalLeads.get(d) ?? []).filter((l) => l.tube !== tube || l.end !== end);
  portalLeads.set(d, list);
  let node = end ? d.edges.b[spans.at(-1)![0]] : d.edges.a[spans[0][0]];
  // trubku se silnicí spojuje hrana nulové délky
  for (let from = 0; from < length;) {
    let best = -1;
    for (let k = graph.adjStart[node]; k < graph.adjStart[node + 1]; k++) {
      const e = graph.adjEdge[k];
      if (d.tunnels!.has(e) || list.some((l) => l.edge === e) || !(d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B))) continue;
      if (best < 0 || d.ways.w[d.edges.way[e]] > d.ways.w[d.edges.way[best]]) best = e;
    }
    if (best < 0) return;
    const atA = d.edges.a[best] === node, part = Math.min(d.edges.len[best], length - from);
    list.push({ tube, end, edge: best, atA, from, length: part, total: length, y, cover, trim, flare });
    from += part;
    node = atA ? d.edges.b[best] : d.edges.a[best];
  }
}

function profileAt(rows: readonly ProfileRow[], station: number): number {
  let lo = 0, hi = rows.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rows[m].station < station) lo = m; else hi = m; }
  const a = rows[lo], b = rows[hi];
  return a.y + (b.y - a.y) * Math.max(0, Math.min(1, (station - a.station) / (b.station - a.station || 1)));
}

/**
 * O kolik leží podlaha zářezu `side` metrů od osy výš než v ose. Na vnějším konci (`inward` = 0) navazuje na příčný
 * sklon silnice, do ústí se plynule srovná do roviny.
 */
function crossLift(cross: readonly number[] | undefined, total: number, inward: number, side: number): number {
  if (!cross || inward >= total) return 0;
  const at = Math.max(0, Math.min(cross.length - 1, side + (cross.length - 1) / 2)), i = Math.min(cross.length - 2, Math.floor(at));
  return (cross[i] + (cross[i + 1] - cross[i]) * (at - i)) * (1 - Math.max(0, inward) / total);
}

/** Podlaha trouby nebo zářezu před ní `right` metrů vpravo od osy ve směru jízdy; mimo ně `undefined`. */
export function tunnelFloor(d: RoadGraphData, edge: number, forward: boolean, s: number, right = 0): number | undefined {
  const span = d.tunnels?.get(edge);
  if (span) {
    const t = Math.max(0, Math.min(1, s / d.edges.len[edge]));
    const station = span.s0 + (span.s1 - span.s0) * (forward ? t : 1 - t);
    const rows = portalProfiles.get(d)?.get(span.tube);
    return rows ? profileAt(rows, station) : profileHeight(span, station);
  }
  const leads = portalLeads.get(d);
  if (!leads) return undefined;
  for (const lead of leads) {
    if (lead.edge !== edge) continue;
    const rows = portalProfiles.get(d)?.get(lead.tube);
    const along = forward === lead.atA ? s : d.edges.len[edge] - s;
    if (!rows || along > lead.length) return undefined;
    // první a poslední řádek leží na vnějším konci zářezu
    const inward = lead.total - lead.from - along;
    return profileAt(rows, lead.end ? rows.at(-1)!.station - inward : rows[0].station + inward)
      + crossLift(lead.cross, lead.total, inward, forward === lead.atA ? right : -right);
  }
  return undefined;
}

export interface BorePoint {
  x: number;
  z: number;
  y: number;
}
export interface TunnelContact extends BorePoint {
  hit: boolean;
  ceiling: number;
  /** strop nad běžnou šířkou trouby bez rozšíření pro sjezd, pro kolize nad ní; v rozšíření žádný */
  roof?: number;
  /** vzdálenost po ose od jejího začátku (m) */
  along: number;
}

function pointAtDistance(axis: readonly BorePoint[], distance: number) {
  let traversed = 0;
  for (let index = 1; index < axis.length; index++) {
    const a = axis[index - 1], b = axis[index];
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    if (traversed + length >= distance || index === axis.length - 1) {
      const t = Math.max(0, Math.min(1, (distance - traversed) / (length || 1)));
      return { x: a.x + dx * t, z: a.z + dz * t, y: a.y + (b.y - a.y) * t, dx, dz };
    }
    traversed += length;
  }
  const p = axis.at(-1)!;
  return { ...p, dx: 0, dz: 1 };
}

/**
 * Nejbližší okraj ulice nebo pěší cesty, která vede přes troubu za ústím (`from` metrů od začátku osy). Stačí, když do
 * jejího půdorysu zasáhne krajem. Souběžné pruhy a rampy se nepočítají.
 */
function portalCrossingLimit(graph: RoadGraph, axis: readonly BorePoint[], halfWidth: number, range: number, from = 0): number {
  const d = graph.d;
  const start = pointAtDistance(axis, from);
  const edges = graph.edgesNear(start.x, start.z, range + 25, edge => !d.tunnels?.has(edge));
  let limit = Infinity, station = 0;
  for (let i = 1; i < axis.length && station < range; i++) {
    const a = axis[i - 1], b = axis[i];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (!len) continue;
    for (const edge of edges) {
      const half = d.ways.w[d.edges.way[edge]] / 2;
      graph.forEachSeg(edge, (x, z, bx, bz) => {
        const ex = bx - x, ez = bz - z, el = Math.hypot(ex, ez), sine = Math.abs(dx * ez - dz * ex) / (len * el);
        if (!(sine >= 0.3)) return;
        for (let k = 0, n = Math.ceil(el / 0.5); k <= n; k++) {
          const px = x + ex * k / n - a.x, pz = z + ez * k / n - a.z;
          const s = (px * dx + pz * dz) / len, side = Math.abs(px * dz - pz * dx) / len;
          if (s < 0 || s > len || station + s <= from + 0.65 || station + s > range || side > halfWidth + half + 0.3) continue;
          limit = Math.min(limit, Math.max(from + 1, station + s - half - 0.35));
        }
      });
    }
    station += len;
  }
  return limit;
}

/** Nejvyšší sklon, kterým niveleta u ústí klesá pod terén (m/m). */
export const PORTAL_GRADE = 0.08;
/** Nadloží, od kterého může začít zakrytá trouba, nad světlou výškou 5 m (m). */
const COVER = 0.8;
/** Světlá výška trouby ve vzdálenosti `inset` od stěny (m), stejná jako u kreslené klenby. */
export const headroom = (inset: number, halfWidth: number): number =>
  inset < 0.55
    ? 3.3 + (inset * 0.75) / 0.55
    : inset < 1.6
      ? 4.05 + ((inset - 0.55) * 0.65) / 1.05
      : 4.7 + 0.3 * Math.min(1, (inset - 1.6) / (halfWidth - 1.6));
/** Kam až se od ústí hledá nízké nadloží (m). */
const COVER_RANGE = 300;

/** Vynechá body, které leží na přímce mezi sousedy s odchylkou do 1 cm. */
function straighten(rows: ProfileRow[]): ProfileRow[] {
  const out = [rows[0]];
  for (let from = 0; from < rows.length - 1;) {
    let to = from + 1;
    for (let next = from + 2; next < rows.length; next++) {
      const a = rows[from], b = rows[next];
      if (rows.slice(from + 1, next).some((p) =>
        Math.abs(a.y + (b.y - a.y) * (p.station - a.station) / (b.station - a.station) - p.y) > 0.01)) break;
      to = next;
    }
    out.push(rows[to]);
    from = to;
  }
  return out;
}

/**
 * Niveleta u ústí podle nadloží z DMR: tam, kde je trouba zakrytá, leží aspoň 5,8 m pod terénem a k ústí i od něj vede
 * nejvýš sklonem `PORTAL_GRADE`. Stejný profil čte AI, kolize i síť. Vrací vzdálenost obou čel od začátku a konce osy.
 */
export function applyPortalCoverProfiles(d: RoadGraphData, bores: readonly Bore[], height: (x: number, z: number) => number,
  graph?: RoadGraph): Map<number, [number, number]> {
  const profiles = new Map<number, ProfileRow[]>();
  const insets = new Map<number, [number, number]>();
  const crossingLimits = new Map<number, [number, number]>();
  for (const bore of bores) {
    const spans = tubeSpans(d, bore.id).map(([, span]) => span);
    if (!spans.length || bore.axis.length < 2) continue;
    const s0 = spans[0].s0, s1 = spans.at(-1)!.s1;
    const leads = [0, 1].map((end) => (portalLeads.get(d) ?? []).filter((l) => l.tube === bore.id && l.end === end));
    const lead = leads.map((list) => list.reduce((sum, l) => sum + l.length, 0));
    const letnaApproach = bore.id === LETNA_COVER.id && lead[0] > 0;
    const axisLength = bore.axis.slice(1).reduce((sum, point, index) =>
      sum + Math.hypot(point.x - bore.axis[index].x, point.z - bore.axis[index].z), 0);
    if (!(axisLength > 0) || !(s1 > s0)) continue;
    const range = Math.min(COVER_RANGE, Math.floor(axisLength / 2 - 1));
    const rows: ProfileRow[] = [];
    const faces: [number, number] = [range, range];
    const limits: [number, number] = [Infinity, Infinity];
    const scale = (s1 - s0) / (axisLength - lead[0] - lead[1]);
    const base = (station: number): number => {
      const out = station < s0 ? s0 - station : station > s1 ? station - s1 : 0, end = station > s1 ? 1 : 0;
      const mouth = profileHeight(end ? spans.at(-1)! : spans[0], end ? s1 : s0);
      if (out) return mouth + (leads[end][0].y - mouth) * out / lead[end];
      return profileHeight(spans.find((span) => station <= span.s1) ?? spans.at(-1)!, station);
    };
    // nejvyšší podlaha, při které zůstane trouba po celé šířce pod terénem
    const ground = (point: ReturnType<typeof pointAtDistance>, cover: number | undefined) => {
      const length = Math.hypot(point.dx, point.dz) || 1, nx = point.dz / length, nz = -point.dx / length;
      let lowest = Infinity;
      for (const fraction of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
        const offset = bore.halfWidth * fraction;
        const head = cover === undefined ? 5 + COVER : headroom(bore.halfWidth - Math.abs(offset), bore.halfWidth) + cover;
        lowest = Math.min(lowest, height(point.x + nx * offset, point.z + nz * offset) - head);
      }
      return lowest;
    };
    for (const end of [0, 1] as const) {
      const axis = end ? [...bore.axis].reverse() : bore.axis;
      const stationAt = (distance: number) => {
        const t = distance < lead[end] ? distance - lead[end] : (distance - lead[end]) * scale;
        return end ? s1 - t : s0 + t;
      };
      const limit = graph ? portalCrossingLimit(graph, axis, bore.halfWidth, Math.min(120, range), lead[end]) : Infinity;
      limits[end] = limit;
      const floors = Array.from({ length: range + 1 }, (_, distance) => base(stationAt(distance)));
      // Dolní ústí Letné má vlastní zásyp a pevné průčelí u nábřeží.
      if (letnaApproach && end) { faces[end] = 0; continue; }
      const roofs = floors.map((_, distance) => ground(pointAtDistance(axis, distance), leads[end][0]?.cover));
      const start = floors[0], steepest = (distance: number) => start - PORTAL_GRADE * distance;
      // čelo: první místo, kde se trouba pod terén vejde i nejvyšším sklonem; pod příčnou ulicí už musí být zakrytá
      let face = lead[end] + 1;
      while (face < range && roofs[face] < Math.min(floors[face], steepest(face))) face++;
      faces[end] = Math.min(range, face + 1);
      if (letnaApproach) {
        // Pevná niveleta. Zachovej dělení obou přechodnic jako v plainAxis, jen přidej příjezd.
        const offsets = [1, 2, 4, 6, 8].map(d => d * scale);
        for (const station of [s0 - lead[0], s0, ...offsets.map(d => s0 + d), ...offsets.map(d => s1 - d), s1])
          rows.push({ station, y: base(station) });
        continue;
      }
      const covered = Math.min(face, Math.floor(limit));
      const y = floors.map((floor, distance) => distance >= covered ? Math.min(floor, roofs[distance]) : floor);
      // Před ústím a za ním doplň sklony, přesná výška napojení na silnici zůstává.
      for (let i = y.length - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] + PORTAL_GRADE);
      for (let i = 1; i < y.length; i++) y[i] = Math.min(y[i], y[i - 1] + PORTAL_GRADE);
      y[0] = start;
      for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i], y[i - 1] - PORTAL_GRADE);
      rows.push(...y.map((value, distance) => ({ station: stationAt(distance), y: value })));
    }
    for (const end of [0, 1] as const) {
      // k Mrázovce od severu vede vodorovná mostovka
      if (!leads[end].length || leads[end][0].cover !== undefined) continue;
      const axis = end ? [...bore.axis].reverse() : bore.axis, p = axis[0], q = axis[1], l = Math.hypot(q.x - p.x, q.z - p.z);
      const steps = Math.round(bore.halfWidth);
      const cross = Array.from({ length: 2 * steps + 1 }, (_, i) =>
        height(p.x + (q.z - p.z) / l * (i - steps), p.z - (q.x - p.x) / l * (i - steps)) - leads[end][0].y);
      for (const l of leads[end]) l.cross = cross;
    }
    rows.sort((a, b) => a.station - b.station);
    profiles.set(bore.id, letnaApproach ? rows : straighten(rows));
    insets.set(bore.id, faces);
    crossingLimits.set(bore.id, limits);
  }
  const mouths = bores.flatMap((bore) => [0, 1].map((end) => {
    const axis = end ? [...bore.axis].reverse() : bore.axis;
    const a = axis[0], b = axis[1], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz) || 1;
    return { id: bore.id, end, x: a.x, z: a.z, dx: dx / length, dz: dz / length };
  }));
  const parent = mouths.map((_, index) => index);
  const root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]));
  for (let i = 0; i < mouths.length; i++) for (let j = i + 1; j < mouths.length; j++) {
    const a = mouths[i], b = mouths[j];
    if (Math.hypot(a.x - b.x, a.z - b.z) > 30 || a.dx * b.dx + a.dz * b.dz < 0.55) continue;
    const ra = root(i), rb = root(j);
    if (ra !== rb) parent[rb] = ra;
  }
  // Čela vedle sebe leží stejně daleko za ústím, zářez před ním může mít každá trouba jiný.
  const leadOf = (id: number, end: number) => (portalLeads.get(d) ?? []).reduce((sum, l) => sum + (l.tube === id && l.end === end ? l.length : 0), 0);
  const groupInset = new Map<number, number>();
  mouths.forEach((mouth, index) => {
    const group = root(index), inset = (insets.get(mouth.id)?.[mouth.end] ?? 0) - leadOf(mouth.id, mouth.end);
    groupInset.set(group, Math.max(groupInset.get(group) ?? 0, inset));
  });
  mouths.forEach((mouth, index) => {
    const pair = insets.get(mouth.id);
    const group = root(index);
    const limit = crossingLimits.get(mouth.id)?.[mouth.end] ?? Infinity;
    if (pair) pair[mouth.end] = Math.min((groupInset.get(group) ?? 0) + leadOf(mouth.id, mouth.end), limit);
  });
  portalProfiles.set(d, profiles);
  return insets;
}

/** Jedna ověřená nerozvětvená trouba. Kontext patra patří cestujícímu, nikoli světu. */
export class Bore {
  readonly name: string;
  readonly halfWidth: number;
  portalInsets: [number, number] = [0, 0];
  /** délka zářezu před ústím trouby (m), o tu je osa na každém konci delší */
  readonly leads: [number, number] = [0, 0];
  /** O kolik je zářez před ústím užší (m) kvůli rampě vedle něj; kladné vlevo při pohledu do tunelu, záporné vpravo. */
  readonly trims: [number, number] = [0, 0];
  readonly flares: [BoreFlare | undefined, BoreFlare | undefined] = [undefined, undefined];
  private readonly crosses: [readonly number[] | undefined, readonly number[] | undefined] = [undefined, undefined];
  readonly axis: BorePoint[] = [];
  /** staničení bodů osy (m) */
  private readonly along: number[] = [0];
  private cells = new Map<number, number[]>();
  // Lokální klíč mřížky v herním výřezu. Poloměr dotazu je výrazně menší než buňka.
  private key(x: number, z: number): number {
    return Math.floor(z / 32) * 65536 + Math.floor(x / 32);
  }
  constructor(
    readonly id: number,
    graph: RoadGraph
  ) {
    const edges = [...graph.d.tunnels!].filter(([, p]) => p.tube === id).sort((a, b) => a[1].s0 - b[1].s0);
    this.name = graph.d.names[graph.d.ways.name[graph.d.edges.way[edges[0][0]]]];
    this.halfWidth = graph.d.ways.w[graph.d.edges.way[edges[0][0]]] / 2;
    const rows = portalProfiles.get(graph.d)?.get(id);
    const leads = (portalLeads.get(graph.d) ?? []).filter((l) => l.tube === id);
    for (const l of leads) {
      this.leads[l.end] += l.length;
      this.trims[l.end] = l.trim;
      this.crosses[l.end] = l.cross;
      this.flares[l.end] = l.flare;
    }
    if (rows || leads.length) this.profiledAxis(graph, edges, leads, rows);
    else this.plainAxis(graph, edges);
    for (let i = 1; i < this.axis.length; i++)
      this.along.push(this.along[i - 1] + Math.hypot(this.axis[i].x - this.axis[i - 1].x, this.axis[i].z - this.axis[i - 1].z));
    const pad = this.halfWidth + 2;
    for (let i = 1; i < this.axis.length; i++) {
      const a = this.axis[i - 1],
        b = this.axis[i];
      for (let z = Math.floor((Math.min(a.z, b.z) - pad) / 32); z <= Math.floor((Math.max(a.z, b.z) + pad) / 32); z++)
        for (
          let x = Math.floor((Math.min(a.x, b.x) - pad) / 32);
          x <= Math.floor((Math.max(a.x, b.x) + pad) / 32);
          x++
        ) {
          const cell = z * 65536 + x;
          if (!this.cells.has(cell)) this.cells.set(cell, []);
          this.cells.get(cell)!.push(i);
        }
    }
  }

  private plainAxis(graph: RoadGraph, edges: readonly (readonly [number, TunnelSpan])[]): void {
    const mouthSamples = [1, 2, 4, 6, 8];
    for (const [e, p] of edges) {
      const length = graph.d.edges.len[e];
      const samples = [...(e === edges[0][0] ? mouthSamples : []),
          ...(e === edges.at(-1)![0] ? mouthSamples.map(d => length - d) : [])].sort((a,b)=>a-b);
      graph.forEachSeg(e, (x, z, bx, bz, s) => {
        this.axis.push({ x, z, y: tunnelFloor(graph.d, e, true, s)! });
        const ds = Math.hypot(bx - x, bz - z);
        // Pouze dvě přechodnice u ústí potřebují jemnější podélné dělení.
        for (const k of samples) {
          if (k <= s + 0.01 || k >= s + ds - 0.01) continue;
          this.axis.push({
            x: x + ((bx - x) * (k - s)) / ds,
            z: z + ((bz - z) * (k - s)) / ds,
            y: tunnelFloor(graph.d, e, true, k)!,
          });
        }
      });
      if (e === edges.at(-1)![0]) {
        const node = graph.d.edges.b[e];
        this.axis.push({ x: graph.d.nodes.x[node], z: graph.d.nodes.z[node], y: p.y1 });
      }
    }
  }

  /** Osa i se zářezy před ústím a se všemi zlomy nivelety, aby síť a kolize ležely přesně tam, kudy jede AI. */
  private profiledAxis(graph: RoadGraph, edges: readonly (readonly [number, TunnelSpan])[], leads: readonly PortalLead[],
    rows: readonly ProfileRow[] | undefined): void {
    const { d } = graph, line: { x: number; z: number; station: number }[] = [];
    const add = (e: number, forward: boolean, station: (s: number) => number, from: number, to: number) => {
      const len = d.edges.len[e], p = { x: 0, z: 0, h: 0 };
      const stops = [from, to];
      graph.forEachSeg(e, (_x, _z, _bx, _bz, s) => { const at = forward ? s : len - s; if (at > from + 0.01 && at < to - 0.01) stops.push(at); });
      for (const s of stops.sort((a, b) => a - b)) {
        graph.pointAt(e, forward ? s : len - s, p);
        const last = line.at(-1);
        if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.01) line.push({ x: p.x, z: p.z, station: station(s) });
      }
    };
    const s0 = edges[0][1].s0, s1 = edges.at(-1)![1].s1;
    for (const l of leads.filter((l) => !l.end).reverse())
      add(l.edge, !l.atA, (s) => s0 - l.from - (d.edges.len[l.edge] - s), d.edges.len[l.edge] - l.length, d.edges.len[l.edge]);
    for (const [e, p] of edges) add(e, true, (s) => p.s0 + (p.s1 - p.s0) * s / d.edges.len[e], 0, d.edges.len[e]);
    for (const l of leads.filter((l) => l.end))
      add(l.edge, l.atA, (s) => s1 + l.from + s, 0, l.length);
    let next = 0;
    line.forEach((q, i) => {
      const prev = line[i - 1];
      for (; rows && next < rows.length && rows[next].station < q.station + 0.01; next++) {
        const { station, y } = rows[next];
        if (!prev || station < prev.station + 0.01 || station > q.station - 0.01) continue;
        const t = (station - prev.station) / (q.station - prev.station);
        this.axis.push({ x: prev.x + (q.x - prev.x) * t, z: prev.z + (q.z - prev.z) * t, y });
      }
      this.axis.push({ x: q.x, z: q.z, y: rows ? profileAt(rows, q.station) : 0 });
    });
  }

  /** Výška podlahy nad osou ve staničení `along`, `side` metrů vlevo ve směru osy (dz, −dx). */
  lift(along: number, side: number): number {
    if (along < this.leads[0]) return crossLift(this.crosses[0], this.leads[0], along, side);
    const rest = this.along.at(-1)! - along;
    return rest < this.leads[1] ? crossLift(this.crosses[1], this.leads[1], rest, -side) : 0;
  }

  /** Podepsaná vzdálenost od roviny portálu (kladná dovnitř) a příčná poloha. */
  mouth(x: number, z: number, end: number) {
    const n = this.axis.length,
      a = this.axis[end ? n - 1 : 0],
      b = this.axis[end ? n - 2 : 1];
    const dx = b.x - a.x,
      dz = b.z - a.z,
      l = Math.hypot(dx, dz);
    return { s: ((x - a.x) * dx + (z - a.z) * dz) / l, side: ((x - a.x) * dz - (z - a.z) * dx) / l, y: a.y };
  }

  /** Leží místo v otevřeném zářezu před čelem trouby? */
  open({ along }: TunnelContact): boolean {
    return along < this.portalInsets[0] || along > this.along.at(-1)! - this.portalInsets[1];
  }

  /** Kolik metrů trouby zbývá z místa k ústí ve směru pohledu (dx, dz); v zářezu, mimo troubu a nad ní 0. */
  ahead(x: number, y: number, z: number, dx: number, dz: number): number {
    const c = this.contact(x, z, 0);
    if (!c || this.open(c) || y < c.y - 1 || y > c.y + 6) return 0;
    let i = 1;
    while (i < this.axis.length - 1 && this.along[i] < c.along) i++;
    const a = this.axis[i - 1], b = this.axis[i];
    return dx * (b.x - a.x) + dz * (b.z - a.z) > 0 ? this.along.at(-1)! - this.portalInsets[1] - c.along : c.along - this.portalInsets[0];
  }

  enters(p: BorePoint, x: number, z: number, r: number): boolean {
    for (const end of [0, 1]) {
      const port = this.axis[end ? this.axis.length - 1 : 0];
      if (Math.abs(x - port.x) > this.halfWidth + 8 || Math.abs(z - port.z) > this.halfWidth + 8) continue;
      const a = this.mouth(p.x, p.z, end),
        b = this.mouth(x, z, end);
      if (a.s <= 0 && b.s > 0) {
        const side = a.side + (b.side - a.side) * (-a.s / (b.s - a.s));
        if (Math.abs(p.y - a.y - crossLift(this.crosses[end], this.leads[end], 0, side)) < 1.6 && Math.abs(side) <= this.halfWidth - r) return true;
      }
      // sjezd do rozšíření: přijíždí šikmo a první řez trouby mine, vjede proto až u uzlu
      const flare = this.flares[end], at = this.leads[end];
      if (flare && a.s <= at && b.s > at) {
        const side = a.side + (b.side - a.side) * ((at - a.s) / (b.s - a.s));
        const floor = pointAtDistance(end ? [...this.axis].reverse() : this.axis, at).y;
        if (side * flare.side > 0 && Math.abs(p.y - floor) < 1.6 && Math.abs(side) <= this.halfWidth + flare.width - r) return true;
      }
    }
    return false;
  }

  contact(x: number, z: number, r: number): TunnelContact | null {
    const candidates = this.cells.get(this.key(x, z));
    if (!candidates) return null;
    let best = Infinity,
      at = 0,
      u = 0;
    for (const i of candidates) {
      const a = this.axis[i - 1],
        b = this.axis[i],
        dx = b.x - a.x,
        dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      const d = (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2;
      if (d < best) {
        best = d;
        at = i;
        u = t;
      }
    }
    if (
      (at === 1 && u === 0 && this.mouth(x, z, 0).s < 0) ||
      (at === this.axis.length - 1 && u === 1 && this.mouth(x, z, 1).s < 0)
    )
      return null;
    const a = this.axis[at - 1],
      b = this.axis[at],
      cx = a.x + (b.x - a.x) * u,
      cz = a.z + (b.z - a.z) * u;
    const along = this.along[at - 1] + (this.along[at] - this.along[at - 1]) * u;
    const dist = Math.sqrt(best), length = Math.hypot(b.x - a.x, b.z - a.z);
    const side = ((x - a.x) * (b.z - a.z) - (z - a.z) * (b.x - a.x)) / length;
    const end = along < this.portalInsets[0] ? 0 : along > this.along.at(-1)! - this.portalInsets[1] ? 1 : undefined;
    const trim = end === undefined ? 0 : this.trims[end], inner = end === 1 ? -side : side;
    const total = this.along.at(-1)!;
    const wide = flareWidth(this.flares[0], along - this.leads[0], side) + flareWidth(this.flares[1], total - along - this.leads[1], -side);
    const max = this.halfWidth + wide - (trim * inner > 0 ? Math.abs(trim) : 0) - r,
      k = dist > max ? max / dist : 1;
    const y = a.y + (b.y - a.y) * u + this.lift(along, side * k);
    const inset = Math.max(0, this.halfWidth + wide - dist);
    const head = headroom(Math.min(inset, this.halfWidth), this.halfWidth);
    return { x: cx + (x - cx) * k, z: cz + (z - cz) * k, y, ceiling: y + head, hit: dist > max, along,
      roof: dist > this.halfWidth ? undefined : y + headroom(this.halfWidth - dist, this.halfWidth) };
  }
}

/** Zásyp nad dolním ústím Letenského tunelu: výška nad podlahou portálu od koruny (0 m) po stráň (`length` za ní). */
export const LETNA_COVER = { id: 28273612, length: 11, front: 6.3, back: 8.9, side: 5.3 } as const;

/**
 * Boky zásypu za průčelím a opěrnými křídly [stranou, za průčelí, výška nad podlahou]. Mřížka terénu 10 m tam má až
 * 6 m hlubokou jámu. Obvod mimo zásyp leží nejvýš pár decimetrů nad kresleným terénem, svah z něj proto vystupuje sám.
 */
const COVER_SIDES: readonly (readonly (readonly [number, number, number])[])[] = [
  [[5.3, 0, 6.3], [10, 0, 5.5], [12, 11, 7.8], [5.3, 11, 8.9]],
  [[10, 0, 5.5], [12, -5, 0], [14, -2, 0.3], [17, 1, 3.1], [20, 6, 6.5], [16, 9, 5.9], [12, 11, 7.8]],
  [[-5.3, 0, 6.3], [-10, 0, 5.5], [-10, 8, 8.1], [-5.3, 11, 8.9]],
  [[-10, 0, 5.5], [-12, -5, 0], [-14, -2, 1.9], [-16.5, 1, 4.9], [-16, 4, 7.6], [-10, 8, 8.1]],
];

/** Plochy zásypu ve světě: vějíře trojúhelníků z prvního rohu. První plocha leží nad troubou. */
export function letnaCoverFaces({ axis }: Pick<Bore, 'axis'>): number[][][] {
  const p = axis.at(-1)!, q = axis.at(-2)!, l = Math.hypot(p.x - q.x, p.z - q.z), dx = (q.x - p.x) / l, dz = (q.z - p.z) / l;
  const { length, front, back, side } = LETNA_COVER;
  return [[[side, 0, front], [-side, 0, front], [-side, length, back], [side, length, back]], ...COVER_SIDES]
    .map((face) => face.map(([u, s, y]) => [p.x + u * dz + s * dx, p.y + y, p.z - u * dx + s * dz]));
}

/** Výška zásypu v bodě (kreslí se stejné trojúhelníky). */
export function coverHeightAt(faces: readonly (readonly number[][])[], x: number, z: number): number | undefined {
  let top: number | undefined;
  for (const [a, ...rest] of faces) for (let i = 1; i < rest.length; i++) {
    const b = rest[i - 1], c = rest[i], d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    const v = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d, w = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
    if (v < -1e-6 || w < -1e-6 || v + w > 1 + 1e-6) continue;
    const y = a[1] + (b[1] - a[1]) * v + (c[1] - a[1]) * w;
    if (top === undefined || y > top) top = y;
  }
  return top;
}

/** Podlaha otevřeného zářezu před čelem trouby: terén nad ní je vyříznutý, chodí a jezdí se po vozovce. */
export function portalFloorAt(bores: readonly Bore[]): (x: number, z: number) => number | undefined {
  const mouths = bores.flatMap((bore) => bore.portalInsets.map((inset, end) => ({ bore, p: bore.axis.at(end ? -1 : 0)!, r: inset + bore.halfWidth })))
    .filter(({ bore, r }) => r > bore.halfWidth);
  return (x, z) => {
    for (const { bore, p, r } of mouths) {
      if (Math.abs(x - p.x) > r || Math.abs(z - p.z) > r) continue;
      const c = bore.contact(x, z, 0);
      if (c && !c.hit && bore.open(c)) return c.y;
    }
  };
}

/** Výška stropu pro povrchové kolize nad troubou (bez vlivu mimo její půdorys a zásyp nad Letenským ústím). */
export function portalRoofAt(bores: readonly Bore[]): (x: number, z: number) => number | undefined {
  const box = (xs: number[], zs: number[], r: number) => ({ x0: Math.min(...xs) - r, x1: Math.max(...xs) + r, z0: Math.min(...zs) - r, z1: Math.max(...zs) + r });
  const rects = bores.map(bore => ({ bore, ...box(bore.axis.map(p => p.x), bore.axis.map(p => p.z), bore.halfWidth) }));
  const letna = bores.find((b) => b.id === LETNA_COVER.id), faces = letna ? letnaCoverFaces(letna) : [], all = faces.flat();
  const near = box(all.map((p) => p[0]), all.map((p) => p[2]), 0);
  return (x, z) => {
    if (x >= near.x0 && x <= near.x1 && z >= near.z0 && z <= near.z1) {
      const y = coverHeightAt(faces, x, z);
      if (y !== undefined) return y;
    }
    for (const a of rects) if (x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1) {
      const p = a.bore.contact(x, z, 0);
      // nad rozšířením se chodí po terénu, klenba tam těsně za čelem vystupuje o pár decimetrů
      if (p && !p.hit && p.roof !== undefined) return p.roof;
    }
  };
}
