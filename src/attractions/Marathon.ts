// Pražský maraton: přibližná trasa po ulicích z OSM (tools/build-marathon-route.mjs) na pěších hranách silničního grafu,
// diváci a zábrany mimo překážky, uzavírky podle modelu tempa a běžci v PeopleRendereru.
import * as THREE from 'three';
import type routeJson from '../data/marathonRoute.json';
import { EDGE, WAY } from '../data/roadCodec.mjs';
import { tileKey, tileOf } from '../data/worldCodec.mjs';
import { advancePhase, gaitStride, STATE, strideLength } from '../people/rig';
import { FURN, FURN_FOOT } from '../city/furnitureModels';
import { placeProps, osmFurniture, PROP_SPECS, type PropKind } from '../physics/propLogic';
import { pathExpired, pickOutfit, runnerPath, type Dressed } from './runnerOutfits';
import { keepRunnerOnRoad, marathonBarrierOffset, returnEdges, runnerOffset, runnerSurfaceLift, marathonRunnerLooks, RUNNER_SHIRTS, waveRanks, waveWindow, startNumber, withStartNumber } from './marathonRunners';
import { FOOT_ROADS } from '../city/pedLogic';
import { barrierGeometry, crossLift, FENCE, FENCE_FAR, fenceMaterial, footingLift, MarathonGate } from './marathonGate';
import { marathonPaceMinPerKm, marathonRunnerKmAt, marathonRunnerMinute, marathonRunnerPercentileAt, MARATHON_OFFICIAL_KM } from './marathonLogic';
import { blockClosed, courseBlocks, courseClear, courseHalf, crossingChainage, type CourseBlock } from './marathonWalk';
import type { Attractions } from './Attractions';
import { LazySite, at, makeCrowd, mergeParts } from './common';
import type { Crowd } from './common';
import { Closures, type ClosedStrip } from '../city/closures';
import { inHistoricCore } from '../city/historicCore';
import type { CrowdSpot } from '../people/crowdLayout';
import { closureSteps } from './marathonClosure';
import { WALKER_GAUGE } from '../roads/walkGauge';
import { onRoad } from '../transit/tramClearance';
import { gateSpectators, SPECTATORS, SPECTATOR_R, SPECTATOR_REACH, spectatorGroups, spectatorOffset, type Spectator } from './marathonCrowd';
import { marathonDate, marathonEventOn, marathonRoadClosed } from './calendar';
import type { RoadGraph } from '../roads/RoadGraph';
import { mulberry32 } from '../core/util';
import type { PersonLook } from '../people/generator';
import { fmtDate, onLanguageChange, t } from '../i18n';
import { loadLate } from '../core/loadLate';
import { retryDelay } from '../world/tileRetry';
import { ultraMode } from '../render/ultraMode';

const ROUTE_SPACING = 260;
/** diváci stanoviště se kreslí a počítají do stropu chodců do této vzdálenosti (m) */
const CROWD_VIEW = 230;
/** kam až od brány sahá souvislá řada zábran (m) */
const GATE_REACH = FENCE.each * FENCE.step + 1.25;
const RUNNER_VIEW = 125;
const RUNNER_MAX = 60;
const FAR_VIEW = 150;
const FAR_HYSTERESIS = 8; // u zatáčky se může vzdálenost od diváka na chvíli zvětšit
/** větší posun času mezi snímky (min) už není běh; zpět stačí málo, kdo se už minul, by se potkal znovu */
const CLOCK_JUMP = 0.5, CLOCK_BACK = 0.05;
const NOWHERE = { x: NaN, z: NaN };
/** Víc nových běžců za snímek nepřibude: po přesunu ke trati by celé pole naráz zdrželo snímek o desítky ms. */
const NEW_PER_FRAME = 40;
const FAR_MAX = 200; // LOD2 má nejvýš 60 trojúhelníků, rezerva na prolnutí obou konců.
type FieldRenderer = NonNullable<Attractions['deps']['people']> & {
  setDistant?(id: number, on: boolean): void;
  appear?(id: number, seconds?: number): void;
  vanish?(id: number, done?: () => void, seconds?: number): void;
};
const FIELD_SIZE = 11_800;
const WAVE = waveRanks(FIELD_SIZE);
// Šest střídavých stop napříč bránou. Číslo určuje stopu i při posunu diváka.
const START_LANES = new Map(WAVE.map((rank, i) => [rank, [-1, 0.2, 1, -0.6, 0.6, -0.2][i % 6]]));
const OBSTACLE_CELL = 32;
/** úkroky běžce do strany, když je jeho stopa obsazená (m) */
const SIDE_STEPS = [0.06, 0.12, ...Array.from({ length: 16 }, (_, i) => (i + 1) * 0.25)];
/** výpočet dalších zavřených ulic smí ze snímku vzít nejvýš tolik (ms) */
const COMPANION_MS = 1.5;
const OFFICIAL_DISTANCE_KM = MARATHON_OFFICIAL_KM;
type RouteData = typeof routeJson;
type TrackPoint = { connector?: boolean; lateral?: number; x: number; z: number; edge: number; edgeS: number; s: number; km: number; h: number };
type Track = { approach: TrackPoint[]; turn: number; twoWay: Set<number>; points: TrackPoint[]; length: number; cells: Map<number, number[]> };
type SafePoint = { x: number; z: number; y: number; bridge: boolean; edge: number; kind: 'barrier' | 'spectator' | 'arch' };
type SiteEntry = { sample: TrackPoint; site: LazySite; crowd: Crowd | null; props: SafePoint[]; fences?: THREE.Mesh[]; /** diváci jsou v dosahu kreslení */ crowdNear?: boolean };
type RunnerActor = Dressed & { distant?: boolean; id: number; look: PersonLook; x: number; y: number; z: number; km: number; edge: number };
type Obstacle = { x: number; z: number; r: number; kind: string; box?: { hx: number; hz: number; h: number } };

function parkedCar(x: number, z: number, h: number) {
  return { x, z, r: 3.25, kind: 'parked-car', box: { hx: 1.15, hz: 2.8, h } };
}

function insideBox(x: number, z: number, radius: number, { h, hx, hz }: NonNullable<Obstacle['box']>): boolean {
  // Podélně zaparkované auto nezasahuje půlkou své délky do vozovky.
  const c = Math.cos(h), s = Math.sin(h);
  const along = Math.abs(x * s + z * c), side = Math.abs(x * c - z * s);
  return Math.max(0, along - hz) ** 2 + Math.max(0, side - hx) ** 2 < radius ** 2;
}

function pointCell(x: number, z: number): number {
  return (Math.floor(x / 100) + 32768) * 65536 + Math.floor(z / 100) + 32768;
}

// Dobíhající vlna před čárou. Prodloužení přes náměstí se nepřičítá do délky trati.
function buildApproach(graph: RoadGraph, start: TrackPoint): Pick<Track, 'approach' | 'turn'> {
  const { edges, nodes } = graph.d;
  const points = [start];
  let edge = start.edge, node = start.edgeS < edges.len[edge] / 2 ? edges.a[edge] : edges.b[edge];
  // Široké pěší úseky náměstí až za roh. Čísla se zařadí mimo pohled od brány.
  while (points.at(-1)!.s > -85) {
    let next = -1;
    for (let i = graph.adjStart[node]; i < graph.adjStart[node + 1]; i++) {
      const e = graph.adjEdge[i];
      if (e === edge || graph.className(e) !== 'pedestrian') continue;
      if (next < 0 || edges.len[e] > edges.len[next]) next = e;
    }
    if (next < 0) break;
    edge = next;
    node = edges.a[edge] === node ? edges.b[edge] : edges.a[edge];
    const x = nodes.x[node], z = nodes.z[node], last = points.at(-1)!;
    const d = Math.hypot(last.x - x, last.z - z);
    if (d < 0.1) break;
    points.push({ ...start, edge, x, z, s: last.s - d, h: Math.atan2(last.x - x, last.z - z) });
  }
  // Zatáčka před náměstím. Dvě sousední čísla na opačných ramenech
  // ostrého rohu by se ocitla pod metr od sebe a jedno by na okamžik vypadlo.
  // Vzorkujeme oblouk a přeměříme skutečnou délku, aby se nezměnilo tempo.
  let turn = -Infinity;
  if (points.length >= 3) {
    const [a, corner, b] = points.slice(-3);
    const reach = Math.min(4, (a.s - corner.s) / 2, (corner.s - b.s) / 2);
    const arc = [];
    let last = a;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const u = (1 - t) ** 2 * reach / (a.s - corner.s), v = t ** 2 * reach / (corner.s - b.s);
      const x = corner.x + u * (a.x - corner.x) + v * (b.x - corner.x);
      const z = corner.z + u * (a.z - corner.z) + v * (b.z - corner.z);
      last = { ...(i <= 4 ? corner : b), x, z, s: last.s - Math.hypot(last.x - x, last.z - z), h: Math.atan2(last.x - x, last.z - z) };
      arc.push(last);
    }
    b.s = last.s - Math.hypot(b.x - last.x, b.z - last.z);
    turn = arc[4].s;
    points.splice(-2, 1, ...arc);
  }
  return { approach: points, turn };
}

function approachStart(track: Track, s: number): TrackPoint | null {
  if (s >= 0) return null;
  const i = track.approach.findIndex(p => p.s <= s);
  if (i < 1) return null;
  const a = track.approach[i - 1], b = track.approach[i], u = (s - a.s) / (b.s - a.s);
  return { ...b, x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, s };
}

function tooClose(p: TrackPoint, y: number, runners: Iterable<{ point: TrackPoint; y: number }>): boolean {
  for (const other of runners) {
    if (Math.abs(other.y - y) < 2 && (p.x - other.point.x) ** 2 + (p.z - other.point.z) ** 2 < 1) return true;
  }
  return false;
}

/** Jednorázově z vazeb v malém souboru postaví staničení a prostorovou mřížku pro polohu hráče. */
function buildTrack(graph: RoadGraph, routeData: RouteData): Track {
  const points: TrackPoint[] = [];
  let length = 0;
  for (const [edgeRaw, decimeters] of routeData.samples) {
    const edge = edgeRaw | 0, edgeS = decimeters / 10;
    const p = graph.pointAt(edge, edgeS);
    if (points.length) length += Math.hypot(p.x - points.at(-1)!.x, p.z - points.at(-1)!.z);
    points.push({ x: p.x, z: p.z, edge, edgeS, s: length, km: 0, h: 0 });
  }
  if (points.length < 2 || length < 40_000 || length > 45_000) throw new Error(`Neplatná délka trati (${length.toFixed(1)} m).`);
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], p = points[i];
    p.h = Math.atan2(b.x - a.x, b.z - a.z);
    p.km = p.s / length * OFFICIAL_DISTANCE_KM;
  }
  const cells = new Map<number, number[]>();
  points.forEach((p, i) => {
    const k = pointCell(p.x, p.z), a = cells.get(k);
    if (a) a.push(i); else cells.set(k, [i]);
  });
  return { points, length, cells, ...buildApproach(graph, points[0]), twoWay: returnEdges(routeData.samples) };
}

/** Interpolace podle staničení, vhodná pro běžce i řídce rozmístěná divácká místa. */
function trackAt(track: Track, s: number): TrackPoint {
  const points = track.points, target = Math.max(0, Math.min(track.length, s));
  let lo = 0, hi = points.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].s < target) lo = mid; else hi = mid;
  }
  const a = points[lo], b = points[hi], span = b.s - a.s, u = span > 1e-4 ? (target - a.s) / span : 0;
  const h = Math.atan2(b.x - a.x, b.z - a.z);
  return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u,
    // build-marathon-route ukládá společný uzel jen jednou, pod předchozí hranou.
    // Celá spojnice k dalšímu vzorku už leží na následující hraně.
    // Delší mezery mezi konci různých hran překračují křižovatku bez vlastní
    // hrany. Přitažení k následující vozovce by přeskočilo celou spojku.
    connector: span > 12 && a.edge !== b.edge,
    edge: u === 0 ? a.edge : b.edge, edgeS: u === 0 ? a.edgeS : b.edgeS, s: target,
    km: target / track.length * OFFICIAL_DISTANCE_KM, h };
}

function clamp(n: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, n)); }

export class Marathon {
  private routeData: RouteData | null = null;
  private routePromise: Promise<void> | null = null;
  private routeRetryTimer: ReturnType<typeof setTimeout> | undefined;
  private routeFails = 0;
  private track: Track | null = null;
  private routeSites: SiteEntry[] = [];
  private readonly barriers: SafePoint[] = [];
  private startFinish: LazySite | null = null;
  private startPoint: TrackPoint | null = null;
  private edgePassages: { edge: number; km: number }[] | null = null;
  /** rozpracovaný výpočet ulic, které se zavřou s tratí */
  private companionSteps: ReturnType<typeof closureSteps> | null = null;
  private scheduleKey = '';
  private walkBlocks: CourseBlock[] | null = null;
  private readonly walkClosed = new Set<string>();
  private gate: MarathonGate | null = null;
  private gateSpot: { center: TrackPoint; surface: { y: number; bridge: boolean } | null } | null = null;
  /** podrobný tvar brány a zábran (Ultra); při přepnutí se místa postaví znovu */
  private fine = false;
  private startCrowd: Crowd | null = null;
  /** celá trať jako pásy, na kterých divák nestojí */
  private courseArea: Closures | null = null;
  private startProps: SafePoint[] = [];
  private visualsActive = false;
  private announced = '';
  private readonly obstacles = new Map<string, Obstacle[]>();
  private readonly obstacleGrid = new Map<number, Obstacle[]>();
  private stranded?: ReturnType<typeof parkedCar> & { y: number; width: number; length: number };
  private readonly skipped = new Map<LazySite, THREE.Sphere>();
  private readonly view = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  /** oblečení podle počasí toho závodního dne; vznikne s prvním běžcem v dohledu */
  private runnerLooks: PersonLook[] | null = null;
  private runnerMinute = NaN;
  private readonly runners = new Map<number, RunnerActor>();
  /** vzdálenost nejbližšího běžce, který se ještě nepřidal; dál se na trať nedá spolehnout */
  private runnerGap = Infinity;
  private runnerNow: { rank: number; x: number; y: number; z: number; km: number; edge: number; lateral: number }[] = [];

  constructor(private readonly a: Attractions, private readonly loadRoute: () => Promise<RouteData> = loadMarathonRoute) {
    a.ctx.world.onTileUnloaded.push(tile => {
      this.removeHazards(tile.key);
      // Událost přijde i při zastavené animaci venku. Odstraň jen běžce
      // na této dlaždici, sousední část pole pokračuje ve stejném kroku.
      for (const [rank, actor] of this.runners) {
        if (tileKey(...tileOf(actor.x, actor.z)) !== tile.key) continue;
        this.runners.delete(rank);
        this.a.deps.people?.remove(actor.id);
      }
      if (this.runnerNow.length !== this.runners.size) this.runnerNow = this.runnerNow.filter(r => this.runners.has(r.rank));
    });
    a.ctx.world.onParkingChanged?.push(tile => this.removeHazards(tile.key));
    onLanguageChange.push(() => this.gate?.relabel(t('marathon.banner')));
  }

  get courseKm(): number { return this.track ? this.track.length / 1000 : (this.routeData?.graphDistanceM ?? OFFICIAL_DISTANCE_KM * 1000) / 1000; }
  get officialCourseKm(): number { return OFFICIAL_DISTANCE_KM; }
  get active(): boolean { return marathonEventOn(this.a.day, this.a.hour); }
  get visibleSites(): number { return this.routeSites.reduce((n, s) => n + (s.site.obj ? 1 : 0), this.startFinish?.obj ? 1 : 0); }
  get routePoints(): number { return this.track?.points.length ?? this.routeData?.samples.length ?? 0; }
  get spectators(): number { return (this.startCrowd?.persons ?? 0) + this.routeSites.reduce((n, s) => n + (s.crowd?.persons ?? 0), 0); }
  /** kolik diváků se v posledním snímku opravdu kreslilo (v dávkách i živí) */
  get shownSpectators(): number {
    return [this.startCrowd, ...this.routeSites.map((e) => e.crowd)].reduce((n, c) => { const s = c?.stats(); return n + (s ? s.shown + s.live : 0); }, 0);
  }
  get bakedSpectatorSites(): number { return (this.startCrowd?.ready ? 1 : 0) + this.routeSites.reduce((n, s) => n + (s.crowd?.ready ? 1 : 0), 0); }
  get runnerCount(): number { return this.runnerNow.length; }
  get runnerPositions(): readonly { rank: number; x: number; y: number; z: number; km: number; edge: number; lateral: number }[] { return this.runnerNow; }
  get routeLengthM(): number { return this.track?.length ?? this.routeData?.graphDistanceM ?? OFFICIAL_DISTANCE_KM * 1000; }
  get startPosition(): { x: number; z: number } { return this.startPoint ?? { x: 0, z: 0 }; }

  /** Snímek bezpečných poloh pro integrační kontrolu domů, vody, mobiliáře a aut. */
  get debugSites(): { name: string; props: SafePoint[] }[] {
    const out: { name: string; props: SafePoint[] }[] = [];
    if (this.startFinish?.obj) out.push({ name: 'start', props: this.startProps });
    for (const e of this.routeSites) if (e.site.obj) out.push({ name: e.site.obj.children[0]?.name ?? '', props: e.props });
    return out;
  }

  private requestRoute(): void {
    if (this.routeData || this.routePromise || this.routeRetryTimer) return;
    this.routePromise = this.loadRoute().then((data) => {
      this.routeFails = 0;
      this.routeData = data;
      const graph = this.a.deps.roadGraph();
      if (!this.track && graph) this.prepareRoute(graph);
    }).catch((err) => {
      this.routePromise = null;
      const delay = retryDelay(++this.routeFails);
      console.error(`Trasa maratonu se nenačetla (další pokus za ${delay} ms):`, err);
      this.routeRetryTimer = setTimeout(() => {
        this.routeRetryTimer = undefined;
        if (this.active) this.requestRoute();
      }, delay);
    });
  }

  /** Poloha trati v oficiálním kilometru; používá ji i prohlížečový test. */
  positionAtKm(km: number): TrackPoint | null {
    if (!this.track) {
      this.requestRoute();
      const graph = this.a.deps.roadGraph();
      if (this.routeData && graph) this.prepareRoute(graph);
    }
    if (!this.track) return null;
    return trackAt(this.track, clamp(km, 0, OFFICIAL_DISTANCE_KM) / OFFICIAL_DISTANCE_KM * this.track.length);
  }

  private dateKey(): string {
    const { y, m, d } = this.a.day;
    return `${y}-${m}-${d}`;
  }

  private prepareRoute(graph: RoadGraph): void {
    if (this.track || !this.routeData) return;
    this.track = buildTrack(graph, this.routeData);
    const { length } = this.track;
    this.startPoint = trackAt(this.track, 0);
    for (let s = 0, i = 0; s < length; s += ROUTE_SPACING, i++) {
      const sample = trackAt(this.track, s);
      let entry!: SiteEntry;
      const site = new LazySite(sample.x, sample.z, this.a.ctx.scene, () => this.buildRouteSite(entry, i), 220, 310,
        () => { this.skipped.delete(entry.site); entry.crowd = null; entry.crowdNear = undefined; entry.props = []; entry.fences = undefined; this.a.deps.setWalkClosure?.(`maraton-divaci:${i}`, null); });
      entry = { sample, crowd: null, props: [], site };
      this.routeSites.push(entry);
    }
    const start = this.startPoint;
    this.startFinish = new LazySite(start.x, start.z, this.a.ctx.scene, () => this.buildStartFinish(), 500, 650,
      () => { this.skipped.delete(this.startFinish!); this.gate = null; this.gateSpot = null; this.startCrowd = null; this.startProps = []; for (const id of ['maraton-divaci:start', 'maraton-brana']) this.a.deps.setWalkClosure?.(id, null); });
  }

  private getHazards(tile: { key: string; tx: number; tz: number; rect: { minX: number; minZ: number; maxX: number; maxZ: number }; data: { roads: import('../data/types').RoadRec[]; pois: import('../data/types').PoiRec[]; areas: import('../data/types').AreaRec[]; furn?: Float32Array; cars?: Float32Array } }): Obstacle[] {
    let found = this.obstacles.get(tile.key);
    if (found) return found;
    found = [];
    const { furn, cars } = tile.data;
    if (furn) for (let i = 0; i < furn.length; i += 4) {
      const kind = FURN[furn[i + 2] | 0];
      if (!kind) continue;
      const [hx, hz, height] = FURN_FOOT[kind];
      found.push({ x: furn[i], z: furn[i + 1], r: Math.max(0.45, Math.hypot(hx, hz) + (height > 1.5 ? 0.35 : 0.2)), kind,
        box: height > 0 ? { hx, hz, h: furn[i + 3] } : undefined });
    }
    if (cars) for (let i = 0; i < cars.length; i += 3) found.push(parkedCar(cars[i], cars[i + 1], cars[i + 2]));
    const loose = placeProps(tile.tx, tile.tz, tile.rect, tile.data.roads, tile.data.pois, tile.data.areas, 140, osmFurniture(furn), furn);
    for (const p of loose) {
      const spec = PROP_SPECS[p.kind as PropKind];
      found.push({ x: p.x, z: p.z, r: spec.radius + 0.25, kind: p.kind,
        box: spec.shape === 'box' ? { hx: spec.half[0], hz: spec.half[2], h: p.h } : undefined });
    }
    this.obstacles.set(tile.key, found);
    for (const o of found) {
      const key = (Math.floor(o.x / OBSTACLE_CELL) + 32768) * 65536 + Math.floor(o.z / OBSTACLE_CELL) + 32768;
      const bucket = this.obstacleGrid.get(key);
      if (bucket) bucket.push(o); else this.obstacleGrid.set(key, [o]);
    }
    return found;
  }

  private removeHazards(tileKey: string): void {
    const found = this.obstacles.get(tileKey);
    if (!found) return;
    const cells = new Set<number>();
    for (const o of found) cells.add((Math.floor(o.x / OBSTACLE_CELL) + 32768) * 65536 + Math.floor(o.z / OBSTACLE_CELL) + 32768);
    for (const cell of cells) {
      const rest = this.obstacleGrid.get(cell)?.filter((o) => !found.includes(o)) ?? [];
      if (rest.length) this.obstacleGrid.set(cell, rest); else this.obstacleGrid.delete(cell);
    }
    this.obstacles.delete(tileKey);
  }

  private prepareHazardsAround(x: number, z: number, radius: number): void {
    for (const tile of this.a.ctx.world.tilesNear(x, z, radius)) this.getHazards(tile);
  }

  private obstacleNear(x: number, z: number, radius: number, runner = false): boolean {
    const cx = Math.floor(x / OBSTACLE_CELL), cz = Math.floor(z / OBSTACLE_CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
      for (const o of this.obstacleGrid.get((cx + dx + 32768) * 65536 + cz + dz + 32768) ?? []) {
        if (Math.hypot(o.x - x, o.z - z) >= o.r + radius) continue;
        if (!o.box || (!runner && o.kind !== 'parked-car')) return true;
        if (insideBox(x - o.x, z - o.z, radius, o.box)) return true;
      }
    return false;
  }

  private marketStallNear(x: number, z: number, radius: number): boolean {
    // Pojistka i pro ruční datum, kdy adventní dávka mohla zůstat ve scéně od předchozího data.
    const market = at(50.08752, 14.42112);
    for (let i = 0; i < 18; i++) {
      const angle = i / 18 * Math.PI * 2, r = 26 + (i % 2) * 6;
      const sx = market.x + Math.cos(angle) * r, sz = market.z + Math.sin(angle) * r * 0.8;
      if (Math.hypot(sx - x, sz - z) < radius + 4.5) return true;
    }
    return false;
  }

  /** Výška trati respektuje mostovku; nebridgeový bod pod mostem se nesmí vydávat za chodník na mostě. */
  private groundAt(x: number, z: number, edge: number): { y: number; bridge: boolean } | null {
    const { collision, terrain } = this.a.ctx;
    const bridge = (graphFlag(this.a.deps.roadGraph(), edge) & EDGE.BRIDGE) !== 0;
    const terrainY = terrain.heightAt(x, z);
    const deck = collision.bridges.deckAt(x, z);
    if (!bridge && deck !== null && deck > terrainY + 1.2) return null;
    const surface = collision.groundAt(x, z, bridge ? Infinity : terrainY);
    if (surface.water || surface.bridge !== bridge) return null;
    return { y: surface.y, bridge };
  }

  /** Zdvih vykresleného povrchu nad kolizním terénem: pás ulice, chodník za obrubníkem nebo holá zem. */
  private footing(p: { x: number; z: number; bridge: boolean }): number {
    const graph = this.a.deps.roadGraph()!, foot = (edge: number) => FOOT_ROADS.has(graph.className(edge));
    let lift = 0;
    // pěší pás i vozovka se můžou překrývat, nahoře je vyšší z nich
    for (const filter of [foot, (edge: number) => !foot(edge)]) {
      const hit = graph.nearest(p.x, p.z, null, 14, filter);
      if (!hit) continue;
      const way = graph.wayOf(hit.edge), a = graph.pointAt(hit.edge, Math.max(0, hit.s - 0.5)), b = graph.pointAt(hit.edge, hit.s + 0.5);
      const right = (p.z - hit.z) * (b.x - a.x) - (p.x - hit.x) * (b.z - a.z) > 0;
      lift = Math.max(lift, footingLift({ cls: graph.className(hit.edge), dist: hit.dist, half: graph.d.ways.w[way] / 2,
        walk: (graph.d.ways.flags[way] & (right ? WAY.SIDEWALK_R : WAY.SIDEWALK_L)) !== 0, bridge: p.bridge }));
    }
    return lift;
  }

  private safeSurface(x: number, z: number, edge: number, radius: number, junction: boolean, hazardRadius = 0.4): Omit<SafePoint, 'kind'> | null {
    const surface = this.groundAt(x, z, edge);
    if (!surface) return null;
    const { collision } = this.a.ctx;
    if (collision.inside(x, z, surface.y + 0.55) || collision.resolve(x, z, radius, surface.y).hit) return null;
    if (junction && this.nearJunction(x, z, edge)) return null;
    if (hazardRadius > 0 && (this.obstacleNear(x, z, hazardRadius) || this.marketStallNear(x, z, hazardRadius))) return null;
    return { x, z, y: surface.y, bridge: surface.bridge, edge };
  }

  private nearJunction(x: number, z: number, edge: number): boolean {
    const graph = this.a.deps.roadGraph();
    if (!graph) return false;
    const a = graph.d.edges.a[edge], b = graph.d.edges.b[edge];
    const degree = (n: number) => graph.adjStart[n + 1] - graph.adjStart[n];
    // Jen opory těsně u uzlů: dav ani zábrana nesmějí stát v samotném křížení ulic.
    if (degree(a) >= 3 && Math.hypot(graph.d.nodes.x[a] - x, graph.d.nodes.z[a] - z) < 8) return true;
    if (degree(b) >= 3 && Math.hypot(graph.d.nodes.x[b] - x, graph.d.nodes.z[b] - z) < 8) return true;
    return false;
  }

  private archClear(p: TrackPoint, x: number, z: number, nx: number, nz: number): boolean {
    this.prepareHazardsAround(x, z, 32);
    const surface = this.groundAt(x, z, p.edge);
    if (!surface || this.obstacleNear(x, z, 8.2) || this.marketStallNear(x, z, 8.2)) return false;
    const { collision } = this.a.ctx;
    if (collision.inside(x, z, surface.y + 0.55) || collision.resolve(x, z, 0.25, surface.y).hit) return false;
    for (const side of [-1, 1]) {
      const px = x + nx * side * 6.1, pz = z + nz * side * 6.1, foot = this.groundAt(px, pz, p.edge);
      if (!foot || this.obstacleNear(px, pz, 1.25) || collision.inside(px, pz, foot.y + 0.55) || collision.resolve(px, pz, 0.25, foot.y).hit) return false;
    }
    return true;
  }

  private buildClosureMap(): void {
    const track = this.track;
    if (!track) return;
    // Vzorky už nesou index konkrétní hrany; neodhaduje se nejbližší vozovka v okruhu 18 m.
    this.edgePassages = track.points.map((p) => ({ edge: p.edge, km: p.km }));
    const graph = this.a.deps.roadGraph();
    // úplně zavřené ulice: i druhý směr a příčné spojky, jinak auta jezdí vedle běžců a stojí jim v křižovatkách;
    // počítá se několik snímků, do té doby platí uzavírka samotné trati
    this.companionSteps = graph && closureSteps(graph, track.points);
  }

  private growClosureMap(): void {
    const until = performance.now() + COMPANION_MS;
    while (this.companionSteps && performance.now() < until) {
      const step = this.companionSteps.next();
      if (!step.done) continue;
      this.companionSteps = null;
      this.edgePassages?.push(...step.value);
      this.scheduleKey = '';
    }
  }

  private parkingMinute = '';

  private syncParking(raceDay: boolean): void {
    const set = this.a.deps.setEventParkingClosures;
    if (!set) return;
    if (!raceDay) {
      if (this.parkingMinute) set(new Set());
      this.parkingMinute = '';
      return;
    }
    const minute = Math.floor(this.a.hour * 60), key = this.dateKey() + ':' + minute;
    if (!this.track || this.parkingMinute === key) return;
    this.parkingMinute = key;
    const closed = new Set<number>();
    // Opakovanou hranou může závod probíhat podruhé o několik hodin později.
    for (const p of this.track.points) if (minute < marathonRunnerMinute(p.km, 1) + 5) closed.add(p.edge);
    set(closed);
  }

  private syncClosures(): void {
    const { day, hour } = this.a;
    if (!marathonEventOn(day, hour)) {
      if (this.scheduleKey) { this.a.deps.setEventRoadClosures([]); this.a.deps.setTransitClosure?.(null); this.scheduleKey = ''; }
      this.syncWalkClosures(null);
      if (this.edgePassages && this.dateKey() !== this.scheduleKey.split(':').slice(0, 3).join(':')) this.edgePassages = this.companionSteps = null;
      return;
    }
    if (!this.track) return;
    if (!this.edgePassages) this.buildClosureMap();
    this.growClosureMap();
    const minute = Math.floor(hour * 60), key = `${this.dateKey()}:${minute}`;
    if (key === this.scheduleKey) return;
    const closed = new Set<number>();
    for (const p of this.edgePassages ?? []) if (marathonRoadClosed(day, hour, p.km)) closed.add(p.edge);
    // První mapa i doplnění spojek mohou přijít až po načtení trasy uprostřed závodu.
    this.a.deps.setEventRoadClosures(closed, !this.scheduleKey);
    this.a.deps.setTransitClosure?.({ points: this.track.points, closed: (km) => marathonRoadClosed(day, hour, km), key });
    this.syncWalkClosures(minute);
    this.scheduleKey = key;
  }

  /** Úseky trati zavřené pro chodce v dané minutě (null = po závodě nic). */
  private syncWalkClosures(minute: number | null): void {
    const set = this.a.deps.setWalkClosure, graph = this.a.deps.roadGraph();
    if (!set || !this.track || !graph || (minute === null && !this.walkClosed.size)) return;
    for (const block of this.walkBlocks ??= courseBlocks(this.track.points, graph)) {
      const on = minute !== null && blockClosed(block, minute);
      if (on === this.walkClosed.has(block.id)) continue;
      if (on) this.walkClosed.add(block.id); else this.walkClosed.delete(block.id);
      set(block.id, on ? { strips: block.strips, mayCross: (ax, az, bx, bz, seconds) => this.gapAt(block, (ax + bx) / 2, (az + bz) / 2, seconds) } : null);
    }
  }

  /** Je mezi běžci mezera na přejití? */
  private gapAt(block: CourseBlock, x: number, z: number, seconds: number): boolean {
    const p = this.a.ctx.player.pos, { length } = this.track!;
    // plný počet běžců = vzdálenější se už nevešli, vidět je jen po nejvzdálenějšího z nich
    const view = Math.min(this.runnerGap, this.runnerNow.length < RUNNER_MAX ? RUNNER_VIEW : this.runnerNow.reduce((d, r) => Math.max(d, Math.hypot(r.x - p.x, r.z - p.z)), 0) - FAR_HYSTERESIS);
    return courseClear(crossingChainage(block, x, z), length, this.a.hour * 60, seconds, this.runnerNow.map((r) => (r.km / OFFICIAL_DISTANCE_KM) * length), view - Math.hypot(p.x - x, p.z - z));
  }

  /** Místo brány; podle něj se vynechá i řídká řada zábran trati. Platí, dokud brána stojí: odjezd zaparkovaných aut ji nepřesune. */
  private gateCenter(): { center: TrackPoint; surface: { y: number; bridge: boolean } | null } {
    if (this.gateSpot) return this.gateSpot;
    const p = this.startPoint!;
    // Zvolit volný bod na trati v otevřené ploše; přednost má startovní čára, případně posun po trati.
    let center = p, surface = this.groundAt(p.x, p.z, p.edge);
    for (const offset of [0, 6, -6, 12, -12, 18, -18, 24, -24, 30, -30, 36, -36]) {
      const candidate = trackAt(this.track!, clamp(offset, 0, this.track!.length));
      const cs = this.groundAt(candidate.x, candidate.z, candidate.edge);
      if (cs && this.archClear(candidate, candidate.x, candidate.z, Math.cos(candidate.h), -Math.sin(candidate.h))) {
        center = candidate; surface = cs; break;
      }
    }
    return this.gateSpot = { center, surface };
  }

  private buildStartFinish(): THREE.Group {
    const { center, surface } = this.gateCenter();
    const heading = center.h;
    const tx = Math.sin(heading), tz = Math.cos(heading), nx = tz, nz = -tx;
    const y = surface?.y ?? this.a.ctx.collision.groundAt(center.x, center.z).y;
    const group = new THREE.Group();
    group.name = 'marathon-start-finish';
    // Osa X brány leží napříč tratí. Koberec i paty kopírují povrch včetně dlažby pěšího pásu nad terénem.
    const bridge = surface?.bridge ?? false;
    const world = (x: number, z: number) => ({ x: center.x + nx * x + tx * z, z: center.z + nz * x + tz * z, bridge });
    const lift = crossLift((x) => Math.max(...[-2, 0, 2].map((z) => this.footing(world(x, z)))));
    const ground = (x: number, z: number) => {
      const at = world(x, z);
      return (this.groundAt(at.x, at.z, center.edge)?.y ?? y) - y + lift(x);
    };
    const gate = this.gate = new MarathonGate(ground, this.fine, t('marathon.banner'));
    gate.update(this.a.hour);
    gate.group.rotation.y = heading;
    group.add(gate.group);

    this.startProps = [];
    const detail = this.fine ? 'fine' : 'plain', fence: THREE.BufferGeometry[] = [];
    // dál od brány stačí ve střední kvalitě hrubý panel (tentýž materiál, jedna dávka)
    const barrier = barrierGeometry(detail), coarse = this.fine ? barrier : barrierGeometry('far');
    for (const side of [-1, 1]) for (let i = -FENCE.each; i <= FENCE.each; i++) {
      // stánky trhu v den maratonu nestojí, proto jen skutečné překážky; sousední panely na sebe navazují
      const at = world(side * FENCE.side, i * FENCE.step), safe = this.safeSurface(at.x, at.z, center.edge, 0.3, false, 0);
      if (!safe || this.obstacleNear(at.x, at.z, 0.6) || this.atCar(safe, heading, this.startFinish!)) continue;
      this.startProps.push({ ...safe, kind: 'barrier' });
      fence.push((Math.abs(i) > 4 ? coarse : barrier).clone().rotateY(heading).translate(at.x - center.x, safe.y - y + this.footing(safe), at.z - center.z));
    }
    barrier.dispose(); coarse.dispose();
    if (fence.length) {
      const mesh = new THREE.Mesh(mergeParts(fence), fenceMaterial(detail));
      mesh.name = 'marathon-fence';
      mesh.castShadow = true;
      group.add(mesh);
    }
    const lane = FENCE.each * FENCE.step + 1.25;
    this.a.deps.setWalkClosure?.('maraton-brana', fence.length ? { strips: [{ ax: center.x - tx * lane, az: center.z - tz * lane, bx: center.x + tx * lane, bz: center.z + tz * lane, r: FENCE.side + 0.1, bridge }] } : null);
    const rnd = mulberry32(2030503), count = this.fine ? SPECTATORS.startUltra : SPECTATORS.start;
    this.startCrowd = this.placeSpectators('start', center, FENCE.side, GATE_REACH, [
      { groups: gateSpectators(rnd), limit: count.near }, { groups: spectatorGroups(SPECTATOR_REACH.start, rnd, 2), limit: count.far },
    ], rnd, 24, this.startProps);
    group.userData.marathonProps = this.startProps;
    group.userData.courseCenter = { x: center.x, z: center.z, h: center.h };
    group.position.set(center.x, y, center.z);
    return this.withCrowd(group, this.startCrowd);
  }

  private buildRouteSite(entry: SiteEntry, seed: number): THREE.Group {
    const { x, z, h, edge } = entry.sample, { collision } = this.a.ctx;
    this.prepareHazardsAround(x, z, 36);
    const center = this.groundAt(x, z, edge);
    const baseY = center?.y ?? collision.groundAt(x, z).y;
    const tx = Math.sin(h), tz = Math.cos(h), nx = tz, nz = -tx;
    const graph = this.a.deps.roadGraph()!;
    const way = graph.d.edges.way[edge], width = graph.d.ways.w[way] || 6;
    const barrierOffset = marathonBarrierOffset(width, entry.sample.s === 0);
    const group = new THREE.Group();
    group.name = `marathon-route-${Math.round(entry.sample.km * 1000)}`;
    const gate = entry.sample.s < 60 ? this.gateCenter().center : null;
    const spots: THREE.Matrix4[] = [];
    const props: SafePoint[] = [];
    const rnd = mulberry32(7181 + seed * 31);
    for (const side of [-1, 1]) {
      for (let j = -4; j <= 4; j++) {
        const along = j * 7.5, bx = x + tx * along + nx * side * barrierOffset, bz = z + tz * along + nz * side * barrierOffset;
        if (gate && Math.hypot(bx - gate.x, bz - gate.z) < GATE_REACH + 3) continue; // tady stojí souvislá řada u brány
        const safe = this.safeSurface(bx, bz, edge, 0.3, true, 1.0);
        if (!safe || this.atCar(safe, h, entry.site)) continue;
        props.push({ ...safe, kind: 'barrier' });
        spots.push(new THREE.Matrix4().makeRotationY(h).setPosition(bx - x, safe.y - baseY + this.footing(safe), bz - z));
      }
    }
    // podrobná řada zblízka, hrubá z dálky; přepíná update() podle vzdálenosti místa
    if (spots.length) for (const detail of [this.fine ? 'fine' : 'plain', this.fine ? 'plain' : 'far'] as const) {
      const barrier = barrierGeometry(detail), fence = new THREE.Mesh(mergeParts(spots.map((m) => barrier.clone().applyMatrix4(m))), fenceMaterial(detail));
      barrier.dispose();
      fence.name = 'marathon-fence';
      fence.castShadow = true;
      fence.visible = false;
      (entry.fences ??= []).push(fence);
      group.add(fence);
    }
    entry.crowd = this.placeSpectators(String(seed), entry.sample, barrierOffset, 32,
      [{ groups: spectatorGroups(SPECTATOR_REACH.route, rnd), limit: inHistoricCore(x, z) ? SPECTATORS.core : SPECTATORS.route }], rnd, 8, props);
    entry.props = props;
    group.userData.marathonProps = props;
    group.position.set(x, baseY, z);
    return this.withCrowd(group, entry.crowd);
  }

  /** Dav má místa ve světových souřadnicích, proto stojí vedle posunuté skupiny, ne v ní. */
  private withCrowd(group: THREE.Group, crowd: Crowd): THREE.Group {
    const root = new THREE.Group();
    root.add(group, crowd);
    return root;
  }

  private way(edge: number): { width: number } { const { d } = this.a.deps.roadGraph()!; return { width: d.ways.w[d.edges.way[edge]] || 6 }; }

  /** Bod osy trati; před startem pokračuje rovně dozadu. */
  private coursePoint(s: number): TrackPoint {
    const p = trackAt(this.track!, s);
    return s < 0 ? { ...p, x: p.x + Math.sin(p.h) * s, z: p.z + Math.cos(p.h) * s } : p;
  }

  /** Stojí se jen na chodníku nebo náměstí: ne na trati (ani na její protisměrné části), vozovce nebo u kolejí. */
  private standable(x: number, z: number, bridge: boolean, pad: number): boolean {
    const { world } = this.a.ctx, graph = this.a.deps.roadGraph()!;
    if (!this.courseArea) {
      this.courseArea = new Closures();
      this.courseArea.set('trat', { strips: courseBlocks(this.track!.points, graph).flatMap((b) => b.strips) });
    }
    const roads = world.tiles.get(`${Math.floor(x / 500)},${Math.floor(z / 500)}`)?.data.roads ?? [];
    return this.courseArea.open(x, z, bridge, pad) && !onRoad(roads, x, z, 0.2) && (world.tramClear?.railDistance(x, z) ?? Infinity) >= WALKER_GAUGE;
  }

  /**
   * Postaví skupinky podél trati za čáru zábran a místo kolem nich zavře chodcům, aby neprocházeli skrz ně.
   * Do `straight` metrů od středu se drží přímé řady zábran, dál zatáčí s tratí.
   */
  private placeSpectators(id: string, center: TrackPoint, barrier: number, straight: number, batches: { groups: Spectator[][]; limit: number }[], rnd: () => number, looks: number, props: SafePoint[]): Crowd {
    const spots: CrowdSpot[] = [], strips: ClosedStrip[] = [], start = this.startPoint!, atStart = id === 'start';
    const fences = props.filter((p) => p.kind === 'barrier'), fx = Math.sin(center.h), fz = Math.cos(center.h);
    for (const { groups, limit } of batches) {
      const full = spots.length + limit;
      for (const w of groups.flat()) {
        if (spots.length >= full) break;
        const c = Math.abs(w.along) <= straight ? { ...center, x: center.x + fx * w.along, z: center.z + fz * w.along } : this.coursePoint(center.s + w.along);
        // u startu mají diváky na starosti startovní skupinky
        if (!atStart && Math.hypot(c.x - start.x, c.z - start.z) < SPECTATOR_REACH.start + 8) continue;
        const width = this.way(c.edge).width, front = spectatorOffset(width, Math.max(barrier, marathonBarrierOffset(width, false)));
        const nx = Math.cos(c.h) * w.side, nz = -Math.sin(c.h) * w.side, x = c.x + nx * (front + w.out), z = c.z + nz * (front + w.out);
        // ne v rovině panelu ani vedle jeho konce
        if (fences.some((p) => Math.abs((x - p.x) * fx + (z - p.z) * fz) < 1.7 && Math.abs((x - p.x) * fz - (z - p.z) * fx) < 0.5)) continue;
        if (strips.some((p) => Math.hypot(p.ax - x, p.az - z) < 0.55)) continue;
        const safe = this.safeSurface(x, z, c.edge, 0.35, !atStart, 0.7);
        if (!safe || !this.standable(x, z, safe.bridge, Math.min(2.4, Math.max(SPECTATOR_R, front - 0.2 - courseHalf(width))))) continue;
        if (this.atCar(safe, undefined, atStart ? this.startFinish! : this.routeSites[Number(id)].site)) continue;
        props.push({ ...safe, kind: 'spectator' });
        spots.push([x, safe.y + this.footing(safe), z, Math.atan2(-nx, -nz) + w.turn, w.state]);
        strips.push({ ax: x, az: z, bx: x, bz: z, r: SPECTATOR_R, bridge: safe.bridge });
      }
    }
    // přechod mezi nimi hlídá uzavírka trati
    this.a.deps.setWalkClosure?.(`maraton-divaci:${id}`, spots.length ? { strips, mayCross: () => true } : null);
    const quality = this.a.ctx.settings?.quality, thrifty = atStart && (quality === 'low' || quality === 'medium');
    return makeCrowd(spots, rnd, this.a.crowdOpts({ looks, mixed: true, thrifty }));
  }

  /** Kolik diváků stojí v dosahu, ve kterém chodí chodci (počítají se do jejich stropu). */
  spectatorsNear(x: number, z: number): number {
    let n = 0;
    const s = this.startPoint;
    if (s && this.startCrowd && Math.hypot(s.x - x, s.z - z) < 230) n += this.startCrowd.persons;
    for (const e of this.routeSites) if (e.crowd && Math.hypot(e.sample.x - x, e.sample.z - z) < CROWD_VIEW) n += e.crowd.persons;
    return n;
  }

  private showInfo(): void {
    const { day } = this.a, date = marathonDate(day.y);
    const when = new Date(Date.UTC(date.day.y, date.day.m - 1, date.day.d));
    this.a.ctx.hud.dialog(t('marathon.title'), `<p>${t('marathon.info', { date: fmtDate(when, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>`, [
      { label: t('hud.close'), action: () => this.a.ctx.hud.closeDialog() },
    ]);
  }

  private visibleTrackProgress(px: number, pz: number): number[] {
    const track = this.track!, around: { i: number; d: number; s: number; km: number }[] = [];
    const cx = Math.floor(px / 100), cz = Math.floor(pz / 100), seen = new Set<number>();
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      for (const i of track.cells.get((cx + dx + 32768) * 65536 + cz + dz + 32768) ?? []) {
        if (seen.has(i)) continue;
        seen.add(i);
        const p = track.points[i], d = Math.hypot(px - p.x, pz - p.z);
        if (d < RUNNER_VIEW + 30) around.push({ i, d, s: p.s, km: p.km });
      }
    }
    around.sort((a, b) => a.s - b.s);
    const groups: { i: number; d: number; s: number; km: number }[][] = [];
    for (const p of around) {
      const last = groups.at(-1), prev = last?.at(-1);
      if (last && prev && p.s - prev.s < 18) last.push(p); else groups.push([p]);
    }
    return groups.map((g) => g.reduce((best, p) => p.d < best.d ? p : best).s);
  }

  private runnerPositionBlocked(x: number, z: number, edge: number, y: number): boolean {
    const { collision } = this.a.ctx;
    if (!this.groundAt(x, z, edge) || collision.inside(x, z, y + 0.55) || collision.resolve(x, z, 0.28, y).hit) return true;
    if (this.archPostBlocked(x, z) || this.a.deps.lampPoleAt?.(x, z, y, 0.55)) return true;
    // Panel má délku 2,5 m. Rezerva kolem obou konců zahrnuje i sloupek a šířku běžce.
    for (const b of this.barriers) {
      if (Math.abs(y - b.y) < 2 && (x - b.x) ** 2 + (z - b.z) ** 2 < 1.8 ** 2) return true;
    }
    if (this.obstacleNear(x, z, 0.36, true)) return true;
    const car = this.stranded;
    if (car && Math.abs(y - car.y) < 2 && insideBox(x - car.x, z - car.z, 0.36, car.box)) return true;
    return this.a.deps.trafficBlocked?.(x, z, 2.4) ?? false;
  }

  /** Stejná bezpečnostní podmínka jako při přidání běžce; čte ji vývojový test. */
  isRunnerClear(x: number, z: number, edge: number, y: number): boolean {
    return !this.runnerPositionBlocked(x, z, edge, y);
  }

  private archPostBlocked(x: number, z: number): boolean {
    const c = this.startFinish?.obj && this.gateSpot?.center;
    if (!c) return false;
    const dx = x - c.x, dz = z - c.z;
    const side = dx * Math.cos(c.h) - dz * Math.sin(c.h);
    const along = dx * Math.sin(c.h) + dz * Math.cos(c.h);
    return Math.abs(along) < 1.1 && Math.abs(Math.abs(side) - 6) < 1.1;
  }

  // Jedna lampa může stát vedle odchozí i vratné části trati. Pro každý průchod
  // určíme její staničení a stranu jednou, v souřadnicích trati u paty lampy.
  private readonly anchors = new WeakMap<object, { s: number; side: number; h: number; d2: number; nose: number }[]>();

  private anchor(track: Track, o: { x: number; z: number; kind?: string; box?: Obstacle['box'] }, station: number, distance2: number) {
    const known = this.anchors.get(o) ?? [];
    const index = known.findIndex(p => Math.abs(p.s - station) < 40);
    if (index >= 0) {
      // Zpoza rohu můžeme zahlédnout auto dřív, než jeho nejbližší bod
      // leží v prohledané části trati. Při přiblížení chybný průmět zahodíme.
      // Těsnou obrátku míjíme z obou stran. Tam už bod v dosahu
      // neměníme, jinak by běžec v obrátce náhle změnil stopu.
      if (known[index].d2 <= 36 || known[index].d2 <= distance2 + 1e-6) return known[index];
      known.splice(index, 1);
    }
    let best = Infinity, at = station;
    const project = (a: TrackPoint, b: TrackPoint) => {
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = clamp(((o.x - a.x) * dx + (o.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = (o.x - a.x - t * dx) ** 2 + (o.z - a.z - t * dz) ** 2;
      if (d < best) { best = d; at = a.s + (b.s - a.s) * t; }
    };
    if (station < 25) for (let i = 1; i < track.approach.length; i++) project(track.approach[i - 1], track.approach[i]);
    const points = track.points;
    let lo = 0, hi = points.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (points[mid].s < station - 25) lo = mid; else hi = mid;
    }
    for (let i = lo; i + 1 < points.length && points[i].s <= station + 25; i++) project(points[i], points[i + 1]);
    const p = approachStart(track, at) ?? trackAt(track, at);
    const side = (o.x - p.x) * Math.cos(p.h) - (o.z - p.z) * Math.sin(p.h);
    let nose = 0;
    // V zatáčce může příď vyčnívat přes stopu odvozenou ze středu auta.
    // Spočteme nejmenší odstup u obou nárazníků jednou, v souřadnicích
    // trati. Při průběhu kolem auta pak neměníme stranu ani šířku průchodu.
    if (o.kind === 'parked-car' && o.box && best < 36) {
      const { hx, hz, h } = o.box;
      for (const delta of [-hz, hz]) {
        const q = trackAt(track, at + delta);
        const lateral = (o.x - q.x) * Math.cos(q.h) - (o.z - q.z) * Math.sin(q.h);
        if (lateral * side <= 0 || Math.abs(Math.sin(q.h - h)) > 0.5) continue;
        const across = hx * Math.abs(Math.cos(q.h - h)) + hz * Math.abs(Math.sin(q.h - h));
        nose = Math.max(nose, across + Math.abs(side) - Math.abs(lateral));
      }
    }
    const item = { d2: best, s: at, h: p.h, side, nose };
    known.push(item);
    this.anchors.set(o, known);
    return item;
  }

  /** Směr i stopa se mění průběžně přes hranice krátkých úseků, i při doběhu poslední vlny. */
  private placeRunner(graph: RoadGraph, track: Track, point: TrackPoint, rank: number, minute: number) {
    const { x, z, s } = point;
    const at = (d: number) => d < 0 ? approachStart(track, d) ?? track.approach.at(-1)! : trackAt(track, d);
    const before = at(s - 5), after = at(s + 5);
    point.h = Math.atan2(after.x - before.x, after.z - before.z);
    const nx = Math.cos(point.h), nz = -Math.sin(point.h);
    const split = clamp((minute - marathonRunnerMinute(0, 1)) / 2, 0, 1);
    // Odstup od zábran omezíme po celé délce ulice, nikoli jen vedle jednotlivých panelů.
    const lane = (edge: number) => {
      const width = graph.d.ways.w[graph.wayOf(edge)];
      // Na krátkých spojnicích uvnitř zatáčky necháme rezervu i vůči obrubníku.
      const cap = Math.max(0, Math.min(marathonBarrierOffset(width, false) - 1.86, width / 2 - 1.3));
      const full = runnerOffset(rank, width, false);
      const target = track.twoWay.has(edge) ? runnerOffset(rank, width, true) : full;
      return clamp(full + (target - full) * split, -cap, cap);
    };
    // Průměr dvou sousedních devítimetrových oken proložíme podle staničení.
    // Samotný posun vzorků po metrech by při změně šířky přehodil stopu skokově.
    const meter = Math.floor(s), fraction = s - meter;
    let offset = 0;
    for (let k = -4; k <= 5; k++) {
      const weight = k === -4 ? 1 - fraction : k === 5 ? fraction : 1;
      offset += weight * lane(trackAt(track, meter + k).edge) / 9;
    }
    const startLane = START_LANES.get(rank);
    if (startLane !== undefined && s < 80) {
      const u = clamp((80 - s) / 55, 0, 1);
      offset += (startLane * 1.9 - offset) * u * u * (3 - 2 * u);
    }
    if (s < 0) {
      // Před ostrým rohem nástupu se řady plynule stáhnou na osu.
      const u = clamp(Math.abs(s - track.turn) / 20, 0, 1);
      offset *= u * u * (3 - 2 * u);
    }
    const base = this.groundAt(x, z, point.edge);
    if (!base) return null;
    // Půdorysy z obou stran vymezí volný pás. Rozšiřuje se o 16 cm na metr
    // běhu, aby i první běžec při 5,6 m/s uhýbal pomaleji než 1 m/s.
    let left = Infinity, right = -Infinity;
    const avoid = (o: { x: number; z: number; kind?: string; box?: Obstacle['box'] }, radius: number) => {
      const distance2 = (o.x - x) ** 2 + (o.z - z) ** 2;
      if (distance2 > 24 ** 2) return;
      const anchor = this.anchor(track, o, s, distance2), side = anchor.side;
      // U rohu může průmět na prodlouženou přímku vyjít do dráhy,
      // i když předmět leží mnoho metrů za koncem skutečného úseku.
      if (anchor.d2 > (radius + 2.5) ** 2) return;
      const along = Math.abs(s - anchor.s);
      let length = radius;
      if (o.box) {
        const { hx, hz, h } = o.box;
        const c = Math.abs(Math.cos(h - anchor.h)), t = Math.abs(Math.sin(h - anchor.h));
        radius = Math.max(hx * c + hz * t, anchor.nose) + 0.47;
        length = hz * c + hx * t + 0.47;
      }
      // Úzkou řadu laviček v ose pěší zóny míjíme celou vpravo.
      // Při kličkování mezi nimi a stánky by běžec skončil ve slepé mezeře.
      const passRight = side > 0 || (o.kind === 'bench' && Math.abs(side) < 0.9);
      const target = side + (passRight ? -radius : radius);
      const clearance = Math.max(0, along - length);
      const bound = target + (passRight ? 1 : -1) * clearance * 0.16;
      if (passRight) left = Math.min(left, bound); else right = Math.max(right, bound);
    };
    for (const lamp of this.a.deps.lampsNear?.(x, z, 24) ?? []) {
      if (Math.abs(lamp.y - base.y) < 1) avoid(lamp, 0.9);
    }
    const car = this.stranded;
    if (car && Math.abs(car.y - base.y) < 2) avoid(car, car.r + 0.55);
    const cx = Math.floor(x / OBSTACLE_CELL), cz = Math.floor(z / OBSTACLE_CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
      for (const o of this.obstacleGrid.get((cx + dx + 32768) * 65536 + cz + dz + 32768) ?? [])
        avoid(o, o.r + 0.55);
    offset = left >= right ? clamp(offset, right, left) : (left + right) / 2;
    // V obrátce jde délka tětivy k nule. Zmenšením rozestupu před vrcholem
    // se se změnou normály nepřehodí běžec jedním krokem na druhou stranu.
    // Stahování z vnější stopy začíná dříve než natáčení běžce.
    // Jinak se u obrátky sčítá náhlé zúžení ulice a změna směru.
    const entry = at(s - 10), exit = at(s + 10);
    offset *= Math.min(1, Math.hypot(exit.x - entry.x, exit.z - entry.z) / 20);
    const tryOffset = (u: number) => {
      point.x = x + nx * u; point.z = z + nz * u;
      if (!point.connector) {
        const bounded = { x: point.x, z: point.z, edge: point.edge };
        keepRunnerOnRoad(graph, bounded);
        const delta = Math.hypot(bounded.x - point.x, bounded.z - point.z);
        // V mezeře mezi hranami by přitažení až ke konci hrany trhalo stopu.
        const weight = u !== offset ? 1 : clamp((0.24 - delta) / 0.18, 0, 1);
        point.x += (bounded.x - point.x) * weight; point.z += (bounded.z - point.z) * weight;
      }
      // Skutečný boční odstup od osy po omezení na šířku ulice, i při otočení v zatáčce.
      point.lateral = (point.x - x) * nx + (point.z - z) * nz;
      const surface = this.groundAt(point.x, point.z, point.edge);
      return surface && !this.runnerPositionBlocked(point.x, point.z, point.edge, surface.y) ? surface : null;
    };
    const placed = tryOffset(offset);
    if (placed) return placed;
    // Zúžení u mobiliáře nebo zatáčky. Zkus nejprve nejbližší volnou stopu.
    // Mezi auty v úzké ulici stačí pár centimetrů, čtvrtmetrový úkrok by byl vidět.
    for (const step of SIDE_STEPS) {
      const free = tryOffset(offset - step) ?? tryOffset(offset + step);
      if (free) return free;
    }
    return null;
  }

  /** Divák má kruhový půdorys, u panelu počítáme i konce a patky. Rezerva od auta je 30 cm. */
  private atCar(p: { x: number; y: number; z: number }, heading?: number, site?: LazySite): boolean {
    const car = this.stranded;
    if (!car || Math.abs(p.y - car.y) >= 2) return false;
    const dx = p.x - car.x, dz = p.z - car.z, h = car.box.h;
    const hx = car.width / 2, hz = car.length / 2;
    if (heading === undefined) {
      if (!insideBox(dx, dz, SPECTATOR_R + 0.3, { hx, hz, h })) return false;
    } else {
      // Oddělující osy obou natočených obdélníků.
      const c = Math.abs(Math.cos(heading - h)), s = Math.abs(Math.sin(heading - h));
      const x = hx + 0.3, z = hz + 0.3, foot = 0.3, half = 1.25;
      if (Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) > x + foot * c + half * s ||
          Math.abs(dx * Math.sin(h) + dz * Math.cos(h)) > z + foot * s + half * c ||
          Math.abs(dx * Math.cos(heading) - dz * Math.sin(heading)) > foot + x * c + z * s ||
          Math.abs(dx * Math.sin(heading) + dz * Math.cos(heading)) > half + x * s + z * c) return false;
    }
    if (site && !this.skipped.has(site)) this.skipped.set(site, new THREE.Sphere(new THREE.Vector3(car.x, car.y + 1, car.z), 7));
    return true;
  }

  private syncCar(): void {
    const v = this.a.deps.vehicles?.strandedCar, car = this.stranded;
    if (v && (!car || car.x !== v.pos.x || car.z !== v.pos.z || car.y !== v.pos.y || car.box.h !== v.heading)) {
      this.stranded = { ...parkedCar(v.pos.x, v.pos.z, v.heading), y: v.pos.y,
        width: v.carSpec?.width ?? 2.3, length: v.carSpec?.length ?? 5.6 };
      // Uzavírka může začít až po sestavení stanoviště. Přestavíme jen dotčená místa.
      const hits = (props: SafePoint[], h: number) => props.some(p => this.atCar(p, p.kind === 'barrier' ? h : undefined));
      if (this.startFinish?.obj && this.gateSpot && hits(this.startProps, this.gateSpot.center.h)) this.startFinish.dispose();
      for (const e of this.routeSites) if (e.site.obj && hits(e.props, e.sample.h)) e.site.dispose();
    }
    if (v) return;
    this.stranded = undefined;
    if (!this.skipped.size) return;
    // Sloučené panely i diváci se obnoví až mimo záběr.
    const camera = this.a.ctx.camera;
    this.view.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const [site, gap] of this.skipped) {
      if (site.obj && this.view.intersectsSphere(gap)) continue;
      this.skipped.delete(site);
      site.dispose();
    }
  }

  private syncRunners(minute: number): void {
    const track = this.track, people: FieldRenderer | undefined = this.a.deps.people, graph = this.a.deps.roadGraph();
    if (!track || !people || !graph) { this.releaseRunners(); return; }
    // po skoku hodin (ruční čas, probuzení karty) jsou všichni jinde a předpověď, podle které se oblékli, neplatí
    if (minute - this.runnerMinute > CLOCK_JUMP || minute < this.runnerMinute - CLOCK_BACK) this.releaseRunners();
    this.runnerMinute = minute;
    const p = this.a.ctx.player.pos;
    const far = !!people.setDistant;
    const view = far ? FAR_VIEW : RUNNER_VIEW;
    const reserve = (rank: number) => far && this.runners.has(rank) ? FAR_HYSTERESIS : 0;
    this.prepareHazardsAround(p.x, p.z, view + 35);
    const occurrences = this.visibleTrackProgress(p.x, p.z);
    const desired = new Map<number, { point: TrackPoint; y: number }>();
    for (const s of occurrences) {
      const local = trackAt(track, s);
      const startWave = s < 600 && minute <= marathonRunnerMinute(0.75, 1);
      const center = marathonRunnerPercentileAt(local.km, minute);
      const focus = center ?? (minute < marathonRunnerMinute(local.km, 0) ? 0 : 1);
      const ranks = waveWindow(WAVE, FIELD_SIZE, focus, local.km);
      for (const rank of ranks) {
        const percentile = rank / (FIELD_SIZE - 1);
        if (percentile < 0 || percentile > 1) continue;
        const km = marathonRunnerKmAt(minute, percentile);
        const point = km !== null ? trackAt(track, km / OFFICIAL_DISTANCE_KM * track.length)
          : startWave ? approachStart(track,
            (minute - marathonRunnerMinute(0, percentile)) * 1000 / marathonPaceMinPerKm(0, percentile)) : null;
        if (!point) continue;
        if (desired.has(rank) || Math.hypot(point.x - p.x, point.z - p.z) > view + reserve(rank)) continue;
        const surface = this.placeRunner(graph, track, point, rank, minute);
        if (!surface || !this.a.ctx.world.tiles.has(tileKey(...tileOf(point.x, point.z)))) continue;
        // Na úzké cestě, v obrátce nebo na křížení se dva vzorky nemusí vedle sebe vejít.
        const rail = surface.bridge ? undefined : this.a.ctx.world.tramClear?.railDistance(point.x, point.z, false);
        const y = surface.y + runnerSurfaceLift(graph.className(point.edge), surface.bridge, rail);
        if (tooClose(point, y, desired.values())) continue;
        point.km = km ?? 0;
        desired.set(rank, { point, y });
      }
    }
    // Nejbližší běžci mají přednost při více současných průjezdech stejným místem.
    const quality = this.a.ctx.settings?.quality;
    const medium = quality === 'medium' || quality === 'low';
    const nearMax = medium ? 20 : RUNNER_MAX, nearRadius = medium ? 15 : 35;
    const candidates = [...desired.entries()].map(([rank, actor]) => {
      const distance = Math.hypot(actor.point.x - p.x, actor.point.z - p.z);
      return { rank, actor, distance, priority: distance - (distance > 100 ? reserve(rank) : 0) };
    });
    const chosen = candidates.sort((a, b) => a.priority - b.priority).slice(0, far ? FAR_MAX : RUNNER_MAX);
    chosen.sort((a, b) => a.distance - b.distance);
    const active = new Set(chosen.map(({ rank }) => rank));
    for (const [rank, actor] of this.runners) if (!active.has(rank)) {
      // Předáním k prolnutí končí vlastnictví id. V interiéru se prolnutí
      // zastaví a při přerušení se jeho dokončení vůbec nemusí ohlásit.
      this.runners.delete(rank);
      if (people.vanish && Math.hypot(actor.x - p.x, actor.z - p.z) <= view + FAR_HYSTERESIS + 5) people.vanish(actor.id);
      else people.remove(actor.id);
    }
    this.runnerNow = [];
    this.runnerGap = Infinity;
    let near = 0, added = 0;
    const second = minute * 60;
    /** kudy poběží: tempo se na nejbližších sto sekund bere jako stálé */
    const pathOf = (rank: number, s: number) => {
      const speed = 1000 / (60 * marathonPaceMinPerKm(s / track.length * OFFICIAL_DISTANCE_KM, rank / (FIELD_SIZE - 1)));
      return runnerPath(second, after => {
        const at = s + speed * after;
        // před příchodem na náměstí a za cílem nikdo není: všichni by se tam jinak „potkali“ v jediném bodě
        return at < 0 ? approachStart(track, at) ?? NOWHERE : at > track.length ? NOWHERE : trackAt(track, at);
      });
    };
    const fresh = chosen.some(({ rank }) => !this.runners.has(rank));
    if (fresh) for (const { rank, actor: { point } } of chosen) {
      const actor = this.runners.get(rank);
      if (actor && pathExpired(actor.path, second)) actor.path = pathOf(rank, point.s);
    }
    for (const { rank, actor: { point, y }, distance } of chosen) {
      let actor = this.runners.get(rank);
      if (!actor) {
        // seřazeno od nejbližších, zbytek přibude v dalších snímcích
        if (added >= NEW_PER_FRAME) { this.runnerGap = Math.min(this.runnerGap, distance); continue; }
        added++;
        const looks = this.runnerLooks ??= marathonRunnerLooks(this.a.deps.dress?.() ?? { temp: 16, month: 5 });
        const path = pathOf(rank, point.s), outfit = pickOutfit(rank, path, second, this.runners.values(), looks.length, RUNNER_SHIRTS);
        const look = withStartNumber(looks[outfit], startNumber(rank, FIELD_SIZE));
        const id = people.add(look, point.x, y, point.z, point.h, STATE.RUN);
        actor = { id, look, outfit, path, x: point.x, y, z: point.z, km: point.km, edge: point.edge };
        this.runners.set(rank, actor);
        people.appear?.(id);
      }
      // Jediná instance drží vzhled i krok. Přepnutí úrovně v pásmu 3 m
      // se při malém pohybu kamery nevrací sem a tam.
      const distant = near >= nearMax || distance > nearRadius + (actor.distant === false ? 3 : 0);
      if (!distant) near++;
      if (actor.distant !== distant) people.setDistant?.(actor.id, distant);
      actor.distant = distant;
      people.setTransform(actor.id, point.x, y, point.z, point.h);
      people.setGait(actor.id, advancePhase(0, point.s, actor.look.height, strideLength(actor.look.height) * gaitStride(STATE.RUN)), 0.95);
      actor.x = point.x; actor.y = y; actor.z = point.z; actor.km = point.km; actor.edge = point.edge;
      this.runnerNow.push({ rank, x: point.x, y, z: point.z, km: point.km, edge: point.edge, lateral: point.lateral! });
    }
  }

  private releaseRunners(): void {
    const people = this.a.deps.people;
    if (people) for (const a of this.runners.values()) people.remove(a.id);
    this.runners.clear(); this.runnerNow = []; this.runnerLooks = null;
  }

  update(dt: number): void {
    const a = this.a, p = a.ctx.player.pos, dayKey = this.dateKey(), active = this.active;
    const race = marathonDate(a.day.y).day;
    const raceDay = a.day.m === race.m && a.day.d === race.d && a.hour < 15.1;
    if (raceDay) this.requestRoute();
    const graph = a.deps.roadGraph();
    if (!this.track && this.routeData && graph) this.prepareRoute(graph);
    this.syncParking(raceDay);
    this.syncClosures();
    if (this.fine !== ultraMode.has('street')) {
      this.fine = !this.fine;
      this.startFinish?.dispose();
      for (const entry of this.routeSites) entry.site.dispose();
    }
    if (this.track && (active || this.visualsActive)) {
      // Načtená dlaždice ještě nemusí mít připojené budovy a kolize; diváci by pak stáli ve zdi.
      const ready: typeof a.ready = (x, z, r) => !a.ctx.world.pendingApply && a.ready(x, z, r);
      this.syncCar();
      this.startFinish?.update(p.x, p.z, ready, active);
      this.gate?.update(a.hour);
      if (this.startCrowd) a.tickCrowd(this.startCrowd, dt);
      const minute = a.hour * 60;
      this.barriers.length = 0;
      for (const prop of this.startProps) if (prop.kind === 'barrier') this.barriers.push(prop);
      for (const entry of this.routeSites) {
        const on = active && marathonRoadClosed(a.day, a.hour, entry.sample.km);
        entry.site.update(p.x, p.z, ready, on);
        if (entry.site.obj) for (const prop of entry.props) if (prop.kind === 'barrier') this.barriers.push(prop);
        if (entry.fences) {
          const eye = a.ctx.camera.position, near = Math.hypot(eye.x - entry.sample.x, eye.z - entry.sample.z) < FENCE_FAR;
          entry.fences[0].visible = near;
          entry.fences[1].visible = !near;
        }
        if (entry.crowd) {
          // sousední stanoviště mají diváky pár bodů vysoké, a každé by stálo další draw call
          const eye = a.ctx.camera.position, near = Math.hypot(eye.x - entry.sample.x, eye.z - entry.sample.z) < CROWD_VIEW + (entry.crowdNear === false ? 0 : 15);
          if (near !== (entry.crowdNear ?? true)) entry.crowd.setActive(near);
          entry.crowdNear = near;
          a.tickCrowd(entry.crowd, dt);
        }
      }
      if (active) this.syncRunners(minute); else this.releaseRunners();
    } else if (!active) this.releaseRunners();
    this.visualsActive = active;
    if (active && a.ctx.player.mode === 'foot' && this.startPoint) {
      const d = Math.hypot(p.x - this.startPoint.x, p.z - this.startPoint.z);
      if (d < 7) a.ctx.offerInteraction({ key: 'KeyE', label: t('marathon.watch'), dist: d, action: () => this.showInfo() });
      if (d < 20 && this.announced !== dayKey) {
        this.announced = dayKey;
        a.ctx.hud.notify(t('marathon.today'), 'info', 7000);
      }
    }
  }
}

function graphFlag(graph: RoadGraph | null, edge: number): number { return graph?.d.edges.flags[edge] ?? 0; }
function loadMarathonRoute(): Promise<RouteData> {
  return loadLate(() => import('../data/marathonRoute.json').then((mod) => (mod.default ?? mod) as RouteData));
}
