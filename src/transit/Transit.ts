import { departureBadge, LinkedNight, nightConnections, stopDepartureWait, StopDepartures, stopStatus } from '../ui/stopDepartures';
import { across, inPrubezna } from '../world/prubezna';
import type { DryRoom } from '../city/dryRoom';
import { wakeBob } from '../city/wind';
import { compactFallbackInstances } from '../core/multiDrawFallback';
import { commuterCar, commuterFamily, type CommuterFamily } from './commuterTrain';
import { applyLampLight } from '../world/lampLight';
import { RepaintTexture } from '../render/repaintTexture';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { SignalJunctionTarget } from '../roads/Traffic';
import { policeVehicleMayProceed, type PoliceTrafficControl } from '../roads/trafficLogic';
import type { RailStation, TransitRoute, TransitVariant } from '../data/types';
import { Polyline, angleDiff, clamp, formatKc, mulberry32 } from '../core/util';
import { holidayNightEvery } from './holidayService';
import { NIGHT_HUB, firstCall, fmtTime, isNightRoute, lineRunning, routeStatus, waitFor } from './schedule';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ColorBatch } from '../world/colorBatch';
import type { RideCabin } from './CabinPeople';
import { dryCars, RIDER_EYE, RIDER_LEAN, rideGeometry, rideSeat, rideSeats, rideSpec, riderSpot, type RideKind } from './rideCabin';
import { DRY_BAYS, applyCabinLight, BUS_COLORS, cabinLight, busGeometry, articulatedBus, articulatedRoadGeometry, busColorFor, ferryGeometry, FUNICULAR, funicularBay, funicularChassisGeometry, funicularDoorGeometry, funicularGeometry, funicularWindowGeometry, historicTramGeometry, HISTORIC_TRAM, orientedBox, trainCarGeometry, tramGeometry, articulatedTramLods, tramForTrip, trolleybusGeometry, trolleyBoomGeometry, trolleyBoomMatrix, TROLLEY_BOOM, vcMat, TRAIN_CAR, TRAIN_GAP, TRAIN_CARS, TRAM_TYPES, SIGN_POS, type Lod, type TramKind, type TramType } from './models';
import type { BeamSource } from '../vehicles/beams';
import { bodyLamps, heldCone, lampBeam, type LampSpots } from './transitLamps';
import type { LampStyle } from '../city/lampLayout';
import { ultraMode } from '../render/ultraMode';
import type { UltraTransit } from './UltraTransit';
import { LOD_DIST, lodScale } from '../world/viewLod';
import { onLanguageChange, t } from '../i18n';
import { modeRules } from '../core/gameMode';
import { onRoad, STOP_POLE_R } from './tramClearance';
import { arrivalHeight } from './arrivalHeight';
import { lowDecks } from './lowDecks';
import { busTunnels, tunnelVeil } from './busTunnels';
import { RIDE_DEPTH, RideTunnel } from './rideTunnel';
import { roadDecksNear, trainFloor } from './trainFloor';
import { STOP_SIDE, consistPose, offsetPolyline, rightOf } from './trackGeom';
import { trainTrack } from './railPaths';
import { bareBridgeTracks, type RailChord } from './bridgeTracks';
import { onSlopeTrack, slopeTrackHeight } from './trackOnSlope';
import { VytonBridge, vytonZone, type Zone } from './vytonTrains';
import { negrelliDeck } from '../world/negrelliViaduct';
import { CANOPY_LAMP, inRailYard, platformFloor, RAIL_YARDS } from '../roads/railYards';
import { RAIL_OFFSET_DEFAULT } from './railOffset.mjs';
import { stefanikApproaches } from '../world/stefanikApproaches';
import { TramOverhead } from './tramOverhead';
import { TROLLEY, boomRanges, boomLift, boomSwing, armHeight, wireLift, wireStations } from './trolleyWires';
import { seatSections, TRAM_SEATS, type SeatPlan } from './tramSeat';
import { carrySign, endMatrix, JOINT, RIDE_JOINT, seatOf, splitBody, TramSeat } from './tramSections';
import { ARTIC_FRONT_MID, ARTIC_JOINT, ARTIC_REAR_MID, ROAD_SEAT_FADE, ROAD_SEAT_REACH, fadeRoadSeat, roadSeat, roadUsesSections, seatRoad, type RoadSeat } from './roadSeat';
import { Cruises } from './Cruises';
import { StopProps } from './stopProps';
import { FERRY_CLEARANCE, ferryDepartures, ferryShape } from './ferryDuty';
import { TRANSIT_EXIT_RADIUS, transitBoreAt, transitShoreExit, transitVehicleExit, transitWalkExit } from './transitExit';
import type { RiverLocks } from '../world/RiverLocks';
import type { Bore } from '../roads/tunnels';
import { SMICHOV_APPROACH } from '../world/lockSites';
import { inUjezdCut } from '../world/ujezdCut';
import { applySnow } from '../world/surfaceWeather';
import { buildHistoric41Line } from './historicTramRoute';
import { releaseGeometryAfterUpload } from '../render/releaseBatch';
import {
  HISTORIC_41_FARE, HISTORIC_41_RUN_SECONDS, HISTORIC_41_STOPS,
  line41DayForMode, line41DeparturePrecision, line41DeparturesAtStop,
  line41Position, line41TripAt, line41WinterBreak,
} from './historicTramSchedule';
import { DECEL, drive, DWELL, shouldHoldTramDoors, stopsAlong, TRAM_HOLD_DIST, TRAM_HOLD_EXTRA_SECONDS, type CarKind } from './transitMotion';
import { roadBoxes, roadTrack } from './laneShift';
import { tramTrack } from './tramTrack';
import { seenByCamera } from '../core/inView';
import { closedAt, closureStop, EventClosure, shiftEnd } from './eventClosure';
import { stopShut } from './openService';
import { tramPole } from './stopStand';
import { stopLevel } from './stopLevel';
import { TransitSpacing, type Spaced } from './transitSpacing';
import { FunicularPlatform, funicularPose, PLATFORM_SIDES, PLATFORM_SITES, platformExit, platformGround, type FunicularPose } from './funicularPlatforms';
import { FunicularCut } from './funicularCut';
import { FunicularProfile } from './funicularProfile';
import { bridgeArea, FunicularBridge, platformSpan } from './funicularBridge';
import { bankMaterial, funicularShape, PetrinCut } from './petrinCutBanks';
import { brickWall, FunicularCutWalls } from './funicularCutWalls';
import { createFunicularExitSigns, FunicularHall, HALLS } from './funicularHalls';
import { crownInTrack, signSpot, trackBed, TRACK_STAIRS_CLEAR, type TrackPoint } from './funicularTrack';
import { FUNICULAR_DOCK, funicularCentre, funicularPassingOffset, funicularService, FUNICULAR_RAIL, FUNICULAR_ROUTE_METRES } from './funicularDutyLogic';
import { seifertovaArea } from '../world/seifertovaViaduct';
import { noveSpojeniArea, noveSpojeniLevel } from '../world/noveSpojeniViaduct';

/** vlak bez posunu po úsecích z pipeline: osa koleje 2 m vpravo od GTFS shape (dvoukolejná trať, #101) */
const RAIL_OFFSET = RAIL_OFFSET_DEFAULT;
const IN_SIGHT = 150;
const STOP_INFO_RADIUS = 5;
/** první vteřiny, kdy se ulice plní (s); jak blízko hráče vůz nezmizí ani za zády (m); jak daleko se ruší vůz, ze kterého hráč vystoupil (m) */
const FILL = 3, BESIDE = 30, LEFT = 300;
/** vozy mimo dohled (nenakreslené) se posouvají jen každý FAR_EVERY. snímek, s nasčítaným časem */
const FAR_EVERY = 4;
/** levné odmítnutí vzdáleného bodu před `Math.hypot`: zastávek jsou stovky a ptáme se každý snímek */
const beyond = (a: { x: number; z: number }, p: { x: number; z: number }, r: number): boolean => Math.abs(a.x - p.x) > r || Math.abs(a.z - p.z) > r;
/** jak dlouho začátek trasy v záběru počká na to, až se hráč odvrátí (s) */
const START_WAIT = 30;

/** Výchozí zastávka: u běžné linky začátek trasy, u linky 41 až za nájezdem. */
export function watchedStartS(stopS0: number | undefined): number {
  return stopS0 !== undefined && stopS0 > 1 ? stopS0 : 0;
}

/** Sledovaný vůz na výchozí zastávce smí po START_WAIT přijet i v záběru. */
export function watchedStartReleased(s: number, startS: number, watchedFor: number, nearStart: boolean, startWait = START_WAIT): boolean {
  const atStart = startS > 1 ? Math.abs(s - startS) < 1 : s < 1;
  return atStart && watchedFor > startWait && nearStart;
}

export type { CarKind } from './transitMotion';
/** vůz MHD pro provoz aut a chodce (roadBodies): střed a směr soupravy, kolej s čelem, zbývající stání (s) */
export interface RoadBody { id: string; driver?: boolean; x: number; y?: number; z: number; h: number; speed: number; length: number; kind: CarKind; track: Polyline; front: number; dwell: number }

export interface Line {
  route: TransitRoute;
  variant: TransitVariant;
  poly: Polyline;
  /** posunutá polyline (pravá kolej) */
  track: Polyline;
  stopS: number[];
  /** autobus a trolejbus: přejezdy přes koleje [od, do, …] */
  boxes?: number[];
  /** úseky trasy vlaku v tunelu [od, do] */
  tunnels?: [number, number][];
  /** trolejbus: úseky trasy [od, do, …] pod trolejí, jinde jede na baterii */
  booms?: number[];
  /** Seasonal historic circuit 41; not a GTFS service. */
  historic?: boolean;
}

export interface Car {
  /** řídí ho hráč ve službě řidiče */
  driven?: boolean;
  line: Line;
  s: number;
  speed: number;
  /** jízdní páka řízené tramvaje: 1 = plný tah, −1 = plná brzda */
  lever?: number;
  /** hráč řídí z kabiny: přední článek má v noci zhasnuté světlo, aby byla vidět trať */
  cabView?: boolean;
  dwell: number;
  /** Tramvaj na této zastávce už jednou podržela dveře (zabrání opakovanému prodloužení). */
  heldStop?: boolean;
  /** Zbývající část extra podržení dveří (s), kterou lze zrušit při příjezdu dalšího vozu. */
  heldExtra?: number;
  /** index další zastávky */
  next: number;
  mesh: THREE.Object3D;
  stoppedAt: number;
  /** Boční vedení hráčova silničního vozu v pruhu (metry doprava). */
  lateral?: number;
  kind: CarKind;
  /** celková délka soupravy (m) */
  length: number;
  /** délka jednoho vozu a mezera mezi vozy (souprava = mesh + extra) */
  partLen: number;
  gap: number;
  /** typ tramvaje (jen tramvaje) */
  tram?: TramKind;
  y: number;
  /** výška `y` navazuje na předchozí zobrazenou polohu; po skrytí se dohledá znovu */
  placed?: boolean;
  /** čas, o který se vůz mimo dohled ještě neposunul (s) */
  lag?: number;
  /** další vozy soupravy (vlak, dvojice krátkých tramvají), pozice podél koleje za čelem */
  extra?: THREE.Object3D[];
  /** dočasný vůz pro jízdu hráče; po výstupu jede dál a zmizí, až když ho není vidět */
  temp?: boolean;
  /** automatický výstup v zastávce s tímto indexem */
  exitAt?: number;
  /** Separate motor-car and trailer lengths for the historic consist. */
  partLengths?: number[];
  /** Historic route 41 uses the 2026 timetable and a separate non-PID fare. */
  historic?: boolean;
  historicRunStart?: number;
  /** po skoku času s hráčem uvnitř se výstup zkouší, dokud se nepodaří (opakované pokusy jsou tiché) */
  mustExit?: boolean;
  exitWarned?: boolean;
  /** doba od odjezdu z konečné a interval vozu: krátká linka na konečné čeká na další odjezd (s) */
  since?: number;
  cycle?: number;
  /** za jak dlouho se znovu podívá, jestli má na trase volno (s) */
  retry?: number;
  /** jak dlouho už čeká, až se začátek trasy přestane hráč dívat (s) */
  watchedFor?: number;
  /** zpoždění historické linky 41 za vozem před ní (s) */
  late?: number;
  /** vůz je v silničním tunelu bez modelu nebo se u něj schoval hráči z očí */
  veiled?: boolean;
  /** modelový počet lidí v kabině lanovky (DPP živou obsazenost nezveřejňuje) */
  passengers?: number;
}

const FUNICULAR_DOORS = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });
const FUNICULAR_HEAD = new THREE.MeshBasicMaterial({ color: '#fff2ce' });
const FUNICULAR_TAIL = new THREE.MeshBasicMaterial({ color: '#a91812' });

const KIND_OF: Record<string, CarKind> = { tram: 'tram', funicular: 'funicular', bus: 'bus', trolleybus: 'trolleybus', ferry: 'ferry', rail: 'train' };
const VIEW: Record<CarKind, number> = { tram: 1000, funicular: 1000, bus: 600, trolleybus: 700, ferry: 900, train: 1500 };
/** druh vozidla v aktuálním jazyce (cs ve 4. pádě pro „Nastoupit na …“) */
const what = (k: CarKind): string => t(`transit.what.${k}`);

/** karoserie ve dvou úrovních detailu */
interface BodyGeo { lod0: THREE.BufferGeometry; lod1: THREE.BufferGeometry; far?: THREE.BufferGeometry }
const lodPair = (make: (lod: Lod) => THREE.BufferGeometry): BodyGeo => ({ lod0: make(0), lod1: make(1) });
const trainPair = (kind: 'head' | 'mid' | 'tail') => lodPair(l => trainCarGeometry(kind, l));

/** do této vzdálenosti od kamery (m) stojí tramvaj na podvozcích a láme se v kloubech; dál stačí střed vozu na trase */
const SEAT_REACH = 300;

const inRanges = (r: [number, number][] | undefined, s: number) => !!r && r.some(([a, b]) => s >= a && s <= b);

/** co už je na místě postavené: koleje a nástupiště sdílených úseků se kreslí jednou */
const SeenKind = { tram: 0, train: 1, platform: 2 } as const;
type SeenKind = typeof SeenKind[keyof typeof SeenKind];

/** Tramvaje, trolejbusy, autobusy, vlaky a přívozy po trasách z GTFS, lanovka na Petřín, zastávky, nástup a jízda. */
/** jak daleko zpět se hledá stejný vrchol: navazující dílek pásu ho má nejvýš o dva trojúhelníky dřív */
const RECENT = 8;

/** Další zastávky spojů odjíždějících ze zastávky v pořadí bez duplicit. */
export function stopDirection(calls: readonly { line: Pick<Line, 'variant'>; i: number }[]): string[] {
  const dirs: string[] = [];
  for (const { line, i } of calls) {
    const next = line.variant.stops[i + 1]?.name;
    if (next && !dirs.includes(next)) dirs.push(next);
  }
  return dirs;
}

/**
 * Dlaždice kolejových pásů v úsporném zápisu (24 B na vrchol místo 36): normála v Int8, barva v Uint16. Obě mají čtyři
 * složky, aby byl krok násobkem čtyř (ANGLE na Metalu jiné kroky převádí do další kopie); alfa je 1. Shodné vrcholy
 * sousedních trojúhelníků jsou uložené jednou a trojúhelníky na ně ukazují indexem: karta kreslí totéž v polovině paměti.
 */
export function trackGeometry(b: { pos: number[]; nor: number[]; col: number[] }): THREE.BufferGeometry {
  const { pos, nor, col } = b, n = pos.length / 3;
  const position = new Float32Array(n * 3), normal = new Int8Array(n * 4), color = new Uint16Array(n * 4), index = new Uint32Array(n);
  let count = 0;
  for (let i = 0, v = 0; i < n; i++, v += 3) {
    const x = Math.fround(pos[v]), y = Math.fround(pos[v + 1]), z = Math.fround(pos[v + 2]);
    const r = Math.round(col[v] * 65535), gr = Math.round(col[v + 1] * 65535), bl = Math.round(col[v + 2] * 65535);
    const nx = Math.round(nor[v] * 127), ny = Math.round(nor[v + 1] * 127), nz = Math.round(nor[v + 2] * 127);
    let same = -1;
    for (let j = count - 1, end = Math.max(0, count - RECENT); j >= end; j--) {
      const p = j * 3, q = j * 4;
      if (position[p + 2] === z && position[p] === x && position[p + 1] === y && color[q] === r && color[q + 1] === gr && color[q + 2] === bl &&
          normal[q] === nx && normal[q + 1] === ny && normal[q + 2] === nz) { same = j; break; }
    }
    if (same >= 0) { index[i] = same; continue; }
    const p = count * 3, q = count * 4;
    position[p] = x; position[p + 1] = y; position[p + 2] = z;
    color[q] = r; color[q + 1] = gr; color[q + 2] = bl; color[q + 3] = 65535;
    normal[q] = nx; normal[q + 1] = ny; normal[q + 2] = nz;
    index[i] = count++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position.slice(0, count * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal.slice(0, count * 4), 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(color.slice(0, count * 4), 4, true));
  g.setIndex(new THREE.BufferAttribute(count > 65535 ? index : new Uint16Array(index), 1));
  g.computeBoundingSphere();
  return g;
}

/** stav sběračů trolejbusu pro kreslení */
interface Boom { lift: number; track: Polyline; tail: number }

export class Transit {
  private readonly departures = new StopDepartures();
  private readonly linkedNight = new LinkedNight();
  readonly group = new THREE.Group();
  readonly overhead: TramOverhead;
  readonly cruises: Cruises;
  readonly lines: Line[] = [];
  readonly historicLine: Line;
  readonly cars: Car[] = [];
  /** odstupy vozů na společných zastávkách, souběhu linek a kříženích */
  readonly spacing = new TransitSpacing<Spaced>();
  private readonly vytonBridge = new VytonBridge<Car>((car) => this.spacing.has(car));
  private prevPlayerPos: { x: number; z: number } | null = null;
  private readonly vytonZones = new WeakMap<Polyline, Zone | null>();
  /** uzavírka trati závodu: linky končí na poslední zastávce před ní */
  readonly closure = new EventClosure();
  /** odkud se hráč dívá: v dohledu vozy skrz sebe nikdy neprojedou */
  private readonly focus = { x: 0, z: 0 };
  private ghostBody: Spaced | null = null;
  /** Police instructions override traffic lights for road vehicles; attached after RoadSystem exists. */
  policeControl: () => PoliceTrafficControl | null = () => null;
  terminalJunction: () => SignalJunctionTarget | null = () => null;
  terminalMayProceed: (heading: number, gap: number, speed: number, deceleration: number) => boolean = () => true;
  private terminalTrackPlans = new WeakMap<Polyline, { junction: SignalJunctionTarget; s: number; distance: number; heading: number }>();
  private policeTrackPlans = new WeakMap<Polyline, { revision: number; s: number; distance: number; heading: number }>();
  wakeAt = (_x: number, _z: number) => 0;
  riding: Car | null = null;

  guideTram: () => boolean = () => false;

  /** Dveře jsou otevřené dost dlouho na nabídku výstupu. */
  canGetOff(car: Car): boolean {
    return car.dwell > 0.3;
  }

  /** Jen zbývající zastávky aktuálního spoje, včetně konce před uzavírkou. */
  willServeStop(car: Car, name: string, matches?: (index: number) => boolean): boolean {
    const { track, stopS, variant } = car.line;
    if (this.closure.active) this.closure.prepare(track);
    const end = shiftEnd(this.closure.ranges(track), stopS, car.s)?.last ?? stopS.length - 1;
    for (let i = car.next; i <= end; i++) {
      if (variant.stops[i]?.name === name && (!matches || matches(i))) return true;
    }
    return false;
  }

  /** Stejná podmínka pro tlačítko cestujícího a klávesu Tab. */
  get canSkipStop(): boolean {
    const car = this.riding;
    return !!car && !(car.kind === 'tram' && this.guideTram()) && car.dwell <= 0 && car.next < car.line.stopS.length;
  }

  workingFerry: Car | null = null;
  /** dvojice vozů na směně obsluhy; běžná simulace je po dobu směny nepřepisuje */
  workingFunicular: readonly [Car, Car] | null = null;
  /** zastávky pro mapu */
  /** zastávky pro mapu a navigaci: sloupek u pravého okraje vozu (h = směr jízdy první linky, přívoz 0) */
  readonly stops: { name: string; x: number; z: number; h: number; lines: Set<string>; mode: string; /** u mostu výška plochy, po které linka jede */ level?: number; /** trasy a pořadí zastávky na nich (odjezdy na označníku) */ calls: { line: Line; i: number }[] }[] = [];
  /** označníky zastávek (kreslí je StreetFurniture) */
  stopProps!: StopProps;
  /** přístaviště přívozů (informace o provozu a sezóně) */
  readonly ferryStops: { route: TransitRoute; name: string; x: number; z: number }[] = [];
  /** body nádraží pro odjezdovou tabuli (stanice + nástupiště) */
  readonly railPoints: { st: RailStation; x: number; z: number }[] = [];
  /** zastávky nočních tramvají (tabule odjezdů) */
  readonly nightStops: { name: string; x: number; z: number }[] = [];
  private tramGeos: Record<TramKind, BodyGeo> = {
    modern: articulatedTramLods('modern'), kt8: articulatedTramLods('kt8'), short: lodPair(l => tramGeometry('short', l)),
  };
  /** plný model článkové tramvaje (minihra řidič tramvaje) */
  get tramGeo(): THREE.BufferGeometry { return this.tramGeos.modern.lod0; }
  private funiGeo = lodPair(funicularGeometry);
  /** střed stojícího vozu na začátku trati a jeho vzdálenost od jejího konce (m), viz `funicularStations` */
  readonly funicularDock = new Map<Polyline, [dock: number, end: number]>();
  /** svítidla nad nástupišti lanovky (`StreetLamps.addFixed`) */
  readonly funicularLamps: { x: number; y: number; z: number; yaw: number; style: LampStyle; head: number; power: number }[] = [];
  private readonly halls: FunicularHall[] = [];
  /** zářez u Újezdu: kolej a stanice leží pod úrovní ulice (funicularCut.ts), terén se tam nekreslí (world/ujezdCut.ts) */
  private funicularCut?: FunicularCut;
  private cutWalls?: FunicularCutWalls;
  /** zářez pod lávkou u Hladové zdi (petrinCutBanks.ts) */
  private petrinCut?: PetrinCut;
  /** výška trati nad zářezem u Újezdu a most u Nebozízku (funicularProfile.ts) */
  private funicularProfile?: FunicularProfile;
  /** poloha vozu stojícího ve stanici lanovky a osa její trati */
  private readonly funicularPoses = new Map<string, FunicularPose>();
  private readonly funicularSides = new Map<string, FunicularPlatform[]>();
  private funicularTrack: Polyline | null = null;
  private ferryGeo = lodPair(ferryGeometry);
  private lockBoat?: THREE.Object3D;
  private lockTrack?: Polyline;
  riverLocks?: RiverLocks;
  private trainGeos = { head: trainPair('head'), mid: trainPair('mid'), tail: trainPair('tail') };
  private commuterGeos = { doubleDeck: this.commuterSet('doubleDeck'), singleDeck: this.commuterSet('singleDeck') };
  private commuterSet(family: CommuterFamily) {
    return {
      head: lodPair(l => commuterCar(family, 'head', l)),
      mid: lodPair(l => commuterCar(family, 'mid', l)),
      tail: lodPair(l => commuterCar(family, 'tail', l)),
    };
  }
  private busGeos = new Map<string, BodyGeo>();
  private trolleyGeo = lodPair((l) => trolleybusGeometry(l, null));
  private boomUpGeo = trolleyBoomGeometry();
  private boomDownGeo = trolleyBoomGeometry(false);
  private readonly boomAt = new THREE.Matrix4();
  private readonly boomTurn = new THREE.Matrix4();
  private readonly boomBase = new THREE.Vector3();
  private historicMotorGeo = lodPair(l => historicTramGeometry('motor', l));
  private historicTrailerGeo = lodPair(l => historicTramGeometry('trailer', l));
  private signs: LineSignAtlas;
  private rnd = mulberry32(99);
  private inspected = false;
  private statusTimer = 0;
  /** Přepínač božského režimu: statické koleje zůstávají, soupravy a nástupy se vypnou. */
  enabled = true;
  private lineOn = new Map<Line, boolean>();
  /** tramvaj řízená hráčem (minihra): okolní vozy téže varianty v okolí se skryjí */
  ghost: { line: Line; s: number; speed: number; mesh: THREE.Object3D; doors?: boolean; lever?: number; cabView?: boolean } | null = null;
  onRide: ((car: Car | null) => void)[] = [];

  constructor(private ctx: GameCtx) {
    this.group.name = 'transit';
    this.spacing.watched = (car) => this.inSight(car);
    compactFallbackInstances(this.bodies.mesh);
    compactFallbackInstances(this.trainBodies.mesh);
    const bridges = ctx.collision.bridges;
    this.overhead = new TramOverhead(ctx, stefanikApproaches(bridges.stefanik ? bridges : null));
    this.cruises = new Cruises(ctx);
    this.group.add(this.cruises.batch.mesh);
    this.group.add(this.overhead.group);
    this.group.add(this.bodies.mesh, this.trainBodies.mesh);
    ctx.scene.add(this.group);
    // zastávky podle jména: hledání v celém seznamu rostlo s druhou mocninou jejich počtu
    const named = new Map<string, Transit['stops']>();
    for (const route of ctx.transit.routes) {
      const kind = KIND_OF[route.mode];
      if (!kind) continue;
      for (const v of route.variants) {
        if (v.shape.length < 4) continue;
        const poly = new Polyline(v.shape);
        const off = kind === 'ferry' ? 0 : RAIL_OFFSET;
        // vlak: posun po úsecích podle kolejí z OSM (jednokolejka na ose GTFS, dvoukolejka vpravo)
        const train = kind === 'train' ? trainTrack(route, v) : undefined;
        const track = new Polyline(train ? train.p : kind === 'ferry' ? ferryShape(route, v)
          : kind === 'bus' || kind === 'trolleybus' ? roadTrack(route, v) : kind === 'tram' ? tramTrack(route, v) : kind === 'funicular' ? funicularShape(v.shape) : offsetPolyline(v.shape, off));
        // Přívoz má pevnou trasu; nevypravovat variantu, která by proťala pilíř nebo nízkou klenbu.
        if (kind === 'ferry' && !ctx.collision.boatRouteClear(track, 4.5, FERRY_CLEARANCE)) continue;
        const line: Line = { route, variant: v, poly, track, stopS: stopsAlong(track, v.stops), boxes: roadBoxes(route, v), tunnels: train?.tunnels ?? (kind === 'bus' || kind === 'trolleybus' ? busTunnels(route, v) : undefined) };
        this.lines.push(line);
        if (kind === 'tram') this.railGeometry(track, 0.72, 5);
        if (kind === 'train') { this.railGeometry(track, 0.75, 6, train!.tunnels, true); this.platforms(line); }
        if (kind === 'trolleybus') line.booms = boomRanges(track, line.stopS);
        if (kind === 'train') continue; // nádraží řeší railPoints
        v.stops.forEach((s, i) => {
          // sloupek a přístřešek vpravo od vozu (na straně dveří), přívoz na přístavišti
          const [tx, tz, th] = kind === 'ferry' ? [s.x, s.z, 0] : track.sample(line.stopS[i]);
          const [rx, rz] = rightOf(th), side = kind === 'ferry' ? 0 : STOP_SIDE;
          const sx = tx + rx * side, sz = tz + rz * side;
          // každý směr má vlastní zastávku u svého okraje (sloučí se jen linky jedoucí stejným směrem)
          let st = named.get(s.name)?.find((q) => Math.hypot(q.x - sx, q.z - sz) < 60 && Math.abs(angleDiff(q.h, th)) < Math.PI / 2);
          if (!st) {
            st = { name: s.name, x: sx, z: sz, h: th, lines: new Set(), mode: route.mode, calls: [] };
            if (kind !== 'ferry' && kind !== 'funicular') st.level = this.stopLevelOf(line, line.stopS[i], sx, sz);
            this.addStop(named, st);
          }
          st.lines.add(route.short);
          if (kind === 'tram' || kind === 'bus' || kind === 'trolleybus') st.calls.push({ line, i });
          if (kind === 'ferry' && !this.ferryStops.some((f) => f.route === route && f.name === s.name)) this.ferryStops.push({ route, name: s.name, x: s.x, z: s.z });
          if (kind === 'tram' && isNightRoute(route) && !this.nightStops.some((n) => n.name === s.name && Math.hypot(n.x - sx, n.z - sz) < 10)) this.nightStops.push({ name: s.name, x: sx, z: sz });
        });
      }
    }
    this.trolleyWires();
    // Route 41 is absent from the winter GTFS feed; build its seasonal path from existing tracks.
    this.historicLine = buildHistoric41Line(this.lines);
    this.lines.push(this.historicLine);
    this.railGeometry(this.historicLine.track, 0.72, 5);
    this.historicLine.variant.stops.forEach((s, i) => {
      const [tx, tz, th] = this.historicLine.track.sample(this.historicLine.stopS[i]);
      const [rx, rz] = rightOf(th), sx = tx + rx * STOP_SIDE, sz = tz + rz * STOP_SIDE;
      let stop = named.get(s.name)?.find(q => Math.hypot(q.x - sx, q.z - sz) < 60 && Math.abs(angleDiff(q.h, th)) < Math.PI / 2);
      if (!stop) {
        stop = { name: s.name, x: sx, z: sz, h: th, lines: new Set(), mode: 'tram', calls: [] };
        this.addStop(named, stop);
      }
      stop.lines.add(this.historicLine.route.short);
    });
    const funicularUp = this.lines.find(l => l.route.mode === 'funicular' && l.variant.stops[0]?.name === 'Újezd'
      && l.variant.stops.some(s => s.name === 'Nebozízek'));
    if (funicularUp) { this.digFunicularCut(funicularUp); this.funicularRails(funicularUp.track, true); }
    else {
      const remainingLine = this.lines.find(l => l.route.mode === 'funicular');
      if (remainingLine) this.funicularRails(remainingLine.track, false);
    }
    this.funicularStations();
    for (const st of ctx.transit.railStations ?? []) {
      this.railPoints.push({ st, x: st.x, z: st.z });
      for (const l of this.lines) if (l.route.mode === 'rail') l.variant.stops.forEach((s, i) => {
        if (s.name !== st.name) return;
        const [x, z] = l.track.sample(l.stopS[i]);
        if (!this.railPoints.some((p) => p.st === st && Math.hypot(p.x - x, p.z - z) < 40)) this.railPoints.push({ st, x, z });
      });
    }
    this.viaduct = negrelliDeck(ctx.world.base.bridgeRails, ctx.terrain);
    // mosty v kolejišti nádraží: také koleje, po kterých v datech PID nic nejezdí
    for (const r of ctx.world.base.bridgeRails) if (r.t === 'rail' && r.bridge && !r.tunnel && inRailYard(r.p[0], r.p[1])) this.railGeometry(new Polyline(Array.from(r.p)), 0.75, 6, undefined, true);
    // ostatní mosty: koleje, po kterých v datech PID nic nejezdí, aby na desce nechyběly
    const deckHeight = (x: number, z: number, id: number) => ctx.collision.bridges.deckAt(x, z, undefined, id);
    for (const { id, track, drawn } of bareBridgeTracks(ctx.world.base.bridgeRails, this.drawnRail!, deckHeight)) for (const [a, b] of drawn) {
      const p: number[] = [];
      for (let s = a; ; s = Math.min(s + 3, b)) { const [x, z] = track.sample(s); p.push(x, z); if (s >= b) break; }
      this.railGeometry(new Polyline(p), 0.75, 6, undefined, true, id);
    }
    this.drawnRail = undefined;
    const { terrain, sportSurfaces } = ctx.collision;
    const floor = platformFloor((x, z) => terrain.heightAt(x, z)), tubes: THREE.BufferGeometry[] = [];
    sportSurfaces.push(floor);
    // zářivky pod zastřešením nástupišť; světlo a záři jim dává mapa lamp (Game: rail-platforms)
    for (const { platforms } of RAIL_YARDS) for (const { lamps } of platforms) lamps.forEach(([x, z, roof], i) => {
      const [px, pz] = lamps[i ? i - 1 : 1];
      if (roof) orientedBox(tubes, x, floor(x, z) + CANOPY_LAMP + 0.06, z, Math.atan2(x - px, z - pz), 0.2, 0.08, 1.4, '#eef0ee');
    });
    for (const g of tubes) { g.computeBoundingSphere(); const { x, z } = g.boundingSphere!.center; this.pushGeo(g, x, z); }
    // koleje po dlaždicích 500 m (frustum culling + skrytí na dálku); vlastní instance materiálu, protože vozy
    // sdílí vcMat bez receiveShadow (smíšené receiveShadow na jednom materiálu = přepočet programu při každém draw)
    const railMat = vcMat.clone();
    applyLampLight(railMat, 'ground');
    // barva se čtyřmi složkami dává jiný program, pásy proto nesmí sdílet materiál s halami
    const trackMat = vcMat.clone();
    applyLampLight(trackMat, 'ground');
    for (const [, b] of this.railBuckets) {
      const g = trackGeometry(b);
      const m = new THREE.Mesh(g, trackMat);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.statics.add(m);
    }
    // haly stanic lanovky vrhají stín, proto nejsou v dávce kolejí
    for (const h of this.halls) {
      const g = new THREE.BufferGeometry();
      for (const [name, a] of [['position', h.position], ['normal', h.normal], ['color', h.color]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, railMat);
      m.name = 'funicular-hall'; m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false;
      this.statics.add(m);
    }
    if (this.cutWalls) {
      const { position, normal, color, uv } = this.cutWalls.brick, g = new THREE.BufferGeometry(), brick = vcMat.clone();
      for (const [name, a, n] of [['position', position, 3], ['normal', normal, 3], ['color', color, 3], ['uv', uv, 2]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
      g.computeBoundingSphere(); brickWall(brick); applyLampLight(brick, 'ground');
      const m = new THREE.Mesh(g, brick);
      m.name = 'funicular-cut'; m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false;
      this.statics.add(m);
    }
    if (this.petrinCut) {
      const { position, normal, color, uv } = this.petrinCut, g = new THREE.BufferGeometry(), bank = bankMaterial();
      for (const [name, a] of [['position', position], ['normal', normal], ['color', color]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeBoundingSphere(); applySnow(bank); applyLampLight(bank, 'ground');
      const m = new THREE.Mesh(g, bank);
      m.name = 'petrin-cut'; m.receiveShadow = true; m.matrixAutoUpdate = false;
      this.statics.add(m);
    }
    this.railBuckets.clear();
    this.lastBucket = undefined;
    for (const columns of this.railSeen) columns.clear();
    // trolejové vedení: sloučené čáry po dlaždicích (1 draw call na dlaždici)
    const wireMat = new THREE.LineBasicMaterial({ color: '#1d1d1d' });
    for (const [, pos] of this.wireBuckets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeBoundingSphere();
      const m = new THREE.LineSegments(g, wireMat);
      m.matrixAutoUpdate = false;
      m.name = 'trolley-wires';
      this.statics.add(m);
    }
    this.wireBuckets.clear();
    this.statics.name = 'transit-static';
    for (const m of this.statics.children as THREE.Mesh[]) releaseGeometryAfterUpload(m.geometry, `transit-static:${m.name || 'koleje'}`);
    this.group.add(this.statics);
    this.buildStopProps();
    this.signs = new LineSignAtlas(this.lines);
    this.spawnVehicles();
  }

  private addStop(named: Map<string, Transit['stops']>, stop: Transit['stops'][number]): void {
    this.stops.push(stop);
    const same = named.get(stop.name);
    if (same) same.push(stop); else named.set(stop.name, [stop]);
  }

  /** pro každý druh: sloupec → řada buněk 3 m → bity dvanácti směrů; malá celá čísla se hledají rychleji než složený klíč */
  private railSeen = [0, 1, 2].map(() => new Map<number, Map<number, number>>());
  private railBuckets = new Map<string, { pos: number[]; nor: number[]; col: number[] }>();
  private wireBuckets = new Map<string, number[]>();
  /** statická geometrie (koleje, zastávky, vedení) po dlaždicích; viditelnost řídí updateStatics */
  readonly statics = new THREE.Group();
  private lastBucket?: { i: number; j: number; b: { pos: number[]; nor: number[]; col: number[] } };
  private bucket(x: number, z: number) {
    const i = Math.floor(x / 500), j = Math.floor(z / 500), last = this.lastBucket;
    // pásy jdou po trase, sousední dílky patří skoro vždy do téže dlaždice: klíč se neskládá pro každý zvlášť
    if (last && last.i === i && last.j === j) return last.b;
    const k = `${i},${j}`;
    let b = this.railBuckets.get(k);
    if (!b) { b = { pos: [], nor: [], col: [] }; this.railBuckets.set(k, b); }
    this.lastBucket = { i, j, b };
    return b;
  }
  private pushGeo(g: THREE.BufferGeometry, x: number, z: number): void {
    const b = this.bucket(x, z);
    // smyčkou: rozbalení typovaného pole do argumentů je při startu znát
    for (const [to, name] of [[b.pos, 'position'], [b.nor, 'normal'], [b.col, 'color']] as const) {
      const from = g.attributes[name].array as Float32Array;
      for (let i = 0; i < from.length; i++) to.push(from[i]);
    }
  }
  /** Bod už prošla jiná linka stejného druhu ve stejném směru; klíč jako číslo, tisíce vzorků při startu neskládají text. */
  private seen(kind: SeenKind, x: number, z: number, h: number): boolean {
    const turn = 1 << (Math.round(((h + Math.PI) / (Math.PI * 2)) * 12) % 12);
    const cx = Math.round(x / 3), cz = Math.round(z / 3), columns = this.railSeen[kind];
    let column = columns.get(cx);
    if (!column) columns.set(cx, column = new Map());
    const bits = column.get(cz) ?? 0;
    if (bits & turn) return true;
    column.set(cz, bits | turn);
    return false;
  }
  /** díly vlakového lože, jak je vydal `railGeometry`; jen při stavbě, než se doplní mosty bez linky */
  private drawnRail?: RailChord[] = [];
  /** silniční mostovky v okolí tratě, po kterých vlak nejezdí (trainFloor.ts) */
  private roadDecks?: WeakMap<Polyline, number[]>;
  private belowRoadDeck(track: Polyline, x: number, z: number, y: number): number {
    const { collision, terrain, world } = this.ctx;
    const cache = this.roadDecks ??= new WeakMap();
    let ids = cache.get(track);
    // bez dat světa (kresba trati nad samotnou kolizí) není co vynechat
    if (!ids) cache.set(track, ids = roadDecksNear(track.pts, world?.base.bridges ?? []));
    return ids.length ? trainFloor(x, z, y, terrain.heightAt(x, z), ids, (px, pz, maxY, id) => collision.bridges.deckAt(px, pz, maxY, id)) : y;
  }
  private viaduct?: ReturnType<typeof negrelliDeck>;
  /** `deck` = ID mostní koleje bez linky: pás vede po vlastní desce až do konce a nehlídá sdílené úseky linek. */
  private railGeometry(track: Polyline, gauge: number, step: number, tunnels?: [number, number][], ballast = false, deck?: number): void {
    // Osa je pro obě kolejnice i lože stejná: směr, výšku a sdílené úseky zjistit jednou, null = pás se přeruší.
    const axis: ({ x: number; z: number; nx: number; nz: number; y: number } | null)[] = [];
    let prevY = 1e9;
    /** body na Negrelliho viaduktu, kde pás kreslí dlaždice */
    const painted = new Set<number>();
    for (let s = 0; s <= track.length; s = deck !== undefined && s < track.length ? Math.min(s + step, track.length) : s + step) {
      const [x, z, h] = track.sample(s);
      if (inRanges(tunnels, s)) { axis.push(null); continue; }
      // Na společném líci jsou hlavy kolejnic v krytu i bez detailní dlaždice.
      if (!ballast && this.ctx.collision.bridges.stefanikDeckAt(x, z) !== null) {
        axis.push(null);
        prevY = 1e9;
        continue;
      }
      // sdílený úsek jiné linky ve stejném směru → přeskočit
      if (deck === undefined && this.seen(ballast ? SeenKind.train : SeenKind.tram, x, z, h) && s > 0 && s < track.length - step) { axis.push(null); continue; }
      const own = deck === undefined ? null : this.ctx.collision.bridges.deckAt(x, z, undefined, deck);
      const surface = own === null ? this.ctx.collision.groundAt(x, z, prevY === 1e9 ? 1e9 : prevY + 2) : { y: own, bridge: true };
      const y = ballast && own === null && surface.bridge ? this.belowRoadDeck(track, x, z, surface.y) : surface.y, bridge = surface.bridge && y === surface.y;
      prevY = y;
      // v kolejišti nádraží kreslí všechny koleje dlaždice silnic, tady zbývají mosty
      if (ballast && (!bridge && inRailYard(x, z) || seifertovaArea(x, z)
        // na estakádě je kreslí dlaždice; vlaky pod deskou si své pásy nechají
        || noveSpojeniArea(x, z) && y > noveSpojeniLevel(this.ctx.terrain) - 1)) { axis.push(null); continue; }
      // Na oblouku Výstaviště – Bubny přechází kolej z náspu na desku.
      // Šestimetrová tětiva by u zlomu vedla až 12 cm od podvozku.
      // Zjemni jen souvislý pás po vyřazení duplicit a tunelů.
      if (ballast && (x > 680 && x < 1250 && z > -1960 && z < -1770 || onSlopeTrack(x, z)) && axis.at(-1)) {
        for (let at = s - step + 0.5; at < s; at += 0.5) {
          const [px, pz, angle] = track.sample(at);
          axis.push({ x: px, z: pz, nx: Math.cos(angle), nz: -Math.sin(angle), y: this.trainHeight(px, pz, angle, this.floorAt(px, pz, y + 3)) });
        }
      }
      const viaduct = ballast ? this.viaduct?.level(x, z, 1.5) ?? null : null;
      if (viaduct !== null && Math.abs(y - viaduct) < 1) painted.add(axis.length);
      axis.push({ x, z, nx: Math.cos(h), nz: -Math.sin(h), y: ballast ? this.trainHeight(x, z, h, y) : y });
    }
    // krajní body úseku zůstanou, ať mezi pásem a povrchem dlaždice nevznikne mezera
    for (const i of [...painted].filter((k) => (k === 0 || painted.has(k - 1)) && (k === axis.length - 1 || painted.has(k + 1)))) axis[i] = null;
    // lože linek a kolejiště: podle skutečně vydaných dílů se mosty bez linky nekreslí dvakrát
    if (ballast && deck === undefined) for (let i = 1; i < axis.length; i++) {
      const a = axis[i - 1], b = axis[i];
      if (a && b) this.drawnRail?.push({ ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z });
    }
    // dvě kolejnice (pásky) nad terénem / mostem, u vlaku štěrkové lože
    const c = new THREE.Color('#2b2b2b'), cb = new THREE.Color('#77706a');
    const offs: [number, number, THREE.Color, number][] = [[-gauge, 0.09, c, 0.06], [gauge, 0.09, c, 0.06]];
    if (ballast) offs.push([0, 1.9, cb, 0.03]);
    for (const [railOff, width, col, dy] of offs) {
      let joined = false, qx = 0, qy = 0, qz = 0;
      for (const at of axis) {
        if (!at) { joined = false; continue; }
        const { nx, nz } = at;
        const px = at.x + nx * railOff, pz = at.z + nz * railOff;
        const y = at.y + dy + (ballast && railOff !== 0 ? 0.06 : 0);
        if (joined) {
          const b = this.bucket(px, pz);
          // Vlakové pásy jsou jednostranné. Od q k p začít na +n, aby obě
          // plochy mířily vzhůru. Tramvajový svršek v ulicích kreslí RoadMeshes.
          const w = ballast ? -width : width;
          b.pos.push(qx - nx * w, qy, qz - nz * w, qx + nx * w, qy, qz + nz * w, px + nx * w, y, pz + nz * w,
            qx - nx * w, qy, qz - nz * w, px + nx * w, y, pz + nz * w, px - nx * w, y, pz - nz * w);
          for (let k = 0; k < 6; k++) { b.nor.push(0, 1, 0); b.col.push(col.r, col.g, col.b); }
        }
        joined = true; qx = px; qy = y; qz = pz;
      }
    }
  }

  /** Obě koleje lanovky jsou ve stejné dávce jako ostatní kolejové pásy. */
  private funicularRails(track: Polyline, withSiding: boolean): void {
    const gauge = 0.72, width = 0.075, step = 3;
    const scale = FUNICULAR_ROUTE_METRES / track.length;
    const steel = new THREE.Color('#55565a');
    const lanes: (0 | 1)[] = withSiding ? [0, 1] : [0];
    const samples = Math.ceil(track.length / step);
    this.funicularTrack = track;
    for (const lane of lanes) {
      const points: (TrackPoint | null)[] = [], count = Math.ceil(track.length / 1.5);
      for (let i = 0; i <= count; i++) {
        const s = Math.min(i * 1.5, track.length), [x, z, h] = track.sample(s), offset = funicularPassingOffset(s * scale, FUNICULAR_ROUTE_METRES, lane), nx = Math.cos(h), nz = -Math.sin(h);
        points.push(lane === 1 && offset < 0.015 ? null : { x: x + nx * offset, z: z + nz * offset, nx, nz, s });
      }
      trackBed(points, (x, z) => this.funicularGround(x, z), (x, z, position, color, normal) => {
        const b = this.bucket(x, z);
        b.pos.push(...position);
        for (let i = 0; i < position.length; i += 3) { b.nor.push(...normal); b.col.push(color.r, color.g, color.b); }
        // schodiště vede podél přímé koleje, v konečných ho nahrazují nástupiště
      }, lane ? undefined : (s) => s > TRACK_STAIRS_CLEAR[0] && s < track.length - TRACK_STAIRS_CLEAR[1], (x, z, y) => this.funicularProfile?.foot(x, z, y) ?? y - 0.35);
      for (const railSide of [-gauge, gauge]) {
        let prev: { x: number; y: number; z: number; nx: number; nz: number } | null = null;
        for (let sample = 0; sample <= samples; sample++) {
          const s = Math.min(sample * step, track.length);
          const [x0, z0, h] = track.sample(s);
          const offset = funicularPassingOffset(s * scale, FUNICULAR_ROUTE_METRES, lane);
          if (lane === 1 && offset < 0.015) { prev = null; continue; }
          const nx = Math.cos(h), nz = -Math.sin(h);
          const x = x0 + nx * (offset + railSide), z = z0 + nz * (offset + railSide);
          const y = this.funicularGround(x, z) + FUNICULAR_RAIL;
          if (prev) {
            const edgeA = [prev.x - prev.nx * width, prev.y, prev.z - prev.nz * width];
            const edgeB = [prev.x + prev.nx * width, prev.y, prev.z + prev.nz * width];
            const edgeC = [x + nx * width, y, z + nz * width];
            const edgeD = [x - nx * width, y, z - nz * width];
            const bucket = this.bucket(x, z);
            bucket.pos.push(...edgeA, ...edgeD, ...edgeC, ...edgeA, ...edgeC, ...edgeB);
            for (let i = 0; i < 6; i++) { bucket.nor.push(0, 1, 0); bucket.col.push(steel.r, steel.g, steel.b); }
          }
          prev = { x, y, z, nx, nz };
        }
      }
    }
  }

  /** Zářez u Újezdu: dno pro kolej, chůzi i kameru, zdi s plotem a jejich kolize. */
  private digFunicularCut(up: Line): void {
    const { collision, terrain } = this.ctx, back = this.lines.find((l) => l.route.mode === 'funicular' && l.variant.stops.at(-1)?.name === 'Újezd');
    if (!back) return;
    const [x, z] = back.track.sample(back.track.length - (FUNICULAR_DOCK['Újezd'] ?? 6));
    const cut = this.funicularCut = new FunicularCut(up.track, up.track.project(x, z).s, (px, pz) => terrain.heightAt(px, pz));
    const drawn = (px: number, pz: number): number => Math.max(terrain.heightAt(px, pz), terrain.drawnHeightAt(px, pz));
    const upper = this.petrinCut = new PetrinCut(drawn);
    const profile = this.funicularProfile = new FunicularProfile(up.track, drawn);
    collision.railDecks.push((px, pz) => profile.deck(px, pz));
    collision.railDeckBounds = profile.deckArea(); collision.railDeckArea = bridgeArea();
    collision.trenchFloor = (px, pz) => cut.height(px, pz) ?? upper.height(px, pz);
    collision.addSegs('petrin-cut', upper.segs);
    const walls = this.cutWalls = new FunicularCutWalls(cut, drawn);
    collision.addSegs('funicular-cut', walls.segs);
    const b = this.bucket(cut.pose.x, cut.pose.z);
    b.pos.push(...walls.rest.position); b.nor.push(...walls.rest.normal); b.col.push(...walls.rest.color);
  }

  /** Nástupiště lanovky. Oba směry stojí ve stanici na témže místě: odjíždějící vůz tam, kde ten druhý přijel. */
  private funicularStations(): void {
    const lines = this.lines.filter((l) => l.route.mode === 'funicular'), ground = (x: number, z: number) => this.funicularGround(x, z);
    const spots = new Map<string, FunicularPlatform[]>(), endOf = (l: Line) => FUNICULAR_DOCK[l.variant.stops.at(-1)?.name ?? ''] ?? 6;
    for (const line of lines) {
      const { track, variant: { stops } } = line, uphill = stops[0]?.name === 'Újezd';
      const back = lines.find((l) => l !== line && l.variant.stops.at(-1)?.name === stops[0]?.name);
      const start = back?.track.sample(back.track.length - endOf(back));
      this.funicularDock.set(track, [start ? track.project(start[0], start[1]).s : 6, endOf(line)]);
      stops.forEach((st, i) => {
        if (!i || !PLATFORM_SIDES[st.name] || spots.has(st.name)) return;
        const [x, z, h] = track.sample(funicularCentre(line.stopS[i], track.length, 6, endOf(line))), pose = funicularPose(ground, x, z, uphill ? h + Math.PI : h);
        // mimo zářez u Újezdu stojí nástupiště na terénu, ne na trati; v horní hale se k terénu stoupá jen u dveří
        const foot = st.name === 'Újezd' ? ground : platformGround(st.name, pose, ground, (px, pz) => this.drawnTerrain(px, pz));
        spots.set(st.name, PLATFORM_SIDES[st.name].map((side) => new FunicularPlatform(pose, side, foot, HALLS[st.name]?.platform ?? HALLS[st.name]?.d, PLATFORM_SITES[st.name])));
      });
    }
    for (const [name, sides] of spots) {
      this.funicularPoses.set(name, sides[0].pose); this.funicularSides.set(name, sides);
      const hall = HALLS[name] && new FunicularHall(HALLS[name], sides[0].pose, sides, ground, name === 'Újezd' ? this.funicularCut?.exit : undefined);
      if (hall) {
        this.halls.push(hall);
        this.funicularLamps.push(...hall.lamps);
        this.ctx.collision.addSegs(`funicular-hall:${name}`, hall.segs);
        const signs = createFunicularExitSigns(sides[0].pose, HALLS[name], t('funicular.exitSign'));
        if (signs) {
          this.group.add(signs.group);
          onLanguageChange.push(() => signs.updateLabel(t('funicular.exitSign')));
        }
      }
      for (const p of sides) {
        const b = this.bucket(p.pose.x, p.pose.z);
        b.pos.push(...p.position); b.nor.push(...p.normal); b.col.push(...p.color);
        this.funicularLamps.push(...p.lamps);
      }
      this.ctx.collision.addSegs(`funicular:${name}`, sides.flatMap((p) => p.segs));
      if (PLATFORM_SITES[name]) {
        const { collision } = this.ctx, [p] = sides, bridge = new FunicularBridge((x, z) => this.drawnTerrain(x, z), platformSpan(p.ends())), b = this.bucket(p.pose.x, p.pose.z);
        b.pos.push(...bridge.position); b.nor.push(...bridge.normal); b.col.push(...bridge.color);
        collision.addSegs('funicular-bridge', bridge.segs);
        for (const q of sides) collision.railDecks.push((x, z) => q.deck(x, z));
        continue;
      }
      this.ctx.collision.sportSurfaces.push((x, z) => { for (const p of sides) { const y = p.heightAt(x, z); if (y !== undefined) return y; } return undefined; });
    }
  }

  /** trolejové vedení trolejbusů: 2 troleje 5,6 m nad pruhem a stožáry na chodníku s výložníkem nad troleje */
  private trolleyWires(): void {
    const { collision } = this.ctx, { wires, poles } = TROLLEY;
    for (const p of wires) {
      const track = new Polyline(p);
      let prev: [number, number, number, number, number] | null = null;
      for (const s of wireStations(track)) {
        const [x, z, h] = track.sample(s);
        const y: number = collision.groundAt(x, z, prev ? prev[1] - 3.6 : 1e9).y + wireLift(x, z), nx = Math.cos(h), nz = -Math.sin(h);
        if (prev) {
          const [qx, qy, qz, qnx, qnz] = prev, k = `${Math.floor(x / 500)},${Math.floor(z / 500)}`;
          let b = this.wireBuckets.get(k);
          if (!b) this.wireBuckets.set(k, b = []);
          for (const o of [-0.3, 0.3]) b.push(qx + qnx * o, qy, qz + qnz * o, x + nx * o, y, z + nz * o);
        }
        prev = [x, y, z, nx, nz];
      }
    }
    for (let i = 0; i < poles.length; i += 4) {
      const [px, pz, tx, tz] = poles.slice(i, i + 4), h = Math.atan2(tx - px, tz - pz), len = Math.hypot(tx - px, tz - pz);
      // výška výložníku podle silnice pod trolejí, pata podle chodníku
      const foot = collision.groundAt(px, pz).y, arm = armHeight(collision, tx, tz), top = Math.max(arm, foot + 4) + 0.25;
      const geos: THREE.BufferGeometry[] = [];
      orientedBox(geos, px, (foot + top) / 2, pz, h, 0.22, top - foot, 0.22, '#4a4f52');
      orientedBox(geos, px + (tx - px) * (len + 0.4) / len / 2, arm, pz + (tz - pz) * (len + 0.4) / len / 2, h, 0.08, 0.08, len + 0.4, '#4a4f52');
      for (const g of geos) this.pushGeo(g, px, pz);
    }
  }

  /** nástupiště (štěrkové / betonové pásy vpravo od koleje) a odjezdová tabule u zastávek vlaku */
  private platforms(line: Line): void {
    line.variant.stops.forEach((st, i) => {
      const s0 = line.stopS[i];
      const [cx, cz, ch] = line.track.sample(s0);
      if (inRailYard(cx, cz) || this.seen(SeenKind.platform, cx, cz, ch)) return;
      const geos: THREE.BufferGeometry[] = [];
      let yMid = 0;
      for (let s = s0 - 70; s <= s0 + 70; s += 10) {
        const [x, z, h] = line.track.sample(s);
        const nx = Math.cos(h), nz = -Math.sin(h);
        const px = x - nx * 3.6, pz = z - nz * 3.6;
        const y = this.ctx.collision.groundAt(px, pz).y;
        if (Math.abs(s - s0) < 6) yMid = y;
        orientedBox(geos, px, y + 0.3, pz, h, 3.4, 0.6, 10.2, '#a7a39b');
        orientedBox(geos, x - nx * 2.0, y + 0.61, z - nz * 2.0, h, 0.3, 0.02, 10.2, '#e8c83a');
      }
      // přístřešek a tabule
      const nx = Math.cos(ch), nz = -Math.sin(ch);
      const bx = cx - nx * 4.2, bz = cz - nz * 4.2;
      orientedBox(geos, bx, yMid + 3.2, bz, ch, 3.0, 0.15, 24, '#5f6b73');
      for (const d of [-10, 10]) orientedBox(geos, bx - Math.sin(ch) * 0 + Math.sin(ch) * d, yMid + 1.9, bz + Math.cos(ch) * d, ch, 0.15, 2.6, 0.15, '#5f6b73');
      orientedBox(geos, bx, yMid + 2.5, bz, ch, 0.2, 0.7, 2.2, '#101418');
      orientedBox(geos, bx + nx * 0.11, yMid + 2.55, bz + nz * 0.11, ch, 0.02, 0.4, 1.9, '#ffb000');
      // zadní strana tabule: šedý plech v tmavším rámečku, přišroubovaný v rozích a uprostřed
      const back = (out: number, along: number, up: number, deep: number, tall: number, wide: number, color: string) =>
        orientedBox(geos, bx - nx * out + Math.sin(ch) * along, yMid + 2.5 + up, bz - nz * out + Math.cos(ch) * along, ch, deep, tall, wide, color);
      back(0.105, 0, 0, 0.02, 0.66, 2.16, '#6a7076');
      for (const side of [-1, 1]) {
        back(0.115, 0, side * 0.325, 0.04, 0.05, 2.2, '#454b50');
        back(0.115, side * 1.075, 0, 0.04, 0.7, 0.05, '#454b50');
        for (const along of [-0.98, 0, 0.98]) back(0.12, along, side * 0.25, 0.02, 0.035, 0.035, '#a9aeb2');
      }
      for (const g of geos) this.pushGeo(g, cx, cz);
      void st;
    });
  }

  /** koleje a zastávky jen v okolí kamery (výš nad městem dál, z velké výšky vůbec: pásky kolejí pod pixel) */
  updateStatics(cam: THREE.Vector3): void {
    this.overhead.update(cam);
    // z ulice (kamera do 40 m nad řekou) je kolejnice v 600 m užší než čtvrt pixelu a stojí za domy
    const max = cam.y > 350 ? 0 : cam.y > 120 ? 1200 : cam.y > 40 ? 900 : 600;
    for (const m of this.statics.children as THREE.Mesh[]) {
      const sph = m.geometry.boundingSphere!;
      m.visible = Math.hypot(sph.center.x - cam.x, sph.center.z - cam.z) - sph.radius < (m.name === 'trolley-wires' ? Math.min(max, 600) : max);
    }
  }

  /** kde stojí označník zastávky (klíč = její souřadnice); bývá na chodníku i několik metrů od místa, kde zastaví vůz */
  private poles = new Map<string, { x: number; z: number }>();

  private stopSign(st: Transit['stops'][number]): { x: number; z: number; h: number; mode: string } {
    const pose = st.mode === 'funicular' ? this.funicularPoses.get(st.name) : undefined;
    const sign = pose && signSpot(st.name, pose);
    if (!sign) return st;
    // Sdílený označník lanovky přebírá směr prvního záznamu této stanice.
    const first = this.stops.find(s => s.mode === 'funicular' && s.name === st.name) ?? st;
    return { ...sign, h: first.h, mode: st.mode };
  }

  /** výška zastávky linky u mostu (`stopLevel`), jinak `undefined` */
  stopLevelOf(line: Line, s: number, x: number, z: number): number | undefined {
    const { bridges } = this.ctx.collision;
    return stopLevel(line.track, s, x, z, (px, pz) => bridges.deckAt(px, pz), (px, pz, near) => this.floorAt(px, pz, near), (q) => inRanges(line.tunnels, q));
  }

  private fitStopSign(x: number, z: number, ox: number, oz: number, mode: string): { x: number; z: number } | null {
    const { world } = this.ctx;
    const { tramClear, tiles } = world;
    const roads = tiles?.get(`${Math.floor(x / 500)},${Math.floor(z / 500)}`)?.data.roads ?? [];
    const street = (mode === 'tram' || mode === 'bus' || mode === 'trolleybus') && tiles;
    // V ulici usadíme označník na ostrůvku nebo na chodníku mimo průjezdný profil.
    const at = street
      ? tramPole(world, x - ox * STOP_SIDE, z - oz * STOP_SIDE, ox, oz, STOP_SIDE)
      : tramClear ? tramClear.fitStop(x, z, ox, oz, STOP_POLE_R, (px, pz) => !onRoad(roads, px, pz)) : { x, z };
    if (street || mode === 'funicular') {
      if (at) this.poles.set(`${x},${z}`, at); else this.poles.delete(`${x},${z}`);
    }
    return at;
  }

  /** označníky zastávek a pontony přívozů do společné geometrie mobiliáře (Game: `furniture.addSource`) */
  private buildStopProps(): void {
    this.registerUltra();
    // lanovka: oba směry staví na témže místě, stačí jeden označník mimo schody nástupiště
    const signed = new Set<string>(), signs = this.stops.flatMap((st) => {
      const sign = this.stopSign(st);
      if (sign === st) return [st];
      if (signed.has(st.name)) return [];
      signed.add(st.name);
      return [sign];
    });
    this.stopProps = new StopProps(signs, (x, z, level) => this.ctx.collision.groundAt(x, z, level === undefined ? Infinity : level + 2).y, (x, z) => this.ctx.terrain.waterLevelNear(x, z),
      (x, z, ox, oz, mode) => this.fitStopSign(x, z, ox, oz, mode));
  }

  /**
   * Karoserie všech vozů ve dvou dávkách (BatchedMesh): se stínem a bez (vlaky). car.mesh / extra jsou jen
   * nevykreslované uzly s polohou (a cedulí linky); syncBodies() po pohybu přenese matice do dávky.
   */
  private bodies = new ColorBatch(applyCabinLight(vcMat.clone()), { name: 'transit-vehicles', instances: 256, vertices: 65536, receiveShadow: false });
  private trainBodies = new ColorBatch(applyCabinLight(vcMat.clone(), true), { name: 'transit-trains', instances: 64, vertices: 16384, castShadow: false, receiveShadow: false });
  /** id geometrií v dávce pro LOD0 a LOD1 */
  private bodyGeo = new Map<THREE.BufferGeometry, number>();
  private bodyOf = new Map<THREE.Object3D, { batch: ColorBatch; id: number; near: number; far?: number; g: [number, number]; parts?: number[]; split?: [number[], number[]]; boom?: number }>();
  /** články karoserií v dávce (LOD0 a LOD1) pro vozy v oblouku */
  private splitGeo = new Map<BodyGeo, [number[], number[]]>();
  /** kloubový autobus a trolejbus: přední článek po kloub, zadní od kloubu */
  private static readonly ROAD_PLAN: SeatPlan = { half: 8.9, jacobs: false, sections: [
    { z0: -2, z1: 8.9, bogies: [6.2, 0.4] }, { z0: -8.9, z1: -2, bogies: [-6.2] },
  ] };
  private splitRoad(geo: BodyGeo): [number[], number[]] {
    let ids = this.splitGeo.get(geo);
    if (!ids) {
      const make = (g: THREE.BufferGeometry) => splitBody(g, Transit.ROAD_PLAN, JOINT).map((part) => { const id = this.bodies.addGeometry(part); part.dispose(); return id; });
      this.splitGeo.set(geo, ids = [make(geo.lod0), make(geo.lod1)]);
    }
    return ids;
  }
  private splitOf(geo: BodyGeo, plan: SeatPlan): [number[], number[]] {
    let ids = this.splitGeo.get(geo);
    if (!ids) {
      const make = (g: THREE.BufferGeometry) => splitBody(g, plan, JOINT).map((part) => { const id = this.bodies.addGeometry(part); part.dispose(); return id; });
      this.splitGeo.set(geo, ids = [make(geo.lod0), make(geo.lod1)]);
    }
    return ids;
  }

  private geoId(batch: ColorBatch, geometry: THREE.BufferGeometry): number {
    let id = this.bodyGeo.get(geometry);
    if (id === undefined) { id = batch.addGeometry(geometry); this.bodyGeo.set(geometry, id); }
    return id;
  }

  /** sběrače trolejbusu nahoru pod trolejí, dolů na baterii */
  private syncBooms(): void {
    for (const car of this.cars) {
      if (car.kind !== 'trolleybus') continue;
      const boom: Boom = car.mesh.userData.boom ??= { lift: 0, track: car.line.track, tail: 0 };
      boom.lift = boomLift(car.line.booms ?? [], car.s);
      boom.track = car.line.track;
      // zadek vozu po trase: tam míří konec sběrače
      boom.tail = car.s - car.partLen;
    }
  }

  private addBody(geo: BodyGeo, batch: ColorBatch, name: string): THREE.Object3D {
    const idOf = (geometry: THREE.BufferGeometry) => this.geoId(batch, geometry);
    const g: [number, number] = [idOf(geo.lod0), idOf(geo.lod1)];
    const node = new THREE.Group();
    node.name = name;
    const id = batch.addInstance(g[1]);
    batch.setVisible(id, false);
    this.bodyOf.set(node, { batch, id, g, far: geo.far ? idOf(geo.far) : undefined, near: name.startsWith('tram') ? 60 : LOD_DIST.vehicles[0] });
    node.userData.lamps = bodyLamps(geo.lod0);
    this.group.add(node);
    return node;
  }

  /** vozy soupravy (první s cedulí linky) a jejich rozměry; tramvaj podle typu (článková / dvojice krátkých) */
  private makeMesh(kind: CarKind, line: Line, tram?: TramType): { mesh: THREE.Object3D; extra?: THREE.Object3D[]; length: number; partLen: number; gap: number } {
    const family = kind === 'train' ? commuterFamily(line.route.short) : undefined;
    const train = family ? this.commuterGeos[family] : this.trainGeos;
    const geo = kind === 'tram' ? this.tramGeos[tram?.kind ?? 'modern'] : kind === 'funicular' ? this.funiGeo : kind === 'ferry' ? this.ferryGeo : kind === 'trolleybus' ? this.trolleyGeo : kind === 'train' ? train.head : this.busGeo(line.route.short);
    const batch = kind === 'train' ? this.trainBodies : this.bodies;
    const mesh = this.addBody(geo, batch, `${kind}:${line.route.short}`);
    const longBus = kind === 'bus' && articulatedBus(line.route.short);
    const signPos: readonly [number, number] = kind === 'tram' ? (tram ?? TRAM_TYPES.modern).sign : kind === 'train' ? [3.75, TRAIN_CAR / 2 + (family ? -0.61 : 0.45)] : [...SIGN_POS[longBus ? 'trolleybus' : kind]];
    mesh.add(this.signs.make(line, signPos, tram));
    if (kind === 'funicular') this.addFunicularDetails(mesh);
    if (kind === 'tram') {
      const tt = tram ?? TRAM_TYPES.modern;
      const extra: THREE.Object3D[] = [], plan = TRAM_SEATS[tt.kind];
      if (plan.sections.length > 1) this.bodyOf.get(mesh)!.split = this.splitOf(geo, plan);
      for (let k = 1; k < tt.cars; k++) extra.push(this.addBody(geo, batch, `tram-car:${line.route.short}`));
      return { mesh, extra: extra.length ? extra : undefined, length: tt.length, partLen: tt.carLength, gap: tt.gap };
    }
    if (kind !== 'train') {
      const length = (kind === 'trolleybus' || longBus) ? 17.8 : kind === 'ferry' ? 4 : 12;
      if (kind === 'trolleybus' || longBus) this.bodyOf.get(mesh)!.split = this.splitRoad(geo);
      return { mesh, length, partLen: length, gap: 0 };
    }
    const extra: THREE.Object3D[] = [];
    for (let k = 1; k < TRAIN_CARS; k++) extra.push(this.addBody(k === TRAIN_CARS - 1 ? train.tail : train.mid, batch, `train-car:${line.route.short}`));
    return { mesh, extra, length: TRAIN_CARS * TRAIN_CAR + (TRAIN_CARS - 1) * TRAIN_GAP, partLen: TRAIN_CAR, gap: TRAIN_GAP };
  }

  /** Motor car and separate trailer; both geometries share the transit vehicle batch. */
  private makeHistoricMesh(line: Line): { mesh: THREE.Object3D; extra: THREE.Object3D[]; length: number; partLen: number; gap: number; partLengths: number[] } {
    const mesh = this.addBody(this.historicMotorGeo, this.bodies, 'tram:41-motor');
    mesh.add(this.signs.make(line, HISTORIC_TRAM.sign));
    const trailer = this.addBody(this.historicTrailerGeo, this.bodies, 'tram:41-trailer');
    const partLengths = [HISTORIC_TRAM.motorLength, HISTORIC_TRAM.trailerLength];
    return {
      mesh,
      extra: [trailer],
      partLengths,
      partLen: partLengths[0],
      gap: HISTORIC_TRAM.gap,
      length: partLengths[0] + partLengths[1] + HISTORIC_TRAM.gap,
    };
  }

  /** Okenní skla a pohyblivá křídla jsou samostatná: průhlednost zachová viditelnost stojících cestujících. */
  private addFunicularDetails(node: THREE.Object3D): void {
    const glass = new THREE.MeshBasicMaterial({ color: '#49616a', side: THREE.DoubleSide, transparent: true,
      opacity: 0.26, depthWrite: false });
    const windows = new THREE.Mesh(funicularWindowGeometry(), glass);
    windows.name = 'funicular-windows';
    windows.userData.funicularFeature = true;
    windows.renderOrder = 1;
    node.add(windows);
    const chassis = new THREE.Mesh(funicularChassisGeometry(), vcMat);
    chassis.name = 'funicular-chassis';
    chassis.userData.funicularFeature = true;
    chassis.position.y = 1.1;
    chassis.rotation.x = FUNICULAR.angle;
    chassis.castShadow = true;
    node.add(chassis);
    const doors: THREE.Mesh[] = [];
    for (const leaf of [-1, 1] as const) {
      const panel = new THREE.Mesh(funicularDoorGeometry(leaf), FUNICULAR_DOORS);
      panel.name = `funicular-door-${leaf}`;
      panel.userData.funicularFeature = true;
      panel.userData.slide = leaf * 0.48;
      panel.castShadow = true;
      node.add(panel);
      doors.push(panel);
    }
    node.userData.funicularDoors = doors;
    node.userData.doorFraction = 0;
    const lamps: THREE.InstancedMesh[] = [];
    const lampBox = new THREE.BoxGeometry(0.22, 0.15, 0.065);
    const lampTransform = new THREE.Matrix4();
    for (const end of [-1, 1]) {
      const lampsAtEnd = new THREE.InstancedMesh(lampBox, FUNICULAR_TAIL, 2);
      const { floor } = funicularBay(end > 0 ? 0 : 3);
      for (let i = 0; i < 2; i++) {
        lampTransform.makeTranslation(i ? -0.81 : 0.81, floor + 0.57, end * 6.05);
        lampsAtEnd.setMatrixAt(i, lampTransform);
      }
      lampsAtEnd.userData.funicularFeature = true;
      lampsAtEnd.name = `funicular-lights-${end}`;
      node.add(lampsAtEnd);
      lamps.push(lampsAtEnd);
    }
    node.userData.funicularLights = lamps;
  }

  /** cedule s číslem linky jen zblízka (0,45 m vysoká je za ~90 m menší než 5 px), každá je vlastní draw call */
  static SIGN_DIST = 90;

  /** Sezónní výletní loď používá stejnou dávku a LOD jako přívozy, ale nemá GTFS zastávky. */
  private updateLockBoat(): void {
    const state = this.riverLocks?.cruise;
    const p = this.ctx.player.pos;
    const near = (p.x + 915) ** 2 + (p.z - 880) ** 2 < VIEW.ferry ** 2;
    if (!near || !state || state.progress === null) {
      if (this.lockBoat) this.lockBoat.visible = false;
      return;
    }
    const boat = this.lockBoat ??= this.addBody(this.ferryGeo, this.bodies, 'smichov-lock-cruise');
    const track = this.lockTrack ??= new Polyline(SMICHOV_APPROACH);
    const progress = state.upstream ? state.progress : 1 - state.progress;
    // Stání uprostřed komory, nezávislé na rozdílné délce příjezdů.
    const center = (track.cum[1] + track.cum[2]) / 2;
    const s = progress < 0.5 ? progress * 2 * center : center + (progress * 2 - 1) * (track.length - center);
    const [x, z] = track.sample(s);
    const [ax, az] = track.sample(Math.max(0, s - 8)), [bx, bz] = track.sample(Math.min(track.length, s + 8));
    boat.visible = true;
    boat.position.set(x, this.ctx.terrain.waterLevelAt(x, z), z);
    boat.rotation.y = Math.atan2(bx - ax, bz - az) + (state.upstream ? 0 : Math.PI);
    boat.scale.set(1.48, 1.15, 2.0);
  }

  /** přenese polohu, viditelnost a úroveň detailu (podle 3D vzdálenosti od kamery) uzlů vozů do dávek karoserií */
  private syncBodies(passenger: Car | null): void {
    const cam = this.ctx.camera.position;
    const vis = this.group.visible, ultra = this.ultra;
    this.syncBooms();
    ultra?.update(this.cars, cam, vis, cabinLight.value, this.ghostCar());
    // Sedadlo už čte aktuální karoserii Ultra. Běžná dávka musí vidět seatNode v témže snímku.
    if (passenger) this.updateRideCamera(passenger);
    // tramvaj řízená hráčem má vlastní mesh; ve vrstvě 31 ji kamera ani stíny nevidí, uzel ale zůstává (syncGhost)
    const scale = lodScale(this.ctx.settings.drawDistance);
    this.syncGhost(vis);
    for (const [node, body] of this.bodyOf) {
      const { batch, id, g, near, far, split } = body;
      const v = vis && node.visible;
      const fine = !!ultra && !!node.userData.funicularDoors && ultra.funicular(node, v && node.position.distanceToSquared(cam) < 90 * 90);
      const shell = v && (fine || !!ultra?.draws(node)), bent = v && !shell && !!split && !!seatOf(node)?.bent;
      const road = v && !shell && !bent ? node.userData.roadSeat as RoadSeat | undefined : undefined;
      const artic = !!road?.artic && !!split;
      batch.setVisible(id, v && !shell && !bent && !artic);
      if (!bent && !artic && body.parts) for (const p of body.parts) batch.setVisible(p, false);
      node.userData.detailedBody = false;
      const boom = v ? node.userData.boom as Boom | undefined : undefined;
      if (body.boom !== undefined && !boom) batch.setVisible(body.boom, false);
      if (!v) continue;
      node.updateMatrix();
      batch.setMatrix(id, node.matrix);
      const d = Math.sqrt((node.position.x - cam.x) ** 2 + (node.position.y - cam.y) ** 2 + (node.position.z - cam.z) ** 2);
      const farBody = far !== undefined && d > LOD_DIST.vehicles[0] * scale ? far : undefined;
      node.userData.detailedBody = farBody === undefined && d <= near * scale;
      const ride = node === this.seatNode && this.riding && !shell;
      if (!ride && this.ridePlaces && node.userData.rideCabin === this.ridePlaces) node.userData.rideCabin = this.ridePlaces = null;
      const inside = ride ? this.rideBody(node, batch) : null;
      if (bent) this.drawSections(body.parts ??= split[0].map((g0) => batch.addInstance(g0)), inside?.parts ?? split[node.userData.detailedBody ? 0 : 1], node);
      else if (artic && road && split) this.drawRoadSections(body.parts ??= split[0].map((g0) => batch.addInstance(g0)), split[node.userData.detailedBody ? 0 : 1], road);
      else batch.setGeometry(id, inside?.id ?? farBody ?? g[node.userData.detailedBody ? 0 : 1]);
      if (boom) this.drawBooms(body.boom ??= batch.addInstance(this.geoId(batch, this.boomDownGeo)), node, boom, shell, artic ? road : undefined);
      const sign = node.children[0];
      if (sign) {
        sign.visible = d < Transit.SIGN_DIST && (!shell || fine);
        if (split && sign.visible) carrySign(sign, node, bent);
      }
      for (const child of node.children) if (child.userData.funicularFeature) child.visible = node.userData.detailedBody || fine;
    }
  }

  /** sběrače natočené u paty k troleji; při zvedání a stahování se sklápějí ke střeše */
  private drawBooms(id: number, node: THREE.Object3D, boom: Boom, shell: boolean, road?: RoadSeat): void {
    const m = this.boomAt, { y, z, reach } = TROLLEY_BOOM;
    // sběrač sedí na střeše zadního článku; v Ultra má ten vlastní polohu
    if (shell && this.ultra?.rearBody(node, m)) {
      // matice už je v souřadnicích celého vozu
    } else if (road) {
      // zadní článek má počátek uprostřed své délky, sběrače se měří od středu vozu
      const p = road.sections[1];
      this.roadEuler.set(p.pitch, p.h, 0, 'YXZ');
      m.compose(this.roadPos.set(p.x, p.y, p.z), this.roadQuat.setFromEuler(this.roadEuler), this.roadScale)
        .multiply(this.boomTurn.makeTranslation(0, 0, -ARTIC_REAR_MID));
    } else m.copy(node.matrix);
    this.bodies.setGeometry(id, this.geoId(this.bodies, boom.lift ? this.boomUpGeo : this.boomDownGeo));
    if (boom.lift) {
      const base = this.boomBase.set(0, y, z).applyMatrix4(m), h = Math.atan2(m.elements[8], m.elements[10]);
      const [rx, rz, rh] = boom.track.sample(boom.tail);
      const { yaw, stretch } = boomSwing(base.x, base.z, h, rx, rz, rh, reach);
      m.multiply(trolleyBoomMatrix(this.boomTurn, boom.lift, yaw, stretch));
    }
    this.bodies.setMatrix(id, m);
    this.bodies.setVisible(id, true);
  }

  /** články vozu v oblouku: stejná výška jako celý vůz, vlastní směr */
  private drawSections(parts: readonly number[], geometry: readonly number[], node: THREE.Object3D): void {
    const m = this.sectionAt;
    seatOf(node)!.poses.forEach((p, i) => {
      m.makeRotationY(p.h).setPosition(p.x, node.position.y, p.z);
      this.bodies.setMatrix(parts[i], m);
      this.bodies.setGeometry(parts[i], geometry[i]);
      this.bodies.setVisible(parts[i], true);
    });
  }
  private readonly sectionAt = new THREE.Matrix4();
  private readonly roadEuler = new THREE.Euler();
  private readonly roadQuat = new THREE.Quaternion();
  private readonly roadScale = new THREE.Vector3(1, 1, 1);
  private readonly roadPos = new THREE.Vector3();
  private readonly roadLamp = { x: 0, y: 0, z: 0 };

  /** články kloubového autobusu: každý má vlastní výšku a sklon, bez nové matice ve snímku */
  private drawRoadSections(parts: readonly number[], geometry: readonly number[], seat: RoadSeat): void {
    for (let i = 0; i < parts.length; i++) {
      const p = seat.sections[i];
      this.roadEuler.set(p.pitch, p.h, 0, 'YXZ');
      this.roadQuat.setFromEuler(this.roadEuler);
      this.sectionAt.compose(this.roadPos.set(p.x, p.y, p.z), this.roadQuat, this.roadScale);
      this.bodies.setMatrix(parts[i], this.sectionAt);
      this.bodies.setGeometry(parts[i], geometry[i]);
      this.bodies.setVisible(parts[i], true);
    }
  }

  /** tramvaj řízená hráčem (i opuštěná, dokud stojí v záběru) má vlastní mesh, v oblouku ho nahradí články z dávky */
  private ghostParts: number[] | null = null;
  private syncGhost(vis: boolean): void {
    const tram = this.ghost ?? this.leftTram, mesh = tram?.mesh;
    // z kabiny řidiče je vidět vnitřek celého vozu, ten se nedělí
    const drawn = !!mesh && !!this.ultra?.draws(mesh), bent = vis && !!mesh && !drawn && !tram!.cabView && !!seatOf(mesh)?.bent;
    if (mesh) mesh.layers.set(drawn || bent ? 31 : 0);
    if (mesh?.children[0]) carrySign(mesh.children[0], mesh, bent);
    if (bent) {
      const [near] = this.splitOf(this.tramGeos.modern, TRAM_SEATS.modern);
      this.drawSections(this.ghostParts ??= near.map((g) => this.bodies.addInstance(g)), near, mesh);
    } else if (this.ghostParts) for (const p of this.ghostParts) this.bodies.setVisible(p, false);
  }

  private ghostAs: Car | null = null;
  /** tramvaj řízená hráčem jako vůz pro dávku Ultra */
  private ghostCar(): Car | null {
    const g = this.ghost ?? this.leftTram;
    if (!g) return this.ghostAs = null;
    const { length, kind } = TRAM_TYPES.modern;
    if (this.ghostAs?.mesh !== g.mesh) this.ghostAs = { line: g.line, s: 0, speed: 0, dwell: 0, next: 0, mesh: g.mesh, stoppedAt: -1, kind: 'tram', length, partLen: length, gap: 0, tram: kind, y: 0 };
    return Object.assign(this.ghostAs, { s: g.s, speed: g.speed, lever: g.lever, cabView: g.cabView, dwell: g.doors ? 9 : 0, stoppedAt: g.doors ? 0 : -1 });
  }

  /** podrobné vozy v Ultra; mimo ni null */
  private ultra: UltraTransit | null = null;
  private readonly lampMatrix = new THREE.Matrix4();
  private registerUltra(): void {
    const { scene, renderer, camera } = this.ctx;
    ultraMode.register({
      name: 'mhd', part: 'transit',
      load: async () => {
        const m = await import('./UltraTransit');
        return new m.UltraTransit(await m.loadUltraTransit(), {
          height: (x, z, near, tram, under) => (tram ? this.ctx.collision.bridges.stefanikDeckAt(x, z) : null) ?? this.ctx.collision.groundAt(x, z, near, undefined, undefined, undefined, under).y,
          under: (track, s) => this.underLowDeck(track, s),
          sign: (car, w, h, short) => this.signs.plate(car.line, w, h, short),
          bus: (short) => (articulatedBus(short) ? 'busLong' : busColorFor(short) === BUS_COLORS[1] ? 'busPid' : 'bus'),
          train: (short) => { const f = commuterFamily(short); return f === 'singleDeck' ? 'single' : f ? 'twin' : 'train'; },
          show: (cars) => cars.show(renderer, camera, scene),
        });
      },
      apply: (u) => {
        // běžné vozy zůstanou, dokud nejsou shadery přeložené
        return u.cars.show(renderer, camera, scene, (this.ctx as { view?: { ready: Promise<void> } }).view?.ready).then((shown) => {
          if (!shown) return;
          scene.add(u.cars.group);
          this.ultra = u;
        });
      },
      remove: (u) => { this.ultra = null; u.update([], camera.position, false, 0); scene.remove(u.cars.group); u.cars.hide(); for (const node of this.bodyOf.keys()) if (node.userData.funicularDoors) u.funicular(node, false); },
      unload: (u) => { u.near.clear(); u.cars.dispose(); },
    });
  }

  private spawnVehicles(): void {
    for (const line of this.lines) {
      if (line.historic) {
        const { mesh, extra, length, partLen, gap, partLengths } = this.makeHistoricMesh(line);
        const car: Car = {
          line, s: 0, speed: 0, dwell: 0, next: 0, mesh, stoppedAt: -1,
          kind: 'tram', length, partLen, gap, partLengths, y: 0, extra, historic: true,
        };
        this.cars.push(car);
        this.hide(car);
        continue;
      }
      const mode = line.route.mode;
      const kind = KIND_OF[mode];
      let count: number;
      if (kind === 'funicular' || kind === 'ferry') count = 1;
      else if (kind === 'train') {
        if (line.variant.headwaySec > 3600 && this.rnd() < 0.5) continue; // řídké linky (R) jen občas
        count = 1;
      } else {
        const trav = line.track.length / (kind === 'tram' ? 6.5 : 7);
        count = clamp(Math.round(trav / Math.max(120, line.variant.headwaySec)), 1, kind === 'tram' ? 3 : 2);
        if (kind !== 'tram' && kind !== 'trolleybus' && this.rnd() < 0.5) continue; // autobusů méně (výkon)
      }
      // přívoz: jedna loď na linku (pendluje mezi přístavišti), stačí směr 0
      if (kind === 'ferry' && line.variant.dir === 1 && this.lines.some((l) => l.route === line.route && l.variant.dir === 0)) continue;
      for (let i = 0; i < count; i++) {
        // Zachovat sekvenci rozmístění ostatních vozů (dřívější los typu).
        const tram = kind === 'tram' ? TRAM_TYPES[tramForTrip(line.route.short, line.variant.dir, i, this.rnd())] : undefined;
        const { mesh, extra, length, partLen, gap } = this.makeMesh(kind, line, tram);
        const s = kind === 'funicular' || kind === 'ferry' ? 0 : (i + this.rnd() * 0.5) * (line.track.length / count);
        const car: Car = { line, s, speed: 0, dwell: 0, next: 0, mesh, stoppedAt: -1, kind, length, partLen, gap, tram: tram?.kind, y: 0, extra, cycle: line.variant.headwaySec * count };
        car.next = line.stopS.findIndex((x) => x > s - 1);
        if (car.next < 0) car.next = line.stopS.length;
        this.cars.push(car);
      }
    }
  }

  /** autobus v městském či příměstském provedení (jedna sdílená geometrie na typ) */
  private busGeo(short: string): BodyGeo {
    const long = articulatedBus(short);
    const color = long ? 'kloub' : busColorFor(short);
    let g = this.busGeos.get(color);
    if (!g) { g = lodPair((l) => long ? articulatedRoadGeometry(l) : busGeometry(color, l)); this.busGeos.set(color, g); }
    return g;
  }

  /** kalendářní den hry */
  get date(): Date { return this.ctx.time.date; }

  private readonly cones = heldCone();

  /** jezdí linka teď? (sezóna, provozní doba, span jízdního řádu; přepočet 2× za sekundu) */
  lineActive(line: Line): boolean {
    if (!this.enabled) return false;
    if (line.historic) return line41TripAt(
      this.ctx.time.today, this.ctx.time.seconds, modeRules[this.ctx.gameMode].documentedActivities,
    ) !== null;
    let on = this.lineOn.get(line);
    if (on === undefined) {
      const r = line.route;
      if (r.mode === 'funicular') on = funicularService(this.date, this.ctx.time.seconds).running;
      else on = lineRunning(r, line.variant, this.date, this.ctx.time.seconds, this.ctx.time.hour);
      this.lineOn.set(line, on);
    }
    return on;
  }

  /** Route 41 follows published or explicitly modelled departures, not a random transit headway. */
  private updateHistoricCar(car: Car, dt: number, p: Pick<THREE.Vector3, 'x' | 'z'>, timeJumped = false): void {
    if (car === this.riding) {
      if (timeJumped) { car.mustExit = true; car.exitWarned = false; }
      if (car.mustExit) {
        this.forceExit(car, !!car.exitWarned);
        car.exitWarned = true;
        if (this.riding === car) return;
        car.mustExit = car.exitWarned = false;
      }
    } else car.mustExit = car.exitWarned = false;
    const { time } = this.ctx;
    const documentedActivities = modeRules[this.ctx.gameMode].documentedActivities;
    const trip = line41TripAt(time.today, time.seconds, documentedActivities);
    if (!trip) {
      const state = line41DayForMode(time.today, documentedActivities);
      const completed = car.historicRunStart !== undefined && (state === 'service' || state === 'modelSchedule') &&
        time.seconds >= car.historicRunStart + HISTORIC_41_RUN_SECONDS;
      const shown = !timeJumped && this.shown(car);
      if (completed) {
        car.s = car.line.stopS.at(-1)!;
        car.speed = 0;
        car.dwell = 0;
        car.stoppedAt = car.line.stopS.length - 1;
        this.place(car, p);
      }
      // s cestujícím, který nemá kam vystoupit, se vůz nestáhne
      // `mustExit` drží vůz na místě i přes začátek dalšího spoje, dokud člověk nevystoupí
      if (car === this.riding && !this.terminusExit(car)) { car.mustExit = true; return; }
      // na konečné stojí, dokud ho má hráč na očích
      if (!completed || !shown) this.withdraw(car);
      return;
    }

    const newRun = car.historicRunStart !== trip.departure;
    const previousStop = newRun ? -1 : car.stoppedAt;
    const previousDwell = newRun ? 0 : car.dwell;
    car.historicRunStart = trip.departure;
    if (newRun) { car.late = 0; this.spacing.remove(car); }
    // za vozem před sebou počká a ztrátu pak pomalu dohání
    // Při zastavených hodinách nesmí čekání posunout vůz před začátek spoje.
    const delay = Math.min(trip.elapsed, car.late ?? 0);
    let late = Math.max(0, delay - dt * 0.1);
    let state = line41Position(car.line.stopS, trip.elapsed - late);
    if (state && !this.spacing.has(car)) car.s = state.s;
    const waits = this.spacing.has(car) ? state && state.s > Math.max(car.s, this.spacing.hold(car)) : !this.spacing.free(car) || this.watchedEntry(car, dt);
    if (waits) { late = Math.min(trip.elapsed, delay + dt); state = line41Position(car.line.stopS, trip.elapsed - late); }
    car.late = late;
    if (waits && !this.spacing.has(car)) { this.hide(car); return; }
    // okružní jízda přes zavřenou trať závodu se nejede
    if (!state || this.closure.ranges(car.line.track).length && car !== this.riding && !this.shown(car)) { this.withdraw(car); return; }
    this.spacing.add(car);
    car.s = state.s;
    car.speed = state.speed;
    car.dwell = state.dwell;
    car.stoppedAt = state.stoppedAt;
    car.next = state.next;
    this.place(car, p);

    if (car === this.riding) {
      if (state.stoppedAt >= 0 && state.stoppedAt !== previousStop) this.announce(car);
      else if (previousStop >= 0 && previousDwell > 0 && state.dwell <= 0) this.departed(car);
    }
  }

  update(dt: number): void {
    this.updateVehicles(dt, this.ctx.viewCenter ?? this.ctx.player.pos, false);
  }

  /** Stejný jízdní model pro úvodní pohled, ale bez nabízení nástupu a interakcí. */
  updateTitle(dt: number, focus: Pick<THREE.Vector3, 'x' | 'z'>): void {
    this.updateVehicles(dt, focus, true);
  }

  private updateVehicles(dt: number, p: Pick<THREE.Vector3, 'x' | 'z'>, titlePanorama: boolean): void {
    this.focus.x = p.x; this.focus.z = p.z;
    const jumps = this.ctx.time?.jumps ?? 0;
    const timeJumped = Number.isFinite(this.lastClockJumps) && jumps !== this.lastClockJumps;
    this.lastClockJumps = jumps;
    // vozy v záběru nevznikají ani nemizí; jen úvodní pohled, první vteřiny a skok času ulice naplní hned
    this.filling = titlePanorama || timeJumped || (this.age += dt) < FILL;
    if (this.closure.active) this.closure.prepare(this.historicLine.track) || this.lines.some((l) => (l.route.mode === 'tram' || l.route.mode === 'bus' || l.route.mode === 'trolleybus') && this.closure.prepare(l.track));
    this.overhead.clock += dt;
    const control = this.policeControl(), terminal = this.terminalJunction();
    this.statusTimer -= dt;
    if (timeJumped || this.statusTimer <= 0) { this.statusTimer = 0.5; this.lineOn.clear(); }
    this.frame++;
    for (let ci = this.cars.length - 1; ci >= 0; ci--) {
      const car = this.cars[ci];
      if (car === this.workingFerry || this.workingFunicular?.includes(car)) continue;
      if (car.kind === 'funicular') this.updateFunicularDoors(car, dt);
      if (!this.enabled && car !== this.riding && car !== this.controlledRoadVehicle) { this.withdraw(car); continue; }
      if (car.historic) { this.updateHistoricCar(car, dt, p, timeJumped); continue; }
      const line = car.line;
      // vozů je po městě několik set a nakreslených jen hrstka: ostatním stačí řidší krok
      let step = dt + (car.lag ?? 0);
      car.lag = 0;
      if (!car.placed && car !== this.riding && car !== this.controlledRoadVehicle && !car.temp && !this.filling &&
          car.kind !== 'funicular' && car.kind !== 'ferry' && (ci + this.frame) % FAR_EVERY) { car.lag = step; continue; }
      if (car.since !== undefined) car.since += step;
      if (car === this.controlledRoadVehicle) { this.spacing.add(car); this.place(car, p); continue; }
      const L = line.track.length;
      const kind = car.kind;
      const active = car.temp || car === this.riding || this.lineActive(line);
      // lanovka a přívoz mimo provoz stojí na konečné, ostatní zmizí, jakmile je hráč nemá na očích (nebo po skoku času)
      if (!active && kind !== 'funicular' && kind !== 'ferry' && (timeJumped || !this.shown(car))) { this.withdraw(car); continue; }
      if (car.temp && car !== this.riding) {
        if (!line.track.within(car.s, p.x, p.z, LEFT) && !this.shown(car)) { this.removeCar(car); continue; }
        if (car.lateral) car.lateral -= clamp(car.lateral, -1, 1) * Math.min(1, car.speed * step * 0.1);
      }
      if (kind !== 'funicular' && kind !== 'ferry' && !this.enters(car, step)) { this.hide(car); continue; }
      // Rozjetý spoj dokončí směr běžným krokem včetně zastávek. Na konečné počká
      // bez přepnutí na protisměr (jeho počátek v GTFS nemusí přesně lícovat).
      if (!active && (car.s === 0 || car.s >= L)) {
        car.speed = 0;
      } else if (car.dwell > 0) {
        if (car.heldExtra && car.heldExtra > 0 && this.spacing.holding(car)) {
          car.dwell = Math.max(0, car.dwell - car.heldExtra);
          car.heldExtra = 0;
        } else if (!car.heldStop && car.kind === 'tram' && !car.temp && !car.historic && car !== this.riding && car.dwell <= 3 && !titlePanorama && this.ctx.player.mode === 'foot') {
          this.maybeHoldTramDoors(car, p, dt);
        }
        if (car.heldExtra && car.heldExtra > 0) car.heldExtra = Math.max(0, car.heldExtra - step);
        car.dwell -= step;
        if (car.dwell <= 0) {
          car.stoppedAt = -1;
          car.heldStop = false;
          car.heldExtra = 0;
          if (car === this.riding) this.departed(car);
        }
      } else {
        let hold = this.spacing.hold(car);
        const road = kind === 'tram' || kind === 'bus' || kind === 'trolleybus';
        if (control && road) {
          const plan = this.policePlan(line.track, control);
          const stopS = plan.s - control.radius - 1.5, stopDistance = stopS - car.s;
          if (plan.distance <= control.radius + 5 && stopDistance >= -1.5 &&
              !policeVehicleMayProceed(control, plan.heading, stopDistance, car.speed, DECEL[kind])) hold = Math.min(hold, stopS);
        }
        if (terminal && road) {
          const plan = this.terminalTrackPlans.get(line.track);
          const projection = plan?.junction === terminal ? plan : { junction: terminal, ...this.junctionTrackPoint(line.track, terminal) };
          if (plan !== projection) this.terminalTrackPlans.set(line.track, projection);
          const stopS = projection.s - terminal.radius - 1.5, gap = stopS - car.s;
          if (projection.distance <= terminal.radius + 5 && gap >= 0 &&
              !this.terminalMayProceed(projection.heading, gap, car.speed, DECEL[kind])) hold = Math.min(hold, stopS);
        }
        if (line.tunnels && road && car !== this.riding && !this.realTunnel(line, car.s)) {
          const veil = tunnelVeil(line.tunnels, car.s, car.length, !!car.veiled || !car.placed, (s) => { const [x, z] = line.track.sample(s); return Math.hypot(x - p.x, z - p.z); });
          car.veiled = veil.hidden;
          hold = Math.min(hold, veil.hold);
        } else car.veiled = false;
        if (this.closure.active && road) {
          const end = closureStop(this.closure.ranges(line.track), line.stopS, car);
          if (end.ended && this.endEarly(car, step)) continue;
          hold = Math.min(hold, end.hold);
        }
        let limit = Infinity;
        if (kind === 'train') {
          let zone = this.vytonZones.get(line.track);
          if (zone === undefined) this.vytonZones.set(line.track, zone = vytonZone(line.track));
          if (zone) {
            const bridge = this.vytonBridge.limit(car, zone);
            limit = bridge.speed;
            hold = Math.min(hold, bridge.hold);
          }
        }
        const back = this.spacing.backs(car, step);
        if (back) { car.s -= back; car.speed = 0; this.place(car, p); continue; }
        const event = drive(car, step, hold, this.spacing.queued(car), limit);
        if (event === 'stop') {
          car.heldStop = false;
          car.heldExtra = 0;
          if (car === this.riding) this.announce(car);
        }
        else if (event === 'end') {
          // konec výřezu: lanovka a přívoz se otočí, ostatní začnou znovu, až bude na začátku trasy volno
          if (!active || (car !== this.riding && kind !== 'funicular' && kind !== 'ferry' && this.shown(car))) { car.s = L; car.speed = 0; continue; }
          else this.runOut(car);
          if (car.temp && car !== this.riding) { this.removeCar(car); continue; }
        }
      }
      this.place(car, p);
    }
    this.trackGhost();
    this.spacing.update(dt);
    this.updateLockBoat();
    this.syncBodies(titlePanorama ? null : this.riding);
    this.cruises.update(dt);
    this.prevPlayerPos = { x: p.x, z: p.z };
    if (!titlePanorama && this.riding) this.updateRide(dt);
    else if (!titlePanorama && this.ctx.player.mode === 'foot') { this.offerBoarding(); this.offerInfo(); }
  }

  /** Nearest track/lane point to the controlled junction centre, cached until the police state changes. */
  private policePlan(track: Polyline, control: PoliceTrafficControl): { revision: number; s: number; distance: number; heading: number } {
    const cached = this.policeTrackPlans.get(track);
    if (cached?.revision === control.revision) return cached;
    const plan = { revision: control.revision, ...this.junctionTrackPoint(track, control) };
    this.policeTrackPlans.set(track, plan);
    return plan;
  }

  private junctionTrackPoint(track: Polyline, junction: { x: number; z: number }) {
    const point = track.project(junction.x, junction.z);
    return { s: point.s, distance: point.d, heading: track.sample(point.s)[2] };
  }

  controlledRoadVehicle: Car | null = null;

  /**
   * Vypne či obnoví veřejnou dopravu v božském režimu. Hráče nenechá vystoupit za jízdy:
   * při stání na zastávce vystoupí hned, jinak si vůz nastaví nejbližší bezpečnou zastávku.
   */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.lineOn.clear();
    if (enabled) return;
    const car = this.riding;
    if (car) {
      if (car.dwell > 0.3 && car.stoppedAt >= 0) this.exit(car);
      else if (car.next < car.line.variant.stops.length) car.exitAt = car.next;
    }
    for (const other of this.cars) {
      if (other !== this.riding && other !== this.controlledRoadVehicle && other !== this.workingFerry && !this.workingFunicular?.includes(other)) this.withdraw(other);
    }
  }

  startRoadVehicle(line: Line): Car {
    const kind = line.route.mode === 'trolleybus' ? 'trolleybus' : 'bus';
    const car: Car = { ...this.makeMesh(kind, line), kind, line, s: line.stopS[0],
      next: 0, speed: 0, dwell: 0, stoppedAt: -1, y: this.ctx.player.pos.y, driven: true };
    this.clearSpot(car);
    this.cars.push(car);
    this.controlledRoadVehicle = car;
    this.place(car, this.ctx.player.pos);
    return car;
  }

  /** `leave` = hráč vystoupil: vůz jede dál a zmizí, až když ho není vidět */
  releaseRoadVehicle(leave = false): void {
    const car = this.controlledRoadVehicle;
    if (car && leave) {
      car.temp = true; car.driven = false;
      // zastávku, za kterou hráč zastavil nebo na které odbavoval, vůz znovu neobsluhuje: drive() by ho k ní vrátil
      const { stopS } = car.line;
      if (car.next < stopS.length && (car.dwell > 0 || car.s > stopS[car.next] - 0.3)) car.next++;
    } else if (car) this.removeCar(car);
    this.controlledRoadVehicle = null;
    this.rideTunnel.hide();
    this.underground = false;
  }

  /** Vůz dojel na konec trasy: lanovka a přívoz se otočí, ostatní začnou znovu; cestující vystoupí. */
  private runOut(car: Car): void {
    // vysadit dřív, než se poloha na trase vynuluje; kdo vystoupit nemá kam, zůstane s vozem na konci
    if (car === this.riding && !this.terminusExit(car)) { car.s = car.line.track.length; car.speed = 0; return; }
    if (car.kind === 'funicular' || car.kind === 'ferry') this.turnAround(car);
    else { car.s = 0; car.next = 0; car.speed = 0; this.spacing.remove(car); }
  }

  /** Vysadí cestujícího na konečné. Nenajde-li se místo, zkouší to každý snímek znovu, ale hlásí to jen jednou. */
  private terminusExit(car: Car): boolean {
    this.forceExit(car, !!car.exitWarned);
    car.exitWarned = this.riding === car;
    return !car.exitWarned;
  }

  private turnAround(car: Car): void {
    const other = this.lines.find((l) => l.route === car.line.route && l.variant.dir !== car.line.variant.dir) ?? car.line;
    car.line = other;
    car.s = 0;
    car.next = 0;
    car.speed = 0;
  }

  /** Kdo stojí v místě vozu s hráčem, začne trasu znovu. */
  private clearSpot(car: Spaced): void {
    for (const other of this.cars) if (other !== car && !other.historic && other !== this.controlledRoadVehicle && other !== this.riding && this.spacing.has(other) && this.spacing.touch(car, other)) {
      this.withdraw(other);
      Object.assign(other, { s: 0, next: 0, speed: 0, dwell: 0, stoppedAt: -1 });
    }
  }

  /** místo, za které vůz řízený hráčem nepustí vůz před ním, a rychlost toho vozu */
  wallAhead(): { at: number; pace: number } {
    const car = this.controlledRoadVehicle ?? (this.ghostBody?.line === this.ghost?.line ? this.ghostBody : null);
    return car ? this.spacing.wall(car) : { at: Infinity, pace: 0 };
  }

  /** Vůz na trase, nebo čekající, až na jeho místě bude volno. Vůz s hráčem vjede hned a kdo mu stojí v místě, začne trasu znovu. */
  private enters(car: Car, dt: number): boolean {
    if (this.spacing.has(car)) return true;
    if (car.s === 0 && car.since !== undefined && car.since < (car.cycle ?? 0) && car !== this.riding) return false;
    if (car === this.riding || car.temp) {
      this.clearSpot(car);
    } else {
      if ((car.retry = (car.retry ?? 0) - dt) > 0) return false;
      car.retry = 0.5;
      // rozjetý vůz se uprostřed zavřené trati neobjeví a na trasu, která jí začíná, nevyjede
      if (this.closure.active) {
        const shut = this.closure.ranges(car.line.track);
        if (closedAt(shut, car.s)) { car.s = 0; car.next = 0; }
        if (car.s === 0 && shut.length && shut[0] < (car.line.stopS[1] ?? 0)) return false;
      }
      if (!this.spacing.free(car) || this.watchedEntry(car, 0.5)) return false;
    }
    car.retry = 0;
    this.spacing.add(car);
    car.since = car.s === 0 ? 0 : undefined;
    return true;
  }

  /** tramvaj, kterou hráč řídí v minihře, stojí v cestě ostatním */
  private trackGhost(): void {
    if (this.leftTram && !this.pointSeen(this.leftTram.mesh.position)) this.dropTram();
    const ghost = this.ghost ?? this.leftTram;
    if (this.ghostBody && this.ghostBody.line !== ghost?.line) { this.spacing.remove(this.ghostBody); this.ghostBody = null; }
    if (!ghost) return;
    if (!this.ghostBody) {
      this.ghostBody = { line: ghost.line, kind: 'tram', s: ghost.s, speed: 0, length: TRAM_TYPES.modern.length, dwell: 0, driven: true };
      this.clearSpot(this.ghostBody);
    }
    this.ghostBody.s = ghost.s; this.ghostBody.speed = ghost.speed;
    this.spacing.add(this.ghostBody);
  }

  /** tramvaj, ze které řidič po směně vystoupil: stojí na koleji, dokud ji má hráč na očích */
  private leftTram: Transit['ghost'] = null;
  leaveTram(tram: NonNullable<Transit['ghost']>): void { this.dropTram(); this.leftTram = { ...tram, speed: 0 }; }
  dropTram(): void { if (this.leftTram) this.group.remove(this.leftTram.mesh); this.leftTram = null; }

  private age = 0;
  private filling = true;
  private frame = 0;
  private lastClockJumps = NaN;
  private pointSeen(p: { x: number; y: number; z: number }): boolean { return seenByCamera(this.ctx.camera, p.x, p.y, p.z, this.ctx.collision); }
  /** byl by vůz na svém místě trasy v záběru kamery? Ptá se na čelo, střed a záď */
  private carSeen(car: Car): boolean {
    const { track } = car.line, front = Math.max(car.s, Math.min(car.length / 2, track.length));
    for (let k = 0; k < 3; k++) {
      const [x, z] = track.sample(clamp(front - car.length * k / 2, 0, track.length));
      if (this.pointSeen({ x, y: car.placed ? car.mesh.position.y : this.ctx.collision.groundAt(x, z).y, z })) return true;
    }
    return false;
  }
  /** Všiml by si hráč, že vůz zmizel? Vůz se kreslí a je v záběru nebo hned vedle něj. */
  private shown(car: Car): boolean {
    if (!car.placed || !(car.mesh.visible || car.extra?.some((m) => m.visible))) return false;
    return car.line.track.within(car.s, this.focus.x, this.focus.z, BESIDE) || this.carSeen(car);
  }
  /**
   * Objevil by se vůz v záběru? Pak na trasu ještě nevjede. Kdo ale čeká na výchozí zastávce a dívá se na ni,
   * by se spoje nedočkal: po START_WAIT vteřinách tam proto vůz přijede i tak.
   */
  private watchedEntry(car: Car, dt: number): boolean {
    if (this.filling || !this.carSeen(car)) { car.watchedFor = 0; return false; }
    car.watchedFor = (car.watchedFor ?? 0) + dt;
    const startS = car.line.historic ? watchedStartS(car.line.stopS[0]) : 0;
    const atStart = car.line.historic
      ? watchedStartReleased(car.s, startS, car.watchedFor, car.line.track.within(startS, this.focus.x, this.focus.z, 60))
      : car.s < 1 && car.watchedFor > START_WAIT && car.line.track.within(0, this.focus.x, this.focus.z, 60);
    return !atStart;
  }

  /** je vůz v dohledu hráče? */
  private inSight(car: Pick<Spaced, 'line' | 's'>): boolean {
    const [x, z] = car.line.track.sample(car.s);
    return Math.hypot(x - this.focus.x, z - this.focus.z) < IN_SIGHT;
  }
  /** vůz, jehož konec před uzavírkou už hráč slyšel, a čas do dalšího pokusu o výstup */
  private readonly early: { car: Car | null; wait: number } = { car: null, wait: 0 };
  /** Uzavírka před vozem: cestující vystoupí, a jakmile je vůz mimo dohled, čeká na začátek trasy. Vrátí, že vůz zmizel. */
  private endEarly(car: Car, dt: number): boolean {
    if (car === this.riding) {
      const { early } = this;
      if (early.car !== car) {
        early.car = car; early.wait = 0;
        this.ctx.hud.notify(t('transit.closureEnd'), 'info', 7000);
        this.ctx.audio.announce('Tramvaje a autobusy tu kvůli závodu dál nejedou. Prosíme, vystupte.', 'transit.closureEnd');
      }
      if ((early.wait -= dt) > 0) return false;
      early.wait = 1;
      this.exit(car, true);
      return false;
    }
    if (this.shown(car)) return false;
    car.s = 0; car.next = 0; car.speed = 0;
    this.withdraw(car);
    if (car.temp) this.removeCar(car);
    return true;
  }
  /** vůz mimo provoz: nikomu nestojí v cestě */
  private withdraw(car: Car): void {
    this.spacing.remove(car);
    this.hide(car);
  }

  private hide(car: Car): void {
    car.placed = false;
    car.mesh.visible = false;
    if (car.extra) for (const m of car.extra) m.visible = false;
  }

  private removeCar(car: Car): void {
    this.withdraw(car);
    car.mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose(); // materiál a atlas zůstávají ostatním vozům
    });
    for (const node of car.extra ? [car.mesh, ...car.extra] : [car.mesh]) {
      const b = this.bodyOf.get(node);
      if (b) { for (const id of [b.id, ...(b.parts ?? []), ...(b.boom === undefined ? [] : [b.boom])]) b.batch.deleteInstance(id); this.bodyOf.delete(node); }
      this.group.remove(node);
    }
    const i = this.cars.indexOf(car);
    if (i >= 0) this.cars.splice(i, 1);
  }

  private readonly roadHeight = (x: number, z: number, near: number) => this.floorAt(x, z, near);

  private readonly underpasses = new WeakMap<Polyline, [number, number][]>();
  private bridgeTramRails?: Polyline[];

  /** podjíždí tramvaj na trati v `s` nízkou desku silnice? Pak na ni nevyskočí (viz lowDecks) */
  private underLowDeck(track: Polyline, s: number): boolean {
    let ranges = this.underpasses.get(track);
    if (!ranges) {
      const { collision, terrain, world } = this.ctx;
      const rails = this.bridgeTramRails ??= world.base.bridgeRails.filter((r) => r.t === 'tram').map((r) => new Polyline(Array.from(r.p)));
      this.underpasses.set(track, ranges = lowDecks(track, (x, z) => collision.bridges.deckAt(x, z), (x, z) => terrain.heightAt(x, z),
        (x, z) => collision.bridges.trojaTramAt(x, z) !== null || (collision.bridges.cech?.deckAt(x, z) ?? null) !== null || rails.some((l) => l.project(x, z).d < 8)));
    }
    return inRanges(ranges, s);
  }

  /** podlaha pro vozidlo poblíž výšky `near`; nad korytem jede vždy po mostě, zaplavená ulice pod mostem korytem není */
  private floorAt(x: number, z: number, near: number, under = false): number {
    const { collision, terrain } = this.ctx, ground = collision.groundAt(x, z, near, undefined, undefined, undefined, under);
    return ground.water && terrain.water.pool(x, z) ? collision.groundAt(x, z).y : ground.y;
  }

  /** pozice vozu (a vozů soupravy) podle s */
  private place(car: Car, p: Pick<THREE.Vector3, 'x' | 'z'>): void {
    const track = car.line.track, L = track.length;
    const tunnels = car.line.tunnels;
    const partLengths = car.partLengths, firstPartLen = partLengths?.[0] ?? car.partLen, gap = car.gap;
    const sMid0 = Math.max(0, car.s - firstPartLen / 2);
    // většina vozů je mimo dohled: nic pro ně nealokovat
    const near = track.within(sMid0, p.x, p.z, VIEW[car.kind]);
    if (car === this.riding || car === this.controlledRoadVehicle) { this.rideTunnel.hide(); this.underground = false; }
    if (!near && car !== this.riding && car !== this.controlledRoadVehicle) { this.hide(car); return; }
    const roadVehicle = this.controlledRoadVehicle;
    if (!car.placed && car.kind !== 'ferry' && car.kind !== 'funicular') {
      const under = (x: number, z: number) => car.kind === 'tram' && this.underLowDeck(track, track.project(x, z).s);
      const y = arrivalHeight(track, sMid0, (x, z) => under(x, z) ? null : this.ctx.collision.bridges.deckAt(x, z),
        (x, z, near) => this.floorAt(x, z, near, under(x, z)), (s) => inRanges(tunnels, s));
      if (y !== undefined) { car.y = car.mesh.position.y = y; if (car.extra) for (const m of car.extra) m.position.y = y; }
    }
    car.placed = true;
    let offset = 0;
    for (let k = 0, n = 1 + (car.extra?.length ?? 0); k < n; k++) {
      const mesh = k ? car.extra![k - 1] : car.mesh;
      const partLen = partLengths?.[k] ?? car.partLen;
      const front = car.s - offset;
      const inset = car.kind === 'funicular' ? Math.min(partLen / 2, L / 2) : 0;
      const sMid = car.kind === 'funicular' ? funicularCentre(front, L, ...(this.funicularDock.get(track) ?? [inset, inset] as const)) : clamp(front - partLen / 2, inset, L - inset);
      const [x, z, h] = track.sample(sMid);
      const chordFront = car.kind === 'funicular' ? sMid + inset : front;
      const chordBack = car.kind === 'funicular' ? sMid - inset : front - partLen;
      const [fx, fz] = track.sample(clamp(chordFront, 0, L));
      const [bx, bz] = track.sample(clamp(chordBack, 0, L));
      const street = (car.kind === 'tram' || car.kind === 'bus') && inPrubezna(x,z) && Math.abs(across(x,z)) < 14;
      const under = !street && inRanges(tunnels, sMid), deep = under && (car === this.riding || car === roadVehicle) && car.kind !== 'train';
      // Silniční tunel, který svět má (Letenský), vůz projede po jeho vozovce; ostatní (Blanka) mine mimo dohled.
      const bore = under && car.kind !== 'train' ? transitBoreAt(this.ctx.vehicles?.bores, x, z)?.contact(x, z, 0) : undefined;
      mesh.visible = (!under && !car.veiled) || !!bore || deep;
      if (k === 0 && (car === this.riding || car === roadVehicle)) this.underground = !!bore || deep;
      // po návratu z tunelu se výška na povrchu dohledá znovu
      if (under && !bore && car.kind !== 'train' || car.veiled) car.placed = false;
      if (!mesh.visible) { offset += partLen + gap; continue; }
      const heading = Math.atan2(fx - bx, fz - bz) || h;
      if (car.kind === 'ferry') {
        // hladina úseku řeky, ve kterém přívoz pluje (#31)
        mesh.position.set(x, this.ctx.terrain.waterLevelNear(x, z) + Math.sin(performance.now() / 900 + car.s) * 0.05 + wakeBob(performance.now() / 1000, this.wakeAt(x, z)), z);
        mesh.rotation.set(0, heading, Math.sin(performance.now() / 1300) * 0.015);
        offset += partLen + gap;
        continue;
      }
      // Pod Štefánikovým mostem není tramvajová trať. Také nově
      // přidaný článek (dosud y=0) patří na horní úroveň.
      const upper = street ? this.ctx.collision.groundAt(x,z,50).y : car.kind === 'tram' ? this.ctx.collision.bridges.stefanikDeckAt(x, z) : null;
      const floor = upper ?? bore?.y ?? (deep ? this.ctx.terrain.heightAt(x, z) - RIDE_DEPTH : undefined) ?? this.floorAt(x, z, (k === 0 ? car.y : mesh.position.y) + 3, car.kind === 'tram' && this.underLowDeck(track, sMid));
      // výšku pod mostovkou drží i car.y: z ní vychází výstup a pohled cestujícího (trackPos)
      const gy = car.kind === 'train' ? this.belowRoadDeck(track, x, z, floor) : floor;
      if (k === 0) car.y = gy;
      mesh.position.set(x, car.kind === 'train' ? this.trainHeight(x, z, h, gy) : gy, z);
      if (k === 0 && deep && !bore) this.rideTunnel.show(x, gy, z, heading, sMid);
      if (car.lateral) {
        mesh.position.x -= car.lateral * Math.cos(heading);
        mesh.position.z += car.lateral * Math.sin(heading);
      }
      if (car.kind === 'tram') {
        this.seatTram(mesh, car.historic ? TRAM_SEATS[k ? 'historicTrailer' : 'historicMotor'] : TRAM_SEATS[car.tram ?? 'modern'], track, sMid, heading);
        offset += partLen + gap;
        continue;
      }
      if (car.kind === 'bus' || car.kind === 'trolleybus') {
        const cam = this.ctx.camera.position;
        const dist = Math.hypot(mesh.position.x - cam.x, mesh.position.z - cam.z);
        if (dist < ROAD_SEAT_REACH) {
          const artic = car.partLen > 13;
          const sections = roadUsesSections(artic, car === this.riding, ultraMode.active);
          const seat = (mesh.userData.roadSeat as RoadSeat | undefined) ?? (mesh.userData.roadSeat = roadSeat(artic, !sections && artic));
          seat.artic = sections;
          seat.rigid = !sections && artic;
          seatRoad(seat, mesh.position.x, gy, mesh.position.z, heading, this.roadHeight);
          const fade = dist <= ROAD_SEAT_FADE ? 1 : (ROAD_SEAT_REACH - dist) / (ROAD_SEAT_REACH - ROAD_SEAT_FADE);
          fadeRoadSeat(seat, fade, mesh.position.x, gy, mesh.position.z, heading);
          mesh.position.y = seat.sections[0].y - Math.sin(seat.sections[0].pitch) * (sections ? -ARTIC_FRONT_MID : 0);
          mesh.rotation.set(seat.sections[0].pitch, heading, 0, 'YXZ');
        } else {
          mesh.userData.roadSeat = undefined;
          mesh.rotation.set(0, heading, 0);
        }
        offset += partLen + gap;
        continue;
      }
      if (car.kind === 'funicular') {
        const uphill = car.line.variant.stops[0]?.name === 'Újezd';
        this.setFunicularPose(car, mesh.position.x, mesh.position.z, uphill ? heading + Math.PI : heading, uphill);
        this.setFunicularDoors(car, car.dwell > 0 && car.stoppedAt >= 0);
      } else mesh.rotation.set(0, heading, 0);
      offset += partLen + gap;
    }
  }

  /**
   * Tramvaj se středem v `s` (už stojí na trase): u kamery ji postaví podvozky na kolej a u článkové rozloží články,
   * dál od ní stačí střed vozu na trase a směr tětivy.
   */
  seatTram(mesh: THREE.Object3D, plan: SeatPlan, track: Polyline, s: number, heading: number): void {
    const { position } = mesh;
    if (position.distanceToSquared(this.ctx.camera.position) > SEAT_REACH ** 2) {
      mesh.userData.seat = undefined;
      mesh.rotation.set(0, heading, 0);
      return;
    }
    const old = seatOf(mesh);
    if (old?.rest && old.plan === plan && this.overhead.still(mesh, track, s, position)) {
      position.set(old.rest.x, old.rest.y, old.rest.z);
      mesh.rotation.set(0, old.rest.h, 0);
      return;
    }
    const axis = this.overhead.trackAxis(mesh, track, s, plan.half, position, heading);
    const seat = old?.plan === plan ? old : (mesh.userData.seat = new TramSeat(plan));
    const { x, z, h } = seat.set(seatSections(plan, axis));
    position.set(x, axis.y ?? position.y, z);
    mesh.rotation.set(0, h, 0);
    seat.rest = axis.y === null ? null : { x, y: axis.y, z, h };
  }

  /** strom, který by stál ve výřezu terénu (visel by nad svahem), nebo by větvemi zasahoval do průjezdného profilu lanovky či haly stanice */
  blocksFunicular(x: number, z: number, height: number): boolean {
    const track = this.funicularTrack;
    if (!track) return false;
    if (inUjezdCut(x, z, 0.4)) return true;
    const off = track.project(x, z).d;
    return off < 14 && crownInTrack(x, z, height, off, [...this.funicularPoses].filter(([name]) => HALLS[name]).map(([name, pose]) => ({ name, pose })));
  }

  /** Výška vlakové trati nad podlahou `floor`; pás i vůz ji musí brát odtud, jinak kola a kolejnice nesedí. */
  trainHeight(x: number, z: number, h: number, floor: number): number {
    return slopeTrackHeight(x, z, h, floor, (a, b) => this.drawnTerrain(a, b));
  }

  /** nakreslený terén bez trati a zářezů */
  private drawnTerrain(x: number, z: number): number { return Math.max(this.ctx.terrain.heightAt(x, z), this.ctx.terrain.drawnHeightAt(x, z)); }

  /**
   * Povrch pod kolejí lanovky; pěší podchod pod tratí ji nesmí stáhnout pod terén.
   * Terén se kreslí z trojúhelníků, které jsou místy o decimetry nad hladkou výškou; trať, stanice i vůz stojí nad oběma.
   * Nad 80. metrem má trať vlastní profil (funicularProfile.ts), v zářezech je pod kolejí jejich dno. Mostovka se nepočítá: lávky u Újezdu a pod Hladovou zdí vedou nad tratí, trať by na ně jinak vylezla.
   */
  private funicularGround(x: number, z: number): number {
    const top = Math.max(this.ctx.terrain.heightAt(x, z), this.ctx.terrain.drawnHeightAt(x, z)), rail = this.funicularProfile?.surface(x, z, top) ?? top;
    const y = this.petrinCut?.surface(x, z, rail) ?? rail;
    return this.funicularCut?.surface(x, z, y) ?? y;
  }

  /**
   * Kladná místní osa z míří trvale z kopce. Stupně podlah odpovídají průměrnému sklonu trati, vůz se proto na mírnějším
   * i strmějším úseku nakloní celý; podvozek, lidé, dveře a světla jsou jeho díly.
   */
  setFunicularPose(car: Car, x: number, z: number, heading: number, uphill: boolean): void {
    const pose = funicularPose((px, pz) => this.funicularGround(px, pz), x, z, heading);
    car.mesh.position.set(pose.x, pose.y, pose.z);
    car.mesh.rotation.set(pose.tilt, heading, 0, 'YXZ');
    const lamps = car.mesh.userData.funicularLights as THREE.InstancedMesh[];
    lamps[0].material = uphill ? FUNICULAR_HEAD : FUNICULAR_TAIL;
    lamps[1].material = uphill ? FUNICULAR_TAIL : FUNICULAR_HEAD;
    car.y = pose.seat;
  }

  /** záře svítilen vozu: každý konec sedí na svém článku a drží s ním sklon (`beams.ts`) */
  beams(car: Car, slope: (x: number, y: number, z: number, h: number) => number, add: (b: BeamSource) => void): void {
    if (car.kind === 'ferry') return;
    const last = car.extra?.length ? car.extra[car.extra.length - 1] : car.mesh, brake = car.dwell > 0, m = this.lampMatrix;
    for (const end of ['head', 'tail'] as const) {
      const node = end === 'head' ? car.mesh : last, fine = this.ultra?.lampSpot(node, end), own = node.userData.lamps as LampSpots;
      let spot = fine?.spot ?? own[end], as = end;
      if (car.kind === 'funicular') {
        // vozy se neotáčejí: do kopce svítí bíle horní konec
        const up = (car.mesh.userData.funicularLights as THREE.InstancedMesh[])[0].material === FUNICULAR_HEAD;
        if (up) as = end === 'head' ? 'tail' : 'head';
        const dir = end === 'head' ? 1 : -1;
        spot = { x: 0.81, y: funicularBay(dir > 0 ? 0 : 3).floor + 0.57, z: dir * 6.08 };
      }
      // vlak bez vlastních koncových světel má stejná svítidla na obou koncích
      spot ??= { x: 0.85, y: 1.15, z: (end === 'head' ? 1 : -1) * (car.partLen / 2 + 1) };
      const road = end === 'tail' ? car.mesh.userData.roadSeat as RoadSeat | undefined : undefined;
      if (road?.artic) {
        const rear = road.sections[1];
        this.roadEuler.set(rear.pitch, rear.h, 0, 'YXZ');
        this.roadQuat.setFromEuler(this.roadEuler);
        m.compose(this.roadPos.set(rear.x, rear.y, rear.z), this.roadQuat, this.roadScale);
        this.roadLamp.x = spot.x; this.roadLamp.y = spot.y; this.roadLamp.z = spot.z - ARTIC_REAR_MID;
        spot = this.roadLamp;
      } else endMatrix(node, end, m);
      const b = lampBeam(spot, as, fine?.matrix ?? m, road?.artic ? road.sections[1].y : node.position.y, slope(node.position.x, node.position.y, node.position.z, node.rotation.y), brake);
      b.wide = car.kind === 'bus' || car.kind === 'trolleybus';
      if (car.kind === 'tram' && end === 'head') b.cone = () => this.cones(car, b, (x, z) => this.ctx.collision.groundAt(x, z, node.position.y + 3).y);
      add(b);
    }
  }

  setFunicularDoors(car: Car, open: boolean): void {
    car.mesh.userData.doorTarget = +open;
  }

  updateFunicularDoors(car: Car, dt: number): void {
    const { doorTarget = 0, doorFraction, funicularDoors } = car.mesh.userData;
    const fraction = doorFraction + clamp(doorTarget - doorFraction, -dt, dt);
    car.mesh.userData.doorFraction = fraction;
    const eased = fraction * fraction * (3 - 2 * fraction);
    for (const panel of funicularDoors as THREE.Mesh[]) panel.position.z = panel.userData.slide * eased;
  }

  /** střed a směr soupravy: usazená tramvaj podle konců karoserie, ostatní podle trasy */
  private bodyPose(c: Car): { x: number; z: number; h: number } {
    const first = seatOf(c.mesh), rear = c.extra?.length ? c.extra[c.extra.length - 1] : c.mesh, last = seatOf(rear);
    if (!first || !last || !c.mesh.visible || !rear.visible) return consistPose(c.line.track, c.s, c.length);
    const a = first.end(1), b = last.end(-1), h = Math.atan2(a.x - b.x, a.z - b.z);
    if (rear === c.mesh) return { x: c.mesh.position.x, z: c.mesh.position.z, h };
    const p = first.end(-1), q = last.end(1);
    return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, h };
  }

  /**
   * Vozy MHD pro provoz aut a chodce: střed a směr celé soupravy (čelo je car.s) a její délka. U dvojice
   * krátkých tramvají a vlaku tedy obdélník přes všechny vozy, ne délka soupravy kolem středu prvního vozu.
   */
  roadBodies(): RoadBody[] {
    const out: RoadBody[] = [];
    // i opuštěná tramvaj, která ještě stojí v záběru, je pro auta překážkou
    const tram = this.ghost ?? this.leftTram;
    if (tram) {
      const { line, s, speed, mesh } = tram, length = TRAM_TYPES.modern.length;
      out.push({ id: mesh.uuid, driver: tram === this.ghost, x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, h: mesh.rotation.y, speed, length, kind: 'tram', track: line.track, front: s, dwell: 0 });
    }
    for (const c of this.cars) {
      if (c === this.workingFerry || c.kind === 'funicular' || !(c.mesh.visible || c.extra?.some((m) => m.visible))) continue;
      const { x, z, h } = this.bodyPose(c);
      // kolej a čelo na ní (chodci počítají dráhu po koleji i v oblouku) a zbývající stání v zastávce (#109)
      out.push({ id: c.mesh.uuid, x: c.lateral ? c.mesh.position.x : x, y: c.y, z: c.lateral ? c.mesh.position.z : z, h, speed: c.speed, length: c.length, kind: c.kind, track: c.line.track, front: c.s, dwell: Math.max(0, c.dwell) });
    }
    return out;
  }

  /** Road bodies in the camera's immediate radius, avoiding full-route samples for distant visible services. */
  cameraBodiesNear(x: number, z: number, radius: number): RoadBody[] {
    const out: RoadBody[] = [];
    for (const c of this.cars) {
      // vůz, kterým hráč jede, není překážka: rameno kamery by zkrátil a nechal objektiv těsně nad střechou
      if (c === this.riding && c.kind !== 'ferry') continue;
      if (c === this.workingFerry || c.kind === 'funicular' || !(c.mesh.visible || c.extra?.some(m => m.visible))) continue;
      // The lead mesh may be one full consist length away from its centre, so this is a conservative prefilter.
      if (Math.hypot(c.mesh.position.x - x, c.mesh.position.z - z) > radius + c.length + 3) continue;
      const nodes = c.kind === 'tram' ? [c.mesh, ...(c.extra ?? [])].filter((n) => n.visible) : [];
      if (nodes.length && nodes.every(seatOf)) {
        // tramvaj po článcích: obdélník přes celou soupravu by v oblouku mířil mimo ni
        for (const n of nodes) seatOf(n)!.poses.forEach((p, i) => {
          const s = seatOf(n)!.plan.sections[i], length = s.z1 - s.z0;
          if (Math.hypot(p.x - x, p.z - z) <= radius + Math.hypot(length, 3) / 2) out.push({ id: n.uuid, x: p.x, y: n.position.y, z: p.z,
            h: p.h, speed: c.speed, length, kind: c.kind, track: c.line.track, front: c.s, dwell: Math.max(0, c.dwell) });
        });
        continue;
      }
      const { x: cx, z: cz, h } = consistPose(c.line.track, c.s, c.length);
      if (Math.hypot(cx - x, cz - z) > radius + Math.hypot(c.length, 3) / 2) continue;
      out.push({ id: c.mesh.uuid, x: c.lateral ? c.mesh.position.x : cx, y: c.y, z: c.lateral ? c.mesh.position.z : cz,
        h, speed: c.speed, length: c.length, kind: c.kind, track: c.line.track, front: c.s, dwell: Math.max(0, c.dwell) });
    }
    return out;
  }

  private offerBoarding(): void {
    if (!this.enabled) return;
    const p = this.ctx.player.pos;
    for (const car of this.cars) {
      if (car === this.workingFerry || this.workingFunicular?.includes(car) || car.dwell <= 0.5 || car.temp) continue;
      if (!car.mesh.visible && !(car.extra?.some((m) => m.visible))) continue;
      if (!this.lineActive(car.line)) continue;
      const d = this.distToCar(car, p.x, p.z);
      if (d > (car.kind === 'ferry' ? 9 : car.extra ? 6 : car.length / 2 + 4)) continue;
      const v = car.line.variant;
      const kind = what(car.kind);
      const service = car.kind === 'funicular' ? kind : car.line.route.short;
      const label = car.historic
        ? t('transit.historic41.board', { headsign: v.headsign })
        : t('transit.board', { what: car.kind === 'funicular' ? kind : `${kind} ${car.line.route.short}`, service, headsign: v.headsign });
      const towardsUjezd = car.kind === 'tram' && this.guideTram() &&
        v.stops[car.stoppedAt]?.name === 'Malostranské náměstí' && this.willServeStop(car, 'Újezd');
      this.ctx.offerInteraction({
        key: 'KeyE', label: towardsUjezd ? t('transit.boardUjezd', { label, service }) : label,
        dist: d * 0.2, action: () => this.board(car),
      });
    }
  }

  private maybeHoldTramDoors(car: Car, p: { x: number; z: number }, dt: number): void {
    const pole = this.stopPolePos(car);
    if (!pole) return;
    const playerDist = Math.hypot(pole[0] - p.x, pole[1] - p.z);
    if (playerDist > TRAM_HOLD_DIST) return;
    const prev = this.prevPlayerPos;
    const moved = prev ? Math.hypot(p.x - prev.x, p.z - prev.z) : 0;
    const prevDist = prev ? Math.hypot(pole[0] - prev.x, pole[1] - prev.z) : playerDist;
    const standingOrApproaching = moved <= 0.25 * Math.max(dt, 0.001) || playerDist < prevDist - 0.05 * Math.max(dt, 0.001);
    if (!shouldHoldTramDoors({
      kind: car.kind,
      dwell: car.dwell,
      heldThisStop: !!car.heldStop,
      riding: car === this.riding,
      playerOnFoot: this.ctx.player.mode === 'foot',
      playerDist,
      standingOrApproaching,
      blockedBehind: this.spacing.holding(car),
    })) return;
    car.dwell += TRAM_HOLD_EXTRA_SECONDS;
    car.heldStop = true;
    car.heldExtra = TRAM_HOLD_EXTRA_SECONDS;
  }

  private stopPolePos(car: Car): [number, number] | null {
    if (car.stoppedAt < 0 || car.stoppedAt >= car.line.stopS.length) return null;
    const [tx, tz, th] = car.line.track.sample(car.line.stopS[car.stoppedAt]);
    const [rx, rz] = rightOf(th);
    const sx = tx + rx * STOP_SIDE, sz = tz + rz * STOP_SIDE;
    const pole = this.poles.get(`${sx},${sz}`);
    return pole ? [pole.x, pole.z] : [sx, sz];
  }

  /** vzdálenost hráče k vozu (u soupravy, vlaku a dvojice tramvají k nejbližšímu bodu soupravy) */
  private distToCar(car: Car, x: number, z: number): number {
    if (!car.extra) return Math.hypot(car.mesh.position.x - x, car.mesh.position.z - z);
    let best = Infinity;
    for (let s = car.s; s >= car.s - car.length; s -= 4) {
      const [tx, tz] = car.line.track.sample(s);
      best = Math.min(best, Math.hypot(tx - x, tz - z));
    }
    return best;
  }

  /** informace na zastávkách: přístaviště přívozu, odjezdová tabule nádraží, noční tramvaje */
  private offerInfo(): void {
    const p = this.ctx.player.pos;
    for (const f of this.ferryStops) {
      if (beyond(f, p, 12)) continue;
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d > 12) continue;
      this.ctx.offerInteraction({ key: 'KeyE', label: t('transit.ferryTimetable', { line: f.route.short }), dist: d + 2, action: () => this.ferryInfo(f.route, f.name) });
    }
    for (const r of this.railPoints) {
      if (beyond(r, p, 25)) continue;
      const d = Math.hypot(r.x - p.x, r.z - p.z);
      if (d > 25) continue;
      this.ctx.offerInteraction({ key: 'KeyE', label: t('transit.trainBoard', { station: r.st.name }), dist: d + 1, action: () => this.openBoard(r.st) });
      break;
    }
    const sec = this.ctx.time.seconds;
    // označník: odjezdy denních i nočních linek, i když už dnes nic nejede
    let at: (typeof this.stops)[number] | null = null, near = STOP_INFO_RADIUS;
    for (const st of this.stops) {
      if (!st.calls.length || beyond(st, p, 25)) continue;
      let d = Math.hypot(st.x - p.x, st.z - p.z);
      if (d > 25) continue;
      const pole = this.poles.get(`${st.x},${st.z}`);
      if (pole) d = Math.min(d, Math.hypot(pole.x - p.x, pole.z - p.z));
      if (d < near) { near = d; at = st; }
    }
    const departures = at ? this.departures.read(at, this, sec) : '';
    const holidayNight = holidayNightEvery(this.date, sec) !== null;
    const nightHours = sec >= 23 * 3600 || sec < 5 * 3600;
    const linkedNight = this.linkedNight.read(at, this, sec, this.nightStops);
    if (nightHours || holidayNight) for (const n of this.nightStops) {
      if (n.name === linkedNight || beyond(n, p, 20)) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d >= 20) continue;
      const night = at?.mode === 'tram' && at.name === n.name ? this.departures.readNight(at, this, sec) : '';
      const label = t('transit.nightBoard', { stop: n.name });
      this.ctx.offerInteraction({ key: 'KeyE', label: night ? label + '\n' + night : label, dist: d + 1, action: () => this.nightBoard(n.name) });
    }
    if (at) {
      const st = at;
      const dirs = departures ? [] : stopDirection(st.calls);
      const label = dirs.length === 1 ? t('transit.stopBoardDir', { stop: st.name, dir: dirs[0] }) : t('transit.stopBoard', { stop: st.name });
      this.ctx.offerInteraction({ key: 'KeyE', label: departures ? label + '\n' + departures : label, dist: near + 2, action: () => this.stopBoard(st) });
    }
    else this.offerHistoricTimetable();
  }

  /** odjezdy ze zastávky: kdy přijede nejbližší vůz, jak často linka jezdí a do kdy; po posledním spoji čas prvního */
  stopBoard(st: (typeof this.stops)[number]): void {
    const sec = this.ctx.time.seconds, calls = st.calls.filter(({ line, i }) => i < line.variant.stops.length - 1)
      .map(({ line, i }) => ({ line, i, call: stopStatus(line, i, this, sec).call }));
    const dirs = stopDirection(calls);
    // zastávka za začátkem uzavírky: vozy končí před ní
    const shut = (c: (typeof calls)[number]) => c.call.running && stopShut(c, this.closure);
    const row = ({ line, i, call }: (typeof calls)[number]) => {
      const closed = shut({ line, i, call });
      const wait = call.running && !closed ? stopDepartureWait(line, i, this, sec) : Infinity;
      const every = Math.max(1, Math.round(call.every / 60));
      const when = closed ? t('transit.stopClosed') : !call.running ? call.first === undefined ? t('transit.noDepartures') : t('transit.stopFirst', { time: fmtTime(call.first) })
        : Number.isFinite(wait) ? wait < 45 ? t('transit.stopNow') : t('transit.stopIn', { min: Math.round(wait / 60) }) : t('transit.stopWithin', { min: every });
      const last = call.running && call.last !== undefined ? t('transit.stopLast', { min: every, time: fmtTime(call.last) }) : '';
      return { order: Number.isFinite(wait) ? wait : call.running && !closed ? 86400 : 1e6 + (call.first ?? 0), html: `<tr><td>${departureBadge(line.route.mode, line.route.short)}</td><td>${line.variant.headsign}</td><td>${when}</td><td><small>${last}</small></td></tr>` };
    };
    const rows = calls.map(row).sort((a, b) => a.order - b.order), first = firstCall(calls.map((c) => c.call), sec);
    const text = !calls.length ? t('transit.stopTerminal') : calls.some((c) => c.call.running) ? ''
      : !first ? t('transit.noDepartures') : t(first.tomorrow ? 'transit.stopDone' : 'transit.stopNotYet', { time: fmtTime(first.time) });
    const k = this.historicLine.stopS.findIndex((s) => { const [x, z] = this.historicLine.track.sample(s); return Math.hypot(x - st.x, z - st.z) < 12; });
    const opts = k < 0 ? [] : [{ label: t('transit.historic41.timetablePrompt', { stop: st.name }), action: () => this.openHistoricTimetable(k) }];
    const linkedNight = this.linkedNight.read(st, this, sec, this.nightStops);
    if (linkedNight !== null) {
      opts.push({ label: t('transit.nightBoard', { stop: linkedNight }), action: () => this.nightBoard(linkedNight) });
    }
    const ticket = t(this.ctx.economy.hasValidTicket() ? 'transit.ticketValidPrague' : 'transit.noTicketHint');
    const dir = dirs.length ? `<p class="stop-dir"><small>${t('transit.stopDirection', { dir: dirs.slice(0, 3).join(', ') })}</small></p>` : '';
    this.ctx.hud.dialog(t('transit.departuresTitle', { station: st.name }), `${dir}${text ? `<p><b>${text}</b></p>` : ''}<table style="width:100%;font-size:13px;font-variant-numeric:tabular-nums">${rows.map((r) => r.html).join('')}</table><small>${ticket}</small>`, opts);
  }

  private offerHistoricTimetable(): void {
    const p = this.ctx.player.pos;
    const nearby: [number, number][] = [];
    for (let i = 0; i < this.historicLine.stopS.length; i++) {
      const [x, z] = this.historicLine.track.sample(this.historicLine.stopS[i]);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d > 12 || nearby.some(([px, pz]) => Math.hypot(px - x, pz - z) < 8)) continue;
      nearby.push([x, z]);
      const stop = this.historicLine.variant.stops[i];
      this.ctx.offerInteraction({
        key: 'KeyE',
        label: t('transit.historic41.timetablePrompt', { stop: stop.name }),
        dist: d + 1,
        action: () => this.openHistoricTimetable(i),
      });
    }
  }

  /** Show the timetable even during the off-season; modelled seasons are labelled explicitly. */
  openHistoricTimetable(index: number): void {
    const stop = this.historicLine.variant.stops[index];
    if (!stop) return;
    const day = this.ctx.time.today;
    const documentedActivities = modeRules[this.ctx.gameMode].documentedActivities;
    const state = line41DayForMode(day, documentedActivities);
    let status: string;
    if (state === 'unpublished') status = t('transit.historic41.unpublished');
    else if (state === 'offSeason') {
      status = line41WinterBreak(day)
        ? t('transit.historic41.winterPause')
        : t('transit.historic41.offSeason');
    } else if (state === 'noService') status = t('transit.historic41.noService');
    else if (state === 'modelSchedule') {
      const times = line41DeparturesAtStop(day, this.ctx.time.seconds, index, 3, documentedActivities);
      status = times.length
        ? t('transit.historic41.modelSchedule', { times: times.map(fmtTime).join(', ') })
        : t('transit.historic41.modelFinished');
    } else if (line41DeparturePrecision(day, documentedActivities) === 'approximate') status = t('transit.historic41.approximate');
    else {
      const times = line41DeparturesAtStop(day, this.ctx.time.seconds, index, 3, documentedActivities);
      status = times.length
        ? t('transit.historic41.next', { times: times.map(fmtTime).join(', ') })
        : t('transit.historic41.finished');
    }

    const route = this.historicLine.variant.stops.map((s, i) =>
      HISTORIC_41_STOPS[i].onRequest ? t('transit.historic41.onRequestStop', { stop: s.name }) : s.name,
    ).join(' → ');
    const fare = t('transit.historic41.fare', { price: formatKc(HISTORIC_41_FARE) });
    this.ctx.hud.dialog(
      t('transit.historic41.timetableTitle', { stop: stop.name }),
      `<p>${status}</p><p>${t('transit.historic41.route', { stops: route })}</p><p>${fare}</p>`,
      [],
    );
  }

  /** stav přívozu: sezóna, provozní doba a nejbližší odjezdy z přístaviště */
  ferryInfo(route: TransitRoute, pier: string): string {
    const now = this.ctx.time.seconds;
    const st = routeStatus(route, this.date, now);
    // I mimo provoz / sezónu mohou být v rozpise další odjezdy (po půlnoci nebo zítřejší); tabule je ukáže.
    const deps = ferryDepartures(route, pier, this.date, now);
    const showTomorrow = (sec: number) => sec >= 86400 ? t('transit.ferryTomorrow', { time: fmtTime(sec) }) : fmtTime(sec);
    let msg: string;
    if (!deps.length && st.reason) msg = `⛴ ${st.reason}`;
    else msg = t('transit.ferryDeps', { line: route.short, long: route.long, pier, deps: deps.length ? t('transit.ferryDepsList', { times: deps.map(showTomorrow).join(', ') }) : t('transit.ferryByTimetable') });
    this.ctx.hud.notify(msg, st.running || deps.length ? 'info' : 'bad', 6000);
    return msg;
  }

  /** noční tramvaje ze zastávky: nejbližší odjezdy podle jízdního řádu, výběr spoje přeskočí čekání */
  nightBoard(stop: string): void {
    const sec = this.ctx.time.seconds;
    const rows: string[] = [];
    const rides = nightConnections(stop, this.lines, this.date, sec);
    for (const { line, next } of rides) {
      rows.push(`<tr><td>${departureBadge(line.route.mode, line.route.short)}</td><td>${line.variant.headsign}</td><td>${next.map(fmtTime).join(', ')}</td></tr>`);
    }
    rides.sort((a, b) => a.wait - b.wait);
    const opts = rides.slice(0, 8).map((r) => ({
      label: `${fmtTime(r.next[0])} ${r.line.route.short} → ${r.line.variant.headsign}`,
      action: () => this.ctx.fade(() => this.rideNight(r.line, r.from, r.wait)),
    }));
    const text = rows.length ? `${stop === NIGHT_HUB ? `${t('transit.hubText')} ` : ''}${t('transit.nightText')}` : t('transit.noDepartures');
    this.ctx.hud.dialog(t('transit.nightTitle', { stop }), `${text}<table style="width:100%;font-size:13px;margin-top:6px">${rows.join('')}</table>`, opts);
  }

  /** nástup do noční tramvaje z tabule: vůz linky přijede na zastávku, hodiny se neposouvají */
  private rideNight(line: Line, from: number, wait: number): void {
    const car = this.cars.find((c) => c.line === line);
    if (!car || this.riding || this.ctx.player.mode !== 'foot') return;
    this.spacing.remove(car);
    Object.assign(car, { s: line.stopS[from], speed: 0, dwell: DWELL.tram, stoppedAt: from, next: from + 1 });
    if (wait > 60) this.ctx.hud.notify(t('transit.waitTram', { line: line.route.short, min: Math.round(wait / 60) }), 'info', 3000);
    this.place(car, this.ctx.player.pos);
    this.board(car);
  }

  // ---------- vlaky: odjezdová tabule a jízda ----------
  /** varianta vlaku pro odjezd (linka, směr), která staví na nádraží a pokračuje na další nádraží ve výřezu */
  railLineFor(short: string, dir: number, station: string): { line: Line; from: number } | null {
    let best: { line: Line; from: number } | null = null;
    for (const l of this.lines) {
      if (l.route.mode !== 'rail' || l.route.short !== short) continue;
      const i = l.variant.stops.findIndex((s) => s.name === station);
      if (i < 0 || i >= l.variant.stops.length - 1) continue;
      const cand = { line: l, from: i };
      if (l.variant.dir === dir) return cand;
      best ??= cand;
    }
    return best;
  }

  /** nejbližší odjezdy z nádraží, na které lze ve hře nastoupit */
  upcoming(st: RailStation, n = 8): { t: number; short: string; headsign: string; dir: number; platform: string; ride: { line: Line; from: number } | null }[] {
    const now = this.ctx.time.seconds % 86400;
    const out = [];
    const list = st.departures;
    let i = list.findIndex((d) => d[0] >= now);
    if (i < 0) i = 0;
    for (let k = 0; k < list.length && out.length < n; k++) {
      const [dep, short, headsign, dir, platform] = list[(i + k) % list.length];
      out.push({ t: dep, short, headsign, dir, platform, ride: this.railLineFor(short, dir, st.name) });
    }
    return out;
  }

  openBoard(st: RailStation): void {
    if (!this.enabled) return;
    const deps = this.upcoming(st, 8);
    const rows = deps.map((d) => `<tr><td>${fmtTime(d.t)}</td><td>${departureBadge('rail', d.short)}</td><td>${d.headsign}</td><td>${d.platform ? t('transit.platform', { n: d.platform }) : ''}</td></tr>`).join('');
    const ticket = t(this.ctx.economy.hasValidTicket() ? 'transit.ticketValidPrague' : 'transit.noTicketHint');
    const opts: { label: string; action: () => void; secondary?: boolean }[] = deps.filter((d) => d.ride).slice(0, 6).map((d) => ({
      label: `${fmtTime(d.t)} ${d.short} → ${d.headsign}`,
      action: () => this.chooseDestination(st, d.t, d.ride!.line, d.ride!.from),
    }));
    this.ctx.hud.dialog(t('transit.departuresTitle', { station: st.name }), `<table style="width:100%;font-size:13px;font-variant-numeric:tabular-nums">${rows || `<tr><td>${t('transit.noDepartures')}</td></tr>`}</table><small>${ticket}</small>`, opts);
  }

  private chooseDestination(st: RailStation, dep: number, line: Line, from: number): void {
    const canBoard = () => this.enabled && this.ctx.outdoors && !this.riding && this.ctx.player.mode === 'foot';
    const stops = line.variant.stops;
    const opts: { label: string; action: () => void }[] = [];
    for (let i = from + 1; i < stops.length && opts.length < 8; i++) {
      const dt = (stops[i].t ?? 0) - (stops[from].t ?? 0);
      opts.push({ label: `${stops[i].name}${dt > 0 ? ` · ${Math.round(dt / 60)} min` : ''}`, action: () => { if (canBoard()) this.rideTrain(dep, line, from, i); } });
    }
    setTimeout(() => {
      if (!canBoard()) return;
      this.ctx.hud.dialog(`${line.route.short} → ${line.variant.headsign}`, t('transit.trainWhere', { time: fmtTime(dep), station: st.name }), opts);
    }, 0);
  }

  /** nástup do vlaku z tabule: čekání na odjezd se přeskočí, vlak stojí u nástupiště */
  rideTrain(dep: number, line: Line, from: number, to: number): Car | null {
    if (!this.enabled) return null;
    const wait = waitFor(dep, this.ctx.time.seconds);
    const { mesh, extra, length, partLen, gap } = this.makeMesh('train', line);
    const car: Car = { line, s: line.stopS[from], speed: 0, dwell: 6, next: from + 1, mesh, stoppedAt: from, kind: 'train', length, partLen, gap, y: 0, extra, temp: true, exitAt: to };
    this.cars.push(car);
    if (wait > 60) {
      this.ctx.hud.notify(t('transit.waitTrain', { line: line.route.short, min: Math.round(wait / 60) }), 'info', 3000);
    }
    this.place(car, this.ctx.player.pos);
    this.board(car);
    return car;
  }

  /** linka spoje z jízdního řádu a pořadí jeho zastávek; metro a linky mimo mapu vůz nemají */
  scheduledLine(route: string, dir: number, fromStop: string, toStop: string): { line: Line; from: number; to: number } | null {
    for (const line of this.lines) {
      if (line.route.id !== route || line.variant.dir !== dir || line.historic) continue;
      const from = line.variant.stops.findIndex((s) => s.id === fromStop);
      const to = line.variant.stops.findIndex((s, i) => i > from && s.id === toStop);
      if (from >= 0 && to >= 0) return { line, from, to };
    }
    return null;
  }

  /** Vůz k odjezdu, který si samostatný život naplánoval. V cílové zastávce postava vystoupí a vůz pokračuje na konečnou. */
  rideScheduled({ line, from, to }: { line: Line; from: number; to: number }): void {
    if (!this.enabled || this.riding) return;
    const kind = KIND_OF[line.route.mode];
    const tram = kind === 'tram' ? TRAM_TYPES[tramForTrip(line.route.short, line.variant.dir, 0, 0.5)] : undefined;
    const car: Car = { line, s: line.stopS[from], speed: 0, dwell: 4, next: from + 1, stoppedAt: from, kind, y: 0, tram: tram?.kind, temp: true, exitAt: to,
      ...this.makeMesh(kind, line, tram) };
    this.cars.push(car);
    this.place(car, this.ctx.player.pos);
    this.board(car);
  }

  board(car: Car): void {
    if (!this.enabled || car === this.workingFerry || (this.riding && this.riding !== car)) return;
    const { player, hud, rig, economy } = this.ctx;
    if (car.historic && !economy.spend(HISTORIC_41_FARE, t('transit.historic41.fareLog'))) {
      hud.notify(t('ticket.noMoney'), 'bad');
      return;
    }
    this.riding = car;
    // Nástup u dveří proběhne po kroku kamery. Připrav běžný interiér dřív, než do něj kamera přejde.
    const body = this.bodyOf.get(car.mesh), kind = this.rideKind(car);
    if (body && kind && !this.ultra?.draws(car.mesh)) this.prepareRideBody(kind, body.batch);
    this.clearExitTimer();
    if (this.inside === null) this.footView = rig.firstPerson;
    this.inside = true;
    this.seatTurned = false;
    player.mode = 'transit';
    player.setVisible(false);
    // pohled zvenku (V): kamera za koncem vozu a šikmo k němu, ne nad střechou
    const open = kind === null;
    rig.setMode(open ? 14 : car.kind === 'train' ? 34 : Math.max(14, car.length / 2 + 10), open ? 3 : 1.6, true);
    // v úzké ulici se kamera zvedne nad vlastní tramvaj nebo autobus, místo aby do nich zajela
    rig.ownLength = car.kind === 'tram' || car.kind === 'bus' ? car.length : 0;
    this.inspected = false;
    const v = car.line.variant;
    const w = car.historic ? t('transit.historic41.vehicle')
      : car.kind === 'funicular' ? t('transit.kind.funicular') : `${t(`transit.kind.${car.kind}`)} ${car.line.route.short}`;
    const dest = car.exitAt !== undefined ? t('transit.exitAt', { stop: v.stops[car.exitAt]?.name ?? '' }) : '';
    if (car.kind !== 'tram' || !this.guideTram()) hud.notify(t('transit.boarded', { what: w, headsign: v.headsign, dest }), 'info', 6000);
    if (!car.historic && !this.onDuty() && !economy.hasValidTicket(car.kind === 'funicular' ? 'funicular' : undefined)) hud.notify(t('transit.noTicketWarn'), 'bad', 5000);
    if (car.kind === 'train' || car.kind === 'ferry') this.ctx.audio.chime();
    else if (car.kind === 'tram') this.ctx.audio.tramBell();
    else this.ctx.audio.bell();
    for (const f of this.onRide) f(car);
  }

  private exitTimer: ReturnType<typeof setTimeout> | null = null;
  private clearExitTimer(): void {
    if (this.exitTimer !== null) { clearTimeout(this.exitTimer); this.exitTimer = null; }
  }

  private announce(car: Car): void {
    const st = car.line.variant.stops[car.stoppedAt];
    if (!st) return;
    const key = car.kind === 'train' ? 'transit.stop.train' : car.kind === 'ferry' ? 'transit.stop.ferry' : 'transit.stop.other';
    const params = { name: st.name };
    this.ctx.hud.notify(t(key, params), 'info', 3000);
    this.ctx.audio.announce(st.name, key, params);
    if (car.exitAt !== undefined && car.stoppedAt === car.exitAt) {
      this.ctx.hud.notify(t('transit.destination', { name: st.name }), 'good', 3000);
      this.clearExitTimer();
      this.exitTimer = setTimeout(() => {
        this.exitTimer = null;
        if (this.riding === car && car.exitAt !== undefined && car.stoppedAt === car.exitAt) this.exit(car);
      }, 1500);
    }
  }

  /** odjezd ze zastávky: zvonek, u vlaku a přívozu hlášení příští stanice */
  private departed(car: Car): void {
    if (car.kind === 'train' || car.kind === 'ferry') {
      const next = car.line.variant.stops[car.next];
      if (next) {
        // na obrazovce v jazyce rozhraní, hlášení vždy česky
        const key = car.kind === 'train' ? 'transit.next.train' : 'transit.next.ferry';
        const params = { name: next.name };
        this.ctx.hud.notify(t(key, params), 'info', 3500);
        this.ctx.audio.announce(`${car.kind === 'train' ? 'Příští stanice' : 'Příští přístaviště'} ${next.name}`, key, params);
      }
    } else if (car.kind === 'tram') this.ctx.audio.tramBell();
    else this.ctx.audio.bell();
  }

  private updateRideCamera(car: Car): void {
    const { player, rig, input } = this.ctx;
    const pos = car.mesh.visible || car.kind !== 'train' ? car.mesh.position : this.trackPos(car);
    player.pos.copy(pos);
    player.speed = car.speed;
    rig.target.copy(pos);
    if (input.pressed('KeyV') && !input.uiOpen && !this.rideTunnel.shown) this.inside = !this.inside;
    this.updateSeat(car);
  }

  private updateRide(dt: number): void {
    const car = this.riding!;
    const { input, hud, economy } = this.ctx;
    // revizor
    if (!car.historic && !this.inspected && !this.onDuty() && car.speed > 2 && Math.random() < dt * 0.012) {
      this.inspected = true;
      if (!economy.hasValidTicket(car.kind === 'funicular' ? 'funicular' : undefined)) {
        economy.spend(1200, t('transit.fineLog'), true);
        hud.notify(t('transit.fine'), 'bad', 6000);
        this.ctx.audio.announce('Dobrý den, přepravní kontrola, vaše jízdenky prosím.', 'caption.inspection');
      } else hud.notify(t('transit.inspectionOk'), 'good', 3000);
    }
    if (this.canGetOff(car)) {
      const st = car.line.variant.stops[car.stoppedAt];
      this.ctx.offerInteraction({ key: 'KeyE', label: t('transit.getOff', { name: st?.name ?? t('transit.stopGeneric') }), onButton: t('transit.getOffShort'), dist: 0, action: () => this.exit(car) });
    }
    if (input.pressed('Tab') && !input.uiOpen && this.canSkipStop) {
      // přeskočit na další zastávku (hodiny běží dál podle skutečného času)
      const { line, next } = car, target = line.stopS[next];
      void this.ctx.fade(() => {
        // během zatmění mohl člověk vystoupit nebo vůz zastávku obsloužit či minout
        if (this.riding !== car || car.line !== line || car.next !== next || !this.canSkipStop) return;
        this.spacing.remove(car);
        car.s = target - 0.5;
        car.speed = 1;
      });
    }
  }

  /** hráč je ve službě: nepotřebuje jízdenku a revizor ho nekontroluje */
  onDuty: () => boolean = () => false;
  /** pohled revizora na cestujícího: zapíše oko a směr; null = hráč sedí na svém místě */
  private attending: ((out: { pos: THREE.Vector3; heading: number }) => void) | null = null;
  private attendPitch = 0;
  /** revizor se postaví k cestujícímu (null = zpět na místo) */
  attend(view: ((out: { pos: THREE.Vector3; heading: number }) => void) | null, pitch = 0): void {
    if (!view && !this.attending) return;
    this.attending = view;
    this.attendPitch = pitch;
    this.seatTurned = false;
    if (view) this.inside = true;
  }

  /** hráč se dívá ze sedadla (V přepíná pohled zvenku); mimo jízdu null */
  private inside: boolean | null = null;
  private footView = false;
  private seatTurned = false;
  private seatNode: THREE.Object3D | null = null;
  private readonly seat = { pos: new THREE.Vector3(), heading: 0 };
  private rideKind(car: Car): RideKind | null {
    if (car.historic) return 'historic';
    if (car.kind === 'tram') return car.tram ?? 'modern';
    if (car.kind === 'trolleybus') return 'trolley';
    if (car.kind === 'bus') return articulatedBus(car.line.route.short) ? 'busLong' : 'bus';
    if (car.kind === 'train') return commuterFamily(car.line.route.short) === 'singleDeck' ? 'single' : 'train';
    return null;
  }

  /** kamera u okna uvnitř vozu; vlak v tunelu se nekreslí, tam zůstává pohled zvenku */
  private updateSeat(car: Car): void {
    const { rig } = this.ctx, kind = this.rideKind(car), node = car.mesh, seat = this.seat;
    const sits = (!!this.inside || this.rideTunnel.shown) && kind !== null && node.visible && !rig.shotActive;
    const ultra = this.ultra?.draws(node) ? this.ultra : null;
    this.seatNode = sits && !ultra ? node : null;
    if (sits && this.attending) this.attending(seat);
    else if (sits && !ultra?.seat(node, seat)) {
      const s = rideSpec(kind), { x, z } = rideSeat(s);
      seat.heading = node.rotation.y;
      node.updateMatrixWorld();
      node.localToWorld(seat.pos.set(x, s.floor + RIDER_EYE, z + RIDER_LEAN));
      seat.heading = seatOf(node)?.place(x, z + RIDER_LEAN, seat.pos) ?? seat.heading;
    }
    if (sits) {
      rig.firstPersonSeat = true;
      rig.firstPersonHeading = 0;
      rig.firstPersonOffset.copy(seat.pos).sub(rig.target);
      // cílová kamera se za jízdou opožďuje o desítky centimetrů, ze sedadla by vyjela zadní stěnou
      rig.snap();
    }
    rig.firstPerson = sits;
    // ze sedadla dopředu a k oknu, zvenku šikmo na bok vozu
    rig.followYaw = sits ? seat.heading - (this.attending ? 0 : 0.42) : car.mesh.rotation.y + (kind === null ? 0 : car.kind === 'train' ? 0.4 : 0.24);
    rig.followPitch = sits ? (this.attending ? this.attendPitch : 0.03) : 0.22;
    if (sits && !this.seatTurned) { this.seatTurned = true; rig.yaw = rig.followYaw; rig.pitch = rig.followPitch; }
  }

  /** uzavřený vůz, ze kterého se hráč dívá: nesněží v něm ani neprší (`Weather.cabin`); přívoz je otevřený */
  dryRoom(room: DryRoom): void {
    this.ultra?.dryRoom(room);
    const cable = this.workingFunicular ?? (this.riding?.kind === 'funicular' ? [this.riding] : null);
    if (cable) for (const car of cable) this.dryNode(room, car.mesh, DRY_BAYS);
    if (this.seatNode && this.riding) this.dryNode(room, this.seatNode, dryCars(this.rideKind(this.riding)!));
    if (this.ghost?.cabView) this.dryNode(room, this.ghost.mesh, dryCars('modern'));
  }

  private dryNode(room: DryRoom, node: THREE.Object3D, boxes: readonly THREE.Matrix4[]): void {
    if (room.uniforms.uCabinN.value) return;
    node.updateWorldMatrix(true, false);
    // v oblouku má každý článek svou polohu; vůz řízený z kabiny zůstává vcelku
    const seat = node === this.ghost?.mesh ? undefined : seatOf(node), bent = seat?.bent && seat.poses.length === boxes.length;
    room.begin();
    boxes.forEach((box, i) => room.add(bent ? seat.sectionMatrix(i, node.position.y, this.sectionAt) : node.matrixWorld, box));
    room.end();
  }

  private prepareRideBody(kind: RideKind, batch: ColorBatch): { id: number; parts?: number[] } {
    let body = this.rideGeo.get(kind);
    if (!body) {
      const g = rideGeometry(kind), plan = kind in TRAM_SEATS ? TRAM_SEATS[kind as TramKind] : undefined;
      this.rideGeo.set(kind, body = { id: batch.addGeometry(g),
        parts: plan && plan.sections.length > 1 ? splitBody(g, plan, RIDE_JOINT).map((p) => batch.addGeometry(p)) : undefined });
    }
    return body;
  }

  /** v nízké až vysoké kvalitě vymění geometrii vozu s hráčem za vůz s vnitřkem; instance i počet volání zůstávají */
  private rideBody(node: THREE.Object3D, batch: ColorBatch): { id: number; parts?: number[] } {
    const kind = this.rideKind(this.riding!)!;
    const body = this.prepareRideBody(kind, batch);
    if (!node.userData.rideCabin) {
      const s = rideSpec(kind), seats = rideSeats(s);
      // místa se spočítají jednou, rozmístění cestujících běží každý snímek
      const sitting = seats.map((p) => riderSpot(s, p, false)), upright = seats.map((p) => riderSpot(s, p, true));
      const place: RideCabin = (index, seed, standing, out) => {
        const { x: px, z: pz } = (standing ? upright : sitting)[(index * 7 + seed) % seats.length];
        const road = node.userData.roadSeat as RoadSeat | undefined;
        if (road?.artic && pz < ARTIC_JOINT) {
          const rear = road.sections[1];
          this.roadEuler.set(rear.pitch, rear.h, 0, 'YXZ');
          this.roadQuat.setFromEuler(this.roadEuler);
          this.sectionAt.compose(this.roadPos.set(rear.x, rear.y, rear.z), this.roadQuat, this.roadScale);
          out.set(px, s.floor, pz - ARTIC_REAR_MID).applyMatrix4(this.sectionAt);
          return rear.h;
        }
        node.localToWorld(out.set(px, s.floor, pz));
        return seatOf(node)?.place(px, pz, out) ?? node.rotation.y;
      };
      node.userData.rideCabin = this.ridePlaces = place;
    }
    return body;
  }
  /** hráč se veze silničním tunelem: bez počasí a zvuků ulice */
  underground = false;
  private readonly rideTunnel = new RideTunnel((mesh) => this.group.add(mesh));
  /** Vede trasa kolem `s` tunelem, který svět má vymodelovaný? */
  private realTunnel(line: Line, s: number): boolean {
    const range = line.tunnels!.find(([a, b]) => s > a - 200 && s < b + 200);
    if (!range) return false;
    const [x, z] = line.track.sample((range[0] + range[1]) / 2);
    return !!transitBoreAt(this.ctx.vehicles?.bores, x, z);
  }
  private rideGeo = new Map<RideKind, { id: number; parts?: number[] }>();
  private ridePlaces: RideCabin | null = null;

  private tmp = new THREE.Vector3();
  /** bod na koleji (vlak v tunelu je skrytý) */
  private trackPos(car: Car): THREE.Vector3 {
    const [x, z] = car.line.track.sample(car.s - TRAIN_CAR / 2);
    const under = car.kind === 'tram' && this.underLowDeck(car.line.track, car.s - TRAIN_CAR / 2);
    const y = this.ctx.collision.groundAt(x, z, car.placed ? car.y : undefined, undefined, undefined, undefined, under).y;
    return this.tmp.set(x, car.kind === 'train' ? this.belowRoadDeck(car.line.track, x, z, y) : y, z);
  }

  /** Dveře nejblíž bodu na zemi u vozu a směr ven; null u vozů bez dveří nebo když je hráč jinde u soupravy. */
  doorNear(car: Car, x: number, z: number): { x: number; y: number; z: number; outX: number; outZ: number } | null {
    const kind = this.rideKind(car), node = car.mesh;
    if (!kind || !node.visible) return null;
    node.updateMatrixWorld();
    const spec = rideSpec(kind), p = node.worldToLocal(new THREE.Vector3(x, node.position.y, z)), h = node.rotation.y;
    let best: { side: number; z: number } | null = null, score = Infinity;
    for (const { doors } of spec.sections) for (const d of doors) for (const side of d.side ? [d.side] : [-1, 1]) {
      const n = Math.abs(d.z - p.z) + (Math.sign(p.x) === side ? 0 : 6);
      if (n < score) { score = n; best = { side, z: d.z }; }
    }
    if (!best || score > 14) return null;
    const at = node.localToWorld(new THREE.Vector3(best.side * spec.w / 2, 0, best.z)), outX = Math.cos(h) * best.side, outZ = -Math.sin(h) * best.side;
    return { x: at.x, y: this.ctx.collision.groundAt(at.x + outX, at.z + outZ, node.position.y + 1).y, z: at.z, outX, outZ };
  }

  /** místo na nástupišti u vozu lanovky stojícího ve stanici, jinde null */
  funicularExit(car: Car): ReturnType<typeof platformExit> {
    const { collision } = this.ctx, free = (x: number, y: number, z: number) => !collision.inside(x, z, y + 0.5) && !collision.resolve(x, z, 0.4, y, 1.8).hit;
    for (const [name, sides] of this.funicularSides) {
      const spot = platformExit(sides, car.mesh.position, free, HALLS[name]);
      if (spot) return spot;
    }
    return null;
  }

  exitSpot(car: Car) {
    const { collision } = this.ctx;
    const baseHeading = car.mesh.rotation.y;
    let spot: ReturnType<typeof transitVehicleExit> = null;
    let bore: Bore | undefined;
    if (car.kind === 'ferry') {
      // na přístaviště (břeh, ne mokrá buňka GTFS)
      // po skončení pobytu je `stoppedAt` −1: rozhoduje zastávka nejblíž poloze na trase
      const { stopS, variant } = car.line;
      const st = variant.stops[car.stoppedAt >= 0 ? car.stoppedAt
        : stopS.reduce((best, s, i) => Math.abs(s - car.s) < Math.abs(stopS[best]! - car.s) ? i : best, 0)]!;
      spot = transitShoreExit(collision, st.x, st.z);
    } else {
      // vystoupit vpravo (k zastávce / nástupišti) na stejné výškové vrstvě, i v tunelu
      const { x, y, z } = car.kind === 'train' ? this.trackPos(car) : car.mesh.position;
      const pos = { x, y: Number.isFinite(y) ? y : collision.groundAt(x, z).y, z };
      bore = car.kind === 'train' ? undefined : transitBoreAt(this.ctx.vehicles?.bores, pos.x, pos.z);
      if (car.kind === 'funicular') spot = this.funicularExit(car);
      if (!bore && car.kind !== 'train' && car.kind !== 'funicular') spot = transitWalkExit(collision, pos, baseHeading, (px, pz, margin) => onRoad(this.ctx.world.tiles?.get(`${Math.floor(px / 500)},${Math.floor(pz / 500)}`)?.data.roads ?? [], px, pz, margin));
      spot ??= transitVehicleExit(collision, pos, baseHeading, bore, car.kind === 'train' ? 2.6 : TRANSIT_EXIT_RADIUS);
    }
    return spot ? { spot, bore } : null;
  }

  exit(car: Car, quiet = false): void {
    const { player, rig, hud } = this.ctx;
    const exit = this.exitSpot(car);
    if (!exit) { if (!quiet) hud.notify(t('veh.noExit'), 'bad'); return; }
    const { spot, bore } = exit;
    const baseHeading = car.mesh.rotation.y;
    const exitHeading = 'heading' in spot && typeof spot.heading === 'number' ? spot.heading : undefined;
    const h = exitHeading ?? baseHeading;
    this.riding = this.attending = null;
    this.clearExitTimer();
    car.exitAt = undefined;
    this.early.car = null;
    player.mode = 'foot';
    player.setVisible(true);
    player.spawn(spot.x, spot.z, h, spot.yHint, bore);
    rig.setMode(6, 1.7, false);
    rig.firstPersonSeat = false;
    rig.followPitch = 0.22;
    rig.firstPerson = this.footView;
    rig.target.copy(player.pos);
    if (exitHeading !== undefined) {
      rig.yaw = exitHeading;
      rig.pitch = 0;
      rig.snap();
    }
    this.inside = this.seatNode = null;
    this.rideTunnel.hide();
    this.underground = false;
    for (const f of this.onRide) f(null);
  }

  private forceExit(car: Car, quiet = false): void {
    if (!quiet) this.ctx.hud.notify(t('transit.terminus'), 'info');
    this.exit(car, quiet);
  }

  /** nejbližší zastávka (pro telefon / mapu) */
  nearestStop(x: number, z: number) {
    let best = this.stops[0], bd = Infinity;
    for (const s of this.stops) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
    return { stop: best, dist: bd };
  }

  /** Bod pro pěší navigaci na nástupiště správného směru. Poloha označníku se zpřesní po načtení ulice. */
  navigationStop(kind: 'tram' | 'funicular', [x, z]: readonly [number, number],
    serves: (line: Line, index: number) => boolean): { x: number; z: number; near: number } | null {
    const origin = { x, z };
    let best: Transit['stops'][number] | undefined;
    let distance = Infinity;
    for (const stop of this.stops) {
      if (stop.mode !== kind || beyond(stop, origin, distance)) continue;
      const gap = Math.hypot(stop.x - x, stop.z - z);
      if (gap >= distance) continue;
      const connected = kind === 'tram'
        ? stop.calls.some(({ line, i }) => line.route.mode === kind && serves(line, i))
        : this.lines.some(line => line.route.mode === kind
          && line.variant.stops.some((entry, i) => entry.name === stop.name && serves(line, i)));
      if (connected) { best = stop; distance = gap; }
    }
    if (!best) return null;
    const sign = this.stopSign(best);
    // I vykreslený označník může mít dočasnou polohu, dokud není načtená celá ulice.
    if (!this.ctx.world.travelReady(sign.x, sign.z)) {
      const pending = this.poles.get(`${sign.x},${sign.z}`) ?? sign;
      return { x: pending.x, z: pending.z, near: 0 };
    }
    const [ox, oz] = rightOf(sign.h);
    // Stejný výpočet jako při vykreslení rovnou zpřístupní polohu také nabídce odjezdů.
    const point = this.fitStopSign(sign.x, sign.z, ox, oz, sign.mode) ?? sign;
    return { x: point.x, z: point.z, near: STOP_INFO_RADIUS };
  }

  formatPrice(n: number) { return formatKc(n); }
}

/** Jedna textura všech směrů GTFS. Čelní a boční tabule tramvají, autobusů a trolejbusů tvoří na voze jediný mesh
 * místo původní samostatné čelní cedule; ostatním druhům zůstává číslo na čele. */
interface SignPage { rows: number; material: THREE.MeshBasicMaterial }

export class LineSignAtlas {
  private cells = new Map<string, { page: SignPage; i: number }>();
  private static COLS = 8;
  /** nejvýš 10 řad na stránku: celý atlas všech linek (51 řad) se na kartu nahrával znatelný zlomek sekundy */
  private static PAGE = 80;
  private full(l: Line) { return ['tram', 'bus', 'trolleybus'].includes(l.route.mode); }
  private key(l: Line) {
    return this.full(l) ? l.route.short + ' ' + l.variant.headsign : l.route.short;
  }

  constructor(lines: Line[]) {
    // Stránky po druzích dopravy: tramvaj tak nenahrává cedule autobusů a naopak.
    const modes = new Map<string, Set<string>>(), seen = new Set<string>();
    for (const l of lines) {
      const k = this.key(l);
      if (seen.has(k)) continue;
      seen.add(k);
      let keys = modes.get(l.route.mode);
      if (!keys) modes.set(l.route.mode, keys = new Set());
      keys.add(k);
    }
    for (const set of modes.values()) {
      const keys = [...set];
      for (let a = 0; a < keys.length; a += LineSignAtlas.PAGE) {
        const part = keys.slice(a, a + LineSignAtlas.PAGE), page = this.page(part);
        part.forEach((k, i) => this.cells.set(k, { page, i }));
      }
    }
  }

  private page(keys: readonly string[]): SignPage {
    const cols = LineSignAtlas.COLS, w = 256, h = 48;
    const rows = Math.ceil(keys.length / cols), width = cols * w, height = rows * h;
    // Stránka se kreslí až při prvním nahrání na kartu (jinak leží v paměti i bez zobrazené cedule);
    // po nahrání se plátno vynuluje a při obnově ztraceného kontextu se znovu nakreslí.
    const tex = new RepaintTexture((canvas) => {
      canvas.width = width; canvas.height = height;
      const c = canvas.getContext('2d')!;
      c.fillStyle = '#101514'; c.fillRect(0, 0, width, height);
      c.textBaseline = 'middle'; c.fillStyle = '#ffcb63';
      keys.forEach((k, i) => {
        const x = (i % cols) * w, y = Math.floor(i / cols) * h + h / 2;
        const split = k.indexOf(' ');
        c.font = 'bold 43px sans-serif'; c.textAlign = split < 0 ? 'center' : 'left';
        c.fillText(split < 0 ? k : k.slice(0, split), x + (split < 0 ? w / 2 : 5), y, 62);
        if (split >= 0) {
          c.font = 'bold 31px sans-serif'; c.fillText(k.slice(split + 1), x + 70, y, w - 76);
        }
      });
    }, { width, height });
    tex.colorSpace = THREE.SRGBColorSpace;
    return { rows, material: new THREE.MeshBasicMaterial({ map: tex }) };
  }

  /** samostatná cedule w × h se středem v počátku, čelem k +z (vozy Ultra) */
  plate(line: Line, w: number, h: number, short = false): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv, { page, i } = this.cells.get(this.key(line))!, cols = LineSignAtlas.COLS, full = this.full(line);
    for (let j = 0; j < uv.count; j++) uv.setXY(j, (i % cols + (full ? uv.getX(j) * (short ? 0.27 : 1) : 0.25 + 0.5 * uv.getX(j))) / cols, 1 - (Math.floor(i / cols) + 1 - uv.getY(j)) / page.rows);
    return new THREE.Mesh(geo, page.material);
  }

  make(line: Line, [y, z]: readonly [number, number], tram?: TramType) {
    const full = !!tram || this.full(line);
    const planes = [new THREE.PlaneGeometry(full ? 1.65 : 1.2, full ? 0.39 : 0.45).translate(0, y, z)];
    if (full) planes.push(new THREE.PlaneGeometry(2.15, 0.39).rotateY(-Math.PI/2).translate(-1.27, y, z - 4.2));
    const geo = planes.length === 1 ? planes[0] : mergeGeometries(planes);
    const uv = geo.attributes.uv, { page, i } = this.cells.get(this.key(line))!, cols = LineSignAtlas.COLS;
    for (let j = 0; j < uv.count; j++) {
      uv.setXY(j, (i % cols + (full ? uv.getX(j) : 0.25 + 0.5 * uv.getX(j))) / cols, 1 - (Math.floor(i / cols) + 1 - uv.getY(j)) / page.rows);
    }
    return new THREE.Mesh(geo, page.material);
  }
}
