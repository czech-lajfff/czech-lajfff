import { QUAY_STEPS } from '../data/quaySteps';
import type { BankPiece } from './bankWall';
import { fitLetnaTile } from './letnaPortal';
import { fitRingTile } from './ringPortals';
import { fitCharlesTerracePaths } from '../world/charlesTerracePaths';
import { inRailYard } from './railYards';
import { barrandovGround } from './barrandovGround';
import { trojaGround, trojaBridgeStop } from './trojaGround';
import { prubeznaSurface, stationWalks } from '../world/prubezna';
import { fitUnderpassLinks } from './underpassLinks';
import { fitNarrowGraph, fitNarrowTile } from './narrowStreets';
import { underpassLink } from '../world/shortUnderpasses';
import { tunnelSurface } from '../world/vysehradStreet';
import { bankHeight } from '../world/vysehradBank';
// Index silničního grafu pro worker světa: atributy cest podle OSM id, křižovatky, přechody a stopčáry
// po dlaždicích. Z nich worker staví geometrii silnic (roadGeometry.ts).
import { onMalovankaSlab } from './ringPortals';
import { kerbToKerb } from '../data/parizskaParking.mjs';
import { stopsOnTramStrip, type TrackAxes } from './walkGauge';
import { decodeRoads, EDGE, NODE, ROAD_CLASSES, type RoadGraphData } from '../data/roadCodec.mjs';
import type { RailRec, TileData, TerrainData } from '../data/types';
import { footingMap } from './footingMap';
import { raisedFaces } from './raisedFaces';
import type { CrossingWay, Rect } from './crossingSpan';
import { buildRoadTile, crossedStopLine, clipDrawnUnderDeck, CARRIAGE, coordKey, KIND, STREET_FLOOR, terrainSurface, type RoadGeo, type WayAttr, type CrossingPt, type WayJoin } from './roadGeometry';
import profiles from '../data/lane-paint.json';
import type { LaneProfile } from './lanePaint';
import { approachArrows } from './approachArrows';
import { signalStops, nodeStats } from './signals';
import { innerLanes } from './innerStops';
import { islandTriangles } from '../transit/stopStand';
import { junctionCover, openWedge } from './junctionCover';
import { grassTrackMask } from './grassTrack';
import { pointInRing } from '../core/util';
import { streetHeights } from '../world/streetLevels';
import platforms from '../data/tram-platforms.json';
import { filterParkingPlatforms, filterParkingRefuges, platformFaces, type StopZones } from '../vehicles/stopParking';
import { SEIFERTOVA_TRAM_TUNNELS } from '../world/seifertovaViaduct';

/** plochy náměstí dlaždice (bez otvorů: dvory a parky uvnitř hranice náměstí nejsou těleso trati) */
function pavedAreas(t: TileData): ((x: number, z: number) => boolean) | undefined {
  const rings = t.areas.filter((a) => a.k === 'square' || a.k === 'plaza').map((a) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]); }
    return { p: a.p, x0, z0, x1, z1 };
  });
  if (!rings.length) return undefined;
  return (x, z) => rings.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1 && pointInRing(x, z, r.p));
}

function lawnAreas(t: TileData): ((x: number, z: number) => boolean) | undefined {
  const lawns = t.areas.filter((a) => a.k === 'grass');
  if (!lawns.length) return undefined;
  return (x, z) => lawns.some((a) => pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h)));
}

const paintById = new Map<number, LaneProfile>();
for (const p of profiles) for (const id of p.ids) paintById.set(id, p);

/** místa parkování dlaždice bez těch na nakreslených nástupištích, podél nich a mezi kolejí a jízdním pruhem u zastávky */
export function clearPlatforms(cars: Float32Array, geo: readonly (RoadGeo | null)[], axes: TrackAxes, zones: StopZones, tx: number, tz: number, size: number): Float32Array {
  const x0 = tx * size, z0 = tz * size, axis = (x: number, z: number) => axes.distance(x, z);
  const near = platforms.entries.filter((e) => e.p.some((_, i) => i % 2 === 0 && e.p[i] > x0 - 80 && e.p[i] < x0 + size + 80 && e.p[i + 1] > z0 - 80 && e.p[i + 1] < z0 + size + 80));
  const faces = platformFaces(geo, axis, zones.around(x0, z0, x0 + size, z0 + size, 60), (kind) => kind === KIND.sidewalk || kind === KIND.mosaic || kind === KIND.curb, near.map((e) => e.p));
  return filterParkingRefuges(filterParkingPlatforms(cars, faces), zones, axis, (x, z) => onCarriage(geo, x, z));
}

function onCarriage(geo: readonly (RoadGeo | null)[], x: number, z: number): boolean {
  for (const g of geo) if (g) for (let i = 0, p = g.position; i < g.index.length; i += 3) {
    const a = g.index[i] * 3, b = g.index[i + 1] * 3, c = g.index[i + 2] * 3;
    if ((p[a] > x && p[b] > x && p[c] > x) || (p[a] < x && p[b] < x && p[c] < x) || (p[a + 2] > z && p[b + 2] > z && p[c + 2] > z) || (p[a + 2] < z && p[b + 2] < z && p[c + 2] < z)) continue;
    const code = g.road[g.index[i] * 4 + 3], kind = code >> 8;
    if ((kind !== KIND.carriage && kind !== KIND.nonAsphalt) || code === STREET_FLOOR) continue;
    const e = (m: number, n: number) => (p[n] - p[m]) * (z - p[m + 2]) - (p[n + 2] - p[m + 2]) * (x - p[m]), q = e(a, b), r = e(b, c), t = e(c, a);
    if ((q >= 0 && r >= 0 && t >= 0) || (q <= 0 && r <= 0 && t <= 0)) return true;
  }
  return false;
}

const T = 500;
/** číselný klíč dlaždice (řetězcové klíče pro ~120k uzlů a ~330k konců hran zdržovaly start workeru) */
const key = (tx: number, tz: number) => (tx + 4096) * 8192 + (tz + 4096);
const tk = (x: number, z: number) => key(Math.floor(x / T), Math.floor(z / T));

/** protilehlá ramena křižovatky: odchylka od přímého směru do 20° */
const OPPOSITE = -Math.cos(20 * Math.PI / 180);

/** Pěšina 555781236 vede u Mánesa tak blízko obrubníku, že by její pás přesahoval klínem na vozovku: kreslí se dál od ní. */
function insideKerb<T extends { id: number; p: ArrayLike<number> }>(r: T): T {
  if (r.id !== 555781236) return r;
  const p: number[] = [];
  for (let i = 0; i < r.p.length; i += 2) {
    // cesta vede od jihu k severu, pomocný bod proto patří před uzel u přechodu
    if (Math.abs(r.p[i + 1] - 1156.7) < 0.1) p.push(-509.3, 1161.5);
    p.push(r.p[i] - (r.p[i + 1] < 1160 ? 0.3 : 0), r.p[i + 1]);
  }
  return { ...r, p };
}

/** úpravy cest dlaždice po načtení, které mění jejich průběh (worker světa a generátor výšek ulic je sdílejí) */
export function fitTileRoads(t: TileData): void {
  fitLetnaTile(t); fitNarrowTile(t); fitRingTile(t); fitCharlesTerracePaths(t);
}
/** která kolej sousední dlaždice se k silnicím dlaždice přidává */
export const isEdgeRail = (r: RailRec): boolean => r.t === 'tram' || (r.t === 'rail' && inRailYard(r.p[0], r.p[1]));

export class RoadIndex {
  private wayById = new Map<number, number>();
  readonly carDegree: Uint8Array;
  private inner: Set<number>;
  /** zastávky tramvají (osa trasy GTFS), nastaví worker světa */
  tramStops: readonly { x: number; z: number }[] = [];
  /** zastávky i se směrem jízdy (nástupiště je vpravo) */
  stopZones: StopZones | null = null;
  /** zastávky autobusů: ostrůvek má jen ta v tramvajovém pásu (náhradní doprava, společná zastávka) */
  busStops: readonly { x: number; z: number }[] = [];
  readonly nodeWidth: Float32Array;
  private nodesByTile = new Map<number, number[]>();
  private edgesByTile = new Map<number, number[]>();

  constructor(readonly d: RoadGraphData) {
    fitNarrowGraph(d);
    fitUnderpassLinks(d);
    d.ways.id.forEach((id, i) => this.wayById.set(id, i));
    const N = d.nodes.x.length;
    ({ carDegree: this.carDegree, nodeWidth: this.nodeWidth } = nodeStats(d));
    this.inner = innerLanes(d, this.carDegree, this.nodeWidth);
    for (let e = 0; e < d.edges.a.length; e++) {
      for (const n of [d.edges.a[e], d.edges.b[e]]) {
        const k = tk(d.nodes.x[n], d.nodes.z[n]);
        let arr = this.edgesByTile.get(k);
        if (!arr) { arr = []; this.edgesByTile.set(k, arr); }
        if (arr[arr.length - 1] !== e) arr.push(e);
      }
    }
    for (let n = 0; n < N; n++) {
      const k = tk(d.nodes.x[n], d.nodes.z[n]);
      let arr = this.nodesByTile.get(k);
      if (!arr) { arr = []; this.nodesByTile.set(k, arr); }
      arr.push(n);
    }
  }

  static decode(buf: ArrayBuffer): RoadIndex { return new RoadIndex(decodeRoads(buf, null)); }

  way(id: number): WayAttr | undefined {
    const i = this.wayById.get(id);
    if (i === undefined) return undefined;
    const d = this.d;
    return { cls: ROAD_CLASSES[d.ways.cls[i]], lanes: d.ways.lanes[i], w: d.ways.w[i], flags: d.ways.flags[i], surf: d.ways.surf[i], paint: paintById.get(id) };
  }

  /**
   * Uzly, kde vozovka jen přechází do jiné OSM cesty stejné třídy (OSM ji tam dělí, ulice pokračuje; šířka se podle domů může
   * lišit). V křižovatce totéž platí pro dvojici protilehlých ramen se stejným povrchem: bez společné hrany mezi nimi zůstal
   * klín, kterým prosvítal povrch druhé ulice (Široká přes Pařížskou).
   */
  private joinsOf(nodes: number[], minor: number): Map<number, WayJoin[]> {
    const d = this.d, out = new Map<number, WayJoin[]>();
    const at = new Map<number, number[]>();
    for (const n of nodes) if (this.carDegree[n] >= 2) at.set(n, []);
    const tiles = new Set(nodes.map((n) => tk(d.nodes.x[n], d.nodes.z[n])));
    for (const k of tiles) for (const e of this.edgesByTile.get(k) ?? []) {
      if (!(d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) || d.ways.cls[d.edges.way[e]] === minor) continue;
      for (const n of [d.edges.a[e], d.edges.b[e]]) { const list = at.get(n); if (list && !list.includes(e)) list.push(e); }
    }
    for (const [n, list] of at) {
      const x = d.nodes.x[n], z = d.nodes.z[n];
      const arms = list.map((e) => {
        const a = d.edges.a[e] === n, o = a ? d.edges.b[e] : d.edges.a[e], way = d.edges.way[e];
        const k0 = d.edges.shapeStart[e], k1 = d.edges.shapeStart[e + 1], k = a ? k0 : k1 - 1;
        const dx = (k1 > k0 ? d.shape[k * 2] : d.nodes.x[o]) - x, dz = (k1 > k0 ? d.shape[k * 2 + 1] : d.nodes.z[o]) - z;
        const l = Math.hypot(dx, dz) || 1;
        return { way, id: d.ways.id[way], dx: dx / l, dz: dz / l };
      });
      const same = (a: number, b: number) => arms[a].way !== arms[b].way && d.ways.cls[arms[a].way] === d.ways.cls[arms[b].way];
      if (arms.length === 2) {
        if (same(0, 1)) out.set(coordKey(x, z), arms.map(({ id, dx, dz }) => ({ id, dx, dz })));
        continue;
      }
      const pairs: WayJoin[] = [];
      for (let a = 0; a < arms.length; a++) for (let b = a + 1; b < arms.length; b++) {
        const p = arms[a], q = arms[b];
        if (!same(a, b) || d.ways.surf[p.way] !== d.ways.surf[q.way] || p.dx * q.dx + p.dz * q.dz > OPPOSITE) continue;
        // cesta, která uzlem prochází, konec nemá; rameno smí být jen v jedné dvojici
        if (arms.some((o, k) => k !== a && k !== b && (o.way === p.way || o.way === q.way)) || pairs.some((o) => o.id === p.id || o.id === q.id)) continue;
        pairs.push({ id: p.id, dx: p.dx, dz: p.dz, to: q.id }, { id: q.id, dx: q.dx, dz: q.dz, to: p.id });
      }
      if (pairs.length) out.set(coordKey(x, z), pairs);
    }
    return out;
  }

  /**
   * Cesty přechodů dlaždice. Konec se smí zkrátit na okraj vozovky, jen když leží na ose chodníku (aspoň dvě ramena pěších
   * cest) a OSM v něm nemá obrubník. Přechod přes hranici dlaždice dostane celou čáru i vozovky ze sousedství,
   * aby obě dlaždice nakreslily každá svou část téže zebry.
   */
  private crossingWays(own: readonly number[], around: readonly number[], rect: Rect, crossingCls: number): Map<number, CrossingWay> {
    const d = this.d, ways = new Set(own.map((e) => d.edges.way[e]).filter((w) => d.ways.cls[w] === crossingCls));
    const out = new Map<number, CrossingWay>();
    if (!ways.size) return out;
    const lines = new Map<number, number[]>(), arms = new Map<number, number>(), line = (e: number): number[] => {
      const p = [d.nodes.x[d.edges.a[e]], d.nodes.z[d.edges.a[e]]];
      for (let k = d.edges.shapeStart[e]; k < d.edges.shapeStart[e + 1]; k++) p.push(d.shape[k * 2], d.shape[k * 2 + 1]);
      p.push(d.nodes.x[d.edges.b[e]], d.nodes.z[d.edges.b[e]]);
      return p;
    };
    const car = (e: number) => CARRIAGE.has(ROAD_CLASSES[d.ways.cls[d.edges.way[e]]]);
    for (const e of around) {
      const w = d.edges.way[e];
      if (ways.has(w)) { const l = lines.get(w); if (l) l.push(e); else lines.set(w, [e]); }
      if (!car(e)) for (const n of [d.edges.a[e], d.edges.b[e]]) arms.set(n, (arms.get(n) ?? 0) + 1);
    }
    const free = (n: number) => !(d.nodes.flags[n] & NODE.KERB) && (arms.get(n) ?? 0) - 1 >= 2;
    for (const [w, list] of lines) {
      // hrany jsou v grafu řazené podle uzlů: složit je za sebe od uzlu, do kterého žádná nevede
      const from = new Map(list.map((e) => [d.edges.a[e], e])), ends = new Set(list.map((e) => d.edges.b[e]));
      const chain: number[] = [];
      for (let e = list.find((o) => !ends.has(d.edges.a[o])); e !== undefined && chain.length < list.length; e = from.get(d.edges.b[e])) chain.push(e);
      if (chain.length !== list.length) continue;
      const p = chain.flatMap((e, i) => line(e).slice(i ? 2 : 0));
      const it: CrossingWay = { trim: [free(d.edges.a[chain[0]]), free(d.edges.b[chain[chain.length - 1]])] };
      if (p.some((v, i) => i % 2 ? v < rect.minZ || v > rect.maxZ : v < rect.minX || v > rect.maxX)) {
        const roads = around.filter((e) => car(e) && !(d.edges.flags[e] & EDGE.BRIDGE)).map((e) => ({ p: line(e), hw: kerbToKerb(d.ways.id[d.edges.way[e]], d.ways.w[d.edges.way[e]]) / 2 }));
        it.whole = { p, roads: roads.filter((l) => l.p.some((_, i) => i % 2 === 0 && Math.hypot(l.p[i] - p[0], l.p[i + 1] - p[1]) < 150)) };
      }
      out.set(d.ways.id[w], it);
    }
    return out;
  }

  /** geometrie silnic dlaždice (4 kvadranty) */
  build(t: TileData, terrain: TerrainData, cech?: (x: number, z: number) => number | null, edgeRails?: readonly RailRec[], aprons?: BankPiece[], bridgeRails?: readonly RailRec[]): (RoadGeo | null)[] {
    const d = this.d;
    const rect = { minX: t.tx * T, minZ: t.tz * T, maxX: (t.tx + 1) * T, maxZ: (t.tz + 1) * T };
    const nodes: number[] = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const n of this.nodesByTile.get(key(t.tx + dx, t.tz + dz)) ?? []) nodes.push(n);
    const edges = this.edgesByTile.get(key(t.tx, t.tz)) ?? [];
    const around3: number[] = [], seen = new Set<number>();
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const e of this.edgesByTile.get(key(t.tx + dx, t.tz + dz)) ?? []) if (!seen.has(e)) { seen.add(e); around3.push(e); }
    const minor = ROAD_CLASSES.indexOf('service_minor');
    const crossingCls = ROAD_CLASSES.indexOf('crossing');
    // křižovatky: cesty pro auta v uzlu
    const junctions = new Map<number, { id: number; w: number }[]>();
    const incident = new Map<number, number[]>();
    for (const n of nodes) if (this.carDegree[n] >= 3 || d.nodes.flags[n] & NODE.CROSSING) incident.set(n, []);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      for (const e of this.edgesByTile.get(key(t.tx + dx, t.tz + dz)) ?? []) {
        for (const n of [d.edges.a[e], d.edges.b[e]]) { const arr = incident.get(n); if (arr && !arr.includes(e)) arr.push(e); }
      }
    }
    const crossings: CrossingPt[] = [];
    for (const [n, list] of incident) {
      const car = list.filter((e) => d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B) && d.ways.cls[d.edges.way[e]] !== minor);
      if (this.carDegree[n] >= 3) {
        const ways = new Map<number, number>();
        for (const e of car) { const w = d.edges.way[e]; ways.set(d.ways.id[w], Math.max(ways.get(d.ways.id[w]) ?? 0, kerbToKerb(d.ways.id[w], d.ways.w[w]))); }
        junctions.set(coordKey(d.nodes.x[n], d.nodes.z[n]), [...ways].map(([id, w]) => ({ id, w })));
        continue;
      }
      // přechod v uzlu silnice (bez samostatné cesty přechodu)
      const x = d.nodes.x[n], z = d.nodes.z[n];
      if (!(d.nodes.flags[n] & NODE.CROSSING) || d.nodes.flags[n] & NODE.UNMARKED || car.length < 1 || x < rect.minX || x >= rect.maxX || z < rect.minZ || z >= rect.maxZ) continue;
      if (list.some((e) => d.ways.cls[d.edges.way[e]] === crossingCls) || onMalovankaSlab(x, z)) continue;
      const e = car[0];
      const ox = d.edges.a[e] === n ? d.edges.b[e] : d.edges.a[e];
      const k0 = d.edges.shapeStart[e], k1 = d.edges.shapeStart[e + 1];
      // směr silnice v uzlu: sousední bod tvaru
      let px = d.nodes.x[ox], pz = d.nodes.z[ox];
      if (k1 > k0) { const k = d.edges.a[e] === n ? k0 : k1 - 1; px = d.shape[k * 2]; pz = d.shape[k * 2 + 1]; }
      crossings.push({ x, z, h: Math.atan2(px - x, pz - z), w: d.ways.w[d.edges.way[e]] });
    }
    const joins = this.joinsOf(nodes, minor);
    const signalled = (list: number[]) => signalStops(d, this.carDegree, this.nodeWidth, list.filter((e) => d.edges.flags[e] & (EDGE.SIG_A | EDGE.SIG_B)), this.inner);
    const stops = signalled(edges).filter((s) => s.x >= rect.minX && s.x < rect.maxX && s.z >= rect.minZ && s.z < rect.maxZ);
    // vítězná z křížících se čar se vybírá i ze sousedních dlaždic, jinak by se dvojice přes hranici nakreslila celá
    const crossingStops = signalled(around3);
    const around = (s: { x: number; z: number }) => s.x > rect.minX - 40 && s.x < rect.maxX + 40 && s.z > rect.minZ - 40 && s.z < rect.maxZ + 40;
    const tramStops = [...this.tramStops.filter(around), ...stopsOnTramStrip(this.busStops.filter(around), t.roads, [...t.rails, ...edgeRails ?? []])];
    const banks: number[] = [];
    const station = t.tx === 11 && t.tz === 5;
    const geo = buildRoadTile({
      banks, aprons,
      rect, roads: t.roads.some(r => underpassLink(r.id))
        ? t.roads.map(r => underpassLink(r.id) ? { ...r, tunnel: undefined } : r)
        : t.tx === -3 && t.tz === 10 ? t.roads.map(r => r.id === 866324379 ? { ...r, tunnel: undefined } : r.id === 1327951157 ? { ...r, bridge: undefined } : r)
        : t.tx === -4 && t.tz === 11 ? t.roads.map(barrandovGround)
        : t.tx === 2 && t.tz === -6 ? t.roads.map(trojaGround)
        : t.tx === -2 && t.tz === 2 ? t.roads.filter(r => !QUAY_STEPS.has(r.id)).map(insideKerb)
        : station ? t.roads.filter(r => !stationWalks.has(r.id)).map(prubeznaSurface)
        : t.tx===-1 && t.tz===5 ? t.roads.map(tunnelSurface) : t.roads,
      rails: station ? t.rails.map(prubeznaSurface) : t.tx===-1 && t.tz===5 ? t.rails.map(tunnelSurface) : t.tx === 2 && t.tz === 0 ? t.rails.map(q => SEIFERTOVA_TRAM_TUNNELS.has(q.id) ? { ...q, tunnel: undefined } : q) : t.rails, edgeRails, bridgeRails, way: (id) => this.way(id), junctions, joins, crossings, crossingWays: this.crossingWays(edges, around3, rect, crossingCls),
      stops: t.tx === 2 && t.tz === -6 ? stops.filter(s => !trojaBridgeStop(s)) : stops,
      hiddenStops: new Set(stops.filter((s) => crossedStopLine(crossingStops.find((o) => o.edge === s.edge && o.forward === s.forward) ?? s, crossingStops))),
      arrows: stops.flatMap(st => {
        const id = d.ways.id[d.edges.way[st.edge]];
        if (!t.roads.some(r => r.id === id && !r.tunnel && !r.bridge)) return [];
        return approachArrows(d, st, incident.get(st.node) ?? [], paintById.get(id));
      }),
      cech: t.tx === -1 && (t.tz === -1 || t.tz === -2) ? cech : undefined,
      height: (x, z) => bankHeight(x, z, terrainSurface(terrain, x, z)), street: streetHeights(terrain, rect),
      grid: terrain,
      tramStops,
      platformStops: this.stopZones?.around(rect.minX, rect.minZ, rect.maxX, rect.maxZ, 60),
      paved: pavedAreas(t), grassTrack: grassTrackMask(t.areas), lawn: lawnAreas(t),
    });
    openWedge(geo, rect, banks);
    const first = geo.find((g) => g), footing = first && footingMap(geo, terrain, rect.minX, rect.minZ), raised = first && raisedFaces(geo, terrain);
    if (footing) first.footing = footing;
    if (raised) first.raised = raised;
    if (first && banks.length) first.banks = Float32Array.from(banks);
    const islands = islandTriangles(geo, t.roads, tramStops, (kind) => kind === KIND.sidewalk || kind === KIND.mosaic || kind === KIND.curb);
    if (first && islands.length) first.islands = islands;
    // rampa až po herních datech: je to jen kresba (nové pole vrcholů zůstane v témže záznamu jako `footing` a spol.)
    junctionCover(geo, rect, t.roads, (id) => this.way(id), streetHeights(terrain, rect)!);
    clipDrawnUnderDeck(geo, rect); // jen kresba, proto až po herních datech
    return geo;
  }
}
