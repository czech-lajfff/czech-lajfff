import { lowerWays } from '../world/strakonicka';
import { across, inPrubezna } from '../world/prubezna';
import { seenByCamera, VIEW_GUARD } from '../core/inView';
import { ultraMode } from '../render/ultraMode';
import { realisticPaint } from '../vehicles/carUltra';
import { isServiceKind } from '../vehicles/beacons';
import { closureExit } from './closureExit';
import { mergeLateral, previewMerges, previewOrphanRamps, type PreviewMerge } from './previewTraffic';
import { underpassHint } from '../world/shortUnderpasses';
import { tunnelFloor } from './tunnels';
import { crossedStop } from '../missions/rating';
import { tramHasPriority } from '../transit/tramSignals';
import { rollWheel, steerWheel } from '../vehicles/carLights';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { Vehicle, VehicleManager } from '../vehicles/Vehicles';
import { VAN_SHARE, BODY_SPECS, CAR_SPECS, EMERGENCY_KINDS, EMERGENCY_SPECS, passengerBody, type CarBody, type CarKind, type CarSpec, type EmergencyKind } from '../vehicles/carSpecs';
import { EDGE, NODE, WAY } from '../data/roadCodec.mjs';
import { mulberry32, damp, type Polyline } from '../core/util';
import { vehicleLights } from '../world/skyLight';
import type { EdgePos, RoadGraph } from './RoadGraph';
import { signalColor, greenLeft, ctrlOffset, greenWaveGroup, greenWaveOffset, stopOffset, crossingStops, type SignalStop } from './signals';
import { TERMINAL_SIGNAL_DURATION, advanceSignalOverride, overrideLamp, overridePedestrianTime, startSignalOverride,
  occupiesSignalJunction, type SignalAction, type SignalOverride } from './signalOverride';
import { prepareTraffic, type TrafficPrep } from './roadsPrep';
import type { WeatherType } from '../city/weatherModel';
import {
  IDM, policeStoppingDistance, idmAccel, clampAccel, trafficTarget, chooseNext, turnSpeed, laneOffset, lanesPerDirection, mustYield, rankOfClass, angleDelta, spawnWeight,
  parkedGap, scanCrossings, crossingBlocks, laneTarget, lanesShared, laneChangeClear, laneEase, oncomingThreat, turnSide,
  chooseAvoidanceLane,
  ROUTE_AHEAD, ROUTE_MAX, LANE_ZONE, LANE_CHANGE_TIME, LANE_COOLDOWN, LANE_SEP,
  HOLD, driverFactor, fleeingSpeed, mobilGain, overtakeAllowed, laneNeighbors, parkSpot, parkDuration, parkInterval, curbOffset,
  mergeZipStep, PURSUIT_BACKUP_DELAY,
  MOBIL, OVERTAKE_NO_ZONE, OVERTAKE_BUSY_LOOK, PARK, PARK_BLINK, PARK_SHIFT,
  IZS, emergencyInterval, emergencyRoad, isUturn, uturnPoint, UTURN_SHIFT_ZONE, emergencyRedSpeed, EXIT, exitRole, yieldRole, yieldShift, rescueRightShift, izsLat, transitThreat,
  policeControlsCrossing, policeControlsNode, policeVehicleMayProceed, type PoliceTrafficControl,
  MOVING, BOX, newBoxPath, boxPathPush, pathsConflict, pathHit, boxDecideDist, boxCanStop, boxEntry, boxCanRepickCycle, fitsBetweenStopLines,
  canPassWasteTruck, wastePassDistance, WASTE_PASS_LOOK, WASTE_PASS_SPEED,
  type BoxPath, type YieldRole, type XAhead, type RouteStep, type LaneTarget, type NearCar, type Leader, type Follower, type OvertakeScene, type OncomingGap,
} from './trafficLogic';
import { roadwayShift } from './roadwayShifts';
import { inWaitCycle, canRepickWaitCycle, reservationCleared } from './trafficWait';
import { CrossingIndex, CROSS_ZONE, tileOf, type Crossing } from './crossings';
import { carThreat } from '../city/pedLogic';
import { t } from '../i18n';
import { CRASH_FROM, MAX_CRASHED } from '../physics/car/CrashedCar';
import { CRASH_WAIT, canReturn, capsuleGap, returnLength, returnOffset } from './crashReturn';
import { TrafficStore, CarIndex, type AiCar, type BoxRes, type SirenSource } from './trafficStore';
import { signalJunctions } from './innerStops';
import { TrafficIncidents, freeLanes, incidentBlocks, insideIncident, type Incident, type IncidentSpec } from './trafficIncidents';
import { ARRIVE, DRIVE_SNAP, MAX_DRIVEN, planDrive, type DispatchOptions, type DriveJob, type DriveLights, type DriveTarget, type DrivenCar } from './trafficMission';
import { ringCapacity, type TrafficRings } from './trafficNetwork';
import { TrafficRender, CAR_DRAW_DIST, type PedSignalPose, type SignalLamp } from './TrafficRender';
import { crossingRoad, crossingSigned, onBridge, onPosts, pedSignalPoses, roadSignHeight, signalPole, signFit } from './signs';
import { soundOut } from '../audio/mixer';
import { dopplerFactor, sirenGain } from '../audio/siren';
import type { SoftObstacle } from '../modes/manifestationLogic';

/** druh vozidla MHD */
export type TransitKind = 'tram' | 'bus' | 'trolleybus' | 'train' | 'ferry' | 'funicular';
/** vozidla MHD na silnici (tramvaje, autobusy): střed vozu, směr jízdy atan2(dx, dz), rychlost, délka a druh */
export type TramSource = () => { x: number; z: number; h: number; speed: number; length: number; kind: TransitKind; driver?: boolean; track?: Polyline; front?: number }[];
/** zastávky MHD (taxi a dodávky u nich nezastavují) */
export type StopSource = () => readonly { x: number; z: number }[];

export interface SignalJunctionTarget {
  node: number;
  ctrl: number;
  nodes: number[];
  x: number;
  z: number;
  heading: number;
  radius: number;
}

/** největší rozdíl výšky (m), při kterém hráč překáží autu: sklon ulice 10 % na 40 m; mostovky jsou nad hladinou výš */
const PLAYER_DY = 4;

export { HOLD };

const COLORS = ['#c0392b', '#2c3e50', '#7f8c8d', '#ecf0f1', '#16a085', '#8e44ad', '#2980b9', '#d35400', '#1b1b1b', '#95a5a6', '#556b2f', '#bfc4c9', '#7b241c'];
const SPAWN_MIN = 70, SPAWN_MAX = 360, DESPAWN = 430;
/** nejblíž k hráči, co se při snížení limitu nebo hustoty ještě stahuje (m) */
const REMOVE_FAR = 60;
/** po zvednutí limitu nejvýš jedno nové auto za tolik sekund */
const RAISE_EVERY = 0.5;
/** úseky dál než SPAWN_NEAR (střed) mají při vzniku aut váhu SPAWN_FAR_W */
const SPAWN_NEAR = 180, SPAWN_FAR_W = 0.45;
/** jak daleko po trase auto hledá vozidlo před sebou (m) */
const LEAD_LOOK = 80;
/** křižovatky s auty do této vzdálenosti (přednost, protijedoucí při odbočení vlevo) */
const APPROACH = 75;
/**
 * nejvýš blízkých uzlů v řetězu jedné křižovatky (boxStep): křížení dvou dvojitých vozovek má v OSM čtyři uzly do
 * čtverce; auto, které by si zabralo jen část z nich, by zůstalo stát uvnitř a drželo ostatní
 */
const CHAIN_MAX = 6;
/** nejvýš uzlů v řetězu křižovatky bez semaforů: v úzkých uličkách by delší řetěz držel celý blok */
const CHAIN_PLAIN = 3;
/** od této vzdálenosti před uzlem (m) auto s rezervací sleduje karoserie vozů, které v křižovatce stojí v jeho dráze */
const BODY_LOOK = 30;
/** příčná rezerva mezi karoseriemi při míjení vozu, který v křižovatce stojí (m) */
const BODY_MARGIN = 0.1;
/** stopčáry za křižovatkou, které rozhodují o vjezdu do ní, začínají na hranách do této vzdálenosti (m) */
const EXIT_LOOK = 30;
/** od této vzdálenosti po trase auta reagují na událost na vozovce: řadí se do volného pruhu (m) */
const INCIDENT_LOOK = 90;
/** otočení před překážkou: nejvýš tak daleko od ní (m), po takovém stání (s) a s volným protisměrem před a za autem (m) */
const TURN_BACK = { near: 60, road: 4, lane: 25, ahead: 8, behind: 14 };
/** překážka objížděná protisměrem; vehicle = skutečný vůz ve světě (svozový vůz) */
/** `beside` = v jednosměrce s jedním pruhem se smí objet i vlevo, když je tam místo */
interface PassObstacle { id: string; x: number; z: number; length: number; width: number; vehicle: Vehicle | null; beside?: boolean }
const INCIDENT_KEY = 'incident:';
const incidentKey = (i: Pick<Incident, 'id'>): string => INCIDENT_KEY + i.id;
const truckObstacle = (v: Vehicle): PassObstacle =>
  ({ id: v.model.root.uuid, x: v.pos.x, z: v.pos.z, length: v.carSpec!.length, width: v.carSpec!.width, vehicle: v });
/** odstup od levého okraje jednosměrky při objíždění (m) */
const BESIDE = 0.35;
/** silniční kontrola: po jakém stání (s) se policejní vůz bere jako překážka, jak daleko před ním (m) stojí kontrolovaný vůz a kolik smí být stranou */
const CHECK = { owner: 'road-check', after: 3, ahead: 14, side: 2.2 };
const newSiren = (car: AiCar | null): SirenSource => ({ car, x: 0, y: 0, z: 0, h: 0, node: -1, appE: -1, appF: true, runStop: null });
/** prudké brzdění: od tohoto zpomalení (m/s²), rozsah k plné síle a nejnižší rychlost (m/s) */
const SKID = { from: -4.5, range: 3.5, minSpeed: 4 };
/** nejblíž samostatně jedoucímu vozidlu smí vzniknout nové auto (m) */
const SPAWN_CLEAR = 110;
/**
 * ostré rozdvojení: větve svírají méně než `angle`, auta do `reach` m od konce hrany hledí na vozy do `near` m, které jsou
 * aspoň `ahead` m vpředu; `beside` = tak hluboko vedle sebe už se jen dojede, `link` = nejdelší spojka k rozdvojení (m)
 */
const UNKNOWN = 255;
const NO_STOPS: readonly SignalStop[] = [];
const FORK = { angle: 0.7, reach: 18, near: 14, ahead: 1.5, beside: -1.5, link: 10 };
/** třídy silnic, kde taxi a dodávky zastavují u okraje */
const PARK_CLASSES = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street']);
/** jak daleko po trase auto hledá místo k zastavení (m) */
const PARK_LOOK = 120;

/** jak dlouho po skoku času se čistí zavřené ulice (s); uzavírka se přepočítá až v dalších snímcích */
const JUMP_CLEAR = 5;

/**
 * Dopravní AI: auta jezdí po silničním grafu vpravo v pruzích (IDM odstup), zastavují na semaforech
 * (fáze podle řadiče křižovatky), v neřízených křižovatkách dávají přednost (hlavní silnice, zprava),
 * brzdí a troubí na hráče, vyhýbají se tramvajím. Hustota podle hodiny a počasí, spawn jen u hráče na
 * načtených dlaždicích. Vykreslení (dávka aut, světla aut, 2 meshe semaforů) je v `TrafficRender.ts`.
 */
export class Traffic {
  private readonly store = new TrafficStore();
  readonly cars = this.store.cars;
  get closedEdge(): number { return this.store.closedEdge; }
  private readonly eventClosedEdges = new Set<number>();
  private clockJumps: number | null = null;
  /** po skoku času zbývá tolik sekund, kdy auta na zavřených ulicích zmizí (závod se objeví naráz) */
  private jumpClear = 0;
  get eventClosedCount(): number { return this.eventClosedEdges.size; }
  eventClosed(edge: number): boolean { return this.eventClosedEdges.has(edge); }

  /** Do not spawn traffic or plan new routes onto temporary event roads. Existing cars clear their current edge. */
  setEventClosures(edges: Iterable<number>, initial = false): void {
    const next = new Set(edges);
    if (next.size === this.eventClosedEdges.size && [...next].every((e) => this.eventClosedEdges.has(e))) return;
    this.eventClosedEdges.clear();
    for (const e of next) this.eventClosedEdges.add(e);
    this.candAt = -Infinity;
    this.deadEnds.clear(); // kam se nedalo jet přes uzavírku, se po ní zase dá
    // Při opožděném načtení už na trati běží závod. Při běžném posunu uzavírky auta dojedou.
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      if (initial && !car.job && next.has(car.edge)) { this.removeCar(i); this.stats.despawned++; continue; }
      // Cars already on a closing street may finish that block, but discard a route that would enter another one.
      const blocked = car.route.findIndex((step) => this.eventClosedEdges.has(step.edge));
      if (blocked >= 0) car.route.length = blocked;
    }
  }

  private readonly incidents = new TrafficIncidents();
  /** události na vozovce (test a obraz na mapě) */
  get incidentList(): readonly Incident[] { return this.incidents.list; }
  /** silnice uzavřené událostí a číslo jejich poslední změny (navigace) */
  get incidentClosures(): ReadonlySet<number> { return this.incidents.closed; }
  get incidentVersion(): number { return this.incidents.version; }

  /**
   * Nehoda, zásah nebo práce na vozovce (#189): `lane` auta objedou vedlejším pruhem nebo volným protisměrem, `road`
   * silnici uzavře: nová auta na ni nevjedou, ta před překážkou se v obousměrné ulici otočí. Vrací id, nebo 0, když
   * poblíž není silnice pro auta. Model překážky kreslí mise.
   */
  addIncident(o: IncidentSpec): number {
    const it = this.graph && this.incidents.add(this.graph, o);
    if (!it) return 0;
    if (it.blocks === 'road') this.avoidEdge(it.edge);
    return it.id;
  }

  /** Smí se volat opakovaně, i pro už odebranou událost. */
  removeIncident(id: number): void { if (this.incidents.remove(id)) this.candAt = -Infinity; }

  /** Uvolní všechno, co mise v dopravě drží; bezpečné opakovaně i bez silnic. */
  releaseOwner(owner: string): void {
    if (this.incidents.releaseOwner(owner)) this.candAt = -Infinity;
    for (let i = this.jobs.length - 1; i >= 0; i--) if (this.jobs[i].owner === owner) this.releaseCar(this.jobs[i]);
  }

  /** Trasy aut zkrátí před uzavřenou hranou; auta na ní dojedou k překážce. */
  private avoidEdge(edge: number): void {
    this.candAt = -Infinity;
    for (const j of this.jobs) if (j.to.edge !== edge && j.plan.some((st) => st.edge === edge)) j.plan.length = 0;
    for (const c of this.cars) {
      if (c.job?.to.edge === edge) continue; // vůz mise jede právě sem
      const i = c.route.findIndex((step) => step.edge === edge);
      // výjezd, do kterého už auto projíždí křižovatkou, dojede a otočí se až před překážkou
      if (i < 0 || c.res.some((r) => r.on && r.exit >> 1 === edge)) continue;
      while (c.route.length > i) this.stepPool.push(c.route.pop()!);
    }
  }

  tryCloseEdge(edge: number): boolean { return this.store.tryCloseEdge(edge); }

  reopenEdge(edge: number): void {
    if (this.store.reopenEdge(edge)) this.candAt = -Infinity;
  }

  /** postavené sloupky chodeckých semaforů v okolí (StreetSigns): světla se kreslí jen na nich */
  pedPosts: ((x: number, z: number, r: number) => { x: number; z: number; h: number; y: number; node?: number }[]) | null = null;
  /** auto prudce brzdí: volá se každý krok, dokud to trvá, se silou 0–1 (zvuk pneumatik) */
  onSkid?: (id: number, x: number, z: number, strength: number) => void;

  readonly view = new TrafficRender();
  /** skupina meshů provozu ve scéně (testy ji skrývají) */
  get group(): THREE.Group { return this.view.group; }
  /** max. počet aut (podle kvality) a násobič hustoty */
  private cap = 28;
  /** po zvednutí limitu se doplňuje po jednom autě, ne skokem */
  private raised = false;
  private nextRaise = 0;
  /** nejvíc aut podle kvality; po snížení (i v režimu Auto) se přebytek stáhne postupně, mimo záběr */
  get maxCars(): number { return this.cap; }
  set maxCars(value: number) {
    const running = this.cars.length > 0;
    // cíl závisí i na hodině a počasí, takže přebytek může být i pod novým limitem; smyčka sama skončí na cíli
    if (running && value < this.cap) this.reconcileDensity = true;
    if (running && value > this.cap) this.raised = true;
    this.cap = value;
  }
  density = 1;
  enabled = true;
  /** Koordinované fáze ve směru, kterým hráč mířil při zapnutí. */
  greenWave = false;
  private reconcileDensity = false;
  /** čas semaforů (reálné sekundy) */
  t = 0;
  /** Active police direction; it overrides lights only at the listed nodes. */
  manualControl: PoliceTrafficControl | null = null;
  private signalOverride: { junction: SignalJunctionTarget; state: SignalOverride; approaches: SignalStop[] } | null = null;
  readonly stats = { spawned: 0, despawned: 0, signalStops: 0, honks: 0, crashes: 0, yields: 0, redStops: 0, crossingStops: 0, laneChanges: 0, leftYields: 0, repicks: 0, merges: 0, overtakes: 0, parks: 0, parkCancels: 0, emergencies: 0, izsRedRuns: 0, izsWaits: 0, izsYields: 0, boxWaits: 0, boxBlocks: 0, boxForced: 0, boxCycles: 0, boxCycleRelease: { id: 0, edge: 0, wait: 0 } };
  readonly deviceReactions = { slowed: 0 };
  private readonly deviceAlerts: { x: number; z: number; until: number }[] = [];

  /** Nearby non-emergency traffic hesitates briefly after a simulated device disturbance. */
  alertAt(x: number, z: number, duration = 8): void {
    this.deviceAlerts.push({ x, z, until: this.t + duration });
    if (this.deviceAlerts.length > 12) this.deviceAlerts.shift();
  }
  /** vozidlo IZS, které právě jede (nejvýš jedno), a čas dalšího náhodného výjezdu (čas provozu, reálné s) */
  izsCar: AiCar | null = null;
  /** vozy IZS, které nahradil nový výjezd přímo před kamerou: dojedou bez majáků a zmizí, jakmile nejsou v záběru */
  private retired = new Set<AiCar>();
  emergencyAt = 0;
  /** všechno, co právě jede se sirénou: náhodný výjezd, vozy misí a vozidlo hráče */
  private readonly sirens: SirenSource[] = [];
  private readonly playerSiren = newSiren(null);
  /** místo, kde vůz hráče s majáky vjíždí z vrat do vozovky; edge −1 = nikde. `moved` = kdy se vůz naposledy hnul, `first` = auto, které mu má uvolnit cestu */
  private readonly exit = { edge: -1, s: 0, x: 0, z: 0, moved: 0, lit: false, first: 0 };
  /** vozidla řízená misemi */
  private readonly jobs: DriveJob[] = [];
  private izsNotified = -1;
  private lastCam = new THREE.Vector3(1e9, 0, 0);
  /** provoz naposledy pustil sirénu (vypíná ji jen při změně) */
  private sirenOn = false;
  /** přechody pro chodce (po načtení grafu); sdílí je chodci */
  crossings: CrossingIndex | null = null;
  private xAhead: XAhead<Crossing>[] = [];
  private graph: RoadGraph | null = null;
  private previewMerge: ReadonlyMap<number, PreviewMerge> = new Map();
  private previewOrphans: ReadonlySet<number> = new Set();
  private readonly tubeLength = new Map<number, number>();
  private readonly visibleCars: AiCar[] = [];
  private stops: SignalStop[] = [];
  private waveAnchor: { x: number; z: number; heading: number; time: number } | null = null;
  private waveControllers = new Map<number, { distance: number; group: 0 | 1 }>();
  private localStops: SignalStop[] = [];
  crossedRed(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    return this.localStops.some(s => Math.abs(s.x - b.x) < 30 && Math.abs(s.z - b.z) < 30 &&
      crossedStop(a, b, s) && this.colorOf(s) === 'red');
  }
  private stopsByEdge = new Map<number, SignalStop[]>();
  /** směry hran uvnitř světelných křižovatek: přednost tam řeší fáze a rezervace, ne pravidlo pravé ruky */
  private inner: ReadonlySet<number> = new Set();
  /** směry hran, ze kterých se dá dojet do hlavní sítě (trafficNetwork.ts) */
  private live: Uint8Array = new Uint8Array(0);
  private rings: TrafficRings = { of: new Int32Array(0), len: new Float32Array(0) };
  /** křižovatky, do kterých se vjíždí od stopčáry */
  private litNodes: ReadonlySet<number> = new Set();
  private carDegree: Uint8Array = new Uint8Array(0);
  private nodeWidth: Float32Array = new Float32Array(0);
  private candidates: number[] = [];
  /** součtové váhy kandidátů (spawnWeight) pro výběr úměrný váze */
  private candCum: number[] = [];
  private candAt = -1e9;
  private candPos = { x: 1e9, z: 1e9 };
  private rnd = mulberry32(4242);
  private nearAt = -1e9;
  private tmpV = new THREE.Vector3();
  private pt = { x: 0, z: 0, h: 0 };
  private readonly byLane = new CarIndex();
  private readonly inJunction = new CarIndex();
  private lastId = 0;
  /** volné kroky trasy k opětovnému použití (bez alokací při přechodu hran) */
  private stepPool: RouteStep[] = [];
  /** Skutečné konce směru v neměnném grafu; prázdná fronta sama o sobě konec neznamená. */
  private deadEnds = new Set<number>();
  private cycleAt = 0;
  private lt: LaneTarget = { lo: 0, hi: 0, dist: Infinity, turnIdx: -1, turnDist: Infinity };
  private near: NearCar[] = [];
  private nb = { ahead: -1, behind: -1 };
  private curL: Leader = { gap: 0, v: 0 };
  private tLead: Leader = { gap: 0, v: 0 };
  private tFollow: Follower = { gap: 0, v: 0, v0: 0 };
  private oncoming: OncomingGap[] = [];
  private scene: OvertakeScene = { stopDist: Infinity, junctionDist: Infinity, inJunction: false, crossingDist: Infinity, crossingBusy: false, leaderHold: 0 };
  /** zakázané úseky pro zastavení (dvojice od–do) */
  private bans = new Float64Array(64);
  /** rezervované dráhy přes křižovatky po uzlech (každý snímek znovu, rezervace v kroku auta se přidávají hned) */
  private boxes = new Map<number, BoxRes[]>();
  private resPool: BoxRes[] = [];
  /** sousední křižovatky, jejichž plocha se s plochou uzlu překrývá (OSM: dvojité vozovky, složité křižovatky) */
  private boxNear = new Map<number, number[]>();
  /** ostrá rozdvojení u konců hran podle čísla hrany (forkZone) */
  private forkZones = new Uint8Array(0);
  /** první křižovatka před autem (nextJunction): uzel, vzdálenost středu auta k jejímu středu, vjezd, výjezd a jeho index v trase */
  private jx = { node: -1, dist: 0, appE: -1, appF: true, exit: null as RouteStep | null, idx: 0 };
  /** řetěz blízkých křižovatek před autem (boxStep) */
  private chain: { node: number; dist: number; appE: number; appF: boolean; exit: RouteStep; idx: number; half: number; r: BoxRes | null }[] = [];
  /** auta podle id (pojistka proti vzájemnému čekání před křižovatkami) */
  private parkedObstacles: VehicleManager['vehicles'] = [];
  private softObstacles: readonly SoftObstacle[] = [];
  /** stojící svozové vozy se připraví jednou za snímek, ne v každém kroku každého auta */
  private wasteTrucks: Vehicle[] = [];
  /** silniční kontroly: policejní vůz → od kdy stojí a jeho událost na vozovce */
  private readonly roadChecks = new Map<Vehicle, { since: number; at: Incident | null }>();
  private incidentDist = Infinity;
  private readonly laneRange = { lo: 0, hi: 0 };
  private byId = new Map<number, AiCar>();

  /** night = míra noci 0–1 (světlomety a zadní světla), transitStops = zastávky MHD */
  constructor(private ctx: GameCtx, private vehicles: VehicleManager, private trams: TramSource, private weather: () => WeatherType, private night: () => number = () => 0, private transitStops: StopSource = () => []) {
    ctx.scene.add(this.view.group);
    this.view.groundAt = (x, z, near) => ctx.collision.groundAt(x, z, near).y;
    this.emergencyAt = emergencyInterval(this.rnd());
    ctx.world.onTileLoaded.push((t) => {
      this.crossings?.ensureTile(t.key);
      const g = this.graph;
      if (!g) return;
      for (const c of this.cars) {
        if (c.route.length) continue;
        const n = this.endNode(g, c.edge, c.forward);
        if (tileOf(g.d.nodes.x[n], g.d.nodes.z[n]) === t.key) this.extendRoute(g, c);
      }
    });
    ctx.world.onTileUnloaded.push((t) => { this.crossings?.unloadTile(t.key); this.trimRoutes(t.key); });
  }

  /** Moving people-sized hazards that should make traffic yield rather than collide. */
  setSoftObstacles(obstacles: readonly SoftObstacle[]): void { this.softObstacles = obstacles; }

  /**
   * prep = semafory a uzly přechodů připravené ve workeru silnic (#89), jinak se spočítají zde. loadedTiles = false:
   * přechody už načtených dlaždic doplní volající po snímcích (RoadSystem), nové dlaždice se přidají samy.
   */
  setGraph(g: RoadGraph, prep: TrafficPrep = prepareTraffic(g.d), loadedTiles = true): void {
    this.graph = g;
    this.tubeLength.clear();
    for (const p of g.d.tunnels?.values() ?? []) this.tubeLength.set(p.tube, Math.max(p.s1, this.tubeLength.get(p.tube) ?? 0));
    const blanka = this.tubeLength.has(179857263);
    this.previewMerge = previewMerges(g, blanka);
    this.previewOrphans = previewOrphanRamps(g, blanka);
    this.boxNear.clear();
    this.forkZones = new Uint8Array(g.edgeCount).fill(UNKNOWN);
    this.byLane.resize(2 * g.edgeCount); this.inJunction.resize(g.nodeCount);
    this.deadEnds.clear();
    this.signalOverride = null;
    ({ carDegree: this.carDegree, nodeWidth: this.nodeWidth, stops: this.stops, inner: this.inner, live: this.live, rings: this.rings } = prep);
    for (const s of this.stops) {
      let a = this.stopsByEdge.get(s.edge);
      if (!a) { a = []; this.stopsByEdge.set(s.edge, a); }
      a.push(s);
    }
    this.litNodes = signalJunctions(g, this.carDegree, this.stops);
    // přechody po dlaždicích: už načtené hned, další s načtením dlaždice
    this.crossings = new CrossingIndex(g, this.carDegree, crossingStops(prep), prep.crossingTiles);
    if (loadedTiles) for (const k of this.ctx.world.tiles.keys()) this.crossings.ensureTile(k);
    this.prepareGreenWave();
  }

  /** stíny aut provozu (jen vysoká kvalita: draw cally a trojúhelníky stínového průchodu) */
  set shadows(on: boolean) { this.view.shadows = on; }

  /** Barva semaforu pro stopčáru; zelená vlna mění fázi řadiče, při řízení policistou semafor zhasne. */
  readonly colorOf = (s: SignalStop): SignalLamp => this.signalColorAt(s, this.t);

  signalColorAt(s: SignalStop, time: number): SignalLamp {
    if (this.isManualNode(s.node)) return 'off';
    const override = this.terminalOverrideFor(s.ctrl);
    return override ? overrideLamp(override, s.group, Math.max(time, override.since))
      : signalColor(time, this.signalOffset(s.ctrl), s.group);
  }

  private signalOffset(ctrl: number): number {
    const wave = this.waveControllers.get(ctrl), anchor = this.waveAnchor;
    return wave && anchor ? greenWaveOffset(anchor.time, wave.distance, wave.group) : ctrlOffset(ctrl);
  }

  /** Na blikající žluté se přechod chová jako neřízený, v ostatních stavech má bezpečnou délku volna. */
  readonly pedestrianGreenLeft = (ctrl: number, group: 0 | 1): number | null => {
    const override = this.terminalOverrideFor(ctrl);
    return override ? overridePedestrianTime(override, group, this.t)
      : greenLeft(this.t, this.signalOffset(ctrl), group === 0 ? 1 : 0);
  };

  readonly pedGreen = (ctrl: number, group: 0 | 1): boolean => (this.pedestrianGreenLeft(ctrl, group) ?? 0) > 0;

  private terminalOverrideFor(ctrl: number): SignalOverride | null {
    const override = this.signalOverride;
    return override?.junction.ctrl === ctrl && this.manualControl?.ctrl !== ctrl ? override.state : null;
  }

  terminalSignalBusy(): boolean { return this.signalOverride !== null; }

  terminalSignalRemaining(): number {
    const state = this.signalOverride?.state;
    return state?.phase === 'active' ? Math.max(0, TERMINAL_SIGNAL_DURATION - (this.t - state.since)) : 0;
  }

  terminalJunction(): SignalJunctionTarget | null {
    const target = this.signalOverride?.junction;
    if (!target || this.manualControl?.ctrl === target.ctrl) return null;
    return target;
  }

  terminalTransitMayProceed(heading: number, gap: number, speed: number, deceleration: number): boolean {
    const override = this.signalOverride;
    if (!override || this.manualControl?.ctrl === override.junction.ctrl) return true;
    const { state, approaches } = override;
    if (state.phase === 'active' && state.action === 'flash') return true;
    const stop = approaches.find(s => Math.abs(angleDelta(s.h, heading)) < Math.PI / 4);
    if (!stop) return false;
    const color = overrideLamp(state, stop.group, this.t);
    return color === 'green' || (color === 'amber' && gap <= policeStoppingDistance(speed, deceleration));
  }

  setTerminalSignal(junction: SignalJunctionTarget, action: SignalAction, heading: number): boolean {
    if (!this.enabled || this.signalOverride || this.manualControl?.ctrl === junction.ctrl) return false;
    const axes: [number | null, number | null] = [null, null];
    let previous = 0;
    const approaches = this.stops.filter(stop => stop.ctrl === junction.ctrl);
    for (const stop of approaches) {
      axes[stop.group] ??= stop.h;
      const color = this.colorOf(stop);
      if (color === 'green' || color === 'amber') previous |= 1 << stop.group;
    }
    if (axes[0] === null || axes[1] === null) return false;
    const group = greenWaveGroup(axes, heading);
    this.signalOverride = { junction, approaches, state: startSignalOverride(action, group, previous, this.t) };
    return true;
  }

  private stepTerminalSignal(): void {
    const override = this.signalOverride;
    if (!override) return;
    const { junction, state } = override;
    if (this.manualControl?.ctrl === junction.ctrl) {
      // Policista má přednost. Po jeho odchodu nech nejdřív dojet proud, který pouštěl.
      override.state = { ...state, phase: 'exit-clear', since: this.t };
      return;
    }
    const waiting = state.phase === 'entry-clear' || state.phase === 'exit-clear';
    const crossings = this.crossings;
    const clear = waiting && this.terminalJunctionClear(junction, override.approaches) && !crossings?.near(junction.x, junction.z, 32)
      .some(crossing => crossing.ctrl === junction.ctrl && crossing.pedStamp === crossings.pedFrame && crossing.peds.length > 0);
    const next = advanceSignalOverride(state, this.t, clear);
    if (next) override.state = next;
    else this.signalOverride = null;
  }

  /** Zapne či vypne koordinované fáze. Nová vlna se ukotví v poloze, směru a čase hráče. */
  setGreenWave(enabled: boolean): void {
    if (this.greenWave === enabled && (enabled ? this.waveAnchor !== null : true)) return;
    this.greenWave = enabled;
    this.waveAnchor = enabled ? {
      x: this.ctx.player.pos.x,
      z: this.ctx.player.pos.z,
      heading: this.ctx.rig.forwardYaw,
      time: this.t,
    } : null;
    this.prepareGreenWave();
  }

  /** Nastaví božský násobič a zapne postupné stažení vozů nad nový cíl. */
  setGodDensity(density: number): void {
    this.density = Math.max(0, Math.min(3, Number.isFinite(density) ? density : 1));
    this.reconcileDensity = true;
  }

  /** Po načtení savu hráčova poloha nahradí výchozí pozici použité při stavbě systémů. */
  refreshGreenWaveAnchor(): void {
    if (!this.greenWave) return;
    this.waveAnchor = { x: this.ctx.player.pos.x, z: this.ctx.player.pos.z, heading: this.ctx.rig.forwardYaw, time: this.t };
    this.prepareGreenWave();
  }

  private prepareGreenWave(): void {
    this.waveControllers.clear();
    const anchor = this.waveAnchor, graph = this.graph;
    if (!this.greenWave || !anchor || !graph) return;
    const axes = new Map<number, [number | null, number | null]>();
    for (const stop of this.stops) {
      let pair = axes.get(stop.ctrl);
      if (!pair) { pair = [null, null]; axes.set(stop.ctrl, pair); }
      if (pair[stop.group] === null) pair[stop.group] = stop.h;
    }
    const forwardX = Math.sin(anchor.heading), forwardZ = Math.cos(anchor.heading);
    for (const [ctrl, pair] of axes) {
      const node = ctrl;
      const x = graph.d.nodes.x[node], z = graph.d.nodes.z[node];
      this.waveControllers.set(ctrl, {
        distance: (x - anchor.x) * forwardX + (z - anchor.z) * forwardZ,
        group: greenWaveGroup(pair, anchor.heading),
      });
    }
  }
  /** Pedestrian signal lenses also go dark under police control. */
  readonly pedSignalState = (p: PedSignalPose): boolean | 'off' => {
    if (this.manualControl && policeControlsCrossing(this.manualControl, p.node, p.ctrl, p.x, p.z)) return 'off';
    const time = this.pedestrianGreenLeft(p.ctrl, p.group);
    return time === null ? 'off' : time > 0;
  };

  private isManualNode(node: number): boolean {
    return !!this.manualControl && policeControlsNode(this.manualControl, node);
  }

  /** Nearest signal-controlled junction with at least two crossing vehicle axes; called only on dispatch. */
  nearestSignalizedJunction(x: number, z: number, maxDistance = 900): SignalJunctionTarget | null {
    const g = this.graph;
    if (!g) return null;
    const stopsByCtrl = new Map<number, SignalStop[]>();
    for (const stop of this.stops) {
      let group = stopsByCtrl.get(stop.ctrl);
      if (!group) { group = []; stopsByCtrl.set(stop.ctrl, group); }
      group.push(stop);
    }
    const seen = new Set<number>();
    let best: SignalJunctionTarget | null = null, bestD = maxDistance;
    for (const stop of this.stops) {
      const node = stop.node;
      if (seen.has(node)) continue;
      seen.add(node);
      if (this.carDegree[node] < 3) continue;
      const approachAxes: number[] = [];
      for (let i = g.adjStart[node]; i < g.adjStart[node + 1]; i++) {
        const edge = g.adjEdge[i], flags = g.d.edges.flags[edge];
        const heading = g.d.edges.b[edge] === node && (flags & EDGE.CAR_F) ? this.endHeading(g, edge, true, true)
          : g.d.edges.a[edge] === node && (flags & EDGE.CAR_B) ? this.endHeading(g, edge, false, true) : null;
        if (heading === null || approachAxes.some(h => Math.abs(Math.sin(h - heading)) < Math.sin(Math.PI / 4))) continue;
        approachAxes.push(heading);
      }
      if (approachAxes.length < 2) continue;
      const nx = g.d.nodes.x[node], nz = g.d.nodes.z[node];
      const d = Math.hypot(nx - x, nz - z);
      if (d > bestD) continue;
      const nodes = new Set<number>([node]);
      for (const other of stopsByCtrl.get(stop.ctrl) ?? []) {
        const ox = g.d.nodes.x[other.node], oz = g.d.nodes.z[other.node];
        if (Math.hypot(ox - nx, oz - nz) <= 24) nodes.add(other.node);
      }
      const approach = this.stops.find(s => s.node === node);
      if (!approach) continue;
      bestD = d;
      best = { node, ctrl: stop.ctrl, nodes: [...nodes], x: nx, z: nz, heading: approach.h,
        radius: Math.max(4, this.nodeWidth[node] / 2) };
    }
    return best;
  }

  /** Approaches that were green before takeover; used only for safe clearance during Caution. */
  previousGreenHeadings(junction: SignalJunctionTarget): number[] {
    const headings: number[] = [];
    for (const stop of this.stops) {
      if (!junction.nodes.includes(stop.node)) continue;
      if (this.colorOf(stop) === 'green' || this.colorOf(stop) === 'amber') headings.push(stop.h);
    }
    return headings;
  }

  /** Stopčáry a geometrie odlišují skutečný vjezd od vozidel čekajících v okolí. */
  private terminalJunctionClear(junction: SignalJunctionTarget, approaches: readonly SignalStop[]): boolean {
    const graph = this.graph;
    for (const car of this.cars) {
      if (!occupiesSignalJunction(junction, { x: car.x, z: car.z, h: car.h, length: car.len, width: car.spec.width })) continue;
      const stop = approaches.find(s => s.edge === car.edge && s.forward === car.forward);
      if (stop && graph) {
        const stopS = stop.forward ? stop.s : graph.d.edges.len[car.edge] - stop.s;
        if (car.s + car.len / 2 <= stopS + 0.05) continue;
      }
      return false;
    }
    return !this.trams().some(tram => this.transitOccupiesTerminal(junction, tram));
  }

  private transitOccupiesTerminal(junction: SignalJunctionTarget, tram: ReturnType<TramSource>[number]): boolean {
    if (tram.kind !== 'tram' && tram.kind !== 'bus' && tram.kind !== 'trolleybus') return false;
    // Promítání na celou trasu je drahé; drtivou většinu vzdálených vozidel vyřadí obrys.
    if (!occupiesSignalJunction(junction, {
      x: tram.x, z: tram.z, h: tram.h, length: tram.length, width: tram.kind === 'tram' ? 2.45 : 2.6,
    })) return false;
    if (tram.track && tram.front !== undefined) {
      const projected = tram.track.project(junction.x, junction.z);
      if (projected.d > junction.radius + 5) return false;
      const entry = projected.s - junction.radius - 1.5;
      if (tram.front <= entry + 0.05 || tram.front - tram.length >= projected.s + junction.radius) return false;
    }
    return true;
  }

  /** Is the centre clear for a safe signal change? Vehicle rears and full transit consists must clear the edge. */
  junctionClear(control: Pick<PoliceTrafficControl, 'radius' | 'x' | 'z' | 'nodes'>): boolean {
    const radius = control.radius + 0.5;
    for (const car of this.cars) {
      if (car.res.some(r => r.on && policeControlsNode(control, r.node))) return false;
      if (Math.hypot(car.x - control.x, car.z - control.z) - car.len / 2 <= radius) return false;
    }
    for (const tram of this.trams()) {
      if (tram.kind !== 'tram' && tram.kind !== 'bus' && tram.kind !== 'trolleybus') continue;
      if (Math.hypot(tram.x - control.x, tram.z - control.z) - tram.length / 2 <= radius) return false;
    }
    return true;
  }

  /** Fill a reusable array with cars whose current edge ends at the requested node. */
  fillApproaching(node: number, maxDistance: number, out: AiCar[]): number {
    const g = this.graph;
    if (!g) return 0;
    let n = 0;
    for (const car of this.cars) {
      if (this.endNode(g, car.edge, car.forward) !== node) continue;
      const remaining = g.d.edges.len[car.edge] - car.s;
      if (remaining < -2 || remaining > maxDistance) continue;
      out[n++] = car;
    }
    out.length = n;
    return n;
  }

  update(dt: number): void {
    this.updateView(dt, this.ctx.viewCenter ?? this.ctx.player.pos, false);
  }

  /** Pohyb okolních aut pro panorama; bez výjezdů IZS, kolizí s hráčem a zvukových hlášení. */
  updateTitle(dt: number, focus: Pick<THREE.Vector3, 'x' | 'z'>): void {
    this.updateView(dt, focus, true);
  }

  private updateView(dt: number, focus: Pick<THREE.Vector3, 'x' | 'z'>, titlePanorama: boolean): void {
    this.t += dt;
    const jumps = this.ctx.time.jumps ?? 0;
    this.jumpClear = this.clockJumps !== null && jumps !== this.clockJumps ? JUMP_CLEAR : this.jumpClear - dt;
    this.clockJumps = jumps;
    this.stepTerminalSignal();
    const g = this.graph;
    if (!g || !this.enabled) { this.sirenOff(); this.render(focus, titlePanorama); return; }
    const p = focus;
    this.parkedObstacles.length = 0;
    for (const v of this.vehicles.vehicles) if (v.wasDriven && !v.occupied && !v.spec.water) this.parkedObstacles.push(v);
    this.spawnDespawn(g, p);
    if (!titlePanorama) this.emergencySchedule(g);
    this.buildLaneIndex(g);
    if (this.t >= this.cycleAt) {
      this.cycleAt = this.t + 1;
      this.releaseCycle(g);
    }
    this.collectSirens(g);
    if (this.crossings) this.crossings.carFrame++;
    this.wasteTrucks.length = 0;
    for (const v of this.vehicles.vehicles) if (v.carSpec?.body === 'wasteTruck' && Math.abs(v.speed) < 0.3) this.wasteTrucks.push(v);
    this.findRoadChecks(g);
    const trams = this.trams();
    for (const c of this.cars) this.step(g, c, dt, trams);
    if (titlePanorama) this.sirenOff();
    else { this.collidePlayer(); this.spreadCrash(); this.updateSiren(dt); }
    this.render(focus, titlePanorama);
  }

  // ---------- spawn ----------
  private aiEdge(g: RoadGraph, e: number, leaving = false): boolean {
    return e !== this.closedEdge && (leaving || !this.eventClosedEdges.has(e)) && !this.incidents.closed.has(e) && !this.previewOrphans.has(e) && (g.d.ways.flags[g.d.edges.way[e]] & WAY.AI) !== 0 && (g.d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0;
  }

  /** Jedna běžná dávka aut bez pohybu, dokud ještě není vidět nová ulice. */
  prepareArrival(p: Pick<THREE.Vector3, 'x' | 'z'>): boolean {
    if (!this.enabled || !this.graph) return true;
    return this.spawnDespawn(this.graph, p, true);
  }

  private spawnDespawn(g: RoadGraph, p: Pick<THREE.Vector3, 'x' | 'z'>, arriving = false): boolean {
    // odstranit vzdálená auta a auta na nenačtených dlaždicích
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (c.job) continue; // o voze mise rozhoduje mise
      if (this.jumpClear > 0 && this.eventClosedEdges.has(c.edge)) { this.removeCar(i); this.stats.despawned++; continue; }
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      // Posluchač dlaždice není podmínkou jízdy: doplnit prázdnou frontu podle aktuálního grafu
      // ještě před vyhodnocením uvíznutí. Skutečné slepé konce nemají co opakovaně hledat.
      if (d <= DESPAWN && !c.route.length && !this.deadEnds.has(this.laneKey(c.edge, c.forward))) this.extendRoute(g, c);
      if (c.crash?.phase === 'wreck') { // odtáhnou ho, až bude hráč z dohledu
        if ((d > 60 && !this.seen(c)) || !this.tileLoaded(c.x, c.z)) { this.removeCar(i); this.stats.despawned++; }
        continue;
      }
      // auto uvízlé na konci slepé jednosměrky (není kam odbočit ani se otočit) zmizí, až na něj kamera neuvidí
      const inspecting = c.park === PARK.stopped && c.parkT === Infinity;
      const stuck = !inspecting && (c.trapped || (!c.route.length && !c.waitingForTile)) && c.wait > 10 && !this.seen(c);
      if ((d > DESPAWN && !this.seen(c)) || stuck || (this.retired.has(c) && !this.seen(c)) || !this.tileLoaded(c.x, c.z)) { this.removeCar(i); this.stats.despawned++; }
    }
    const target = Math.min(this.maxCars, trafficTarget(this.ctx.time.hour + this.ctx.time.minute / 60, this.weather(), this.maxCars, this.density));
    if (this.reconcileDensity) {
      // Při snížení hustoty nebo kvality postupně odstranit nejvzdálenější běžná auta; IZS dokončí výjezd.
      for (let n = 0; n < 4 && this.cars.length > target; n++) {
        let farthest = -1, farthestD = -1;
        for (let i = 0; i < this.cars.length; i++) {
          const c = this.cars[i];
          // mise, IZS, nehoda a kontrola hlídky zůstávají; blízká auta se nestahují ani za zády
          if (c.izs || c.job || c.crash || c.park === PARK.stopped && c.parkT === Infinity) continue;
          const dx = c.x - p.x, dz = c.z - p.z, d = dx * dx + dz * dz;
          if (d > REMOVE_FAR * REMOVE_FAR && d > farthestD && !this.seen(c, CAR_DRAW_DIST)) { farthestD = d; farthest = i; }
        }
        if (farthest < 0) break;
        this.removeCar(farthest);
        this.stats.despawned++;
      }
      if (this.cars.length <= target) this.reconcileDensity = false;
    }
    if (this.cars.length >= target) { this.raised = false; return true; }
    if (this.raised && !arriving && this.t < this.nextRaise) return false;
    const now = performance.now();
    if (now - this.candAt > 3000 || Math.hypot(p.x - this.candPos.x, p.z - this.candPos.z) > 80) {
      this.candAt = now; this.candPos = { x: p.x, z: p.z };
      this.candidates = g.edgesNear(p.x, p.z, SPAWN_MAX, (e) => this.aiEdge(g, e));
      // součtové váhy podle třídy a délky: víc aut na hlavních třídách než v bočních ulicích; úseky do 180 m od hráče
      // zvýhodněné, jinak by plošně větší vnější prstenec (180–360 m) dostal většinu aut a kolem hráče by bylo prázdno
      let acc = 0;
      this.candCum = this.candidates.map((e) => {
        const len = g.d.edges.len[e];
        g.pointAt(e, len / 2, this.pt);
        return (acc += spawnWeight(g.className(e), len) * (Math.hypot(this.pt.x - p.x, this.pt.z - p.z) < SPAWN_NEAR ? 1 : SPAWN_FAR_W));
      });
    }
    if (!this.candidates.length) return true;
    const cum = this.candCum, total = cum[cum.length - 1];
    const goal = this.raised && !arriving ? Math.min(target, this.cars.length + 1) : target;
    for (let tries = 0; tries < 6 && this.cars.length < goal; tries++) {
      const u = this.rnd() * total;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] <= u) lo = mid + 1; else hi = mid; }
      const e = this.candidates[lo];
      if (e === this.closedEdge || this.eventClosedEdges.has(e) || this.incidents.closed.has(e)) continue;
      const len = g.d.edges.len[e];
      if (len < 12) continue;
      const fl = g.d.edges.flags[e];
      const forward = fl & EDGE.CAR_F && fl & EDGE.CAR_B ? this.rnd() < 0.5 : (fl & EDGE.CAR_F) !== 0;
      if (!this.live[this.laneKey(e, forward)]) continue;
      const s = 4 + this.rnd() * (len - 8);
      // ne v křižovatce (auto by v ní stálo bez rezervace dráhy)
      if (this.inBox(g, e, forward, s, 5.2)) continue;
      g.pointAt(e, forward ? s : len - s, this.pt);
      const d = Math.hypot(this.pt.x - p.x, this.pt.z - p.z);
      if (d < (arriving ? 35 : SPAWN_MIN) || d > SPAWN_MAX || !this.tileLoaded(this.pt.x, this.pt.z)) continue;
      // ne v záběru kamery (auto by se objevilo z ničeho)
      if (!arriving && this.placeSeen(g, e, forward, s)) continue;
      // ani těsně před samostatně jedoucí vozidlo (soupeř v závodě by nestihl zabrzdit)
      if (this.parkedObstacles.some((v) => Math.abs(v.speed) > MOVING && Math.hypot(v.pos.x - this.pt.x, v.pos.z - this.pt.z) < SPAWN_CLEAR)) continue;
      const lanes = lanesPerDirection(g.d.ways.lanes[g.d.edges.way[e]], this.oneway(g, e));
      const lane = Math.floor(this.rnd() * lanes);
      // místo volné
      if (this.cars.some((c) => g.d.tunnels?.get(e)?.tube===g.d.tunnels?.get(c.edge)?.tube && Math.hypot(c.x - this.pt.x, c.z - this.pt.z) < 12)) continue;
      const spec = this.rnd() < VAN_SHARE ? CAR_SPECS.van : this.rnd() < 0.06 ? CAR_SPECS.taxi : BODY_SPECS[passengerBody(this.rnd())];
      const speed = g.d.ways.speed[g.d.edges.way[e]] / 3.6;
      const car = this.makeCar(g, spec, e, forward, s, speed * 0.7, lane, this.paintOf(spec, s), driverFactor(this.rnd(), this.rnd()));
      car.y = tunnelFloor(g.d, car.edge, car.forward, car.s, car.lat) ?? this.spawnGround(g, car.edge, car.x, car.z);
      this.stats.spawned++;
      if (this.raised) this.nextRaise = this.t + RAISE_EVERY;
    }
    return this.cars.length >= target;
  }

  /** vidí kamera auto? Vozy v záběru nemizí. */
  private seen(c: AiCar, reach?: number): boolean { return seenByCamera(this.ctx.camera, c.x, c.y, c.z, this.ctx.collision, reach); }

  // Při založení auta ještě nemáme výšku z minulého kroku. Spodní
  // patro pod mostem proto vybíráme podle cesty v dopravním grafu.
  private spawnGround(g: RoadGraph, edge: number, x: number, z: number) {
    if (inPrubezna(x,z) && Math.abs(across(x,z)) < 14) return this.ctx.collision.groundAt(x,z,50).y;
    const id = g.d.ways.id[g.d.edges.way[edge]];
    const hint = lowerWays.has(id) ? 0 : underpassHint(id);
    return this.ctx.collision.groundAt(x, z, hint).y;
  }

  /** vidí kamera místo `s` na hraně (v `this.pt`), kde by auto vzniklo? */
  private placeSeen(g: RoadGraph, e: number, forward: boolean, s: number): boolean {
    const { x, z } = this.pt, cam = this.ctx.camera.position;
    if (Math.hypot(x - cam.x, z - cam.z) > VIEW_GUARD) return false;
    return seenByCamera(this.ctx.camera, x, tunnelFloor(g.d, e, forward, s) ?? this.spawnGround(g, e, x, z), z, this.ctx.collision);
  }

  /** odebere auto (zánik vozidla IZS vypne sirénu v updateSiren) */
  private removeCar(i: number): void {
    const c = this.store.removeAt(i, this.stepPool, this.resPool);
    if (c === this.izsCar) this.izsCar = null;
    this.retired.delete(c);
    if (c.job) this.endJob(c.job);
  }

  /** vůz délky carLen se středem v s (ve směru jízdy) zasahuje do křižovatky na začátku nebo konci hrany */
  private inBox(g: RoadGraph, e: number, forward: boolean, s: number, carLen: number): boolean {
    const a = forward ? g.d.edges.a[e] : g.d.edges.b[e], b = forward ? g.d.edges.b[e] : g.d.edges.a[e];
    const len = g.d.edges.len[e];
    return (this.carDegree[a] >= 3 && s - carLen / 2 < this.boxHalf(a) + BOX.extra)
      || (this.carDegree[b] >= 3 && len - s - carLen / 2 < this.boxHalf(b) + BOX.extra);
  }

  /** poloviční šířka křižovatky (okraj, za kterým auto vjíždí do její plochy) */
  private boxHalf(node: number): number { return Math.max(BOX.minHalf, this.nodeWidth[node] / 2); }

  private tileLoaded(x: number, z: number): boolean {
    return this.ctx.world.tiles.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`);
  }

  private oneway(g: RoadGraph, e: number): boolean {
    const f = g.d.edges.flags[e];
    return (f & (EDGE.CAR_F | EDGE.CAR_B)) !== (EDGE.CAR_F | EDGE.CAR_B);
  }

  /** střed pruhu od osy; `rem` = zbývá do konce hrany ve směru jízdy (na mostech se pruh posouvá, roadwayShifts.ts) */
  private laneLat(g: RoadGraph, e: number, forward: boolean, lane: number, rem: number): number {
    const w = g.d.edges.way[e];
    return laneOffset(g.d.ways.w[w], g.d.ways.lanes[w], this.oneway(g, e), lane) + roadwayShift(g.d, e, forward, lane, rem);
  }

  /** posun od pravého pruhu k obrubě při zastavení u okraje */
  private kerbShift(g: RoadGraph, e: number, forward: boolean, rem: number, carWidth: number): number {
    const width = g.d.ways.w[g.d.edges.way[e]] + 2 * roadwayShift(g.d, e, forward, 0, rem);
    return curbOffset(width, this.laneLat(g, e, forward, 0, rem), carWidth);
  }

  private approachLat(g: RoadGraph, e: number, forward: boolean, lane: number, rem: number): number {
    const lat = this.laneLat(g, e, forward, lane, rem);
    const m = this.previewMerge.get(e);
    // připojení náhledových tunelů navazuje ve stejném směru a → b
    return m ? mergeLateral(lat, this.laneLat(g, m.exit, forward, m.firstLane + lane, g.d.edges.len[m.exit]), rem) : lat;
  }

  private addedLanes(e: number, next: number): number {
    const m = this.previewMerge.get(e);
    return m?.exit === next ? m.firstLane : 0;
  }

  /** směr jízdy na konci / začátku hrany */
  private endHeading(g: RoadGraph, e: number, forward: boolean, atEnd: boolean): number {
    const len = g.d.edges.len[e];
    // vzorek kousek od uzlu
    const sTravel = atEnd ? Math.max(0, len - 3) : Math.min(len, 3);
    g.pointAt(e, forward ? sTravel : len - sTravel, this.pt);
    return forward ? this.pt.h : this.pt.h + Math.PI;
  }

  /** lak nového auta; Ultra má laky v poměru skutečných silnic (los se bere vždy, ať je provoz ve všech úrovních stejný) */
  private paintOf(spec: CarSpec, s: number): string {
    if (!spec.paintMask) return '#ffffff';
    const r = this.rnd();
    return ultraMode.active ? realisticPaint(r * 9973, s) : COLORS[Math.floor(r * COLORS.length)];
  }

  /** nové auto na hraně (poloha z grafu, trasa do ROUTE_AHEAD m) */
  private makeCar(g: RoadGraph, spec: CarSpec, edge: number, forward: boolean, s: number, v: number, lane: number, color: string, drive = 0.95): AiCar {
    const len = g.d.edges.len[edge];
    g.pointAt(edge, forward ? s : len - s, this.pt);
    const lat = this.approachLat(g, edge, forward, lane, len - s);
    const h = forward ? this.pt.h : this.pt.h + Math.PI;
    const parkAt = spec.kind === 'car' ? Infinity : this.t + parkInterval(this.rnd()) * 0.5;
    const car = this.store.create({ spec, edge, forward, s, v, lane, color, drive, x: this.pt.x, z: this.pt.z, h, lat, parkAt });
    this.extendRoute(g, car);
    return car;
  }

  /** pruhy hrany ve směru jízdy */
  private lanesOf(g: RoadGraph, e: number): number {
    return lanesPerDirection(g.d.ways.lanes[g.d.edges.way[e]], this.oneway(g, e));
  }

  /** uzel, do kterého auto po hraně jede */
  private endNode(g: RoadGraph, e: number, forward: boolean): number { return forward ? g.d.edges.b[e] : g.d.edges.a[e]; }

  /**
   * Volba příští hrany za koncem hrany e0 (náhodně, rovně častěji, otočka jen ve slepé ulici). `want` = jen
   * odbočky, které vyhoví (auto nestihlo zařadit). Vrací krok z poolu, nebo null.
   */
  private pickStep(g: RoadGraph, e0: number, f0: boolean, want?: (turn: number, edge: number, forward: boolean) => boolean, izs = false, sample?: number): RouteStep | null {
    const node = this.endNode(g, e0, f0);
    const inH = this.endHeading(g, e0, f0, true);
    // z průjezdné sítě neodbočit tam, odkud není cesta zpět
    const within = this.live[this.laneKey(e0, f0)];
    const cands: { edge: number; forward: boolean; turn: number; weight: number }[] = [];
    // vůz zastižený uzavírkou závodu odbočí, jakmile může; dokud nemá kam, dojede po zavřené ulici k nejbližší odbočce
    for (let leaving = 0; leaving <= (this.eventClosedEdges.has(e0) ? 1 : 0) && !cands.length; leaving++) for (let k = g.adjStart[node]; k < g.adjStart[node + 1]; k++) {
      const e = g.adjEdge[k];
      const fwd = g.d.edges.a[e] === node;
      if (e === e0 && g.d.edges.a[e] !== g.d.edges.b[e]) continue;
      if (!this.aiEdge(g, e, leaving === 1) || !g.allowed(e, fwd, 'car') || (within && !this.live[this.laneKey(e, fwd)])) continue;
      const outH = this.endHeading(g, e, fwd, false);
      const turn = angleDelta(inH, outH);
      if (want && !want(turn, e, fwd)) continue;
      // IZS jede po silnicích tertiary a širších, užší jen když jiná cesta není
      const cls = g.className(e);
      cands.push({ edge: e, forward: fwd, turn, weight: (1 + rankOfClass(cls) * 0.3) * (izs ? (emergencyRoad(cls) ? 1 : 0.02) * (Math.abs(turn) < 0.5 ? 3 : 1) : 1) });
    }
    if (cands.length > 1 && this.eventClosedEdges.has(cands[0].edge)) {
      const exits = cands.map((c) => closureExit(g, c.edge, c.forward, (e, leaving) => this.aiEdge(g, e, leaving))), nearest = Math.min(...exits);
      if (nearest < Infinity) cands.splice(0, cands.length, cands[exits.indexOf(nearest)]);
    }
    const roll = sample ?? this.rnd();
    let i = chooseNext(cands, roll);
    if (cands.length > 1 && !want && !izs && this.forcedReturn(g, cands[i].edge, cands[i].forward)) {
      const through = cands.filter(c => Math.abs(c.turn) <= 150 * Math.PI / 180 && !this.forcedReturn(g, c.edge, c.forward));
      if (through.length) i = cands.indexOf(through[chooseNext(through, roll)]);
    }
    let edge: number, forward: boolean, turn: number;
    if (i < 0) {
      // slepá ulice: otočka
      if (want || !g.allowed(e0, !f0, 'car')) return null;
      edge = e0; forward = !f0; turn = Math.PI;
    } else ({ edge, forward, turn } = cands[i]);
    return this.makeStep(g, node, edge, forward, turn);
  }

  /** Krátká spojka končí křižovatkou, kam ze všech ostatních ramen auta jen přijíždějí.
   * Otočka zpět by stála proti proudu, který potřebuje vyklidit původní křižovatku. */
  private forcedReturn(g: RoadGraph, edge: number, forward: boolean): boolean {
    const d = g.d.edges;
    let dist = d.len[edge];
    for (let i = 0; i < ROUTE_MAX && dist < 2 * BOX.maxLink; i++) {
      if (!g.allowed(edge, !forward, 'car')) return false;
      const n = this.endNode(g, edge, forward);
      let next = -1;
      for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
        const e = g.adjEdge[k];
        if (e === edge || !this.aiEdge(g, e) || !g.allowed(e, d.a[e] === n, 'car')) continue;
        if (this.carDegree[n] >= 3 || next >= 0) return false;
        next = e;
      }
      if (next < 0) return this.carDegree[n] >= 3;
      edge = next; forward = d.a[edge] === n;
      dist += d.len[edge];
    }
    return false;
  }

  /** krok trasy z uzlu `node` na hranu */
  private makeStep(g: RoadGraph, node: number, edge: number, forward: boolean, turn: number): RouteStep {
    const st = this.stepPool.pop() ?? { edge: 0, forward: true, turn: 0, len: 0, lanes: 1, junction: false };
    st.edge = edge; st.forward = forward; st.turn = turn;
    st.len = g.d.edges.len[edge];
    st.lanes = this.lanesOf(g, edge);
    st.junction = this.carDegree[node] >= 3;
    return st;
  }

  /** doplní trasu do ROUTE_AHEAD m před autem (aspoň jeden krok); nepokračuje do nenačtených dlaždic */
  private extendRoute(g: RoadGraph, c: AiCar): void {
    const R = c.route;
    c.waitingForTile = false;
    let dist = g.d.edges.len[c.edge] - c.s;
    for (const st of R) dist += st.len;
    while ((dist < ROUTE_AHEAD || !R.length) && R.length < ROUTE_MAX) {
      const last = R.length ? R[R.length - 1] : null;
      const e0 = last ? last.edge : c.edge, f0 = last ? last.forward : c.forward;
      const node = this.endNode(g, e0, f0);
      // Podzemní osa i výstupní hrana jsou v grafu; vršek kopce kvůli AI nenačítat.
      if (!c.job && !g.d.tunnels?.has(e0) && !this.tileLoaded(g.d.nodes.x[node], g.d.nodes.z[node])) {
        c.waitingForTile = !R.length;
        break;
      }
      const st = c.job ? this.jobStep(g, c.job, e0, f0) : this.pickStep(g, e0, f0, undefined, c.siren !== null);
      if (!st && c.job) break;
      if (!st) { this.deadEnds.add(this.laneKey(e0, f0)); break; }
      R.push(st);
      dist += st.len;
    }
  }

  /** zkrátí trasy před odpojenou dlaždicí (kroky od prvního uzlu na ní) */
  private trimRoutes(key: string): void {
    const g = this.graph;
    if (!g) return;
    for (const c of this.cars) {
      const R = c.route;
      for (let i = 0; i < R.length; i++) {
        const st = R[i];
        const node = st.forward ? g.d.edges.a[st.edge] : g.d.edges.b[st.edge];
        if (tileOf(g.d.nodes.x[node], g.d.nodes.z[node]) !== key) continue;
        while (R.length > i) this.stepPool.push(R.pop()!);
        c.waitingForTile = !R.length;
        break;
      }
    }
  }

  /** auto nestihlo zařadit před odbočkou: zvolí v té křižovatce jinou odbočku, kterou ze svého pruhu smí */
  private repick(g: RoadGraph, c: AiCar, idx: number, lanesHere: number): void {
    const R = c.route;
    const prev = idx > 0 ? R[idx - 1] : null;
    const e0 = prev ? prev.edge : c.edge, f0 = prev ? prev.forward : c.forward;
    c.repickNode = this.endNode(g, e0, f0);
    const top = Math.max(0, (prev ? prev.lanes : lanesHere) - 1);
    const lane = Math.min(c.lane, top);
    const st = this.pickStep(g, e0, f0, (turn) => { const side = turnSide(turn); return side === 0 || (side < 0 && lane === 0) || (side > 0 && lane === top); });
    if (!st) return;
    while (R.length > idx) this.stepPool.push(R.pop()!);
    R.push(st);
    this.extendRoute(g, c);
    this.holdLaneUntilClear(c);
    this.stats.repicks++;
  }

  /** Po změně trasy nesmí auto změnit pruh, dokud záď neopustí rezervované uzly (stejná podmínka vyklizení). */
  private holdLaneUntilClear(c: AiCar): void {
    for (const r of c.res) if (r.on && !reservationCleared(c.odo, r.nodeOdo, c.len, r.half)) {
      c.laneHoldOdo = Math.max(c.laneHoldOdo, r.nodeOdo + c.len / 2 + r.half + BOX.extra);
    }
  }

  // ---------- jízda ----------
  private laneKey(e: number, forward: boolean): number { return e * 2 + (forward ? 1 : 0); }

  private buildLaneIndex(g: RoadGraph): void {
    this.byLane.clear();
    this.inJunction.clear();
    // auta jen přibývají na konec a ubývají: stejný počet a poslední id = stejná sada
    const newest = this.cars.length ? this.cars[this.cars.length - 1].id : 0, same = this.byId.size === this.cars.length && this.lastId === newest;
    if (!same) { this.byId.clear(); this.lastId = newest; }
    if (this.boxes.size > 512) this.boxes.clear(); else for (const a of this.boxes.values()) a.length = 0;
    for (const c of this.cars) {
      if (!same) this.byId.set(c.id, c);
      // dráhy přes křižovatky: uvolnit, když záď vozu opustila křižovatku, rezervované zařadit do indexu
      for (let i = c.res.length - 1; i >= 0; i--) {
        const r = c.res[i];
        if (reservationCleared(c.odo, r.nodeOdo, c.len, r.half)) { this.resPool.push(r); c.res.splice(i, 1); continue; }
        if (r.on || r.claim) this.boxAdd(r);
      }
      const k = this.laneKey(c.edge, c.forward);
      this.byLane.add(k, c);
      // auta před křižovatkou (přednost, protijedoucí při odbočení vlevo)
      const len = g.d.edges.len[c.edge];
      const node = c.forward ? g.d.edges.b[c.edge] : g.d.edges.a[c.edge];
      if (len - c.s < APPROACH && this.carDegree[node] >= 3) {
        this.inJunction.add(node, c);
      }
      // auta, která právě z uzlu vyjela (blokují křižovatku)
      const startNode = c.forward ? g.d.edges.a[c.edge] : g.d.edges.b[c.edge];
      if (c.s < this.nodeWidth[startNode] / 2 + 2 && this.carDegree[startNode] >= 3) {
        this.inJunction.add(startNode, c);
      }
    }
    this.byLane.sort();
  }

  private step(g: RoadGraph, c: AiCar, dt: number, trams: ReturnType<TramSource>): void {
    const len = g.d.edges.len[c.edge];
    const way = g.d.edges.way[c.edge];
    let v0 = g.d.ways.speed[way] / 3.6 * c.drive;
    // A fleeing driver presses on only modestly; every signal, queue, crossing and lane rule below still applies.
    if (c.pursuit) v0 = fleeingSpeed(v0);
    if (c.siren) v0 = Math.min(v0, IZS.maxSpeed);
    let passTruck: PassObstacle | null = null;
    if (c.wastePassId) {
      const target = this.passObstacle(c.wastePassId);
      if (target) {
        const dx = target.x - c.x, dz = target.z - c.z;
        if (dx * Math.sin(c.h) + dz * Math.cos(c.h) >= -(target.length / 2 + c.len / 2 + 3)) passTruck = target;
      }
      if (!passTruck) c.wastePassId = null;
      else v0 = Math.min(v0, WASTE_PASS_SPEED);
    }
    if (!c.siren) for (const alert of this.deviceAlerts) {
      if (alert.until > this.t && (c.x - alert.x) ** 2 + (c.z - alert.z) ** 2 < 28 ** 2) {
        v0 *= 0.58;
        this.deviceReactions.slowed++;
        break;
      }
    }
    // uhýbání IZS: auto před IZS (stejný směr) nebo proti ní zpomalí
    const exitFront = c.siren || this.exit.edge < 0 ? Infinity : this.exitDist(g, c) - EXIT.reach - c.len / 2;
    const role = (c.id !== this.exit.first && exitRole(exitFront, c.v)) || this.roleOf(c);
    if (role && !c.yieldRole) this.stats.izsYields++;
    c.yieldRole = role;
    if (role) v0 *= IZS.slow;
    c.v0 = v0;
    if (c.pursuit && c.pursuitBackupAt > 0 && this.t >= c.pursuitBackupAt) {
      if (this.pursuitPullOver(g, c)) c.pursuitBackupAt = 0;
      else c.pursuitBackupAt = this.t + 4;
    }
    let gap = Infinity, dv = 0, hold = 0, by = 0;
    // nejbližší stojící nebo velmi pomalá zadržená překážka (vjezd do křižovatky: do not block the box) a její důvod
    let stopGap = Infinity, stopWhy = 0, stopCar: AiCar | null = null;
    // překážka před autem; why = proč auto stojí (HOLD), auto ve frontě přebírá důvod od vozu před sebou; car = vůz
    const lead = (d: number, v: number, why = 0, car: AiCar | null = null) => {
      if (d < gap) { gap = d; dv = c.v - v; hold = why; by = car?.id ?? 0; }
      if (v < 0.5 || (v < 3 && why !== HOLD.none)) { const e = d + v * 1.5; if (e < stopGap) { stopGap = e; stopWhy = why; stopCar = car; } }
    };
    if (role === 3) lead(Math.max(0, exitFront), 0, HOLD.yield);
    const R = c.route;
    const nx = R.length ? R[0] : null;
    const rem = len - c.s;
    const lanesHere = this.lanesOf(g, c.edge);
    const node = this.endNode(g, c.edge, c.forward);
    // řazení: povolené pruhy podle odbočky a zúžení v zóně řazení
    const lt = laneTarget(R, lanesHere, rem, LANE_ZONE, this.lt);
    let incident: Incident | null = null, incidentGap = Infinity;
    c.trapped = false;
    if (this.incidents.list.length) {
      incident = this.incidentAhead(g, c, rem, lanesHere, lt);
      if (incident) incidentGap = this.incidentDist;
    }
    if (c.job && this.driveJob(g, c, c.job, rem, lead) && !incident) { lt.lo = lt.hi = 0; lt.dist = Math.min(lt.dist, c.job.left); lt.turnIdx = -1; lt.turnDist = Infinity; }
    c.laneLo = lt.lo; c.laneHi = lt.hi;
    let want = 0;
    const parking = c.park !== PARK.none && c.park !== PARK.merging;
    // IZS se neřadí (odbočuje z uličky, ostatní stojí nebo uhýbají), auto uhýbající IZS také ne
    if (c.laneT >= 1 && (c.lane < lt.lo || c.lane > lt.hi) && !parking && role !== 1 && !c.siren) {
      want = this.planLane(g, c, lt, lanesHere, rem, lead, dt);
      // před zúžením bez mezery v cílovém pruhu: přibrzdit, aby se auto zařadilo za souseda
      if (c.laneT >= 1 && !(lt.turnIdx >= 0 && lt.turnDist <= lt.dist) && lt.dist < 70) v0 *= 0.7;
    } else {
      c.zip.wait = 0; c.zip.released = false;
    }
    // taxi a dodávka: zastavení u pravého okraje (příjezd, stání, zařazení zpět)
    if (c.park !== PARK.none || (this.t >= c.parkAt && !role && !c.job && !c.izs)) this.parkStep(g, c, dt, want || (c.lane < lt.lo || c.lane > lt.hi ? 1 : 0), lanesHere, lead);
    // vozidlo před námi ve sdíleném pruhu (během přejíždění v obou): vlastní hrana, pak hrany trasy do LEAD_LOOK m
    let found = false, lc: AiCar | null = null, lcGap = Infinity;
    const own = this.byLane.get(this.laneKey(c.edge, c.forward));
    for (const o of own) {
      if (o === c || o.s <= c.s) continue;
      if (c.siren) {
        if (!this.izsBlocked(c, o)) continue;
      } else if (!this.sharesLane(c, o, lanesHere)) {
        if (this.parked(o)) continue;
        if (Math.abs(o.lat - c.lat) >= LANE_SEP) {
          // Na krátké spojce při zániku více pruhů není prostor na postupný zip. Rozjetý vůz těsně před
          // hranicí už sleduj jako vedoucí, jinak ho IDM uvidí až po přejezdu uzlu.
          const merging = nx && len <= BOX.maxLink && nx.lanes + 1 < lanesHere && len - o.s < o.len && o.v > 0.3 &&
            o.route[0]?.edge === nx.edge && o.route[0].forward === nx.forward &&
            Math.min(c.lane, o.lane) >= nx.lanes - 1;
          if (!merging) continue;
        }
      }
      lcGap = o.s - c.s - (o.len + c.len) / 2; lc = o;
      lead(lcGap, o.v, o.hold, o); found = true; break;
    }
    if (!found) {
      let d = rem, e = c.edge, extra = 0;
      for (const st of R) {
        if (d > LEAD_LOOK) break;
        extra += this.addedLanes(e, st.edge); e = st.edge;
        const list = this.byLane.get(this.laneKey(st.edge, st.forward));
        for (const o of list) {
          if (o === c || (c.siren ? !this.izsBlocked(c, o) : !this.sharesLane(c, o, st.lanes, extra))) continue;
          lcGap = d + o.s - (o.len + c.len) / 2; lc = o;
          lead(lcGap, o.v, o.hold, o); found = true; break;
        }
        if (found) break;
        d += st.len;
      }
    }
    if (nx?.junction && rem < BODY_LOOK) this.bodyAhead(c, node, rem, lead);
    const zone = this.forkZone(g, c.edge, c.forward);
    if (zone && ((zone & 1 && c.s < FORK.reach) || (zone & 2 && rem < FORK.reach))) this.besideFork(c, lead);
    if (nx && rem < 30) {
      // zatáčka v křižovatce; otočka ve slepé ulici už v bodě otočky (čelo před koncem silnice)
      const ts = turnSpeed(nx.turn);
      const toTurn = isUturn(nx, c.edge, c.forward) ? Math.max(0, uturnPoint(len, c.len) - c.s) : rem;
      if (ts < v0) v0 = Math.min(v0, ts + toTurn * 0.25);
    }
    if (!nx) lead(rem - 1, 0, HOLD.deadEnd);
    // Police directions override signals and the normal priority rules at this junction.
    let signalled = this.inner.has(this.laneKey(c.edge, c.forward)), stopD = Infinity;
    const manual = this.manualControl && policeControlsNode(this.manualControl, node) ? this.manualControl : null;
    if (manual) {
      signalled = true;
      const d = rem - stopOffset(this.carDegree[node], this.nodeWidth[node], ((g.d.nodes.flags[node] ?? 0) & NODE.CROSSING) !== 0) - c.len / 2;
      stopD = d;
      if (d >= -1.5 && !policeVehicleMayProceed(manual, this.endHeading(g, c.edge, c.forward, true), d, c.v, IDM.brake))
        lead(d, 0, HOLD.red);
    } else for (const st of this.stopsByEdge.get(c.edge) ?? NO_STOPS) {
      if (st.forward !== c.forward) continue;
      const terminal = this.terminalOverrideFor(st.ctrl);
      const sPos = c.forward ? st.s : len - st.s;
      const d = sPos - c.s - c.len / 2;
      if (d < -1.5) continue;
      const junction = this.signalOverride?.junction;
      if (terminal?.phase === 'active' && junction && trams.some(tram =>
        tramHasPriority(tram, junction.x, junction.z, c.h) && this.transitOccupiesTerminal(junction, tram))) {
        // Po vypršení vyklízení může být návěst zelená, ale příčná souprava má stále přednost.
        lead(d, 0, HOLD.transit);
      }
      if (terminal?.phase === 'active' && terminal.action === 'flash') continue;
      signalled = true;
      stopD = Math.min(stopD, d);
      const col = this.colorOf(st);
      if (col === 'red' || (col === 'amber' && d > (c.v * c.v) / (2 * 3.5) + 1)) {
        if (c.siren && terminal?.phase !== 'entry-clear' && terminal?.phase !== 'exit-clear') {
          // IZS na červenou: zpomalí na 15 km/h a projede, jen když je dráha volná: MHD zde, auta hlídá obsazenost
          // křižovatky jako u všech aut (boxStep) (rezerva 6 m: IDM se k nižšímu přání blíží s prodlevou)
          v0 = Math.min(v0, emergencyRedSpeed(d - 6, v0));
          if (!this.izsTransitClear(g, node, c.siren, trams)) { lead(d, 0, HOLD.red); if (d < 3 && c.v < 0.3) this.stats.izsWaits++; }
          else if (d < 2 && c.siren.runStop !== st) { c.siren.runStop = st; this.stats.izsRedRuns++; }
          continue;
        }
        lead(d, 0, HOLD.red); if (d < 30) this.stats.redStops++;
      }
    }
    // odbočení vlevo: přednost protijedoucím (i na zelenou), čeká na vjezdu do křižovatky
    if (nx && nx.junction && turnSide(nx.turn) > 0 && rem < 35) this.yieldLeft(g, c, node, rem, lead);
    // IZS v neřízené křižovatce: přednost nedává, zpomalí na 25 km/h a vjede, jen když je dráha volná (MHD zde,
    // auta obsazenost křižovatky)
    if (c.siren && !signalled && nx && this.carDegree[node] >= 3 && rem < 40) {
      const dIn = rem - this.nodeWidth[node] / 2 - c.len / 2 - 0.5;
      v0 = Math.min(v0, emergencyRedSpeed(dIn - 4, v0, IZS.junctionSpeed));
      if (dIn > -0.5 && !this.izsTransitClear(g, node, c.siren, trams)) lead(dIn, 0, HOLD.yield);
    }
    // křižovatka, kterou projíždí IZS: auta z ostatních vjezdů počkají před ní (když stihnou zastavit)
    if (!c.siren && this.sirens.length && nx && rem < 45 && this.sirenCrosses(node, c) && !this.clearsBox(c, node)) {
      const dIn = rem - this.nodeWidth[node] / 2 - c.len / 2 - 0.5;
      if (dIn > -0.5 && dIn > (c.v * c.v) / (2 * 4) - 1) lead(Math.max(0, dIn), 0, HOLD.yield);
    }
    // neřízená křižovatka: přednost
    if (!c.siren && !signalled && nx && this.carDegree[node] >= 3 && rem < 22) {
      const myRank = rankOfClass(g.className(c.edge));
      const myH = this.endHeading(g, c.edge, c.forward, true);
      let yieldTo = false;
      for (const o of this.inJunction.get(node)) {
        if (o === c) continue;
        const oNode = o.forward ? g.d.edges.b[o.edge] : g.d.edges.a[o.edge];
        if (oNode !== node) continue; // vyjíždí z uzlu: křižovatku drží jeho rezervace dráhy (boxStep)
        if (o.edge === c.edge && o.forward === c.forward) continue;
        const oRem = g.d.edges.len[o.edge] - o.s;
        if (oRem >= 22) continue;
        const oRank = rankOfClass(g.className(o.edge));
        if (mustYield(myRank, oRank, myH, o.h) && (o.v > 1 || oRem < 6)) yieldTo = true;
      }
      // čelo zastaví ~2,7 m před okrajem křižovatky (dřív ~1,5 m: příčně projíždějící auto se ho dotklo); auto, které
      // už je v křižovatce nebo před ní nezastaví, dojede (má rezervovanou dráhu, ostatní na něj počkají)
      const dY = rem - this.nodeWidth[node] / 2 - c.len / 2 - 0.5;
      if (yieldTo && c.wait < 8 && boxCanStop(dY + 0.5, c.v)) { lead(dY, 0, HOLD.yield); this.stats.yields++; }
    }
    // přechody pro chodce: obsazený přechod v pruhu auta zastaví vždy (bez stropu čekání), i na začátku příští hrany
    const xi = this.crossings;
    let nX = 0, crossD = Infinity, crossBusy = false;
    if (xi) {
      nX = scanCrossings(xi.byEdge.get(c.edge), len, c.forward, c.s, c.len,
        nx ? { refs: xi.byEdge.get(nx.edge), len: nx.len, forward: nx.forward } : null, CROSS_ZONE, this.xAhead);
      for (let i = 0; i < nX; i++) {
        const xa = this.xAhead[i];
        if (xa.dist < -0.3) continue; // čelo už je na přechodu: dojet
        const x = xa.c;
        crossD = Math.min(crossD, xa.dist);
        if (x.pedStamp !== xi.pedFrame) continue;
        if (x.peds.length && xa.dist < OVERTAKE_BUSY_LOOK) crossBusy = true;
        const e = xa.next ? nx!.edge : c.edge;
        const lanes = xa.next ? nx!.lanes : lanesHere;
        const comfortable = xa.dist > (c.v * c.v) / (2 * 2.5) + 1;
        // posun pruhu na mostě v místě přechodu, ne u auta
        const xf = xa.next ? nx!.forward : c.forward;
        // scanCrossings měří od čela auta po začátek zóny přechodu
        const xs = c.s + c.len / 2 + xa.dist + CROSS_ZONE - (xa.next ? g.d.edges.len[c.edge] : 0);
        const xRem = Math.max(0, g.d.edges.len[e] - xs);
        // během přejíždění auto zabírá oba pruhy
        // IZS podle skutečné příčné polohy (jede mezi pruhy)
        let blocks = crossingBlocks(x, xa.h, c.siren ? c.lat : this.laneLat(g, e, xf, Math.min(c.lane, lanes - 1), xRem), 1.6, comfortable);
        if (!blocks && c.laneT < 1) blocks = crossingBlocks(x, xa.h, this.laneLat(g, e, xf, Math.min(c.fromLane, lanes - 1), xRem), 1.6, comfortable);
        if (!blocks) continue;
        lead(xa.dist - 1, 0, HOLD.crossing);
        this.stats.crossingStops++;
        if (x.carStamp !== xi.carFrame) { x.carStamp = xi.carFrame; x.danger = false; x.carWait = 0; }
        x.carWait = Math.max(x.carWait, c.wait);
      }
    }
    // hráč (pěšky i ve vozidle) a tramvaje před autem
    const pl = this.ctx.player;
    const fx = Math.sin(c.h), fz = Math.cos(c.h);
    let playerAhead = false;
    const pointGap = (x: number, z: number, radius: number) => {
      const dx = x - c.x, dz = z - c.z;
      const along = dx * fx + dz * fz;
      return along >= 0 && along <= 45 && Math.abs(dx * fz - dz * fx) <= 1.2 + radius
        ? along - c.len / 2 - radius : Infinity;
    };
    // Jen ve výšce auta: loď pod mostem ani letadlo nad silnicí nepřekáží.
    const veh = pl.mode === 'vehicle' ? this.vehicles.current : null;
    if ((pl.mode === 'foot' || pl.mode === 'vehicle') && Math.abs(pl.pos.y - c.y) < PLAYER_DY) {
      const standing = !!veh && Math.abs(veh.speed) < 0.3 && (veh.carSpec?.body === 'wasteTruck' || (incident?.owner === CHECK.owner && insideIncident(incident, veh.pos.x, veh.pos.z)));
      let d = standing ? Infinity : pointGap(pl.pos.x, pl.pos.z, pl.mode === 'vehicle' ? (veh?.spec.radius ?? 1) + 0.6 : 0.6);
      // příď i záď dlouhého vozu: kruh kolem středu je nevidí
      if (veh?.carSpec && !standing) d = Math.min(d, parkedGap(c, pl.pos, veh.heading, veh.carSpec.length, veh.carSpec.width, fx, fz));
      if (d !== Infinity) {
        lead(d, veh ? Math.max(0, veh.speed * Math.cos(angleDelta(c.h, veh.heading))) : 0, HOLD.player);
        playerAhead = true;
      }
    }
    // God-mode figures are not rigid-body obstacles: traffic yields in its lane and resumes when the figure passes.
    if (this.softObstacles.length) {
      for (const obstacle of this.softObstacles) {
        if (Math.abs(obstacle.y - c.y) >= PLAYER_DY) continue;
        const radius = obstacle.trafficRadius ?? obstacle.radius;
        const d = pointGap(obstacle.x, obstacle.z, radius);
        if (d !== Infinity) {
          if (d < 30) this.avoidSoftObstacle(g, c, obstacle, radius, lanesHere, lt, rem, role);
          lead(d, 0, HOLD.player);
        }
      }
    }
    let wasteTruck: PassObstacle | null = null, wasteTruckGap = Infinity;
    if (incident && c.wastePassId !== incidentKey(incident)) {
      lead(incidentGap, 0, HOLD.parked);
      if (incident.edge === c.edge) {
        if (incident.blocks === 'lane') { wasteTruckGap = incidentGap; wasteTruck = this.passObstacle(incidentKey(incident)); }
        if (this.turnBack(g, c, incident, incidentGap, lanesHere)) return;
      }
    }
    for (const v of this.wasteTrucks) {
      const gap = parkedGap(c, v.pos, v.heading, v.carSpec!.length, v.carSpec!.width, fx, fz);
      if (gap === Infinity) continue;
      lead(gap, 0, HOLD.parked);
      if (gap < wasteTruckGap) { wasteTruckGap = gap; wasteTruck = truckObstacle(v); }
    }
    for (const v of this.parkedObstacles) {
      if (v === wasteTruck?.vehicle || (incident && insideIncident(incident, v.pos.x, v.pos.z))) continue;
      const gap = parkedGap(c, v.pos, v.heading, v.carSpec?.length ?? v.spec.wheelbase + 0.6,
        v.carSpec?.width ?? 2 * v.spec.radius, fx, fz);
      if (gap === Infinity) continue;
      // vozidlo, které jede samo (soupeř v závodě), je vůz vpředu, ne odstavená překážka
      if (Math.abs(v.speed) > MOVING) lead(gap, Math.max(0, v.speed * Math.cos(angleDelta(c.h, v.heading))));
      else lead(gap, 0, HOLD.parked);
    }
    for (const t of trams) {
      if (g.d.tunnels?.has(c.edge)) break; // Letenskou troubou samostatná trať nejede
      if (Math.abs(t.x - c.x) > 80 || Math.abs(t.z - c.z) > 80) continue;
      if (t.driver && !signalled && nx?.junction && rem < 40 &&
        tramHasPriority(t, g.d.nodes.x[node], g.d.nodes.z[node], c.h)) {
        const d = rem - this.nodeWidth[node] / 2 - c.len / 2;
        if (d >= 0 && boxCanStop(d, c.v)) lead(d, 0, HOLD.transit);
      }
      const v = Math.max(0, t.speed * Math.cos(angleDelta(c.h, t.h)));
      // body podél vozu (poloha je střed vozu)
      const tx = Math.sin(t.h), tz = Math.cos(t.h);
      for (let k = -t.length / 2; k <= t.length / 2; k += 5) {
        const d = pointGap(t.x + tx * k, t.z + tz * k, 1.4);
        if (d !== Infinity) lead(d, v, HOLD.transit);
      }
    }
    // obsazenost křižovatky: vjet jen na volnou dráhu a jen když za křižovatkou je místo
    this.boxStep(g, c, rem, stopGap, stopWhy, stopCar, lcGap, lc, lead);
    // řetěz čekání (pojistka proti zacyklení): i stání ve frontě za vozem vpředu
    c.boxBy = by;
    // troubení na hráče, který stojí v cestě
    if (playerAhead && c.v < 1.5) c.blockedByPlayer += dt; else c.blockedByPlayer = Math.max(0, c.blockedByPlayer - dt);
    if (c.blockedByPlayer > 1.2 && this.t - c.honkAt > 5) { c.honkAt = this.t; this.honk(c); }
    // přechody: auto, které před přechodem nezastaví, chodce nepustí (bezpečná mezera)
    for (let i = 0; i < nX; i++) {
      const xa = this.xAhead[i];
      if (!carThreat(xa.dist, c.v, c.len, gap, CROSS_ZONE)) continue;
      const x = xa.c;
      if (x.carStamp !== xi!.carFrame) { x.carStamp = xi!.carFrame; x.danger = false; x.carWait = 0; }
      x.danger = true;
    }
    c.hold = hold;
    // Předjíždění (MOBIL) i opatrné objetí svozového vozu: vyhodnocení je omezené a nealokuje každý snímek.
    const regularOvertake = !!lc && lcGap < MOBIL.look && lanesHere >= 2;
    const wastePass = !!wasteTruck && wasteTruckGap < WASTE_PASS_LOOK && wasteTruckGap <= gap + 0.01 && hold === HOLD.parked &&
      (!lc || lcGap >= wasteTruckGap - 0.01);
    if ((regularOvertake || wastePass) && c.park === PARK.none && !want && c.laneT >= 1 && c.stunned <= 0 && !role && !c.siren &&
      (!wastePass || (c.v <= WASTE_PASS_SPEED + 0.5 && c.wastePassOffset > -0.15 && c.wastePassId === null)) &&
      this.t >= c.mobilAt && this.t - c.laneAt >= LANE_CHANGE_TIME + LANE_COOLDOWN) {
      c.mobilAt = this.t + MOBIL.period[0] + this.rnd() * (MOBIL.period[1] - MOBIL.period[0]);
      // stopčára i na začátku příští hrany (semaforový přechod bez křižovatky)
      if (nx && rem < OVERTAKE_NO_ZONE) for (const st of this.stopsByEdge.get(nx.edge) ?? NO_STOPS) {
        if (st.forward === nx.forward) stopD = Math.min(stopD, rem + (nx.forward ? st.s : nx.len - st.s) - c.len / 2);
      }
      const sc = this.scene;
      sc.stopDist = stopD; sc.crossingDist = crossD; sc.crossingBusy = crossBusy; sc.leaderHold = regularOvertake ? lc!.hold : HOLD.parked;
      sc.inJunction = this.insideJunction(g, c, rem); sc.junctionDist = this.junctionAhead(c, rem);
      if (overtakeAllowed(sc)) {
        if (regularOvertake) this.tryOvertake(g, c, lt, lanesHere, lc!, lcGap);
        else if (wastePass && this.startWasteTruckPass(g, c, wasteTruck!, wasteTruckGap, rem, stopD, crossD, trams)) {
          c.wastePassId = wasteTruck!.id;
          passTruck = wasteTruck;
        }
      }
    }
    // IDM
    let a = 0;
    if (c.stunned > 0) { c.stunned -= dt; a = -4; c.v = damp(c.v, 0, 4, dt); }
    else {
      a = clampAccel(idmAccel(c.v, v0, gap, dv));
      if (this.onSkid && a < SKID.from && c.v > SKID.minSpeed) this.onSkid(c.id, c.x, c.z, (SKID.from - a) / SKID.range);
      c.v = Math.max(0, c.v + a * dt);
      if (gap < 0.3 || (c.crash && this.crashBlocked(c))) c.v = 0;
      // dojezd k stojící překážce: IDM se k nule blíží pomalu, dobrzdit
      else if (gap < IDM.minGap + 1.5 && c.v - dv < 0.2 && c.v < 3) c.v = gap < IDM.minGap + 0.4 ? 0 : Math.min(c.v, (gap - IDM.minGap) * 1.5);
    }
    c.wait = c.v < 0.3 ? c.wait + dt : 0;
    // stání u okraje není čekání (strop čekání, uvíznutí)
    const atCurb = this.parked(c);
    if (atCurb) c.wait = 0;
    // brzdová světla (i ve stoje, ne při stání u okraje) a blinkr: přejíždění, chuť přejet, odbočka do 45 m,
    // zastavení u okraje (vpravo) a rozjezd od něj (vlevo); po odbočení dobliká
    c.brake = atCurb ? 0 : a < -0.7 || c.v < 0.3 ? 0.35 : Math.max(0, c.brake - dt);
    // zastavení u okraje má přednost
    let blink = c.park === PARK.none ? 0 : c.park >= PARK.waiting ? 1 : c.park === PARK.stopped || this.parkDist(g, c) < PARK_BLINK ? -1 : 0;
    if (!blink) {
      if (c.laneT < 1 && c.fromLane !== c.lane) blink = c.lane > c.fromLane ? 1 : -1;
      else if (c.wastePassId) blink = 1;
      else if (want) blink = want;
      else if (lt.turnIdx >= 0 && lt.turnDist < 45) blink = turnSide(R[lt.turnIdx].turn);
    }
    if (blink) { c.blink = blink; c.blinkHold = 1.2; } else if ((c.blinkHold -= dt) <= 0) c.blink = 0;
    // Krok před případným zastavením na konci hrany; pouze pro animaci kol.
    const wheelTravel = c.v * dt;
    // pohyb po hraně a přechod na další krok trasy
    c.s += c.v * dt;
    c.odo += c.v * dt;
    let L = len;
    for (;;) {
      const uturn = R.length > 0 && isUturn(R[0], c.edge, c.forward);
      if (c.s < (uturn ? uturnPoint(L, c.len) : L)) break;
      if (!R.length) { c.s = L; c.v = 0; break; }
      if (uturn) {
        // otočka ve slepé ulici na místě: stejný bod v opačném směru hrany, příčně se drží poloha (u osy, viz
        // posun níže) a dorovná se do pruhu; jedna otočka za snímek (izolovaná hrana se slepými konci)
        const lat = c.lat;
        const st = R.shift()!;
        c.s = L - c.s; c.forward = st.forward;
        c.lane = Math.min(c.lane, st.lanes - 1);
        c.fromLane = Math.min(c.fromLane, st.lanes - 1);
        this.stepPool.push(st);
        this.extendRoute(g, c);
        c.latOffset = 0; c.latYield = 0;
        c.latAlign = -lat - this.laneBase(g, c);
        break;
      }
      const st = R.shift()!;
      const extra = this.addedLanes(c.edge, st.edge);
      const base = this.previewMerge.has(c.edge)
        ? this.laneBase(g, c) + c.latAlign : c.lat - c.latOffset - c.latYield;
      c.s -= L;
      c.edge = st.edge; c.forward = st.forward;
      c.lane = Math.min(c.lane + extra, st.lanes - 1);
      c.fromLane = Math.min(c.fromLane + extra, st.lanes - 1);
      this.stepPool.push(st);
      this.extendRoute(g, c);
      L = g.d.edges.len[c.edge];
      // osa pruhu nové hrany může být jinde (šířka, počet pruhů, ohyb): skok dorovná latAlign
      c.latAlign = base - this.laneBase(g, c);
    }
    // příčný regulátor: střed pruhu (rampa přejetí) + dorovnání + posun (k okraji při zastavení, rychlostí 0,8 m/s)
    if (c.laneT < 1) c.laneT = Math.min(1, c.laneT + dt / LANE_CHANGE_TIME);
    const aligned = damp(c.latAlign, 0, 2.5, dt);
    // Jen během souběžného rozjezdu omez posun doleva na 3 m/s.
    const inwardLimit = c.latAlign - 3 * dt;
    c.latAlign = aligned < inwardLimit && c.s < c.len && this.turningBeside(c) ? inwardLimit : aligned;
    // před otočkou ve slepé ulici k ose silnice: vůz se otočí v šířce vozovky, ne přes chodník (#109)
    const toUturn = R.length && isUturn(R[0], c.edge, c.forward) && c.park === PARK.none ? uturnPoint(L, c.len) - c.s : Infinity;
    if (c.park !== PARK.none || c.job || c.latOffset !== 0 || toUturn < UTURN_SHIFT_ZONE) {
      const off = c.job?.target.stop === 'kerb' && c.job.left < PARK_SHIFT ? c.parkOff : atCurb || (c.park === PARK.approach && this.parkDist(g, c) < PARK_SHIFT) ? c.parkOff : toUturn < UTURN_SHIFT_ZONE ? -this.laneBase(g, c) : 0;
      const k = 0.8 * dt;
      c.latOffset = Math.abs(off - c.latOffset) <= k ? off : c.latOffset + Math.sign(off - c.latOffset) * k;
    }
    // uhýbání IZS (a poloha IZS v uličce): přičítá se k posunu k okraji, rychlostí IZS.shiftRate
    if ((c.siren || role || c.latYield !== 0) && !(c.job && atCurb)) {
      const yt = this.yieldTarget(g, c, role);
      const k = IZS.shiftRate * dt;
      c.latYield = Math.abs(yt - c.latYield) <= k ? yt : c.latYield + Math.sign(yt - c.latYield) * k;
    }
    const passLat = passTruck ? this.passShift(g, c, passTruck) : 0;
    c.wastePassOffset = damp(c.wastePassOffset, passLat, 3, dt);
    c.lat = this.laneBase(g, c) + c.latAlign + c.latOffset + c.latYield + c.wastePassOffset;
    // poloha a natočení
    g.pointAt(c.edge, c.forward ? c.s : L - c.s, this.pt);
    const h = c.forward ? this.pt.h : this.pt.h + Math.PI;
    const rx = -Math.cos(h), rz = Math.sin(h);
    const tx = this.pt.x + rx * c.lat, tz = this.pt.z + rz * c.lat;
    if (c.crash) { this.stepCrash(c, dt, h, tx, tz, L, wheelTravel); return; }
    const yawStep = angleDelta(c.h, h) * Math.min(1, dt * 8);
    c.roll = rollWheel(c.roll, wheelTravel, c.spec.wheelRadius);
    c.steer = steerWheel(yawStep, wheelTravel, c.spec.wheelbase);
    c.h += yawStep;
    c.x = tx; c.z = tz;
    // Profil v tubusu už je spojitý. Tlumení má smysl jen na nerovnostech povrchu,
    // v krátkém nájezdu by auto za průjezdnou niveletou výškově zaostávalo.
    c.y = tunnelFloor(g.d, c.edge, c.forward, c.s, c.lat) ?? damp(c.y, this.ctx.collision.groundAt(tx, tz, c.y + 1.5).y, 12, dt);
  }

  // ---------- po střetu (#1347, jen s vlastní fyzikou hráčova auta) ----------
  /** Předá auto fyzice s rychlostí, kterou právě jede. False = vlastní fyzika neběží, je plno, nebo auto jede v tunelu. */
  private crashCar(c: AiCar, hit: number): boolean {
    const g = this.graph!, prev = c.crash;
    if (prev && (prev.phase === 'loose' || prev.body.alive)) { prev.hit = Math.max(prev.hit, hit); return true; }
    if (this.cars.reduce((n, o) => n + (o.crash?.body.alive ? 1 : 0), 0) >= MAX_CRASHED || tunnelFloor(g.d, c.edge, c.forward, c.s) !== undefined) return false;
    const body = this.vehicles.crashBody(c.spec, { x: c.x, y: c.y, z: c.z, heading: c.h, speed: c.v });
    if (!body) return false;
    c.crash = { body, phase: 'loose', laneH: prev?.laneH ?? c.h, off: { along: 0, side: 0, turn: 0 }, done: 0, length: 0, hit: Math.max(hit, prev?.hit ?? 0), pitch: 0, roll: 0 };
    c.v = 0; c.stunned = Infinity;
    return true;
  }

  /** Poloha auta po střetu; `h`, `tx`, `tz` je místo, kde by podle trasy bylo. */
  private stepCrash(c: AiCar, dt: number, h: number, tx: number, tz: number, len: number, travel: number): void {
    const k = c.crash!, { body } = k, fx = Math.sin(h), fz = Math.cos(h);
    if (k.phase === 'loose' || body.alive) {
      const needed = !!c.job || c.pursuit;
      body.selfRighting = needed;
      body.update(dt);
      const p = body.pose, dx = p.x - tx, dz = p.z - tz;
      Object.assign(c, { x: p.x, y: p.y, z: p.z, h: p.heading }); k.pitch = body.pitch; k.roll = body.roll;
      c.roll = rollWheel(c.roll, body.spin * dt, 1);
      k.laneH = h;
      k.off = { along: dx * fx + dz * fz, side: -dx * fz + dz * fx, turn: angleDelta(h, p.heading) };
      // trasa jde s autem, ať za ním ostatní zastaví na správném místě
      const s = Math.max(0, Math.min(len - 0.1, c.s + k.off.along));
      if (s > c.s) c.odo += s - c.s;
      k.off.along -= s - c.s; c.s = s;
      if (k.phase !== 'loose' || (body.still < 0.5 && !body.lost)) return;
      // vůz mise a pronásledované auto se postaví na kola a jedou dál, jinak by na ně mise čekala marně
      if (needed && !body.upright && !body.lost) return;
      const back = needed || canReturn(k.off, body.upright, k.hit);
      k.phase = back ? 'wait' : 'wreck'; c.stunned = back ? CRASH_WAIT : Infinity; k.length = returnLength(k.off);
      if (body.upright || body.lost) body.dispose(); // převrácené auto zůstane tělesem, jinak by se po dalším nárazu postavilo
      if (!back) c.damage.hazards = true;
      return;
    }
    if (k.phase === 'wreck') return;
    if (k.phase === 'wait' && c.stunned <= 0) k.phase = 'return';
    if (k.phase === 'wait') return;
    k.done += travel;
    k.laneH += angleDelta(k.laneH, h) * Math.min(1, dt * 8);
    const o = returnOffset(k.off, k.done, k.length), heading = k.laneH + o.turn, x = tx + fx * o.along - fz * o.side, z = tz + fz * o.along + fx * o.side;
    c.roll = rollWheel(c.roll, travel, c.spec.wheelRadius);
    c.steer = steerWheel(angleDelta(c.h, heading), travel, c.spec.wheelbase);
    c.h = heading; c.x = x; c.z = z;
    c.y = damp(c.y, this.ctx.collision.groundAt(x, z, c.y + 1.5).y, 12, dt);
    k.pitch = damp(k.pitch, 0, 3, dt); k.roll = damp(k.roll, 0, 3, dt);
    if (k.done >= k.length) c.crash = null;
  }

  /** Vracející se auto nenajede do hráčova vozu, který mu stojí v cestě. */
  private crashBlocked(c: AiCar): boolean {
    const v = this.vehicles.current;
    if (c.crash?.phase !== 'return' || !v) return false;
    const dx = v.pos.x - c.x, dz = v.pos.z - c.z, along = dx * Math.sin(c.h) + dz * Math.cos(c.h), side = Math.abs(dx * Math.cos(c.h) - dz * Math.sin(c.h));
    return along > 0 && along < c.len / 2 + (v.carSpec?.length ?? 2) / 2 + 1.5 + c.v && side < c.spec.width / 2 + (v.carSpec ? v.carSpec.length / 2 * Math.abs(Math.sin(angleDelta(c.h, v.heading))) + v.carSpec.width / 2 : 0.5) + 0.3;
  }

  /** Rozhýbané auto narazí do dalších aut v provozu. */
  private spreadCrash(): void {
    for (const c of this.cars) {
      if (c.crash?.phase !== 'loose') continue;
      const v = c.crash.body.velocity;
      if (Math.hypot(v.x, v.z) < CRASH_FROM) continue;
      for (const o of this.cars) {
        if (o === c || o.crash?.body.alive || Math.abs(o.y - c.y) > 2 || (o.x - c.x) ** 2 + (o.z - c.z) ** 2 > 225) continue;
        const gap = capsuleGap({ x: c.x, z: c.z, h: c.h, half: c.spec.capsuleHalf }, { x: o.x, z: o.z, h: o.h, half: o.spec.capsuleHalf });
        if (gap.d >= c.spec.capsuleRadius + o.spec.capsuleRadius) continue;
        const closing = (v.x - Math.sin(o.h) * o.v) * gap.nx + (v.z - Math.cos(o.h) * o.v) * gap.nz;
        if (closing < CRASH_FROM || !this.crashCar(o, closing) || closing < 4) continue;
        this.vehicles.damageTrafficCar(o, closing, -gap.nx, -gap.nz); this.vehicles.damageTrafficCar(c, closing, gap.nx, gap.nz);
        this.stats.crashes++; this.ctx.audio.crash();
      }
    }
  }

  /** Při zúžení za uzlem nesmí pravý pruh skočit do auta, které vedle něj ještě odbočuje. */
  private turningBeside(c: AiCar): boolean {
    for (const r of c.res) {
      if (!r.on || r.exit !== this.laneKey(c.edge, c.forward)) continue;
      const list = this.boxes.get(r.node);
      if (!list) continue;
      for (const other of list) {
        if (other.on && other.car !== c && other.app === r.app && other.lane > r.lane &&
          other.exit !== r.exit && Math.abs(other.car.odo - other.nodeOdo) < other.car.len) return true;
      }
    }
    return false;
  }

  /** střed pruhu auta na jeho hraně; během přejetí plynule mezi výchozím a cílovým pruhem */
  private laneBase(g: RoadGraph, c: AiCar): number {
    const rem = g.d.edges.len[c.edge] - c.s;
    const to = this.approachLat(g, c.edge, c.forward, c.lane, rem);
    if (c.laneT >= 1 || c.fromLane === c.lane) return to;
    const from = this.approachLat(g, c.edge, c.forward, c.fromLane, rem);
    return from + (to - from) * laneEase(c.laneT);
  }

  /**
   * Auto mimo povolené pruhy: přejede o pruh, když uplynul odstup od minulého přejetí a v cílovém pruhu je místo.
   * Jinak před odbočkou, kterou už nestihne, zvolí jinou; před zúžením počká na mezeru. Vrací stranu, kam chce
   * (blinkr: 1 vlevo, −1 vpravo).
   */
  private planLane(g: RoadGraph, c: AiCar, lt: LaneTarget, lanes: number, rem: number, lead: (d: number, v: number, why?: number) => void, dt: number): number {
    const target = c.lane < lt.lo ? c.lane + 1 : c.lane - 1;
    const side = target > c.lane ? 1 : -1;
    const end = this.endNode(g, c.edge, c.forward);
    // ne uvnitř křižovatky (na vjezdu a výjezdu)
    const inside = this.insideJunction(g, c, rem);
    // Na krátké spojce mezi dvěma rezervovanými uzly není žádný úsek „mimo“.
    // Před zúžením tam dokončí zip jen do volné mezery, běžnou rampou změny pruhu.
    const connector = inside && c.wait > 3 && (lt.turnIdx < 0 || lt.turnDist > lt.dist) && lt.dist <= rem + 1 && c.res.some(r => r.on && r.locked);
    // Po přesměrování nesmí změna pruhu opustit dřív rezervovanou dráhu, dokud záď nevyklidí její uzel.
    if (c.odo > c.laneHoldOdo && (!inside || connector) && c.stunned <= 0 && this.t - c.laneAt >= LANE_CHANGE_TIME + LANE_COOLDOWN && this.t >= c.gapAt && this.laneGapOrWait(g, c, target)) {
      c.fromLane = c.lane; c.lane = target; c.laneT = 0; c.laneAt = this.t; c.laneChanges++;
      c.zip.wait = 0; c.zip.released = false;
      this.stats.laneChanges++;
      return side;
    }
    const turnBinds = lt.turnIdx >= 0 && lt.turnDist <= lt.dist;
    if (turnBinds) {
      c.zip.wait = 0; c.zip.released = false;
      // odbočku už nestihne: jinou, kterou z pruhu smí (jednou za křižovatku)
      const st = lt.turnIdx > 0 ? c.route[lt.turnIdx - 1] : null;
      const tNode = st ? this.endNode(g, st.edge, st.forward) : end;
      if (lt.turnDist < Math.max(22, c.v * 2.5) && c.repickNode !== tNode) this.repick(g, c, lt.turnIdx, lanes);
    } else {
      // zúžení na výjezdu křižovatky (uzel na konci hrany): zip před jejím okrajem, ne v ní
      const zip = lt.dist - c.len / 2 - 1.5 - (this.carDegree[end] >= 3 && Math.abs(lt.dist - rem) < 1 ? this.boxHalf(end) : 0);
      // zúžení: počkat na mezeru (zip); po 10 s držení se uvolní a uvolnění drží do zařazení nebo opuštění zúžení
      if (mergeZipStep(c.zip, true, zip < 10.5, dt)) {
        lead(zip, 0, HOLD.merge);
        this.stats.merges++;
      }
    }
    return side;
  }

  /** místo v cílovém pruhu; když není, další pokus až za 0,2 s */
  private laneGapOrWait(g: RoadGraph, c: AiCar, target: number): boolean {
    if (this.laneGap(g, c, target)) return true;
    c.gapAt = this.t + 0.2;
    return false;
  }

  /**
   * Místo v cílovém pruhu: vozidla s podobným směrem do 50 m (i na sousedních hranách) a hráčovo vozidlo.
   * Auto, které do pruhu přejíždí, ho už zabírá (dvě auta nepřejedou do stejné mezery). merge = vyjíždění od
   * okraje: stojící vozidla za autem nevadí (čekají na ně).
   */
  private laneGap(g: RoadGraph, c: AiCar, target: number, merge = false): boolean {
    const n = this.fillNear(g, c, 50);
    return laneChangeClear(c, this.approachLat(g, c.edge, c.forward, target, g.d.edges.len[c.edge] - c.s) - c.lat, this.near, n, merge);
  }

  /** Nearest safe lane change around a soft obstacle; single-lane roads yield and wait instead. */
  private avoidSoftObstacle(g: RoadGraph, c: AiCar, obstacle: SoftObstacle, radius: number, lanes: number,
                            lt: LaneTarget, rem: number, role: number): void {
    if (lanes < 2 || c.laneT < 1 || c.siren || role || c.park !== PARK.none || c.stunned > 0 || c.odo <= c.laneHoldOdo
      || this.t - c.laneAt < LANE_CHANGE_TIME + LANE_COOLDOWN) return;
    const currentOffset = this.approachLat(g, c.edge, c.forward, c.lane, rem);
    const rx = -Math.cos(c.h), rz = Math.sin(c.h);
    const hazardOffset = c.lat + (obstacle.x - c.x) * rx + (obstacle.z - c.z) * rz;
    const left = c.lane - 1, right = c.lane + 1;
    const leftValid = left >= lt.lo && left <= lt.hi && left < lanes;
    const rightValid = right >= lt.lo && right <= lt.hi && right < lanes;
    const leftOffset = leftValid ? this.approachLat(g, c.edge, c.forward, left, rem) : currentOffset;
    const rightOffset = rightValid ? this.approachLat(g, c.edge, c.forward, right, rem) : currentOffset;
    const clearance = radius + c.spec.width / 2 + 0.2;
    const target = chooseAvoidanceLane(c.lane, currentOffset, leftOffset, leftValid && this.laneGap(g, c, left),
      rightOffset, rightValid && this.laneGap(g, c, right), hazardOffset, clearance);
    if (target < 0) return;
    c.fromLane = c.lane; c.lane = target; c.laneT = 0; c.laneAt = this.t; c.laneChanges++;
    this.stats.laneChanges++;
  }

  /**
   * Vozidla s podobným směrem do `r` m kolem auta (i na sousedních hranách) a hráčovo vozidlo do `near`: poloha
   * podél a napříč (příčný rozsah pruhů, které zabírají, během přejetí oba). Vrací počet.
   */
  private fillNear(g: RoadGraph, c: AiCar, r: number): number {
    const fx = Math.sin(c.h), fz = Math.cos(c.h), rx = -fz, rz = fx;
    const near = this.near;
    let n = 0;
    const put = (along: number, lo: number, hi: number, v: number, len: number, v0: number) => {
      const o = near[n] ?? (near[n] = { along: 0, lo: 0, hi: 0, v: 0, len: 0, v0: 0 });
      o.along = along; o.lo = lo; o.hi = hi; o.v = v; o.len = len; o.v0 = v0;
      n++;
    };
    const r2 = r * r;
    for (const o of this.cars) {
      if (o === c) continue;
      if ((g.d.tunnels?.has(c.edge) || g.d.tunnels?.has(o.edge)) && Math.abs(o.y - c.y) > PLAYER_DY) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      if (dx * dx + dz * dz > r2 || Math.abs(angleDelta(c.h, o.h)) > 0.8) continue;
      const along = dx * fx + dz * fz, side = dx * rx + dz * rz;
      const a = this.approachLat(g, o.edge, o.forward, o.lane, g.d.edges.len[o.edge] - o.s) - o.lat;
      const b = o.laneT < 1 ? this.approachLat(g, o.edge, o.forward, o.fromLane, g.d.edges.len[o.edge] - o.s) - o.lat : a;
      put(along, side + Math.min(0, a, b), side + Math.max(0, a, b), o.v, o.len, o.v0);
    }
    const pl = this.ctx.player, veh = this.vehicles.current;
    if (pl.mode === 'vehicle' && veh && Math.abs(pl.pos.y - c.y) < PLAYER_DY) {
      const dx = pl.pos.x - c.x, dz = pl.pos.z - c.z;
      if (dx * dx + dz * dz < r2) { const side = dx * rx + dz * rz, v = Math.abs(veh.speed); put(dx * fx + dz * fz, side, side, v, 2 * (veh.carSpec?.capsuleHalf ?? 1) + 2, v); }
    }
    for (const v of this.parkedObstacles) {
      if (Math.abs(v.speed) <= MOVING || Math.abs(v.pos.y - c.y) >= PLAYER_DY || Math.abs(angleDelta(c.h, v.heading)) > 0.8) continue;
      const dx = v.pos.x - c.x, dz = v.pos.z - c.z;
      if (dx * dx + dz * dz >= r2) continue;
      const side = dx * rx + dz * rz, speed = Math.max(0, v.speed);
      put(dx * fx + dz * fz, side, side, speed, v.carSpec?.length ?? v.spec.wheelbase + 0.6, speed);
    }
    return n;
  }

  /** auto je na vjezdu nebo výjezdu křižovatky */
  private insideJunction(g: RoadGraph, c: AiCar, rem: number): boolean {
    const start = c.forward ? g.d.edges.a[c.edge] : g.d.edges.b[c.edge];
    const end = this.endNode(g, c.edge, c.forward);
    return (this.carDegree[start] >= 3 && c.s < this.nodeWidth[start] / 2 + 1) || (this.carDegree[end] >= 3 && rem < this.nodeWidth[end] / 2 + 1);
  }

  /** vzdálenost ke křižovatce po trase (Infinity = dál než zóna zákazu předjíždění); konec trasy = slepá ulice */
  private junctionAhead(c: AiCar, rem: number): number {
    let d = rem;
    for (const st of c.route) {
      if (st.junction) return d;
      d += st.len;
      if (d > OVERTAKE_NO_ZONE) return Infinity;
    }
    return c.route.length ? Infinity : rem;
  }

  /**
   * Předjíždění (zjednodušený MOBIL): pro vedlejší pruhy v povoleném rozsahu řazení spočte výhodu přejetí podle
   * vozidel vpředu a vzadu v cílovém pruhu; přejede do nejvýhodnějšího, je-li výhoda nad prahem a mezera bezpečná.
   * Přejetí využívá rampu a odstup z A2a (nejvýš jedno za LANE_CHANGE_TIME + LANE_COOLDOWN).
   */
  private tryOvertake(g: RoadGraph, c: AiCar, lt: LaneTarget, lanes: number, lc: AiCar, lcGap: number): void {
    if (c.odo <= c.laneHoldOdo) return;
    const near = this.near, nb = this.nb;
    const n = this.fillNear(g, c, MOBIL.look);
    const cur = this.curL;
    cur.gap = lcGap; cur.v = lc.v;
    const lo = Math.max(0, lt.lo), hi = Math.min(lanes - 1, lt.hi);
    let best = -1, bestGain = MOBIL.threshold;
    for (let k = -1; k <= 1; k += 2) {
      const target = c.lane + k;
      if (target < lo || target > hi) continue;
      const tgt = this.approachLat(g, c.edge, c.forward, target, g.d.edges.len[c.edge] - c.s) - c.lat;
      if (!laneChangeClear(c, tgt, near, n)) continue;
      laneNeighbors(tgt, near, n, nb);
      let tLead: Leader | null = null, tFollow: Follower | null = null;
      if (nb.ahead >= 0) { const o = near[nb.ahead]; tLead = this.tLead; tLead.gap = o.along - (o.len + c.len) / 2; tLead.v = o.v; }
      if (nb.behind >= 0) { const o = near[nb.behind]; tFollow = this.tFollow; tFollow.gap = -o.along - (o.len + c.len) / 2; tFollow.v = o.v; tFollow.v0 = o.v0 ?? o.v; }
      const gain = mobilGain(c, cur, tLead, tFollow, k < 0);
      if (gain > bestGain) { bestGain = gain; best = target; }
    }
    if (best < 0) return;
    c.fromLane = c.lane; c.lane = best; c.laneT = 0; c.laneAt = this.t; c.laneChanges++;
    this.stats.laneChanges++;
    this.stats.overtakes++;
  }

  /** o kolik se auto při objíždění překážky posune ze svého pruhu: do protisměru, v jednosměrce k levému okraji */
  private passShift(g: RoadGraph, c: AiCar, o: PassObstacle): number {
    const base = this.laneBase(g, c);
    return o.beside && this.oneway(g, c.edge) ? -(g.d.ways.w[g.d.edges.way[c.edge]] - c.spec.width) / 2 + BESIDE - base : -2 * base;
  }

  /** nestojí v pruhu `lat` do `reach` metrů před autem zaparkované auto ani zeď? */
  private besideClear(c: AiCar, lat: number, reach: number): boolean {
    const world = this.ctx.collision, fx = Math.sin(c.h), fz = Math.cos(c.h), half = c.spec.width / 2;
    if (!world.rayDistance) return true;
    for (const side of [-half, 0, half]) {
      const d = lat - c.lat + side, x = c.x - fz * d, z = c.z + fx * d;
      if (world.rayDistance(x, z, x + fx * reach, z + fz * reach, c.y + 0.6) < reach - 0.1) return false;
    }
    return true;
  }

  /** Překážku objíždí výhradně v obousměrném úseku s volným protisměrem a návratem před křižovatkou. */
  private startWasteTruckPass(g: RoadGraph, c: AiCar, truck: PassObstacle, gap: number, rem: number, stopDistance: number,
    crossingDistance: number, trams: ReturnType<TramSource>): boolean {
    if (c.v > WASTE_PASS_SPEED + 0.5 || !c.route.length || c.waitingForTile || c.latOffset !== 0 || c.latYield !== 0 ||
        c.latAlign > 0.05 || c.latAlign < -0.05) return false;
    const way = g.d.edges.way[c.edge];
    const width = g.d.ways.w[way];
    const oneWay = this.oneway(g, c.edge);
    const clearDistance = wastePassDistance(gap, c.len, truck.length);
    const truckSide = c.lat - (truck.x - c.x) * Math.cos(c.h) + (truck.z - c.z) * Math.sin(c.h);
    const beside = !!truck.beside && oneWay && lanesPerDirection(g.d.ways.lanes[way], true) === 1;
    const passSide = this.laneBase(g, c) + this.passShift(g, c, truck);
    if (beside && !this.besideClear(c, passSide, gap + c.len / 2 + truck.length + 3)) return false;
    const junctionDistance = this.carDegree[this.endNode(g, c.edge, c.forward)] >= 3 ? rem : Infinity;
    if (junctionDistance < clearDistance + 8) return false;

    const oncoming = this.oncoming;
    oncoming.length = 0;
    const fx = Math.sin(c.h), fz = Math.cos(c.h);
    const addOncoming = (x: number, z: number, heading: number, speed: number, length: number, widthOfBody: number) => {
      if (Math.cos(angleDelta(c.h, heading)) > -0.5) return;
      const dx = x - c.x, dz = z - c.z;
      const along = dx * fx + dz * fz;
      const across = Math.abs(dx * fz - dz * fx);
      if (along <= 0 || across > width / 2 + widthOfBody / 2) return;
      const distance = along - (c.len + length) / 2;
      oncoming.push({ distance, speed: Math.max(0, speed) });
    };
    for (const other of this.cars) {
      if (other !== c) addOncoming(other.x, other.z, other.h, other.v, other.len, 1.9);
    }
    for (const other of this.vehicles.vehicles) {
      if (other === truck.vehicle || other.spec.water) continue;
      const reverse = other.speed < 0;
      addOncoming(other.pos.x, other.pos.z, other.heading + (reverse ? Math.PI : 0), Math.abs(other.speed),
        other.carSpec?.length ?? other.spec.wheelbase + 0.6, other.carSpec?.width ?? 2 * other.spec.radius);
    }
    for (const other of trams) {
      const bodyWidth = other.kind === 'tram' ? 2.45 : other.kind === 'train' ? 3 : 2.6;
      addOncoming(other.x, other.z, other.h, other.speed, other.length, bodyWidth);
    }
    return canPassWasteTruck({ gap, carLength: c.len, truckLength: truck.length, passSpeed: WASTE_PASS_SPEED,
      carWidth: c.spec.width, truckWidth: truck.width, carSide: passSide, truckSide,
      roadAhead: rem, roadWidth: width, lanesPerDirection: lanesPerDirection(g.d.ways.lanes[way], oneWay), oneWay: oneWay && !beside,
      tramTrack: (g.d.ways.flags[way] & WAY.TRAM) !== 0, bridge: (g.d.edges.flags[c.edge] & EDGE.BRIDGE) !== 0,
      stopDistance, crossingDistance, oncoming });
  }

  // ---------- vozidla misí (#189) ----------

  /**
   * Postaví vůz na silnici u `from` a pošle ho k `to`; jede jako ostatní provoz, se sirénou mu auta uhýbají. Vrací
   * null, když poblíž není silnice, místo na ní, cesta k cíli, nebo už jede MAX_DRIVEN vozidel. Vůz nezmizí s
   * dálkou od hráče, dokud ho mise nepustí (releaseCar) nebo neodebere (dismissCar).
   */
  dispatch(o: DispatchOptions): DrivenCar | null {
    const g = this.graph;
    if (!g || this.jobs.length >= MAX_DRIVEN) return null;
    const usable = (e: number) => this.aiEdge(g, e) && g.d.edges.len[e] >= 12;
    const at = g.nearest(o.from.x, o.from.z, 'car', DRIVE_SNAP, usable), to = this.driveTo(g, o.to);
    if (!at || !to) return null;
    const len = g.d.edges.len[at.edge], izs = EMERGENCY_KINDS.find((k) => k === o.body) ?? null;
    const spec = izs ? EMERGENCY_SPECS[izs] : BODY_SPECS[o.body];
    const margin = Math.min(len / 2, spec.length / 2 + 2);
    // vyjede směrem, kterým je k cíli blíž
    let plan: ReturnType<typeof planDrive> = null, forward = true, s = 0;
    for (const f of [true, false]) {
      if (!g.allowed(at.edge, f, 'car')) continue;
      const along = Math.max(margin, Math.min(len - margin, f ? at.s : len - at.s));
      const p = this.planTo(g, at.edge, f, along, to, o.to.heading);
      if (p && (!plan || p.rest[0] + len - along < plan.rest[0] + len - s)) { plan = p; forward = f; s = along; }
    }
    if (!plan) return null;
    g.pointAt(at.edge, forward ? s : len - s, this.pt);
    const { x, z } = this.pt, tube = g.d.tunnels?.get(at.edge)?.tube;
    if (this.cars.some((c) => g.d.tunnels?.get(c.edge)?.tube === tube && Math.hypot(c.x - x, c.z - z) < (c.len + spec.length) / 2 + 3)) return null;
    const lights = o.lights ?? 'off';
    const drive = Math.max(0.5, Math.min(1.3, o.speed ?? (lights === 'siren' ? IZS.drive : 0.95)));
    const car = this.makeCar(g, spec, at.edge, forward, s, 0, 0, izs || o.body === 'wasteTruck' ? '#ffffff' : this.paintOf(spec, s), drive);
    car.izs = izs;
    car.parkAt = Infinity;
    car.y = tunnelFloor(g.d, car.edge, car.forward, car.s, car.lat) ?? this.spawnGround(g, car.edge, car.x, car.z);
    const job: DriveJob = { owner: o.owner, car, state: 'driving', left: plan.rest[0] + len - s, lights, target: o.to, to,
      toForward: plan.toForward, plan: plan.steps, rest: plan.rest, retryAt: 0 };
    car.job = job;
    this.jobs.push(job);
    this.setLights(car, lights);
    this.restartRoute(g, car);
    return job;
  }

  /** Nový cíl pro vůz mise (i stojící u předchozího). False = cesta není, vůz pokračuje podle starého zadání. */
  redirect(d: DrivenCar, target: DriveTarget, lights?: DriveLights): boolean {
    const g = this.graph, job = d as DriveJob, c = job.car;
    const to = g && c.job === job ? this.driveTo(g, target) : null;
    if (!g || !to) return false;
    // z rezervovaných křižovatek vůz vyjede po trase, kterou má; nová začíná až za nimi
    let keep = 0;
    c.route.forEach((st, i) => { if (c.res.some((r) => r.on && r.exit === this.laneKey(st.edge, st.forward))) keep = i + 1; });
    const from = keep ? c.route[keep - 1] : c;
    const plan = this.planTo(g, from.edge, from.forward, keep ? 0 : c.s, to, target.heading);
    if (!plan) return false;
    const steps = keep ? [{ edge: c.edge, forward: c.forward }, ...c.route.slice(0, keep - 1).map((st) => ({ edge: st.edge, forward: st.forward }))] : [];
    for (let i = steps.length - 1; i >= 0; i--) {
      plan.rest.unshift(plan.rest[0] + g.d.edges.len[plan.steps[0].edge]);
      plan.steps.unshift(steps[i]);
    }
    Object.assign(job, { target, to, toForward: plan.toForward, plan: plan.steps, rest: plan.rest, state: 'driving', retryAt: 0 });
    if (c.park !== PARK.none) c.park = PARK.merging;
    this.setLights(c, lights ?? job.lights);
    job.lights = lights ?? job.lights;
    while (c.route.length > keep) this.stepPool.push(c.route.pop()!);
    this.extendRoute(g, c);
    return true;
  }

  /** Mise vůz pustí: dál jede bez světel jako běžný provoz a mimo dohled zmizí. Smí se volat opakovaně. */
  releaseCar(d: DrivenCar): void {
    const c = d.car;
    if (c.job !== d) return;
    this.endJob(d as DriveJob);
    this.setLights(c, 'off');
    if (c.park !== PARK.none) c.parkT = 0;
    if (this.graph && !c.route.length) this.extendRoute(this.graph, c);
  }

  /** Mise vůz odebere hned (převezme ho hráč, scéna skončila). Smí se volat opakovaně. */
  dismissCar(d: DrivenCar): void {
    const i = d.car.job === d ? this.cars.indexOf(d.car) : -1;
    if (i >= 0) this.removeCar(i);
  }

  private endJob(job: DriveJob): void {
    job.state = 'released';
    job.car.job = null;
    const i = this.jobs.indexOf(job);
    if (i >= 0) this.jobs.splice(i, 1);
  }

  private setLights(c: AiCar, lights: DriveLights): void {
    c.beacons = lights !== 'off';
    c.siren = lights === 'siren' ? c.siren ?? newSiren(c) : null;
  }

  private driveTo(g: RoadGraph, t: DriveTarget): EdgePos | null {
    return g.nearest(t.x, t.z, 'car', DRIVE_SNAP, (e) => (g.d.ways.flags[g.d.edges.way[e]] & WAY.AI) !== 0)
      ?? g.nearest(t.x, t.z, 'car', DRIVE_SNAP);
  }

  private planTo(g: RoadGraph, edge: number, forward: boolean, along: number, to: EdgePos, heading?: number) {
    return planDrive(g, edge, forward, along, to, heading,
      (e) => e === this.closedEdge || this.eventClosedEdges.has(e) || this.incidents.closed.has(e), (e) => this.aiEdge(g, e));
  }

  private restartRoute(g: RoadGraph, c: AiCar): void {
    while (c.route.length) this.stepPool.push(c.route.pop()!);
    this.extendRoute(g, c);
  }

  /** další krok trasy mise za hranou e0; když vůz z trasy sjel (nestihl se zařadit, uzavírka), najde novou */
  private jobStep(g: RoadGraph, job: DriveJob, e0: number, f0: boolean): RouteStep | null {
    const find = () => job.plan.findIndex((p) => p.edge === e0 && p.forward === f0);
    let i = find();
    if (i < 0) {
      if (this.t < job.retryAt) return null;
      job.retryAt = this.t + 5;
      const plan = this.planTo(g, e0, f0, 0, job.to, job.target.heading);
      if (!plan) { job.state = 'unreachable'; return null; }
      if (job.state === 'unreachable') job.state = 'driving';
      job.plan = plan.steps; job.rest = plan.rest; job.toForward = plan.toForward;
      i = 0;
    }
    const next = job.plan[i + 1];
    if (!next) return null;
    const turn = next.edge === e0 ? Math.PI : angleDelta(this.endHeading(g, e0, f0, true), this.endHeading(g, next.edge, next.forward, false));
    return this.makeStep(g, this.endNode(g, e0, f0), next.edge, next.forward, turn);
  }

  /** Jízda k cíli a příjezd. Vrací true, když se má vůz už řadit do pravého pruhu (zastavení u okraje). */
  private driveJob(g: RoadGraph, c: AiCar, job: DriveJob, rem: number, lead: (d: number, v: number, why?: number) => void): boolean {
    if (job.state === 'arrived') return false;
    const len = g.d.edges.len[c.edge], here = job.plan.findIndex((p) => p.edge === c.edge && p.forward === c.forward);
    if (here >= 0) job.left = rem + job.rest[here];
    const onTarget = c.edge === job.to.edge && c.forward === job.toForward;
    if (onTarget) job.left = (c.forward ? job.to.s : len - job.to.s) - c.s;
    // cíl minul (nestihl zastavit, objížděl překážku): nová trasa
    if (onTarget && job.left < -4) { job.plan.length = 0; this.restartRoute(g, c); return false; }
    if (!onTarget && !c.route.length) this.extendRoute(g, c);
    if (job.state === 'unreachable') return false;
    const kerb = job.target.stop === 'kerb';
    if (here >= 0 && job.left < LEAD_LOOK) {
      lead(Math.max(0, job.left) + IDM.minGap, 0, HOLD.parked);
      if (kerb) c.parkOff = this.kerbShift(g, job.to.edge, job.toForward, job.toForward ? g.d.edges.len[job.to.edge] - job.to.s : job.to.s, c.spec.width);
    }
    const blocked = c.hold === HOLD.none || c.hold === HOLD.parked || c.hold === HOLD.player || c.hold === HOLD.deadEnd;
    if (c.v < 0.3 && here >= 0 && (job.left < ARRIVE.at || (job.left < ARRIVE.near && c.wait > ARRIVE.wait && blocked && !c.res.some((r) => r.on)))) {
      job.state = 'arrived';
      if (!kerb || job.left >= PARK_SHIFT) c.parkOff = 0;
      c.park = PARK.stopped; c.parkT = Infinity;
      c.siren = null;
      return false;
    }
    job.state = c.v < 0.3 && c.wait > 1 ? 'waiting' : 'driving';
    return kerb && here >= 0 && job.left < LANE_ZONE;
  }

  // ---------- události na vozovce (#189) ----------

  /** Policejní vůz s majáky, který stojí ve vozovce, a vůz zastavený těsně před ním jsou jedna událost v pruhu: auta ji objedou, nebo počkají. */
  private findRoadChecks(g: RoadGraph): void {
    for (const [v, k] of this.roadChecks) {
      if (v.beacons && !v.siren && Math.abs(v.speed) < 0.3 && this.vehicles.vehicles.includes(v)) continue;
      if (k.at) this.removeIncident(k.at.id);
      this.roadChecks.delete(v);
    }
    for (const v of this.vehicles.vehicles) {
      if (v.kind !== 'police' || !v.beacons || v.siren || Math.abs(v.speed) >= 0.3) continue;
      let k = this.roadChecks.get(v);
      if (!k) this.roadChecks.set(v, k = { since: this.t, at: null });
      if (this.t - k.since < CHECK.after) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const len = v.carSpec?.length ?? v.spec.wheelbase + 0.6, w = v.carSpec?.width ?? 2 * v.spec.radius;
      let front = len / 2, left = -w / 2, right = w / 2;
      const join = (x: number, z: number, h: number, l: number, wide: number) => {
        const dx = x - v.pos.x, dz = z - v.pos.z, along = dx * fx + dz * fz, side = dz * fx - dx * fz;
        if (along <= 0 || along > CHECK.ahead || Math.abs(side) > CHECK.side || Math.cos(h - v.heading) < 0.7) return;
        front = Math.max(front, along + l / 2); left = Math.min(left, side - wide / 2); right = Math.max(right, side + wide / 2);
      };
      for (const o of this.vehicles.vehicles) if (o !== v && !o.spec.water && Math.abs(o.speed) < 0.3) join(o.pos.x, o.pos.z, o.heading, o.carSpec?.length ?? o.spec.wheelbase + 0.6, o.carSpec?.width ?? 2 * o.spec.radius);
      for (const c of this.cars) if (c.park === PARK.stopped && c.parkT === Infinity) join(c.x, c.z, c.h, c.len, c.spec.width);
      const along = (front - len / 2) / 2, side = (left + right) / 2, length = front + len / 2, width = right - left;
      const x = v.pos.x + fx * along - fz * side, z = v.pos.z + fz * along + fx * side;
      if (k.at && Math.hypot(k.at.x - x, k.at.z - z) < 0.3 && Math.abs(k.at.length - length) < 0.3 && Math.abs(k.at.width - width) < 0.3) continue;
      if (k.at) this.incidents.remove(k.at.id);
      // zásah, který už událost má (nehoda), druhou nedostane
      k.at = this.incidents.list.some((i) => insideIncident(i, v.pos.x, v.pos.z)) ? null : this.incidents.add(g, { owner: CHECK.owner, x, z, heading: v.heading, length, width, blocks: 'lane' });
    }
  }

  /** stojící překážka, kterou auto objíždí protisměrem: svozový vůz, nebo událost v pruhu */
  private passObstacle(id: string): PassObstacle | null {
    if (!id.startsWith(INCIDENT_KEY)) {
      const v = this.vehicles.vehicles.find((o) => o.model.root.uuid === id && o.carSpec?.body === 'wasteTruck');
      return v && Math.abs(v.speed) < 0.3 ? truckObstacle(v) : null;
    }
    const i = this.incidents.list.find((o) => incidentKey(o) === id);
    return i ? { id, x: i.x, z: i.z, length: 2 * i.halfS, width: 2 * i.halfLat, vehicle: null, beside: i.owner === CHECK.owner } : null;
  }

  /**
   * Nejbližší událost, která autu stojí v cestě (do INCIDENT_LOOK m po trase); mezera k ní je v `incidentDist`.
   * Vícepruhové silnici zúží povolené pruhy na volné: auta se řadí jako před zúžením a po minutí jedou dál.
   */
  private incidentAhead(g: RoadGraph, c: AiCar, rem: number, lanesHere: number, lt: LaneTarget): Incident | null {
    let best: Incident | null = null;
    this.incidentDist = Infinity;
    for (const i of this.incidents.list) {
      let d = -c.s, forward = c.forward, lanes = lanesHere;
      if (i.owner === CHECK.owner && insideIncident(i, c.x, c.z)) continue; // kontrolovaný vůz sám
      if (i.edge !== c.edge) {
        const k = c.route.findIndex((st) => st.edge === i.edge);
        if (k < 0) continue;
        d = rem;
        for (let j = 0; j < k; j++) d += c.route[j].len;
        forward = c.route[k].forward; lanes = c.route[k].lanes;
      }
      d += forward ? i.s : g.d.edges.len[i.edge] - i.s;
      // auto vedle překážky (už ji míjí) nebo za ní nic neřeší
      const front = d - i.halfS - c.len / 2;
      if (front > INCIDENT_LOOK || d + i.halfS < -c.len / 2) continue;
      const latOf = (lane: number) => this.laneLat(g, i.edge, forward, lane, forward ? g.d.edges.len[i.edge] - i.s : i.s);
      const lane = Math.min(c.lane, lanes - 1);
      if (lanes > 1 && i.blocks === 'lane' && freeLanes(i, forward, lanes, lane, latOf, this.laneRange)) {
        const r = this.laneRange;
        if (front < lt.dist || d < lt.turnDist) {
          lt.lo = Math.min(r.lo, lanesHere - 1); lt.hi = Math.min(r.hi, lanesHere - 1);
          lt.dist = Math.max(0, front); lt.turnIdx = -1; lt.turnDist = Infinity;
        }
      }
      const lat = i.edge === c.edge ? c.lat : latOf(lane);
      if (front < -1 || front >= this.incidentDist || !incidentBlocks(i, forward, lat)) continue;
      best = i;
      this.incidentDist = Math.max(0, front);
    }
    return best;
  }

  /**
   * Auto před překážkou, kterou neobjede, se po chvíli stání v obousměrné ulici otočí do volného protisměru. V
   * jednosměrce čeká; když není vidět, zmizí jako jiná uvízlá auta (`trapped`).
   */
  private turnBack(g: RoadGraph, c: AiCar, i: Incident, gap: number, lanes: number): boolean {
    if (i.owner === CHECK.owner || gap > TURN_BACK.near || c.wait < (i.blocks === 'road' ? TURN_BACK.road : TURN_BACK.lane)) return false;
    c.trapped = i.blocks === 'road';
    if (c.siren || c.pursuit || c.park !== PARK.none || c.laneT < 1 || c.stunned > 0 || !g.allowed(c.edge, !c.forward, 'car')) return false;
    if (c.res.some((r) => r.on) || this.inBox(g, c.edge, c.forward, c.s, c.len)) return false;
    // protisměr volný v obou směrech od místa otočení
    const len = g.d.edges.len[c.edge], back = len - c.s;
    for (const o of this.byLane.get(this.laneKey(c.edge, !c.forward))) {
      const along = back - o.s;
      if (along > -(c.len + TURN_BACK.ahead) && along < c.len + TURN_BACK.behind + o.v * 3) return false;
    }
    if (lanes > 1 && c.lane < lanes - 1) return false;
    const lat = c.lat;
    c.s = back; c.forward = !c.forward;
    c.lane = c.fromLane = this.lanesOf(g, c.edge) - 1;
    while (c.route.length) this.stepPool.push(c.route.pop()!);
    this.extendRoute(g, c);
    c.latOffset = 0; c.latYield = 0;
    c.latAlign = -lat - this.laneBase(g, c);
    c.wait = 0; c.trapped = false;
    return true;
  }

  // ---------- obsazenost křižovatky (#51) ----------

  private boxAdd(r: BoxRes): void {
    let a = this.boxes.get(r.node);
    if (!a) { a = []; this.boxes.set(r.node, a); }
    a.push(r);
  }

  /**
   * První křižovatka před autem po trase do `max` m (od středu auta ke středu uzlu): zapíše uzel, vzdálenost,
   * hranu vjezdu a krok výjezdu do `jx`. Vrací false, když v dosahu žádná není.
   */
  private nextJunction(g: RoadGraph, c: AiCar, rem: number, max: number): boolean {
    let e = c.edge, f = c.forward, d = rem;
    const R = c.route;
    for (let i = 0; ; i++) {
      const n = this.endNode(g, e, f);
      if (this.carDegree[n] >= 3) {
        const J = this.jx;
        J.node = n; J.dist = d; J.appE = e; J.appF = f; J.exit = R[i] ?? null; J.idx = i;
        return true;
      }
      if (i >= R.length || d > max) return false;
      e = R[i].edge; f = R[i].forward; d += R[i].len;
    }
  }

  /**
   * Nejbližší signál na příjezdu před křižovatkou, jejíž výjezd je `exitStep`, a vzdálenost jeho stopčáry od
   * středu vozu ve směru jízdy (může být na vlastní hraně, na krátké spojce před křižovatkou, nebo už za vozem).
   */
  private approachStop(g: RoadGraph, c: AiCar, exitStep: RouteStep): { stop: SignalStop; dist: number } | null {
    const R = c.route;
    const t = R.indexOf(exitStep);
    if (t < 0) return null;
    const stopOn = (edge: number, forward: boolean): SignalStop | null => {
      for (const s of this.stopsByEdge.get(edge) ?? NO_STOPS) if (s.forward === forward) return s;
      return null;
    };
    for (let i = t - 1; i >= 0; i--) {
      const step = R[i], st = stopOn(step.edge, step.forward);
      if (!st) continue;
      let start = g.d.edges.len[c.edge] - c.s;
      for (let j = 0; j < i; j++) start += R[j].len;
      return { stop: st, dist: start + (step.forward ? st.s : step.len - st.s) };
    }
    const own = stopOn(c.edge, c.forward);
    if (!own) return null;
    const len = g.d.edges.len[c.edge];
    return { stop: own, dist: (c.forward ? own.s : len - own.s) - c.s };
  }

  /**
   * Hlídání obsazenosti křižovatky před autem. Auto se ve vzdálenosti, kdy ještě pohodlně zastaví (boxDecideDist),
   * rozhodne o vjezdu: když by zastavilo s částí vozu v křižovatce (stojící fronta, přechod, červená hned za ní),
   * počká před ní (do not block the box); jinak vjede, jen když jeho dráha přes křižovatku nekříží dráhu auta
   * z jiného vjezdu, které ji má rezervovanou (je v ní nebo už před ní nezastaví). Vjezd dráhu rezervuje do
   * odjezdu zádě z křižovatky. Blízké uzly za sebou (OSM: dvojité vozovky), mezi kterými se vůz nevejde, tvoří
   * řetěz: auto vjede, jen když projede všemi (dráhy rezervuje naráz) a za posledním je místo. Ostatní pravidla
   * (semafory, přednost, odbočení vlevo, IZS, přechody) zastaví auto před vjezdem dřív; auto, které už nezastaví,
   * vjede a dráhy rezervuje i tak (ostatní na něj počkají).
   */
  private boxStep(g: RoadGraph, c: AiCar, rem: number, stopGap: number, stopWhy: number, stopCar: AiCar | null, lcGap: number, lc: AiCar | null, lead: (d: number, v: number, why?: number, car?: AiCar | null) => void): void {
    let inside = false;
    for (const r of c.res) { r.claim = false; if (r.on) inside = true; }
    const decide = boxDecideDist(c.v);
    const chain = this.chain;
    chain.length = 0;
    c.boxBy = 0;
    // trasa se jinak doplňuje jen na přechodu hran: na dlouhé hraně by končila v křižovatce, auto by neznalo
    // výjezd a o vjezdu by rozhodlo až u ní, kdy už nezastaví (známý slepý konec znovu nehledat, losovalo by se)
    const look = decide + c.len / 2 + 20;
    let end = rem;
    for (const st of c.route) end += st.len;
    if (end <= look) {
      const last = c.route[c.route.length - 1];
      if (!this.deadEnds.has(this.laneKey(last ? last.edge : c.edge, last ? last.forward : c.forward))) this.extendRoute(g, c);
    }
    if (!this.nextJunction(g, c, rem, look) || !this.jx.exit) { this.pruneRes(c); return; }
    const J = this.jx;
    const half = this.boxHalf(J.node);
    const front = J.dist - half - c.len / 2;
    const head = this.resAt(c, J.node);
    // vjíždí, projíždí nebo jede řetězem s rezervací: dojet; mimo dosah rozhodnutí bez rezervace: nic
    if (head?.on && (front < 0 || head.locked)) return;
    if (!head?.on && front > decide) { this.pruneRes(c); return; }
    // řetěz blízkých křižovatek: spojovací hrana kratší než obě poloviční šířky, vůz a mezera (auto, které zastaví
    // před druhou, nesmí zůstat zádí v první)
    chain.push({ node: J.node, dist: J.dist, appE: J.appE, appF: J.appF, exit: J.exit!, idx: J.idx, half, r: null });
    let span = 2 * half;
    const lit = this.litNodes.has(J.node), clears = this.exit.first === c.id, most = clears ? 1 : lit ? CHAIN_MAX : CHAIN_PLAIN;
    for (let idx = J.idx; chain.length < most;) {
      const last = chain[chain.length - 1];
      // spojka k dalšímu uzlu křižovatky: i přes průběžné uzly (semafor, přechod, změna počtu pruhů)
      const room = last.half + c.len + IDM.minGap + 2 * BOX.extra + 1;
      let st = last.exit, len = st.len, n2 = this.endNode(g, st.edge, st.forward), nx: RouteStep | undefined;
      for (;;) {
        // trasa se doplňuje při přechodu hran: na dlouhé hraně může končit hned za křižovatkou
        if (!c.route[++idx]) this.extendRoute(g, c);
        nx = c.route[idx];
        if (!nx || this.carDegree[n2] >= 3 || !lit || len - BOX.maxLink > room) break;
        st = nx; len += st.len; n2 = this.endNode(g, st.edge, st.forward);
      }
      if (!nx || this.carDegree[n2] < 3) break;
      const h2 = this.boxHalf(n2);
      if (len - h2 > room) break;
      chain.push({ node: n2, dist: last.dist + len, appE: st.edge, appF: st.forward, exit: nx, idx, half: h2, r: null });
      span += len - last.half + h2;
    }
    // Neodhadovat uvolnění místa posunem popojíždějící kolony. U těsných navazujících uzlů
    // musí skutečné místo za celým řetězem zbýt i za rychlejším vozem.
    if (lc && (chain.length > 1 || lc.v < 3) && lcGap < stopGap) { stopGap = lcGap; stopWhy = lc.hold; stopCar = lc; }
    // Red exit signals (often mapped just beyond the junction) and police-controlled nodes in the route chain.
    let fittedRed = Infinity;
    for (const k of chain) {
      const manual = this.manualControl && policeControlsNode(this.manualControl, k.node) ? this.manualControl : null;
      if (manual) {
        if (c.siren) continue;
        const d = k.dist - c.len / 2 - stopOffset(this.carDegree[k.node], this.nodeWidth[k.node], ((g.d.nodes.flags[k.node] ?? 0) & NODE.CROSSING) !== 0);
        if (d >= -1.5 && d < stopGap && !policeVehicleMayProceed(manual, this.endHeading(g, k.appE, k.appF, true), d, c.v, IDM.brake)) {
          stopGap = d; stopWhy = HOLD.red; stopCar = null;
        }
        continue;
      }
      // stopčáry za křižovatkou až k další křižovatce, i přes průběžné uzly
      let own: { stop: SignalStop; dist: number } | null | undefined, from = k.dist;
      for (let i = k.idx; i < c.route.length && from - k.dist < EXIT_LOOK; i++) {
        const step = c.route[i];
        for (const st of this.stopsByEdge.get(step.edge) ?? NO_STOPS) {
          if (st.forward !== step.forward) continue;
          const terminal = this.terminalOverrideFor(st.ctrl);
          if (terminal?.phase === 'active' && terminal.action === 'flash') continue;
          // vozidlo IZS čeká jen při vyklízení, jinak projíždí na červenou jako v běžném cyklu
          if (c.siren && terminal?.phase !== 'entry-clear' && terminal?.phase !== 'exit-clear') continue;
          const d = from - c.len / 2 + (st.forward ? st.s : step.len - st.s);
          const col = this.colorOf(st);
          if (!(col === 'red' || (col === 'amber' && d > (c.v * c.v) / (2 * 3.5) + 1))) continue;
          // skutečná koordinace: červenou výjezdu smí vůz čekat mezi vlastní a výjezdovou stopčarou, pokud se tam vejde
          if (own === undefined) own = this.approachStop(g, c, k.exit);
          if (own && fitsBetweenStopLines(own.dist, d + c.len / 2, c.len)) {
            if (d < fittedRed) fittedRed = d;
            continue;
          }
          if (d < stopGap) { stopGap = d; stopWhy = HOLD.red; stopCar = null; }
        }
        from += step.len;
        if (this.carDegree[this.endNode(g, step.edge, step.forward)] >= 3) break;
      }
    }
    const canStop = boxCanStop(front, c.v);
    const mode = boxEntry(front, stopGap, span, c.len);
    // Dlouho bez místa za křižovatkou (volné místo vždy dřív zaplní plynulejší rameno): zabrat si ho
    const starved = mode === 'block' && canStop && c.wait >= BOX.roomClaimAfter && front < 6;
    if (mode !== 'go' && (canStop || mode === 'held') && !starved) {
      // zastaví před křižovatkou: rezervace uvolnit (ostatní smí jet); když už nezastaví, vjede s rezervací
      this.pruneRes(c, true);
      // čeká na místo za křižovatkou: vůz, kvůli kterému (řetěz čekání, pojistka proti zacyklení)
      if (mode === 'block') { lead(front - 0.5, 0, stopWhy || HOLD.box, stopCar); this.stats.boxBlocks++; }
      return;
    }
    if (!lit && !c.siren && canStop && this.ringFull(c, chain)) {
      this.pruneRes(c, true);
      lead(front - 0.5, 0, HOLD.box);
      this.stats.boxBlocks++;
      return;
    }
    if (c.siren && canStop) {
      // Ulička ani rezervace dráhy nenahrazuje vyklizení křižovatky.
      // Zvlášť na krátkých spojkách může vůz právě vyjíždět bez rezervace.
      for (const k of chain) {
        const exiting = this.izsExitingCar(g, c, k.node, k.half + BOX.extra);
        if (!exiting) continue;
        this.pruneRes(c, true);
        lead(front - 0.5, 0, HOLD.box, exiting);
        this.stats.boxWaits++;
        if (front < 4 && c.v < 0.3) this.stats.izsWaits++;
        return;
      }
    }
    if (fittedRed < Infinity && !starved) lead(fittedRed, 0, HOLD.red);
    // dráhy uzlů řetězu (rezervovaná dráha platí, dokud auto nezmění pruh nebo výjezd; pak rozhodne znovu)
    const off = Math.round((c.latOffset + c.latYield) * 10) / 10;
    let lane = c.lane, same = !!head?.on;
    for (const k of chain) {
      lane = Math.min(lane, this.lanesOf(g, k.appE) - 1);
      const app = this.laneKey(k.appE, k.appF), exitKey = this.laneKey(k.exit.edge, k.exit.forward);
      let r = this.resAt(c, k.node);
      if (!r) {
        r = this.resPool.pop() ?? { car: c, node: -1, app: -1, exit: -1, lane: -1, off: 0, nodeOdo: 0, half: 0, on: false, claim: false, room: false, locked: false, path: newBoxPath() };
        r.car = c; r.node = -1; r.on = false; r.claim = false; r.room = false; r.locked = false;
        c.res.push(r);
      }
      if (r.node !== k.node || r.app !== app || r.exit !== exitKey || r.lane !== lane || Math.abs(r.off - off) > 0.3) {
        same = false;
        r.node = k.node; r.app = app; r.exit = exitKey; r.lane = lane; r.off = off; r.half = k.half;
        this.buildBoxPath(g, c, r.path, k.appE, k.appF, lane, k.exit, k.half, off);
      }
      if (!r.on) same = false;
      r.nodeOdo = c.odo + k.dist;
      k.r = r;
      lane += this.addedLanes(k.appE, k.exit.edge);
    }
    if (starved) {
      this.pruneRes(c);
      for (const k of chain) { const r = k.r!; if (r.on) continue; r.claim = r.room = true; this.boxAddOnce(r); }
      lead(front - 0.5, 0, stopWhy || HOLD.box, stopCar);
      this.stats.boxBlocks++;
      return;
    }
    for (const k of chain) k.r!.room = false;
    if (same) { this.pruneRes(c); return; }
    // změna pruhu nebo výjezdu s rezervací: znovu rozhodnout (nerezervované dráhy mimo řetěz zahodit)
    this.pruneRes(c, true);
    let blocker: AiCar | null = null;
    for (const k of chain) if ((blocker = this.boxBlocker(g, k.r!, inside, false))) break;
    // pojistka proti zacyklení (A čeká na B, B na A…, např. shluk blízkých uzlů v kruhu): stojící auta v cyklu
    // brání jen karoserií, ne budoucí dráhou
    if (blocker && this.waitsFor(blocker, c)) {
      blocker = null;
      for (const k of chain) if ((blocker = this.boxBlocker(g, k.r!, true, true))) break;
    }
    if (blocker && canStop) {
      lead(front - 0.5, 0, HOLD.box, blocker);
      this.stats.boxWaits++;
      // dlouhé čekání: zabrat dráhy (index se staví na začátku snímku, nový zábor se přidá hned)
      if ((clears || c.wait >= BOX.claimAfter) && front < 6) for (const k of chain) { k.r!.claim = true; this.boxAddOnce(k.r!); }
      if (c.siren && front < 4 && c.v < 0.3) this.stats.izsWaits++;
      return;
    }
    if (blocker) this.stats.boxForced++;
    for (let i = 0; i < chain.length; i++) {
      const r = chain[i].r!;
      r.on = true; r.locked = i > 0;
      this.boxAddOnce(r);
    }
  }

  /**
   * Karoserie v dráze přes křižovatku: vůz, který už projel středem uzlu, ale zádí ještě překáží (odbočil ze stejného
   * pruhu jinam a za uzlem stojí na červenou), není na trase auta, takže ho hledání vozu vpředu nevidí. Auto za ním
   * brzdí jako za každým vozem vpředu. Ustupuje vždy jen auto, které je v křižovatce méně daleko, proto na sebe dvě
   * auta nečekají.
   */
  private bodyAhead(c: AiCar, node: number, rem: number, lead: (d: number, v: number, why?: number, car?: AiCar | null) => void): void {
    const r = this.resAt(c, node);
    if (!r?.on) return;
    const list = this.boxes.get(node);
    if (!list || list.length < 2) return;
    for (const o of list) {
      const oc = o.car;
      if (oc === c || !o.on || o.node !== node || o.exit === r.exit) continue;
      const u = oc.odo - o.nodeOdo;
      if (u <= 0 || u <= -rem) continue;
      const hit = pathHit(r.path, -rem + c.len / 2, o.path, u - oc.len / 2, u + oc.len / 2, BODY_MARGIN);
      if (hit < Infinity) lead(Math.max(0, rem + hit - c.len / 2), oc.v, oc.hold, oc);
    }
  }

  /** vjížděl by na krátký okruh jednosměrek, kde už je tolik aut, že by se navzájem zablokovala? */
  private ringFull(c: AiCar, chain: readonly { exit: RouteStep }[]): boolean {
    const { of, len } = this.rings, own = of[c.edge];
    for (const k of chain) {
      const ring = of[k.exit.edge];
      if (ring < 0 || ring === own) continue;
      let n = 0;
      for (const o of this.cars) if (o !== c && (of[o.edge] === ring || o.res.some((r) => r.on && r.exit >= 0 && of[r.exit >> 1] === ring))) n++;
      if (n >= ringCapacity(len[ring])) return true;
    }
    return false;
  }

  /**
   * Ostré spojení nebo rozdvojení silnic (sjezd, odbočovací větev): osy pruhů jsou ještě metry od uzlu blíž než šířka
   * vozu, a vůz na sousední větvi přitom není na trase auta. Kdo je dál vpředu, má místo; druhý brzdí za jeho
   * karoserií, ledaže by první čekal právě na něj.
   */
  private besideFork(c: AiCar, lead: (d: number, v: number, why?: number, car?: AiCar | null) => void): void {
    const fx = Math.sin(c.h), fz = Math.cos(c.h);
    for (const o of this.cars) {
      const dx = o.x - c.x, dz = o.z - c.z;
      if (dx > FORK.near || dx < -FORK.near || dz > FORK.near || dz < -FORK.near || o.edge === c.edge) continue;
      if (dx * fx + dz * fz < FORK.ahead || Math.abs(angleDelta(c.h, o.h)) > FORK.angle || c.route.some((st) => st.edge === o.edge)) continue;
      const gap = parkedGap(c, o, o.h, o.len, o.spec.width, fx, fz);
      if (gap === Infinity || gap < FORK.beside || (o.v < 0.3 && this.waitsFor(o, c))) continue;
      lead(Math.max(0, gap), o.v * Math.cos(angleDelta(c.h, o.h)), o.hold, o);
    }
  }

  /** leží u začátku (1) nebo konce (2) hrany ve směru jízdy ostré rozdvojení? I přes krátkou spojku s průběžnými uzly. */
  private forkZone(g: RoadGraph, e0: number, f0: boolean): number {
    // Ukládáme oba konce podle orientace grafu, v protisměru si vymění role.
    const known = this.forkZones[e0];
    if (known !== UNKNOWN) return f0 ? known : ((known & 1) << 1) | (known >> 1);
    const d = g.d.edges;
    const near = (e: number, n: number): boolean => {
      for (let dist = 0; ; ) {
        const out: number[] = [];
        let next = -1;
        for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
          const o = g.adjEdge[k];
          if (!(d.flags[o] & (EDGE.CAR_F | EDGE.CAR_B))) continue;
          if (o !== e) next = o;
          out.push(this.endHeading(g, o, d.a[o] === n, false));
        }
        if (out.length > 2) return out.some((h, i) => out.some((q, j) => j > i && Math.abs(angleDelta(h, q)) < FORK.angle));
        if (next < 0 || (dist += d.len[next]) > FORK.link) return false;
        e = next; n = d.a[e] === n ? d.b[e] : d.a[e];
      }
    };
    const zone = (near(e0, d.a[e0]) ? 1 : 0) + (near(e0, d.b[e0]) ? 2 : 0);
    this.forkZones[e0] = zone;
    return f0 ? zone : ((zone & 1) << 1) | (zone >> 1);
  }

  /** dráha auta přes uzel (rezervovaná i nerezervovaná) */
  private resAt(c: AiCar, node: number): BoxRes | null {
    for (const r of c.res) if (r.node === node) return r;
    return null;
  }

  /**
   * Úklid drah auta: nerezervované mimo řetěz (this.chain) vrátí do poolu; unreserve = zrušit i rezervace uzlů
   * řetězu (auto do nich ještě nevjelo a rozhoduje znovu).
   */
  private pruneRes(c: AiCar, unreserve = false): void {
    const chain = this.chain;
    for (let i = c.res.length - 1; i >= 0; i--) {
      const r = c.res[i];
      let k = -1;
      for (let j = 0; j < chain.length; j++) if (chain[j].node === r.node) k = j;
      if (k >= 0) { if (unreserve) { r.on = false; r.locked = false; } continue; }
      if (r.on) continue;
      c.res.splice(i, 1);
      this.resPool.push(r);
    }
  }

  private boxAddOnce(r: BoxRes): void {
    const a = this.boxes.get(r.node);
    if (!a || !a.includes(r)) this.boxAdd(r);
  }

  /**
   * Jen skutečný cyklus stojících vozů, ne běžná fronta za červenou. Jedno auto za kontrolu může změnit
   * dosud nerezervovaný výjezd ze svého pruhu; tím se ostatním uvolní místo bez pohybu mimo graf.
   */
  private releaseCycle(g: RoadGraph): void {
    for (const c of this.cars) {
      if (c.wait < 3 || !c.boxBy || c.siren || c.park !== PARK.none || c.stunned > 0 || c.laneT < 1) continue;
      if (!inWaitCycle(c, this.byId, 3)) continue;
      // Změna výjezdu na J mění jen dráhu od J dál; rezervace uzlu, který už střed vozu minul (i když záď ještě
      // vyklízí), zůstává v c.res beze změny a dál chrání prostor za vozidlem. Ověřit vyklizení je proto potřeba
      // u aktivních rezervací uzlů, které vůz středem ještě nepřejel (a jejichž výjezd se může změnit).
      if (!canRepickWaitCycle(c.res, c.odo, c.len, c.odo)) continue;
      if (!this.nextJunction(g, c, g.d.edges.len[c.edge] - c.s, 24)) continue;
      const J = this.jx;
      const half = this.boxHalf(J.node);
      // I když už čelo zasahuje do křižovatky, vůz může ještě bezpečně zvolit jiný výjezd, dokud jeho střed
      // nepřejel uzel. Rezervace uzlu, do kterého už vjel, se výše nepřesměruje.
      if (!J.exit || !boxCanRepickCycle(J.dist) || J.dist > 24 ||
        !this.tileLoaded(g.d.nodes.x[J.node], g.d.nodes.z[J.node])) continue;
      const lane = Math.min(c.lane, this.lanesOf(g, J.appE) - 1);
      const legal = (turn: number, appE: number) => {
        const side = turnSide(turn);
        return side === 0 || (side < 0 && lane === 0) || (side > 0 && lane === this.lanesOf(g, appE) - 1);
      };
      // Volit mezi kandidáty bez posunu sdíleného generátoru, pokud žádná možnost nevyjde.
      const sample = (Math.floor(this.t) * 0.61803398875 + c.id * 0.41421356237) % 1;
      const room = c.len + IDM.minGap + 2 * BOX.extra + 1;
      const continuations = new Map<number, RouteStep>();
      const exit = this.pickStep(g, J.appE, J.appF, (turn, e, f) => {
        if (e === J.exit!.edge || !legal(turn, J.appE) || !this.escapeClear(g, c, e, f, lane, half)) return false;
        const end = this.endNode(g, e, f);
        const h2 = this.carDegree[end] >= 3 ? this.boxHalf(end) : 0;
        if (g.d.edges.len[e] - half - h2 > room) return true;
        // Krátká slepá spojka není kandidát: nesmí vytlačit jiný, průjezdný výjezd.
        const next = this.pickStep(g, e, f, (side, e2, f2) => {
          const n = this.endNode(g, e2, f2);
          return legal(side, e) && g.d.edges.len[e2] - h2 -
            (this.carDegree[n] >= 3 ? this.boxHalf(n) : 0) > room && this.escapeClear(g, c, e2, f2, lane, h2);
        }, false, sample);
        if (!next) return false;
        continuations.set(this.laneKey(e, f), next);
        return true;
      }, false, sample);
      const beyond = exit && continuations.get(this.laneKey(exit.edge, exit.forward));
      for (const step of continuations.values()) if (step !== beyond) this.stepPool.push(step);
      if (!exit) continue;
      while (c.route.length > J.idx) this.stepPool.push(c.route.pop()!);
      c.route.push(exit);
      if (beyond) c.route.push(beyond);
      for (const r of c.res) r.claim = false;
      this.extendRoute(g, c);
      this.holdLaneUntilClear(c);
      this.stats.boxCycleRelease.id = c.id;
      this.stats.boxCycleRelease.edge = c.edge;
      this.stats.boxCycleRelease.wait = c.wait;
      this.stats.boxCycles++;
      return; // ostatní auta nejdřív zkusí využít uvolněné místo
    }
  }

  /** Objížďku nehledat do obsazeného pruhu, za blízkou stopčáru nebo za hranici streamovaného okolí. */
  private escapeClear(g: RoadGraph, c: AiCar, e: number, f: boolean, lane: number, half: number): boolean {
    const n = this.endNode(g, e, f);
    if (!this.tileLoaded(g.d.nodes.x[n], g.d.nodes.z[n])) return false;
    const lanes = this.lanesOf(g, e);
    if (lane >= lanes) return false;
    const limit = half + c.len + BOX.room;
    for (const o of this.byLane.get(this.laneKey(e, f))) {
      if (o !== c && (o.lane === lane || (o.laneT < 1 && o.fromLane === lane)) && o.s - o.len / 2 < limit) return false;
    }
    const len = g.d.edges.len[e];
    return !(this.stopsByEdge.get(e)?.some(st => st.forward === f && (f ? st.s : len - st.s) < limit));
  }

  /** čeká auto `a` (přes řetěz blokujících aut) na auto `b`? */
  private waitsFor(a: AiCar, b: AiCar): boolean {
    let x: AiCar | undefined = a;
    for (let i = 0; i < this.byId.size && x; i++) {
      if (!x.boxBy) return false;
      if (x.boxBy === b.id) return true;
      x = this.byId.get(x.boxBy);
    }
    return false;
  }

  /**
   * Auto z jiného vjezdu, které má rezervovanou dráhu křížící dráhu `r` (zbývající část od své zádě), nebo ji zabralo
   * po delším čekání než auto `r`; i v sousedních křižovatkách, jejichž plocha se překrývá. Jinak null.
   * Vlastní rezervace auta (řetěz blízkých uzlů) se přeskakují.
   */
  private boxBlocker(g: RoadGraph, r: BoxRes, inside: boolean, body: boolean): AiCar | null {
    const b = this.blockerAt(r, r.node, inside, body);
    if (b) return b;
    for (const n of this.nearJunctions(g, r.node)) { const o = this.blockerAt(r, n, inside, body); if (o) return o; }
    return null;
  }

  /**
   * inside = auto `r` už je v křižovatce (má rezervaci): zábory ho nezdrží, musí ji uvolnit; body = stojící auta
   * brání jen karoserií (pojistka proti zacyklení)
   */
  private blockerAt(r: BoxRes, node: number, inside: boolean, body: boolean): AiCar | null {
    const list = this.boxes.get(node);
    if (!list) return null;
    const c = r.car, same = node === r.node;
    for (const o of list) {
      const oc = o.car;
      if (oc === c || o.node !== node || (!o.on && (!o.claim || inside))) continue;
      // zábor místa za křižovatkou zdrží jen ty, kdo o stejný výjezd soupeří; křížící proud jede dál
      if (!o.on && o.room && o.exit !== r.exit) continue;
      // stejný vjezd do stejného pruhu nebo výjezdu: pořadí řeší IDM a řazení do pruhů (zip před zúžením by jinak
      // čekal na rezervaci a naopak); z jiného pruhu do jiného výjezdu se dráhy hlídají
      if (same) { if (o.app >= 0 && o.app === r.app && (o.lane === r.lane || o.exit === r.exit)) continue; }
      // sousední křižovatka: auto před autem `r` na jeho výjezdu nebo za ním na jeho vjezdu (řadí se za sebou);
      // zábor jen ve stejné křižovatce (vzájemné čekání přes sousední uzly by se mohlo zablokovat)
      else if (o.app === r.exit || o.exit === r.app || !o.on) continue;
      if (o.on) {
        const u = oc.odo - o.nodeOdo;
        // Před společným výjezdem se auta z různých vjezdů ještě nesledují v IDM. I stojící
        // vůz může mezitím znovu vyjet, proto mu při uvolnění cyklu ponecháme celou dráhu.
        // Dráha v dalším uzlu řetězu (locked) se pustí i u společného výjezdu: k uzlu vůz nedojede, dokud nepojede c.
        const bodyOnly = body && (o.exit !== r.exit || o.locked) && oc.v < 0.3 && this.waitsFor(oc, c);
        if (pathsConflict(r.path, -Infinity, o.path, u - oc.len / 2 - 0.3, BOX.margin, bodyOnly ? u + oc.len / 2 + 0.3 : Infinity)) return oc;
        continue;
      }
      // zábor: přednost má déle čekající (při shodě starší auto)
      if ((oc.wait > c.wait || (oc.wait === c.wait && oc.id < c.id)) && pathsConflict(r.path, -Infinity, o.path, -Infinity)) return oc;
    }
    return null;
  }

  /** křižovatky do 30 m po silnicích pro auta, jejichž plocha (s přesahem dráhy) se s plochou uzlu překrývá */
  private nearJunctions(g: RoadGraph, node: number): number[] {
    let out = this.boxNear.get(node);
    if (out) return out;
    out = [];
    const d = g.d, x0 = d.nodes.x[node], z0 = d.nodes.z[node], h0 = this.boxHalf(node);
    const seen = new Set<number>([node]);
    const stack: number[] = [node, 0];
    while (stack.length) {
      const dist = stack.pop()!, n = stack.pop()!;
      for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
        const e = g.adjEdge[k];
        if (!(d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B))) continue;
        const m = d.edges.a[e] === n ? d.edges.b[e] : d.edges.a[e];
        const nd = dist + d.edges.len[e];
        if (nd > 30 || seen.has(m)) continue;
        seen.add(m);
        if (this.carDegree[m] >= 3 && Math.hypot(d.nodes.x[m] - x0, d.nodes.z[m] - z0) < h0 + this.boxHalf(m) + 2 * BOX.extra + 1) out.push(m);
        stack.push(m, nd);
      }
    }
    this.boxNear.set(node, out);
    return out;
  }

  /**
   * Dráha přes křižovatku: osa pruhu na hraně vjezdu od okraje křižovatky (+ BOX.extra) do uzlu, přeskok v uzlu na
   * hranu výjezdu (se stejnou příčnou polohou, k ose pruhu výjezdu ji auto dorovná postupně) a výjezd až po čelo vozu,
   * když záď opouští křižovatku (okraj + BOX.extra + délka vozu). Natočení vozu se za směrem jízdy otáčí s prodlevou:
   * v uzlu karoserie míří ještě směrem vjezdu, proto i úseky ve směru vjezdu za koncem jeho osy a kolem začátku osy
   * výjezdu (± polovina kapsle).
   */
  private buildBoxPath(g: RoadGraph, c: AiCar, P: BoxPath, appE: number, appF: boolean, lane: number, exit: RouteStep, half: number, off: number): void {
    P.n = 0; P.r = c.spec.capsuleRadius;
    const ext = half + BOX.extra;
    const k = Math.max(1, Math.ceil(ext / BOX.step));
    const lenA = g.d.edges.len[appE];
    const latA = this.approachLat(g, appE, appF, lane, 0) + off;
    const exitLane = Math.min(lane + this.addedLanes(appE, exit.edge), exit.lanes - 1), lenB = g.d.edges.len[exit.edge];
    const latB = this.laneLat(g, exit.edge, exit.forward, exitLane, lenB) + off;
    // za uzlem auto drží příčnou polohu z vjezdu a k ose pruhu výjezdu ji dorovná (latAlign, útlum 2,5/s)
    const fade = Math.max(2, Math.max(c.v, 4) / 2.5);
    const latAt = (u: number) => this.laneLat(g, exit.edge, exit.forward, exitLane, lenB - u) + off + (latA - latB) * Math.exp(-u / fade);
    for (let i = 0; i <= k; i++) {
      const u = -ext + (ext * i) / k;
      if (lenA + u < 0) continue;
      this.boxPoint(g, appE, appF, lenA + u, this.approachLat(g, appE, appF, lane, -u) + off);
      boxPathPush(P, this.pt.x, this.pt.z, u);
    }
    // přeskok v uzlu: body mezi koncem osy vjezdu a začátkem osy výjezdu
    const ax = P.x[P.n - 1], az = P.z[P.n - 1];
    const hA = appF ? this.pt.h : this.pt.h + Math.PI;
    const fx = Math.sin(hA), fz = Math.cos(hA);
    this.boxPoint(g, exit.edge, exit.forward, 0, latA);
    const bx = this.pt.x, bz = this.pt.z;
    const jumps = Math.floor(Math.hypot(bx - ax, bz - az) / BOX.step);
    for (let i = 1; i <= jumps; i++) { const t = i / (jumps + 1); boxPathPush(P, ax + (bx - ax) * t, az + (bz - az) * t, 0); }
    // karoserie ve směru vjezdu: za koncem osy vjezdu a kolem začátku osy výjezdu
    const ch = c.spec.capsuleHalf, m = Math.max(1, Math.ceil(ch / BOX.step));
    for (let i = 1; i <= m; i++) {
      const t = (ch * i) / m;
      boxPathPush(P, ax + fx * t, az + fz * t, 0);
      boxPathPush(P, bx + fx * t, bz + fz * t, 0);
      boxPathPush(P, bx - fx * t, bz - fz * t, 0);
    }
    // výjezd až po čelo vozu, když záď opouští křižovatku (rozbíhavé výjezdy pod ostrým úhlem)
    const extB = ext + c.len, kB = Math.max(1, Math.ceil(extB / BOX.step));
    for (let i = 0; i <= kB; i++) {
      const u = (extB * i) / kB;
      if (u > exit.len) break;
      this.boxPoint(g, exit.edge, exit.forward, u, latAt(u));
      boxPathPush(P, this.pt.x, this.pt.z, u);
    }
  }

  /** bod osy pruhu: s = vzdálenost ve směru jízdy, lat = příčná poloha vpravo (do this.pt) */
  private boxPoint(g: RoadGraph, e: number, forward: boolean, s: number, lat: number): void {
    const len = g.d.edges.len[e];
    g.pointAt(e, forward ? s : len - s, this.pt);
    const h = forward ? this.pt.h : this.pt.h + Math.PI;
    this.pt.x -= Math.cos(h) * lat; this.pt.z += Math.sin(h) * lat;
  }

  // ---------- vozidla IZS (A3) ----------

  /** role auta vůči jedoucímu vozidlu IZS (0 = nic, 1 = uhýbá, 2 = protijedoucí) */
  private roleOf(c: AiCar): YieldRole {
    if (c.siren) return 0;
    let role: YieldRole = 0;
    for (const z of this.sirens) {
      const dx = c.x - z.x, dz = c.z - z.z;
      if (dx * dx + dz * dz > IZS.look * IZS.look || Math.abs(c.y - z.y) > PLAYER_DY) continue;
      const fx = Math.sin(z.h), fz = Math.cos(z.h);
      const r = yieldRole(dx * fx + dz * fz, -dx * fz + dz * fx, angleDelta(z.h, c.h));
      if (r === 1) return r;
      role = r || role;
    }
    return role;
  }

  /** projíždí křižovatkou `node` vozidlo se sirénou z jiného vjezdu, než po kterém jede auto? */
  private sirenCrosses(node: number, c: AiCar): boolean {
    for (const z of this.sirens) if (z.node === node && !(z.appE === c.edge && z.appF === c.forward)) return true;
    return false;
  }

  /** auto už stojí uvnitř shluku s rezervací uzlu: musí ho vyklidit, jinak by na sebe s vozem IZS čekaly navzájem */
  private clearsBox(c: AiCar, node: number): boolean {
    const r = this.resAt(c, node);
    return !!r?.on && (r.locked || c.wait > 2);
  }

  /** vozidla se sirénou v tomto snímku a křižovatky, kterými projíždějí */
  private collectSirens(g: RoadGraph): void {
    const list = this.sirens;
    list.length = 0;
    for (const c of this.cars) {
      const z = c.siren;
      if (!z) continue;
      z.x = c.x; z.y = c.y; z.z = c.z; z.h = c.h;
      this.izsJunction(g, c, z);
      list.push(z);
    }
    // hráč: maják i siréna zároveň, jako u hlídky (PoliceCheck)
    const v = this.ctx.player.mode === 'vehicle' ? this.vehicles.current : null;
    if (!v || !v.beacons || !isServiceKind(v.kind)) { this.exit.edge = -1; this.exit.first = 0; this.exit.lit = false; return; }
    this.playerExit(g, v.pos.x, v.pos.z, v.heading, v.speed);
    if (!v.siren) return;
    const z = this.playerSiren;
    z.x = v.pos.x; z.y = v.pos.y; z.z = v.pos.z; z.h = v.heading;
    this.playerJunction(g, z);
    list.push(z);
  }

  /** Vjíždí vůz s majáky z vrat do vozovky? Místo vjezdu platí, dokud se vůz v ulici nesrovná nebo dlouho nestojí. */
  private playerExit(g: RoadGraph, x: number, z: number, h: number, speed: number): void {
    const o = this.exit;
    if (!o.lit || Math.abs(speed) > 0.3) o.moved = this.t;
    o.lit = true; o.first = 0;
    if (o.edge >= 0 && Math.abs(speed) < 0.5) this.clearExit(x, z, h);
    const at = this.t - o.moved > EXIT.idle ? null : g.nearest(x, z, 'car', EXIT.nose, undefined, this.ctx.player.bore?.id);
    if (!at) { o.edge = -1; return; }
    const road = g.pointAt(at.edge, at.s), turn = angleDelta(road.h, h), sin = Math.abs(Math.sin(turn));
    if (o.edge >= 0) {
      if (sin < EXIT.straight || Math.hypot(x - o.x, z - o.z) > EXIT.reach + 6) o.edge = -1;
      return;
    }
    const dx = road.x - x, dz = road.z - z, off = Math.hypot(dx, dz);
    if (sin < EXIT.cross || off < g.d.ways.w[g.d.edges.way[at.edge]] / 2 || dx * Math.sin(h) + dz * Math.cos(h) <= 0) return;
    o.edge = at.edge; o.s = at.s; o.x = road.x; o.z = road.z;
  }

  /** Vůz ve vratech stojí a čeká na auto v zabraném úseku: čas čekání neběží a první auto fronty dostane přednost v křižovatce. */
  private clearExit(x: number, z: number, h: number): void {
    const o = this.exit, fx = Math.sin(h), fz = Math.cos(h);
    let near = Infinity, car: AiCar | undefined;
    for (const c of this.cars) {
      // zaparkovaná auta, vozy misí a vozy se sirénou neuhnou
      if (Math.hypot(c.x - o.x, c.z - o.z) > EXIT.reach || c.park !== PARK.none || c.job || c.siren) continue;
      if (c.yieldRole !== 3) o.moved = this.t; // auto, které samo čeká na vůz, čas neprodlužuje
      const dx = c.x - x, dz = c.z - z, along = dx * fx + dz * fz;
      if (along > 0 && along < near && Math.abs(dx * fz - dz * fx) < 4 && c.v < 1) { near = along; car = c; }
    }
    // čelo fronty: auto, za kterým stojí to v cestě
    for (let i = 0; i < 4 && car; i++) {
      o.first = car.id;
      const lead: AiCar | undefined = this.byId.get(car.boxBy);
      if (!lead || lead.v > 1 || Math.hypot(lead.x - o.x, lead.z - o.z) > EXIT.reach * 2 || !car.route.some((s) => s.edge === lead.edge) && lead.edge !== car.edge) break;
      car = lead;
    }
  }

  /** vzdálenost středu auta k místu vjezdu po jeho trase; vjezd těsně za křižovatkou platí i pro auto, které jí jen projede */
  private exitDist(g: RoadGraph, c: AiCar): number {
    const o = this.exit, { a, b, len } = g.d.edges;
    if (Math.abs(c.x - o.x) > 90 || Math.abs(c.z - o.z) > 90) return Infinity;
    let e = c.edge, f = c.forward, d = -c.s;
    for (let i = 0; d < EXIT.look + EXIT.reach + c.len; i++) {
      if (e === o.edge) { d += f ? o.s : len[e] - o.s; return d > 0 ? d : Infinity; }
      d += len[e];
      if (i >= c.route.length) break;
      const n = this.endNode(g, e, f), next = c.route[i];
      if (next.edge !== o.edge) {
        const near = n === a[o.edge] ? o.s : n === b[o.edge] ? len[o.edge] - o.s : Infinity;
        if (near < EXIT.reach) return d + near;
      }
      e = next.edge; f = next.forward;
    }
    return Infinity;
  }

  /** křižovatka před vozidlem hráče do 60 m; dokud ji nevyklidí, zůstává */
  private playerJunction(g: RoadGraph, z: SirenSource): void {
    const N = g.d.nodes;
    if (z.node >= 0 && Math.hypot(N.x[z.node] - z.x, N.z[z.node] - z.z) < this.nodeWidth[z.node] / 2 + 4) return;
    z.node = -1;
    const at = g.nearest(z.x, z.z, 'car', 12, undefined, this.ctx.player.bore?.id);
    if (!at) return;
    let e = at.edge, f = Math.cos(angleDelta(g.pointAt(e, at.s).h, z.h)) >= 0;
    let d = f ? g.d.edges.len[e] - at.s : at.s;
    for (let i = 0; i < 8 && d < 60; i++) {
      const n = this.endNode(g, e, f);
      if (this.carDegree[n] >= 3) { z.node = n; z.appE = e; z.appF = f; return; }
      let next = -1;
      for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) if (g.adjEdge[k] !== e && this.aiEdge(g, g.adjEdge[k])) next = g.adjEdge[k];
      if (next < 0) return;
      e = next; f = g.d.edges.a[e] === n; d += g.d.edges.len[e];
    }
  }

  /** Vůz na výjezdu může ještě zádí zasahovat do uzlu i bez rezervace dráhy. */
  private izsExitingCar(g: RoadGraph, c: AiCar, node: number, limit: number): AiCar | null {
    for (let i = g.adjStart[node]; i < g.adjStart[node + 1]; i++) {
      const edge = g.adjEdge[i];
      const forward = g.d.edges.a[edge] === node;
      for (const o of this.byLane.get(this.laneKey(edge, forward))) {
        if (o !== c && o.edge === edge && o.forward === forward && o.s - o.len / 2 < limit) return o;
      }
    }
    return null;
  }

  /** brání vůz `o` vpředu IZS v jízdě? Podle skutečné příčné vzdálenosti (uhnutá auta IZS míjí) */
  private izsBlocked(c: AiCar, o: AiCar): boolean {
    return Math.abs(o.lat - c.lat) < IZS.gapLat + (o.spec.width + c.spec.width) / 2 - 1.8;
  }

  /**
   * Cílový posun latYield: auto uhýbající IZS (záchranářská ulička, k pravému okraji; sčítá se s posunem k okraji
   * z A2b), IZS do uličky mezi pruhy nebo vlevo od aut u okraje, ostatní zpět na 0.
   */
  private yieldTarget(g: RoadGraph, c: AiCar, role: YieldRole): number {
    if (!c.siren && !role) return 0;
    const e = c.edge, w = g.d.edges.way[e];
    const lanes = this.lanesOf(g, e), oneway = this.oneway(g, e);
    const rem = g.d.edges.len[e] - c.s;
    // na mostě s užší vozovkou končí okraj blíž ose o stejný kus, o jaký je posunutý pravý pruh
    const hw = g.d.ways.w[w] / 2 + roadwayShift(g.d, e, c.forward, 0, rem);
    const right = rescueRightShift(this.laneLat(g, e, c.forward, 0, rem), hw);
    const base = this.laneBase(g, c);
    if (c.siren) {
      // během přejetí pruhu bez uličky
      if (c.laneT < 1) return 0;
      const lane = Math.min(c.lane, lanes - 1);
      return izsLat(lane, lanes, this.laneLat(g, e, c.forward, lane, rem), lanes >= 2 ? this.laneLat(g, e, c.forward, lane - 1, rem) : 0, hw, oneway, right) - base;
    }
    return yieldShift(role, Math.min(c.lane, lanes - 1), lanes, base + c.latOffset, hw, oneway, right);
  }

  /**
   * Křižovatka, kterou IZS projíždí (vyjíždí z ní), nebo první křižovatka na trase do 60 m a její vjezd; auta
   * z ostatních vjezdů před ní počkají.
   */
  private izsJunction(g: RoadGraph, c: AiCar, z: SirenSource): void {
    const start = c.forward ? g.d.edges.a[c.edge] : g.d.edges.b[c.edge];
    if (this.carDegree[start] >= 3 && c.s - c.len / 2 < this.nodeWidth[start] / 2 + 1) { z.node = start; return; }
    z.node = -1;
    let e = c.edge, f = c.forward, d = g.d.edges.len[c.edge] - c.s;
    for (let i = 0; d < 60; i++) {
      const n = this.endNode(g, e, f);
      if (this.carDegree[n] >= 3) { z.node = n; z.appE = e; z.appF = f; return; }
      if (i >= c.route.length) return;
      e = c.route[i].edge; f = c.route[i].forward; d += c.route[i].len;
    }
  }

  /**
   * MHD neblokuje IZS v křižovatce `node`: žádná tramvaj ani autobus v ní ani do 5 s. Auta hlídá obsazenost
   * křižovatky (boxStep, jako u všech aut), chodce přechody (vždy).
   */
  private transitClearAt(g: RoadGraph, node: number, trams: ReturnType<TramSource>): boolean {
    const half = this.nodeWidth[node] / 2;
    const nX = g.d.nodes.x[node], nZ = g.d.nodes.z[node];
    for (const t of trams) {
      const dx = nX - t.x, dz = nZ - t.z;
      if (Math.abs(dx) > 120 || Math.abs(dz) > 120) continue;
      const dc = Math.hypot(dx, dz);
      const vr = dc > 0.1 ? t.speed * (Math.sin(t.h) * dx + Math.cos(t.h) * dz) / dc : 0;
      if (transitThreat(Math.max(0, dc - t.length / 2), vr, half)) return false;
    }
    return true;
  }

  private sirenOff(): void {
    if (!this.sirenOn) return;
    this.sirenOn = false;
    this.ctx.audio.stopSiren();
  }

  /**
   * MHD neblokuje IZS za stopčárou nebo vjezdem: uzel na konci hrany (semafor bývá v OSM na samostatném uzlu před
   * křižovatkou) a první křižovatka na trase do 60 m.
   */
  private izsTransitClear(g: RoadGraph, node: number, z: SirenSource, trams: ReturnType<TramSource>): boolean {
    if (!this.transitClearAt(g, node, trams)) return false;
    const j = z.node;
    return j < 0 || j === node || this.transitClearAt(g, j, trams);
  }

  /** náhodný výjezd IZS jednou za 8–15 min (nejvýš jedno vozidlo); nepovedený pokus se zopakuje za 10 s */
  private emergencySchedule(g: RoadGraph): void {
    if (this.sirens.length || this.t < this.emergencyAt) return;
    const r = this.rnd();
    const kind: EmergencyKind = r < 0.5 ? 'ambulance' : r < 0.75 ? 'fire' : 'police';
    this.emergencyAt = this.t + (this.spawnEmergencyIn(g, kind) ? emergencyInterval(this.rnd()) : 10);
  }

  /** vozidlo IZS na náhodné hraně tertiary a širší 150–360 m od hráče, mimo záběr kamery zblízka */
  private spawnEmergencyIn(g: RoadGraph, kind: EmergencyKind): AiCar | null {
    const p = this.ctx.player.pos;
    const cands = g.edgesNear(p.x, p.z, SPAWN_MAX, (e) => this.aiEdge(g, e) && emergencyRoad(g.className(e)) && g.d.edges.len[e] >= 20);
    for (let tries = 0; tries < 12 && cands.length; tries++) {
      const e = cands[Math.floor(this.rnd() * cands.length)];
      const len = g.d.edges.len[e], fl = g.d.edges.flags[e];
      const forward = fl & EDGE.CAR_F && fl & EDGE.CAR_B ? this.rnd() < 0.5 : (fl & EDGE.CAR_F) !== 0;
      if (!this.live[this.laneKey(e, forward)]) continue;
      const s = 5 + this.rnd() * (len - 10);
      g.pointAt(e, forward ? s : len - s, this.pt);
      const d = Math.hypot(this.pt.x - p.x, this.pt.z - p.z);
      if (d < 150 || d > SPAWN_MAX || !this.tileLoaded(this.pt.x, this.pt.z)) continue;
      if (this.placeSeen(g, e, forward, s)) continue;
      if (this.cars.some((c) => g.d.tunnels?.get(e)?.tube===g.d.tunnels?.get(c.edge)?.tube && Math.hypot(c.x - this.pt.x, c.z - this.pt.z) < 14)) continue;
      return this.spawnEmergency(kind, { edge: e, forward, s });
    }
    return null;
  }

  /**
   * Vyšle vozidlo IZS (test i náhodný výjezd): na zadanou hranu, jinak na náhodnou silnici tertiary a širší kolem
   * hráče. Předchozí vozidlo IZS zmizí (nejvýš jedno). Vrací vozidlo, nebo null, když místo není.
   */
  spawnEmergency(kind: EmergencyKind = 'ambulance', at?: { edge: number; forward: boolean; s: number; v?: number }): AiCar | null {
    const g = this.graph;
    if (!g || !EMERGENCY_KINDS.includes(kind)) return null;
    if (!at) return this.spawnEmergencyIn(g, kind);
    if (at.edge === this.closedEdge || this.eventClosedEdges.has(at.edge) || this.incidents.closed.has(at.edge)) return null;
    const old = this.izsCar ? this.cars.indexOf(this.izsCar) : -1;
    // předchozí vůz na očích dojede bez majáků, jinak zmizí
    if (old >= 0) { if (this.seen(this.izsCar!)) { this.setLights(this.izsCar!, 'off'); this.retired.add(this.izsCar!); } else this.removeCar(old); }
    const lanes = this.lanesOf(g, at.edge);
    const speed = g.d.ways.speed[g.d.edges.way[at.edge]] / 3.6;
    const car = this.makeCar(g, EMERGENCY_SPECS[kind], at.edge, at.forward, at.s, at.v ?? speed * 0.8, lanes - 1, '#ffffff', IZS.drive);
    car.izs = kind;
    car.siren = newSiren(car);
    car.beacons = true;
    car.parkAt = Infinity;
    // rovnou vrátit trasu s preferencí širších silnic (makeCar ji plánoval jako běžnému autu)
    while (car.route.length) this.stepPool.push(car.route.pop()!);
    this.extendRoute(g, car);
    car.y = tunnelFloor(g.d, car.edge, car.forward, car.s, car.lat) ?? this.spawnGround(g, car.edge, car.x, car.z);
    this.izsCar = car;
    this.stats.emergencies++;
    return car;
  }

  /** vozidlo provozu se sirénou nejblíž kameře (zvuk, chodci) */
  get sirenCar(): AiCar | null {
    const cam = this.ctx.camera.position;
    let best: AiCar | null = null, bd = Infinity;
    for (const c of this.cars) {
      if (!c.siren || !c.izs) continue;
      const d = (c.x - cam.x) ** 2 + (c.z - cam.z) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /**
   * Siréna jedoucího vozidla IZS: hlasitost podle vzdálenosti od kamery, Doppler z radiální rychlosti vozidla
   * i kamery, strana podle natočení kamery. Bez vozidla (zánik) siréna utichne. HUD hláška jednou na vozidlo.
   */
  private updateSiren(dt: number): void {
    const a = this.ctx.audio, z = this.sirenCar;
    const cam = this.ctx.camera.position;
    const lx = this.lastCam.x, lz = this.lastCam.z;
    this.lastCam.copy(cam);
    if (!z) { this.sirenOff(); return; }
    const dx = z.x - cam.x, dz = z.z - cam.z, dy = z.y + 1.5 - cam.y;
    const d = Math.hypot(dx, dy, dz);
    const ux = dx / (d || 1), uz = dz / (d || 1);
    // radiální rychlosti: zdroj k posluchači (+ = přibližuje se), posluchač ke zdroji (z pohybu kamery, ne při skoku)
    const vSrc = -z.v * (Math.sin(z.h) * ux + Math.cos(z.h) * uz);
    const jump = Math.abs(cam.x - lx) + Math.abs(cam.z - lz) > 40 * Math.max(dt, 1e-3);
    const vLis = dt > 0 && !jump ? ((cam.x - lx) * ux + (cam.z - lz) * uz) / dt : 0;
    const fwd = this.tmpV.set(0, 0, -1).applyQuaternion(this.ctx.camera.quaternion);
    // vpravo od kamery = (−fz, fx) v rovině x–z (sever = −z)
    const pan = (ux * -fwd.z + uz * fwd.x) / Math.max(0.2, Math.hypot(fwd.x, fwd.z)) * 0.8;
    a.siren(z.izs!, sirenGain(d), dopplerFactor(vSrc, vLis), pan, this.t, z);
    this.sirenOn = true;
    const p = this.ctx.player.pos;
    if (this.izsNotified !== z.id && Math.hypot(z.x - p.x, z.z - p.z) < IZS.notify) {
      this.izsNotified = z.id;
      this.ctx.hud.notify(t('traffic.emergency'), 'info', 4000);
    }
  }

  // ---------- zastavení u okraje (taxi, dodávka) ----------

  /** vůz stojí u okraje (posunutý k obrubníku) */
  private parked(o: AiCar): boolean { return o.park === PARK.stopped || o.park === PARK.waiting; }

  /**
   * Překáží vozidlo `o` autu `c` v jízdě? Ve sdíleném pruhu ano (A2a); vůz stojící u okraje podle skutečné příčné
   * vzdálenosti, takže auto, které ho objíždí, se rozjede, jakmile je dost vlevo.
   */
  private sharesLane(c: AiCar, o: AiCar, lanes: number, extra = 0): boolean {
    // vůz zásahu odstavený uvnitř události: auta objíždějí celou událost
    if (o.job && this.parked(o) && this.incidents.list.some((i) => insideIncident(i, o.x, o.z))) return false;
    if (this.parked(o)) return Math.abs(o.lat - c.lat) < (o.spec.width + c.spec.width) / 2 + 0.3;
    return lanesShared(c, o, lanes, extra);
  }

  /** vzdálenost středu auta k místu zastavení po trase (NaN = místo už na trase není) */
  private parkDist(g: RoadGraph, c: AiCar): number {
    if (c.edge === c.parkEdge && c.forward === c.parkFwd) return c.parkS - c.s;
    let d = g.d.edges.len[c.edge] - c.s;
    for (const st of c.route) {
      if (st.edge === c.parkEdge && st.forward === c.parkFwd) return d + c.parkS;
      d += st.len;
    }
    return NaN;
  }

  /**
   * Stavový automat zastavení u pravého okraje: hledání místa (jen v pravém pruhu, bez řazení), příjezd s blinkrem
   * vpravo a posunem k obrubníku, stání 10–40 s, čekání na mezeru s blinkrem vlevo a zařazení zpět do pruhu.
   * mustLane = auto se musí řadit (zastavení se zruší).
   */
  private parkStep(g: RoadGraph, c: AiCar, dt: number, mustLane: number, lanes: number, lead: (d: number, v: number, why?: number) => void): void {
    switch (c.park) {
      case PARK.none: {
        c.parkAt = this.t + 3;
        if (mustLane || c.lane !== 0 || c.laneT < 1 || c.stunned > 0) return;
        if (!this.findParkSpot(g, c)) return;
        c.park = PARK.approach; c.parkSince = this.t;
        c.parkT = parkDuration(this.rnd(), lanes);
        this.stats.parks++;
        return;
      }
      case PARK.approach: {
        const d = this.parkDist(g, c);
        if (!(d > -3) || mustLane || c.lane !== 0 || this.t - c.parkSince > 40) { this.endPark(c, true); return; }
        // zastaví středem vozu na místě (dojezd IDM končí na minimální mezeře)
        lead(d + IDM.minGap, 0, HOLD.parked);
        if (c.v < 0.3 && d < 3.5) c.park = PARK.stopped;
        return;
      }
      case PARK.stopped:
        lead(0.05, 0, HOLD.parked);
        if ((c.parkT -= dt) <= 0) c.park = PARK.waiting;
        return;
      case PARK.waiting:
        lead(0.05, 0, HOLD.parked);
        if (this.t >= c.gapAt) { c.gapAt = this.t + 0.25; if (this.laneGap(g, c, c.lane, true)) c.park = PARK.merging; }
        return;
      case PARK.merging:
        if (c.latOffset < 0.05) this.endPark(c, false);
    }
  }

  private endPark(c: AiCar, cancelled: boolean): void {
    c.park = c.latOffset > 0.05 ? PARK.merging : PARK.none;
    if (c.park === PARK.none) c.latOffset = 0;
    c.parkAt = c.spec.kind === 'car' ? Infinity : this.t + parkInterval(this.rnd());
    if (cancelled) this.stats.parkCancels++;
  }

  /**
   * Najde místo zastavení na aktuální hraně nebo na hranách trasy do PARK_LOOK m (za brzdnou dráhou): mimo
   * křižovatky a zónu zákazu předjíždění před nimi, stopčáry, přechody, zastávky MHD, mosty, koleje a jiný stojící
   * vůz. Zapíše hranu, polohu a posun k okraji do auta.
   */
  private findParkSpot(g: RoadGraph, c: AiCar, minShift = 0): boolean {
    const need = c.len / 2 + Math.max(15, (c.v * c.v) / (2 * 2.5) + 8) + this.rnd() * 15;
    let e = c.edge, fwd = c.forward, base = -c.s; // base = vzdálenost začátku hrany od auta
    for (let i = -1; i < c.route.length; i++) {
      if (i >= 0) { base += g.d.edges.len[e]; e = c.route[i].edge; fwd = c.route[i].forward; }
      if (base > PARK_LOOK) break;
      const x = this.edgeSpot(g, c, e, fwd, i + 1, Math.max(0, need - base));
      if (x < 0) continue;
      const shift = this.kerbShift(g, e, fwd, g.d.edges.len[e] - x, c.spec.width);
      if (shift < minShift) continue;
      c.parkEdge = e; c.parkFwd = fwd; c.parkS = x; c.parkOff = shift;
      return true;
    }
    return false;
  }

  /** místo zastavení na hraně e (ve směru fwd); next = index kroku trasy za ní; from = nejbližší poloha středu */
  private edgeSpot(g: RoadGraph, c: AiCar, e: number, fwd: boolean, next: number, from: number): number {
    const d = g.d, w = d.edges.way[e], len = d.edges.len[e];
    if (len < 30 || !this.aiEdge(g, e) || !PARK_CLASSES.has(g.className(e))) return -1;
    if ((d.ways.flags[w] & (WAY.TRAM | WAY.BRIDGE | WAY.ROUNDABOUT)) || (d.edges.flags[e] & EDGE.BRIDGE)) return -1;
    const B = this.bans, max = B.length / 2;
    let nb = 0;
    const ban = (a: number, b: number) => { if (nb < max) { B[nb * 2] = a; B[nb * 2 + 1] = b; nb++; } };
    const start = fwd ? d.edges.a[e] : d.edges.b[e];
    ban(-1e9, this.carDegree[start] >= 3 ? this.nodeWidth[start] / 2 + 12 : 4);
    // konec: křižovatka (i za uzly stupně 2) a před ní zóna zákazu předjíždění, aby vůz šlo objet
    const R = c.route;
    let dEnd = 0, junc = next >= R.length;
    for (let i = next; i < R.length; i++) { if (R[i].junction) { junc = true; break; } dEnd += R[i].len; if (dEnd > 60) break; }
    ban(junc ? len + dEnd - OVERTAKE_NO_ZONE - 12 : len - 5, 1e9);
    for (const st of this.stopsByEdge.get(e) ?? NO_STOPS) {
      if (st.forward !== fwd) continue;
      const p = fwd ? st.s : len - st.s;
      ban(p - OVERTAKE_NO_ZONE - 10, p + 6);
    }
    for (const r of this.crossings?.byEdge.get(e) ?? []) {
      const p = fwd ? r.s : len - r.s;
      ban(p - CROSS_ZONE - 6, p + CROSS_ZONE + 6);
    }
    // jiný vůz, který tu zastavuje nebo stojí
    for (const o of this.cars) if (o !== c && o.park !== PARK.none && o.park !== PARK.merging && o.parkEdge === e && o.parkFwd === fwd) ban(o.parkS - 14, o.parkS + 14);
    const half = c.len / 2;
    for (let tries = 0; tries < 3; tries++) {
      const x = parkSpot(from, len - half, half, B, nb);
      if (x < 0) return -1;
      g.pointAt(e, fwd ? x : len - x, this.pt);
      if (!this.nearTransitStop(this.pt.x, this.pt.z, 30)) return x;
      ban(x - 30, x + 30);
    }
    return -1;
  }

  /** zastávka MHD blíž než r m */
  private nearTransitStop(x: number, z: number, r: number): boolean {
    for (const s of this.transitStops()) {
      const dx = s.x - x, dz = s.z - z;
      if (dx > -r && dx < r && dz > -r && dz < r && dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  /** odbočení vlevo: počká na vjezdu do křižovatky, dokud projíždí protijedoucí (rovně nebo vpravo) */
  private yieldLeft(g: RoadGraph, c: AiCar, node: number, rem: number, lead: (d: number, v: number, why?: number) => void): void {
    const half = this.nodeWidth[node] / 2;
    const d = rem - half - c.len / 2 - 0.5;
    // už je ve křižovatce nebo nezastaví: dojet
    if (d < -0.5 || (c.v > 3 && d < (c.v * c.v) / (2 * 5))) return;
    const myH = c.h; // do 35 m před uzlem ≈ směr konce hrany
    for (const o of this.inJunction.get(node)) {
      if (o === c || (o.edge === c.edge && o.forward === c.forward)) continue;
      if (this.endNode(g, o.edge, o.forward) !== node) continue; // vyjíždí: už křížení projel
      if (Math.abs(angleDelta(myH, o.h)) < 2.3) continue; // není protijedoucí
      const o0 = o.route.length ? o.route[0] : null;
      const oSide = o0 && o0.junction ? turnSide(o0.turn) : 0;
      // po dlouhém čekání stačí kratší mezera
      if (!oncomingThreat(g.d.edges.len[o.edge] - o.s, o.v, half, oSide, c.wait > 12 ? 2.5 : 4)) continue;
      lead(d, 0, HOLD.yield);
      this.stats.leftYields++;
      return;
    }
  }

  // ---------- kolize s hráčem ----------
  private collidePlayer(): void {
    const pl = this.ctx.player;
    const v = this.vehicles.current;
    const inVehicle = pl.mode === 'vehicle' && v && !v.spec.water && v.kind !== 'plane';
    if (pl.mode !== 'foot' && !inVehicle) return;
    const pr = inVehicle ? v!.spec.radius : 0.4;
    // osa kapsle hráčova vozidla: auta podle CarSpec, ostatní (kolo, koloběžka) krátká
    const pLen = inVehicle ? (v!.carSpec?.capsuleHalf ?? 0.4) : 0;
    const ph = inVehicle ? v!.heading : 0;
    for (const c of this.cars) {
      const dx0 = pl.pos.x - c.x, dz0 = pl.pos.z - c.z;
      if (dx0 * dx0 + dz0 * dz0 > 64) continue;
      if (Math.abs(pl.pos.y - c.y) > 2.5) continue;
      // kapsle auta (osa ± půl délky) vs. kapsle hráče
      const half = c.spec.capsuleHalf;
      const cfx = Math.sin(c.h), cfz = Math.cos(c.h);
      let best: { d: number; nx: number; nz: number } | null = null;
      for (const sp of pLen ? [-pLen, 0, pLen] : [0]) {
        const px = pl.pos.x + Math.sin(ph) * sp, pz = pl.pos.z + Math.cos(ph) * sp;
        const t = Math.max(-half, Math.min(half, (px - c.x) * cfx + (pz - c.z) * cfz));
        const qx = c.x + cfx * t, qz = c.z + cfz * t;
        const d = Math.hypot(px - qx, pz - qz);
        if (!best || d < best.d) best = { d, nx: (px - qx) / (d || 1), nz: (pz - qz) / (d || 1) };
      }
      const minD = c.spec.capsuleRadius + pr;
      if (!best || best.d >= minD) continue;
      const push = minD - best.d, own = inVehicle ? this.vehicles.physicalCar : null;
      if (own) {
        if (c.crash?.body.alive) continue; // dvě tělesa si střet vyřeší v enginu
        const w = own.body.linvel(), closing = (Math.sin(c.h) * c.v - w.x) * best.nx + (Math.cos(c.h) * c.v - w.z) * best.nz;
        if (closing >= CRASH_FROM && this.crashCar(c, closing)) {
          this.stats.crashes++;
          if (closing > 4) {
            this.vehicles.impact(v!, closing, 1, -best.nx, -best.nz);
            this.vehicles.damageTrafficCar(c, closing, best.nx, best.nz);
            this.ctx.audio.crash();
            this.ctx.hud.notify(t(closing > 12 ? 'traffic.crash' : 'traffic.bump'), 'bad', 1800);
          }
          if (this.t - c.honkAt > 3) { c.honkAt = this.t; this.honk(c); }
          continue;
        }
      }
      if (inVehicle) {
        const veh = v!;
        const rel = Math.abs(veh.speed - c.v * Math.cos(angleDelta(c.h, veh.heading)));
        veh.pos.x += best.nx * push; veh.pos.z += best.nz * push;
        pl.pos.x = veh.pos.x; pl.pos.z = veh.pos.z;
        if (rel > 4) {
          this.vehicles.impact(veh, rel, 1, -best.nx, -best.nz);
          this.vehicles.damageTrafficCar(c, rel, best.nx, best.nz);
          veh.speed *= 0.35;
          c.v = 0; c.stunned = Math.max(c.stunned, 3); // vrak zůstane stát
          this.stats.crashes++;
          this.ctx.audio.crash();
          this.ctx.hud.notify(t(rel > 12 ? 'traffic.crash' : 'traffic.bump'), 'bad', 1800);
          if (this.t - c.honkAt > 3) { c.honkAt = this.t; this.honk(c); }
        } else veh.speed *= 0.9;
      } else {
        pl.pos.x += best.nx * push; pl.pos.z += best.nz * push;
      }
    }
  }

  /** krátké zatroubení (syntetizované, hlasitost efektů, útlum vzdáleností) */
  honk(c: AiCar): void {
    this.stats.honks++;
    const a = this.ctx.audio;
    const ac = a.context;
    if (!ac || a.muted) return;
    const d = Math.hypot(c.x - this.ctx.player.pos.x, c.z - this.ctx.player.pos.z);
    const vol = 0.12 * a.volumes.effects / (1 + d / 12);
    if (vol < 0.003) return;
    const t = ac.currentTime;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.setValueAtTime(vol, t + 0.35);
    g.gain.linearRampToValueAtTime(0, t + 0.42);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    for (const f of [392, 494]) {
      const o = ac.createOscillator();
      o.type = 'square'; o.frequency.value = f + (c.id % 5) * 6;
      o.connect(lp);
      o.start(t); o.stop(t + 0.45);
    }
    lp.connect(g).connect(soundOut(ac, 'vehicles'));
  }

  // ---------- vykreslení ----------
  private render(focus: Pick<THREE.Vector3, 'x' | 'z'> = this.ctx.player.pos, titlePanorama = false): void {
    const cam = this.ctx.camera.position;
    // světlomety a zadní světla v noci a v mlze
    // z letadla vždy hrubý model aut (LOD1)
    const aerial = titlePanorama || this.vehicles.current?.kind === 'plane';
    let draw = this.cars;
    const d = this.graph?.d;
    if (d?.tunnels) {
      draw = this.visibleCars;
      draw.length = 0;
      for (const c of this.cars) {
        const p = d.tunnels.get(c.edge);
        if (p && p.tube !== this.ctx.player.bore?.id) {
          const s = p.s0 + (c.forward ? c.s : d.edges.len[c.edge] - c.s);
          if (Math.min(s, this.tubeLength.get(p.tube)! - s) > 24) continue;
        }
        draw.push(c);
      }
    }
    this.view.writeCars(draw, cam.x, cam.z, vehicleLights(this.night(), this.weather() === 'fog'), this.t, cam.y, aerial,
      titlePanorama ? 900 : undefined);
    const g = this.graph;
    if (!g) return;
    const p = focus;
    const now = performance.now();
    if (now - this.nearAt > 700) {
      this.nearAt = now;
      const near = this.stops.filter((s) => Math.abs(s.x - p.x) < 260 && Math.abs(s.z - p.z) < 260 && this.tileLoaded(s.x, s.z));
      const ground = (x: number, z: number) => this.ctx.collision.groundAt(x, z, 1e9).y;
      this.localStops = near;
      const inPortal = (x: number, z: number) => !!g.d.tunnels?.size && this.ctx.terrain.isPortalCut(x, z);
      const fit = signFit(g, this.ctx.world.tramClear, undefined, this.ctx.collision);
      this.view.placeSignals(near, ground, (s) => {
        const q = signalPole(s, fit, onBridge(g.d, s.edge));
        if (!q) return null;
        const y = roadSignHeight(g.d, s, q, this.ctx.collision, ground(q.x, q.z), inPortal(q.x, q.z));
        return y === null ? null : { ...q, y };
      });
      // chodecké semafory: semaforové přechody do 160 m (hlavu se sloupkem kreslí StreetSigns)
      const peds: (PedSignalPose & { y?: number })[] = [];
      for (const c of this.crossings?.near(p.x, p.z, 160) ?? []) {
        if (c.ctrl < 0 || !crossingSigned(g.d, c)) continue;
        const road = crossingRoad(g.d, c);
        for (const q of this.pedPosts ? pedSignalPoses(c) : pedSignalPoses(c, fit, onBridge(g.d, road.edge))) {
          const y = this.pedPosts ? undefined : roadSignHeight(g.d, road, q, this.ctx.collision,
            this.ctx.collision.standAt(q.x, q.z), inPortal(q.x, q.z));
          if (y !== null) peds.push({ ...q, y, ctrl: c.ctrl, group: c.group, node: c.node });
        }
      }
      const posts = this.pedPosts?.(p.x, p.z, 175);
      this.view.placePedSignals(posts ? onPosts(peds, posts) : peds, (x, z) => this.ctx.collision.standAt(x, z));
    }
    this.view.writeLamps(this.colorOf, this.pedSignalState);
  }

  /** uzly se stopčárou semaforu (tam se přednost značkami neurčuje) */
  get signalStops(): readonly SignalStop[] { return this.stops; }
  get signalNodes(): number[] { return this.stops.map((s) => s.node); }

  /** počet aut ve hře (pro ladění) */
  get count(): number { return this.cars.length; }

  /** stopčára nejbližší k bodu (testy) */
  nearestStop(x: number, z: number): SignalStop | null {
    let best: SignalStop | null = null, bd = Infinity;
    for (const s of this.stops) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  /** testovací pomůcka: postaví auto na hranu (např. před stopčáru) do pruhu `lane` */
  spawnAt(edge: number, forward: boolean, s: number, v = 8, lane = 0, kind: CarKind | CarBody = 'car'): AiCar | null {
    const g = this.graph;
    if (!g || edge === this.closedEdge || this.eventClosedEdges.has(edge)) return null;
    const car = this.makeCar(g, kind in CAR_SPECS ? CAR_SPECS[kind as CarKind] : BODY_SPECS[kind as CarBody], edge, forward, s, v, Math.min(lane, this.lanesOf(g, edge) - 1), '#2980b9');
    car.y = tunnelFloor(g.d, car.edge, car.forward, car.s, car.lat) ?? this.spawnGround(g, car.edge, car.x, car.z);
    return car;
  }

  /** Znamení hlídky: stejný výběr bezpečné krajnice a stejný příjezd jako při zastavení taxi. */
  signalInspection(c: AiCar): boolean {
    if (!this.graph || !this.cars.includes(c) || c.izs || c.park !== PARK.none ||
        c.lane !== 0 || c.laneT < 1 || c.stunned > 0 || !this.findParkSpot(this.graph, c, 0.25)) return false;
    c.park = PARK.approach;
    c.parkSince = this.t;
    c.parkT = Infinity;
    this.stats.parks++;
    return true;
  }

  /** Start a refusal-to-stop scenario without replacing the road-graph vehicle. */
  beginPursuit(c: AiCar): boolean {
    if (!this.graph || !this.cars.includes(c) || c.izs || c.park !== PARK.none || c.pursuit || c.stunned > 0) return false;
    c.pursuit = true;
    c.pursuitBackupAt = 0;
    c.parkAt = Infinity;
    return true;
  }

  /** Ask the fleeing driver to stop; parking is only accepted when a safe roadside place exists. */
  requestPursuitStop(c: AiCar): boolean {
    return !!this.graph && this.cars.includes(c) && c.pursuit && this.pursuitPullOver(this.graph, c);
  }

  /** Coordinate a second patrol. It will seek the next available safe pull-over after a short radio delay. */
  requestPursuitBackup(c: AiCar): boolean {
    if (!this.graph || !this.cars.includes(c) || !c.pursuit || c.pursuitBackupAt > 0 || c.park !== PARK.none) return false;
    c.pursuitBackupAt = this.t + PURSUIT_BACKUP_DELAY;
    return true;
  }

  /** End pursuit ownership; a successful stop remains parked for the existing identity check. */
  releasePursuit(c: AiCar, keepStopped = false): void {
    c.pursuit = false;
    c.pursuitBackupAt = 0;
    if (c.parkT === Infinity && !keepStopped) this.releaseInspection(c);
    else if (!keepStopped && c.park === PARK.none) c.parkAt = c.spec.kind === 'car' ? Infinity : this.t + parkInterval(this.rnd());
  }

  private pursuitPullOver(g: RoadGraph, c: AiCar): boolean {
    if (c.park !== PARK.none) return c.park === PARK.approach || c.park === PARK.stopped;
    if (!this.findParkSpot(g, c, 0.25)) return false;
    c.park = PARK.approach;
    c.parkSince = this.t;
    c.parkT = Infinity;
    this.stats.parks++;
    return true;
  }

  releaseInspection(c: AiCar): void {
    if (c.parkT !== Infinity) return;
    c.parkT = 0;
    if (c.park === PARK.approach) this.endPark(c, true);
    // Stojící vůz s nulovým časem nejprve počká na mezeru.
  }

  /** testovací pomůcka: taxi nebo dodávka hned hledá místo k zastavení u okraje (místo náhodného odstupu) */
  requestStop(c: AiCar): void { if (c.spec.kind !== 'car' && !c.izs && c.park === PARK.none) c.parkAt = this.t; }

  /** posun stopčáry od uzlu (pro testy) */
  stopOffsetAt(node: number): number { return stopOffset(this.carDegree[node], this.nodeWidth[node], ((this.graph?.d.nodes.flags[node] ?? 0) & NODE.CROSSING) !== 0); }
}
